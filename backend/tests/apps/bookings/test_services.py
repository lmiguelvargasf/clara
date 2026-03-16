import datetime
from decimal import Decimal
from types import SimpleNamespace
from typing import cast
from unittest.mock import AsyncMock

import pytest
from asyncpg.exceptions import UniqueViolationError
from litestar.datastructures import UploadFile
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

import backend.apps.bookings.services as booking_services
from backend.apps.availability.models import WeeklyScheduleModel
from backend.apps.bookings.models import BookingModel, BookingSlotModel, BookingStatus
from backend.apps.bookings.photo_storage import BookingPhotoStorage
from backend.apps.bookings.schemas import BookingCheckoutSessionRequest
from backend.apps.bookings.services import (
    BookingConflictError,
    BookingRecommendationContext,
    BookingService,
    BookingValidationError,
)
from backend.apps.cleaning_estimator.receipt import build_cleaning_estimate_receipt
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
from backend.apps.payments.services import StripeService
from backend.apps.users.models import (
    CleanerBackgroundCheckStatus,
    CleanerProfileModel,
    CustomerProfileModel,
    CustomerStatus,
    UserModel,
    UserType,
)


class _FakeStripeService(StripeService):
    async def create_customer(
        self,
        *,
        email: str,
        full_name: str,
        customer_profile_id: int,
    ) -> str:
        _ = (email, full_name)
        return f"cus_{customer_profile_id}"

    async def create_checkout_session(
        self,
        *,
        booking: BookingModel,
        payment: PaymentModel,
        customer_id: str,
        cleaner_name: str,
    ) -> tuple[str, str]:
        _ = (booking, payment, customer_id, cleaner_name)
        return ("cs_test_123", "https://checkout.stripe.com/test-session")

    async def create_transfer(
        self, *, booking: BookingModel, destination_account_id: str
    ) -> str:
        _ = (booking, destination_account_id)
        return "tr_test_123"


def _service_day_of_week(value: datetime.date) -> int:
    weekday = value.weekday()
    return 0 if weekday == 6 else weekday + 1


def _future_service_date() -> datetime.date:
    return datetime.datetime.now(datetime.UTC).date() + datetime.timedelta(days=7)


async def _create_customer(
    session,
    *,
    email: str,
) -> UserModel:
    user = UserModel(
        email=email,
        password_hash="hash",
        first_name="Customer",
        last_name="User",
        user_type=UserType.CUSTOMER,
        is_admin=False,
        is_active=True,
    )
    user.customer_profile = CustomerProfileModel(
        phone_number="+15555550123",
        status=CustomerStatus.ACTIVE,
    )
    session.add(user)
    await session.commit()
    await session.refresh(user)
    return user


async def _create_cleaner(
    session,
    *,
    email: str,
    background_check_status: CleanerBackgroundCheckStatus = (
        CleanerBackgroundCheckStatus.VERIFIED
    ),
    hourly_rate_cents: int | None = 5000,
    stripe_account_id: str | None = "acct_test_123",
    stripe_charges_enabled: bool = True,
    stripe_payouts_enabled: bool = True,
    first_name: str = "Casey",
    last_name: str = "Cleaner",
    bio: str | None = "Reliable and detail-oriented.",
    average_rating: Decimal | None = None,
) -> UserModel:
    user = UserModel(
        email=email,
        password_hash="hash",
        first_name=first_name,
        last_name=last_name,
        user_type=UserType.CLEANER,
        is_admin=False,
        is_active=True,
    )
    user.cleaner_profile = CleanerProfileModel(
        phone_number="+15555550124",
        background_check_status=background_check_status,
        identity_document_number="ID-123",
        identity_document_picture_url="file:///tmp/identity.png",
        background_check_consent=True,
        bio=bio,
        hourly_rate_cents=hourly_rate_cents,
        currency="USD",
        stripe_account_id=stripe_account_id,
        stripe_charges_enabled=stripe_charges_enabled,
        stripe_payouts_enabled=stripe_payouts_enabled,
        average_rating=average_rating,
    )
    session.add(user)
    await session.commit()
    await session.refresh(user)
    return user


