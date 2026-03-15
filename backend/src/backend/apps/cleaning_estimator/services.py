import json
import logging
import math
import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Self, cast

from litestar.datastructures.upload_file import UploadFile
from pydantic import BaseModel, ConfigDict

from backend.apps.cleaning_estimator.schemas import (
    CleaningAnalysis,
    CleaningEstimateResponse,
    CleaningEstimation,
)
from backend.config.base import settings

DEFAULT_CLEANING_ESTIMATOR_MODEL = "gemini-3-flash-preview"
DEFAULT_CLEANING_ESTIMATOR_SYSTEM_INSTRUCTION = (
    "You are an expert indoor cleaning estimator. Analyze one uploaded room, "
    "workspace, or office photo and classify the visible cleaning scope using a "
    "strict rubric. Infer the room type, room size, dirt severity, clutter "
    "multiplier, visible obstacles, and any special equipment. Return only "
    "valid JSON that matches the provided schema. Use short lower_snake_case "
    "strings for room_type. Use only small, medium, or large for room_size. "
    "Use only 1, 2, or 3 for dirt_severity. Use only 1.0, 1.2, or 1.5 for "
    "clutter_multiplier."
)
_SUPPORTED_IMAGE_MIME_TYPES = frozenset(
    {
        "image/heic",
        "image/heif",
        "image/jpeg",
        "image/png",
    }
)
_MIME_TYPE_ALIASES = {
    "image/heic-sequence": "image/heic",
    "image/heif-sequence": "image/heif",
    "image/jpg": "image/jpeg",
}
_FILENAME_EXTENSION_MIME_TYPES = {
    ".heic": "image/heic",
    ".heif": "image/heif",
    ".jpeg": "image/jpeg",
    ".jpg": "image/jpeg",
    ".png": "image/png",
}
_ESTIMATION_PROMPT = (
    "Analyze this room, workspace, or office photo and classify the cleaning "
    "scope. Focus on visible mess, grime, floor or surface obstructions, and "
    "whether any specialized supplies are needed. Return only JSON that matches "
    "the schema."
)
_RETRY_ESTIMATION_PROMPT = (
    "Analyze this room, workspace, or office photo and return one compact JSON "
    "object only. Do not use markdown fences or explanations. Include exactly "
    "these keys: room_type, room_size, dirt_severity, clutter_multiplier, "
    "identified_obstacles, and special_equipment_needed."
)
_JSON_CODE_FENCE_PATTERN = re.compile(r"^```(?:json)?\s*|\s*```$", re.IGNORECASE)
_NON_ALPHANUMERIC_PATTERN = re.compile(r"[^a-z0-9]+")
_ROOM_SIZE_BASELINE_MINUTES = {
    "small": 15,
    "medium": 30,
    "large": 45,
}
_DIRT_SEVERITY_TIME_MULTIPLIERS = {
    1: 1.0,
    2: 1.25,
    3: 1.5,
}
_ROOM_SIZE_ALIASES = {
    "compact": "small",
    "large": "large",
    "medium": "medium",
    "medium_sized": "medium",
    "small": "small",
    "spacious": "large",
    "standard": "medium",
    "tiny": "small",
}
_DIRT_SEVERITY_ALIASES = {
    "1": 1,
    "2": 2,
    "3": 3,
    "deep_clean": 3,
    "dusty": 1,
    "heavy": 3,
    "heavy_grime": 3,
    "light": 1,
    "light_dust": 1,
    "moderate": 2,
    "standard": 2,
    "standard_cleaning": 2,
}
_CLUTTER_MULTIPLIER_ALIASES = {
    "1": 1.0,
    "1_0": 1.0,
    "1_2": 1.2,
    "1_5": 1.5,
    "clear": 1.0,
    "clear_surfaces": 1.0,
    "covered_floor": 1.5,
    "floor_covered": 1.5,
    "floor_is_covered": 1.5,
    "high": 1.5,
    "low": 1.0,
    "medium": 1.2,
    "moderate": 1.2,
    "moderate_items_to_move": 1.2,
}
_MAX_OUTPUT_TOKENS = 1024
logger = logging.getLogger(__name__)


