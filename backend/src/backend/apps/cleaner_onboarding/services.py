import asyncio
import datetime
import json
import logging
import re
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol, Self, TypeGuard, cast
from uuid import uuid4

from advanced_alchemy.exceptions import RepositoryError
from google.api_core import exceptions as google_exceptions
from google.auth import exceptions as google_auth_exceptions
from google.cloud import storage
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.ext.asyncio import AsyncSession

from backend.apps.cleaner_onboarding.schemas import (
    CleanerIdentityVerificationSubmission,
    CleanerOnboardingAssetKind,
    CleanerOnboardingSubmission,
    CleanerOnboardingUpload,
    StoredCleanerOnboardingAsset,
)
from backend.apps.users.auth import create_access_token
from backend.apps.users.models import CleanerBackgroundCheckStatus
from backend.apps.users.schemas import LoginResponse, UserResponse
from backend.apps.users.services import UserAlreadyExistsError, UserService
from backend.config.base import settings

logger = logging.getLogger(__name__)

_TRUTHY_VALUES = {"1", "on", "true", "yes"}
_ALLOWED_IMAGE_CONTENT_TYPES = {
    "image/jpeg",
    "image/png",
    "image/webp",
}
_AUTOMATED_IDENTITY_VERIFICATION_CONFIDENCE_THRESHOLD = 0.9
_AUTOMATED_IDENTITY_VERIFICATION_MAX_OUTPUT_TOKENS = 1024
_AUTOMATED_IDENTITY_VERIFICATION_RETRY_MAX_OUTPUT_TOKENS = 2048
_AUTOMATED_IDENTITY_VERIFICATION_MODEL = "gemini-3.1-flash-lite-preview"
_AUTOMATED_IDENTITY_VERIFICATION_THINKING_LEVEL = "minimal"
_AUTOMATED_IDENTITY_VERIFICATION_SYSTEM_INSTRUCTION = (
    "You review uploaded identity documents for a cleaner onboarding team. "
    "Be conservative. Only recommend automatic approval when the image clearly "
    "shows a government-issued identity document, the submitted document number "
    "matches what is visible on the document, and the applicant name is not in "
    "conflict with the document when it is legible. If you are unsure, lower the "
    "confidence and leave the case for human review."
)
_AUTOMATED_IDENTITY_VERIFICATION_PROMPT = (
    "Review this uploaded identity document image for cleaner onboarding.\n"
    "Applicant first name: {first_name}\n"
    "Applicant last name: {last_name}\n"
    "Submitted identity document number: {identity_document_number}\n\n"
    "Determine whether the image contains a government-issued identity document, "
    "whether it is legible enough for verification, whether the visible document "
    "number matches the submitted number, and whether the applicant name matches "
    "when the name is readable. Return one compact JSON object only. "
    "Do not include markdown, code fences, or explanatory text outside the JSON. "
    "Keep reasons short."
)
_FILENAME_SANITIZE_PATTERN = re.compile(r"[^a-zA-Z0-9._-]+")
_IDENTITY_DOCUMENT_TOKEN_PATTERN = re.compile(r"[^a-z0-9]+")
_JSON_CODE_FENCE_PATTERN = re.compile(r"^```(?:json)?\s*|\s*```$", re.IGNORECASE)
_MAX_GEMINI_DIAGNOSTIC_CHARS = 4000


class CleanerOnboardingError(ValueError):
    pass


class CleanerOnboardingValidationError(CleanerOnboardingError):
    @classmethod
    def required(cls, field_name: str) -> Self:
        return cls(f"{field_name} is required.")

    @classmethod
    def invalid_upload_type(cls) -> Self:
        return cls("Uploads must be JPEG, PNG, or WebP images.")

    @classmethod
    def upload_empty(cls) -> Self:
        return cls("Uploaded file cannot be empty.")

    @classmethod
    def upload_too_large(cls, *, max_bytes: int) -> Self:
        max_size_mb = max_bytes / (1024 * 1024)
        return cls(f"Uploaded file exceeds the {max_size_mb:.0f} MB limit.")

    @classmethod
    def password_too_short(cls) -> Self:
        return cls("Password must be at least 8 characters.")

    @classmethod
    def passwords_do_not_match(cls) -> Self:
        return cls("Passwords do not match.")

    @classmethod
    def background_check_consent_required(cls) -> Self:
        return cls("Background check consent is required.")


class CleanerOnboardingDuplicateEmailError(CleanerOnboardingError):
    def __init__(self) -> None:
        super().__init__("User already exists.")


class CleanerOnboardingConfigurationError(CleanerOnboardingError):
    @classmethod
    def uploads_not_configured(cls) -> Self:
        return cls("Cleaner onboarding uploads are not configured.")

    @classmethod
    def invalid_storage_backend(cls, backend: str) -> Self:
        return cls(f"Unsupported cleaner onboarding storage backend: {backend}.")


class CleanerOnboardingUploadError(CleanerOnboardingError):
    @classmethod
    def unavailable(cls) -> Self:
        return cls("Unable to upload files right now. Please try again.")


class GeminiCleanerIdentityVerificationModel(BaseModel):
    model_config = ConfigDict(extra="ignore")

    is_government_identity_document: bool
    document_is_legible: bool
    submitted_identity_number_matches: bool
    detected_identity_document_number: str | None = None
    applicant_name_matches: bool | None = None
    confidence: float
    summary: str
    reasons: list[str] = Field(default_factory=list)


