import msgspec
from litestar import Controller, Request, get, post
from litestar.exceptions import HTTPException
from litestar.params import Parameter
from litestar.status_codes import (
    HTTP_201_CREATED,
    HTTP_400_BAD_REQUEST,
    HTTP_409_CONFLICT,
    HTTP_503_SERVICE_UNAVAILABLE,
)
from sqlalchemy.ext.asyncio import AsyncSession

from backend.apps.cleaner_onboarding.services import (
    CleanerIdentityVerificationService,
    CleanerOnboardingConfigurationError,
    CleanerOnboardingDuplicateEmailError,
    CleanerOnboardingService,
    CleanerOnboardingStorage,
    CleanerOnboardingUploadError,
    CleanerOnboardingValidationError,
    GCSCleanerOnboardingStorage,
    LocalCleanerOnboardingStorage,
)
from backend.apps.users.schemas import LoginResponse
from backend.apps.users.services import UserAlreadyExistsError, UserService
from backend.config.base import settings


class EmailAvailabilityResponse(msgspec.Struct):
    available: bool


class CleanerOnboardingController(Controller):
    path = "/api/cleaner-onboarding"

    @staticmethod
    def _build_storage() -> CleanerOnboardingStorage:
        storage_backend = settings.cleaner_onboarding_storage_backend.strip().lower()
        if storage_backend == "local":
            return LocalCleanerOnboardingStorage()
        if storage_backend == "gcs":
            return GCSCleanerOnboardingStorage()
        raise CleanerOnboardingConfigurationError.invalid_storage_backend(
            storage_backend
        )

    @staticmethod
    def _build_identity_verifier() -> CleanerIdentityVerificationService:
        return CleanerIdentityVerificationService()

    @get(path="/check-email")
    async def check_email(
        self,
        db_session: AsyncSession,
        email: str = Parameter(query="email"),
    ) -> EmailAvailabilityResponse:
        normalized = UserService.normalize_email(email)
        if not normalized:
            raise HTTPException(
                status_code=HTTP_400_BAD_REQUEST,
                detail="Email is required.",
            )
        user_service = UserService(db_session)
        try:
            await user_service.ensure_email_available(email=normalized)
        except UserAlreadyExistsError:
            return EmailAvailabilityResponse(available=False)
        return EmailAvailabilityResponse(available=True)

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
                identity_verifier=self._build_identity_verifier(),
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