async def _add_weekly_schedule(
    session,
    *,
    cleaner_profile_id: int,
    service_date: datetime.date,
    start_hour: int,
    end_hour: int,
) -> None:
    session.add(
        WeeklyScheduleModel(
            cleaner_profile_id=cleaner_profile_id,
            day_of_week=_service_day_of_week(service_date),
            is_active=True,
            start_hour=start_hour,
            end_hour=end_hour,
        )
    )
    await session.commit()


@pytest.mark.asyncio
async def test_calculate_price_applies_twenty_percent_platform_fee() -> None:
    price = BookingService.calculate_price(hourly_rate_cents=5000, duration_hours=3)

    assert price.quoted_hourly_rate_cents == 5000
    assert price.gross_amount_cents == 15000
    assert price.platform_fee_cents == 3000
    assert price.cleaner_payout_cents == 12000


@pytest.mark.asyncio
async def test_list_bookable_cleaners_excludes_non_ready_profiles(
    db_sessionmaker,
) -> None:
    async with db_sessionmaker() as session:
        await _create_cleaner(session, email="ready-cleaner@example.com")
        await _create_cleaner(
            session,
            email="pending-cleaner@example.com",
            stripe_account_id="acct_pending_123",
            stripe_payouts_enabled=False,
        )

        cleaners = await BookingService(session).list_bookable_cleaners()

    assert len(cleaners) == 1
    assert cleaners[0].first_name == "Casey"
    assert cleaners[0].hourly_rate_cents == 5000


@pytest.mark.asyncio
async def test_create_checkout_session_persists_booking_payment_and_slots(
    db_sessionmaker,
) -> None:
    service_date = _future_service_date()

    async with db_sessionmaker() as session:
        customer = await _create_customer(session, email="customer@example.com")
        cleaner = await _create_cleaner(session, email="cleaner@example.com")
        assert cleaner.cleaner_profile is not None
        await _add_weekly_schedule(
            session,
            cleaner_profile_id=cleaner.cleaner_profile.id,
            service_date=service_date,
            start_hour=9,
            end_hour=13,
        )

        response = await BookingService(session).create_checkout_session(
            customer_user=customer,
            data=BookingCheckoutSessionRequest(
                cleaner_id=cleaner.cleaner_profile.id,
                service_date=service_date.isoformat(),
                start_hour=9,
                end_hour=12,
                address_line1="123 Main St",
                city="San Francisco",
                state="CA",
                postal_code="94110",
                address_instructions="Gate code 1234",
                notes="Please focus on the kitchen.",
            ),
            stripe_service=_FakeStripeService(),
        )

        booking = await session.get(BookingModel, response.booking_id)
        assert booking is not None
        assert booking.status is BookingStatus.PENDING_PAYMENT
        assert booking.gross_amount_cents == 15000
        assert booking.platform_fee_cents == 3000
        assert booking.cleaner_payout_cents == 12000
        assert booking.address_instructions == "Gate code 1234"
        assert booking.notes == "Please focus on the kitchen."
        assert response.checkout_url == "https://checkout.stripe.com/test-session"

        payment = await session.scalar(
            select(PaymentModel).where(PaymentModel.booking_id == booking.id)
        )
        assert payment is not None
        assert payment.status is PaymentStatus.PENDING
        assert payment.stripe_checkout_session_id == "cs_test_123"
        assert payment.checkout_url == "https://checkout.stripe.com/test-session"

        slot_count = await session.scalar(
            select(func.count())
            .select_from(BookingSlotModel)
            .where(BookingSlotModel.booking_id == booking.id)
        )
        assert slot_count == 3
        assert customer.customer_profile is not None
        assert customer.customer_profile.stripe_customer_id == (
            f"cus_{customer.customer_profile.id}"
        )


