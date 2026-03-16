import datetime
import logging
from typing import cast

import pytest
import stripe
from asyncpg.exceptions import UniqueViolationError
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from backend.apps.bookings.models import BookingModel, BookingSlotModel, BookingStatus
from backend.apps.payments.models import PaymentModel, PaymentStatus, StripeEventModel
from backend.apps.payments.notifications import BookingNotificationService
from backend.apps.payments.schemas import ConnectOnboardingLinkRequest
from backend.apps.payments.services import (
    ConnectAccountStatus,
    ConnectOnboardingPrefill,
    PaymentAccessError,
    PaymentOperationError,
    PaymentService,
    PaymentValidationError,
    StripeService,
    _is_at_least_years_old,
    _resolve_public_business_profile_url,
)
from backend.apps.users.models import (
    CleanerBackgroundCheckStatus,
    CleanerProfileModel,
    CustomerProfileModel,
    CustomerStatus,
    UserModel,
    UserType,
)
from backend.config.base import settings

_TEST_RESEND_SEND_FAILED = "Resend send failed."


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
        return cast("dict[str, object]", self.__dict__["event"])

    def construct_connect_event(
        self,
        *,
        payload: bytes,
        signature: str | None,
    ) -> dict[str, object]:
        _ = (payload, signature)
        return cast("dict[str, object]", self.__dict__["event"])


class _StubConnectStripeService(StripeService):
    def __init__(self) -> None:
        self.last_prefill: ConnectOnboardingPrefill | None = None
        self.last_return_path: str | None = None
        self.last_retrieved_account_id: str | None = None
        self.last_deleted_account_id: str | None = None
        self.account_id_to_return = "acct_prefilled_123"
        self.charges_enabled_to_return = False
        self.payouts_enabled_to_return = False
        self.charges_enabled_from_retrieve = False
        self.payouts_enabled_from_retrieve = False
        self.payout_status_from_retrieve = "action_required"
        self.disabled_reason_from_retrieve: str | None = None

    async def ensure_connected_account(
        self,
        *,
        cleaner_profile: CleanerProfileModel,
        user: UserModel,
        prefill: ConnectOnboardingPrefill | None = None,
    ) -> tuple[str, bool, bool]:
        _ = (cleaner_profile, user)
        self.last_prefill = prefill
        return (
            self.account_id_to_return,
            self.charges_enabled_to_return,
            self.payouts_enabled_to_return,
        )

    async def create_account_link(
        self,
        *,
        account_id: str,
        return_path: str | None = None,
    ) -> str:
        assert account_id == self.account_id_to_return
        self.last_return_path = return_path
        return "https://connect.stripe.com/test-onboarding"

    async def retrieve_connected_account_status(
        self,
        *,
        account_id: str,
    ) -> ConnectAccountStatus:
        self.last_retrieved_account_id = account_id
        return ConnectAccountStatus(
            stripe_account_id=account_id,
            charges_enabled=self.charges_enabled_from_retrieve,
            payouts_enabled=self.payouts_enabled_from_retrieve,
            payout_status=self.payout_status_from_retrieve,
            disabled_reason=self.disabled_reason_from_retrieve,
        )

    async def delete_connected_account(
        self,
        *,
        account_id: str,
    ) -> None:
        self.last_deleted_account_id = account_id


class _FakeAccountLinksResource:
    def __init__(self) -> None:
        self.last_params: dict[str, object] | None = None

    def create(self, params: dict[str, object]) -> dict[str, object]:
        self.last_params = params
        return {"url": "https://connect.stripe.com/test-onboarding"}


class _FakeStripeClient:
    def __init__(self, account_links: _FakeAccountLinksResource) -> None:
        self.v1 = type(
            "_FakeV1",
            (),
            {"account_links": account_links},
        )()


class _StubAccountLinkStripeService(StripeService):
    def __init__(self) -> None:
        self.account_links = _FakeAccountLinksResource()

    def _build_client(self) -> stripe.StripeClient:
        return cast("stripe.StripeClient", _FakeStripeClient(self.account_links))