class GeminiCleaningEstimateModel(BaseModel):
    model_config = ConfigDict(extra="ignore")

    room_type: str
    room_size: str
    dirt_severity: int
    clutter_multiplier: float
    identified_obstacles: list[str]
    special_equipment_needed: list[str]


@dataclass(frozen=True)
class CleaningEstimateResult:
    estimate: CleaningEstimateResponse
    gemini_status_code: int | None


class CleaningEstimatorError(RuntimeError):
    """Base error for cleaning estimator failures."""

    def __init__(
        self,
        message: str,
        *,
        gemini_status_code: int | None = None,
    ) -> None:
        super().__init__(message)
        self.gemini_status_code = gemini_status_code


class CleaningEstimatorConfigurationError(CleaningEstimatorError):
    @classmethod
    def missing_api_key(cls) -> Self:
        return cls("GEMINI_API_KEY is not configured.")


class CleaningEstimatorDependencyError(CleaningEstimatorError):
    @classmethod
    def missing_google_genai(cls) -> Self:
        return cls("google-genai dependency is not available.")


class CleaningEstimatorValidationError(CleaningEstimatorError):
    @classmethod
    def image_required(cls) -> Self:
        return cls("Image file is required.")

    @classmethod
    def empty_upload(cls) -> Self:
        return cls("Image file must not be empty.")

    @classmethod
    def unsupported_file_type(cls, filename: str) -> Self:
        return cls(
            "Unsupported image type. Upload a JPG, PNG, HEIC, or HEIF file. "
            f"Received: {filename or 'unknown file'}."
        )


class CleaningEstimatorResponseError(CleaningEstimatorError):
    @classmethod
    def invalid_model_response(
        cls,
        *,
        gemini_status_code: int | None = None,
    ) -> Self:
        return cls(
            "Gemini returned an invalid cleaning estimate response.",
            gemini_status_code=gemini_status_code,
        )

    @classmethod
    def upstream_request_failed(
        cls,
        *,
        detail: str,
        gemini_status_code: int | None,
    ) -> Self:
        return cls(detail, gemini_status_code=gemini_status_code)


@dataclass(frozen=True)
class _NormalizedCleaningEstimate:
    analysis: CleaningAnalysis
    special_equipment_needed: tuple[str, ...]


