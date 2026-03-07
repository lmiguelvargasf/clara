from dataclasses import dataclass
from enum import StrEnum

from litestar.datastructures import UploadFile


class CleanerOnboardingAssetKind(StrEnum):
    IDENTITY_DOCUMENT = "identity-document"
    PROFILE_PICTURE = "profile-picture"


@dataclass(slots=True)
class CleanerOnboardingSubmission:
    first_name: str
    last_name: str
    email: str
    phone_number: str
    password: str
    password_confirmation: str
    identity_document_number: str
    background_check_consent: bool
    identity_document_picture: UploadFile
    profile_picture: UploadFile | None = None
    bio: str | None = None


@dataclass(slots=True, frozen=True)
class StoredCleanerOnboardingAsset:
    object_name: str
    storage_uri: str
