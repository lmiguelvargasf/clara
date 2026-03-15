import asyncio
import datetime
import ipaddress
import logging
from collections.abc import Mapping
from dataclasses import dataclass
from typing import cast
from urllib.parse import urlparse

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
from backend.apps.payments.notifications import BookingNotificationService
from backend.apps.payments.schemas import (
    ConnectOnboardingLinkRequest,
    ConnectPayoutStatus,
)
from backend.apps.users.models import (
    CleanerBackgroundCheckStatus,
    CleanerProfileModel,
    UserModel,
    UserType,
)
from backend.config.base import settings

_CHECKOUT_EXPIRATION_MINUTES = 30
_CHECKOUT_DESCRIPTION_MAX_LENGTH = 120
_CHECKOUT_DESCRIPTION_PARAM = "line_items[0][price_data][product_data][description]"
_DEFAULT_CONNECT_MCC = "7349"
_MINIMUM_STRIPE_CONNECT_AGE = 13
_DEFAULT_CONNECT_PRODUCT_DESCRIPTION = (
    "Residential home cleaning services booked through Clara. Customers "
    "discover cleaners on Clara and pay through the platform. Payouts are "
    "sent to the cleaner after completed bookings."
)
_ALLOWED_CONNECT_RETURN_PATHS = {
    "/profile",
    "/cleaner/onboarding",
    "/cleaner/dashboard",
    "/cleaner/settings",
    "/cleaner/bookings",
}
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

    @classmethod
    def cleaner_verification_required(cls) -> PaymentAccessError:
        return cls("Stripe Connect onboarding is only available for verified cleaners.")


class PaymentValidationError(PaymentError):
    @classmethod
    def field_required(cls, *, field_name: str) -> PaymentValidationError:
        return cls(f"{field_name} is required.")

    @classmethod
    def invalid_date_of_birth(cls) -> PaymentValidationError:
        return cls("date_of_birth must be a valid ISO date.")

    @classmethod
    def date_of_birth_in_future(cls) -> PaymentValidationError:
        return cls("date_of_birth must not be in the future.")

    @classmethod
    def date_of_birth_too_young(cls) -> PaymentValidationError:
        return cls("date_of_birth must be at least 13 years in the past.")

    @classmethod
    def invalid_return_path(cls) -> PaymentValidationError:
        return cls("return_path is not allowed for Stripe onboarding.")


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


def _string_collection(mapping: Mapping[str, object], key: str) -> tuple[str, ...]:
    value = mapping.get(key)
    if not isinstance(value, list):
        return ()
    return tuple(
        item.strip() for item in value if isinstance(item, str) and item.strip()
    )


