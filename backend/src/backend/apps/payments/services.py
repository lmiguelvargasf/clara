import asyncio
import datetime
import logging
from collections.abc import Mapping
from typing import cast

import stripe
from asyncpg.exceptions import UniqueViolationError
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.apps.bookings.models import BookingModel, BookingStatus
from backend.apps.payments.models import (
    PaymentModel,
    PaymentStatus,
    StripeEventModel,
)
from backend.apps.users.models import CleanerProfileModel, UserModel, UserType
from backend.config.base import settings

_CHECKOUT_EXPIRATION_MINUTES = 30
logger = logging.getLogger(__name__)


class PaymentError(ValueError):
    pass


class PaymentConfigurationError(PaymentError):
    @classmethod
    def stripe_not_configured(cls) -> PaymentConfigurationError:
        return cls("Stripe is not configured.")

    @classmethod
    def stripe_webhook_not_configured(cls) -> PaymentConfigurationError:
        return cls("Stripe webhook signing secret is not configured.")

    @classmethod
    def stripe_connect_webhook_not_configured(cls) -> PaymentConfigurationError:
        return cls("Stripe Connect webhook signing secret is not configured.")


class PaymentAccessError(PaymentError):
    @classmethod
    def cleaner_profile_required(cls) -> PaymentAccessError:
        return cls("Stripe Connect onboarding is only available for cleaners.")


class PaymentWebhookVerificationError(PaymentError):
    @classmethod
    def invalid_signature(cls) -> PaymentWebhookVerificationError:
        return cls("Invalid Stripe webhook signature.")


class PaymentOperationError(PaymentError):
    @classmethod
    def stripe_error(cls, *, detail: str) -> PaymentOperationError:
        return cls(detail or "Stripe request failed.")

    @classmethod
    def payment_not_found(cls, *, reference: str) -> PaymentOperationError:
        return cls(f"Payment not found: {reference}.")


def _as_mapping(value: object) -> Mapping[str, object]:
    if isinstance(value, Mapping):
        return cast("Mapping[str, object]", value)
    to_dict_recursive = getattr(value, "to_dict_recursive", None)
    if callable(to_dict_recursive):
        payload = to_dict_recursive()
        if isinstance(payload, Mapping):
            return payload
    return {}


def _optional_string(mapping: Mapping[str, object], key: str) -> str | None:
    value = mapping.get(key)
    if isinstance(value, str) and value:
        return value
    return None


def _optional_bool(mapping: Mapping[str, object], key: str) -> bool | None:
    value = mapping.get(key)
    if isinstance(value, bool):
        return value
    return None