class _FakeCheckoutSessionsResource:
    def __init__(self) -> None:
        self.last_params: dict[str, object] | None = None
        self.all_params: list[dict[str, object]] = []
        self.fail_first_request = False
        self.first_error_message = "Invalid string for description"
        self.first_error_param = "line_items[0][price_data][product_data][description]"

    def create(self, params: dict[str, object]) -> dict[str, object]:
        self.last_params = params
        self.all_params.append(params)
        if self.fail_first_request and len(self.all_params) == 1:
            raise stripe.InvalidRequestError(
                self.first_error_message,
                self.first_error_param,
            )
        return {
            "id": "cs_checkout_test_123",
            "url": "https://checkout.stripe.com/c/pay/test-session",
        }


class _FakeCheckoutStripeClient:
    def __init__(self, checkout_sessions: _FakeCheckoutSessionsResource) -> None:
        checkout = type("_FakeCheckout", (), {"sessions": checkout_sessions})()
        self.v1 = type("_FakeV1", (), {"checkout": checkout})()


class _StubCheckoutStripeService(StripeService):
    def __init__(self) -> None:
        self.checkout_sessions = _FakeCheckoutSessionsResource()

    def _build_client(self) -> stripe.StripeClient:
        return cast(
            "stripe.StripeClient",
            _FakeCheckoutStripeClient(self.checkout_sessions),
        )


class _CapturingBookingNotificationService(BookingNotificationService):
    def __init__(
        self,
        *,
        api_key: str | None = "re_test_123",
        from_email: str | None = "Clara <onboarding@resend.dev>",
        fail_on_idempotency_key: str | None = None,
    ) -> None:
        super().__init__(api_key=api_key, from_email=from_email)
        self.sent_messages: list[dict[str, str]] = []
        self.fail_on_idempotency_key = fail_on_idempotency_key
        self.failed_keys: set[str] = set()

    def _send_email_message(self, message) -> None:
        self.sent_messages.append(
            {
                "recipient_email": message.recipient_email,
                "subject": message.subject,
                "html_body": message.html_body,
                "text_body": message.text_body,
                "idempotency_key": message.idempotency_key,
            }
        )
        if (
            self.fail_on_idempotency_key is not None
            and message.idempotency_key == self.fail_on_idempotency_key
            and message.idempotency_key not in self.failed_keys
        ):
            self.failed_keys.add(message.idempotency_key)
            raise RuntimeError(_TEST_RESEND_SEND_FAILED)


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


