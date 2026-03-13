from litestar import Controller, Request, post
from litestar.exceptions import HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from backend.apps.payments.schemas import (
    ConnectOnboardingLinkResponse,
    PaymentWebhookResponse,
)
from backend.apps.payments.services import (
    PaymentAccessError,
    PaymentConfigurationError,
    PaymentOperationError,
    PaymentService,
    PaymentWebhookVerificationError,
    StripeService,
)
from backend.apps.users.models import UserModel
from backend.apps.users.services import UserService


def _require_user(request: Request) -> UserModel:
    user = request.user
    if not isinstance(user, UserModel):
        raise HTTPException(status_code=401, detail="User is not authenticated")
    return user


async def _require_authenticated_user(
    request: Request,
    users_service: UserService,
) -> UserModel:
    user = _require_user(request)
    db_user = await users_service.get_authenticated_user(user.id)
    if db_user is None:
        raise HTTPException(status_code=401, detail="User is not authenticated")
    return db_user


class PaymentController(Controller):
    path = "/api/payments"

    @staticmethod
    def _build_stripe_service() -> StripeService:
        return StripeService()

    @post(path="/connect/onboarding-link", status_code=200)
    async def create_connect_onboarding_link(
        self,
        request: Request,
        db_session: AsyncSession,
    ) -> ConnectOnboardingLinkResponse:
        users_service = UserService(db_session)
        db_user = await _require_authenticated_user(request, users_service)
        payment_service = PaymentService(
            db_session,
            stripe_service=self._build_stripe_service(),
        )
        try:
            return ConnectOnboardingLinkResponse(
                url=await payment_service.create_connect_onboarding_link(user=db_user)
            )
        except PaymentAccessError as exc:
            raise HTTPException(status_code=403, detail=str(exc)) from None
        except PaymentConfigurationError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from None
        except PaymentOperationError as exc:
            raise HTTPException(status_code=502, detail=str(exc)) from None

    @post(path="/webhook", status_code=200)
    async def handle_platform_webhook(
        self,
        request: Request,
        db_session: AsyncSession,
    ) -> PaymentWebhookResponse:
        payment_service = PaymentService(
            db_session,
            stripe_service=self._build_stripe_service(),
        )
        body = await request.body()
        signature = request.headers.get("stripe-signature")
        try:
            await payment_service.handle_platform_webhook(
                payload=body,
                signature=signature,
            )
        except PaymentConfigurationError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from None
        except PaymentWebhookVerificationError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from None
        except PaymentOperationError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from None
        return PaymentWebhookResponse(received=True)

    @post(path="/connect-webhook", status_code=200)
    async def handle_connect_webhook(
        self,
        request: Request,
        db_session: AsyncSession,
    ) -> PaymentWebhookResponse:
        payment_service = PaymentService(
            db_session,
            stripe_service=self._build_stripe_service(),
        )
        body = await request.body()
        signature = request.headers.get("stripe-signature")
        try:
            await payment_service.handle_connect_webhook(
                payload=body,
                signature=signature,
            )
        except PaymentConfigurationError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from None
        except PaymentWebhookVerificationError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from None
        except PaymentOperationError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from None
        return PaymentWebhookResponse(received=True)
