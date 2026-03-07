from litestar import Controller, Request, post
from litestar.datastructures.upload_file import UploadFile
from litestar.exceptions import HTTPException
from litestar.response import Response

from backend.apps.cleaning_estimator.schemas import CleaningEstimateResponse
from backend.apps.cleaning_estimator.services import (
    CleaningEstimatorConfigurationError,
    CleaningEstimatorDependencyError,
    CleaningEstimatorResponseError,
    CleaningEstimatorService,
    CleaningEstimatorValidationError,
)


class CleaningEstimatorController(Controller):
    path = "/api"

    @staticmethod
    def _debug_headers(gemini_status_code: int | None) -> dict[str, str] | None:
        if gemini_status_code is None:
            return None
        return {"X-Gemini-Status-Code": str(gemini_status_code)}

    @post(path="/estimate-cleaning", status_code=200)
    async def estimate_cleaning(
        self,
        request: Request,
    ) -> Response[CleaningEstimateResponse]:
        form_data = await request.form()
        try:
            upload = form_data.get("image")
            if not isinstance(upload, UploadFile):
                raise HTTPException(status_code=400, detail="Image file is required.")

            service = CleaningEstimatorService()
            result = await service.estimate_from_upload(upload=upload)
            return Response(
                result.estimate,
                headers=self._debug_headers(result.gemini_status_code),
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
                headers=self._debug_headers(exc.gemini_status_code),
            ) from None
        finally:
            await form_data.close()