@dataclass(slots=True, frozen=True)
class CleanerIdentityVerificationResult:
    background_check_status: CleanerBackgroundCheckStatus
    automated_identity_verification_at: datetime.datetime | None = None
    automated_identity_verification_confidence: float | None = None
    automated_identity_verification_summary: str | None = None
    automated_identity_verification_is_government_identity_document: bool | None = None
    automated_identity_verification_document_is_legible: bool | None = None
    automated_identity_verification_submitted_identity_number_matches: bool | None = (
        None
    )
    automated_identity_verification_detected_identity_document_number: str | None = None
    automated_identity_verification_applicant_name_matches: bool | None = None
    automated_identity_verification_reasons: str | None = None


class CleanerIdentityVerificationError(RuntimeError):
    def __init__(
        self,
        message: str,
        *,
        gemini_status_code: int | None = None,
        detail: str | None = None,
        debug_context: Mapping[str, str] | None = None,
    ) -> None:
        super().__init__(message)
        self.gemini_status_code = gemini_status_code
        self.detail = detail
        self.debug_context = dict(debug_context or {})


class CleanerIdentityVerificationConfigurationError(CleanerIdentityVerificationError):
    @classmethod
    def missing_api_key(cls) -> Self:
        return cls("GEMINI_API_KEY is not configured.")


class CleanerIdentityVerificationDependencyError(CleanerIdentityVerificationError):
    @classmethod
    def missing_google_genai(cls) -> Self:
        return cls("google-genai dependency is not available.")


class CleanerIdentityVerificationResponseError(CleanerIdentityVerificationError):
    @classmethod
    def invalid_model_response(
        cls,
        *,
        gemini_status_code: int | None = None,
        detail: str | None = None,
        debug_context: Mapping[str, str] | None = None,
    ) -> Self:
        return cls(
            "Gemini returned an invalid identity verification response.",
            gemini_status_code=gemini_status_code,
            detail=detail,
            debug_context=debug_context,
        )

    @classmethod
    def upstream_request_failed(
        cls,
        *,
        detail: str,
        gemini_status_code: int | None,
    ) -> Self:
        return cls(detail, gemini_status_code=gemini_status_code)


def _clean_text(value: object, field_name: str) -> str:
    if not isinstance(value, str):
        raise CleanerOnboardingValidationError.required(field_name)
    cleaned = value.strip()
    if not cleaned:
        raise CleanerOnboardingValidationError.required(field_name)
    return cleaned


def _clean_optional_text(value: object) -> str | None:
    if not isinstance(value, str):
        return None
    cleaned = value.strip()
    return cleaned or None


def _parse_consent(value: object) -> bool:
    if isinstance(value, str):
        return value.strip().lower() in _TRUTHY_VALUES
    return False


def _is_upload(value: object) -> TypeGuard[CleanerOnboardingUpload]:
    return (
        hasattr(value, "filename")
        and hasattr(value, "content_type")
        and callable(getattr(value, "read", None))
        and callable(getattr(value, "seek", None))
    )


def _extract_upload(
    form: Mapping[str, object], field_name: str
) -> CleanerOnboardingUpload:
    upload = form.get(field_name)
    if not _is_upload(upload):
        raise CleanerOnboardingValidationError.required(field_name)
    if not upload.filename:
        raise CleanerOnboardingValidationError.required(field_name)
    return upload


def _sanitize_filename(filename: str) -> str:
    suffix = Path(filename).suffix.lower()
    stem = Path(filename).stem.strip() or "upload"
    cleaned_stem = _FILENAME_SANITIZE_PATTERN.sub("-", stem).strip("-") or "upload"
    return f"{cleaned_stem}{suffix}"


async def _read_upload_payload(
    *,
    asset_kind: CleanerOnboardingAssetKind,
    upload: CleanerOnboardingUpload,
    max_bytes: int,
) -> tuple[str, str, bytes]:
    filename = upload.filename
    if not filename:
        raise CleanerOnboardingValidationError.required(asset_kind.value)

    content_type = (upload.content_type or "").strip().lower()
    if content_type not in _ALLOWED_IMAGE_CONTENT_TYPES:
        raise CleanerOnboardingValidationError.invalid_upload_type()

    await upload.seek(0)

    # Bound reads to avoid buffering arbitrarily large uploads before we can
    # enforce the configured file-size limit.
    file_bytes = bytearray()
    chunk_size = 64 * 1024
    while True:
        remaining = max_bytes + 1 - len(file_bytes)
        if remaining <= 0:
            break
        chunk = await upload.read(min(chunk_size, remaining))
        if not chunk:
            break
        file_bytes.extend(chunk)

    if not file_bytes:
        raise CleanerOnboardingValidationError.upload_empty()
    if len(file_bytes) > max_bytes:
        raise CleanerOnboardingValidationError.upload_too_large(max_bytes=max_bytes)

    return filename, content_type, bytes(file_bytes)


def _build_object_name(
    *,
    upload_prefix: str,
    asset_kind: CleanerOnboardingAssetKind,
    filename: str,
) -> str:
    timestamp = datetime.datetime.now(datetime.UTC).strftime("%Y/%m/%d")
    safe_filename = _sanitize_filename(filename)
    return (
        f"{upload_prefix}/{asset_kind.value}/{timestamp}/{uuid4().hex}-{safe_filename}"
    )