def _normalize_optional_text(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    return cleaned or None


def _build_checkout_address_summary(booking: BookingModel) -> str | None:
    address_parts = [booking.address_line1]
    if booking.address_line2:
        address_parts.append(booking.address_line2)
    city = booking.city.strip()
    state = booking.state.strip()
    if city and state:
        address_parts.append(f"{city}, {state}")
    elif city:
        address_parts.append(city)
    elif state:
        address_parts.append(state)

    normalized_parts = [
        " ".join(part.split()) for part in address_parts if part.strip()
    ]
    if not normalized_parts:
        return None
    return ", ".join(normalized_parts)


def _build_checkout_schedule_summary(booking: BookingModel) -> str:
    return (
        f"{booking.service_date.isoformat()} "
        f"{booking.start_hour}:00-{booking.end_hour}:00"
    )


def _truncate_checkout_description(value: str) -> str:
    if len(value) <= _CHECKOUT_DESCRIPTION_MAX_LENGTH:
        return value
    truncated = value[: _CHECKOUT_DESCRIPTION_MAX_LENGTH - 3].rstrip(" ,;-")
    return f"{truncated}..."


def _build_checkout_description(booking: BookingModel, *, include_address: bool) -> str:
    schedule_summary = _build_checkout_schedule_summary(booking)
    if not include_address:
        return schedule_summary
    address_summary = _build_checkout_address_summary(booking)
    if address_summary is None:
        return schedule_summary
    return _truncate_checkout_description(f"{schedule_summary} - {address_summary}")


def _is_invalid_checkout_description_error(exc: stripe.InvalidRequestError) -> bool:
    if exc.param == _CHECKOUT_DESCRIPTION_PARAM:
        return True

    detail = str(exc).lower()
    return "description" in detail and (
        "invalid string" in detail or "too long" in detail
    )


def _is_at_least_years_old(
    date_of_birth: datetime.date,
    *,
    minimum_age: int,
    today: datetime.date | None = None,
) -> bool:
    reference_date = today or datetime.datetime.now(datetime.UTC).date()
    age = reference_date.year - date_of_birth.year
    if (reference_date.month, reference_date.day) < (
        date_of_birth.month,
        date_of_birth.day,
    ):
        age -= 1
    return age >= minimum_age


def _resolve_public_business_profile_url(base_url: str) -> str | None:
    normalized_url = base_url.strip().rstrip("/")
    if not normalized_url:
        return None

    parsed_url = urlparse(normalized_url)
    if parsed_url.scheme not in {"http", "https"} or not parsed_url.netloc:
        return None

    hostname = parsed_url.hostname
    if hostname is None or hostname == "localhost":
        return None

    try:
        address = ipaddress.ip_address(hostname)
    except ValueError:
        return normalized_url

    if (
        address.is_loopback
        or address.is_private
        or address.is_link_local
        or address.is_multicast
        or address.is_reserved
        or address.is_unspecified
    ):
        return None

    return normalized_url


@dataclass(frozen=True, slots=True)
class ConnectOnboardingPrefill:
    date_of_birth: datetime.date | None = None
    address_line1: str | None = None
    address_line2: str | None = None
    city: str | None = None
    state: str | None = None
    postal_code: str | None = None
    country_code: str = "US"


@dataclass(frozen=True, slots=True)
class ConnectedAccountRemovalResult:
    stripe_account_id: str
    cleaner_profile_id: int | None = None
    cleaner_email: str | None = None


@dataclass(frozen=True, slots=True)
class ConnectAccountStatus:
    stripe_account_id: str | None
    charges_enabled: bool
    payouts_enabled: bool
    payout_status: ConnectPayoutStatus
    disabled_reason: str | None = None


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
    def _build_connect_return_urls(
        *, return_path: str | None = None
    ) -> tuple[str, str]:
        base_url = settings.frontend_base_url.rstrip("/")
        resolved_path = "/profile" if return_path is None else return_path
        if resolved_path not in _ALLOWED_CONNECT_RETURN_PATHS:
            raise PaymentValidationError.invalid_return_path()
        destination_url = f"{base_url}{resolved_path}"
        return (
            f"{destination_url}?stripe=return",
            f"{destination_url}?stripe=refresh",
        )

    @staticmethod
    def _build_connect_prefill_params(
        *,
        cleaner_profile: CleanerProfileModel,
        user: UserModel,
        prefill: ConnectOnboardingPrefill | None,
    ) -> dict[str, object]:
        business_profile: dict[str, object] = {
            "mcc": _DEFAULT_CONNECT_MCC,
            "product_description": _DEFAULT_CONNECT_PRODUCT_DESCRIPTION,
            "support_phone": cleaner_profile.phone_number,
        }
        if business_profile_url := _resolve_public_business_profile_url(
            settings.frontend_base_url
        ):
            business_profile["url"] = business_profile_url
        individual: dict[str, object] = {
            "first_name": user.first_name,
            "last_name": user.last_name,
            "email": user.email,
            "phone": cleaner_profile.phone_number,
        }
        if prefill is not None and prefill.date_of_birth is not None:
            individual["dob"] = {
                "day": prefill.date_of_birth.day,
                "month": prefill.date_of_birth.month,
                "year": prefill.date_of_birth.year,
            }
        if (
            prefill is not None
            and prefill.address_line1 is not None
            and prefill.city is not None
            and prefill.state is not None
            and prefill.postal_code is not None
        ):
            address: dict[str, object] = {
                "line1": prefill.address_line1,
                "city": prefill.city,
                "state": prefill.state,
                "postal_code": prefill.postal_code,
                "country": prefill.country_code,
            }
            if prefill.address_line2 is not None:
                address["line2"] = prefill.address_line2
            individual["address"] = address
        return {
            "business_profile": business_profile,
            "individual": individual,
        }

    @staticmethod
    def _build_connect_account_status(
        *,
        account_id: str,
        account: Mapping[str, object],
    ) -> ConnectAccountStatus:
        charges_enabled = bool(_optional_bool(account, "charges_enabled"))
        payouts_enabled = bool(_optional_bool(account, "payouts_enabled"))
        if charges_enabled and payouts_enabled:
            return ConnectAccountStatus(
                stripe_account_id=account_id,
                charges_enabled=charges_enabled,
                payouts_enabled=payouts_enabled,
                payout_status="ready",
            )

        requirements = _as_mapping(account.get("requirements"))
        disabled_reason = _optional_string(requirements, "disabled_reason")
        currently_due = _string_collection(requirements, "currently_due")
        past_due = _string_collection(requirements, "past_due")
        pending_verification = _string_collection(requirements, "pending_verification")

        payout_status: ConnectPayoutStatus = "action_required"
        if disabled_reason == "listed" or (
            disabled_reason is not None and disabled_reason.startswith("rejected.")
        ):
            payout_status = "restricted"
        elif (
            currently_due
            or past_due
            or disabled_reason
            in {
                "requirements.past_due",
                "action_required.requested_capabilities",
            }
        ):
            payout_status = "action_required"
        elif pending_verification or disabled_reason in {
            "requirements.pending_verification",
            "under_review",
        }:
            payout_status = "under_review"

        return ConnectAccountStatus(
            stripe_account_id=account_id,
            charges_enabled=charges_enabled,
            payouts_enabled=payouts_enabled,
            payout_status=payout_status,
            disabled_reason=disabled_reason,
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
        prefill: ConnectOnboardingPrefill | None = None,
    ) -> tuple[str, bool, bool]:
        client = self._build_client()
        if cleaner_profile.stripe_account_id:
            account_id = cleaner_profile.stripe_account_id
            if prefill is None:
                account_status = await self.retrieve_connected_account_status(
                    account_id=account_id
                )
                return (
                    account_id,
                    account_status.charges_enabled,
                    account_status.payouts_enabled,
                )
            account_params = self._build_connect_prefill_params(
                cleaner_profile=cleaner_profile,
                user=user,
                prefill=prefill,
            )
            try:
                account = await asyncio.to_thread(
                    client.v1.accounts.update,
                    account_id,
                    account_params,
                )
            except stripe.StripeError as exc:
                raise PaymentOperationError.stripe_error(detail=str(exc)) from exc
            payload = _as_mapping(account)
            return (
                account_id,
                bool(_optional_bool(payload, "charges_enabled")),
                bool(_optional_bool(payload, "payouts_enabled")),
            )
        try:
            account_params: dict[str, object] = {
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
            }
            account_params.update(
                self._build_connect_prefill_params(
                    cleaner_profile=cleaner_profile,
                    user=user,
                    prefill=prefill,
                )
            )
            account = await asyncio.to_thread(
                client.v1.accounts.create,
                account_params,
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

    async def retrieve_connected_account_status(
        self,
        *,
        account_id: str,
    ) -> ConnectAccountStatus:
        client = self._build_client()
        try:
            account = await asyncio.to_thread(
                client.v1.accounts.retrieve,
                account_id,
            )
        except stripe.StripeError as exc:
            raise PaymentOperationError.stripe_error(detail=str(exc)) from exc
        payload = _as_mapping(account)
        return self._build_connect_account_status(
            account_id=account_id,
            account=payload,
        )

    async def delete_connected_account(
        self,
        *,
        account_id: str,
    ) -> None:
        client = self._build_client()
        try:
            deleted_account = await asyncio.to_thread(
                client.v1.accounts.delete,
                account_id,
            )
        except stripe.StripeError as exc:
            raise PaymentOperationError.stripe_error(detail=str(exc)) from exc
        payload = _as_mapping(deleted_account)
        if not _optional_bool(payload, "deleted"):
            raise PaymentOperationError.stripe_error(
                detail="Stripe did not confirm connected account deletion."
            )

    async def create_account_link(
        self,
        *,
        account_id: str,
        return_path: str | None = None,
    ) -> str:
        client = self._build_client()
        return_url, refresh_url = self._build_connect_return_urls(
            return_path=return_path
        )
        try:
            account_link = await asyncio.to_thread(
                client.v1.account_links.create,
                {
                    "account": account_id,
                    "type": "account_onboarding",
                    "return_url": return_url,
                    "refresh_url": refresh_url,
                    "collection_options": {
                        "fields": "currently_due",
                    },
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
        description_with_address = _build_checkout_description(
            booking, include_address=True
        )
        description_without_address = _build_checkout_description(
            booking, include_address=False
        )

        def build_session_params(*, description: str) -> dict[str, object]:
            return {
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
                                "description": description,
                            },
                        },
                    }
                ],
            }

        try:
            session = await asyncio.to_thread(
                client.v1.checkout.sessions.create,
                build_session_params(description=description_with_address),
            )
        except stripe.InvalidRequestError as exc:
            if (
                description_with_address == description_without_address
                or not _is_invalid_checkout_description_error(exc)
            ):
                raise PaymentOperationError.stripe_error(detail=str(exc)) from exc
            logger.warning(
                "Stripe rejected checkout description with address for booking %s; "
                "retrying with schedule-only description.",
                booking.id,
            )
            try:
                session = await asyncio.to_thread(
                    client.v1.checkout.sessions.create,
                    build_session_params(description=description_without_address),
                )
            except stripe.StripeError as retry_exc:
                raise PaymentOperationError.stripe_error(
                    detail=str(retry_exc)
                ) from retry_exc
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
        notification_service: BookingNotificationService | None = None,
    ) -> None:
        self.db_session = db_session
        self.stripe_service = stripe_service or StripeService()
        self.notification_service = notification_service or BookingNotificationService()

    @staticmethod
    def _build_connect_onboarding_prefill(
        data: ConnectOnboardingLinkRequest,
    ) -> ConnectOnboardingPrefill | None:
        date_of_birth: datetime.date | None = None
        if data.date_of_birth is not None and data.date_of_birth.strip():
            try:
                date_of_birth = datetime.date.fromisoformat(data.date_of_birth.strip())
            except ValueError:
                raise PaymentValidationError.invalid_date_of_birth() from None
            if date_of_birth > datetime.datetime.now(datetime.UTC).date():
                raise PaymentValidationError.date_of_birth_in_future()
            if not _is_at_least_years_old(
                date_of_birth,
                minimum_age=_MINIMUM_STRIPE_CONNECT_AGE,
            ):
                raise PaymentValidationError.date_of_birth_too_young()

        prefill = ConnectOnboardingPrefill(
            date_of_birth=date_of_birth,
            address_line1=_normalize_optional_text(data.address_line1),
            address_line2=_normalize_optional_text(data.address_line2),
            city=_normalize_optional_text(data.city),
            state=_normalize_optional_text(data.state),
            postal_code=_normalize_optional_text(data.postal_code),
            country_code=(
                (_normalize_optional_text(data.country_code) or "US").upper()
            ),
        )
        if (
            prefill.date_of_birth is None
            and prefill.address_line1 is None
            and prefill.address_line2 is None
            and prefill.city is None
            and prefill.state is None
            and prefill.postal_code is None
            and prefill.country_code == "US"
        ):
            return None
        return prefill

    @staticmethod
    def _require_initial_connect_prefill(
        prefill: ConnectOnboardingPrefill | None,
    ) -> ConnectOnboardingPrefill:
        if prefill is None:
            raise PaymentValidationError.field_required(field_name="date_of_birth")
        required_fields: tuple[tuple[str, object | None], ...] = (
            ("date_of_birth", prefill.date_of_birth),
            ("address_line1", prefill.address_line1),
            ("city", prefill.city),
            ("state", prefill.state),
            ("postal_code", prefill.postal_code),
        )
        for field_name, value in required_fields:
            if value is None:
                raise PaymentValidationError.field_required(field_name=field_name)
        return prefill

    @staticmethod
    def _clear_cleaner_profile_connect_state(
        cleaner_profile: CleanerProfileModel,
    ) -> None:
        cleaner_profile.stripe_account_id = None
        cleaner_profile.stripe_charges_enabled = False
        cleaner_profile.stripe_payouts_enabled = False

    async def create_connect_onboarding_link(
        self,
        *,
        user: UserModel,
        data: ConnectOnboardingLinkRequest,
    ) -> str:
        if user.user_type is not UserType.CLEANER or user.cleaner_profile is None:
            raise PaymentAccessError.cleaner_profile_required()
        cleaner_profile = user.cleaner_profile
        if (
            cleaner_profile.background_check_status
            is not CleanerBackgroundCheckStatus.VERIFIED
        ):
            raise PaymentAccessError.cleaner_verification_required()
        prefill = self._build_connect_onboarding_prefill(data)
        if cleaner_profile.stripe_account_id is None:
            prefill = self._require_initial_connect_prefill(prefill)
        (
            account_id,
            charges_enabled,
            payouts_enabled,
        ) = await self.stripe_service.ensure_connected_account(
            cleaner_profile=cleaner_profile,
            user=user,
            prefill=prefill,
        )
        cleaner_profile.stripe_account_id = account_id
        cleaner_profile.stripe_charges_enabled = charges_enabled
        cleaner_profile.stripe_payouts_enabled = payouts_enabled
        await self.db_session.commit()
        return await self.stripe_service.create_account_link(
            account_id=account_id,
            return_path=data.return_path,
        )

    async def refresh_connect_account_status(
        self,
        *,
        user: UserModel,
    ) -> ConnectAccountStatus:
        if user.user_type is not UserType.CLEANER or user.cleaner_profile is None:
            raise PaymentAccessError.cleaner_profile_required()
        cleaner_profile = user.cleaner_profile
        if cleaner_profile.stripe_account_id is None:
            return ConnectAccountStatus(
                stripe_account_id=None,
                charges_enabled=cleaner_profile.stripe_charges_enabled,
                payouts_enabled=cleaner_profile.stripe_payouts_enabled,
                payout_status="not_started",
            )
        account_status = await self.stripe_service.retrieve_connected_account_status(
            account_id=cleaner_profile.stripe_account_id
        )
        cleaner_profile.stripe_charges_enabled = account_status.charges_enabled
        cleaner_profile.stripe_payouts_enabled = account_status.payouts_enabled
        await self.db_session.commit()
        return account_status

    async def remove_connected_account_by_id(
        self,
        *,
        stripe_account_id: str,
    ) -> ConnectedAccountRemovalResult:
        normalized_account_id = _normalize_optional_text(stripe_account_id)
        if normalized_account_id is None:
            raise PaymentValidationError.field_required(field_name="stripe_account_id")

        cleaner_profile = await self.db_session.scalar(
            select(CleanerProfileModel).where(
                CleanerProfileModel.stripe_account_id == normalized_account_id
            )
        )

        await self.stripe_service.delete_connected_account(
            account_id=normalized_account_id
        )

        if cleaner_profile is None:
            await self.db_session.commit()
            return ConnectedAccountRemovalResult(
                stripe_account_id=normalized_account_id
            )

        cleaner_email = None
        if cleaner_profile.user is not None:
            cleaner_email = cleaner_profile.user.email
        result = ConnectedAccountRemovalResult(
            stripe_account_id=normalized_account_id,
            cleaner_profile_id=cleaner_profile.id,
            cleaner_email=cleaner_email,
        )
        self._clear_cleaner_profile_connect_state(cleaner_profile)
        await self.db_session.commit()
        return result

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
        payment_intent_id = _optional_string(session, "payment_intent")
        if payment_intent_id is not None:
            payment.stripe_payment_intent_id = payment_intent_id
        if payment.paid_at is None:
            payment.paid_at = datetime.datetime.now(datetime.UTC)
        payment.booking.status = BookingStatus.CONFIRMED
        await self.notification_service.send_booking_confirmed_emails(
            booking=payment.booking
        )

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
