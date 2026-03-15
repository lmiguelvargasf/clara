from typing import Literal

from msgspec import Struct

ConnectPayoutStatus = Literal[
    "not_started",
    "action_required",
    "under_review",
    "restricted",
    "ready",
]


class ConnectOnboardingLinkRequest(Struct, kw_only=True):
    return_path: str | None = None
    date_of_birth: str | None = None
    address_line1: str | None = None
    address_line2: str | None = None
    city: str | None = None
    state: str | None = None
    postal_code: str | None = None
    country_code: str | None = None


class ConnectOnboardingLinkResponse(Struct, kw_only=True):
    url: str


class ConnectAccountStatusResponse(Struct, kw_only=True):
    stripe_account_id: str | None
    charges_enabled: bool
    payouts_enabled: bool
    payout_status: ConnectPayoutStatus
    disabled_reason: str | None = None


class PaymentWebhookResponse(Struct, kw_only=True):
    received: bool
