import asyncio
import mimetypes
from pathlib import Path
from urllib.parse import unquote, urlparse

from google.api_core import exceptions as google_exceptions
from google.auth import exceptions as google_auth_exceptions
from google.cloud import storage

from backend.apps.cleaner_onboarding.schemas import CleanerOnboardingAssetKind
from backend.apps.cleaner_onboarding.services import (
    CleanerOnboardingConfigurationError,
    CleanerOnboardingUploadError,
)
from backend.config.base import settings


class CleanerIdentityDocumentNotFoundError(FileNotFoundError):
    def __init__(self) -> None:
        super().__init__("Identity document not found.")


class CleanerIdentityDocumentStorage:
    def __init__(
        self,
        *,
        upload_root: str | Path | None = None,
        upload_prefix: str | None = None,
    ) -> None:
        self._upload_root = upload_root
        self._upload_prefix = upload_prefix

    async def read_identity_document(self, storage_uri: str) -> tuple[bytes, str]:
        if storage_uri.startswith("file://"):
            file_path = self._resolve_local_document_path(storage_uri)
            if not await asyncio.to_thread(file_path.is_file):
                raise CleanerIdentityDocumentNotFoundError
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
                raise CleanerIdentityDocumentNotFoundError from exc
            except (
                google_auth_exceptions.GoogleAuthError,
                google_exceptions.GoogleAPIError,
            ) as exc:
                raise CleanerOnboardingUploadError.unavailable() from exc

            return payload, blob.content_type or self._guess_content_type(object_name)

        raise CleanerIdentityDocumentNotFoundError

    def _resolve_local_document_path(self, storage_uri: str) -> Path:
        file_path = Path(unquote(urlparse(storage_uri).path)).expanduser().resolve()
        allowed_root = self._get_local_identity_document_root()
        if not file_path.is_relative_to(allowed_root):
            raise CleanerIdentityDocumentNotFoundError
        return file_path

    def _get_local_identity_document_root(self) -> Path:
        upload_prefix = self._upload_prefix or settings.cleaner_onboarding_upload_prefix
        cleaned_prefix = upload_prefix.strip().strip("/")
        if not cleaned_prefix:
            raise CleanerOnboardingConfigurationError.uploads_not_configured()
        return (
            self._get_local_upload_root()
            / cleaned_prefix
            / CleanerOnboardingAssetKind.IDENTITY_DOCUMENT.value
        ).resolve()

    def _get_local_upload_root(self) -> Path:
        configured_root = (
            self._upload_root or settings.cleaner_onboarding_local_upload_dir
        )
        if isinstance(configured_root, Path):
            return configured_root.expanduser().resolve()

        cleaned_root = configured_root.strip()
        if not cleaned_root:
            raise CleanerOnboardingConfigurationError.uploads_not_configured()
        return Path(cleaned_root).expanduser().resolve()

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
            raise CleanerIdentityDocumentNotFoundError
        return bucket_name, object_name
