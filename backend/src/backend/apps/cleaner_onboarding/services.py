import asyncio
import datetime
import logging
import re
from collections.abc import Iterable
from pathlib import Path
from typing import Protocol, Self
from uuid import uuid4

from advanced_alchemy.exceptions import RepositoryError
from google.api_core import exceptions as google_exceptions
from google.auth import exceptions as google_auth_exceptions
from google.cloud import storage
from litestar.datastructures import FormMultiDict, UploadFile
from sqlalchemy.ext.asyncio import AsyncSession

from backend.apps.cleaner_onboarding.schemas import (
    CleanerOnboardingAssetKind,
    CleanerOnboardingSubmission,
    StoredCleanerOnboardingAsset,
)
from backend.apps.users.auth import create_access_token
from backend.apps.users.models import CleanerBackgroundCheckStatus
from backend.apps.users.schemas import LoginResponse, UserResponse
from backend.apps.users.services import UserAlreadyExistsError, UserService
from backend.config.base import settings

logger = logging.getLogger(__name__)

_TRUTHY_VALUES = {"1", "on", "true", "yes"}
_ALLOWED_IMAGE_CONTENT_TYPES = {
    "image/jpeg",
    "image/png",
    "image/webp",
}
_FILENAME_SANITIZE_PATTERN = re.compile(r"[^a-zA-Z0-9._-]+")


class CleanerOnboardingError(ValueError):
    pass


class CleanerOnboardingValidationError(CleanerOnboardingError):
    @classmethod
    def required(cls, field_name: str) -> Self:
        return cls(f"{field_name} is required.")

    @classmethod
    def invalid_upload_type(cls) -> Self:
        return cls("Uploads must be JPEG, PNG, or WebP images.")

    @classmethod
    def upload_empty(cls) -> Self:
        return cls("Uploaded file cannot be empty.")

    @classmethod
    def upload_too_large(cls, *, max_bytes: int) -> Self:
        max_size_mb = max_bytes / (1024 * 1024)
        return cls(f"Uploaded file exceeds the {max_size_mb:.0f} MB limit.")

    @classmethod
    def password_too_short(cls) -> Self:
        return cls("Password must be at least 8 characters.")

    @classmethod
    def passwords_do_not_match(cls) -> Self:
        return cls("Passwords do not match.")

    @classmethod
    def background_check_consent_required(cls) -> Self:
        return cls("Background check consent is required.")


class CleanerOnboardingDuplicateEmailError(CleanerOnboardingError):
    def __init__(self) -> None:
        super().__init__("User already exists.")


class CleanerOnboardingConfigurationError(CleanerOnboardingError):
    @classmethod
    def uploads_not_configured(cls) -> Self:
        return cls("Cleaner onboarding uploads are not configured.")

    @classmethod
    def invalid_storage_backend(cls, backend: str) -> Self:
        return cls(f"Unsupported cleaner onboarding storage backend: {backend}.")


class CleanerOnboardingUploadError(CleanerOnboardingError):
    @classmethod
    def unavailable(cls) -> Self:
        return cls("Unable to upload files right now. Please try again.")


def _clean_text(value: object, field_name: str) -> str:
    if not isinstance(value, str):
        raise CleanerOnboardingValidationError.required(field_name)
    cleaned = value.strip()
    if not cleaned:
        raise CleanerOnboardingValidationError.required(field_name)
    return cleaned


def _clean_optional_text(value: object) -> str | None:
    if not isinstance(value, str):
        return None
    cleaned = value.strip()
    return cleaned or None


def _parse_consent(value: object) -> bool:
    if isinstance(value, str):
        return value.strip().lower() in _TRUTHY_VALUES
    return False


def _extract_upload(form: FormMultiDict, field_name: str) -> UploadFile:
    upload = form.get(field_name)
    if not isinstance(upload, UploadFile):
        raise CleanerOnboardingValidationError.required(field_name)
    if not upload.filename:
        raise CleanerOnboardingValidationError.required(field_name)
    return upload


def _sanitize_filename(filename: str) -> str:
    suffix = Path(filename).suffix.lower()
    stem = Path(filename).stem.strip() or "upload"
    cleaned_stem = _FILENAME_SANITIZE_PATTERN.sub("-", stem).strip("-") or "upload"
    return f"{cleaned_stem}{suffix}"


async def _read_upload_payload(
    *,
    asset_kind: CleanerOnboardingAssetKind,
    upload: UploadFile,
    max_bytes: int,
) -> tuple[str, str, bytes]:
    filename = upload.filename
    if not filename:
        raise CleanerOnboardingValidationError.required(asset_kind.value)

    content_type = (upload.content_type or "").strip().lower()
    if content_type not in _ALLOWED_IMAGE_CONTENT_TYPES:
        raise CleanerOnboardingValidationError.invalid_upload_type()

    # Bound reads to avoid buffering arbitrarily large uploads before we can
    # enforce the configured file-size limit.
    file_bytes = bytearray()
    chunk_size = 64 * 1024
    while True:
        remaining = max_bytes + 1 - len(file_bytes)
        if remaining <= 0:
            break
        chunk = await upload.read(min(chunk_size, remaining))
        if not chunk:
            break
        file_bytes.extend(chunk)

    if not file_bytes:
        raise CleanerOnboardingValidationError.upload_empty()
    if len(file_bytes) > max_bytes:
        raise CleanerOnboardingValidationError.upload_too_large(max_bytes=max_bytes)

    return filename, content_type, bytes(file_bytes)


