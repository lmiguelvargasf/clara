import asyncio
import logging
import mimetypes
from pathlib import Path
from urllib.parse import urlparse

from google.api_core import exceptions as google_exceptions
from google.auth import exceptions as google_auth_exceptions
from google.cloud import storage
from litestar.datastructures import UploadFile

from backend.apps.cleaner_onboarding.schemas import CleanerOnboardingAssetKind
from backend.apps.cleaner_onboarding.services import (
    CleanerOnboardingConfigurationError,
    CleanerOnboardingUploadError,
    GCSCleanerOnboardingStorage,
    LocalCleanerOnboardingStorage,
)
from backend.config.base import settings

logger = logging.getLogger(__name__)

_PROFILE_PICTURE_UPLOAD_PREFIX = "profile-pictures"


class UserProfilePictureNotFoundError(FileNotFoundError):
    def __init__(self) -> None:
        super().__init__("Profile picture not found.")


class UserProfilePictureStorage:
    def __init__(self) -> None:
        backend = settings.cleaner_onboarding_storage_backend.strip().lower()
        if backend == "local":
            self._backend = backend
            self._uploader = LocalCleanerOnboardingStorage(
                upload_prefix=_PROFILE_PICTURE_UPLOAD_PREFIX,
            )
            return
        if backend == "gcs":
            self._backend = backend
            self._uploader = GCSCleanerOnboardingStorage(
                upload_prefix=_PROFILE_PICTURE_UPLOAD_PREFIX,
            )
            return
        raise CleanerOnboardingConfigurationError.invalid_storage_backend(backend)

    async def upload_profile_picture(self, upload: UploadFile) -> str:
        asset = await self._uploader.upload_asset(
            asset_kind=CleanerOnboardingAssetKind.PROFILE_PICTURE,
            upload=upload,
            max_bytes=settings.cleaner_onboarding_profile_picture_max_bytes,
        )
        return asset.storage_uri

    async def delete_profile_picture(self, storage_uri: str) -> None:
        if storage_uri.startswith("file://"):
            file_path = Path(urlparse(storage_uri).path)
            await asyncio.to_thread(file_path.unlink, missing_ok=True)
            return

        if storage_uri.startswith("gs://"):
            bucket_name, object_name = self._parse_gcs_uri(storage_uri)
            try:
                client = storage.Client()
            except (google_auth_exceptions.DefaultCredentialsError, OSError) as exc:
                error = CleanerOnboardingConfigurationError.uploads_not_configured()
                raise error from exc

            blob = client.bucket(bucket_name).blob(object_name)
            try:
                await asyncio.to_thread(blob.delete)
            except google_exceptions.NotFound:
                return
            except (
                google_auth_exceptions.GoogleAuthError,
                google_exceptions.GoogleAPIError,
            ) as exc:
                raise CleanerOnboardingUploadError.unavailable() from exc
            return

        raise UserProfilePictureNotFoundError

    async def read_profile_picture(self, storage_uri: str) -> tuple[bytes, str]:
        if storage_uri.startswith("file://"):
            file_path = Path(urlparse(storage_uri).path)
            if not await asyncio.to_thread(file_path.is_file):
                raise UserProfilePictureNotFoundError
            try:
                payload = await asyncio.to_thread(file_path.read_bytes)
            except OSError as exc:
                raise CleanerOnboardingUploadError.unavailable() from exc
            return payload, self._guess_content_type(file_path.name)

        if storage_uri.startswith("gs://"):
            bucket_name, object_name = self._parse_gcs_uri(storage_uri)
            try:
                client = storage.Client()
            except (google_auth_exceptions.DefaultCredentialsError, OSError) as exc:
                error = CleanerOnboardingConfigurationError.uploads_not_configured()
                raise error from exc

            blob = client.bucket(bucket_name).blob(object_name)
            try:
                await asyncio.to_thread(blob.reload)
                payload = await asyncio.to_thread(blob.download_as_bytes)
            except google_exceptions.NotFound as exc:
                raise UserProfilePictureNotFoundError from exc
            except (
                google_auth_exceptions.GoogleAuthError,
                google_exceptions.GoogleAPIError,
            ) as exc:
                raise CleanerOnboardingUploadError.unavailable() from exc

            return payload, blob.content_type or self._guess_content_type(object_name)

        raise UserProfilePictureNotFoundError

    async def replace_profile_picture(
        self,
        *,
        current_storage_uri: str | None,
        upload: UploadFile,
    ) -> str:
        new_storage_uri = await self.upload_profile_picture(upload)

        if current_storage_uri and current_storage_uri != new_storage_uri:
            try:
                await self.delete_profile_picture(current_storage_uri)
            except Exception:
                logger.exception(
                    "Failed to delete replaced profile picture %s.",
                    current_storage_uri,
                )

        return new_storage_uri

    @staticmethod
    def _guess_content_type(filename: str) -> str:
        guessed_content_type, _ = mimetypes.guess_type(filename)
        return guessed_content_type or "application/octet-stream"

    @staticmethod
    def _parse_gcs_uri(storage_uri: str) -> tuple[str, str]:
        parsed = urlparse(storage_uri)
        bucket_name = parsed.netloc.strip()
        object_name = parsed.path.lstrip("/")
        if not bucket_name or not object_name:
            raise UserProfilePictureNotFoundError
        return bucket_name, object_name
