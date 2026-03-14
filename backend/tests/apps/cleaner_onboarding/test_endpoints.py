import asyncio
import datetime
from collections.abc import AsyncIterator, Awaitable, Callable
from pathlib import Path
from urllib.parse import urlparse

import pytest
from advanced_alchemy.exceptions import RepositoryError
from advanced_alchemy.extensions.litestar import SQLAlchemyAsyncConfig
from argon2 import PasswordHasher
from litestar import Litestar
from litestar.status_codes import (
    HTTP_200_OK,
    HTTP_201_CREATED,
    HTTP_400_BAD_REQUEST,
    HTTP_409_CONFLICT,
)
from litestar.testing import AsyncTestClient
from sqlalchemy import select

from backend.application import create_app
from backend.apps import models as app_models
from backend.apps.cleaner_onboarding.controllers import CleanerOnboardingController
from backend.apps.cleaner_onboarding.schemas import (
    CleanerOnboardingAssetKind,
    StoredCleanerOnboardingAsset,
)
from backend.apps.cleaner_onboarding.services import (
    CleanerIdentityVerificationError,
    CleanerIdentityVerificationResult,
)
from backend.apps.users.models import (
    CleanerBackgroundCheckStatus,
    UserModel,
    UserType,
)
from backend.apps.users.services import UserService
from backend.auth.jwt import jwt_auth
from backend.config.alchemy import build_connection_string, session_config
from backend.config.base import settings

pytestmark = pytest.mark.integration

type UserFactory = Callable[..., Awaitable[UserModel]]


class _FakeCleanerAssetStorage:
    def __init__(self) -> None:
        self.uploaded: list[str] = []
        self.deleted: list[str] = []

    async def upload_asset(
        self,
        *,
        asset_kind: CleanerOnboardingAssetKind,
        upload,
        max_bytes: int,
    ) -> StoredCleanerOnboardingAsset:
        _ = max_bytes
        object_name = f"{asset_kind.value}/{upload.filename}"
        self.uploaded.append(object_name)
        return StoredCleanerOnboardingAsset(
            object_name=object_name,
            storage_uri=f"gs://test-bucket/{object_name}",
        )

    async def delete_asset(self, *, object_name: str) -> None:
        self.deleted.append(object_name)


class _FakePendingIdentityVerifier:
    async def verify_submission(self, submission) -> CleanerIdentityVerificationResult:
        _ = submission
        return CleanerIdentityVerificationResult(
            background_check_status=CleanerBackgroundCheckStatus.PENDING
        )


class _FakeVerifiedIdentityVerifier:
    async def verify_submission(self, submission) -> CleanerIdentityVerificationResult:
        _ = submission
        return CleanerIdentityVerificationResult(
            background_check_status=CleanerBackgroundCheckStatus.VERIFIED,
            automated_identity_verification_at=datetime.datetime(
                2026, 3, 10, 12, 0, tzinfo=datetime.UTC
            ),
            automated_identity_verification_confidence=0.97,
            automated_identity_verification_summary=(
                "Document number matched the uploaded government ID."
            ),
            automated_identity_verification_is_government_identity_document=True,
            automated_identity_verification_document_is_legible=True,
            automated_identity_verification_submitted_identity_number_matches=True,
            automated_identity_verification_detected_identity_document_number=(
                "ID-777"
            ),
            automated_identity_verification_applicant_name_matches=True,
            automated_identity_verification_reasons="number matched\nname matched",
        )


class _FailingIdentityVerifier:
    async def verify_submission(self, submission) -> CleanerIdentityVerificationResult:
        _ = submission
        raise CleanerIdentityVerificationError("Unavailable")