class CleanerIdentityVerificationPayload(Protocol):
    first_name: str
    last_name: str
    identity_document_number: str
    identity_document_picture: CleanerOnboardingUpload


class _GeminiThinkingConfigFactory(Protocol):
    def __call__(self, *, thinking_level: str) -> object: ...


class _GeminiGenerateContentConfigFactory(Protocol):
    def __call__(
        self,
        *,
        system_instruction: str,
        response_mime_type: str,
        response_schema: type[GeminiCleanerIdentityVerificationModel],
        temperature: int,
        max_output_tokens: int,
        thinking_config: object,
    ) -> object: ...


class _GeminiUserContentFactory(Protocol):
    def __call__(self, parts: list[object]) -> object: ...


class _GeminiPartFactory(Protocol):
    @staticmethod
    def from_bytes(*, data: bytes, mime_type: str) -> object: ...


class _GeminiTypesModule(Protocol):
    ThinkingConfig: _GeminiThinkingConfigFactory
    GenerateContentConfig: _GeminiGenerateContentConfigFactory
    UserContent: _GeminiUserContentFactory
    Part: _GeminiPartFactory


class _GeminiModelsAPI(Protocol):
    async def generate_content(
        self,
        *,
        model: str,
        contents: object,
        config: object,
    ) -> object: ...


class _GeminiAsyncAPI(Protocol):
    models: _GeminiModelsAPI


class _GeminiClient(Protocol):
    aio: _GeminiAsyncAPI


class CleanerIdentityVerifier(Protocol):
    async def verify_submission(
        self,
        submission: CleanerIdentityVerificationPayload,
    ) -> CleanerIdentityVerificationResult: ...


