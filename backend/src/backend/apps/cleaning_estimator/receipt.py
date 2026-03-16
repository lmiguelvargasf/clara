import datetime
from typing import cast

import jwt
from jwt import InvalidTokenError

from backend.apps.cleaning_estimator.schemas import (
    CleaningAnalysis,
    CleaningEstimateResponse,
    CleaningEstimation,
)
from backend.config.base import settings

_RECEIPT_ALGORITHM = "HS256"
_RECEIPT_SCOPE = "cleaning_estimate"
_RECEIPT_VERSION = 1
_RECEIPT_TTL = datetime.timedelta(hours=1)


def _serialize_cleaning_analysis(analysis: CleaningAnalysis) -> dict[str, object]:
    return {
        "room_type": analysis.room_type,
        "room_size": analysis.room_size,
        "dirt_severity": analysis.dirt_severity,
        "clutter_multiplier": analysis.clutter_multiplier,
        "identified_obstacles": list(analysis.identified_obstacles),
    }


def _deserialize_cleaning_analysis(payload: object) -> CleaningAnalysis | None:
    if not isinstance(payload, dict):
        return None
    analysis = cast(dict[str, object], payload)
    room_type = analysis.get("room_type")
    room_size = analysis.get("room_size")
    dirt_severity = analysis.get("dirt_severity")
    clutter_multiplier = analysis.get("clutter_multiplier")
    identified_obstacles = analysis.get("identified_obstacles")

    if not isinstance(room_type, str) or not room_type.strip():
        return None
    if not isinstance(room_size, str) or room_size not in {"small", "medium", "large"}:
        return None
    if not isinstance(dirt_severity, int) or dirt_severity not in {1, 2, 3}:
        return None
    if not isinstance(clutter_multiplier, int | float) or isinstance(
        clutter_multiplier, bool
    ):
        return None
    if clutter_multiplier not in {1, 1.2, 1.5}:
        return None
    if not isinstance(identified_obstacles, list) or any(
        not isinstance(item, str) for item in identified_obstacles
    ):
        return None

    return CleaningAnalysis(
        room_type=room_type,
        room_size=room_size,
        dirt_severity=dirt_severity,
        clutter_multiplier=float(clutter_multiplier),
        identified_obstacles=cast(list[str], identified_obstacles),
    )


def serialize_cleaning_estimate_payload(
    estimate: CleaningEstimateResponse,
) -> dict[str, object]:
    return {
        "analysis": _serialize_cleaning_analysis(estimate.analysis),
        "analyses": [
            _serialize_cleaning_analysis(analysis) for analysis in estimate.analyses
        ],
        "estimation": {
            "estimated_time_minutes": estimate.estimation.estimated_time_minutes,
            "special_equipment_needed": list(
                estimate.estimation.special_equipment_needed
            ),
        },
    }


def deserialize_cleaning_estimate_payload(
    payload: dict[str, object] | None,
) -> CleaningEstimateResponse | None:
    if not payload:
        return None

    analyses_raw = payload.get("analyses")
    analyses: list[CleaningAnalysis] = []
    if isinstance(analyses_raw, list):
        for entry in analyses_raw:
            analysis = _deserialize_cleaning_analysis(entry)
            if analysis is None:
                return None
            analyses.append(analysis)

    analysis_raw = payload.get("analysis")
    estimation_raw = payload.get("estimation")
    if analyses:
        primary_analysis = analyses[0]
    else:
        primary_analysis = _deserialize_cleaning_analysis(analysis_raw)
        if primary_analysis is None:
            return None
        analyses = [primary_analysis]

    if not isinstance(estimation_raw, dict):
        return None
    estimation = cast(dict[str, object], estimation_raw)
    estimated_time_minutes = estimation.get("estimated_time_minutes")
    special_equipment_needed = estimation.get("special_equipment_needed", [])

    if not isinstance(estimated_time_minutes, int) or isinstance(
        estimated_time_minutes, bool
    ):
        return None
    if not isinstance(special_equipment_needed, list) or any(
        not isinstance(item, str) for item in special_equipment_needed
    ):
        return None

    return CleaningEstimateResponse(
        analysis=primary_analysis,
        analyses=analyses,
        estimation=CleaningEstimation(
            estimated_time_minutes=estimated_time_minutes,
            special_equipment_needed=cast(list[str], special_equipment_needed),
        ),
    )


def build_cleaning_estimate_receipt(
    estimate: CleaningEstimateResponse,
    *,
    now: datetime.datetime | None = None,
) -> str:
    issued_at = now or datetime.datetime.now(datetime.UTC)
    return jwt.encode(
        {
            "scope": _RECEIPT_SCOPE,
            "version": _RECEIPT_VERSION,
            "iat": issued_at,
            "exp": issued_at + _RECEIPT_TTL,
            "estimate": serialize_cleaning_estimate_payload(estimate),
        },
        settings.jwt_secret,
        algorithm=_RECEIPT_ALGORITHM,
    )


def parse_cleaning_estimate_receipt(
    receipt: str | None,
) -> CleaningEstimateResponse | None:
    if not receipt:
        return None

    try:
        payload = jwt.decode(
            receipt,
            settings.jwt_secret,
            algorithms=[_RECEIPT_ALGORITHM],
        )
    except InvalidTokenError:
        return None

    if not isinstance(payload, dict):
        return None
    if payload.get("scope") != _RECEIPT_SCOPE:
        return None
    if payload.get("version") != _RECEIPT_VERSION:
        return None

    estimate_payload = payload.get("estimate")
    if not isinstance(estimate_payload, dict):
        return None

    return deserialize_cleaning_estimate_payload(
        cast(dict[str, object], estimate_payload)
    )