async def _create_cleaner(
    session,
    *,
    background_check_status: CleanerBackgroundCheckStatus,
    stripe_account_id: str | None = None,
) -> UserModel:
    cleaner = UserModel(
        email="cleaner-only@example.com",
        password_hash="hash",
        first_name="Casey",
        last_name="Cleaner",
        user_type=UserType.CLEANER,
        is_admin=False,
        is_active=True,
    )
    cleaner.cleaner_profile = CleanerProfileModel(
        phone_number="+15555550124",
        background_check_status=background_check_status,
        identity_document_number="ID-123",
        identity_document_picture_url="file:///tmp/identity.png",
        background_check_consent=True,
        bio="Reliable and detail-oriented.",
        hourly_rate_cents=None,
        currency="USD",
        stripe_account_id=stripe_account_id,
        stripe_charges_enabled=False,
        stripe_payouts_enabled=False,
    )
    session.add(cleaner)
    await session.commit()
    await session.refresh(cleaner)
    return cleaner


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
async def test_checkout_session_completed_confirms_booking_and_sends_notifications(
    db_sessionmaker,
) -> None:
    async with db_sessionmaker() as session:
        booking, payment, _cleaner_profile = await _create_booking_with_payment(session)
        booking.address_instructions = "Ring the side doorbell."
        booking.notes = "Please focus on the kitchen and bathrooms."
        booking.mission_brief = "Bring supplies for a deeper clean."
        await session.commit()

        notification_service = _CapturingBookingNotificationService()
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
            notification_service=notification_service,
        )

        await service.handle_platform_webhook(payload=b"{}", signature="sig_test")

        await session.refresh(booking)
        await session.refresh(payment)
        assert booking.status is BookingStatus.CONFIRMED
        assert payment.status is PaymentStatus.SUCCEEDED
        assert payment.paid_at is not None
        assert len(notification_service.sent_messages) == 2

        customer_message = next(
            message
            for message in notification_service.sent_messages
            if message["recipient_email"] == "customer@example.com"
        )
        cleaner_message = next(
            message
            for message in notification_service.sent_messages
            if message["recipient_email"] == "cleaner@example.com"
        )
        customer_detail_url = (
            f"{settings.frontend_base_url.rstrip('/')}/bookings/{booking.id}"
        )
        cleaner_detail_url = (
            f"{settings.frontend_base_url.rstrip('/')}"
            f"/cleaner/bookings/assigned/{booking.id}"
        )

        assert customer_message["subject"] == "Your Clara cleaning is confirmed"
        assert customer_message["idempotency_key"] == (
            f"booking-confirmed/{booking.id}/customer"
        )
        assert customer_detail_url in customer_message["html_body"]
        assert customer_detail_url in customer_message["text_body"]
        assert "At a glance" in customer_message["html_body"]
        assert "Access details" not in customer_message["html_body"]
        assert "Cleaning brief" not in customer_message["html_body"]
        assert "Ring the side doorbell." not in customer_message["html_body"]
        assert "Bring supplies for a deeper clean." not in customer_message["html_body"]
        assert "Casey Cleaner" in customer_message["text_body"]
        assert "$150.00" in customer_message["text_body"]
        assert "Ring the side doorbell." not in customer_message["text_body"]
        assert "Bring supplies for a deeper clean." not in customer_message["text_body"]

        assert cleaner_message["subject"] == "You have a new Clara booking"
        assert cleaner_message["idempotency_key"] == (
            f"booking-confirmed/{booking.id}/cleaner"
        )
        assert cleaner_detail_url in cleaner_message["html_body"]
        assert cleaner_detail_url in cleaner_message["text_body"]
        assert "At a glance" in cleaner_message["html_body"]
        assert "Access details" in cleaner_message["html_body"]
        assert "Cleaning brief" in cleaner_message["html_body"]
        assert "Ring the side doorbell." in cleaner_message["html_body"]
        assert "Bring supplies for a deeper clean." in cleaner_message["html_body"]
        assert "Customer User" in cleaner_message["text_body"]
        assert "Access details: Ring the side doorbell." in cleaner_message["text_body"]
        assert (
            "Cleaning brief: Bring supplies for a deeper clean."
            in cleaner_message["text_body"]
        )
        assert "$120.00" in cleaner_message["text_body"]
        assert "$150.00" not in cleaner_message["text_body"]
        assert (
            "Please focus on the kitchen and bathrooms."
            not in cleaner_message["text_body"]
        )