class CleanerIdentityVerificationService:
    def __init__(
        self,
        *,
        api_key: str | None = None,
        model: str = _AUTOMATED_IDENTITY_VERIFICATION_MODEL,
        system_instruction: str = _AUTOMATED_IDENTITY_VERIFICATION_SYSTEM_INSTRUCTION,
        confidence_threshold: float = (
            _AUTOMATED_IDENTITY_VERIFICATION_CONFIDENCE_THRESHOLD
        ),
    ) -> None:
        self.api_key = settings.gemini_api_key if api_key is None else api_key
        self.model = model
        self.system_instruction = system_instruction
        self.confidence_threshold = confidence_threshold

    @staticmethod
    def _normalize_document_number(value: str | None) -> str:
        if value is None:
            return ""
        return _IDENTITY_DOCUMENT_TOKEN_PATTERN.sub("", value.strip().lower())

    @staticmethod
    def _coerce_bool(value: object, *, default: bool = False) -> bool:
        if isinstance(value, bool):
            return value
        if isinstance(value, int | float):
            return bool(value)
        if not isinstance(value, str):
            return default

        normalized = value.strip().lower()
        if normalized in {"true", "yes", "1", "match", "matches"}:
            return True
        if normalized in {"false", "no", "0", "mismatch", "does_not_match"}:
            return False
        return default

    @classmethod
    def _coerce_optional_bool(cls, value: object) -> bool | None:
        if value is None:
            return None
        if isinstance(value, str) and not value.strip():
            return None
        return cls._coerce_bool(value)

    @staticmethod
    def _coerce_string(value: object) -> str | None:
        if value is None:
            return None
        text = str(value).strip()
        return text or None

    @staticmethod
    def _normalize_string_list(value: object) -> list[str]:
        if value is None:
            return []
        if isinstance(value, str):
            text = value.strip()
            if not text:
                return []
            if "," not in text and ";" not in text and "\n" not in text:
                return [text]
            return [
                item.strip(" -\t")
                for item in re.split(r"[,;\n]+", text)
                if item.strip(" -\t")
            ]
        if isinstance(value, list | tuple | set):
            return [text for item in value if (text := str(item).strip())]
        text = str(value).strip()
        return [text] if text else []

    @staticmethod
    def _normalize_confidence(value: object) -> float:
        if isinstance(value, bool):
            return 0.0
        if isinstance(value, int | float):
            numeric = float(value)
        else:
            text = str(value).strip()
            if not text:
                return 0.0
            try:
                numeric = float(text)
            except ValueError:
                return 0.0

        if numeric > 1:
            numeric /= 100
        return max(0.0, min(1.0, numeric))

    @staticmethod
    def _materialize_mapping(payload: object) -> Mapping[str, object] | None:
        if isinstance(payload, Mapping):
            return cast("Mapping[str, object]", payload)

        model_dump = getattr(payload, "model_dump", None)
        if callable(model_dump):
            dumped = model_dump()
            if isinstance(dumped, Mapping):
                return cast("Mapping[str, object]", dumped)

        to_dict = getattr(payload, "dict", None)
        if callable(to_dict):
            dumped = to_dict()
            if isinstance(dumped, Mapping):
                return cast("Mapping[str, object]", dumped)

        return None

    @staticmethod
    def _first_value(mapping: Mapping[str, object], *keys: str) -> object:
        for key in keys:
            if key in mapping:
                return mapping[key]
        return None

    @classmethod
    def _extract_json_payload(cls, payload: str) -> object | None:
        stripped = payload.strip()
        if not stripped:
            return None

        candidates = [stripped, _JSON_CODE_FENCE_PATTERN.sub("", stripped)]
        start = stripped.find("{")
        end = stripped.rfind("}")
        if start != -1 and end > start:
            candidates.append(stripped[start : end + 1])

        for candidate in candidates:
            try:
                return json.loads(candidate)
            except json.JSONDecodeError:
                continue
        return None

    @classmethod
    def _extract_response_text(cls, response: object) -> str | None:
        text_payload = getattr(response, "text", None)
        if isinstance(text_payload, str) and text_payload.strip():
            return text_payload

        parts = getattr(response, "parts", None)
        if not isinstance(parts, list | tuple):
            return None

        text_chunks: list[str] = []
        for part in parts:
            part_text = getattr(part, "text", None)
            if isinstance(part_text, str) and part_text.strip():
                text_chunks.append(part_text)
        return "".join(text_chunks) if text_chunks else None

    @classmethod
    def _unwrap_payload_mapping(
        cls, payload_mapping: Mapping[str, object]
    ) -> Mapping[str, object]:
        for key in (
            "identity_verification",
            "identityVerification",
            "verification",
            "result",
            "response",
        ):
            nested_payload = cls._materialize_mapping(payload_mapping.get(key))
            if nested_payload is not None:
                return nested_payload

        if len(payload_mapping) == 1:
            only_value = next(iter(payload_mapping.values()))
            nested_payload = cls._materialize_mapping(only_value)
            if nested_payload is not None:
                return nested_payload

        return payload_mapping

    @staticmethod
    def _extract_finish_reason(response: object) -> str | None:
        candidates = getattr(response, "candidates", None)
        if not isinstance(candidates, list | tuple) or not candidates:
            return None

        finish_reason = getattr(candidates[0], "finish_reason", None)
        if finish_reason is None:
            return None

        name = getattr(finish_reason, "name", None)
        if isinstance(name, str) and name:
            return name

        value = getattr(finish_reason, "value", None)
        if isinstance(value, str) and value:
            return value

        text = str(finish_reason).strip()
        return text or None

    @staticmethod
    def _extract_token_count(response: object) -> int | None:
        candidates = getattr(response, "candidates", None)
        if not isinstance(candidates, list | tuple) or not candidates:
            return None

        token_count = getattr(candidates[0], "token_count", None)
        return token_count if isinstance(token_count, int) else None

    @staticmethod
    def _truncate_diagnostic_text(text: str) -> str:
        stripped = text.strip()
        if len(stripped) <= _MAX_GEMINI_DIAGNOSTIC_CHARS:
            return stripped
        return f"{stripped[:_MAX_GEMINI_DIAGNOSTIC_CHARS].rstrip()}..."

    @classmethod
    def _serialize_debug_value(cls, value: object) -> str | None:
        if value is None:
            return None
        if isinstance(value, str):
            text = value
        else:
            payload_mapping = cls._materialize_mapping(value)
            if payload_mapping is not None:
                text = json.dumps(payload_mapping, indent=2, default=str)
            elif isinstance(value, list | tuple | set):
                text = json.dumps(list(value), indent=2, default=str)
            else:
                text = str(value)

        stripped = text.strip()
        if not stripped:
            return None
        return cls._truncate_diagnostic_text(stripped)

    @classmethod
    def _build_invalid_response_debug_context(
        cls,
        *,
        response: object,
        gemini_status_code: int | None,
        detail: str,
        parsed_payload: object | None = None,
        text_payload: str | None = None,
    ) -> dict[str, str]:
        debug_context = {"Parser detail": detail}

        if gemini_status_code is not None:
            debug_context["Gemini status code"] = str(gemini_status_code)
        if response_id := cls._coerce_string(getattr(response, "response_id", None)):
            debug_context["Response ID"] = response_id
        if model_version := cls._coerce_string(
            getattr(response, "model_version", None)
        ):
            debug_context["Model version"] = model_version
        if finish_reason := cls._extract_finish_reason(response):
            debug_context["Finish reason"] = finish_reason
        if token_count := cls._extract_token_count(response):
            debug_context["Candidate token count"] = str(token_count)
        if prompt_feedback := cls._serialize_debug_value(
            getattr(response, "prompt_feedback", None)
        ):
            debug_context["Prompt feedback"] = prompt_feedback
        if parsed_payload is not None:
            debug_context["Parsed payload type"] = type(parsed_payload).__name__
            if serialized_payload := cls._serialize_debug_value(parsed_payload):
                debug_context["Parsed payload"] = serialized_payload
        if text_payload:
            debug_context["Raw response text"] = cls._truncate_diagnostic_text(
                text_payload
            )

        return debug_context

    @classmethod
    def _normalize_model_payload(
        cls,
        payload: object,
        *,
        response: object,
        gemini_status_code: int | None,
    ) -> GeminiCleanerIdentityVerificationModel:
        payload_mapping = cls._materialize_mapping(payload)
        if (
            payload_mapping is None
            and isinstance(payload, list | tuple)
            and len(payload) == 1
        ):
            payload_mapping = cls._materialize_mapping(payload[0])
        if payload_mapping is None and isinstance(payload, str):
            payload_mapping = cls._materialize_mapping(
                cls._extract_json_payload(payload)
            )

        if payload_mapping is None:
            detail = "Unable to coerce Gemini output into the expected JSON object."
            debug_context = cls._build_invalid_response_debug_context(
                response=response,
                gemini_status_code=gemini_status_code,
                detail=detail,
                parsed_payload=None if isinstance(payload, str) else payload,
                text_payload=payload if isinstance(payload, str) else None,
            )
            logger.warning(
                "Unable to parse Gemini identity verification payload. diagnostics=%s",
                debug_context,
            )
            raise CleanerIdentityVerificationResponseError.invalid_model_response(
                gemini_status_code=gemini_status_code,
                detail=detail,
                debug_context=debug_context,
            )
        payload_mapping = cls._unwrap_payload_mapping(payload_mapping)

        reasons = cls._normalize_string_list(
            cls._first_value(payload_mapping, "reasons", "review_reasons", "notes")
        )
        summary = cls._coerce_string(
            cls._first_value(payload_mapping, "summary", "review_summary")
        )
        if summary is None:
            summary = (
                "; ".join(reasons)
                if reasons
                else "Automated review sent this application to human verification."
            )

        return GeminiCleanerIdentityVerificationModel.model_validate(
            {
                "is_government_identity_document": cls._coerce_bool(
                    cls._first_value(
                        payload_mapping,
                        "is_government_identity_document",
                        "isGovernmentIdentityDocument",
                        "is_identity_document",
                        "isIdentityDocument",
                    )
                ),
                "document_is_legible": cls._coerce_bool(
                    cls._first_value(
                        payload_mapping,
                        "document_is_legible",
                        "documentIsLegible",
                        "is_legible",
                        "isLegible",
                    )
                ),
                "submitted_identity_number_matches": cls._coerce_bool(
                    cls._first_value(
                        payload_mapping,
                        "submitted_identity_number_matches",
                        "submittedIdentityNumberMatches",
                        "identity_number_matches",
                        "identityNumberMatches",
                    )
                ),
                "detected_identity_document_number": cls._coerce_string(
                    cls._first_value(
                        payload_mapping,
                        "detected_identity_document_number",
                        "detectedIdentityDocumentNumber",
                        "document_number",
                        "documentNumber",
                    )
                ),
                "applicant_name_matches": cls._coerce_optional_bool(
                    cls._first_value(
                        payload_mapping,
                        "applicant_name_matches",
                        "applicantNameMatches",
                        "name_matches",
                        "nameMatches",
                    )
                ),
                "confidence": cls._normalize_confidence(
                    cls._first_value(payload_mapping, "confidence", "score")
                ),
                "summary": summary,
                "reasons": reasons,
            }
        )

    @classmethod
    def _parse_response(
        cls,
        response: object,
        *,
        gemini_status_code: int | None,
    ) -> GeminiCleanerIdentityVerificationModel:
        parsed_payload = getattr(response, "parsed", None)
        if parsed_payload is not None:
            return cls._normalize_model_payload(
                parsed_payload,
                response=response,
                gemini_status_code=gemini_status_code,
            )

        text_payload = cls._extract_response_text(response)
        if isinstance(text_payload, str) and text_payload.strip():
            return cls._normalize_model_payload(
                text_payload,
                response=response,
                gemini_status_code=gemini_status_code,
            )

        detail = "Gemini returned no parsed payload and no text content."
        debug_context = cls._build_invalid_response_debug_context(
            response=response,
            gemini_status_code=gemini_status_code,
            detail=detail,
            parsed_payload=parsed_payload,
            text_payload=text_payload,
        )
        logger.warning(
            "Gemini identity verification response did not include usable text. "
            "diagnostics=%s",
            debug_context,
        )
        raise CleanerIdentityVerificationResponseError.invalid_model_response(
            gemini_status_code=gemini_status_code,
            detail=detail,
            debug_context=debug_context,
        )

    def _should_auto_verify(
        self,
        *,
        response: GeminiCleanerIdentityVerificationModel,
        submission: CleanerIdentityVerificationPayload,
    ) -> bool:
        submitted_number = self._normalize_document_number(
            submission.identity_document_number
        )
        detected_number = self._normalize_document_number(
            response.detected_identity_document_number
        )
        if detected_number:
            # A detected document number is the strongest signal we have. If it
            # contradicts the submitted number, keep the application pending.
            document_number_matches = detected_number == submitted_number
        else:
            document_number_matches = bool(response.submitted_identity_number_matches)
        applicant_name_conflict = response.applicant_name_matches is False

        return (
            response.is_government_identity_document
            and response.document_is_legible
            and document_number_matches
            and not applicant_name_conflict
            and response.confidence >= self.confidence_threshold
        )

    @staticmethod
    def _build_result(
        *,
        background_check_status: CleanerBackgroundCheckStatus,
        response: GeminiCleanerIdentityVerificationModel,
    ) -> CleanerIdentityVerificationResult:
        return CleanerIdentityVerificationResult(
            background_check_status=background_check_status,
            automated_identity_verification_at=datetime.datetime.now(datetime.UTC),
            automated_identity_verification_confidence=response.confidence,
            automated_identity_verification_summary=response.summary,
            automated_identity_verification_is_government_identity_document=(
                response.is_government_identity_document
            ),
            automated_identity_verification_document_is_legible=(
                response.document_is_legible
            ),
            automated_identity_verification_submitted_identity_number_matches=(
                response.submitted_identity_number_matches
            ),
            automated_identity_verification_detected_identity_document_number=(
                response.detected_identity_document_number
            ),
            automated_identity_verification_applicant_name_matches=(
                response.applicant_name_matches
            ),
            automated_identity_verification_reasons=(
                "\n".join(response.reasons) if response.reasons else None
            ),
        )

    @staticmethod
    def _should_retry_response_error(
        error: CleanerIdentityVerificationResponseError,
    ) -> bool:
        return error.debug_context.get("Finish reason") == "MAX_TOKENS"

    def _build_generate_content_config(
        self,
        types_module: _GeminiTypesModule,
        *,
        max_output_tokens: int,
    ) -> object:
        thinking_config_type = types_module.ThinkingConfig
        generate_content_config_type = types_module.GenerateContentConfig
        return generate_content_config_type(
            system_instruction=self.system_instruction,
            response_mime_type="application/json",
            response_schema=GeminiCleanerIdentityVerificationModel,
            temperature=0,
            max_output_tokens=max_output_tokens,
            thinking_config=thinking_config_type(
                thinking_level=_AUTOMATED_IDENTITY_VERIFICATION_THINKING_LEVEL
            ),
        )

    async def _generate_identity_verification_response(
        self,
        *,
        client: _GeminiClient,
        types_module: _GeminiTypesModule,
        prompt: str,
        file_bytes: bytes,
        mime_type: str,
        max_output_tokens: int,
    ) -> object:
        user_content_type = types_module.UserContent
        part_type = types_module.Part
        models = client.aio.models
        return await models.generate_content(
            model=self.model,
            contents=user_content_type(
                [
                    prompt,
                    part_type.from_bytes(
                        data=file_bytes,
                        mime_type=mime_type,
                    ),
                ]
            ),
            config=self._build_generate_content_config(
                types_module,
                max_output_tokens=max_output_tokens,
            ),
        )

    async def verify_submission(
        self,
        submission: CleanerIdentityVerificationPayload,
    ) -> CleanerIdentityVerificationResult:
        _, mime_type, file_bytes = await _read_upload_payload(
            asset_kind=CleanerOnboardingAssetKind.IDENTITY_DOCUMENT,
            upload=submission.identity_document_picture,
            max_bytes=settings.cleaner_onboarding_identity_document_max_bytes,
        )

        if not self.api_key:
            raise CleanerIdentityVerificationConfigurationError.missing_api_key()

        try:
            from google import genai
            from google.genai import errors as genai_errors
            from google.genai import types
        except ImportError as exc:
            raise (
                CleanerIdentityVerificationDependencyError.missing_google_genai()
            ) from exc

        client = genai.Client(api_key=self.api_key)
        typed_client = cast(_GeminiClient, client)
        typed_types = cast(_GeminiTypesModule, types)
        prompt = _AUTOMATED_IDENTITY_VERIFICATION_PROMPT.format(
            first_name=submission.first_name,
            last_name=submission.last_name,
            identity_document_number=submission.identity_document_number,
        )

        parsed_response: GeminiCleanerIdentityVerificationModel | None = None
        for attempt_number, max_output_tokens in enumerate(
            (
                _AUTOMATED_IDENTITY_VERIFICATION_MAX_OUTPUT_TOKENS,
                _AUTOMATED_IDENTITY_VERIFICATION_RETRY_MAX_OUTPUT_TOKENS,
            ),
            start=1,
        ):
            try:
                response = await self._generate_identity_verification_response(
                    client=typed_client,
                    types_module=typed_types,
                    prompt=prompt,
                    file_bytes=file_bytes,
                    mime_type=mime_type,
                    max_output_tokens=max_output_tokens,
                )
            except genai_errors.APIError as exc:
                detail = exc.message or "Gemini request failed."
                raise CleanerIdentityVerificationResponseError.upstream_request_failed(
                    detail=detail,
                    gemini_status_code=exc.code,
                ) from exc

            try:
                parsed_response = self._parse_response(
                    response,
                    gemini_status_code=200,
                )
                break
            except CleanerIdentityVerificationResponseError as exc:
                if attempt_number == 1 and self._should_retry_response_error(exc):
                    logger.warning(
                        "Retrying Gemini identity verification after truncated "
                        "structured output. diagnostics=%s",
                        exc.debug_context,
                    )
                    continue
                raise

        if parsed_response is None:
            raise CleanerIdentityVerificationResponseError.invalid_model_response(
                detail=(
                    "Identity verification failed before a parsed response was "
                    "produced."
                )
            )
        if self._should_auto_verify(response=parsed_response, submission=submission):
            return self._build_result(
                background_check_status=CleanerBackgroundCheckStatus.VERIFIED,
                response=parsed_response,
            )

        return self._build_result(
            background_check_status=CleanerBackgroundCheckStatus.PENDING,
            response=parsed_response,
        )


