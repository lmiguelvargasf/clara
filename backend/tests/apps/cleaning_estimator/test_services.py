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
    analysis = CleaningAnalysis(
        room_type="bedroom",
        room_size="medium",
        dirt_severity=1,
        clutter_multiplier=1.2,
        identified_obstacles=["laundry_on_floor"],
    )
    return CleaningEstimateResponse(
        analysis=analysis,
        analyses=[analysis],
        estimation=CleaningEstimation(
            estimated_time_minutes=60,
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
    config = cast(types.GenerateContentConfig, captured_call["config"])
    assert contents.parts[1].inline_data is not None
    assert contents.parts[1].inline_data.mime_type == "image/heic"
    assert "office" in str(config.system_instruction).lower()
    assert "workspace" in str(config.system_instruction).lower()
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
    estimate = CleaningEstimatorService._build_estimate_response([parsed])

    assert estimate.analysis.room_type == "kitchen"
    assert estimate.analysis.room_size == "medium"
    assert estimate.analysis.dirt_severity == 2
    assert estimate.analysis.clutter_multiplier == 1.2
    assert estimate.analysis.identified_obstacles == [
        "dishes in sink",
        "bags on floor",
    ]
    assert estimate.estimation.estimated_time_minutes == 60
    assert estimate.estimation.special_equipment_needed == [
        "heavy-duty degreaser",
        "vacuum",
    ]


def test_parse_response_reads_text_from_candidate_content_parts() -> None:
    response = SimpleNamespace(
        text=None,
        candidates=[
            SimpleNamespace(
                content=SimpleNamespace(
                    parts=[
                        SimpleNamespace(
                            text=(
                                '{"room_type":"office","room_size":"medium",'
                                '"dirt_severity":2,"clutter_multiplier":1.2,'
                                '"identified_obstacles":["paper piles"],'
                                '"special_equipment_needed":["vacuum"]}'
                            )
                        )
                    ]
                )
            )
        ],
    )

    parsed = CleaningEstimatorService._parse_response(
        response,
        gemini_status_code=200,
    )
    estimate = CleaningEstimatorService._build_estimate_response([parsed])

    assert estimate.analysis.room_type == "office"
    assert estimate.analysis.identified_obstacles == ["paper piles"]
    assert estimate.estimation.special_equipment_needed == ["vacuum"]


def test_parse_response_accepts_office_room_type() -> None:
    response = SimpleNamespace(
        parsed={
            "room_type": "office",
            "room_size": "large",
            "dirt_severity": 3,
            "clutter_multiplier": 1.2,
            "identified_obstacles": ["paper piles", "dirty desks"],
            "special_equipment_needed": ["vacuum"],
        }
    )

    parsed = CleaningEstimatorService._parse_response(
        response,
        gemini_status_code=200,
    )
    estimate = CleaningEstimatorService._build_estimate_response([parsed])

    assert estimate.analysis.room_type == "office"
    assert estimate.analysis.room_size == "large"
    assert estimate.analysis.identified_obstacles == [
        "paper piles",
        "dirty desks",
    ]
    assert estimate.estimation.estimated_time_minutes == 120
    assert estimate.estimation.special_equipment_needed == ["vacuum"]


@pytest.mark.parametrize(
    ("room_size", "dirt_severity", "clutter_multiplier", "expected_minutes"),
    [
        ("small", 1, 1.0, 60),
        ("medium", 2, 1.2, 60),
        ("large", 3, 1.5, 120),
    ],
)
def test_calculate_estimated_time_minutes_uses_grounded_formula(
    room_size: str,
    dirt_severity: int,
    clutter_multiplier: float,
    expected_minutes: int,
) -> None:
    assert (
        CleaningEstimatorService._calculate_estimated_time_minutes(
            room_size=room_size,
            dirt_severity=dirt_severity,
            clutter_multiplier=clutter_multiplier,
        )
        == expected_minutes
    )


def test_build_estimate_response_sums_raw_minutes_before_hour_rounding() -> None:
    first = CleaningEstimatorService._normalize_payload(
        {
            "room_type": "office",
            "room_size": "small",
            "dirt_severity": 1,
            "clutter_multiplier": 1.0,
            "identified_obstacles": ["boxes"],
            "special_equipment_needed": ["vacuum"],
        },
        gemini_status_code=200,
    )
    second = CleaningEstimatorService._normalize_payload(
        {
            "room_type": "bathroom",
            "room_size": "large",
            "dirt_severity": 1,
            "clutter_multiplier": 1.0,
            "identified_obstacles": ["wet floor"],
            "special_equipment_needed": ["mop", "vacuum"],
        },
        gemini_status_code=200,
    )

    estimate = CleaningEstimatorService._build_estimate_response([first, second])

    assert estimate.analysis.room_type == "office"
    assert [analysis.room_type for analysis in estimate.analyses] == [
        "office",
        "bathroom",
    ]
    assert estimate.estimation.estimated_time_minutes == 60
    assert estimate.estimation.special_equipment_needed == ["vacuum", "mop"]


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


@pytest.mark.asyncio
async def test_estimate_from_upload_falls_back_to_non_schema_json_retry(
    mocker,
) -> None:
    captured_configs: list[object] = []
    generate_content_mock = mocker.AsyncMock(
        side_effect=[
            SimpleNamespace(),
            SimpleNamespace(),
            SimpleNamespace(
                candidates=[
                    SimpleNamespace(
                        content=SimpleNamespace(
                            parts=[
                                SimpleNamespace(
                                    text=(
                                        '{"room_type":"office","room_size":"large",'
                                        '"dirt_severity":3,"clutter_multiplier":1.2,'
                                        '"identified_obstacles":["trash bins"],'
                                        '"special_equipment_needed":["vacuum"]}'
                                    )
                                )
                            ]
                        )
                    )
                ]
            ),
        ]
    )

    async def _capture_generate_content(**kwargs: object) -> object:
        captured_configs.append(kwargs["config"])
        return await generate_content_mock(**kwargs)

    mocker.patch(
        "google.genai.Client",
        return_value=SimpleNamespace(
            aio=SimpleNamespace(
                models=SimpleNamespace(generate_content=_capture_generate_content)
            ),
        ),
    )
    upload = UploadFile(
        content_type="image/jpeg",
        filename="office.jpg",
        file_data=b"jpeg-bytes",
    )
    service = CleaningEstimatorService(api_key="test-api-key")

    result = await service.estimate_from_upload(upload=upload)

    assert result.estimate.analysis.room_type == "office"
    assert result.estimate.estimation.estimated_time_minutes == 120
    assert len(captured_configs) == 3
    assert getattr(captured_configs[0], "response_schema", None) is not None
    assert getattr(captured_configs[1], "response_schema", None) is not None
    assert getattr(captured_configs[2], "response_schema", None) is None
