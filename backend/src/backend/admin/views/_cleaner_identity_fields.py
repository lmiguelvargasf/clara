import base64
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlparse

from starlette.requests import Request
from starlette_admin._types import RequestAction
from starlette_admin.fields import BaseField

from backend.apps.cleaner_onboarding.identity_documents import (
    CleanerIdentityDocumentNotFoundError,
    CleanerIdentityDocumentStorage,
)
from backend.apps.cleaner_onboarding.services import (
    CleanerOnboardingConfigurationError,
    CleanerOnboardingUploadError,
)

_MAX_INLINE_IDENTITY_DOCUMENT_PREVIEW_BYTES = 2 * 1024 * 1024


@dataclass
class CleanerIdentityDocumentPreviewField(BaseField):
    display_template: str = "displays/cleaner_identity_document_preview.html"

    async def parse_obj(self, request: Request, obj: object) -> object | None:
        _ = request
        storage_uri = getattr(obj, "identity_document_picture_url", None)
        if not isinstance(storage_uri, str) or not storage_uri.strip():
            return None

        try:
            (
                payload,
                content_type,
            ) = await CleanerIdentityDocumentStorage().read_identity_document(
                storage_uri
            )
        except (
            CleanerIdentityDocumentNotFoundError,
            CleanerOnboardingConfigurationError,
            CleanerOnboardingUploadError,
        ):
            return {
                "error": "Unable to load document preview.",
                "storage_uri": storage_uri,
            }

        filename = Path(urlparse(storage_uri).path).name or "identity-document"
        if len(payload) > _MAX_INLINE_IDENTITY_DOCUMENT_PREVIEW_BYTES:
            return {
                "error": (
                    "Preview hidden because the document is too large to embed in the "
                    "admin page."
                ),
                "filename": filename,
                "preview_url": None,
                "storage_uri": storage_uri,
            }

        preview_url = "data:{content_type};base64,{payload}".format(
            content_type=content_type,
            payload=base64.b64encode(payload).decode("ascii"),
        )
        return {
            "filename": filename,
            "preview_url": preview_url,
            "storage_uri": storage_uri,
        }

    async def serialize_value(
        self, request: Request, value: object, action: RequestAction
    ) -> object:
        _ = request
        _ = action
        return value


def build_cleaner_identity_display_fields() -> list[BaseField]:
    return [
        CleanerIdentityDocumentPreviewField(
            name="identity_document_preview",
            label="Identity Document",
            exclude_from_list=True,
            exclude_from_create=True,
            exclude_from_edit=True,
            searchable=False,
            orderable=False,
        )
    ]


def insert_cleaner_identity_display_fields(fields: list[BaseField]) -> list[BaseField]:
    insert_at = next(
        (
            idx + 1
            for idx, field in enumerate(fields)
            if field.name == "identity_document_picture_url"
        ),
        len(fields),
    )
    identity_fields = build_cleaner_identity_display_fields()
    return [*fields[:insert_at], *identity_fields, *fields[insert_at:]]