class CleanerOnboardingStorage(Protocol):
    async def upload_asset(
        self,
        *,
        asset_kind: CleanerOnboardingAssetKind,
        upload: CleanerOnboardingUpload,
        max_bytes: int,
    ) -> StoredCleanerOnboardingAsset: ...

    async def delete_asset(self, *, object_name: str) -> None: ...


class LocalCleanerOnboardingStorage:
    def __init__(
        self,
        *,
        upload_root: str | Path | None = None,
        upload_prefix: str | None = None,
    ) -> None:
        self._upload_root = upload_root
        self._upload_prefix = upload_prefix or settings.cleaner_onboarding_upload_prefix

    def _get_upload_root(self) -> Path:
        configured_root = (
            self._upload_root or settings.cleaner_onboarding_local_upload_dir
        )
        if isinstance(configured_root, Path):
            return configured_root.expanduser().resolve()
        if not configured_root.strip():
            raise CleanerOnboardingConfigurationError.uploads_not_configured()
        return Path(configured_root).expanduser().resolve()

    async def upload_asset(
        self,
        *,
        asset_kind: CleanerOnboardingAssetKind,
        upload: CleanerOnboardingUpload,
        max_bytes: int,
    ) -> StoredCleanerOnboardingAsset:
        filename, _, file_bytes = await _read_upload_payload(
            asset_kind=asset_kind,
            upload=upload,
            max_bytes=max_bytes,
        )
        object_name = _build_object_name(
            upload_prefix=self._upload_prefix,
            asset_kind=asset_kind,
            filename=filename,
        )
        file_path = self._get_upload_root() / object_name

        try:
            await asyncio.to_thread(file_path.parent.mkdir, parents=True, exist_ok=True)
            await asyncio.to_thread(file_path.write_bytes, file_bytes)
        except OSError as exc:
            raise CleanerOnboardingUploadError.unavailable() from exc

        return StoredCleanerOnboardingAsset(
            object_name=object_name,
            storage_uri=file_path.as_uri(),
        )

    async def delete_asset(self, *, object_name: str) -> None:
        file_path = self._get_upload_root() / object_name
        await asyncio.to_thread(file_path.unlink, missing_ok=True)


