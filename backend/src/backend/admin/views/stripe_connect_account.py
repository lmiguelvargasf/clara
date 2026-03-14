from collections.abc import Mapping
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession
from starlette.requests import Request
from starlette.responses import Response
from starlette.status import (
    HTTP_200_OK,
    HTTP_422_UNPROCESSABLE_CONTENT,
    HTTP_503_SERVICE_UNAVAILABLE,
)
from starlette.templating import Jinja2Templates
from starlette_admin.views import CustomView

from backend.apps.payments.services import (
    ConnectedAccountRemovalResult,
    PaymentOperationError,
    PaymentService,
    PaymentValidationError,
)

_ADMIN_SESSION_UNAVAILABLE = "Admin session is unavailable."


class StripeConnectAccountAdminView(CustomView):
    def __init__(self) -> None:
        super().__init__(
            label="Stripe Connect Cleanup",
            icon="fa fa-unlink",
            path="/tools/stripe-connect-account",
            template_path="tools/stripe_connect_account.html",
            methods=["GET", "POST"],
        )

    @staticmethod
    def _empty_form_values() -> dict[str, str]:
        return {"stripe_account_id": ""}

    @classmethod
    def _extract_form_values(cls, form: Mapping[str, object]) -> dict[str, str]:
        form_values = cls._empty_form_values()
        raw_value = form.get("stripe_account_id")
        form_values["stripe_account_id"] = (
            raw_value.strip() if isinstance(raw_value, str) else ""
        )
        return form_values

    @staticmethod
    def _build_payment_service(session: AsyncSession) -> PaymentService:
        return PaymentService(session)

    @staticmethod
    def _build_result_context(
        result: ConnectedAccountRemovalResult,
    ) -> dict[str, object]:
        return {
            "result_rows": [
                {
                    "label": "Stripe account id",
                    "value": result.stripe_account_id,
                },
                {
                    "label": "Cleaner profile",
                    "value": (
                        "No matching cleaner profile was linked in Clara."
                        if result.cleaner_profile_id is None
                        else str(result.cleaner_profile_id)
                    ),
                },
                {
                    "label": "Cleaner email",
                    "value": result.cleaner_email or "Unavailable",
                },
            ]
        }

    async def render(self, request: Request, templates: Jinja2Templates) -> Response:
        context: dict[str, Any] = {
            "title": self.title(request),
            "form_values": self._empty_form_values(),
        }
        status_code = HTTP_200_OK

        if request.method == "POST":
            form = await request.form()
            try:
                context["form_values"] = self._extract_form_values(form)
                session = request.state.session
                if not isinstance(session, AsyncSession):
                    context["error_message"] = _ADMIN_SESSION_UNAVAILABLE
                    status_code = HTTP_503_SERVICE_UNAVAILABLE
                else:
                    result = await self._build_payment_service(
                        session
                    ).remove_connected_account_by_id(
                        stripe_account_id=context["form_values"]["stripe_account_id"]
                    )
                    context["success_message"] = "Connected account removed."
                    context.update(self._build_result_context(result))
            except PaymentValidationError as exc:
                context["error_message"] = str(exc)
                status_code = HTTP_422_UNPROCESSABLE_CONTENT
            except PaymentOperationError as exc:
                context["error_message"] = str(exc)
                status_code = HTTP_503_SERVICE_UNAVAILABLE
            finally:
                await form.close()

        return templates.TemplateResponse(
            request=request,
            name=self.template_path,
            context=context,
            status_code=status_code,
        )


view = StripeConnectAccountAdminView()