def _build_object_name(
    *,
    upload_prefix: str,
    asset_kind: CleanerOnboardingAssetKind,
    filename: str,
) -> str:
    timestamp = datetime.datetime.now(datetime.UTC).strftime("%Y/%m/%d")
    safe_filename = _sanitize_filename(filename)
    return (
        f"{upload_prefix}/{asset_kind.value}/{timestamp}/{uuid4().hex}-{safe_filename}"
    )


class CleanerOnboardingStorage(Protocol):
    async def upload_asset(
        self,
        *,
        asset_kind: CleanerOnboardingAssetKind,
        upload: UploadFile,
        max_bytes: int,
    ) -> StoredCleanerOnboardingAsset: ...

    async def delete_asset(self, *, object_name: str) -> None: ...


class LocalCleanerOnboardingStorage:
    def __init__(
        self,
        *,
        upload_root: str | Path | None = None,
        upload_prefix: str | None = None,
    ) -> None:
        self._upload_root = upload_root
        self._upload_prefix = upload_prefix or settings.cleaner_onboarding_upload_prefix

    def _get_upload_root(self) -> Path:
        configured_root = (
            self._upload_root or settings.cleaner_onboarding_local_upload_dir
        )
        if isinstance(configured_root, Path):
            return configured_root.expanduser().resolve()
        if not configured_root.strip():
            raise CleanerOnboardingConfigurationError.uploads_not_configured()
        return Path(configured_root).expanduser().resolve()

    async def upload_asset(
        self,
        *,
        asset_kind: CleanerOnboardingAssetKind,
        upload: UploadFile,
        max_bytes: int,
    ) -> StoredCleanerOnboardingAsset:
        filename, _, file_bytes = await _read_upload_payload(
            asset_kind=asset_kind,
            upload=upload,
            max_bytes=max_bytes,
        )
        object_name = _build_object_name(
            upload_prefix=self._upload_prefix,
            asset_kind=asset_kind,
            filename=filename,
        )
        file_path = self._get_upload_root() / object_name

        try:
            await asyncio.to_thread(file_path.parent.mkdir, parents=True, exist_ok=True)
            await asyncio.to_thread(file_path.write_bytes, file_bytes)
        except OSError as exc:
            raise CleanerOnboardingUploadError.unavailable() from exc

        return StoredCleanerOnboardingAsset(
            object_name=object_name,
            storage_uri=file_path.as_uri(),
        )

    async def delete_asset(self, *, object_name: str) -> None:
        file_path = self._get_upload_root() / object_name
        await asyncio.to_thread(file_path.unlink, missing_ok=True)


class GCSCleanerOnboardingStorage:
    def __init__(
        self,
        *,
        bucket_name: str | None = None,
        upload_prefix: str | None = None,
        client: storage.Client | None = None,
    ) -> None:
        self._bucket_name = bucket_name
        self._upload_prefix = upload_prefix or settings.cleaner_onboarding_upload_prefix
        self._client = client

    def _get_bucket_name(self) -> str:
        bucket_name = self._bucket_name or settings.cleaner_onboarding_upload_bucket
        if bucket_name is None or not bucket_name.strip():
            raise CleanerOnboardingConfigurationError.uploads_not_configured()
        return bucket_name.strip()

    def _get_client(self) -> storage.Client:
        try:
            if self._client is None:
                self._client = storage.Client()
        except (google_auth_exceptions.DefaultCredentialsError, OSError) as exc:
            raise CleanerOnboardingConfigurationError.uploads_not_configured() from exc
        return self._client

    async def upload_asset(
        self,
        *,
        asset_kind: CleanerOnboardingAssetKind,
        upload: UploadFile,
        max_bytes: int,
    ) -> StoredCleanerOnboardingAsset:
        filename, content_type, file_bytes = await _read_upload_payload(
            asset_kind=asset_kind,
            upload=upload,
            max_bytes=max_bytes,
        )
        object_name = _build_object_name(
            upload_prefix=self._upload_prefix,
            asset_kind=asset_kind,
            filename=filename,
        )
        bucket_name = self._get_bucket_name()
        blob = self._get_client().bucket(bucket_name).blob(object_name)

        try:
            await asyncio.to_thread(
                blob.upload_from_string,
                file_bytes,
                content_type=content_type,
            )
        except (
            google_auth_exceptions.GoogleAuthError,
            google_exceptions.GoogleAPIError,
        ) as exc:
            raise CleanerOnboardingUploadError.unavailable() from exc

        return StoredCleanerOnboardingAsset(
            object_name=object_name,
            storage_uri=f"gs://{bucket_name}/{object_name}",
        )

    async def delete_asset(self, *, object_name: str) -> None:
        bucket_name = self._get_bucket_name()
        blob = self._get_client().bucket(bucket_name).blob(object_name)
        await asyncio.to_thread(blob.delete)


