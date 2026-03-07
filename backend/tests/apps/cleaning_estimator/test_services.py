from types import SimpleNamespace
from typing import cast

import pytest
from google.genai import types
from litestar.datastructures.upload_file import UploadFile

from backend.apps.cleaning_estimator.schemas import (
    CleaningAnalysis,
    CleaningEstimateResponse,
    CleaningEstimation,
)
from backend.apps.cleaning_estimator.services import (
    DEFAULT_CLEANING_ESTIMATOR_MODEL,
    CleaningEstimatorConfigurationError,
    CleaningEstimatorResponseError,
    CleaningEstimatorService,
)


def build_cleaning_estimate() -> CleaningEstimateResponse:
    return CleaningEstimateResponse(
        analysis=CleaningAnalysis(
            room_type="bedroom",
            room_size="medium",
            dirt_severity=1,
            clutter_multiplier=1.2,
            identified_obstacles=["laundry_on_floor"],
        ),
        estimation=CleaningEstimation(
            estimated_time_minutes=45,
            special_equipment_needed=[],
        ),
    )


@pytest.mark.asyncio
async def test_estimate_from_upload_infers_heic_mime_type_from_filename(mocker) -> None:
    expected = build_cleaning_estimate()
    captured_call: dict[str, object] = {}

    class FakeAsyncModels:
        async def generate_content(
            self,
            *,
            model: str,
            contents: object,
            config: object,
        ) -> object:
            captured_call["model"] = model
            captured_call["contents"] = contents
            captured_call["config"] = config
            return SimpleNamespace(
                parsed={
                    "room_type": "bedroom",
                    "room_size": "medium",
                    "dirt_severity": 1,
                    "clutter_multiplier": 1.2,
                    "identified_obstacles": ["laundry_on_floor"],
                    "special_equipment_needed": [],
                }
            )

    client_mock = mocker.patch(
        "google.genai.Client",
        return_value=SimpleNamespace(
            aio=SimpleNamespace(models=FakeAsyncModels()),
        ),
    )
    upload = UploadFile(
        content_type="application/octet-stream",
        filename="room-photo.HEIC",
        file_data=b"heic-bytes",
    )
    service = CleaningEstimatorService(api_key="test-api-key")

    response = await service.estimate_from_upload(upload=upload)

    assert response.estimate == expected
    assert response.gemini_status_code == 200
    client_mock.assert_called_once_with(api_key="test-api-key")
    assert captured_call["model"] == DEFAULT_CLEANING_ESTIMATOR_MODEL
    contents = cast(types.UserContent, captured_call["contents"])
    assert contents.parts[1].inline_data is not None
    assert contents.parts[1].inline_data.mime_type == "image/heic"
    assert upload.file.closed is True


@pytest.mark.asyncio
async def test_estimate_from_upload_requires_gemini_api_key() -> None:
    upload = UploadFile(
        content_type="image/jpeg",
        filename="room.jpg",
        file_data=b"jpeg-bytes",
    )
    service = CleaningEstimatorService(api_key="")

    with pytest.raises(CleaningEstimatorConfigurationError):
        await service.estimate_from_upload(upload=upload)


def test_parse_response_accepts_markdown_json_and_coerces_fields() -> None:
    response = SimpleNamespace(
        text="""```json
        {
          "roomType": "Kitchen",
          "roomSize": "medium sized",
          "dirtSeverity": "standard cleaning (2)",
          "clutterMultiplier": "moderate items to move",
          "identifiedObstacles": "dishes in sink, bags on floor",
          "specialEquipmentNeeded": "heavy-duty degreaser; vacuum"
        }
        ```"""
    )

    parsed = CleaningEstimatorService._parse_response(
        response,
        gemini_status_code=200,
    )

    assert parsed.analysis.room_type == "kitchen"
    assert parsed.analysis.room_size == "medium"
    assert parsed.analysis.dirt_severity == 2
    assert parsed.analysis.clutter_multiplier == 1.2
    assert parsed.analysis.identified_obstacles == [
        "dishes in sink",
        "bags on floor",
    ]
    assert parsed.estimation.estimated_time_minutes == 75
    assert parsed.estimation.special_equipment_needed == [
        "heavy-duty degreaser",
        "vacuum",
    ]


def test_calculate_estimated_time_minutes_uses_grounded_formula() -> None:
    assert (
        CleaningEstimatorService._calculate_estimated_time_minutes(
            room_size="medium",
            dirt_severity=2,
            clutter_multiplier=1.2,
        )
        == 75
    )


def test_parse_response_keeps_gemini_status_code_on_invalid_payload() -> None:
    response = SimpleNamespace(text='{"analysis": {')

    with pytest.raises(CleaningEstimatorResponseError) as exc_info:
        CleaningEstimatorService._parse_response(
            response,
            gemini_status_code=200,
        )

    assert exc_info.value.gemini_status_code == 200


@pytest.mark.asyncio
async def test_estimate_from_upload_retries_after_invalid_structured_response(
    mocker,
) -> None:
    expected = build_cleaning_estimate()
    generate_content_mock = mocker.AsyncMock(
        side_effect=[
            SimpleNamespace(text='{"room_type": "living_room", "room_size": "large"'),
            SimpleNamespace(
                parsed={
                    "room_type": "bedroom",
                    "room_size": "medium",
                    "dirt_severity": 1,
                    "clutter_multiplier": 1.2,
                    "identified_obstacles": ["laundry_on_floor"],
                    "special_equipment_needed": [],
                }
            ),
        ]
    )

    mocker.patch(
        "google.genai.Client",
        return_value=SimpleNamespace(
            aio=SimpleNamespace(
                models=SimpleNamespace(generate_content=generate_content_mock)
            ),
        ),
    )
    upload = UploadFile(
        content_type="image/jpeg",
        filename="room.jpg",
        file_data=b"jpeg-bytes",
    )
    service = CleaningEstimatorService(api_key="test-api-key")

    result = await service.estimate_from_upload(upload=upload)

    assert result.estimate == expected
    assert result.gemini_status_code == 200
    assert generate_content_mock.await_count == 2
