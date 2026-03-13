import logging

from advanced_alchemy.exceptions import (
    NotFoundError,
    RepositoryError,
)
from litestar import Controller, Request, delete, get, patch, post
from litestar.datastructures import UploadFile
from litestar.exceptions import HTTPException
from litestar.params import Parameter
from litestar.response import Response
from sqlalchemy.ext.asyncio import AsyncSession

from backend.api.pagination import CursorPage, CursorPageMeta
from backend.apps.cleaner_onboarding.services import (
    CleanerOnboardingConfigurationError,
    CleanerOnboardingUploadError,
    CleanerOnboardingValidationError,
)
from backend.apps.users.auth import create_access_token
from backend.apps.users.models import UserModel
from backend.apps.users.pagination import UserCursorPaginator
from backend.apps.users.profile_pictures import (
    UserProfilePictureNotFoundError,
    UserProfilePictureStorage,
)
from backend.apps.users.schemas import (
    DeleteResponse,
    LoginRequest,
    LoginResponse,
    UserCreate,
    UserResponse,
    UserUpdate,
)
from backend.apps.users.services import (
    CleanerHourlyRateError,
    InvalidCredentialsError,
    UserAlreadyExistsError,
    UserFieldEmptyError,
    UserService,
    UserTypeConfigurationError,
)

logger = logging.getLogger(__name__)


def _require_user(request: Request) -> UserModel:
    user = request.user
    if not isinstance(user, UserModel):
        raise HTTPException(status_code=401, detail="User is not authenticated")
    return user


def _require_admin(user: UserModel) -> None:
    if not user.is_admin:
        raise HTTPException(status_code=403, detail="Not authorized to access users.")


async def _require_authenticated_user(
    request: Request,
    users_service: UserService,
) -> UserModel:
    user = _require_user(request)
    db_user = await users_service.get_authenticated_user(user.id)
    if db_user is None:
        raise HTTPException(status_code=401, detail="User is not authenticated")
    return db_user


class AuthController(Controller):
    path = "/api/auth"

    @post(path="/register")
    async def register(
        self,
        db_session: AsyncSession,
        data: UserCreate,
    ) -> LoginResponse:
        users_service = UserService(db_session)
        try:
            user = await users_service.create_customer_account(
                db_session=db_session,
                email=data.email,
                password=data.password,
                first_name=data.first_name,
                last_name=data.last_name,
                is_active=True,
            )
        except UserAlreadyExistsError:
            raise HTTPException(
                status_code=409, detail="User already exists."
            ) from None
        except RepositoryError as exc:
            await db_session.rollback()
            detail = exc.detail or "Unable to create user."
            raise HTTPException(status_code=400, detail=detail) from None

        token = create_access_token(user)
        return LoginResponse(
            token=token,
            user=users_service.to_schema(user, schema_type=UserResponse),
            reactivated=False,
        )

    @post(path="/login")
    async def login(
        self,
        db_session: AsyncSession,
        data: LoginRequest,
    ) -> LoginResponse:
        users_service = UserService(db_session)
        try:
            user, reactivated = await users_service.authenticate_for_login(
                db_session=db_session,
                email=data.email,
                password=data.password,
            )
        except InvalidCredentialsError:
            raise HTTPException(status_code=401, detail="Invalid credentials") from None

        token = create_access_token(user)
        return LoginResponse(
            token=token,
            user=users_service.to_schema(user, schema_type=UserResponse),
            reactivated=reactivated,
        )