class CleanerOnboardingService:
    def __init__(
        self,
        *,
        db_session: AsyncSession,
        users_service: UserService,
        storage: CleanerOnboardingStorage,
    ) -> None:
        self._db_session = db_session
        self._users_service = users_service
        self._storage = storage

    @staticmethod
    def parse_form(form: FormMultiDict) -> CleanerOnboardingSubmission:
        password = _clean_text(form.get("password"), "password")
        password_confirmation = _clean_text(
            form.get("password_confirmation"),
            "password_confirmation",
        )
        if len(password) < 8:
            raise CleanerOnboardingValidationError.password_too_short()
        if password != password_confirmation:
            raise CleanerOnboardingValidationError.passwords_do_not_match()
        if not _parse_consent(form.get("background_check_consent")):
            raise CleanerOnboardingValidationError.background_check_consent_required()

        return CleanerOnboardingSubmission(
            first_name=_clean_text(form.get("first_name"), "first_name"),
            last_name=_clean_text(form.get("last_name"), "last_name"),
            email=_clean_text(form.get("email"), "email"),
            phone_number=_clean_text(form.get("phone_number"), "phone_number"),
            password=password,
            password_confirmation=password_confirmation,
            identity_document_number=_clean_text(
                form.get("identity_document_number"),
                "identity_document_number",
            ),
            background_check_consent=True,
            identity_document_picture=_extract_upload(
                form,
                "identity_document_picture",
            ),
            profile_picture=(
                profile_picture
                if isinstance(
                    profile_picture := form.get("profile_picture"),
                    UploadFile,
                )
                else None
            ),
            bio=_clean_optional_text(form.get("bio")),
        )

    async def apply(self, submission: CleanerOnboardingSubmission) -> LoginResponse:
        uploaded_assets: list[StoredCleanerOnboardingAsset] = []
        try:
            identity_document_asset = await self._storage.upload_asset(
                asset_kind=CleanerOnboardingAssetKind.IDENTITY_DOCUMENT,
                upload=submission.identity_document_picture,
                max_bytes=settings.cleaner_onboarding_identity_document_max_bytes,
            )
            uploaded_assets.append(identity_document_asset)

            profile_picture_asset: StoredCleanerOnboardingAsset | None = None
            if submission.profile_picture is not None:
                profile_picture_asset = await self._storage.upload_asset(
                    asset_kind=CleanerOnboardingAssetKind.PROFILE_PICTURE,
                    upload=submission.profile_picture,
                    max_bytes=settings.cleaner_onboarding_profile_picture_max_bytes,
                )
                uploaded_assets.append(profile_picture_asset)

            user = await self._users_service.create_cleaner_account(
                db_session=self._db_session,
                email=submission.email,
                password=submission.password,
                first_name=submission.first_name,
                last_name=submission.last_name,
                phone_number=submission.phone_number,
                background_check_status=CleanerBackgroundCheckStatus.PENDING,
                identity_document_number=submission.identity_document_number,
                identity_document_picture_url=identity_document_asset.storage_uri,
                background_check_consent=submission.background_check_consent,
                profile_picture_url=(
                    None
                    if profile_picture_asset is None
                    else profile_picture_asset.storage_uri
                ),
                average_rating=None,
                bio=submission.bio,
                is_active=True,
            )
        except UserAlreadyExistsError as exc:
            await self._cleanup_uploaded_assets(uploaded_assets)
            raise CleanerOnboardingDuplicateEmailError from exc
        except RepositoryError as exc:
            await self._db_session.rollback()
            await self._cleanup_uploaded_assets(uploaded_assets)
            detail = exc.detail or "Unable to create cleaner account."
            raise CleanerOnboardingValidationError(detail) from None
        except Exception:
            await self._db_session.rollback()
            await self._cleanup_uploaded_assets(uploaded_assets)
            raise

        return LoginResponse(
            token=create_access_token(user),
            user=self._users_service.to_schema(user, schema_type=UserResponse),
            reactivated=False,
        )

    async def _cleanup_uploaded_assets(
        self,
        uploaded_assets: Iterable[StoredCleanerOnboardingAsset],
    ) -> None:
        for asset in uploaded_assets:
            try:
                await self._storage.delete_asset(object_name=asset.object_name)
            except Exception:
                logger.exception(
                    "Failed to clean up cleaner onboarding upload %s.",
                    asset.object_name,
                )