def _build_apply_multipart(
    *,
    email: str = "cleaner-apply@example.com",
    include_profile_picture: bool = True,
    include_identity_document_picture: bool = True,
    include_consent: bool = True,
) -> tuple[dict[str, str], dict[str, tuple[str, bytes, str]]]:
    data = {
        "first_name": "Casey",
        "last_name": "Cleaner",
        "email": email,
        "phone_number": "+15555550188",
        "password": "SecurePassword123!",
        "password_confirmation": "SecurePassword123!",
        "identity_document_number": "ID-777",
        "bio": "Reliable and detail-oriented.",
    }
    if include_consent:
        data["background_check_consent"] = "true"
    files: dict[str, tuple[str, bytes, str]] = {}
    if include_identity_document_picture:
        files["identity_document_picture"] = (
            "identity.png",
            b"identity-image",
            "image/png",
        )
    if include_profile_picture:
        files["profile_picture"] = (
            "profile.png",
            b"profile-image",
            "image/png",
        )
    return data, files


@pytest.fixture
def create_user(db_sessionmaker) -> UserFactory:
    async def _create_user(
        *,
        email: str,
        password: str = "SecurePassword123!",
        first_name: str = "Test",
        last_name: str = "User",
    ) -> UserModel:
        async with db_sessionmaker() as session:
            ph = PasswordHasher()
            user_model = UserModel(
                email=email,
                password_hash=ph.hash(password),
                first_name=first_name,
                last_name=last_name,
                user_type=UserType.CUSTOMER,
                is_admin=False,
                is_active=True,
            )
            session.add(user_model)
            await session.commit()
            await session.refresh(user_model)
            return user_model

    return _create_user


@pytest.fixture
async def rest_client(
    db_schema: None,
    test_db_name: str,
    monkeypatch: pytest.MonkeyPatch,
) -> AsyncIterator[AsyncTestClient[Litestar]]:
    async def retrieve_user_handler(token, _connection):
        try:
            user_id = int(token.sub)
        except TypeError, ValueError:
            return None
        return UserModel(id=user_id, user_type=UserType.CUSTOMER)

    monkeypatch.setattr(jwt_auth, "retrieve_user_handler", retrieve_user_handler)
    config = SQLAlchemyAsyncConfig(
        connection_string=build_connection_string(db_name=test_db_name),
        session_config=session_config,
        metadata=app_models.metadata,
        create_all=False,
    )
    test_app = create_app(
        use_sqlalchemy_plugin=True,
        enable_admin=False,
        alchemy_config_override=config,
    )
    async with AsyncTestClient(app=test_app) as client:
        yield client


@pytest.mark.asyncio
async def test_check_email_available_returns_true(
    rest_client: AsyncTestClient[Litestar],
) -> None:
    response = await rest_client.get(
        "/api/cleaner-onboarding/check-email",
        params={"email": "brand-new@example.com"},
    )

    assert response.status_code == HTTP_200_OK
    assert response.json()["available"] is True


@pytest.mark.asyncio
async def test_check_email_taken_returns_false(
    rest_client: AsyncTestClient[Litestar],
    create_user,
) -> None:
    await create_user(email="taken@example.com")

    response = await rest_client.get(
        "/api/cleaner-onboarding/check-email",
        params={"email": "taken@example.com"},
    )

    assert response.status_code == HTTP_200_OK
    assert response.json()["available"] is False


@pytest.mark.asyncio
async def test_check_email_is_case_insensitive(
    rest_client: AsyncTestClient[Litestar],
    create_user,
) -> None:
    await create_user(email="case-test@example.com")

    response = await rest_client.get(
        "/api/cleaner-onboarding/check-email",
        params={"email": "CASE-TEST@example.com"},
    )

    assert response.status_code == HTTP_200_OK
    assert response.json()["available"] is False


@pytest.mark.asyncio
async def test_check_email_rejects_empty_email(
    rest_client: AsyncTestClient[Litestar],
) -> None:
    response = await rest_client.get(
        "/api/cleaner-onboarding/check-email",
        params={"email": "   "},
    )

    assert response.status_code == HTTP_400_BAD_REQUEST
    assert response.json()["detail"] == "Email is required."


