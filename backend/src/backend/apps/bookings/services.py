import datetime
from dataclasses import dataclass

from asyncpg.exceptions import UniqueViolationError
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.apps.availability.services import AvailabilityService
from backend.apps.bookings.models import BookingModel, BookingSlotModel, BookingStatus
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


@dataclass(frozen=True)
class PriceBreakdown:
    quoted_hourly_rate_cents: int
    gross_amount_cents: int
    platform_fee_cents: int
    cleaner_payout_cents: int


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


class BookingConflictError(BookingError):
    @classmethod
    def slot_unavailable(cls) -> BookingConflictError:
        return cls("The selected booking slot is no longer available.")


class BookingNotFoundError(BookingError):
    @classmethod
    def booking_not_found(cls, *, booking_id: int) -> BookingNotFoundError:
        return cls(f"Booking not found: {booking_id}.")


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

    async def list_bookable_cleaners(self) -> list[BookableCleanerResponse]:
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
        cleaners: list[BookableCleanerResponse] = []
        for cleaner_profile, user in rows.tuples():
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
    ) -> BookingCheckoutSessionResponse:
        customer_profile = self.require_customer_profile(customer_user)
        cleaner_profile = await self._require_bookable_cleaner(
            cleaner_id=data.cleaner_id
        )
        service_date = self._parse_service_date(data.service_date)
        self._validate_address(data)
        self._validate_hour_range(start_hour=data.start_hour, end_hour=data.end_hour)
        if service_date < datetime.datetime.now(datetime.UTC).date():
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
            if self._is_booking_slot_conflict(exc):
                raise BookingConflictError.slot_unavailable() from None
            raise
        except Exception:
            await self.db_session.rollback()
            raise

        return BookingCheckoutSessionResponse(
            booking_id=booking.id,
            checkout_url=payment.checkout_url or "",
        )

    async def get_customer_booking(
        self,
        *,
        customer_user: UserModel,
        booking_id: int,
    ) -> BookingSummaryResponse:
        customer_profile = self.require_customer_profile(customer_user)
        booking = await self.db_session.scalar(
            select(BookingModel).where(
                BookingModel.id == booking_id,
                BookingModel.customer_profile_id == customer_profile.id,
            )
        )
        if booking is None:
            raise BookingNotFoundError.booking_not_found(booking_id=booking_id)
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