class CleaningEstimatorService:
    def __init__(
        self,
        *,
        api_key: str | None = None,
        model: str = DEFAULT_CLEANING_ESTIMATOR_MODEL,
        system_instruction: str = DEFAULT_CLEANING_ESTIMATOR_SYSTEM_INSTRUCTION,
    ) -> None:
        self.api_key = settings.gemini_api_key if api_key is None else api_key
        self.model = model
        self.system_instruction = system_instruction

    @staticmethod
    def _normalize_content_type(content_type: str | None) -> str | None:
        if content_type is None:
            return None
        normalized = content_type.strip().lower()
        if not normalized:
            return None
        return _MIME_TYPE_ALIASES.get(normalized, normalized)

    @staticmethod
    def _infer_mime_type_from_filename(filename: str) -> str | None:
        suffix = Path(filename).suffix.lower()
        return _FILENAME_EXTENSION_MIME_TYPES.get(suffix)

    @classmethod
    def _resolve_mime_type(cls, upload: UploadFile) -> str:
        content_type = cls._normalize_content_type(upload.content_type)
        if content_type in _SUPPORTED_IMAGE_MIME_TYPES:
            return content_type

        inferred = cls._infer_mime_type_from_filename(upload.filename)
        if inferred is not None:
            return inferred

        raise CleaningEstimatorValidationError.unsupported_file_type(upload.filename)

    @staticmethod
    async def _read_upload_bytes(upload: UploadFile) -> bytes:
        await upload.seek(0)
        data = await upload.read()
        if not data:
            raise CleaningEstimatorValidationError.empty_upload()
        return data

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
    def _normalize_token(value: object) -> str:
        if not isinstance(value, str):
            return ""
        return _NON_ALPHANUMERIC_PATTERN.sub("_", value.strip().lower()).strip("_")

    @classmethod
    def _normalize_room_type(cls, value: object) -> str:
        normalized = cls._normalize_token(value)
        return normalized or "room"

    @classmethod
    def _normalize_room_size(cls, value: object) -> str:
        normalized = cls._normalize_token(value)
        if normalized in _ROOM_SIZE_BASELINE_MINUTES:
            return normalized
        return _ROOM_SIZE_ALIASES.get(normalized, "medium")

    @classmethod
    def _normalize_dirt_severity(cls, value: object) -> int:
        if isinstance(value, bool):
            return 2
        if isinstance(value, int):
            return max(1, min(3, value))
        if isinstance(value, float):
            return max(1, min(3, round(value)))

        normalized = cls._normalize_token(value)
        if normalized in _DIRT_SEVERITY_ALIASES:
            return _DIRT_SEVERITY_ALIASES[normalized]

        match = re.search(r"\b([1-3])\b", str(value))
        if match is not None:
            return int(match.group(1))

        return 2

    @classmethod
    def _normalize_clutter_multiplier(cls, value: object) -> float:
        if isinstance(value, bool):
            return 1.0
        if isinstance(value, int | float):
            numeric = float(value)
            return min((1.0, 1.2, 1.5), key=lambda candidate: abs(candidate - numeric))

        normalized = cls._normalize_token(value)
        if normalized in _CLUTTER_MULTIPLIER_ALIASES:
            return _CLUTTER_MULTIPLIER_ALIASES[normalized]

        match = re.search(r"\d+(?:\.\d+)?", str(value))
        if match is not None:
            numeric = float(match.group(0))
            return min((1.0, 1.2, 1.5), key=lambda candidate: abs(candidate - numeric))

        return 1.0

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
            result: list[str] = []
            for item in value:
                text = str(item).strip()
                if text:
                    result.append(text)
            return result
        text = str(value).strip()
        return [text] if text else []

    @staticmethod
    def _calculate_raw_estimated_time_minutes(
        *,
        room_size: str,
        dirt_severity: int,
        clutter_multiplier: float,
    ) -> float:
        baseline_minutes = _ROOM_SIZE_BASELINE_MINUTES.get(room_size, 45)
        dirt_multiplier = _DIRT_SEVERITY_TIME_MULTIPLIERS.get(dirt_severity, 1.25)
        return baseline_minutes * dirt_multiplier * clutter_multiplier

    @staticmethod
    def _round_estimated_time_minutes(raw_minutes: float) -> int:
        return max(60, math.ceil(raw_minutes / 60) * 60)

    @classmethod
    def _calculate_estimated_time_minutes(
        cls,
        *,
        room_size: str,
        dirt_severity: int,
        clutter_multiplier: float,
    ) -> int:
        return cls._round_estimated_time_minutes(
            cls._calculate_raw_estimated_time_minutes(
                room_size=room_size,
                dirt_severity=dirt_severity,
                clutter_multiplier=clutter_multiplier,
            )
        )

    @staticmethod
    def _deduplicate_strings(values: Sequence[str]) -> list[str]:
        seen: set[str] = set()
        unique_values: list[str] = []
        for value in values:
            normalized = value.strip()
            if not normalized or normalized in seen:
                continue
            seen.add(normalized)
            unique_values.append(normalized)
        return unique_values

    @classmethod
    def _build_estimate_response(
        cls,
        normalized_estimates: Sequence[_NormalizedCleaningEstimate],
    ) -> CleaningEstimateResponse:
        analyses = [estimate.analysis for estimate in normalized_estimates]
        if not analyses:
            raise CleaningEstimatorValidationError.image_required()

        raw_total_minutes = sum(
            cls._calculate_raw_estimated_time_minutes(
                room_size=analysis.room_size,
                dirt_severity=analysis.dirt_severity,
                clutter_multiplier=analysis.clutter_multiplier,
            )
            for analysis in analyses
        )
        special_equipment_needed = cls._deduplicate_strings(
            [
                equipment
                for estimate in normalized_estimates
                for equipment in estimate.special_equipment_needed
            ]
        )

        return CleaningEstimateResponse(
            analysis=analyses[0],
            analyses=analyses,
            estimation=CleaningEstimation(
                estimated_time_minutes=cls._round_estimated_time_minutes(
                    raw_total_minutes
                ),
                special_equipment_needed=special_equipment_needed,
            ),
        )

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
        if isinstance(parts, list | tuple):
            text_chunks: list[str] = []
            for part in parts:
                part_text = getattr(part, "text", None)
                if isinstance(part_text, str) and part_text.strip():
                    text_chunks.append(part_text)
            if text_chunks:
                return "".join(text_chunks)

        candidates = getattr(response, "candidates", None)
        if not isinstance(candidates, list | tuple):
            return None
        text_chunks = []
        for candidate in candidates:
            content = getattr(candidate, "content", None)
            candidate_parts = getattr(content, "parts", None)
            if not isinstance(candidate_parts, list | tuple):
                continue
            for part in candidate_parts:
                part_text = getattr(part, "text", None)
                if isinstance(part_text, str) and part_text.strip():
                    text_chunks.append(part_text)
        return "".join(text_chunks) if text_chunks else None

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

    @classmethod
    def _normalize_payload(
        cls,
        payload: object,
        *,
        gemini_status_code: int | None,
        finish_reason: str | None = None,
        token_count: int | None = None,
    ) -> _NormalizedCleaningEstimate:
        payload_mapping = cls._materialize_mapping(payload)
        if payload_mapping is None and isinstance(payload, str):
            payload_mapping = cls._materialize_mapping(
                cls._extract_json_payload(payload)
            )

        if payload_mapping is None:
            logger.warning(
                "Unable to parse Gemini cleaning estimate payload. "
                "gemini_status_code=%s finish_reason=%s token_count=%s payload=%r",
                gemini_status_code,
                finish_reason,
                token_count,
                payload,
            )
            raise CleaningEstimatorResponseError.invalid_model_response(
                gemini_status_code=gemini_status_code
            )

        analysis_mapping = cls._materialize_mapping(payload_mapping.get("analysis"))
        estimation_mapping = cls._materialize_mapping(payload_mapping.get("estimation"))

        if analysis_mapping is None:
            analysis_mapping = payload_mapping
        if estimation_mapping is None:
            estimation_mapping = payload_mapping

        room_size = cls._normalize_room_size(
            cls._first_value(
                analysis_mapping,
                "room_size",
                "roomSize",
            )
        )
        dirt_severity = cls._normalize_dirt_severity(
            cls._first_value(
                analysis_mapping,
                "dirt_severity",
                "dirtSeverity",
            )
        )
        clutter_multiplier = cls._normalize_clutter_multiplier(
            cls._first_value(
                analysis_mapping,
                "clutter_multiplier",
                "clutterMultiplier",
            )
        )
        return _NormalizedCleaningEstimate(
            analysis=CleaningAnalysis(
                room_type=cls._normalize_room_type(
                    cls._first_value(analysis_mapping, "room_type", "roomType", "type")
                ),
                room_size=room_size,
                dirt_severity=dirt_severity,
                clutter_multiplier=clutter_multiplier,
                identified_obstacles=cls._normalize_string_list(
                    cls._first_value(
                        analysis_mapping,
                        "identified_obstacles",
                        "identifiedObstacles",
                        "obstacles",
                    )
                ),
            ),
            special_equipment_needed=tuple(
                cls._normalize_string_list(
                    cls._first_value(
                        estimation_mapping,
                        "special_equipment_needed",
                        "specialEquipmentNeeded",
                        "equipment",
                    )
                )
            ),
        )

    @classmethod
    def _parse_response(
        cls,
        response: object,
        *,
        gemini_status_code: int | None,
    ) -> _NormalizedCleaningEstimate:
        finish_reason = cls._extract_finish_reason(response)
        token_count = cls._extract_token_count(response)
        parsed_payload = getattr(response, "parsed", None)
        if parsed_payload is not None:
            return cls._normalize_payload(
                parsed_payload,
                gemini_status_code=gemini_status_code,
                finish_reason=finish_reason,
                token_count=token_count,
            )

        text_payload = cls._extract_response_text(response)
        if isinstance(text_payload, str) and text_payload.strip():
            return cls._normalize_payload(
                text_payload,
                gemini_status_code=gemini_status_code,
                finish_reason=finish_reason,
                token_count=token_count,
            )

        raise CleaningEstimatorResponseError.invalid_model_response(
            gemini_status_code=gemini_status_code
        )

    async def estimate_from_upload(
        self,
        *,
        upload: UploadFile,
    ) -> CleaningEstimateResult:
        return await self.estimate_from_uploads(uploads=[upload])

    async def estimate_from_uploads(
        self,
        *,
        uploads: Sequence[UploadFile],
    ) -> CleaningEstimateResult:
        if not uploads:
            raise CleaningEstimatorValidationError.image_required()

        normalized_estimates: list[_NormalizedCleaningEstimate] = []
        gemini_status_code: int | None = None

        for upload in uploads:
            mime_type = self._resolve_mime_type(upload)
            image_bytes = await self._read_upload_bytes(upload)
            try:
                (
                    normalized_estimate,
                    gemini_status_code,
                ) = await self._estimate_from_image_bytes(
                    image_bytes=image_bytes,
                    mime_type=mime_type,
                )
            finally:
                await upload.close()
            normalized_estimates.append(normalized_estimate)

        return CleaningEstimateResult(
            estimate=self._build_estimate_response(normalized_estimates),
            gemini_status_code=gemini_status_code,
        )

    async def _estimate_from_image_bytes(
        self,
        *,
        image_bytes: bytes,
        mime_type: str,
    ) -> tuple[_NormalizedCleaningEstimate, int | None]:
        if not self.api_key:
            raise CleaningEstimatorConfigurationError.missing_api_key()

        try:
            from google import genai
            from google.genai import errors as genai_errors
            from google.genai import types
        except ImportError as exc:
            raise CleaningEstimatorDependencyError.missing_google_genai() from exc

        client = genai.Client(api_key=self.api_key)
        prompts = (
            (_ESTIMATION_PROMPT, True),
            (_RETRY_ESTIMATION_PROMPT, True),
            (_RETRY_ESTIMATION_PROMPT, False),
        )
        last_parse_error: CleaningEstimatorResponseError | None = None

        for attempt, (prompt, use_schema) in enumerate(prompts, start=1):
            try:
                if use_schema:
                    config = types.GenerateContentConfig(
                        system_instruction=self.system_instruction,
                        response_mime_type="application/json",
                        response_schema=GeminiCleaningEstimateModel,
                        temperature=0,
                        max_output_tokens=_MAX_OUTPUT_TOKENS,
                    )
                else:
                    config = types.GenerateContentConfig(
                        system_instruction=self.system_instruction,
                        response_mime_type="application/json",
                        temperature=0,
                        max_output_tokens=_MAX_OUTPUT_TOKENS,
                    )

                response = await client.aio.models.generate_content(
                    model=self.model,
                    contents=types.UserContent(
                        [
                            prompt,
                            types.Part.from_bytes(
                                data=image_bytes,
                                mime_type=mime_type,
                            ),
                        ]
                    ),
                    config=config,
                )
            except genai_errors.APIError as exc:
                detail = exc.message or "Gemini request failed."
                raise CleaningEstimatorResponseError.upstream_request_failed(
                    detail=detail,
                    gemini_status_code=exc.code,
                ) from exc

            gemini_status_code = 200
            try:
                normalized_estimate = self._parse_response(
                    response,
                    gemini_status_code=gemini_status_code,
                )
            except CleaningEstimatorResponseError as exc:
                last_parse_error = exc
                if attempt == len(prompts):
                    break
                logger.warning(
                    "Retrying Gemini cleaning estimate after invalid "
                    "structured response."
                )
                continue

            return normalized_estimate, gemini_status_code

        if last_parse_error is not None:
            raise last_parse_error

        raise CleaningEstimatorResponseError.invalid_model_response(
            gemini_status_code=200
        )
