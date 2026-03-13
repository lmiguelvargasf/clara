import datetime

import pytest
from asyncpg.exceptions import UniqueViolationError
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from backend.apps.bookings.models import BookingModel, BookingSlotModel, BookingStatus
from backend.apps.payments.models import PaymentModel, PaymentStatus, StripeEventModel
from backend.apps.payments.services import PaymentService, StripeService
from backend.apps.users.models import (
    CleanerBackgroundCheckStatus,
    CleanerProfileModel,
    CustomerProfileModel,
    CustomerStatus,
    UserModel,
    UserType,
)


class _StubStripeService(StripeService):
    def __init__(self, event: dict[str, object]) -> None:
        self.event = event

    def construct_platform_event(
        self,
        *,
        payload: bytes,
        signature: str | None,
    ) -> dict[str, object]:
        _ = (payload, signature)
        return self.event

    def construct_connect_event(
        self,
        *,
        payload: bytes,
        signature: str | None,
    ) -> dict[str, object]:
        _ = (payload, signature)
        return self.event


def _future_service_date() -> datetime.date:
    return datetime.datetime.now(datetime.UTC).date() + datetime.timedelta(days=7)


async def _create_customer_and_cleaner(session) -> tuple[UserModel, UserModel]:
    customer = UserModel(
        email="customer@example.com",
        password_hash="hash",
        first_name="Customer",
        last_name="User",
        user_type=UserType.CUSTOMER,
        is_admin=False,
        is_active=True,
    )
    customer.customer_profile = CustomerProfileModel(
        phone_number="+15555550123",
        status=CustomerStatus.ACTIVE,
    )
    cleaner = UserModel(
        email="cleaner@example.com",
        password_hash="hash",
        first_name="Casey",
        last_name="Cleaner",
        user_type=UserType.CLEANER,
        is_admin=False,
        is_active=True,
    )
    cleaner.cleaner_profile = CleanerProfileModel(
        phone_number="+15555550124",
        background_check_status=CleanerBackgroundCheckStatus.VERIFIED,
        identity_document_number="ID-123",
        identity_document_picture_url="file:///tmp/identity.png",
        background_check_consent=True,
        bio="Reliable and detail-oriented.",
        hourly_rate_cents=5000,
        currency="USD",
        stripe_account_id="acct_test_123",
        stripe_charges_enabled=False,
        stripe_payouts_enabled=False,
    )
    session.add_all([customer, cleaner])
    await session.commit()
    await session.refresh(customer)
    await session.refresh(cleaner)
    return customer, cleaner


async def _create_booking_with_payment(
    session,
    *,
    booking_status: BookingStatus = BookingStatus.PENDING_PAYMENT,
    payment_status: PaymentStatus = PaymentStatus.PENDING,
) -> tuple[BookingModel, PaymentModel, CleanerProfileModel]:
    service_date = _future_service_date()
    customer, cleaner = await _create_customer_and_cleaner(session)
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
        status=booking_status,
        currency="USD",
        quoted_hourly_rate_cents=5000,
        gross_amount_cents=15000,
        platform_fee_cents=3000,
        cleaner_payout_cents=12000,
    )
    booking.slots = [
        BookingSlotModel(
            cleaner_profile_id=cleaner.cleaner_profile.id,
            service_date=service_date,
            hour=9,
        ),
        BookingSlotModel(
            cleaner_profile_id=cleaner.cleaner_profile.id,
            service_date=service_date,
            hour=10,
        ),
        BookingSlotModel(
            cleaner_profile_id=cleaner.cleaner_profile.id,
            service_date=service_date,
            hour=11,
        ),
    ]
    payment = PaymentModel(
        booking=booking,
        status=payment_status,
        stripe_checkout_session_id="cs_test_123",
        stripe_payment_intent_id="pi_test_123",
        amount_cents=15000,
        currency="USD",
    )
    session.add_all([booking, payment])
    await session.commit()
    await session.refresh(booking)
    await session.refresh(payment)
    return booking, payment, cleaner.cleaner_profile


@pytest.mark.asyncio
async def test_checkout_session_completed_confirms_booking(db_sessionmaker) -> None:
    async with db_sessionmaker() as session:
        booking, payment, _cleaner_profile = await _create_booking_with_payment(session)
        service = PaymentService(
            session,
            stripe_service=_StubStripeService(
                {
                    "id": "evt_checkout_completed",
                    "type": "checkout.session.completed",
                    "account": None,
                    "livemode": False,
                    "data": {
                        "object": {
                            "id": "cs_test_123",
                            "payment_intent": "pi_test_123",
                        }
                    },
                }
            ),
        )

        await service.handle_platform_webhook(payload=b"{}", signature="sig_test")

        await session.refresh(booking)
        await session.refresh(payment)
        assert booking.status is BookingStatus.CONFIRMED
        assert payment.status is PaymentStatus.SUCCEEDED
        assert payment.paid_at is not None


