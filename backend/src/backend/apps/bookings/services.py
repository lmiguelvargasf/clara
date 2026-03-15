import datetime
import math
import re
from dataclasses import dataclass
from decimal import Decimal
from typing import cast

from asyncpg.exceptions import UniqueViolationError
from litestar.datastructures import UploadFile
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.apps.availability.schemas import AvailabilityDayView
from backend.apps.availability.services import AvailabilityService
from backend.apps.bookings.models import BookingModel, BookingSlotModel, BookingStatus
from backend.apps.bookings.photo_storage import BookingPhotoStorage
from backend.apps.bookings.schemas import (
    AssignedBookingResponse,
    BookableCleanerResponse,
    BookingAddressSummary,
    BookingCheckoutSessionRequest,
    BookingCheckoutSessionResponse,
    BookingCleanerSummary,
    BookingCustomerSummary,
    BookingSummaryResponse,
)
from backend.apps.cleaning_estimator.schemas import (
    CleaningAnalysis,
    CleaningEstimateResponse,
    CleaningEstimation,
)
from backend.apps.cleaning_estimator.services import CleaningEstimatorService
from backend.apps.payments.models import (
    PaymentModel,
    PaymentStatus,
    PayoutModel,
    PayoutStatus,
)
from backend.apps.payments.services import PaymentOperationError, StripeService
from backend.apps.users.models import (
    CleanerBackgroundCheckStatus,
    CleanerProfileModel,
    CustomerProfileModel,
    UserModel,
    UserType,
)

_PLATFORM_FEE_BASIS_POINTS = 2000
_BOOKING_RECOMMENDATION_HORIZON_DAYS = 14
_NON_ALPHANUMERIC_PATTERN = re.compile(r"[^a-z0-9]+")


def _current_local_date() -> datetime.date:
    return datetime.datetime.now().astimezone().date()


@dataclass(frozen=True)
class PriceBreakdown:
    quoted_hourly_rate_cents: int
    gross_amount_cents: int
    platform_fee_cents: int
    cleaner_payout_cents: int


@dataclass(frozen=True)
class BookingRecommendationContext:
    preferred_cleaner_name: str | None = None
    selected_cleaner_id: int | None = None
    service_date: str | None = None
    start_hour: int | None = None
    end_hour: int | None = None
    estimated_time_minutes: int | None = None
    budget_cap_cents: int | None = None
    time_cap_hours: int | None = None
    context_summary: str | None = None
    identified_obstacles: tuple[str, ...] = ()
    special_equipment_needed: tuple[str, ...] = ()


@dataclass(frozen=True)
class BookingRecommendation:
    label: str
    cleaner_id: int
    cleaner_first_name: str
    cleaner_last_name: str
    average_rating: float | None
    bio: str | None
    service_date: datetime.date
    start_hour: int
    end_hour: int
    duration_hours: int
    total_amount_cents: int
    hourly_rate_cents: int
    currency: str
    rationale: str


@dataclass(frozen=True)
class _CandidateSlot:
    service_date: datetime.date
    start_hour: int
    end_hour: int
    duration_hours: int


@dataclass(frozen=True)
class _RecommendationCandidate:
    cleaner_profile: CleanerProfileModel
    user: UserModel
    slot: _CandidateSlot
    total_amount_cents: int
    hourly_rate_cents: int
    currency: str
    average_rating: float | None
    explicit_cleaner_match: bool
    keyword_overlap: int
    within_budget: bool


class BookingError(ValueError):
    pass


class BookingAccessError(BookingError):
    @classmethod
    def customer_profile_required(cls) -> BookingAccessError:
        return cls("Booking is only available for customer accounts.")

    @classmethod
    def cleaner_profile_required(cls) -> BookingAccessError:
        return cls("Assigned bookings are only available for cleaner accounts.")


class BookingValidationError(BookingError):
    @classmethod
    def address_required(cls, *, field_name: str) -> BookingValidationError:
        return cls(f"{field_name} is required.")

    @classmethod
    def invalid_service_date(cls) -> BookingValidationError:
        return cls("service_date must be a valid ISO date.")

    @classmethod
    def service_date_in_past(
        cls, *, service_date: datetime.date
    ) -> BookingValidationError:
        return cls(f"service_date must not be in the past: {service_date.isoformat()}.")

    @classmethod
    def invalid_hour_range(
        cls, *, start_hour: int, end_hour: int
    ) -> BookingValidationError:
        return cls(
            "Hours must be whole-hour values where start_hour is between 0 and 23, "
            "end_hour is between 1 and 24, and start_hour is earlier than end_hour. "
            f"Received start_hour={start_hour}, end_hour={end_hour}."
        )

    @classmethod
    def cleaner_not_bookable(cls, *, cleaner_id: int) -> BookingValidationError:
        return cls(f"Cleaner is not bookable: {cleaner_id}.")

    @classmethod
    def booking_not_confirmed(cls) -> BookingValidationError:
        return cls("Only confirmed bookings can be completed.")

    @classmethod
    def booking_not_paid(cls) -> BookingValidationError:
        return cls("Cleaner payout requires a paid booking.")

    @classmethod
    def cleaner_payout_not_ready(cls) -> BookingValidationError:
        return cls(
            "Cleaner payout is not ready because Stripe onboarding is incomplete."
        )

    @classmethod
    def hourly_rate_required(cls) -> BookingValidationError:
        return cls("Cleaner hourly rate must be configured before booking.")

    @classmethod
    def recommendation_duration_required(cls) -> BookingValidationError:
        return cls(
            "Recommendations need either a selected time window or a cleaning estimate."
        )


