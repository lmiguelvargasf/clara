from pathlib import Path

import pytest

from backend.apps.cleaner_onboarding.identity_documents import (
    CleanerIdentityDocumentNotFoundError,
    CleanerIdentityDocumentStorage,
)
from backend.apps.cleaner_onboarding.schemas import CleanerOnboardingAssetKind


@pytest.mark.asyncio
async def test_read_identity_document_reads_local_file_within_identity_document_root(
    tmp_path: Path,
) -> None:
    upload_root = tmp_path / "uploads"
    document_path = (
        upload_root
        / "cleaner-onboarding"
        / CleanerOnboardingAssetKind.IDENTITY_DOCUMENT.value
        / "2026"
        / "03"
        / "12"
        / "identity.png"
    )
    document_path.parent.mkdir(parents=True)
    document_path.write_bytes(b"identity-document")

    payload, content_type = await CleanerIdentityDocumentStorage(
        upload_root=upload_root,
        upload_prefix="cleaner-onboarding",
    ).read_identity_document(document_path.as_uri())

    assert payload == b"identity-document"
    assert content_type == "image/png"


@pytest.mark.asyncio
async def test_read_identity_document_rejects_local_file_outside_identity_document_root(
    tmp_path: Path,
) -> None:
    upload_root = tmp_path / "uploads"
    disallowed_path = (
        upload_root / "cleaner-onboarding" / "profile-picture" / "profile.png"
    )
    disallowed_path.parent.mkdir(parents=True)
    disallowed_path.write_bytes(b"profile-picture")

    with pytest.raises(CleanerIdentityDocumentNotFoundError):
        await CleanerIdentityDocumentStorage(
            upload_root=upload_root,
            upload_prefix="cleaner-onboarding",
        ).read_identity_document(disallowed_path.as_uri())