@pytest.mark.asyncio
async def test_checkout_session_completed_skips_notifications_when_resend_missing(
    db_sessionmaker, monkeypatch, caplog
) -> None:
    monkeypatch.setattr(settings, "resend_api_key", None)
    monkeypatch.setattr(settings, "resend_from_email", None)

    async with db_sessionmaker() as session:
        booking, payment, _cleaner_profile = await _create_booking_with_payment(session)
        notification_service = _CapturingBookingNotificationService(
            api_key=None,
            from_email=None,
        )
        service = PaymentService(
            session,
            stripe_service=_StubStripeService(
                {
                    "id": "evt_checkout_completed_missing_resend",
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
            notification_service=notification_service,
        )

        with caplog.at_level(logging.WARNING):
            await service.handle_platform_webhook(payload=b"{}", signature="sig_test")

        await session.refresh(booking)
        await session.refresh(payment)
        event = await session.scalar(
            select(StripeEventModel).where(
                StripeEventModel.stripe_event_id
                == "evt_checkout_completed_missing_resend"
            )
        )
        assert booking.status is BookingStatus.CONFIRMED
        assert payment.status is PaymentStatus.SUCCEEDED
        assert notification_service.sent_messages == []
        assert event is not None
        assert event.processed_at is not None
        assert event.processing_error is None
        assert "Resend is not configured" in caplog.text


@pytest.mark.asyncio
async def test_checkout_session_completed_retries_notifications_and_keeps_paid_at(
    db_sessionmaker,
) -> None:
    async with db_sessionmaker() as session:
        booking, payment, _cleaner_profile = await _create_booking_with_payment(session)
        failure_key = f"booking-confirmed/{booking.id}/cleaner"
        notification_service = _CapturingBookingNotificationService(
            fail_on_idempotency_key=failure_key
        )
        service = PaymentService(
            session,
            stripe_service=_StubStripeService(
                {
                    "id": "evt_checkout_completed_retry",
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
            notification_service=notification_service,
        )

        with pytest.raises(RuntimeError, match=_TEST_RESEND_SEND_FAILED):
            await service.handle_platform_webhook(payload=b"{}", signature="sig_test")

        await session.refresh(booking)
        await session.refresh(payment)
        event = await session.scalar(
            select(StripeEventModel).where(
                StripeEventModel.stripe_event_id == "evt_checkout_completed_retry"
            )
        )
        assert booking.status is BookingStatus.CONFIRMED
        assert payment.status is PaymentStatus.SUCCEEDED
        assert payment.paid_at is not None
        original_paid_at = payment.paid_at
        assert event is not None
        assert event.processed_at is None
        assert event.processing_error == _TEST_RESEND_SEND_FAILED

        await service.handle_platform_webhook(payload=b"{}", signature="sig_test")

        await session.refresh(payment)
        await session.refresh(event)
        assert payment.paid_at == original_paid_at
        assert event.processed_at is not None
        assert event.processing_error is None

        customer_messages = [
            message
            for message in notification_service.sent_messages
            if message["recipient_email"] == "customer@example.com"
        ]
        cleaner_messages = [
            message
            for message in notification_service.sent_messages
            if message["recipient_email"] == "cleaner@example.com"
        ]
        assert len(customer_messages) == 2
        assert len(cleaner_messages) == 2
        assert {message["idempotency_key"] for message in customer_messages} == {
            f"booking-confirmed/{booking.id}/customer"
        }
        assert {message["idempotency_key"] for message in cleaner_messages} == {
            f"booking-confirmed/{booking.id}/cleaner"
        }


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
async def test_create_checkout_session_includes_booking_address_in_description(
    db_sessionmaker,
) -> None:
    async with db_sessionmaker() as session:
        booking, payment, _cleaner_profile = await _create_booking_with_payment(session)
        stripe_service = _StubCheckoutStripeService()
        expected_description = (
            f"{booking.service_date.isoformat()} "
            f"{booking.start_hour}:00-{booking.end_hour}:00"
            " - 123 Main St, San Francisco, CA"
        )

        session_id, checkout_url = await stripe_service.create_checkout_session(
            booking=booking,
            payment=payment,
            customer_id="cus_test_123",
            cleaner_name="Nanci Abarca",
        )

        assert session_id == "cs_checkout_test_123"
        assert checkout_url == "https://checkout.stripe.com/c/pay/test-session"
        assert stripe_service.checkout_sessions.last_params is not None
        line_items = stripe_service.checkout_sessions.last_params["line_items"]
        assert isinstance(line_items, list)
        assert len(line_items) == 1
        line_item = cast("dict[str, object]", line_items[0])
        price_data = cast("dict[str, object]", line_item["price_data"])
        product_data = cast("dict[str, object]", price_data["product_data"])
        assert product_data["name"] == "Clara cleaning with Nanci Abarca"
        assert product_data["description"] == expected_description


@pytest.mark.asyncio
async def test_checkout_session_retries_without_address_on_invalid_description(
    db_sessionmaker,
) -> None:
    async with db_sessionmaker() as session:
        booking, payment, _cleaner_profile = await _create_booking_with_payment(session)
        stripe_service = _StubCheckoutStripeService()
        stripe_service.checkout_sessions.fail_first_request = True
        expected_schedule_only = (
            f"{booking.service_date.isoformat()} "
            f"{booking.start_hour}:00-{booking.end_hour}:00"
        )

        session_id, checkout_url = await stripe_service.create_checkout_session(
            booking=booking,
            payment=payment,
            customer_id="cus_test_123",
            cleaner_name="Nanci Abarca",
        )

        assert session_id == "cs_checkout_test_123"
        assert checkout_url == "https://checkout.stripe.com/c/pay/test-session"
        assert len(stripe_service.checkout_sessions.all_params) == 2
        first_line_items = stripe_service.checkout_sessions.all_params[0]["line_items"]
        assert isinstance(first_line_items, list)
        first_line_item = cast("dict[str, object]", first_line_items[0])
        first_price_data = cast("dict[str, object]", first_line_item["price_data"])
        first_product_data = cast(
            "dict[str, object]",
            first_price_data["product_data"],
        )
        assert first_product_data["description"] != expected_schedule_only
        second_line_items = stripe_service.checkout_sessions.all_params[1]["line_items"]
        assert isinstance(second_line_items, list)
        second_line_item = cast("dict[str, object]", second_line_items[0])
        second_price_data = cast("dict[str, object]", second_line_item["price_data"])
        second_product_data = cast(
            "dict[str, object]",
            second_price_data["product_data"],
        )
        assert second_product_data["description"] == expected_schedule_only


@pytest.mark.asyncio
async def test_checkout_session_does_not_retry_unrelated_invalid_request_errors(
    db_sessionmaker,
) -> None:
    async with db_sessionmaker() as session:
        booking, payment, _cleaner_profile = await _create_booking_with_payment(session)
        stripe_service = _StubCheckoutStripeService()
        stripe_service.checkout_sessions.fail_first_request = True
        stripe_service.checkout_sessions.first_error_message = "Invalid currency value"
        stripe_service.checkout_sessions.first_error_param = (
            "line_items[0][price_data][currency]"
        )

        with pytest.raises(PaymentOperationError, match="Invalid currency value"):
            await stripe_service.create_checkout_session(
                booking=booking,
                payment=payment,
                customer_id="cus_test_123",
                cleaner_name="Nanci Abarca",
            )

        assert len(stripe_service.checkout_sessions.all_params) == 1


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


@pytest.mark.asyncio
async def test_create_connect_onboarding_link_requires_verified_cleaner(
    db_sessionmaker,
) -> None:
    async with db_sessionmaker() as session:
        cleaner = await _create_cleaner(
            session,
            background_check_status=CleanerBackgroundCheckStatus.PENDING,
            stripe_account_id=None,
        )
        service = PaymentService(session, stripe_service=_StubConnectStripeService())

        with pytest.raises(PaymentAccessError, match="verified cleaners"):
            await service.create_connect_onboarding_link(
                user=cleaner,
                data=ConnectOnboardingLinkRequest(return_path="/cleaner/onboarding"),
            )


@pytest.mark.asyncio
async def test_create_connect_onboarding_link_requires_initial_prefill_data(
    db_sessionmaker,
) -> None:
    async with db_sessionmaker() as session:
        cleaner = await _create_cleaner(
            session,
            background_check_status=CleanerBackgroundCheckStatus.VERIFIED,
            stripe_account_id=None,
        )
        service = PaymentService(session, stripe_service=_StubConnectStripeService())

        with pytest.raises(PaymentValidationError, match="date_of_birth is required"):
            await service.create_connect_onboarding_link(
                user=cleaner,
                data=ConnectOnboardingLinkRequest(return_path="/cleaner/onboarding"),
            )


@pytest.mark.asyncio
async def test_create_connect_onboarding_link_rejects_underage_date_of_birth(
    db_sessionmaker,
) -> None:
    async with db_sessionmaker() as session:
        cleaner = await _create_cleaner(
            session,
            background_check_status=CleanerBackgroundCheckStatus.VERIFIED,
            stripe_account_id=None,
        )
        service = PaymentService(session, stripe_service=_StubConnectStripeService())

        with pytest.raises(PaymentValidationError, match="at least 13 years"):
            await service.create_connect_onboarding_link(
                user=cleaner,
                data=ConnectOnboardingLinkRequest(
                    return_path="/cleaner/onboarding",
                    date_of_birth=(
                        datetime.datetime.now(datetime.UTC).date()
                        - datetime.timedelta(days=365 * 12)
                    ).isoformat(),
                    address_line1="123 Main St",
                    city="San Francisco",
                    state="CA",
                    postal_code="94110",
                    country_code="US",
                ),
            )


@pytest.mark.asyncio
async def test_create_connect_onboarding_link_prefills_connect_and_persists_account(
    db_sessionmaker,
) -> None:
    async with db_sessionmaker() as session:
        cleaner = await _create_cleaner(
            session,
            background_check_status=CleanerBackgroundCheckStatus.VERIFIED,
            stripe_account_id=None,
        )
        stripe_service = _StubConnectStripeService()
        service = PaymentService(session, stripe_service=stripe_service)

        url = await service.create_connect_onboarding_link(
            user=cleaner,
            data=ConnectOnboardingLinkRequest(
                return_path="/cleaner/onboarding",
                date_of_birth="1992-04-18",
                address_line1="123 Main St",
                city="San Francisco",
                state="CA",
                postal_code="94110",
                country_code="US",
            ),
        )

        assert url == "https://connect.stripe.com/test-onboarding"
        assert stripe_service.last_prefill == ConnectOnboardingPrefill(
            date_of_birth=datetime.date(1992, 4, 18),
            address_line1="123 Main St",
            address_line2=None,
            city="San Francisco",
            state="CA",
            postal_code="94110",
            country_code="US",
        )
        assert stripe_service.last_return_path == "/cleaner/onboarding"
        await session.refresh(cleaner.cleaner_profile)
        assert cleaner.cleaner_profile is not None
        assert cleaner.cleaner_profile.stripe_account_id == "acct_prefilled_123"


@pytest.mark.asyncio
async def test_refresh_connect_account_status_syncs_live_stripe_flags(
    db_sessionmaker,
) -> None:
    async with db_sessionmaker() as session:
        cleaner = await _create_cleaner(
            session,
            background_check_status=CleanerBackgroundCheckStatus.VERIFIED,
            stripe_account_id="acct_existing_123",
        )
        assert cleaner.cleaner_profile is not None
        stripe_service = _StubConnectStripeService()
        stripe_service.charges_enabled_from_retrieve = True
        stripe_service.payouts_enabled_from_retrieve = True
        stripe_service.payout_status_from_retrieve = "ready"
        service = PaymentService(session, stripe_service=stripe_service)

        account_status = await service.refresh_connect_account_status(user=cleaner)

        assert account_status.stripe_account_id == "acct_existing_123"
        assert account_status.charges_enabled is True
        assert account_status.payouts_enabled is True
        assert account_status.payout_status == "ready"
        assert stripe_service.last_retrieved_account_id == "acct_existing_123"
        await session.refresh(cleaner.cleaner_profile)
        assert cleaner.cleaner_profile.stripe_charges_enabled is True
        assert cleaner.cleaner_profile.stripe_payouts_enabled is True


@pytest.mark.asyncio
async def test_remove_connected_account_by_id_clears_local_cleaner_flags(
    db_sessionmaker,
) -> None:
    async with db_sessionmaker() as session:
        cleaner = await _create_cleaner(
            session,
            background_check_status=CleanerBackgroundCheckStatus.VERIFIED,
            stripe_account_id="acct_existing_123",
        )
        assert cleaner.cleaner_profile is not None
        cleaner.cleaner_profile.stripe_charges_enabled = True
        cleaner.cleaner_profile.stripe_payouts_enabled = True
        await session.commit()

        stripe_service = _StubConnectStripeService()
        service = PaymentService(session, stripe_service=stripe_service)

        result = await service.remove_connected_account_by_id(
            stripe_account_id="acct_existing_123"
        )

        assert result.stripe_account_id == "acct_existing_123"
        assert result.cleaner_profile_id == cleaner.cleaner_profile.id
        assert result.cleaner_email == "cleaner-only@example.com"
        assert stripe_service.last_deleted_account_id == "acct_existing_123"
        await session.refresh(cleaner.cleaner_profile)
        assert cleaner.cleaner_profile.stripe_account_id is None
        assert cleaner.cleaner_profile.stripe_charges_enabled is False
        assert cleaner.cleaner_profile.stripe_payouts_enabled is False


def test_build_connect_prefill_params_sets_cleaning_mcc() -> None:
    user = UserModel(
        email="cleaner@example.com",
        password_hash="hash",
        first_name="Casey",
        last_name="Cleaner",
        user_type=UserType.CLEANER,
        is_admin=False,
        is_active=True,
    )
    cleaner_profile = CleanerProfileModel(
        phone_number="+15555550124",
        background_check_status=CleanerBackgroundCheckStatus.VERIFIED,
        identity_document_number="ID-123",
        identity_document_picture_url="file:///tmp/identity.png",
        background_check_consent=True,
        bio="Reliable and detail-oriented.",
        hourly_rate_cents=None,
        currency="USD",
    )

    params = StripeService._build_connect_prefill_params(
        cleaner_profile=cleaner_profile,
        user=user,
        prefill=None,
    )

    assert params["business_profile"] == {
        "mcc": "7349",
        "product_description": (
            "Residential home cleaning services booked through Clara. "
            "Customers discover cleaners on Clara and pay through the "
            "platform. Payouts are sent to the cleaner after completed "
            "bookings."
        ),
        "support_phone": "+15555550124",
    }


@pytest.mark.asyncio
async def test_create_account_link_collects_only_currently_due_fields() -> None:
    stripe_service = _StubAccountLinkStripeService()

    url = await stripe_service.create_account_link(account_id="acct_test_123")

    assert url == "https://connect.stripe.com/test-onboarding"
    assert stripe_service.account_links.last_params is not None
    assert stripe_service.account_links.last_params["collection_options"] == {
        "fields": "currently_due"
    }


@pytest.mark.parametrize(
    ("return_path", "expected_destination"),
    [
        (None, "/profile"),
        ("/cleaner/onboarding", "/cleaner/onboarding"),
        ("/cleaner/dashboard", "/cleaner/dashboard"),
        ("/cleaner/settings", "/cleaner/settings"),
        ("/cleaner/bookings", "/cleaner/bookings"),
    ],
)
@pytest.mark.asyncio
async def test_create_account_link_accepts_current_cleaner_return_paths(
    return_path: str | None,
    expected_destination: str,
) -> None:
    stripe_service = _StubAccountLinkStripeService()
    base_url = settings.frontend_base_url.rstrip("/")

    await stripe_service.create_account_link(
        account_id="acct_test_123",
        return_path=return_path,
    )

    assert stripe_service.account_links.last_params is not None
    assert (
        stripe_service.account_links.last_params["return_url"]
        == f"{base_url}{expected_destination}?stripe=return"
    )
    assert (
        stripe_service.account_links.last_params["refresh_url"]
        == f"{base_url}{expected_destination}?stripe=refresh"
    )


@pytest.mark.asyncio
async def test_create_account_link_rejects_unknown_return_paths() -> None:
    stripe_service = _StubAccountLinkStripeService()

    with pytest.raises(PaymentValidationError, match="return_path is not allowed"):
        await stripe_service.create_account_link(
            account_id="acct_test_123",
            return_path="/admin",
        )


def test_pending_verification_maps_to_under_review() -> None:
    account_status = StripeService._build_connect_account_status(
        account_id="acct_test_123",
        account={
            "charges_enabled": False,
            "payouts_enabled": False,
            "requirements": {
                "disabled_reason": "requirements.pending_verification",
                "pending_verification": ["individual.verification.document"],
                "currently_due": [],
                "past_due": [],
            },
        },
    )

    assert account_status.payout_status == "under_review"
    assert account_status.disabled_reason == "requirements.pending_verification"


def test_build_connect_account_status_marks_missing_fields_as_action_required() -> None:
    account_status = StripeService._build_connect_account_status(
        account_id="acct_test_123",
        account={
            "charges_enabled": False,
            "payouts_enabled": False,
            "requirements": {
                "currently_due": ["external_account"],
                "past_due": [],
                "pending_verification": [],
            },
        },
    )

    assert account_status.payout_status == "action_required"
    assert account_status.disabled_reason is None


def test_build_connect_account_status_marks_restricted_accounts_as_restricted() -> None:
    account_status = StripeService._build_connect_account_status(
        account_id="acct_test_123",
        account={
            "charges_enabled": False,
            "payouts_enabled": False,
            "requirements": {
                "disabled_reason": "rejected.fraud",
                "currently_due": [],
                "past_due": [],
                "pending_verification": [],
            },
        },
    )

    assert account_status.payout_status == "restricted"
    assert account_status.disabled_reason == "rejected.fraud"


def test_resolve_public_business_profile_url_rejects_localhost() -> None:
    assert _resolve_public_business_profile_url("http://localhost:3000") is None


def test_resolve_public_business_profile_url_accepts_public_https_url() -> None:
    assert (
        _resolve_public_business_profile_url("https://clara.example.com/")
        == "https://clara.example.com"
    )


def test_is_at_least_years_old_respects_birthdays() -> None:
    assert (
        _is_at_least_years_old(
            datetime.date(2013, 3, 13),
            minimum_age=13,
            today=datetime.date(2026, 3, 13),
        )
        is True
    )
    assert (
        _is_at_least_years_old(
            datetime.date(2013, 3, 14),
            minimum_age=13,
            today=datetime.date(2026, 3, 13),
        )
        is False
    )
