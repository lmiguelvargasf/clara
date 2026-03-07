from litestar import Controller, Request, post
from litestar.exceptions import HTTPException
from litestar.status_codes import (
    HTTP_201_CREATED,
    HTTP_400_BAD_REQUEST,
    HTTP_409_CONFLICT,
    HTTP_503_SERVICE_UNAVAILABLE,
)
from sqlalchemy.ext.asyncio import AsyncSession

from backend.apps.cleaner_onboarding.services import (
    CleanerOnboardingConfigurationError,
    CleanerOnboardingDuplicateEmailError,
    CleanerOnboardingService,
    CleanerOnboardingUploadError,
    CleanerOnboardingValidationError,
    GCSCleanerOnboardingStorage,
)
from backend.apps.users.schemas import LoginResponse
from backend.apps.users.services import UserService


class CleanerOnboardingController(Controller):
    path = "/api/cleaner-onboarding"

    @staticmethod
    def _build_storage() -> GCSCleanerOnboardingStorage:
        return GCSCleanerOnboardingStorage()

    @post(path="/apply", status_code=HTTP_201_CREATED)
    async def apply(
        self,
        request: Request,
        db_session: AsyncSession,
    ) -> LoginResponse:
        form = await request.form()
        try:
            submission = CleanerOnboardingService.parse_form(form)
            service = CleanerOnboardingService(
                db_session=db_session,
                users_service=UserService(db_session),
                storage=self._build_storage(),
            )
            return await service.apply(submission)
        except CleanerOnboardingValidationError as exc:
            raise HTTPException(
                status_code=HTTP_400_BAD_REQUEST,
                detail=str(exc),
            ) from None
        except CleanerOnboardingDuplicateEmailError as exc:
            raise HTTPException(
                status_code=HTTP_409_CONFLICT,
                detail=str(exc),
            ) from None
        except (
            CleanerOnboardingConfigurationError,
            CleanerOnboardingUploadError,
        ) as exc:
            raise HTTPException(
                status_code=HTTP_503_SERVICE_UNAVAILABLE,
                detail=str(exc),
            ) from None
        finally:
            await form.close()