class GCSCleanerOnboardingStorage:
    def __init__(
        self,
        *,
        bucket_name: str | None = None,
        upload_prefix: str | None = None,
        client: storage.Client | None = None,
    ) -> None:
        self._bucket_name = bucket_name
        self._upload_prefix = upload_prefix or settings.cleaner_onboarding_upload_prefix
        self._client = client

    def _get_bucket_name(self) -> str:
        bucket_name = self._bucket_name or settings.cleaner_onboarding_upload_bucket
        if bucket_name is None or not bucket_name.strip():
            raise CleanerOnboardingConfigurationError.uploads_not_configured()
        return bucket_name.strip()

    def _get_client(self) -> storage.Client:
        try:
            if self._client is None:
                self._client = storage.Client()
        except (google_auth_exceptions.DefaultCredentialsError, OSError) as exc:
            raise CleanerOnboardingConfigurationError.uploads_not_configured() from exc
        return self._client

    async def upload_asset(
        self,
        *,
        asset_kind: CleanerOnboardingAssetKind,
        upload: CleanerOnboardingUpload,
        max_bytes: int,
    ) -> StoredCleanerOnboardingAsset:
        filename, content_type, file_bytes = await _read_upload_payload(
            asset_kind=asset_kind,
            upload=upload,
            max_bytes=max_bytes,
        )
        object_name = _build_object_name(
            upload_prefix=self._upload_prefix,
            asset_kind=asset_kind,
            filename=filename,
        )
        bucket_name = self._get_bucket_name()
        blob = self._get_client().bucket(bucket_name).blob(object_name)

        try:
            await asyncio.to_thread(
                blob.upload_from_string,
                file_bytes,
                content_type=content_type,
            )
        except (
            google_auth_exceptions.GoogleAuthError,
            google_exceptions.GoogleAPIError,
        ) as exc:
            raise CleanerOnboardingUploadError.unavailable() from exc

        return StoredCleanerOnboardingAsset(
            object_name=object_name,
            storage_uri=f"gs://{bucket_name}/{object_name}",
        )

    async def delete_asset(self, *, object_name: str) -> None:
        bucket_name = self._get_bucket_name()
        blob = self._get_client().bucket(bucket_name).blob(object_name)
        await asyncio.to_thread(blob.delete)


