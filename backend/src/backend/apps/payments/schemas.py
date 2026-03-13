from msgspec import Struct


class ConnectOnboardingLinkResponse(Struct, kw_only=True):
    url: str


class PaymentWebhookResponse(Struct, kw_only=True):
    received: bool