class BookingConflictError(BookingError):
    @classmethod
    def slot_unavailable(cls) -> BookingConflictError:
        return cls("The selected booking slot is no longer available.")


class BookingNotFoundError(BookingError):
    @classmethod
    def booking_not_found(cls, *, booking_id: int) -> BookingNotFoundError:
        return cls(f"Booking not found: {booking_id}.")

    @classmethod
    def booking_photo_not_found(cls, *, booking_id: int) -> BookingNotFoundError:
        return cls(f"Booking photo not found: {booking_id}.")


class BookingService:
    def __init__(self, db_session: AsyncSession) -> None:
        self.db_session = db_session
        self.availability_service = AvailabilityService(db_session)

    @staticmethod
    def require_customer_profile(user: UserModel) -> CustomerProfileModel:
        if user.user_type is not UserType.CUSTOMER or user.customer_profile is None:
            raise BookingAccessError.customer_profile_required()
        return user.customer_profile

    @staticmethod
    def require_cleaner_profile(user: UserModel) -> CleanerProfileModel:
        if user.user_type is not UserType.CLEANER or user.cleaner_profile is None:
            raise BookingAccessError.cleaner_profile_required()
        return user.cleaner_profile

    @staticmethod
    def calculate_price(
        *, hourly_rate_cents: int, duration_hours: int
    ) -> PriceBreakdown:
        gross_amount_cents = hourly_rate_cents * duration_hours
        platform_fee_cents = (gross_amount_cents * _PLATFORM_FEE_BASIS_POINTS) // 10_000
        cleaner_payout_cents = gross_amount_cents - platform_fee_cents
        return PriceBreakdown(
            quoted_hourly_rate_cents=hourly_rate_cents,
            gross_amount_cents=gross_amount_cents,
            platform_fee_cents=platform_fee_cents,
            cleaner_payout_cents=cleaner_payout_cents,
        )

    async def _list_bookable_cleaner_rows(
        self,
    ) -> list[tuple[CleanerProfileModel, UserModel]]:
        rows = await self.db_session.execute(
            select(CleanerProfileModel, UserModel)
            .join(UserModel, CleanerProfileModel.user_id == UserModel.id)
            .where(
                CleanerProfileModel.background_check_status
                == CleanerBackgroundCheckStatus.VERIFIED,
                CleanerProfileModel.hourly_rate_cents.is_not(None),
                CleanerProfileModel.stripe_account_id.is_not(None),
                CleanerProfileModel.stripe_charges_enabled.is_(True),
                CleanerProfileModel.stripe_payouts_enabled.is_(True),
                UserModel.is_active.is_(True),
                UserModel.deleted_at.is_(None),
            )
            .order_by(
                UserModel.first_name.asc(),
                UserModel.last_name.asc(),
                UserModel.id.asc(),
            )
        )
        return list(rows.tuples())

    async def list_bookable_cleaners(self) -> list[BookableCleanerResponse]:
        cleaners: list[BookableCleanerResponse] = []
        for cleaner_profile, user in await self._list_bookable_cleaner_rows():
            if cleaner_profile.hourly_rate_cents is None:
                continue
            cleaners.append(
                BookableCleanerResponse(
                    cleaner_id=cleaner_profile.id,
                    first_name=user.first_name,
                    last_name=user.last_name,
                    bio=cleaner_profile.bio,
                    profile_picture_url=cleaner_profile.profile_picture_url,
                    hourly_rate_cents=cleaner_profile.hourly_rate_cents,
                    currency=cleaner_profile.currency,
                    average_rating=self._as_rating_float(
                        cleaner_profile.average_rating
                    ),
                )
            )
        return cleaners

    @staticmethod
    def _is_booking_slot_conflict(exc: IntegrityError) -> bool:
        orig = exc.orig
        sqlstate = getattr(orig, "sqlstate", None)
        if sqlstate is not None and sqlstate != UniqueViolationError.sqlstate:
            return False

        constraint_name = getattr(orig, "constraint_name", None) or getattr(
            getattr(orig, "diag", None), "constraint_name", None
        )
        if constraint_name is not None:
            return constraint_name == "uq_booking_slot_cleaner_date_hour"

        message = str(orig)
        return (
            "UNIQUE constraint failed:" in message
            and "booking_slot.cleaner_profile_id" in message
            and "booking_slot.service_date" in message
            and "booking_slot.hour" in message
        )

    async def create_checkout_session(
        self,
        *,
        customer_user: UserModel,
        data: BookingCheckoutSessionRequest,
        stripe_service: StripeService,
        photo_uploads: list[UploadFile] | None = None,
        photo_storage: BookingPhotoStorage | None = None,
        cleaning_estimator_service: CleaningEstimatorService | None = None,
    ) -> BookingCheckoutSessionResponse:
        customer_profile = self.require_customer_profile(customer_user)
        cleaner_profile = await self._require_bookable_cleaner(
            cleaner_id=data.cleaner_id
        )
        service_date = self._parse_service_date(data.service_date)
        self._validate_address(data)
        self._validate_hour_range(start_hour=data.start_hour, end_hour=data.end_hour)
        if service_date < _current_local_date():
            raise BookingValidationError.service_date_in_past(service_date=service_date)

        if cleaner_profile.hourly_rate_cents is None:
            raise BookingValidationError.hourly_rate_required()

        requested_hours = list(range(data.start_hour, data.end_hour))
        open_hours = await self.availability_service.get_open_slot_hours(
            cleaner_id=cleaner_profile.id,
            target_date=service_date,
        )
        if not all(hour in open_hours for hour in requested_hours):
            raise BookingConflictError.slot_unavailable()

        price = self.calculate_price(
            hourly_rate_cents=cleaner_profile.hourly_rate_cents,
            duration_hours=len(requested_hours),
        )
        booking = BookingModel(
            customer_profile_id=customer_profile.id,
            cleaner_profile_id=cleaner_profile.id,
            service_date=service_date,
            start_hour=data.start_hour,
            end_hour=data.end_hour,
            duration_hours=len(requested_hours),
            address_line1=data.address_line1.strip(),
            address_line2=self._normalize_optional_text(data.address_line2),
            city=data.city.strip(),
            state=data.state.strip(),
            postal_code=data.postal_code.strip(),
            country_code=(data.country_code.strip() or "US").upper(),
            formatted=self._normalize_optional_text(data.formatted),
            address_instructions=self._normalize_optional_text(
                data.address_instructions
            ),
            notes=self._normalize_optional_text(data.notes),
            status=BookingStatus.PENDING_PAYMENT,
            currency=cleaner_profile.currency,
            quoted_hourly_rate_cents=price.quoted_hourly_rate_cents,
            gross_amount_cents=price.gross_amount_cents,
            platform_fee_cents=price.platform_fee_cents,
            cleaner_payout_cents=price.cleaner_payout_cents,
        )
        payment = PaymentModel(
            booking=booking,
            status=PaymentStatus.PENDING,
            amount_cents=price.gross_amount_cents,
            currency=cleaner_profile.currency,
        )
        self.db_session.add(booking)
        self.db_session.add(payment)
        resolved_photo_uploads = list(photo_uploads or [])
        uploaded_photo_storage_uris: list[str] = []
        resolved_photo_storage = (
            None
            if not resolved_photo_uploads
            else (photo_storage or BookingPhotoStorage())
        )
        resolved_cleaning_estimator = (
            None
            if not resolved_photo_uploads
            else (cleaning_estimator_service or CleaningEstimatorService())
        )

        try:
            await self.db_session.flush()
            for hour in requested_hours:
                self.db_session.add(
                    BookingSlotModel(
                        booking_id=booking.id,
                        cleaner_profile_id=cleaner_profile.id,
                        service_date=service_date,
                        hour=hour,
                    )
                )
            await self.db_session.flush()

            estimate: CleaningEstimateResponse | None = None
            if (
                resolved_photo_uploads
                and resolved_photo_storage is not None
                and resolved_cleaning_estimator is not None
            ):
                for upload in resolved_photo_uploads:
                    uploaded_photo_storage_uris.append(
                        await resolved_photo_storage.upload_photo(upload)
                    )
                estimate = (
                    await resolved_cleaning_estimator.estimate_from_uploads(
                        uploads=resolved_photo_uploads
                    )
                ).estimate
                booking.cleaning_photo_storage_uri = uploaded_photo_storage_uris[0]
                booking.cleaning_photo_storage_uris_json = uploaded_photo_storage_uris
                booking.cleaning_estimate_payload_json = (
                    self._serialize_cleaning_estimate_payload(estimate)
                )
            booking.mission_brief = self._build_mission_brief(
                estimate=estimate,
                notes=booking.notes,
            )

            if customer_profile.stripe_customer_id is None:
                customer_profile.stripe_customer_id = (
                    await stripe_service.create_customer(
                        email=customer_user.email,
                        full_name=(
                            f"{customer_user.first_name} {customer_user.last_name}"
                        ).strip(),
                        customer_profile_id=customer_profile.id,
                    )
                )
            customer_id = self._require_stripe_customer_id(
                customer_profile.stripe_customer_id
            )

            cleaner_name = (
                f"{cleaner_profile.user.first_name} {cleaner_profile.user.last_name}"
            ).strip()
            session_id, checkout_url = await stripe_service.create_checkout_session(
                booking=booking,
                payment=payment,
                customer_id=customer_id,
                cleaner_name=cleaner_name,
            )
            payment.stripe_checkout_session_id = session_id
            payment.checkout_url = checkout_url
            await self.db_session.commit()
        except IntegrityError as exc:
            await self.db_session.rollback()
            await self._delete_uploaded_photos(
                photo_storage=resolved_photo_storage,
                storage_uris=uploaded_photo_storage_uris,
            )
            if self._is_booking_slot_conflict(exc):
                raise BookingConflictError.slot_unavailable() from None
            raise
        except Exception:
            await self.db_session.rollback()
            await self._delete_uploaded_photos(
                photo_storage=resolved_photo_storage,
                storage_uris=uploaded_photo_storage_uris,
            )
            raise

        return BookingCheckoutSessionResponse(
            booking_id=booking.id,
            checkout_url=payment.checkout_url or "",
        )

    @staticmethod
    async def _delete_uploaded_photos(
        *,
        photo_storage: BookingPhotoStorage | None,
        storage_uris: list[str],
    ) -> None:
        if photo_storage is None:
            return
        for storage_uri in storage_uris:
            await photo_storage.delete_photo(storage_uri)

    async def recommend_bookable_cleaners(
        self,
        *,
        context: BookingRecommendationContext,
    ) -> list[BookingRecommendation]:
        requested_slot = self._resolve_requested_slot(context)
        if requested_slot is None:
            duration_hours = self._resolve_recommendation_duration(context)
        else:
            duration_hours = requested_slot.duration_hours

        candidates: list[_RecommendationCandidate] = []
        preference_tokens = self._build_preference_tokens(context)
        for cleaner_profile, user in await self._list_bookable_cleaner_rows():
            if cleaner_profile.hourly_rate_cents is None:
                continue
            slot = await self._find_recommendation_slot(
                cleaner_id=cleaner_profile.id,
                duration_hours=duration_hours,
                requested_slot=requested_slot,
            )
            if slot is None:
                continue
            price = self.calculate_price(
                hourly_rate_cents=cleaner_profile.hourly_rate_cents,
                duration_hours=slot.duration_hours,
            )
            candidates.append(
                _RecommendationCandidate(
                    cleaner_profile=cleaner_profile,
                    user=user,
                    slot=slot,
                    total_amount_cents=price.gross_amount_cents,
                    hourly_rate_cents=cleaner_profile.hourly_rate_cents,
                    currency=cleaner_profile.currency,
                    average_rating=self._as_rating_float(
                        cleaner_profile.average_rating
                    ),
                    explicit_cleaner_match=self._has_explicit_cleaner_match(
                        preferred_cleaner_name=context.preferred_cleaner_name,
                        selected_cleaner_id=context.selected_cleaner_id,
                        cleaner_profile=cleaner_profile,
                        user=user,
                    ),
                    keyword_overlap=self._count_keyword_overlap(
                        preference_tokens,
                        cleaner_profile.bio,
                    ),
                    within_budget=(
                        context.budget_cap_cents is None
                        or price.gross_amount_cents <= context.budget_cap_cents
                    ),
                )
            )

        if not candidates:
            return []

        recommendations: list[BookingRecommendation] = []
        remaining = list(candidates)
        selection_specs = (
            ("best_fit", self._best_fit_sort_key),
            ("budget", self._budget_sort_key),
            ("fastest", self._fastest_sort_key),
        )
        for label, sort_key in selection_specs:
            if not remaining:
                break
            winner = min(remaining, key=sort_key)
            recommendations.append(
                self._build_recommendation(label=label, candidate=winner)
            )
            remaining = [
                candidate
                for candidate in remaining
                if candidate.cleaner_profile.id != winner.cleaner_profile.id
            ]
        return recommendations

    async def get_customer_booking_photo_storage_uri(
        self,
        *,
        customer_user: UserModel,
        booking_id: int,
    ) -> str:
        booking = await self._get_customer_booking_model(
            customer_user=customer_user,
            booking_id=booking_id,
        )
        storage_uris = self._get_booking_photo_storage_uris(booking)
        if not storage_uris:
            raise BookingNotFoundError.booking_photo_not_found(booking_id=booking_id)
        return storage_uris[0]

    async def get_customer_booking(
        self,
        *,
        customer_user: UserModel,
        booking_id: int,
    ) -> BookingSummaryResponse:
        booking = await self._get_customer_booking_model(
            customer_user=customer_user,
            booking_id=booking_id,
        )
        return self._serialize_customer_booking(booking)

    async def list_customer_bookings(
        self, *, customer_user: UserModel
    ) -> list[BookingSummaryResponse]:
        customer_profile = self.require_customer_profile(customer_user)
        rows = await self.db_session.scalars(
            select(BookingModel)
            .where(BookingModel.customer_profile_id == customer_profile.id)
            .order_by(
                BookingModel.service_date.desc(),
                BookingModel.start_hour.desc(),
                BookingModel.id.desc(),
            )
        )
        return [self._serialize_customer_booking(booking) for booking in rows]

    async def list_assigned_bookings(
        self, *, cleaner_user: UserModel
    ) -> list[AssignedBookingResponse]:
        cleaner_profile = self.require_cleaner_profile(cleaner_user)
        rows = await self.db_session.scalars(
            select(BookingModel)
            .where(
                BookingModel.cleaner_profile_id == cleaner_profile.id,
                BookingModel.status.in_(
                    (BookingStatus.CONFIRMED, BookingStatus.COMPLETED)
                ),
            )
            .order_by(BookingModel.service_date.asc(), BookingModel.start_hour.asc())
        )
        return [self._serialize_assigned_booking(booking) for booking in rows]

    async def get_assigned_booking(
        self,
        *,
        cleaner_user: UserModel,
        booking_id: int,
    ) -> AssignedBookingResponse:
        cleaner_profile = self.require_cleaner_profile(cleaner_user)
        booking = await self.db_session.scalar(
            select(BookingModel).where(
                BookingModel.id == booking_id,
                BookingModel.cleaner_profile_id == cleaner_profile.id,
                BookingModel.status.in_(
                    (BookingStatus.CONFIRMED, BookingStatus.COMPLETED)
                ),
            )
        )
        if booking is None:
            raise BookingNotFoundError.booking_not_found(booking_id=booking_id)
        return self._serialize_assigned_booking(booking)

    async def is_cleaner_available_for_slot(
        self,
        *,
        cleaner_id: int,
        service_date: str,
        start_hour: int,
        end_hour: int,
    ) -> bool:
        parsed_service_date = self._parse_service_date(service_date)
        self._validate_hour_range(start_hour=start_hour, end_hour=end_hour)
        open_hours = await self.availability_service.get_open_slot_hours(
            cleaner_id=cleaner_id,
            target_date=parsed_service_date,
        )
        required_hours = list(range(start_hour, end_hour))
        return all(hour in open_hours for hour in required_hours)

    async def complete_booking(
        self,
        *,
        cleaner_user: UserModel,
        booking_id: int,
        stripe_service: StripeService,
    ) -> AssignedBookingResponse:
        cleaner_profile = self.require_cleaner_profile(cleaner_user)
        booking = await self.db_session.scalar(
            select(BookingModel).where(
                BookingModel.id == booking_id,
                BookingModel.cleaner_profile_id == cleaner_profile.id,
            )
        )
        if booking is None:
            raise BookingNotFoundError.booking_not_found(booking_id=booking_id)
        if booking.status is BookingStatus.COMPLETED:
            return self._serialize_assigned_booking(booking)
        if booking.status is not BookingStatus.CONFIRMED:
            raise BookingValidationError.booking_not_confirmed()
        if (
            booking.payment is None
            or booking.payment.status is not PaymentStatus.SUCCEEDED
        ):
            raise BookingValidationError.booking_not_paid()
        if (
            cleaner_profile.stripe_account_id is None
            or not cleaner_profile.stripe_payouts_enabled
        ):
            raise BookingValidationError.cleaner_payout_not_ready()

        payout = booking.payout
        if payout is None:
            payout = PayoutModel(
                booking_id=booking.id,
                cleaner_profile_id=cleaner_profile.id,
                status=PayoutStatus.FAILED,
                amount_cents=booking.cleaner_payout_cents,
                currency=booking.currency,
            )
            self.db_session.add(payout)
            booking.payout = payout
            await self.db_session.flush()

        booking.status = BookingStatus.COMPLETED
        try:
            payout.stripe_transfer_id = await stripe_service.create_transfer(
                booking=booking,
                destination_account_id=cleaner_profile.stripe_account_id,
            )
            payout.status = PayoutStatus.SUCCEEDED
            payout.failure_reason = None
            payout.paid_at = datetime.datetime.now(datetime.UTC)
        except PaymentOperationError as exc:
            payout.status = PayoutStatus.FAILED
            payout.failure_reason = str(exc)
        await self.db_session.commit()
        return self._serialize_assigned_booking(booking)

    async def _get_customer_booking_model(
        self,
        *,
        customer_user: UserModel,
        booking_id: int,
    ) -> BookingModel:
        customer_profile = self.require_customer_profile(customer_user)
        booking = await self.db_session.scalar(
            select(BookingModel).where(
                BookingModel.id == booking_id,
                BookingModel.customer_profile_id == customer_profile.id,
            )
        )
        if booking is None:
            raise BookingNotFoundError.booking_not_found(booking_id=booking_id)
        return booking

    def _resolve_requested_slot(
        self,
        context: BookingRecommendationContext,
    ) -> _CandidateSlot | None:
        if (
            context.service_date is None
            or context.start_hour is None
            or context.end_hour is None
        ):
            return None
        service_date = self._parse_service_date(context.service_date)
        self._validate_hour_range(
            start_hour=context.start_hour,
            end_hour=context.end_hour,
        )
        return _CandidateSlot(
            service_date=service_date,
            start_hour=context.start_hour,
            end_hour=context.end_hour,
            duration_hours=context.end_hour - context.start_hour,
        )

    @staticmethod
    def _resolve_recommendation_duration(
        context: BookingRecommendationContext,
    ) -> int:
        if context.start_hour is not None and context.end_hour is not None:
            return context.end_hour - context.start_hour
        if (
            context.estimated_time_minutes is None
            or context.estimated_time_minutes <= 0
        ):
            raise BookingValidationError.recommendation_duration_required()
        resolved_duration = max(1, math.ceil(context.estimated_time_minutes / 60))
        if context.time_cap_hours is not None and context.time_cap_hours > 0:
            return min(resolved_duration, context.time_cap_hours)
        return resolved_duration

    async def _find_recommendation_slot(
        self,
        *,
        cleaner_id: int,
        duration_hours: int,
        requested_slot: _CandidateSlot | None,
    ) -> _CandidateSlot | None:
        if requested_slot is not None:
            open_hours = await self.availability_service.get_open_slot_hours(
                cleaner_id=cleaner_id,
                target_date=requested_slot.service_date,
            )
            required_hours = list(
                range(requested_slot.start_hour, requested_slot.end_hour)
            )
            if all(hour in open_hours for hour in required_hours):
                return requested_slot
            return None

        start_date = _current_local_date()
        end_date = start_date + datetime.timedelta(
            days=_BOOKING_RECOMMENDATION_HORIZON_DAYS - 1
        )
        schedule = await self.availability_service.build_display(
            cleaner_id=cleaner_id,
            start_date=start_date,
            end_date=end_date,
        )
        return self._find_earliest_contiguous_slot(
            duration_hours=duration_hours,
            schedule=schedule.schedule,
        )

    @staticmethod
    def _find_earliest_contiguous_slot(
        *,
        duration_hours: int,
        schedule: list[AvailabilityDayView],
    ) -> _CandidateSlot | None:
        for day in schedule:
            if not day.slots:
                continue
            slot_hours = [slot.hour for slot in day.slots]
            slot_hour_set = set(slot_hours)
            for start_hour in slot_hours:
                if all(
                    hour in slot_hour_set
                    for hour in range(start_hour, start_hour + duration_hours)
                ):
                    return _CandidateSlot(
                        service_date=day.date,
                        start_hour=start_hour,
                        end_hour=start_hour + duration_hours,
                        duration_hours=duration_hours,
                    )
        return None

    @classmethod
    def _normalize_tokens(cls, *values: str | None) -> set[str]:
        tokens: set[str] = set()
        for value in values:
            if not value:
                continue
            for raw_token in _NON_ALPHANUMERIC_PATTERN.split(value.lower()):
                token = raw_token.strip()
                if len(token) < 3:
                    continue
                tokens.add(token)
        return tokens

    def _build_preference_tokens(
        self,
        context: BookingRecommendationContext,
    ) -> set[str]:
        joined_obstacles = " ".join(context.identified_obstacles)
        joined_equipment = " ".join(context.special_equipment_needed)
        return self._normalize_tokens(
            context.context_summary,
            joined_obstacles,
            joined_equipment,
        )

    def _count_keyword_overlap(self, tokens: set[str], bio: str | None) -> int:
        if not tokens or not bio:
            return 0
        bio_tokens = self._normalize_tokens(bio)
        return len(tokens.intersection(bio_tokens))

    def _has_explicit_cleaner_match(
        self,
        *,
        preferred_cleaner_name: str | None,
        selected_cleaner_id: int | None,
        cleaner_profile: CleanerProfileModel,
        user: UserModel,
    ) -> bool:
        if (
            selected_cleaner_id is not None
            and selected_cleaner_id == cleaner_profile.id
        ):
            return True
        if not preferred_cleaner_name:
            return False
        preferred_name_tokens = self._normalize_tokens(preferred_cleaner_name)
        cleaner_name_tokens = self._normalize_tokens(
            user.first_name,
            user.last_name,
            f"{user.first_name} {user.last_name}",
        )
        return bool(preferred_name_tokens.intersection(cleaner_name_tokens))

    @staticmethod
    def _rating_value(candidate: _RecommendationCandidate) -> float:
        return candidate.average_rating or 0.0

    def _best_fit_sort_key(
        self,
        candidate: _RecommendationCandidate,
    ) -> tuple[int, int, float, datetime.date, int, int]:
        return (
            0 if candidate.explicit_cleaner_match else 1,
            -candidate.keyword_overlap,
            -self._rating_value(candidate),
            candidate.slot.service_date,
            candidate.slot.start_hour,
            candidate.total_amount_cents,
        )

    def _budget_sort_key(
        self,
        candidate: _RecommendationCandidate,
    ) -> tuple[int, int, float, datetime.date, int]:
        return (
            0 if candidate.within_budget else 1,
            candidate.total_amount_cents,
            -self._rating_value(candidate),
            candidate.slot.service_date,
            candidate.slot.start_hour,
        )

    def _fastest_sort_key(
        self,
        candidate: _RecommendationCandidate,
    ) -> tuple[datetime.date, int, float, int]:
        return (
            candidate.slot.service_date,
            candidate.slot.start_hour,
            -self._rating_value(candidate),
            candidate.total_amount_cents,
        )

    def _build_recommendation(
        self,
        *,
        label: str,
        candidate: _RecommendationCandidate,
    ) -> BookingRecommendation:
        return BookingRecommendation(
            label=label,
            cleaner_id=candidate.cleaner_profile.id,
            cleaner_first_name=candidate.user.first_name,
            cleaner_last_name=candidate.user.last_name,
            average_rating=candidate.average_rating,
            bio=candidate.cleaner_profile.bio,
            service_date=candidate.slot.service_date,
            start_hour=candidate.slot.start_hour,
            end_hour=candidate.slot.end_hour,
            duration_hours=candidate.slot.duration_hours,
            total_amount_cents=candidate.total_amount_cents,
            hourly_rate_cents=candidate.hourly_rate_cents,
            currency=candidate.currency,
            rationale=self._build_recommendation_rationale(
                label=label,
                candidate=candidate,
            ),
        )

    @staticmethod
    def _build_recommendation_rationale(
        *,
        label: str,
        candidate: _RecommendationCandidate,
    ) -> str:
        if label == "best_fit":
            if candidate.explicit_cleaner_match:
                return "Matches the requested cleaner."
            if candidate.keyword_overlap > 0:
                return "Best fit for the requested cleaning details."
            return "Strong overall fit based on rating and availability."
        if label == "budget":
            if candidate.within_budget:
                return "Lowest total within the current budget."
            return "Lowest total among the available options."
        return "Earliest available visit window."

    @staticmethod
    def _as_rating_float(value: Decimal | None) -> float | None:
        if value is None:
            return None
        return float(value)

    @staticmethod
    def _deduplicate_strings(values: list[str]) -> list[str]:
        seen: set[str] = set()
        unique_values: list[str] = []
        for value in values:
            normalized = value.strip()
            if not normalized or normalized in seen:
                continue
            seen.add(normalized)
            unique_values.append(normalized)
        return unique_values

    @classmethod
    def _get_booking_photo_storage_uris(cls, booking: BookingModel) -> list[str]:
        storage_uris: list[str] = []
        if booking.cleaning_photo_storage_uri:
            storage_uris.append(booking.cleaning_photo_storage_uri)

        raw_storage_uris = booking.cleaning_photo_storage_uris_json
        if isinstance(raw_storage_uris, list):
            storage_uris.extend(
                item for item in raw_storage_uris if isinstance(item, str)
            )

        return cls._deduplicate_strings(storage_uris)

    @staticmethod
    def _serialize_cleaning_analysis(
        analysis: CleaningAnalysis,
    ) -> dict[str, object]:
        return {
            "room_type": analysis.room_type,
            "room_size": analysis.room_size,
            "dirt_severity": analysis.dirt_severity,
            "clutter_multiplier": analysis.clutter_multiplier,
            "identified_obstacles": list(analysis.identified_obstacles),
        }

    @staticmethod
    def _deserialize_cleaning_analysis(
        payload: object,
    ) -> CleaningAnalysis | None:
        if not isinstance(payload, dict):
            return None
        analysis = cast(dict[str, object], payload)
        room_type = analysis.get("room_type")
        room_size = analysis.get("room_size")
        dirt_severity = analysis.get("dirt_severity")
        clutter_multiplier = analysis.get("clutter_multiplier")
        identified_obstacles = analysis.get("identified_obstacles", [])

        if not isinstance(room_type, str) or not isinstance(room_size, str):
            return None
        if (
            not isinstance(dirt_severity, int)
            or isinstance(dirt_severity, bool)
            or not isinstance(clutter_multiplier, int | float)
            or isinstance(clutter_multiplier, bool)
        ):
            return None
        if not isinstance(identified_obstacles, list) or any(
            not isinstance(item, str) for item in identified_obstacles
        ):
            return None

        return CleaningAnalysis(
            room_type=room_type,
            room_size=room_size,
            dirt_severity=dirt_severity,
            clutter_multiplier=float(clutter_multiplier),
            identified_obstacles=cast(list[str], identified_obstacles),
        )

    @staticmethod
    def _serialize_cleaning_estimate_payload(
        estimate: CleaningEstimateResponse,
    ) -> dict[str, object]:
        return {
            "analysis": BookingService._serialize_cleaning_analysis(estimate.analysis),
            "analyses": [
                BookingService._serialize_cleaning_analysis(analysis)
                for analysis in estimate.analyses
            ],
            "estimation": {
                "estimated_time_minutes": estimate.estimation.estimated_time_minutes,
                "special_equipment_needed": list(
                    estimate.estimation.special_equipment_needed
                ),
            },
        }

    @staticmethod
    def _deserialize_cleaning_estimate_payload(
        payload: dict[str, object] | None,
    ) -> CleaningEstimateResponse | None:
        if not payload:
            return None
        analyses_raw = payload.get("analyses")
        analyses: list[CleaningAnalysis] = []
        if isinstance(analyses_raw, list):
            for entry in analyses_raw:
                analysis = BookingService._deserialize_cleaning_analysis(entry)
                if analysis is None:
                    return None
                analyses.append(analysis)

        analysis_raw = payload.get("analysis")
        estimation_raw = payload.get("estimation")
        if analyses:
            primary_analysis = analyses[0]
        else:
            primary_analysis = BookingService._deserialize_cleaning_analysis(
                analysis_raw
            )
            if primary_analysis is None:
                return None
            analyses = [primary_analysis]
        if not isinstance(estimation_raw, dict):
            return None
        estimation = cast(dict[str, object], estimation_raw)
        estimated_time_minutes = estimation.get("estimated_time_minutes")
        special_equipment_needed = estimation.get("special_equipment_needed", [])

        if not isinstance(estimated_time_minutes, int) or isinstance(
            estimated_time_minutes, bool
        ):
            return None
        if not isinstance(special_equipment_needed, list) or any(
            not isinstance(item, str) for item in special_equipment_needed
        ):
            return None
        special_equipment_needed_list = cast(list[str], special_equipment_needed)

        return CleaningEstimateResponse(
            analysis=primary_analysis,
            analyses=analyses,
            estimation=CleaningEstimation(
                estimated_time_minutes=estimated_time_minutes,
                special_equipment_needed=special_equipment_needed_list,
            ),
        )

    @staticmethod
    def _build_mission_brief(
        *,
        estimate: CleaningEstimateResponse | None,
        notes: str | None,
    ) -> str | None:
        sections: list[str] = []
        if estimate is not None:
            sections.append(
                "Estimated cleaning time: "
                f"{estimate.estimation.estimated_time_minutes} minutes."
            )
            identified_obstacles = BookingService._deduplicate_strings(
                [
                    obstacle
                    for analysis in estimate.analyses
                    for obstacle in analysis.identified_obstacles
                ]
            )
            if identified_obstacles:
                sections.append(
                    "Visible obstacles: " + ", ".join(identified_obstacles) + "."
                )
            if estimate.estimation.special_equipment_needed:
                sections.append(
                    "Suggested equipment: "
                    + ", ".join(estimate.estimation.special_equipment_needed)
                    + "."
                )
        if notes:
            cleaned_notes = notes.strip()
            trailing_punctuation = cleaned_notes[-1] if cleaned_notes else ""
            if trailing_punctuation in {".", "!", "?"}:
                sections.append(f"Booking notes: {cleaned_notes}")
            else:
                sections.append(f"Booking notes: {cleaned_notes}.")
        if not sections:
            return None
        return " ".join(sections)

    async def _require_bookable_cleaner(
        self, *, cleaner_id: int
    ) -> CleanerProfileModel:
        cleaner_profile = await self.db_session.get(CleanerProfileModel, cleaner_id)
        if cleaner_profile is None:
            raise BookingValidationError.cleaner_not_bookable(cleaner_id=cleaner_id)
        user = cleaner_profile.user
        if (
            cleaner_profile.background_check_status
            is not CleanerBackgroundCheckStatus.VERIFIED
            or cleaner_profile.hourly_rate_cents is None
            or cleaner_profile.stripe_account_id is None
            or not cleaner_profile.stripe_charges_enabled
            or not cleaner_profile.stripe_payouts_enabled
            or not user.is_active
            or user.deleted_at is not None
        ):
            raise BookingValidationError.cleaner_not_bookable(cleaner_id=cleaner_id)
        return cleaner_profile

    @staticmethod
    def _parse_service_date(value: str) -> datetime.date:
        try:
            return datetime.date.fromisoformat(value)
        except ValueError:
            raise BookingValidationError.invalid_service_date() from None

    @staticmethod
    def _validate_address(data: BookingCheckoutSessionRequest) -> None:
        required_fields = {
            "address_line1": data.address_line1,
            "city": data.city,
            "state": data.state,
            "postal_code": data.postal_code,
        }
        for field_name, value in required_fields.items():
            if not value.strip():
                raise BookingValidationError.address_required(field_name=field_name)

    @staticmethod
    def _validate_hour_range(*, start_hour: int, end_hour: int) -> None:
        if start_hour < 0 or start_hour > 23 or end_hour < 1 or end_hour > 24:
            raise BookingValidationError.invalid_hour_range(
                start_hour=start_hour,
                end_hour=end_hour,
            )
        if start_hour >= end_hour:
            raise BookingValidationError.invalid_hour_range(
                start_hour=start_hour,
                end_hour=end_hour,
            )

    @staticmethod
    def _require_stripe_customer_id(customer_id: str | None) -> str:
        if customer_id is None:
            raise PaymentOperationError.stripe_error(
                detail="Stripe customer id was not persisted."
            )
        return customer_id

    @staticmethod
    def _normalize_optional_text(value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None

    @staticmethod
    def _serialize_address(booking: BookingModel) -> BookingAddressSummary:
        return BookingAddressSummary(
            address_line1=booking.address_line1,
            address_line2=booking.address_line2,
            city=booking.city,
            state=booking.state,
            postal_code=booking.postal_code,
            country_code=booking.country_code,
            formatted=booking.formatted,
            address_instructions=booking.address_instructions,
        )

    @classmethod
    def _serialize_customer_booking(
        cls, booking: BookingModel
    ) -> BookingSummaryResponse:
        cleaner_user = booking.cleaner_profile.user
        return BookingSummaryResponse(
            id=booking.id,
            status=booking.status,
            service_date=booking.service_date,
            start_hour=booking.start_hour,
            end_hour=booking.end_hour,
            duration_hours=booking.duration_hours,
            currency=booking.currency,
            quoted_hourly_rate_cents=booking.quoted_hourly_rate_cents,
            gross_amount_cents=booking.gross_amount_cents,
            platform_fee_cents=booking.platform_fee_cents,
            cleaner_payout_cents=booking.cleaner_payout_cents,
            notes=booking.notes,
            mission_brief=booking.mission_brief,
            cleaning_estimate=cls._deserialize_cleaning_estimate_payload(
                booking.cleaning_estimate_payload_json
            ),
            has_private_photo=bool(cls._get_booking_photo_storage_uris(booking)),
            address=cls._serialize_address(booking),
            cleaner=BookingCleanerSummary(
                cleaner_id=booking.cleaner_profile.id,
                first_name=cleaner_user.first_name,
                last_name=cleaner_user.last_name,
                profile_picture_url=booking.cleaner_profile.profile_picture_url,
            ),
            payment_status=booking.payment.status if booking.payment else None,
            payout_status=booking.payout.status if booking.payout else None,
        )

    @classmethod
    def _serialize_assigned_booking(
        cls, booking: BookingModel
    ) -> AssignedBookingResponse:
        customer_user = booking.customer_profile.user
        return AssignedBookingResponse(
            id=booking.id,
            status=booking.status,
            service_date=booking.service_date,
            start_hour=booking.start_hour,
            end_hour=booking.end_hour,
            duration_hours=booking.duration_hours,
            currency=booking.currency,
            quoted_hourly_rate_cents=booking.quoted_hourly_rate_cents,
            gross_amount_cents=booking.gross_amount_cents,
            platform_fee_cents=booking.platform_fee_cents,
            cleaner_payout_cents=booking.cleaner_payout_cents,
            notes=booking.notes,
            mission_brief=booking.mission_brief,
            address=cls._serialize_address(booking),
            customer=BookingCustomerSummary(
                customer_id=booking.customer_profile.id,
                first_name=customer_user.first_name,
                last_name=customer_user.last_name,
                email=customer_user.email,
                profile_picture_url=booking.customer_profile.profile_picture_url,
            ),
            payment_status=booking.payment.status if booking.payment else None,
            payout_status=booking.payout.status if booking.payout else None,
        )