class StripeService:
    def __init__(self, *, api_key: str | None = None) -> None:
        self.api_key = api_key if api_key is not None else settings.stripe_secret_key

    def _build_client(self) -> stripe.StripeClient:
        if not self.api_key:
            raise PaymentConfigurationError.stripe_not_configured()
        return stripe.StripeClient(self.api_key)

    @staticmethod
    def _build_checkout_urls(*, booking_id: int) -> tuple[str, str]:
        base_url = settings.frontend_base_url.rstrip("/")
        detail_url = f"{base_url}/bookings/{booking_id}"
        return (
            f"{detail_url}?checkout=success",
            f"{detail_url}?checkout=cancel",
        )

    @staticmethod
    def _build_profile_urls() -> tuple[str, str]:
        base_url = settings.frontend_base_url.rstrip("/")
        profile_url = f"{base_url}/profile"
        return (
            f"{profile_url}?stripe=return",
            f"{profile_url}?stripe=refresh",
        )

    async def create_customer(
        self,
        *,
        email: str,
        full_name: str,
        customer_profile_id: int,
    ) -> str:
        client = self._build_client()
        try:
            customer = await asyncio.to_thread(
                client.v1.customers.create,
                {
                    "email": email,
                    "name": full_name,
                    "metadata": {
                        "customer_profile_id": str(customer_profile_id),
                    },
                },
            )
        except stripe.StripeError as exc:
            raise PaymentOperationError.stripe_error(detail=str(exc)) from exc
        payload = _as_mapping(customer)
        customer_id = _optional_string(payload, "id")
        if customer_id is None:
            raise PaymentOperationError.stripe_error(
                detail="Stripe did not return a customer id."
            )
        return customer_id

    async def ensure_connected_account(
        self,
        *,
        cleaner_profile: CleanerProfileModel,
        user: UserModel,
    ) -> tuple[str, bool, bool]:
        if cleaner_profile.stripe_account_id:
            return (
                cleaner_profile.stripe_account_id,
                cleaner_profile.stripe_charges_enabled,
                cleaner_profile.stripe_payouts_enabled,
            )
        client = self._build_client()
        try:
            account = await asyncio.to_thread(
                client.v1.accounts.create,
                {
                    "type": "express",
                    "country": "US",
                    "email": user.email,
                    "business_type": "individual",
                    "capabilities": {
                        "card_payments": {"requested": True},
                        "transfers": {"requested": True},
                    },
                    "metadata": {
                        "cleaner_profile_id": str(cleaner_profile.id),
                    },
                },
            )
        except stripe.StripeError as exc:
            raise PaymentOperationError.stripe_error(detail=str(exc)) from exc
        payload = _as_mapping(account)
        account_id = _optional_string(payload, "id")
        if account_id is None:
            raise PaymentOperationError.stripe_error(
                detail="Stripe did not return a connected account id."
            )
        return (
            account_id,
            bool(_optional_bool(payload, "charges_enabled")),
            bool(_optional_bool(payload, "payouts_enabled")),
        )

    async def create_account_link(self, *, account_id: str) -> str:
        client = self._build_client()
        return_url, refresh_url = self._build_profile_urls()
        try:
            account_link = await asyncio.to_thread(
                client.v1.account_links.create,
                {
                    "account": account_id,
                    "type": "account_onboarding",
                    "return_url": return_url,
                    "refresh_url": refresh_url,
                },
            )
        except stripe.StripeError as exc:
            raise PaymentOperationError.stripe_error(detail=str(exc)) from exc
        payload = _as_mapping(account_link)
        url = _optional_string(payload, "url")
        if url is None:
            raise PaymentOperationError.stripe_error(
                detail="Stripe did not return an onboarding url."
            )
        return url

    async def create_checkout_session(
        self,
        *,
        booking: BookingModel,
        payment: PaymentModel,
        customer_id: str,
        cleaner_name: str,
    ) -> tuple[str, str]:
        client = self._build_client()
        success_url, cancel_url = self._build_checkout_urls(booking_id=booking.id)
        expires_at = int(
            (
                datetime.datetime.now(datetime.UTC)
                + datetime.timedelta(minutes=_CHECKOUT_EXPIRATION_MINUTES)
            ).timestamp()
        )
        try:
            session = await asyncio.to_thread(
                client.v1.checkout.sessions.create,
                {
                    "mode": "payment",
                    "customer": customer_id,
                    "success_url": success_url,
                    "cancel_url": cancel_url,
                    "expires_at": expires_at,
                    "payment_method_types": ["card"],
                    "metadata": {
                        "booking_id": str(booking.id),
                        "payment_id": str(payment.id),
                    },
                    "payment_intent_data": {
                        "metadata": {
                            "booking_id": str(booking.id),
                            "payment_id": str(payment.id),
                        },
                        "transfer_group": f"booking:{booking.id}",
                    },
                    "line_items": [
                        {
                            "quantity": booking.duration_hours,
                            "price_data": {
                                "currency": booking.currency.lower(),
                                "unit_amount": booking.quoted_hourly_rate_cents,
                                "product_data": {
                                    "name": f"Clara cleaning with {cleaner_name}",
                                    "description": (
                                        f"{booking.service_date.isoformat()} "
                                        f"{booking.start_hour}:00-{booking.end_hour}:00"
                                    ),
                                },
                            },
                        }
                    ],
                },
            )
        except stripe.StripeError as exc:
            raise PaymentOperationError.stripe_error(detail=str(exc)) from exc
        payload = _as_mapping(session)
        session_id = _optional_string(payload, "id")
        url = _optional_string(payload, "url")
        if session_id is None or url is None:
            raise PaymentOperationError.stripe_error(
                detail="Stripe did not return a Checkout session URL."
            )
        return session_id, url

    async def create_transfer(
        self, *, booking: BookingModel, destination_account_id: str
    ) -> str:
        client = self._build_client()
        try:
            transfer = await asyncio.to_thread(
                client.v1.transfers.create,
                {
                    "amount": booking.cleaner_payout_cents,
                    "currency": booking.currency.lower(),
                    "destination": destination_account_id,
                    "transfer_group": f"booking:{booking.id}",
                    "metadata": {
                        "booking_id": str(booking.id),
                        "cleaner_profile_id": str(booking.cleaner_profile_id),
                    },
                },
            )
        except stripe.StripeError as exc:
            raise PaymentOperationError.stripe_error(detail=str(exc)) from exc
        payload = _as_mapping(transfer)
        transfer_id = _optional_string(payload, "id")
        if transfer_id is None:
            raise PaymentOperationError.stripe_error(
                detail="Stripe did not return a transfer id."
            )
        return transfer_id

    @staticmethod
    def _construct_event(
        *,
        payload: bytes,
        signature: str | None,
        secret: str | None,
        missing_secret_error: PaymentConfigurationError,
    ) -> Mapping[str, object]:
        if not secret:
            raise missing_secret_error
        if not signature:
            raise PaymentWebhookVerificationError.invalid_signature()
        try:
            event = stripe.Webhook.construct_event(
                payload=payload,
                sig_header=signature,
                secret=secret,
            )
        except (ValueError, stripe.SignatureVerificationError) as exc:
            raise PaymentWebhookVerificationError.invalid_signature() from exc
        return _as_mapping(event)

    def construct_platform_event(
        self, *, payload: bytes, signature: str | None
    ) -> Mapping[str, object]:
        return self._construct_event(
            payload=payload,
            signature=signature,
            secret=settings.stripe_webhook_secret,
            missing_secret_error=PaymentConfigurationError.stripe_webhook_not_configured(),
        )

    def construct_connect_event(
        self, *, payload: bytes, signature: str | None
    ) -> Mapping[str, object]:
        return self._construct_event(
            payload=payload,
            signature=signature,
            secret=settings.stripe_connect_webhook_secret,
            missing_secret_error=(
                PaymentConfigurationError.stripe_connect_webhook_not_configured()
            ),
        )