class UserController(Controller):
    path = "/api/users"

    @staticmethod
    def _build_profile_picture_storage() -> UserProfilePictureStorage:
        return UserProfilePictureStorage()

    @get(path="")
    async def list_users(
        self,
        request: Request,
        db_session: AsyncSession,
        limit: int = Parameter(query="limit", ge=1, le=100, default=20, required=False),
        cursor: str | None = Parameter(query="cursor", default=None, required=False),
        search_string: str | None = Parameter(
            title="Field to search",
            query="searchString",
            default=None,
            required=False,
        ),
        search_ignore_case: bool = Parameter(
            title="Search should be case sensitive",
            query="searchIgnoreCase",
            default=True,
            required=False,
        ),
    ) -> CursorPage[UserResponse]:
        users_service = UserService(db_session)
        await _require_authenticated_user(request, users_service)

        paginator = UserCursorPaginator(
            db_session=db_session,
            search_string=search_string,
            search_ignore_case=search_ignore_case,
        )
        page = await paginator(cursor=cursor, results_per_page=limit)
        return CursorPage(
            items=list(page.items),
            page=CursorPageMeta(
                next_cursor=page.cursor,
                limit=page.results_per_page,
                has_next=page.cursor is not None,
            ),
        )

    @get(path="/{user_id:int}")
    async def get_user(
        self,
        db_session: AsyncSession,
        user_id: int = Parameter(title="User ID", description="The user to retrieve."),
    ) -> UserResponse:
        users_service = UserService(db_session)
        try:
            user = await users_service.get(user_id)
        except NotFoundError:
            raise HTTPException(status_code=404, detail="User not found.") from None
        return users_service.to_schema(user, schema_type=UserResponse)

    @get(path="/me")
    async def get_me(
        self,
        request: Request,
        db_session: AsyncSession,
    ) -> UserResponse:
        users_service = UserService(db_session)
        db_user = await _require_authenticated_user(request, users_service)
        return users_service.to_schema(db_user, schema_type=UserResponse)

    @patch(path="/me")
    async def update_me(
        self,
        request: Request,
        db_session: AsyncSession,
        data: UserUpdate,
    ) -> UserResponse:
        users_service = UserService(db_session)
        db_user = await _require_authenticated_user(request, users_service)
        try:
            updated_user = await users_service.apply_user_updates(
                db_session=db_session,
                user=db_user,
                email=data.email,
                first_name=data.first_name,
                last_name=data.last_name,
                password=data.password,
                phone_number=data.phone_number,
                bio=data.bio,
                hourly_rate_cents=data.hourly_rate_cents,
            )
        except UserFieldEmptyError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from None
        except CleanerHourlyRateError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from None
        except UserTypeConfigurationError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from None
        except UserAlreadyExistsError:
            raise HTTPException(
                status_code=409, detail="User already exists."
            ) from None
        return users_service.to_schema(updated_user, schema_type=UserResponse)

    @post(path="/me/profile-picture")
    async def upload_profile_picture(
        self,
        request: Request,
        db_session: AsyncSession,
    ) -> UserResponse:
        form = await request.form()
        uploaded_storage_uri: str | None = None
        try:
            upload = form.get("profile_picture")
            if not isinstance(upload, UploadFile):
                raise HTTPException(
                    status_code=400,
                    detail="Profile picture is required.",
                )

            users_service = UserService(db_session)
            db_user = await _require_authenticated_user(request, users_service)
            storage = self._build_profile_picture_storage()
            previous_storage_uri = db_user.profile_picture_url
            uploaded_storage_uri = await storage.upload_profile_picture(upload)
            try:
                updated_user = await users_service.set_profile_picture_url(
                    db_session=db_session,
                    user=db_user,
                    profile_picture_url=uploaded_storage_uri,
                )
            except Exception:
                try:
                    await storage.delete_profile_picture(uploaded_storage_uri)
                except Exception:
                    logger.exception(
                        "Failed to clean up uploaded profile picture %s.",
                        uploaded_storage_uri,
                    )
                raise

            if previous_storage_uri and previous_storage_uri != uploaded_storage_uri:
                try:
                    await storage.delete_profile_picture(previous_storage_uri)
                except Exception:
                    logger.exception(
                        "Failed to delete replaced profile picture %s.",
                        previous_storage_uri,
                    )

            return users_service.to_schema(updated_user, schema_type=UserResponse)
        except CleanerOnboardingValidationError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from None
        except UserTypeConfigurationError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from None
        except CleanerOnboardingConfigurationError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from None
        except CleanerOnboardingUploadError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from None
        finally:
            await form.close()

    @get(path="/me/profile-picture")
    async def get_profile_picture(
        self,
        request: Request,
        db_session: AsyncSession,
    ) -> Response[bytes]:
        users_service = UserService(db_session)
        db_user = await _require_authenticated_user(request, users_service)
        if not db_user.profile_picture_url:
            raise HTTPException(status_code=404, detail="Profile picture not found.")

        storage = self._build_profile_picture_storage()
        try:
            payload, media_type = await storage.read_profile_picture(
                db_user.profile_picture_url
            )
        except UserProfilePictureNotFoundError:
            raise HTTPException(
                status_code=404,
                detail="Profile picture not found.",
            ) from None
        except (
            CleanerOnboardingConfigurationError,
            CleanerOnboardingUploadError,
        ) as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from None

        return Response(
            payload,
            media_type=media_type,
            headers={"Cache-Control": "private, max-age=0, must-revalidate"},
            status_code=200,
        )

    @delete(path="/me", status_code=200)
    async def delete_me(
        self,
        request: Request,
        db_session: AsyncSession,
    ) -> DeleteResponse:
        users_service = UserService(db_session)
        db_user = await _require_authenticated_user(request, users_service)
        await users_service.soft_delete_user(db_session=db_session, user=db_user)
        return DeleteResponse(deleted=True)
