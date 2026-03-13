import datetime
from unittest.mock import AsyncMock

import pytest
from asyncpg.exceptions import UniqueViolationError
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from backend.apps.availability.models import WeeklyScheduleModel
from backend.apps.bookings.models import BookingModel, BookingSlotModel, BookingStatus
from backend.apps.bookings.schemas import BookingCheckoutSessionRequest
from backend.apps.bookings.services import (
    BookingConflictError,
    BookingService,
)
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
) -> UserModel:
    user = UserModel(
        email=email,
        password_hash="hash",
        first_name="Casey",
        last_name="Cleaner",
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
        bio="Reliable and detail-oriented.",
        hourly_rate_cents=hourly_rate_cents,
        currency="USD",
        stripe_account_id=stripe_account_id,
        stripe_charges_enabled=stripe_charges_enabled,
        stripe_payouts_enabled=stripe_payouts_enabled,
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