@pytest.mark.asyncio
async def test_checkout_session_expired_cancels_booking_and_releases_slots(
    db_sessionmaker,
) -> None:
    async with db_sessionmaker() as session:
        booking, payment, _cleaner_profile = await _create_booking_with_payment(session)
        service = PaymentService(
            session,
            stripe_service=_StubStripeService(
                {
                    "id": "evt_checkout_expired",
                    "type": "checkout.session.expired",
                    "account": None,
                    "livemode": False,
                    "data": {
                        "object": {
                            "id": "cs_test_123",
                        }
                    },
                }
            ),
        )

        await service.handle_platform_webhook(payload=b"{}", signature="sig_test")

        await session.refresh(booking)
        await session.refresh(payment)
        assert booking.status is BookingStatus.CANCELLED
        assert payment.status is PaymentStatus.EXPIRED
        remaining_slots = await session.scalar(
            select(func.count())
            .select_from(BookingSlotModel)
            .where(BookingSlotModel.booking_id == booking.id)
        )
        assert remaining_slots == 0


@pytest.mark.asyncio
async def test_charge_refunded_marks_booking_refunded_and_releases_slots(
    db_sessionmaker,
) -> None:
    async with db_sessionmaker() as session:
        booking, payment, _cleaner_profile = await _create_booking_with_payment(
            session,
            booking_status=BookingStatus.CONFIRMED,
            payment_status=PaymentStatus.SUCCEEDED,
        )
        service = PaymentService(
            session,
            stripe_service=_StubStripeService(
                {
                    "id": "evt_charge_refunded",
                    "type": "charge.refunded",
                    "account": None,
                    "livemode": False,
                    "data": {
                        "object": {
                            "id": "ch_test_123",
                            "payment_intent": "pi_test_123",
                        }
                    },
                }
            ),
        )

        await service.handle_platform_webhook(payload=b"{}", signature="sig_test")

        await session.refresh(booking)
        await session.refresh(payment)
        assert booking.status is BookingStatus.REFUNDED
        assert payment.status is PaymentStatus.REFUNDED
        assert payment.stripe_charge_id == "ch_test_123"
        assert payment.refunded_at is not None
        remaining_slots = await session.scalar(
            select(func.count())
            .select_from(BookingSlotModel)
            .where(BookingSlotModel.booking_id == booking.id)
        )
        assert remaining_slots == 0


@pytest.mark.asyncio
async def test_account_updated_syncs_connected_account_flags(db_sessionmaker) -> None:
    async with db_sessionmaker() as session:
        _booking, _payment, cleaner_profile = await _create_booking_with_payment(
            session
        )
        service = PaymentService(
            session,
            stripe_service=_StubStripeService(
                {
                    "id": "evt_account_updated",
                    "type": "account.updated",
                    "account": "acct_test_123",
                    "livemode": False,
                    "data": {
                        "object": {
                            "id": "acct_test_123",
                            "charges_enabled": True,
                            "payouts_enabled": True,
                        }
                    },
                }
            ),
        )

        await service.handle_connect_webhook(payload=b"{}", signature="sig_test")

        await session.refresh(cleaner_profile)
        assert cleaner_profile.stripe_charges_enabled is True
        assert cleaner_profile.stripe_payouts_enabled is True
        event = await session.scalar(
            select(StripeEventModel).where(
                StripeEventModel.stripe_event_id == "evt_account_updated"
            )
        )
        assert event is not None
        assert event.processed_at is not None


def test_identifies_stripe_event_unique_violation() -> None:
    class _StripeEventConstraintViolationError(Exception):
        sqlstate = UniqueViolationError.sqlstate
        constraint_name = "ix_stripe_event_stripe_event_id"

    exc = IntegrityError("INSERT", {}, _StripeEventConstraintViolationError())

    assert PaymentService._is_stripe_event_unique_violation(exc) is True


def test_ignores_non_stripe_event_integrity_errors() -> None:
    class _OtherConstraintViolationError(Exception):
        sqlstate = UniqueViolationError.sqlstate
        constraint_name = "uq_payment_other"

    exc = IntegrityError("INSERT", {}, _OtherConstraintViolationError())

    assert PaymentService._is_stripe_event_unique_violation(exc) is False
