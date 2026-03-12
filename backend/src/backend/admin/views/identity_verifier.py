import datetime
import json
from collections.abc import Mapping
from typing import Any

from starlette.requests import Request
from starlette.responses import Response
from starlette.status import (
    HTTP_200_OK,
    HTTP_422_UNPROCESSABLE_CONTENT,
    HTTP_503_SERVICE_UNAVAILABLE,
)
from starlette.templating import Jinja2Templates
from starlette_admin.views import CustomView

from backend.apps.cleaner_onboarding.services import (
    CleanerIdentityVerificationError,
    CleanerIdentityVerificationResult,
    CleanerIdentityVerificationService,
    CleanerOnboardingConfigurationError,
    CleanerOnboardingService,
    CleanerOnboardingUploadError,
    CleanerOnboardingValidationError,
)


class IdentityVerifierAdminView(CustomView):
    def __init__(self) -> None:
        super().__init__(
            label="Identity Verifier",
            icon="fa fa-id-card",
            path="/tools/identity-verifier",
            template_path="tools/identity_verifier.html",
            methods=["GET", "POST"],
        )

    @staticmethod
    def _build_identity_verifier() -> CleanerIdentityVerificationService:
        return CleanerIdentityVerificationService()

    @staticmethod
    def _empty_form_values() -> dict[str, str]:
        return {
            "first_name": "",
            "last_name": "",
            "identity_document_number": "",
        }

    @classmethod
    def _extract_form_values(cls, form: Mapping[str, object]) -> dict[str, str]:
        form_values = cls._empty_form_values()
        for field_name in form_values:
            value = form.get(field_name)
            form_values[field_name] = value.strip() if isinstance(value, str) else ""
        return form_values

    @staticmethod
    def _format_bool(value: bool | None) -> str:
        if value is None:
            return "Unavailable"
        return "Yes" if value else "No"

    @staticmethod
    def _format_datetime(value: datetime.datetime | None) -> str:
        if value is not None:
            return value.isoformat()
        return "Unavailable"

    @classmethod
    def _build_result_context(
        cls,
        result: CleanerIdentityVerificationResult,
    ) -> dict[str, object]:
        payload = {
            "background_check_status": result.background_check_status.value,
            "automated_identity_verification_at": (
                None
                if result.automated_identity_verification_at is None
                else result.automated_identity_verification_at.isoformat()
            ),
            "automated_identity_verification_confidence": (
                result.automated_identity_verification_confidence
            ),
            "automated_identity_verification_summary": (
                result.automated_identity_verification_summary
            ),
            "automated_identity_verification_is_government_identity_document": (
                result.automated_identity_verification_is_government_identity_document
            ),
            "automated_identity_verification_document_is_legible": (
                result.automated_identity_verification_document_is_legible
            ),
            "automated_identity_verification_submitted_identity_number_matches": (
                result.automated_identity_verification_submitted_identity_number_matches
            ),
            "automated_identity_verification_detected_identity_document_number": (
                result.automated_identity_verification_detected_identity_document_number
            ),
            "automated_identity_verification_applicant_name_matches": (
                result.automated_identity_verification_applicant_name_matches
            ),
            "automated_identity_verification_reasons": (
                result.automated_identity_verification_reasons
            ),
        }
        status_tone = (
            "success"
            if result.background_check_status.value == "verified"
            else "warning"
        )
        return {
            "result_json": json.dumps(payload, indent=2),
            "result_rows": [
                {
                    "label": "Suggested status",
                    "value": result.background_check_status.value.title(),
                },
                {
                    "label": "Confidence",
                    "value": (
                        "Unavailable"
                        if result.automated_identity_verification_confidence is None
                        else f"{result.automated_identity_verification_confidence:.0%}"
                    ),
                },
                {
                    "label": "Government ID detected",
                    "value": cls._format_bool(
                        result.automated_identity_verification_is_government_identity_document
                    ),
                },
                {
                    "label": "Document legible",
                    "value": cls._format_bool(
                        result.automated_identity_verification_document_is_legible
                    ),
                },
                {
                    "label": "Submitted number matches",
                    "value": cls._format_bool(
                        result.automated_identity_verification_submitted_identity_number_matches
                    ),
                },
                {
                    "label": "Applicant name matches",
                    "value": cls._format_bool(
                        result.automated_identity_verification_applicant_name_matches
                    ),
                },
                {
                    "label": "Detected ID number",
                    "value": (
                        result.automated_identity_verification_detected_identity_document_number
                        or "Unavailable"
                    ),
                },
                {
                    "label": "Reviewed at",
                    "value": cls._format_datetime(
                        result.automated_identity_verification_at
                    ),
                },
            ],
            "result_summary": (
                result.automated_identity_verification_summary or "No summary returned."
            ),
            "result_reasons": (
                []
                if not result.automated_identity_verification_reasons
                else result.automated_identity_verification_reasons.splitlines()
            ),
            "result_status_tone": status_tone,
        }

    @staticmethod
    def _build_error_context(
        error: Exception,
    ) -> dict[str, list[dict[str, object]]]:
        if not isinstance(error, CleanerIdentityVerificationError):
            return {"error_details": []}

        error_details: list[dict[str, object]] = []
        seen_labels: set[str] = set()
        if error.detail:
            error_details.append(
                {
                    "label": "Parser detail",
                    "value": error.detail,
                    "multiline": False,
                }
            )
            seen_labels.add("Parser detail")
        elif error.gemini_status_code is not None:
            error_details.append(
                {
                    "label": "Gemini status code",
                    "value": str(error.gemini_status_code),
                    "multiline": False,
                }
            )
            seen_labels.add("Gemini status code")

        for label, value in error.debug_context.items():
            if label in seen_labels:
                continue
            error_details.append(
                {
                    "label": label,
                    "value": value,
                    "multiline": "\n" in value or len(value) > 120,
                }
            )
            seen_labels.add(label)

        return {"error_details": error_details}

    async def render(self, request: Request, templates: Jinja2Templates) -> Response:
        context: dict[str, Any] = {
            "title": self.title(request),
            "form_values": self._empty_form_values(),
            "selected_filename": None,
        }
        status_code = HTTP_200_OK

        if request.method == "POST":
            form = await request.form()
            try:
                context["form_values"] = self._extract_form_values(form)
                submission = CleanerOnboardingService.parse_identity_verification_form(
                    form
                )
                context["selected_filename"] = (
                    submission.identity_document_picture.filename
                )
                result = await self._build_identity_verifier().verify_submission(
                    submission
                )
                context["success_message"] = "Identity verification completed."
                context.update(self._build_result_context(result))
            except CleanerOnboardingValidationError as exc:
                context["error_message"] = str(exc)
                status_code = HTTP_422_UNPROCESSABLE_CONTENT
            except (
                CleanerIdentityVerificationError,
                CleanerOnboardingConfigurationError,
                CleanerOnboardingUploadError,
            ) as exc:
                context["error_message"] = str(exc)
                context.update(self._build_error_context(exc))
                status_code = HTTP_503_SERVICE_UNAVAILABLE
            finally:
                await form.close()

        return templates.TemplateResponse(
            request=request,
            name=self.template_path,
            context=context,
            status_code=status_code,
        )


view = IdentityVerifierAdminView()