@pytest.mark.asyncio
async def test_create_checkout_session_uses_local_day_for_past_date_validation(
    db_sessionmaker,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    service_date = datetime.date(2026, 3, 14)
    monkeypatch.setattr(
        booking_services,
        "_current_local_date",
        lambda: service_date,
    )

    async with db_sessionmaker() as session:
        customer = await _create_customer(
            session,
            email="customer-local-day@example.com",
        )
        cleaner = await _create_cleaner(
            session,
            email="cleaner-local-day@example.com",
        )
        assert cleaner.cleaner_profile is not None
        await _add_weekly_schedule(
            session,
            cleaner_profile_id=cleaner.cleaner_profile.id,
            service_date=service_date,
            start_hour=9,
            end_hour=13,
        )

        response = await BookingService(session).create_checkout_session(
            customer_user=customer,
            data=BookingCheckoutSessionRequest(
                cleaner_id=cleaner.cleaner_profile.id,
                service_date=service_date.isoformat(),
                start_hour=9,
                end_hour=12,
                address_line1="123 Main St",
                city="San Francisco",
                state="CA",
                postal_code="94110",
            ),
            stripe_service=_FakeStripeService(),
        )

        assert response.checkout_url == "https://checkout.stripe.com/test-session"


@pytest.mark.asyncio
async def test_create_checkout_session_rejects_dates_before_local_day(
    db_sessionmaker,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    local_day = datetime.date(2026, 3, 15)
    monkeypatch.setattr(
        booking_services,
        "_current_local_date",
        lambda: local_day,
    )

    async with db_sessionmaker() as session:
        customer = await _create_customer(
            session,
            email="customer-past-local-day@example.com",
        )
        cleaner = await _create_cleaner(
            session,
            email="cleaner-past-local-day@example.com",
        )
        assert cleaner.cleaner_profile is not None
        await _add_weekly_schedule(
            session,
            cleaner_profile_id=cleaner.cleaner_profile.id,
            service_date=local_day - datetime.timedelta(days=1),
            start_hour=9,
            end_hour=13,
        )

        with pytest.raises(
            BookingValidationError,
            match="service_date must not be in the past: 2026-03-14",
        ):
            await BookingService(session).create_checkout_session(
                customer_user=customer,
                data=BookingCheckoutSessionRequest(
                    cleaner_id=cleaner.cleaner_profile.id,
                    service_date="2026-03-14",
                    start_hour=9,
                    end_hour=12,
                    address_line1="123 Main St",
                    city="San Francisco",
                    state="CA",
                    postal_code="94110",
                ),
                stripe_service=_FakeStripeService(),
            )


class _FakeBookingPhotoStorage:
    def __init__(self) -> None:
        self.deleted_storage_uris: list[str] = []
        self.uploaded_payloads: list[bytes] = []

    async def upload_photo(self, upload: UploadFile) -> str:
        await upload.seek(0)
        payload = await upload.read()
        self.uploaded_payloads.append(payload)
        return f"file:///tmp/private-booking-photo-{len(self.uploaded_payloads)}.png"

    async def delete_photo(self, storage_uri: str) -> None:
        self.deleted_storage_uris.append(storage_uri)


class _FakeCleaningEstimatorService:
    async def estimate_from_uploads(
        self, *, uploads: list[UploadFile]
    ) -> SimpleNamespace:
        assert len(uploads) == 2
        uploaded_payloads: list[bytes] = []
        for upload in uploads:
            await upload.seek(0)
            uploaded_payloads.append(await upload.read())
        assert uploaded_payloads == [b"private-room-photo", b"office-photo"]

        kitchen_analysis = CleaningAnalysis(
            room_type="kitchen",
            room_size="large",
            dirt_severity=3,
            clutter_multiplier=1.5,
            identified_obstacles=["grease buildup", "boxes on floor"],
        )
        office_analysis = CleaningAnalysis(
            room_type="office",
            room_size="medium",
            dirt_severity=2,
            clutter_multiplier=1.2,
            identified_obstacles=["paper stacks"],
        )
        return SimpleNamespace(
            estimate=CleaningEstimateResponse(
                analysis=kitchen_analysis,
                analyses=[kitchen_analysis, office_analysis],
                estimation=CleaningEstimation(
                    estimated_time_minutes=180,
                    special_equipment_needed=["degreaser", "mop", "vacuum"],
                ),
            )
        )


@pytest.mark.asyncio
async def test_create_checkout_session_with_photos_persists_private_assets(
    db_sessionmaker,
) -> None:
    service_date = _future_service_date()
    photo_storage = _FakeBookingPhotoStorage()

    async with db_sessionmaker() as session:
        customer = await _create_customer(
            session, email="customer-photo-checkout@example.com"
        )
        cleaner = await _create_cleaner(
            session,
            email="cleaner-photo-checkout@example.com",
        )
        assert cleaner.cleaner_profile is not None
        await _add_weekly_schedule(
            session,
            cleaner_profile_id=cleaner.cleaner_profile.id,
            service_date=service_date,
            start_hour=9,
            end_hour=13,
        )

        response = await BookingService(session).create_checkout_session(
            customer_user=customer,
            data=BookingCheckoutSessionRequest(
                cleaner_id=cleaner.cleaner_profile.id,
                service_date=service_date.isoformat(),
                start_hour=9,
                end_hour=12,
                address_line1="123 Main St",
                city="San Francisco",
                state="CA",
                postal_code="94110",
                notes="Please focus on the stove and floors.",
            ),
            stripe_service=_FakeStripeService(),
            photo_uploads=[
                UploadFile(
                    content_type="image/png",
                    filename="room.png",
                    file_data=b"private-room-photo",
                ),
                UploadFile(
                    content_type="image/png",
                    filename="office.png",
                    file_data=b"office-photo",
                ),
            ],
            photo_storage=cast(BookingPhotoStorage, photo_storage),
            cleaning_estimator_service=cast(
                CleaningEstimatorService,
                _FakeCleaningEstimatorService(),
            ),
        )

        booking = await session.get(BookingModel, response.booking_id)
        assert booking is not None
        assert booking.cleaning_photo_storage_uri == (
            "file:///tmp/private-booking-photo-1.png"
        )
        assert booking.cleaning_photo_storage_uris_json == [
            "file:///tmp/private-booking-photo-1.png",
            "file:///tmp/private-booking-photo-2.png",
        ]
        assert booking.cleaning_estimate_payload_json == {
            "analysis": {
                "room_type": "kitchen",
                "room_size": "large",
                "dirt_severity": 3,
                "clutter_multiplier": 1.5,
                "identified_obstacles": ["grease buildup", "boxes on floor"],
            },
            "analyses": [
                {
                    "room_type": "kitchen",
                    "room_size": "large",
                    "dirt_severity": 3,
                    "clutter_multiplier": 1.5,
                    "identified_obstacles": ["grease buildup", "boxes on floor"],
                },
                {
                    "room_type": "office",
                    "room_size": "medium",
                    "dirt_severity": 2,
                    "clutter_multiplier": 1.2,
                    "identified_obstacles": ["paper stacks"],
                },
            ],
            "estimation": {
                "estimated_time_minutes": 180,
                "special_equipment_needed": ["degreaser", "mop", "vacuum"],
            },
        }
        assert booking.mission_brief == (
            "Estimated cleaning time: 180 minutes. "
            "Visible obstacles: grease buildup, boxes on floor, paper stacks. "
            "Suggested equipment: degreaser, mop, vacuum. "
            "Booking notes: Please focus on the stove and floors."
        )
        assert photo_storage.uploaded_payloads == [
            b"private-room-photo",
            b"office-photo",
        ]
        assert photo_storage.deleted_storage_uris == []


@pytest.mark.asyncio
async def test_create_checkout_session_reuses_signed_photo_estimate_receipt(
    db_sessionmaker,
) -> None:
    service_date = _future_service_date()
    photo_storage = _FakeBookingPhotoStorage()
    kitchen_analysis = CleaningAnalysis(
        room_type="kitchen",
        room_size="large",
        dirt_severity=3,
        clutter_multiplier=1.5,
        identified_obstacles=["grease buildup", "boxes on floor"],
    )
    office_analysis = CleaningAnalysis(
        room_type="office",
        room_size="medium",
        dirt_severity=2,
        clutter_multiplier=1.2,
        identified_obstacles=["paper stacks"],
    )
    estimate = CleaningEstimateResponse(
        analysis=kitchen_analysis,
        analyses=[kitchen_analysis, office_analysis],
        estimation=CleaningEstimation(
            estimated_time_minutes=180,
            special_equipment_needed=["degreaser", "mop", "vacuum"],
        ),
    )
    estimator = SimpleNamespace(
        estimate_from_uploads=AsyncMock(return_value=SimpleNamespace(estimate=estimate))
    )

    async with db_sessionmaker() as session:
        customer = await _create_customer(
            session, email="customer-photo-receipt@example.com"
        )
        cleaner = await _create_cleaner(
            session,
            email="cleaner-photo-receipt@example.com",
        )
        assert cleaner.cleaner_profile is not None
        await _add_weekly_schedule(
            session,
            cleaner_profile_id=cleaner.cleaner_profile.id,
            service_date=service_date,
            start_hour=9,
            end_hour=13,
        )

        response = await BookingService(session).create_checkout_session(
            customer_user=customer,
            data=BookingCheckoutSessionRequest(
                cleaner_id=cleaner.cleaner_profile.id,
                service_date=service_date.isoformat(),
                start_hour=9,
                end_hour=12,
                address_line1="123 Main St",
                city="San Francisco",
                state="CA",
                postal_code="94110",
                notes="Please focus on the stove and floors.",
                cleaning_estimate_receipt=build_cleaning_estimate_receipt(estimate),
            ),
            stripe_service=_FakeStripeService(),
            photo_uploads=[
                UploadFile(
                    content_type="image/png",
                    filename="room.png",
                    file_data=b"private-room-photo",
                ),
                UploadFile(
                    content_type="image/png",
                    filename="office.png",
                    file_data=b"office-photo",
                ),
            ],
            photo_storage=cast(BookingPhotoStorage, photo_storage),
            cleaning_estimator_service=cast(CleaningEstimatorService, estimator),
        )

        booking = await session.get(BookingModel, response.booking_id)
        assert booking is not None
        assert booking.cleaning_estimate_payload_json == {
            "analysis": {
                "room_type": "kitchen",
                "room_size": "large",
                "dirt_severity": 3,
                "clutter_multiplier": 1.5,
                "identified_obstacles": ["grease buildup", "boxes on floor"],
            },
            "analyses": [
                {
                    "room_type": "kitchen",
                    "room_size": "large",
                    "dirt_severity": 3,
                    "clutter_multiplier": 1.5,
                    "identified_obstacles": ["grease buildup", "boxes on floor"],
                },
                {
                    "room_type": "office",
                    "room_size": "medium",
                    "dirt_severity": 2,
                    "clutter_multiplier": 1.2,
                    "identified_obstacles": ["paper stacks"],
                },
            ],
            "estimation": {
                "estimated_time_minutes": 180,
                "special_equipment_needed": ["degreaser", "mop", "vacuum"],
            },
        }
        assert booking.mission_brief == (
            "Estimated cleaning time: 180 minutes. "
            "Visible obstacles: grease buildup, boxes on floor, paper stacks. "
            "Suggested equipment: degreaser, mop, vacuum. "
            "Booking notes: Please focus on the stove and floors."
        )
        assert photo_storage.uploaded_payloads == [
            b"private-room-photo",
            b"office-photo",
        ]
        estimator.estimate_from_uploads.assert_not_awaited()


@pytest.mark.asyncio
async def test_create_checkout_session_rejects_slot_conflicts(db_sessionmaker) -> None:
    service_date = _future_service_date()

    async with db_sessionmaker() as session:
        first_customer = await _create_customer(
            session, email="customer-one@example.com"
        )
        second_customer = await _create_customer(
            session, email="customer-two@example.com"
        )
        cleaner = await _create_cleaner(session, email="cleaner@example.com")
        assert cleaner.cleaner_profile is not None
        await _add_weekly_schedule(
            session,
            cleaner_profile_id=cleaner.cleaner_profile.id,
            service_date=service_date,
            start_hour=9,
            end_hour=13,
        )

        service = BookingService(session)
        request = BookingCheckoutSessionRequest(
            cleaner_id=cleaner.cleaner_profile.id,
            service_date=service_date.isoformat(),
            start_hour=9,
            end_hour=12,
            address_line1="123 Main St",
            city="San Francisco",
            state="CA",
            postal_code="94110",
        )

        await service.create_checkout_session(
            customer_user=first_customer,
            data=request,
            stripe_service=_FakeStripeService(),
        )

        with pytest.raises(BookingConflictError):
            await service.create_checkout_session(
                customer_user=second_customer,
                data=request,
                stripe_service=_FakeStripeService(),
            )


@pytest.mark.asyncio
async def test_create_checkout_session_reraises_non_slot_integrity_errors(
    db_sessionmaker,
) -> None:
    service_date = _future_service_date()

    async with db_sessionmaker() as session:
        customer = await _create_customer(session, email="customer@example.com")
        cleaner = await _create_cleaner(session, email="cleaner@example.com")
        assert cleaner.cleaner_profile is not None
        await _add_weekly_schedule(
            session,
            cleaner_profile_id=cleaner.cleaner_profile.id,
            service_date=service_date,
            start_hour=9,
            end_hour=13,
        )

        original_flush = session.flush

        class _OtherConstraintViolationError(Exception):
            sqlstate = UniqueViolationError.sqlstate
            constraint_name = "uq_booking_some_other_constraint"

        session.flush = AsyncMock(
            side_effect=[
                None,
                IntegrityError("INSERT", {}, _OtherConstraintViolationError()),
            ]
        )
        try:
            with pytest.raises(IntegrityError):
                await BookingService(session).create_checkout_session(
                    customer_user=customer,
                    data=BookingCheckoutSessionRequest(
                        cleaner_id=cleaner.cleaner_profile.id,
                        service_date=service_date.isoformat(),
                        start_hour=9,
                        end_hour=12,
                        address_line1="123 Main St",
                        city="San Francisco",
                        state="CA",
                        postal_code="94110",
                    ),
                    stripe_service=_FakeStripeService(),
                )
        finally:
            session.flush = original_flush


def test_identifies_booking_slot_conflict_constraint() -> None:
    class _SlotConstraintViolationError(Exception):
        sqlstate = UniqueViolationError.sqlstate
        constraint_name = "uq_booking_slot_cleaner_date_hour"

    exc = IntegrityError("INSERT", {}, _SlotConstraintViolationError())

    assert BookingService._is_booking_slot_conflict(exc) is True


def test_ignores_non_slot_conflict_constraint() -> None:
    class _OtherConstraintViolationError(Exception):
        sqlstate = UniqueViolationError.sqlstate
        constraint_name = "uq_booking_other"

    exc = IntegrityError("INSERT", {}, _OtherConstraintViolationError())

    assert BookingService._is_booking_slot_conflict(exc) is False


@pytest.mark.asyncio
async def test_recommend_bookable_cleaners_ranks_best_fit_budget_and_fastest(
    db_sessionmaker,
) -> None:
    today = datetime.datetime.now(datetime.UTC).date()
    fastest_date = today + datetime.timedelta(days=1)
    budget_date = today + datetime.timedelta(days=2)
    best_fit_date = today + datetime.timedelta(days=3)

    async with db_sessionmaker() as session:
        best_fit = await _create_cleaner(
            session,
            email="jordan@example.com",
            first_name="Jordan",
            last_name="Sparkle",
            bio="Kitchen grease specialist with deep clean experience.",
            hourly_rate_cents=6000,
            average_rating=Decimal("4.90"),
            stripe_account_id="acct_jordan_123",
        )
        budget = await _create_cleaner(
            session,
            email="ben@example.com",
            first_name="Ben",
            last_name="Budget",
            bio="Efficient standard cleaning for busy homes.",
            hourly_rate_cents=4000,
            average_rating=Decimal("4.10"),
            stripe_account_id="acct_ben_123",
        )
        fastest = await _create_cleaner(
            session,
            email="fran@example.com",
            first_name="Fran",
            last_name="Flash",
            bio="Fast turnarounds and reliable recurring visits.",
            hourly_rate_cents=5000,
            average_rating=Decimal("4.60"),
            stripe_account_id="acct_fran_123",
        )
        assert best_fit.cleaner_profile is not None
        assert budget.cleaner_profile is not None
        assert fastest.cleaner_profile is not None
        await _add_weekly_schedule(
            session,
            cleaner_profile_id=best_fit.cleaner_profile.id,
            service_date=best_fit_date,
            start_hour=9,
            end_hour=13,
        )
        await _add_weekly_schedule(
            session,
            cleaner_profile_id=budget.cleaner_profile.id,
            service_date=budget_date,
            start_hour=11,
            end_hour=15,
        )
        await _add_weekly_schedule(
            session,
            cleaner_profile_id=fastest.cleaner_profile.id,
            service_date=fastest_date,
            start_hour=8,
            end_hour=12,
        )

        recommendations = await BookingService(session).recommend_bookable_cleaners(
            context=BookingRecommendationContext(
                preferred_cleaner_name="Jordan",
                estimated_time_minutes=150,
                budget_cap_cents=13000,
                context_summary="Kitchen grease and deep cleaning help needed.",
                identified_obstacles=("grease buildup",),
            )
        )

    assert [recommendation.label for recommendation in recommendations] == [
        "best_fit",
        "budget",
        "fastest",
    ]
    assert recommendations[0].cleaner_id == best_fit.cleaner_profile.id
    assert recommendations[0].rationale == "Matches the requested cleaner."
    assert recommendations[1].cleaner_id == budget.cleaner_profile.id
    assert recommendations[1].rationale == "Lowest total within the current budget."
    assert recommendations[2].cleaner_id == fastest.cleaner_profile.id
    assert recommendations[2].rationale == "Earliest available visit window."


def test_recommend_bookable_cleaners_requires_duration_context() -> None:
    with pytest.raises(BookingValidationError) as exc_info:
        BookingService._resolve_recommendation_duration(BookingRecommendationContext())

    assert str(exc_info.value) == (
        "Recommendations need either a selected time window or a cleaning estimate."
    )


@pytest.mark.asyncio
async def test_complete_booking_creates_payout_after_payment_succeeds(
    db_sessionmaker,
) -> None:
    service_date = _future_service_date()

    async with db_sessionmaker() as session:
        customer = await _create_customer(session, email="customer@example.com")
        cleaner = await _create_cleaner(session, email="cleaner@example.com")
        assert customer.customer_profile is not None
        assert cleaner.cleaner_profile is not None
        booking = BookingModel(
            customer_profile_id=customer.customer_profile.id,
            cleaner_profile_id=cleaner.cleaner_profile.id,
            service_date=service_date,
            start_hour=9,
            end_hour=12,
            duration_hours=3,
            address_line1="123 Main St",
            address_line2=None,
            city="San Francisco",
            state="CA",
            postal_code="94110",
            country_code="US",
            formatted=None,
            address_instructions=None,
            notes=None,
            status=BookingStatus.CONFIRMED,
            currency="USD",
            quoted_hourly_rate_cents=5000,
            gross_amount_cents=15000,
            platform_fee_cents=3000,
            cleaner_payout_cents=12000,
        )
        payment = PaymentModel(
            booking=booking,
            status=PaymentStatus.SUCCEEDED,
            amount_cents=15000,
            currency="USD",
        )
        session.add_all([booking, payment])
        await session.commit()

        response = await BookingService(session).complete_booking(
            cleaner_user=cleaner,
            booking_id=booking.id,
            stripe_service=_FakeStripeService(),
        )

        assert response.status == BookingStatus.COMPLETED
        assert response.payout_status is PayoutStatus.SUCCEEDED
        payout = await session.scalar(
            select(PayoutModel).where(PayoutModel.booking_id == booking.id)
        )
        assert payout is not None
        assert payout.status is PayoutStatus.SUCCEEDED
        assert payout.stripe_transfer_id == "tr_test_123"