class CleanerOnboardingService:
    def __init__(
        self,
        *,
        db_session: AsyncSession,
        users_service: UserService,
        storage: CleanerOnboardingStorage,
        identity_verifier: CleanerIdentityVerifier | None = None,
    ) -> None:
        self._db_session = db_session
        self._users_service = users_service
        self._storage = storage
        self._identity_verifier = (
            CleanerIdentityVerificationService()
            if identity_verifier is None
            else identity_verifier
        )

    @staticmethod
    def parse_identity_verification_form(
        form: Mapping[str, object],
    ) -> CleanerIdentityVerificationSubmission:
        return CleanerIdentityVerificationSubmission(
            first_name=_clean_text(form.get("first_name"), "first_name"),
            last_name=_clean_text(form.get("last_name"), "last_name"),
            identity_document_number=_clean_text(
                form.get("identity_document_number"),
                "identity_document_number",
            ),
            identity_document_picture=_extract_upload(
                form,
                "identity_document_picture",
            ),
        )

    @staticmethod
    def parse_form(form: Mapping[str, object]) -> CleanerOnboardingSubmission:
        password = _clean_text(form.get("password"), "password")
        password_confirmation = _clean_text(
            form.get("password_confirmation"),
            "password_confirmation",
        )
        if len(password) < 8:
            raise CleanerOnboardingValidationError.password_too_short()
        if password != password_confirmation:
            raise CleanerOnboardingValidationError.passwords_do_not_match()
        if not _parse_consent(form.get("background_check_consent")):
            raise CleanerOnboardingValidationError.background_check_consent_required()

        identity_submission = CleanerOnboardingService.parse_identity_verification_form(
            form
        )
        return CleanerOnboardingSubmission(
            first_name=identity_submission.first_name,
            last_name=identity_submission.last_name,
            email=_clean_text(form.get("email"), "email"),
            phone_number=_clean_text(form.get("phone_number"), "phone_number"),
            password=password,
            password_confirmation=password_confirmation,
            identity_document_number=identity_submission.identity_document_number,
            background_check_consent=True,
            identity_document_picture=identity_submission.identity_document_picture,
            profile_picture=(
                profile_picture
                if _is_upload(profile_picture := form.get("profile_picture"))
                else None
            ),
            bio=_clean_optional_text(form.get("bio")),
        )

    async def apply(self, submission: CleanerOnboardingSubmission) -> LoginResponse:
        uploaded_assets: list[StoredCleanerOnboardingAsset] = []
        verification_result = await self._verify_identity_document(submission)
        try:
            identity_document_asset = await self._storage.upload_asset(
                asset_kind=CleanerOnboardingAssetKind.IDENTITY_DOCUMENT,
                upload=submission.identity_document_picture,
                max_bytes=settings.cleaner_onboarding_identity_document_max_bytes,
            )
            uploaded_assets.append(identity_document_asset)

            profile_picture_asset: StoredCleanerOnboardingAsset | None = None
            if submission.profile_picture is not None:
                profile_picture_asset = await self._storage.upload_asset(
                    asset_kind=CleanerOnboardingAssetKind.PROFILE_PICTURE,
                    upload=submission.profile_picture,
                    max_bytes=settings.cleaner_onboarding_profile_picture_max_bytes,
                )
                uploaded_assets.append(profile_picture_asset)

            user = await self._users_service.create_cleaner_account(
                db_session=self._db_session,
                email=submission.email,
                password=submission.password,
                first_name=submission.first_name,
                last_name=submission.last_name,
                phone_number=submission.phone_number,
                background_check_status=verification_result.background_check_status,
                automated_identity_verification_at=(
                    verification_result.automated_identity_verification_at
                ),
                automated_identity_verification_confidence=(
                    verification_result.automated_identity_verification_confidence
                ),
                automated_identity_verification_summary=(
                    verification_result.automated_identity_verification_summary
                ),
                automated_identity_verification_is_government_identity_document=(
                    verification_result.automated_identity_verification_is_government_identity_document
                ),
                automated_identity_verification_document_is_legible=(
                    verification_result.automated_identity_verification_document_is_legible
                ),
                automated_identity_verification_submitted_identity_number_matches=(
                    verification_result.automated_identity_verification_submitted_identity_number_matches
                ),
                automated_identity_verification_detected_identity_document_number=(
                    verification_result.automated_identity_verification_detected_identity_document_number
                ),
                automated_identity_verification_applicant_name_matches=(
                    verification_result.automated_identity_verification_applicant_name_matches
                ),
                automated_identity_verification_reasons=(
                    verification_result.automated_identity_verification_reasons
                ),
                identity_document_number=submission.identity_document_number,
                identity_document_picture_url=identity_document_asset.storage_uri,
                background_check_consent=submission.background_check_consent,
                profile_picture_url=(
                    None
                    if profile_picture_asset is None
                    else profile_picture_asset.storage_uri
                ),
                average_rating=None,
                bio=submission.bio,
                is_active=True,
            )
        except UserAlreadyExistsError as exc:
            await self._cleanup_uploaded_assets(uploaded_assets)
            raise CleanerOnboardingDuplicateEmailError from exc
        except RepositoryError as exc:
            await self._db_session.rollback()
            await self._cleanup_uploaded_assets(uploaded_assets)
            detail = exc.detail or "Unable to create cleaner account."
            raise CleanerOnboardingValidationError(detail) from None
        except Exception:
            await self._db_session.rollback()
            await self._cleanup_uploaded_assets(uploaded_assets)
            raise

        return LoginResponse(
            token=create_access_token(user),
            user=self._users_service.to_schema(user, schema_type=UserResponse),
            reactivated=False,
        )

    async def _verify_identity_document(
        self,
        submission: CleanerIdentityVerificationPayload,
    ) -> CleanerIdentityVerificationResult:
        try:
            return await self._identity_verifier.verify_submission(submission)
        except CleanerIdentityVerificationError:
            logger.exception(
                "Automated cleaner identity verification failed; leaving "
                "application pending for human review."
            )
            return CleanerIdentityVerificationResult(
                background_check_status=CleanerBackgroundCheckStatus.PENDING
            )

    async def _cleanup_uploaded_assets(
        self,
        uploaded_assets: Iterable[StoredCleanerOnboardingAsset],
    ) -> None:
        for asset in uploaded_assets:
            try:
                await self._storage.delete_asset(object_name=asset.object_name)
            except Exception:
                logger.exception(
                    "Failed to clean up cleaner onboarding upload %s.",
                    asset.object_name,
                )
