from types import SimpleNamespace

from litestar import Litestar, Request
from litestar.datastructures.upload_file import UploadFile
from litestar.status_codes import (
    HTTP_200_OK,
    HTTP_400_BAD_REQUEST,
    HTTP_503_SERVICE_UNAVAILABLE,
)
from litestar.testing import AsyncTestClient

from backend.apps.cleaning_estimator.receipt import parse_cleaning_estimate_receipt
from backend.apps.cleaning_estimator.schemas import (
    CleaningAnalysis,
    CleaningEstimateResponse,
    CleaningEstimation,
)
from backend.apps.cleaning_estimator.services import (
    CleaningEstimateResult,
    CleaningEstimatorConfigurationError,
    CleaningEstimatorResponseError,
    CleaningEstimatorService,
)


def build_cleaning_estimate() -> CleaningEstimateResponse:
    analysis = CleaningAnalysis(
        room_type="kitchen",
        room_size="medium",
        dirt_severity=2,
        clutter_multiplier=1.2,
        identified_obstacles=["dishes_in_sink", "items_on_floor"],
    )
    return CleaningEstimateResponse(
        analysis=analysis,
        analyses=[analysis],
        estimation=CleaningEstimation(
            estimated_time_minutes=60,
            special_equipment_needed=["heavy_duty_degreaser"],
        ),
    )


async def test_estimate_cleaning_requires_image_file(
    test_client: AsyncTestClient[Litestar],
) -> None:
    response = await test_client.post("/api/estimate-cleaning", data={})

    assert response.status_code == HTTP_400_BAD_REQUEST
    assert response.json() == {"status_code": 400, "detail": "Image file is required."}


async def test_estimate_cleaning_returns_model_output(
    test_client: AsyncTestClient[Litestar],
    mocker,
) -> None:
    estimate = build_cleaning_estimate()
    estimate_mock = mocker.patch.object(
        CleaningEstimatorService,
        "estimate_from_uploads",
        mocker.AsyncMock(
            return_value=CleaningEstimateResult(
                estimate=estimate,
                gemini_status_code=200,
            )
        ),
    )

    response = await test_client.post(
        "/api/estimate-cleaning",
        files={"image": ("kitchen.jpg", b"fake-image", "image/jpeg")},
    )

    assert response.status_code == HTTP_200_OK
    assert response.headers["x-gemini-status-code"] == "200"
    assert (
        parse_cleaning_estimate_receipt(
            response.headers.get("x-cleaning-estimate-receipt")
        )
        == estimate
    )
    assert response.json() == {
        "analysis": {
            "room_type": "kitchen",
            "room_size": "medium",
            "dirt_severity": 2,
            "clutter_multiplier": 1.2,
            "identified_obstacles": ["dishes_in_sink", "items_on_floor"],
        },
        "analyses": [
            {
                "room_type": "kitchen",
                "room_size": "medium",
                "dirt_severity": 2,
                "clutter_multiplier": 1.2,
                "identified_obstacles": ["dishes_in_sink", "items_on_floor"],
            }
        ],
        "estimation": {
            "estimated_time_minutes": 60,
            "special_equipment_needed": ["heavy_duty_degreaser"],
        },
    }
    assert estimate_mock.await_count == 1


async def test_estimate_cleaning_accepts_multiple_images(
    test_client: AsyncTestClient[Litestar],
    mocker,
) -> None:
    estimate_mock = mocker.patch.object(
        CleaningEstimatorService,
        "estimate_from_uploads",
        mocker.AsyncMock(
            return_value=CleaningEstimateResult(
                estimate=build_cleaning_estimate(),
                gemini_status_code=200,
            )
        ),
    )

    response = await test_client.post(
        "/api/estimate-cleaning",
        files=[
            ("image_0", ("kitchen.jpg", b"fake-image-one", "image/jpeg")),
            ("image_1", ("office.jpg", b"fake-image-two", "image/jpeg")),
        ],
    )

    assert response.status_code == HTTP_200_OK
    assert estimate_mock.await_count == 1
    uploads = estimate_mock.await_args.kwargs["uploads"]
    assert [upload.filename for upload in uploads] == ["kitchen.jpg", "office.jpg"]


async def test_estimate_cleaning_returns_503_for_configuration_errors(
    test_client: AsyncTestClient[Litestar],
    mocker,
) -> None:
    mocker.patch.object(
        CleaningEstimatorService,
        "estimate_from_uploads",
        mocker.AsyncMock(
            side_effect=CleaningEstimatorConfigurationError.missing_api_key()
        ),
    )

    response = await test_client.post(
        "/api/estimate-cleaning",
        files={"image": ("kitchen.jpg", b"fake-image", "image/jpeg")},
    )

    assert response.status_code == HTTP_503_SERVICE_UNAVAILABLE
    assert response.json() == {
        "status_code": 503,
        "detail": "GEMINI_API_KEY is not configured.",
    }


async def test_estimate_cleaning_includes_gemini_status_on_parse_errors(
    test_client: AsyncTestClient[Litestar],
    mocker,
) -> None:
    mocker.patch.object(
        CleaningEstimatorService,
        "estimate_from_uploads",
        mocker.AsyncMock(
            side_effect=CleaningEstimatorResponseError.invalid_model_response(
                gemini_status_code=200
            )
        ),
    )

    response = await test_client.post(
        "/api/estimate-cleaning",
        files={"image": ("kitchen.jpg", b"fake-image", "image/jpeg")},
    )

    assert response.status_code == 502
    assert response.headers["x-gemini-status-code"] == "200"
    assert response.json() == {
        "status_code": 502,
        "detail": "Gemini returned an invalid cleaning estimate response.",
    }


async def test_estimate_cleaning_closes_form_data(
    test_client: AsyncTestClient[Litestar],
    mocker,
) -> None:
    estimate = build_cleaning_estimate()
    close_mock = mocker.AsyncMock()
    form_data = SimpleNamespace(
        get=lambda key: (
            UploadFile(
                content_type="image/jpeg",
                filename="kitchen.jpg",
                file_data=b"fake-image",
            )
            if key == "image"
            else None
        ),
        close=close_mock,
    )
    mocker.patch.object(
        CleaningEstimatorService,
        "estimate_from_uploads",
        mocker.AsyncMock(
            return_value=CleaningEstimateResult(
                estimate=estimate,
                gemini_status_code=200,
            )
        ),
    )
    mocker.patch.object(Request, "form", mocker.AsyncMock(return_value=form_data))

    response = await test_client.post(
        "/api/estimate-cleaning",
        data={"ignored": "because request.form is mocked"},
    )

    assert response.status_code == HTTP_200_OK
    close_mock.assert_awaited_once()