@pytest.mark.asyncio
async def test_cleaner_apply_creates_pending_cleaner_and_returns_auth_payload(
    rest_client: AsyncTestClient[Litestar],
    db_sessionmaker,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    storage = _FakeCleanerAssetStorage()
    monkeypatch.setattr(
        CleanerOnboardingController,
        "_build_storage",
        staticmethod(lambda: storage),
    )
    monkeypatch.setattr(
        CleanerOnboardingController,
        "_build_identity_verifier",
        staticmethod(lambda: _FakePendingIdentityVerifier()),
    )
    data, files = _build_apply_multipart()

    response = await rest_client.post(
        "/api/cleaner-onboarding/apply",
        data=data,
        files=files,
    )

    assert response.status_code == HTTP_201_CREATED
    payload = response.json()
    assert payload["token"]
    assert payload["reactivated"] is False
    assert payload["user"]["email"] == "cleaner-apply@example.com"
    assert payload["user"]["user_type"] == "cleaner"
    assert payload["user"]["phone_number"] == "+15555550188"
    assert payload["user"]["bio"] == "Reliable and detail-oriented."
    assert payload["user"]["cleaner_profile"]["background_check_status"] == "pending"
    assert isinstance(payload["user"]["cleaner_profile"]["id"], int)
    assert storage.uploaded == [
        "identity-document/identity.png",
        "profile-picture/profile.png",
    ]

    headers = {"Authorization": f"Bearer {payload['token']}"}
    me_response = await rest_client.get("/api/users/me", headers=headers)
    assert me_response.status_code == HTTP_200_OK
    me_payload = me_response.json()
    assert me_payload["user_type"] == "cleaner"
    assert me_payload["phone_number"] == "+15555550188"
    assert me_payload["bio"] == "Reliable and detail-oriented."
    assert me_payload["cleaner_profile"]["background_check_status"] == "pending"
    assert isinstance(me_payload["cleaner_profile"]["id"], int)

    async with db_sessionmaker() as session:
        user = await session.scalar(
            select(UserModel).where(UserModel.email == "cleaner-apply@example.com")
        )
        assert user is not None
        assert user.cleaner_profile is not None
        assert user.cleaner_profile.background_check_status is (
            CleanerBackgroundCheckStatus.PENDING
        )
        assert user.cleaner_profile.identity_document_picture_url == (
            "gs://test-bucket/identity-document/identity.png"
        )
        assert user.cleaner_profile.profile_picture_url == (
            "gs://test-bucket/profile-picture/profile.png"
        )


@pytest.mark.asyncio
async def test_cleaner_apply_auto_verifies_high_confidence_identity_match(
    rest_client: AsyncTestClient[Litestar],
    db_sessionmaker,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    storage = _FakeCleanerAssetStorage()
    monkeypatch.setattr(
        CleanerOnboardingController,
        "_build_storage",
        staticmethod(lambda: storage),
    )
    monkeypatch.setattr(
        CleanerOnboardingController,
        "_build_identity_verifier",
        staticmethod(lambda: _FakeVerifiedIdentityVerifier()),
    )
    data, files = _build_apply_multipart(email="auto-verified-cleaner@example.com")

    response = await rest_client.post(
        "/api/cleaner-onboarding/apply",
        data=data,
        files=files,
    )

    assert response.status_code == HTTP_201_CREATED
    payload = response.json()
    assert payload["user"]["cleaner_profile"]["background_check_status"] == "verified"

    async with db_sessionmaker() as session:
        user = await session.scalar(
            select(UserModel).where(
                UserModel.email == "auto-verified-cleaner@example.com"
            )
        )
        assert user is not None
        assert user.cleaner_profile is not None
        assert user.cleaner_profile.background_check_status is (
            CleanerBackgroundCheckStatus.VERIFIED
        )
        assert user.cleaner_profile.automated_identity_verification_confidence == 0.97
        assert user.cleaner_profile.automated_identity_verification_summary == (
            "Document number matched the uploaded government ID."
        )
        assert user.cleaner_profile.automated_identity_verification_at == (
            datetime.datetime(2026, 3, 10, 12, 0, tzinfo=datetime.UTC)
        )
        assert (
            user.cleaner_profile.automated_identity_verification_is_government_identity_document
            is True
        )
        assert (
            user.cleaner_profile.automated_identity_verification_document_is_legible
            is True
        )
        assert (
            user.cleaner_profile.automated_identity_verification_submitted_identity_number_matches
            is True
        )
        assert (
            user.cleaner_profile.automated_identity_verification_detected_identity_document_number
            == "ID-777"
        )
        assert (
            user.cleaner_profile.automated_identity_verification_applicant_name_matches
            is True
        )
        assert (
            user.cleaner_profile.automated_identity_verification_reasons
            == "number matched\nname matched"
        )


@pytest.mark.asyncio
async def test_cleaner_apply_leaves_application_pending_when_verifier_fails(
    rest_client: AsyncTestClient[Litestar],
    db_sessionmaker,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    storage = _FakeCleanerAssetStorage()
    monkeypatch.setattr(
        CleanerOnboardingController,
        "_build_storage",
        staticmethod(lambda: storage),
    )
    monkeypatch.setattr(
        CleanerOnboardingController,
        "_build_identity_verifier",
        staticmethod(lambda: _FailingIdentityVerifier()),
    )
    data, files = _build_apply_multipart(email="fallback-pending-cleaner@example.com")

    response = await rest_client.post(
        "/api/cleaner-onboarding/apply",
        data=data,
        files=files,
    )

    assert response.status_code == HTTP_201_CREATED
    assert response.json()["user"]["cleaner_profile"]["background_check_status"] == (
        "pending"
    )

    async with db_sessionmaker() as session:
        user = await session.scalar(
            select(UserModel).where(
                UserModel.email == "fallback-pending-cleaner@example.com"
            )
        )
        assert user is not None
        assert user.cleaner_profile is not None
        assert user.cleaner_profile.background_check_status is (
            CleanerBackgroundCheckStatus.PENDING
        )
        assert user.cleaner_profile.automated_identity_verification_confidence is None
        assert user.cleaner_profile.automated_identity_verification_summary is None
        assert user.cleaner_profile.automated_identity_verification_at is None
        assert (
            user.cleaner_profile.automated_identity_verification_is_government_identity_document
            is None
        )
        assert (
            user.cleaner_profile.automated_identity_verification_document_is_legible
            is None
        )
        assert (
            user.cleaner_profile.automated_identity_verification_submitted_identity_number_matches
            is None
        )
        assert (
            user.cleaner_profile.automated_identity_verification_detected_identity_document_number
            is None
        )
        assert (
            user.cleaner_profile.automated_identity_verification_applicant_name_matches
            is None
        )
        assert user.cleaner_profile.automated_identity_verification_reasons is None


@pytest.mark.asyncio
async def test_cleaner_apply_requires_identity_document_and_consent(
    rest_client: AsyncTestClient[Litestar],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    storage = _FakeCleanerAssetStorage()
    monkeypatch.setattr(
        CleanerOnboardingController,
        "_build_storage",
        staticmethod(lambda: storage),
    )
    monkeypatch.setattr(
        CleanerOnboardingController,
        "_build_identity_verifier",
        staticmethod(lambda: _FakePendingIdentityVerifier()),
    )
    data, files = _build_apply_multipart(
        include_identity_document_picture=False,
        include_consent=False,
    )

    response = await rest_client.post(
        "/api/cleaner-onboarding/apply",
        data=data,
        files=files,
    )

    assert response.status_code == HTTP_400_BAD_REQUEST
    assert "Background check consent is required." in response.json()["detail"]
    assert storage.uploaded == []


@pytest.mark.asyncio
async def test_cleaner_apply_duplicate_email_cleans_up_uploaded_assets(
    rest_client: AsyncTestClient[Litestar],
    create_user,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    await create_user(email="duplicate-cleaner@example.com")
    storage = _FakeCleanerAssetStorage()
    monkeypatch.setattr(
        CleanerOnboardingController,
        "_build_storage",
        staticmethod(lambda: storage),
    )
    monkeypatch.setattr(
        CleanerOnboardingController,
        "_build_identity_verifier",
        staticmethod(lambda: _FakePendingIdentityVerifier()),
    )
    data, files = _build_apply_multipart(email="duplicate-cleaner@example.com")

    response = await rest_client.post(
        "/api/cleaner-onboarding/apply",
        data=data,
        files=files,
    )

    assert response.status_code == HTTP_409_CONFLICT
    assert response.json()["detail"] == "User already exists."
    assert storage.deleted == [
        "identity-document/identity.png",
        "profile-picture/profile.png",
    ]


@pytest.mark.asyncio
async def test_cleaner_apply_repository_error_cleans_up_uploaded_assets(
    rest_client: AsyncTestClient[Litestar],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    storage = _FakeCleanerAssetStorage()
    monkeypatch.setattr(
        CleanerOnboardingController,
        "_build_storage",
        staticmethod(lambda: storage),
    )
    monkeypatch.setattr(
        CleanerOnboardingController,
        "_build_identity_verifier",
        staticmethod(lambda: _FakePendingIdentityVerifier()),
    )

    async def _raise_repository_error(self, **kwargs):
        _ = (self, kwargs)
        raise RepositoryError(detail="Unable to create cleaner account.")

    monkeypatch.setattr(
        UserService,
        "create_cleaner_account",
        _raise_repository_error,
    )
    data, files = _build_apply_multipart(email="repo-error-cleaner@example.com")

    response = await rest_client.post(
        "/api/cleaner-onboarding/apply",
        data=data,
        files=files,
    )

    assert response.status_code == HTTP_400_BAD_REQUEST
    assert response.json()["detail"] == "Unable to create cleaner account."
    assert storage.deleted == [
        "identity-document/identity.png",
        "profile-picture/profile.png",
    ]


@pytest.mark.asyncio
async def test_cleaner_apply_local_storage_writes_uploaded_files(
    rest_client: AsyncTestClient[Litestar],
    db_sessionmaker,
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    monkeypatch.setattr(
        settings,
        "cleaner_onboarding_storage_backend",
        "local",
    )
    monkeypatch.setattr(
        settings,
        "cleaner_onboarding_local_upload_dir",
        str(tmp_path),
    )
    monkeypatch.setattr(
        CleanerOnboardingController,
        "_build_identity_verifier",
        staticmethod(lambda: _FakePendingIdentityVerifier()),
    )
    data, files = _build_apply_multipart(email="local-storage-cleaner@example.com")

    response = await rest_client.post(
        "/api/cleaner-onboarding/apply",
        data=data,
        files=files,
    )

    assert response.status_code == HTTP_201_CREATED

    async with db_sessionmaker() as session:
        user = await session.scalar(
            select(UserModel).where(
                UserModel.email == "local-storage-cleaner@example.com"
            )
        )
        assert user is not None
        assert user.cleaner_profile is not None

        identity_uri = user.cleaner_profile.identity_document_picture_url
        profile_uri = user.cleaner_profile.profile_picture_url
        assert identity_uri is not None
        assert profile_uri is not None

        identity_path = Path(urlparse(identity_uri).path)
        profile_path = Path(urlparse(profile_uri).path)
        assert await asyncio.to_thread(identity_path.is_file)
        assert await asyncio.to_thread(profile_path.is_file)
        assert await asyncio.to_thread(identity_path.read_bytes) == b"identity-image"
        assert await asyncio.to_thread(profile_path.read_bytes) == b"profile-image"
        assert identity_path.is_relative_to(tmp_path)
        assert profile_path.is_relative_to(tmp_path)
