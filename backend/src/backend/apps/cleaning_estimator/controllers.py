import re
from collections.abc import Iterable, Mapping

from litestar import Controller, Request, post
from litestar.datastructures.upload_file import UploadFile
from litestar.exceptions import HTTPException
from litestar.response import Response

from backend.apps.cleaning_estimator.receipt import build_cleaning_estimate_receipt
from backend.apps.cleaning_estimator.schemas import CleaningEstimateResponse
from backend.apps.cleaning_estimator.services import (
    CleaningEstimatorConfigurationError,
    CleaningEstimatorDependencyError,
    CleaningEstimatorResponseError,
    CleaningEstimatorService,
    CleaningEstimatorValidationError,
)

_IMAGE_UPLOAD_KEY_PATTERN = re.compile(r"^image_(\d+)$")


class CleaningEstimatorController(Controller):
    path = "/api"

    @staticmethod
    def _response_headers(
        *,
        estimate: CleaningEstimateResponse | None = None,
        gemini_status_code: int | None,
    ) -> dict[str, str] | None:
        headers: dict[str, str] = {}
        if gemini_status_code is not None:
            headers["X-Gemini-Status-Code"] = str(gemini_status_code)
        if estimate is not None:
            headers["X-Cleaning-Estimate-Receipt"] = build_cleaning_estimate_receipt(
                estimate
            )
        return headers or None

    @staticmethod
    def _iter_form_items(form_data: object) -> Iterable[tuple[object, object]]:
        items = getattr(form_data, "multi_items", None)
        if callable(items):
            return items()
        items = getattr(form_data, "items", None)
        if callable(items):
            return items()
        if isinstance(form_data, Mapping):
            return form_data.items()
        return ()

    @classmethod
    def _parse_uploads(cls, form_data: object) -> list[UploadFile]:
        numbered_uploads: list[tuple[int, UploadFile]] = []
        for raw_key, raw_value in cls._iter_form_items(form_data):
            if not isinstance(raw_key, str):
                continue
            match = _IMAGE_UPLOAD_KEY_PATTERN.match(raw_key)
            if match is None:
                continue
            if not isinstance(raw_value, UploadFile):
                raise HTTPException(
                    status_code=400,
                    detail=f"{raw_key} must be a file upload.",
                )
            numbered_uploads.append((int(match.group(1)), raw_value))

        if numbered_uploads:
            numbered_uploads.sort(key=lambda entry: entry[0])
            return [upload for _, upload in numbered_uploads]

        upload = getattr(form_data, "get", lambda *_: None)("image")
        if not isinstance(upload, UploadFile):
            raise HTTPException(status_code=400, detail="Image file is required.")
        return [upload]

    @post(path="/estimate-cleaning", status_code=200)
    async def estimate_cleaning(
        self,
        request: Request,
    ) -> Response[CleaningEstimateResponse]:
        form_data = await request.form()
        try:
            service = CleaningEstimatorService()
            result = await service.estimate_from_uploads(
                uploads=self._parse_uploads(form_data)
            )
            return Response(
                result.estimate,
                headers=self._response_headers(
                    estimate=result.estimate,
                    gemini_status_code=result.gemini_status_code,
                ),
                status_code=200,
            )
        except CleaningEstimatorValidationError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from None
        except (
            CleaningEstimatorConfigurationError,
            CleaningEstimatorDependencyError,
        ) as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from None
        except CleaningEstimatorResponseError as exc:
            raise HTTPException(
                status_code=502,
                detail=str(exc),
                headers=self._response_headers(
                    gemini_status_code=exc.gemini_status_code
                ),
            ) from None
        finally:
            await form_data.close()