class PaymentService:
    def __init__(
        self,
        db_session: AsyncSession,
        *,
        stripe_service: StripeService | None = None,
    ) -> None:
        self.db_session = db_session
        self.stripe_service = stripe_service or StripeService()

    async def create_connect_onboarding_link(self, *, user: UserModel) -> str:
        if user.user_type is not UserType.CLEANER or user.cleaner_profile is None:
            raise PaymentAccessError.cleaner_profile_required()
        cleaner_profile = user.cleaner_profile
        (
            account_id,
            charges_enabled,
            payouts_enabled,
        ) = await self.stripe_service.ensure_connected_account(
            cleaner_profile=cleaner_profile,
            user=user,
        )
        cleaner_profile.stripe_account_id = account_id
        cleaner_profile.stripe_charges_enabled = charges_enabled
        cleaner_profile.stripe_payouts_enabled = payouts_enabled
        await self.db_session.commit()
        return await self.stripe_service.create_account_link(account_id=account_id)

    @staticmethod
    def _is_stripe_event_unique_violation(exc: IntegrityError) -> bool:
        orig = exc.orig
        sqlstate = getattr(orig, "sqlstate", None)
        if sqlstate is not None and sqlstate != UniqueViolationError.sqlstate:
            return False

        constraint_name = getattr(orig, "constraint_name", None) or getattr(
            getattr(orig, "diag", None), "constraint_name", None
        )
        if constraint_name is not None:
            table_name = StripeEventModel.__tablename__
            column_name = StripeEventModel.__table__.c.stripe_event_id.name
            expected_constraint_names = {
                f"{table_name}_{column_name}_key",
                f"uq_{table_name}_{column_name}",
                f"ix_{table_name}_{column_name}",
            }
            return constraint_name in expected_constraint_names

        message = str(orig)
        return (
            "UNIQUE constraint failed:" in message
            and f"{StripeEventModel.__tablename__}.stripe_event_id" in message
        )

    async def _get_or_create_event_record(
        self,
        *,
        event: Mapping[str, object],
        event_id: str,
        event_type: str,
    ) -> StripeEventModel:
        event_record = await self.db_session.scalar(
            select(StripeEventModel).where(StripeEventModel.stripe_event_id == event_id)
        )
        if event_record is not None:
            return event_record

        event_record = StripeEventModel(
            stripe_event_id=event_id,
            event_type=event_type,
            stripe_account_id=_optional_string(event, "account"),
            livemode=bool(_optional_bool(event, "livemode")),
            payload_json=dict(event),
        )
        try:
            async with self.db_session.begin_nested():
                self.db_session.add(event_record)
                await self.db_session.flush()
        except IntegrityError as exc:
            if not self._is_stripe_event_unique_violation(exc):
                raise
            existing_record = await self.db_session.scalar(
                select(StripeEventModel).where(
                    StripeEventModel.stripe_event_id == event_id
                )
            )
            if existing_record is None:
                raise
            return existing_record
        return event_record

    async def handle_webhook(
        self,
        *,
        payload: bytes,
        signature: str | None,
    ) -> None:
        await self.handle_platform_webhook(payload=payload, signature=signature)

    async def handle_platform_webhook(
        self,
        *,
        payload: bytes,
        signature: str | None,
    ) -> None:
        event = self.stripe_service.construct_platform_event(
            payload=payload,
            signature=signature,
        )
        await self._handle_verified_event(event=event)

    async def handle_connect_webhook(
        self,
        *,
        payload: bytes,
        signature: str | None,
    ) -> None:
        event = self.stripe_service.construct_connect_event(
            payload=payload,
            signature=signature,
        )
        await self._handle_verified_event(event=event)

    async def _handle_verified_event(self, *, event: Mapping[str, object]) -> None:
        event_id = _optional_string(event, "id")
        event_type = _optional_string(event, "type")
        if event_id is None or event_type is None:
            raise PaymentOperationError.stripe_error(
                detail="Stripe webhook payload was missing required fields."
            )
        event_record = await self._get_or_create_event_record(
            event=event,
            event_id=event_id,
            event_type=event_type,
        )
        if event_record is not None and event_record.processed_at is not None:
            return

        event_record.event_type = event_type
        event_record.stripe_account_id = _optional_string(event, "account")
        event_record.livemode = bool(_optional_bool(event, "livemode"))
        event_record.payload_json = dict(event)
        event_record.processing_error = None

        try:
            if event_type == "checkout.session.completed":
                await self._handle_checkout_session_completed(event)
            elif event_type == "checkout.session.expired":
                await self._handle_checkout_session_expired(event)
            elif event_type == "charge.refunded":
                await self._handle_charge_refunded(event)
            elif event_type == "account.updated":
                await self._handle_account_updated(event)
            event_record.processed_at = datetime.datetime.now(datetime.UTC)
            event_record.processing_error = None
            await self.db_session.commit()
        except Exception as exc:
            event_record.processing_error = str(exc)
            await self.db_session.commit()
            raise

    async def _handle_checkout_session_completed(
        self, event: Mapping[str, object]
    ) -> None:
        session_payload = _as_mapping(_as_mapping(event).get("data", {})).get("object")
        session = _as_mapping(session_payload)
        session_id = _optional_string(session, "id")
        if session_id is None:
            raise PaymentOperationError.stripe_error(
                detail="checkout.session.completed payload was missing a session id."
            )
        payment = await self.db_session.scalar(
            select(PaymentModel).where(
                PaymentModel.stripe_checkout_session_id == session_id
            )
        )
        if payment is None:
            raise PaymentOperationError.payment_not_found(reference=session_id)
        payment.status = PaymentStatus.SUCCEEDED
        payment.stripe_payment_intent_id = _optional_string(session, "payment_intent")
        payment.paid_at = datetime.datetime.now(datetime.UTC)
        payment.booking.status = BookingStatus.CONFIRMED

    async def _handle_checkout_session_expired(
        self, event: Mapping[str, object]
    ) -> None:
        session_payload = _as_mapping(_as_mapping(event).get("data", {})).get("object")
        session = _as_mapping(session_payload)
        session_id = _optional_string(session, "id")
        if session_id is None:
            raise PaymentOperationError.stripe_error(
                detail="checkout.session.expired payload was missing a session id."
            )
        payment = await self.db_session.scalar(
            select(PaymentModel).where(
                PaymentModel.stripe_checkout_session_id == session_id
            )
        )
        if payment is None:
            raise PaymentOperationError.payment_not_found(reference=session_id)
        if payment.status is PaymentStatus.SUCCEEDED:
            return
        payment.status = PaymentStatus.EXPIRED
        payment.booking.status = BookingStatus.CANCELLED
        for slot in list(payment.booking.slots):
            await self.db_session.delete(slot)

    async def _handle_charge_refunded(self, event: Mapping[str, object]) -> None:
        charge_payload = _as_mapping(_as_mapping(event).get("data", {})).get("object")
        charge = _as_mapping(charge_payload)
        payment_intent_id = _optional_string(charge, "payment_intent")
        charge_id = _optional_string(charge, "id")
        payment = None
        if payment_intent_id is not None:
            payment = await self.db_session.scalar(
                select(PaymentModel).where(
                    PaymentModel.stripe_payment_intent_id == payment_intent_id
                )
            )
        if payment is None and charge_id is not None:
            payment = await self.db_session.scalar(
                select(PaymentModel).where(PaymentModel.stripe_charge_id == charge_id)
            )
        if payment is None:
            raise PaymentOperationError.payment_not_found(
                reference=payment_intent_id or charge_id or "unknown"
            )
        payment.status = PaymentStatus.REFUNDED
        payment.stripe_charge_id = charge_id
        payment.refunded_at = datetime.datetime.now(datetime.UTC)
        payment.booking.status = BookingStatus.REFUNDED
        for slot in list(payment.booking.slots):
            await self.db_session.delete(slot)

    async def _handle_account_updated(self, event: Mapping[str, object]) -> None:
        account_payload = _as_mapping(_as_mapping(event).get("data", {})).get("object")
        account = _as_mapping(account_payload)
        account_id = _optional_string(account, "id")
        if account_id is None:
            raise PaymentOperationError.stripe_error(
                detail="account.updated payload was missing an account id."
            )
        cleaner_profile = await self.db_session.scalar(
            select(CleanerProfileModel).where(
                CleanerProfileModel.stripe_account_id == account_id
            )
        )
        if cleaner_profile is None:
            return
        cleaner_profile.stripe_charges_enabled = bool(
            _optional_bool(account, "charges_enabled")
        )
        cleaner_profile.stripe_payouts_enabled = bool(
            _optional_bool(account, "payouts_enabled")
        )
