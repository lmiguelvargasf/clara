from dataclasses import dataclass
from enum import StrEnum
from typing import Protocol


class CleanerOnboardingUpload(Protocol):
    filename: str | None
    content_type: str | None

    async def read(self, size: int = -1) -> bytes: ...

    async def seek(self, offset: int) -> int: ...


class CleanerOnboardingAssetKind(StrEnum):
    IDENTITY_DOCUMENT = "identity-document"
    PROFILE_PICTURE = "profile-picture"
    BOOKING_PHOTO = "booking-photo"


@dataclass(slots=True)
class CleanerIdentityVerificationSubmission:
    first_name: str
    last_name: str
    identity_document_number: str
    identity_document_picture: CleanerOnboardingUpload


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
    identity_document_picture: CleanerOnboardingUpload
    profile_picture: CleanerOnboardingUpload | None = None
    bio: str | None = None


@dataclass(slots=True, frozen=True)
class StoredCleanerOnboardingAsset:
    object_name: str
    storage_uri: str
