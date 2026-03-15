import asyncio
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


class BookingPhotoNotFoundError(FileNotFoundError):
    def __init__(self) -> None:
        super().__init__("Booking photo not found.")


class BookingPhotoStorage:
    def __init__(self) -> None:
        backend = settings.cleaner_onboarding_storage_backend.strip().lower()
        if backend == "local":
            self._uploader = LocalCleanerOnboardingStorage(
                upload_prefix=settings.booking_photo_upload_prefix,
            )
            return
        if backend == "gcs":
            self._uploader = GCSCleanerOnboardingStorage(
                upload_prefix=settings.booking_photo_upload_prefix,
            )
            return
        raise CleanerOnboardingConfigurationError.invalid_storage_backend(backend)

    async def upload_photo(self, upload: UploadFile) -> str:
        asset = await self._uploader.upload_asset(
            asset_kind=CleanerOnboardingAssetKind.BOOKING_PHOTO,
            upload=upload,
            max_bytes=settings.booking_photo_max_bytes,
        )
        return asset.storage_uri

    async def delete_photo(self, storage_uri: str) -> None:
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

        raise BookingPhotoNotFoundError

    async def read_photo(self, storage_uri: str) -> tuple[bytes, str]:
        if storage_uri.startswith("file://"):
            file_path = Path(urlparse(storage_uri).path)
            if not await asyncio.to_thread(file_path.is_file):
                raise BookingPhotoNotFoundError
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
                raise BookingPhotoNotFoundError from exc
            except (
                google_auth_exceptions.GoogleAuthError,
                google_exceptions.GoogleAPIError,
            ) as exc:
                raise CleanerOnboardingUploadError.unavailable() from exc

            return payload, blob.content_type or self._guess_content_type(object_name)

        raise BookingPhotoNotFoundError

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
            raise BookingPhotoNotFoundError
        return bucket_name, object_name
