import datetime
from collections.abc import AsyncIterator

import pytest
from argon2 import PasswordHasher
from litestar import Litestar
from litestar.testing import AsyncTestClient
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import NullPool

from backend.admin.views.identity_verifier import IdentityVerifierAdminView
from backend.application import create_app
from backend.apps.bookings.models import BookingModel, BookingStatus
from backend.apps.cleaner_onboarding.services import (
    CleanerIdentityVerificationResponseError,
    CleanerIdentityVerificationResult,
)
from backend.apps.payments.services import StripeService
from backend.apps.users.models import (
    CleanerBackgroundCheckStatus,
    CleanerProfileModel,
    CustomerProfileModel,
    CustomerStatus,
    UserModel,
    UserType,
)
from backend.config.base import settings


@pytest.fixture
async def admin_test_client(
    db_engine,
) -> AsyncIterator[AsyncTestClient[Litestar]]:
    admin_engine = create_async_engine(
        db_engine.url,
        poolclass=NullPool,
    )
    test_app = create_app(
        use_sqlalchemy_plugin=False,
        enable_admin=True,
        admin_engine=admin_engine,
    )
    async with AsyncTestClient(app=test_app) as client:
        yield client
    await admin_engine.dispose()


async def test_admin_redirects_to_login_when_unauthenticated(
    admin_test_client: AsyncTestClient[Litestar],
) -> None:
    response = await admin_test_client.get("/admin", follow_redirects=False)
    assert response.status_code == 303
    assert "/admin/login" in response.headers["location"]


async def test_admin_users_list_redirects_to_login_when_unauthenticated(
    admin_test_client: AsyncTestClient[Litestar],
) -> None:
    response = await admin_test_client.get(
        "/admin/admin-users/list", follow_redirects=False
    )
    assert response.status_code == 303
    assert "/admin/login" in response.headers["location"]


async def test_admin_identity_verifier_redirects_to_login_when_unauthenticated(
    admin_test_client: AsyncTestClient[Litestar],
) -> None:
    response = await admin_test_client.get(
        "/admin/tools/identity-verifier", follow_redirects=False
    )
    assert response.status_code == 303
    assert "/admin/login" in response.headers["location"]


async def test_admin_stripe_connect_cleanup_redirects_to_login_when_unauthenticated(
    admin_test_client: AsyncTestClient[Litestar],
) -> None:
    response = await admin_test_client.get(
        "/admin/tools/stripe-connect-account", follow_redirects=False
    )
    assert response.status_code == 303
    assert "/admin/login" in response.headers["location"]


async def test_admin_login_success(
    admin_test_client: AsyncTestClient[Litestar],
    db_sessionmaker,
) -> None:
    ph = PasswordHasher()
    async with db_sessionmaker() as session:
        session.add(
            UserModel(
                email="admin@example.com",
                password_hash=ph.hash("TestPassword123"),
                first_name="Admin",
                last_name="User",
                user_type=UserType.ADMIN,
                is_admin=True,
                is_active=True,
            )
        )
        await session.commit()

    response = await admin_test_client.post(
        "/admin/login",
        data={"username": "admin@example.com", "password": "TestPassword123"},
        follow_redirects=False,
    )
    assert response.status_code == 303

    response = await admin_test_client.get("/admin")
    assert response.status_code == 200


async def test_admin_user_list_api_returns_only_admin_users(
    admin_test_client: AsyncTestClient[Litestar],
    db_sessionmaker,
) -> None:
    ph = PasswordHasher()
    async with db_sessionmaker() as session:
        session.add_all(
            [
                UserModel(
                    email="admin@example.com",
                    password_hash=ph.hash("TestPassword123"),
                    first_name="Admin",
                    last_name="User",
                    user_type=UserType.ADMIN,
                    is_admin=True,
                    is_active=True,
                ),
                UserModel(
                    email="customer@example.com",
                    password_hash=ph.hash("TestPassword123"),
                    first_name="Customer",
                    last_name="User",
                    user_type=UserType.CUSTOMER,
                    is_admin=False,
                    is_active=True,
                ),
            ]
        )
        await session.commit()

    login_response = await admin_test_client.post(
        "/admin/login",
        data={"username": "admin@example.com", "password": "TestPassword123"},
        follow_redirects=False,
    )
    assert login_response.status_code == 303

    api_response = await admin_test_client.get("/admin/api/admin-users")
    assert api_response.status_code == 200, api_response.text
    payload = api_response.json()
    assert payload["total"] == 1
    emails = {item["email"] for item in payload["items"]}
    assert "admin@example.com" in emails
    assert "customer@example.com" not in emails


async def test_admin_user_list_uses_admin_api_prefix(
    admin_test_client: AsyncTestClient[Litestar],
    db_sessionmaker,
) -> None:
    ph = PasswordHasher()
    async with db_sessionmaker() as session:
        session.add(
            UserModel(
                email="admin@example.com",
                password_hash=ph.hash("TestPassword123"),
                first_name="Admin",
                last_name="User",
                user_type=UserType.ADMIN,
                is_admin=True,
                is_active=True,
            )
        )
        await session.commit()

    login_response = await admin_test_client.post(
        "/admin/login",
        data={"username": "admin@example.com", "password": "TestPassword123"},
        follow_redirects=False,
    )
    assert login_response.status_code == 303

    response = await admin_test_client.get("/admin/admin-users/list")
    assert response.status_code == 200
    assert "/admin/api/admin-users/" in response.text


async def test_admin_api_endpoints_for_admin_users_and_customer_profile(
    admin_test_client: AsyncTestClient[Litestar],
    db_sessionmaker,
) -> None:
    ph = PasswordHasher()
    async with db_sessionmaker() as session:
        session.add(
            UserModel(
                email="admin@example.com",
                password_hash=ph.hash("TestPassword123"),
                first_name="Admin",
                last_name="User",
                user_type=UserType.ADMIN,
                is_admin=True,
                is_active=True,
            )
        )
        await session.commit()

    login_response = await admin_test_client.post(
        "/admin/login",
        data={"username": "admin@example.com", "password": "TestPassword123"},
        follow_redirects=False,
    )
    assert login_response.status_code == 303

    user_api_response = await admin_test_client.get(
        "/admin/api/admin-users?skip=0&limit=10&order_by=id%20asc"
    )
    assert user_api_response.status_code == 200
    assert "items" in user_api_response.json()

    customer_profile_api_response = await admin_test_client.get(
        "/admin/api/customer-profile?skip=0&limit=10&order_by=id%20asc"
    )
    assert customer_profile_api_response.status_code == 200
    assert "items" in customer_profile_api_response.json()


class _FakeAdminIdentityVerifier:
    async def verify_submission(self, submission) -> CleanerIdentityVerificationResult:
        assert submission.first_name == "Casey"
        assert submission.last_name == "Cleaner"
        assert submission.identity_document_number == "ID-777"
        return CleanerIdentityVerificationResult(
            background_check_status=CleanerBackgroundCheckStatus.PENDING,
            automated_identity_verification_confidence=0.62,
            automated_identity_verification_summary=(
                "Detected number did not match the submitted ID."
            ),
            automated_identity_verification_is_government_identity_document=True,
            automated_identity_verification_document_is_legible=True,
            automated_identity_verification_submitted_identity_number_matches=False,
            automated_identity_verification_detected_identity_document_number=(
                "DETECTED-888"
            ),
            automated_identity_verification_applicant_name_matches=True,
            automated_identity_verification_reasons=(
                "submitted number mismatch\nrequires manual review"
            ),
        )


class _FakeFailingAdminIdentityVerifier:
    async def verify_submission(self, submission) -> CleanerIdentityVerificationResult:
        raise CleanerIdentityVerificationResponseError.invalid_model_response(
            gemini_status_code=200,
            detail="Unable to coerce Gemini output into the expected JSON object.",
            debug_context={
                "Finish reason": "STOP",
                "Raw response text": "not valid json",
            },
        )


async def _fake_delete_connected_account(
    self,
    *,
    account_id: str,
) -> None:
    self.deleted_account_ids.append(account_id)


async def test_admin_identity_verifier_tool_submits_and_displays_results(
    admin_test_client: AsyncTestClient[Litestar],
    db_sessionmaker,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    ph = PasswordHasher()
    async with db_sessionmaker() as session:
        session.add(
            UserModel(
                email="admin@example.com",
                password_hash=ph.hash("TestPassword123"),
                first_name="Admin",
                last_name="User",
                user_type=UserType.ADMIN,
                is_admin=True,
                is_active=True,
            )
        )
        await session.commit()

    monkeypatch.setattr(
        IdentityVerifierAdminView,
        "_build_identity_verifier",
        staticmethod(lambda: _FakeAdminIdentityVerifier()),
    )

    login_response = await admin_test_client.post(
        "/admin/login",
        data={"username": "admin@example.com", "password": "TestPassword123"},
        follow_redirects=False,
    )
    assert login_response.status_code == 303

    response = await admin_test_client.post(
        "/admin/tools/identity-verifier",
        data={
            "first_name": "Casey",
            "last_name": "Cleaner",
            "identity_document_number": "ID-777",
        },
        files={
            "identity_document_picture": (
                "identity.png",
                b"identity-image",
                "image/png",
            )
        },
    )

    assert response.status_code == 200
    assert "Identity verification completed." in response.text
    assert "Detected number did not match the submitted ID." in response.text
    assert "DETECTED-888" in response.text
    assert "submitted number mismatch" in response.text


async def test_admin_identity_verifier_tool_displays_error_details(
    admin_test_client: AsyncTestClient[Litestar],
    db_sessionmaker,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    ph = PasswordHasher()
    async with db_sessionmaker() as session:
        session.add(
            UserModel(
                email="admin@example.com",
                password_hash=ph.hash("TestPassword123"),
                first_name="Admin",
                last_name="User",
                user_type=UserType.ADMIN,
                is_admin=True,
                is_active=True,
            )
        )
        await session.commit()

    monkeypatch.setattr(
        IdentityVerifierAdminView,
        "_build_identity_verifier",
        staticmethod(lambda: _FakeFailingAdminIdentityVerifier()),
    )

    login_response = await admin_test_client.post(
        "/admin/login",
        data={"username": "admin@example.com", "password": "TestPassword123"},
        follow_redirects=False,
    )
    assert login_response.status_code == 303

    response = await admin_test_client.post(
        "/admin/tools/identity-verifier",
        data={
            "first_name": "Casey",
            "last_name": "Cleaner",
            "identity_document_number": "ID-777",
        },
        files={
            "identity_document_picture": (
                "identity.png",
                b"identity-image",
                "image/png",
            )
        },
    )

    assert response.status_code == 503
    assert "Gemini returned an invalid identity verification response." in response.text
    assert "Diagnostic Details" in response.text
    assert "Unable to coerce Gemini output into the expected JSON object." in (
        response.text
    )
    assert response.text.count("Parser detail") == 1
    assert "Finish reason" in response.text
    assert "not valid json" in response.text


async def test_admin_stripe_connect_cleanup_tool_deletes_account_and_clears_cleaner(
    admin_test_client: AsyncTestClient[Litestar],
    db_sessionmaker,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    ph = PasswordHasher()
    deleted_account_ids: list[str] = []
    monkeypatch.setattr(
        StripeService,
        "deleted_account_ids",
        deleted_account_ids,
        raising=False,
    )
    monkeypatch.setattr(
        StripeService,
        "delete_connected_account",
        _fake_delete_connected_account,
    )

    async with db_sessionmaker() as session:
        admin_user = UserModel(
            email="admin@example.com",
            password_hash=ph.hash("TestPassword123"),
            first_name="Admin",
            last_name="User",
            user_type=UserType.ADMIN,
            is_admin=True,
            is_active=True,
        )
        cleaner_user = UserModel(
            email="tool-cleaner@example.com",
            password_hash=ph.hash("TestPassword123"),
            first_name="Tool",
            last_name="Cleaner",
            user_type=UserType.CLEANER,
            is_admin=False,
            is_active=True,
        )
        cleaner_user.cleaner_profile = CleanerProfileModel(
            phone_number="+15555550181",
            background_check_status=CleanerBackgroundCheckStatus.VERIFIED,
            identity_document_number="TOOL-123",
            identity_document_picture_url="file:///tmp/tool-cleaner.png",
            background_check_consent=True,
            stripe_account_id="acct_tool_123",
            stripe_charges_enabled=True,
            stripe_payouts_enabled=True,
        )
        session.add_all([admin_user, cleaner_user])
        await session.commit()
        cleaner_profile = cleaner_user.cleaner_profile
        assert cleaner_profile is not None
        cleaner_profile_id = cleaner_profile.id

    login_response = await admin_test_client.post(
        "/admin/login",
        data={"username": "admin@example.com", "password": "TestPassword123"},
        follow_redirects=False,
    )
    assert login_response.status_code == 303

    response = await admin_test_client.post(
        "/admin/tools/stripe-connect-account",
        data={"stripe_account_id": "acct_tool_123"},
    )

    assert response.status_code == 200
    assert "Stripe deleted connected account acct_tool_123." in response.text
    assert "Connected account deleted in Stripe" in response.text
    assert "Cleaner profile cleared" in response.text
    assert "Cleared the Stripe account id plus payout-ready flags in Clara." in (
        response.text
    )
    assert "acct_tool_123" in response.text
    assert deleted_account_ids == ["acct_tool_123"]

    async with db_sessionmaker() as session:
        cleaner_profile = await session.get(CleanerProfileModel, cleaner_profile_id)
        assert cleaner_profile is not None
        assert cleaner_profile.stripe_account_id is None
        assert cleaner_profile.stripe_charges_enabled is False
        assert cleaner_profile.stripe_payouts_enabled is False


async def test_admin_stripe_connect_cleanup_tool_explains_when_no_cleaner_matches(
    admin_test_client: AsyncTestClient[Litestar],
    db_sessionmaker,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    ph = PasswordHasher()
    deleted_account_ids: list[str] = []
    monkeypatch.setattr(
        StripeService,
        "deleted_account_ids",
        deleted_account_ids,
        raising=False,
    )
    monkeypatch.setattr(
        StripeService,
        "delete_connected_account",
        _fake_delete_connected_account,
    )

    async with db_sessionmaker() as session:
        admin_user = UserModel(
            email="admin@example.com",
            password_hash=ph.hash("TestPassword123"),
            first_name="Admin",
            last_name="User",
            user_type=UserType.ADMIN,
            is_admin=True,
            is_active=True,
        )
        session.add(admin_user)
        await session.commit()

    login_response = await admin_test_client.post(
        "/admin/login",
        data={"username": "admin@example.com", "password": "TestPassword123"},
        follow_redirects=False,
    )
    assert login_response.status_code == 303

    response = await admin_test_client.post(
        "/admin/tools/stripe-connect-account",
        data={"stripe_account_id": "acct_orphan_123"},
    )

    assert response.status_code == 200
    assert "Stripe deleted connected account acct_orphan_123." in response.text
    assert "No linked cleaner found" in response.text
    assert (
        "No cleaner profile in Clara was using this Stripe account ID, so no "
        "local payout fields were changed."
    ) in response.text
    assert deleted_account_ids == ["acct_orphan_123"]


async def test_admin_cleaner_detail_shows_identity_review_and_confirms_pending_cleaner(
    admin_test_client: AsyncTestClient[Litestar],
    db_sessionmaker,
    tmp_path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    ph = PasswordHasher()
    monkeypatch.setattr(settings, "cleaner_onboarding_local_upload_dir", str(tmp_path))
    identity_document_path = (
        tmp_path / "cleaner-onboarding" / "identity-document" / "2026" / "03" / "12"
    )
    identity_document_path.mkdir(parents=True)
    identity_document_path = identity_document_path / "identity.png"
    identity_document_path.write_bytes(b"identity-image")

    async with db_sessionmaker() as session:
        admin_user = UserModel(
            email="admin@example.com",
            password_hash=ph.hash("TestPassword123"),
            first_name="Admin",
            last_name="User",
            user_type=UserType.ADMIN,
            is_admin=True,
            is_active=True,
        )
        cleaner_user = UserModel(
            email="cleaner@example.com",
            password_hash=ph.hash("TestPassword123"),
            first_name="Casey",
            last_name="Cleaner",
            user_type=UserType.CLEANER,
            is_admin=False,
            is_active=True,
        )
        cleaner_user.cleaner_profile = CleanerProfileModel(
            phone_number="+15555550188",
            background_check_status=CleanerBackgroundCheckStatus.PENDING,
            automated_identity_verification_confidence=0.67,
            automated_identity_verification_summary=(
                "Detected number did not match the submitted ID."
            ),
            automated_identity_verification_is_government_identity_document=True,
            automated_identity_verification_document_is_legible=True,
            automated_identity_verification_submitted_identity_number_matches=False,
            automated_identity_verification_detected_identity_document_number=(
                "DETECTED-888"
            ),
            automated_identity_verification_applicant_name_matches=True,
            automated_identity_verification_reasons=(
                "submitted number mismatch\nrequires manual review"
            ),
            identity_document_number="SUBMITTED-777",
            identity_document_picture_url=identity_document_path.as_uri(),
            background_check_consent=True,
        )
        session.add_all([admin_user, cleaner_user])
        await session.commit()
        cleaner_profile = cleaner_user.cleaner_profile
        assert cleaner_profile is not None
        cleaner_profile_id = cleaner_profile.id

    login_response = await admin_test_client.post(
        "/admin/login",
        data={"username": "admin@example.com", "password": "TestPassword123"},
        follow_redirects=False,
    )
    assert login_response.status_code == 303

    detail_response = await admin_test_client.get(
        f"/admin/cleaner-profile/detail/{cleaner_profile_id}"
    )
    assert detail_response.status_code == 200
    assert "SUBMITTED-777" in detail_response.text
    assert "DETECTED-888" in detail_response.text
    assert "Show document" in detail_response.text
    assert "Confirm Identity" in detail_response.text

    confirm_response = await admin_test_client.get(
        "/admin/api/cleaner-profile/row-action",
        params={"name": "confirm_identity", "pk": cleaner_profile_id},
    )
    assert confirm_response.status_code == 200
    assert confirm_response.json()["msg"] == "Cleaner identity confirmed."

    async with db_sessionmaker() as session:
        cleaner_profile = await session.get(CleanerProfileModel, cleaner_profile_id)
        assert cleaner_profile is not None
        assert cleaner_profile.background_check_status is (
            CleanerBackgroundCheckStatus.VERIFIED
        )

    refreshed_detail_response = await admin_test_client.get(
        f"/admin/cleaner-profile/detail/{cleaner_profile_id}"
    )
    assert refreshed_detail_response.status_code == 200
    assert "Confirm Identity" not in refreshed_detail_response.text


async def test_admin_cleaner_detail_can_remove_connected_stripe_account(
    admin_test_client: AsyncTestClient[Litestar],
    db_sessionmaker,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    ph = PasswordHasher()
    deleted_account_ids: list[str] = []
    monkeypatch.setattr(
        StripeService,
        "deleted_account_ids",
        deleted_account_ids,
        raising=False,
    )
    monkeypatch.setattr(
        StripeService,
        "delete_connected_account",
        _fake_delete_connected_account,
    )

    async with db_sessionmaker() as session:
        admin_user = UserModel(
            email="admin@example.com",
            password_hash=ph.hash("TestPassword123"),
            first_name="Admin",
            last_name="User",
            user_type=UserType.ADMIN,
            is_admin=True,
            is_active=True,
        )
        cleaner_user = UserModel(
            email="stripe-cleaner@example.com",
            password_hash=ph.hash("TestPassword123"),
            first_name="Stripe",
            last_name="Cleaner",
            user_type=UserType.CLEANER,
            is_admin=False,
            is_active=True,
        )
        cleaner_user.cleaner_profile = CleanerProfileModel(
            phone_number="+15555550182",
            background_check_status=CleanerBackgroundCheckStatus.VERIFIED,
            identity_document_number="STRIPE-123",
            identity_document_picture_url="file:///tmp/stripe-cleaner.png",
            background_check_consent=True,
            stripe_account_id="acct_detail_123",
            stripe_charges_enabled=True,
            stripe_payouts_enabled=True,
        )
        session.add_all([admin_user, cleaner_user])
        await session.commit()
        cleaner_profile = cleaner_user.cleaner_profile
        assert cleaner_profile is not None
        cleaner_profile_id = cleaner_profile.id

    login_response = await admin_test_client.post(
        "/admin/login",
        data={"username": "admin@example.com", "password": "TestPassword123"},
        follow_redirects=False,
    )
    assert login_response.status_code == 303

    detail_response = await admin_test_client.get(
        f"/admin/cleaner-profile/detail/{cleaner_profile_id}"
    )
    assert detail_response.status_code == 200
    assert "Remove Stripe Account" in detail_response.text

    remove_response = await admin_test_client.get(
        "/admin/api/cleaner-profile/row-action",
        params={
            "name": "remove_stripe_connect_account",
            "pk": cleaner_profile_id,
        },
    )
    assert remove_response.status_code == 200
    assert remove_response.json()["msg"] == (
        "Stripe connected account was successfully removed."
    )
    assert deleted_account_ids == ["acct_detail_123"]

    async with db_sessionmaker() as session:
        cleaner_profile = await session.get(CleanerProfileModel, cleaner_profile_id)
        assert cleaner_profile is not None
        assert cleaner_profile.stripe_account_id is None
        assert cleaner_profile.stripe_charges_enabled is False
        assert cleaner_profile.stripe_payouts_enabled is False

    refreshed_detail_response = await admin_test_client.get(
        f"/admin/cleaner-profile/detail/{cleaner_profile_id}"
    )
    assert refreshed_detail_response.status_code == 200
    assert "Remove Stripe Account" not in refreshed_detail_response.text


async def test_admin_cleaner_delete_removes_cleaner_profile_and_user(
    admin_test_client: AsyncTestClient[Litestar],
    db_sessionmaker,
) -> None:
    ph = PasswordHasher()
    async with db_sessionmaker() as session:
        admin_user = UserModel(
            email="admin@example.com",
            password_hash=ph.hash("TestPassword123"),
            first_name="Admin",
            last_name="User",
            user_type=UserType.ADMIN,
            is_admin=True,
            is_active=True,
        )
        cleaner_user = UserModel(
            email="delete-cleaner@example.com",
            password_hash=ph.hash("TestPassword123"),
            first_name="Delete",
            last_name="Cleaner",
            user_type=UserType.CLEANER,
            is_admin=False,
            is_active=True,
        )
        cleaner_user.cleaner_profile = CleanerProfileModel(
            phone_number="+15555550189",
            background_check_status=CleanerBackgroundCheckStatus.PENDING,
            identity_document_number="DELETE-123",
            identity_document_picture_url="file:///tmp/delete-cleaner.png",
            background_check_consent=True,
        )
        session.add_all([admin_user, cleaner_user])
        await session.commit()
        cleaner_profile = cleaner_user.cleaner_profile
        assert cleaner_profile is not None
        cleaner_profile_id = cleaner_profile.id
        cleaner_user_id = cleaner_user.id

    login_response = await admin_test_client.post(
        "/admin/login",
        data={"username": "admin@example.com", "password": "TestPassword123"},
        follow_redirects=False,
    )
    assert login_response.status_code == 303

    delete_response = await admin_test_client.get(
        "/admin/api/cleaner-profile/row-action",
        params={"name": "delete", "pk": cleaner_profile_id},
    )
    assert delete_response.status_code == 200
    assert delete_response.json()["msg"] == (
        "Cleaner account and profile were successfully deleted."
    )

    async with db_sessionmaker() as session:
        cleaner_profile = await session.get(CleanerProfileModel, cleaner_profile_id)
        cleaner_user = await session.get(UserModel, cleaner_user_id)

        assert cleaner_profile is None
        assert cleaner_user is None


async def test_admin_customer_delete_removes_customer_profile_and_user(
    admin_test_client: AsyncTestClient[Litestar],
    db_sessionmaker,
) -> None:
    ph = PasswordHasher()
    async with db_sessionmaker() as session:
        admin_user = UserModel(
            email="admin@example.com",
            password_hash=ph.hash("TestPassword123"),
            first_name="Admin",
            last_name="User",
            user_type=UserType.ADMIN,
            is_admin=True,
            is_active=True,
        )
        customer_user = UserModel(
            email="delete-customer@example.com",
            password_hash=ph.hash("TestPassword123"),
            first_name="Delete",
            last_name="Customer",
            user_type=UserType.CUSTOMER,
            is_admin=False,
            is_active=True,
        )
        customer_user.customer_profile = CustomerProfileModel(
            phone_number="+15555550190",
            status=CustomerStatus.ACTIVE,
        )
        session.add_all([admin_user, customer_user])
        await session.commit()
        customer_profile = customer_user.customer_profile
        assert customer_profile is not None
        customer_profile_id = customer_profile.id
        customer_user_id = customer_user.id

    login_response = await admin_test_client.post(
        "/admin/login",
        data={"username": "admin@example.com", "password": "TestPassword123"},
        follow_redirects=False,
    )
    assert login_response.status_code == 303

    delete_response = await admin_test_client.get(
        "/admin/api/customer-profile/row-action",
        params={"name": "delete", "pk": customer_profile_id},
    )
    assert delete_response.status_code == 200
    assert delete_response.json()["msg"] == (
        "Customer account and profile were successfully deleted."
    )

    async with db_sessionmaker() as session:
        customer_profile = await session.get(CustomerProfileModel, customer_profile_id)
        customer_user = await session.get(UserModel, customer_user_id)

        assert customer_profile is None
        assert customer_user is None


async def test_admin_cleaner_delete_explains_when_bookings_still_exist(
    admin_test_client: AsyncTestClient[Litestar],
    db_sessionmaker,
) -> None:
    ph = PasswordHasher()
    async with db_sessionmaker() as session:
        admin_user = UserModel(
            email="admin@example.com",
            password_hash=ph.hash("TestPassword123"),
            first_name="Admin",
            last_name="User",
            user_type=UserType.ADMIN,
            is_admin=True,
            is_active=True,
        )
        customer_user = UserModel(
            email="booking-customer@example.com",
            password_hash=ph.hash("TestPassword123"),
            first_name="Booking",
            last_name="Customer",
            user_type=UserType.CUSTOMER,
            is_admin=False,
            is_active=True,
        )
        customer_user.customer_profile = CustomerProfileModel(
            phone_number="+15555550191",
            status=CustomerStatus.ACTIVE,
        )
        cleaner_user = UserModel(
            email="delete-cleaner-with-booking@example.com",
            password_hash=ph.hash("TestPassword123"),
            first_name="Delete",
            last_name="Cleaner",
            user_type=UserType.CLEANER,
            is_admin=False,
            is_active=True,
        )
        cleaner_user.cleaner_profile = CleanerProfileModel(
            phone_number="+15555550192",
            background_check_status=CleanerBackgroundCheckStatus.VERIFIED,
            identity_document_number="DELETE-BOOKING-123",
            identity_document_picture_url="file:///tmp/delete-cleaner-booking.png",
            background_check_consent=True,
            hourly_rate_cents=4000,
            stripe_account_id="acct_delete_cleaner_booking",
            stripe_charges_enabled=True,
            stripe_payouts_enabled=True,
        )
        session.add_all([admin_user, customer_user, cleaner_user])
        await session.flush()

        customer_profile = customer_user.customer_profile
        cleaner_profile = cleaner_user.cleaner_profile
        assert customer_profile is not None
        assert cleaner_profile is not None

        booking = BookingModel(
            customer_profile_id=customer_profile.id,
            cleaner_profile_id=cleaner_profile.id,
            service_date=datetime.date(2026, 3, 15),
            start_hour=9,
            end_hour=11,
            duration_hours=2,
            address_line1="123 Test St",
            city="Quito",
            state="Pichincha",
            postal_code="170001",
            country_code="EC",
            status=BookingStatus.CONFIRMED,
            quoted_hourly_rate_cents=4000,
            gross_amount_cents=8000,
            platform_fee_cents=1200,
            cleaner_payout_cents=6800,
        )
        session.add(booking)
        await session.flush()
        await session.commit()
        cleaner_profile_id = cleaner_profile.id
        cleaner_user_id = cleaner_user.id

    login_response = await admin_test_client.post(
        "/admin/login",
        data={"username": "admin@example.com", "password": "TestPassword123"},
        follow_redirects=False,
    )
    assert login_response.status_code == 303

    delete_response = await admin_test_client.get(
        "/admin/api/cleaner-profile/row-action",
        params={"name": "delete", "pk": cleaner_profile_id},
    )
    assert delete_response.status_code == 400
    msg = delete_response.json()["msg"]
    assert (
        "This cleaner can't be deleted yet because they are attached to 1 "
        "existing booking."
    ) in msg
    assert f'/admin/booking/list?cleaner_profile_id={cleaner_profile_id}"' in msg
    assert f"View cleaner #{cleaner_profile_id} bookings in admin</a>" in msg
    assert "delete that booking, then try again." in msg

    async with db_sessionmaker() as session:
        cleaner_profile = await session.get(CleanerProfileModel, cleaner_profile_id)
        cleaner_user = await session.get(UserModel, cleaner_user_id)

        assert cleaner_profile is not None
        assert cleaner_user is not None


async def test_admin_customer_delete_explains_when_bookings_still_exist(
    admin_test_client: AsyncTestClient[Litestar],
    db_sessionmaker,
) -> None:
    ph = PasswordHasher()
    async with db_sessionmaker() as session:
        admin_user = UserModel(
            email="admin@example.com",
            password_hash=ph.hash("TestPassword123"),
            first_name="Admin",
            last_name="User",
            user_type=UserType.ADMIN,
            is_admin=True,
            is_active=True,
        )
        customer_user = UserModel(
            email="delete-customer-with-booking@example.com",
            password_hash=ph.hash("TestPassword123"),
            first_name="Delete",
            last_name="Customer",
            user_type=UserType.CUSTOMER,
            is_admin=False,
            is_active=True,
        )
        customer_user.customer_profile = CustomerProfileModel(
            phone_number="+15555550193",
            status=CustomerStatus.ACTIVE,
        )
        cleaner_user = UserModel(
            email="booking-cleaner@example.com",
            password_hash=ph.hash("TestPassword123"),
            first_name="Booking",
            last_name="Cleaner",
            user_type=UserType.CLEANER,
            is_admin=False,
            is_active=True,
        )
        cleaner_user.cleaner_profile = CleanerProfileModel(
            phone_number="+15555550194",
            background_check_status=CleanerBackgroundCheckStatus.VERIFIED,
            identity_document_number="DELETE-CUSTOMER-BOOKING-123",
            identity_document_picture_url="file:///tmp/delete-customer-booking.png",
            background_check_consent=True,
            hourly_rate_cents=3500,
            stripe_account_id="acct_delete_customer_booking",
            stripe_charges_enabled=True,
            stripe_payouts_enabled=True,
        )
        session.add_all([admin_user, customer_user, cleaner_user])
        await session.flush()

        customer_profile = customer_user.customer_profile
        cleaner_profile = cleaner_user.cleaner_profile
        assert customer_profile is not None
        assert cleaner_profile is not None

        booking = BookingModel(
            customer_profile_id=customer_profile.id,
            cleaner_profile_id=cleaner_profile.id,
            service_date=datetime.date(2026, 3, 16),
            start_hour=13,
            end_hour=15,
            duration_hours=2,
            address_line1="456 Test Ave",
            city="Guayaquil",
            state="Guayas",
            postal_code="090101",
            country_code="EC",
            status=BookingStatus.CONFIRMED,
            quoted_hourly_rate_cents=3500,
            gross_amount_cents=7000,
            platform_fee_cents=1050,
            cleaner_payout_cents=5950,
        )
        session.add(booking)
        await session.flush()
        await session.commit()
        customer_profile_id = customer_profile.id
        customer_user_id = customer_user.id

    login_response = await admin_test_client.post(
        "/admin/login",
        data={"username": "admin@example.com", "password": "TestPassword123"},
        follow_redirects=False,
    )
    assert login_response.status_code == 303

    delete_response = await admin_test_client.get(
        "/admin/api/customer-profile/row-action",
        params={"name": "delete", "pk": customer_profile_id},
    )
    assert delete_response.status_code == 400
    msg = delete_response.json()["msg"]
    assert (
        "This customer can't be deleted yet because they are attached to 1 "
        "existing booking."
    ) in msg
    assert f'/admin/booking/list?customer_profile_id={customer_profile_id}"' in msg
    assert f"View customer #{customer_profile_id} bookings in admin</a>" in msg
    assert "delete that booking, then try again." in msg

    async with db_sessionmaker() as session:
        customer_profile = await session.get(CustomerProfileModel, customer_profile_id)
        customer_user = await session.get(UserModel, customer_user_id)

        assert customer_profile is not None
        assert customer_user is not None


async def test_admin_booking_list_filters_by_profile_query_params(
    admin_test_client: AsyncTestClient[Litestar],
    db_sessionmaker,
) -> None:
    ph = PasswordHasher()
    async with db_sessionmaker() as session:
        admin_user = UserModel(
            email="admin@example.com",
            password_hash=ph.hash("TestPassword123"),
            first_name="Admin",
            last_name="User",
            user_type=UserType.ADMIN,
            is_admin=True,
            is_active=True,
        )
        customer_user_1 = UserModel(
            email="filter-customer-1@example.com",
            password_hash=ph.hash("TestPassword123"),
            first_name="Filter",
            last_name="CustomerOne",
            user_type=UserType.CUSTOMER,
            is_admin=False,
            is_active=True,
        )
        customer_user_1.customer_profile = CustomerProfileModel(
            phone_number="+15555550195",
            status=CustomerStatus.ACTIVE,
        )
        customer_user_2 = UserModel(
            email="filter-customer-2@example.com",
            password_hash=ph.hash("TestPassword123"),
            first_name="Filter",
            last_name="CustomerTwo",
            user_type=UserType.CUSTOMER,
            is_admin=False,
            is_active=True,
        )
        customer_user_2.customer_profile = CustomerProfileModel(
            phone_number="+15555550196",
            status=CustomerStatus.ACTIVE,
        )
        cleaner_user_1 = UserModel(
            email="filter-cleaner-1@example.com",
            password_hash=ph.hash("TestPassword123"),
            first_name="Filter",
            last_name="CleanerOne",
            user_type=UserType.CLEANER,
            is_admin=False,
            is_active=True,
        )
        cleaner_user_1.cleaner_profile = CleanerProfileModel(
            phone_number="+15555550197",
            background_check_status=CleanerBackgroundCheckStatus.VERIFIED,
            identity_document_number="FILTER-CLEANER-1",
            identity_document_picture_url="file:///tmp/filter-cleaner-1.png",
            background_check_consent=True,
            hourly_rate_cents=3200,
            stripe_account_id="acct_filter_cleaner_1",
            stripe_charges_enabled=True,
            stripe_payouts_enabled=True,
        )
        cleaner_user_2 = UserModel(
            email="filter-cleaner-2@example.com",
            password_hash=ph.hash("TestPassword123"),
            first_name="Filter",
            last_name="CleanerTwo",
            user_type=UserType.CLEANER,
            is_admin=False,
            is_active=True,
        )
        cleaner_user_2.cleaner_profile = CleanerProfileModel(
            phone_number="+15555550198",
            background_check_status=CleanerBackgroundCheckStatus.VERIFIED,
            identity_document_number="FILTER-CLEANER-2",
            identity_document_picture_url="file:///tmp/filter-cleaner-2.png",
            background_check_consent=True,
            hourly_rate_cents=3600,
            stripe_account_id="acct_filter_cleaner_2",
            stripe_charges_enabled=True,
            stripe_payouts_enabled=True,
        )
        session.add_all(
            [
                admin_user,
                customer_user_1,
                customer_user_2,
                cleaner_user_1,
                cleaner_user_2,
            ]
        )
        await session.flush()

        customer_profile_1 = customer_user_1.customer_profile
        customer_profile_2 = customer_user_2.customer_profile
        cleaner_profile_1 = cleaner_user_1.cleaner_profile
        cleaner_profile_2 = cleaner_user_2.cleaner_profile
        assert customer_profile_1 is not None
        assert customer_profile_2 is not None
        assert cleaner_profile_1 is not None
        assert cleaner_profile_2 is not None

        session.add_all(
            [
                BookingModel(
                    customer_profile_id=customer_profile_1.id,
                    cleaner_profile_id=cleaner_profile_1.id,
                    service_date=datetime.date(2026, 3, 17),
                    start_hour=9,
                    end_hour=11,
                    duration_hours=2,
                    address_line1="100 Filter St",
                    city="Quito",
                    state="Pichincha",
                    postal_code="170001",
                    country_code="EC",
                    status=BookingStatus.CONFIRMED,
                    quoted_hourly_rate_cents=3200,
                    gross_amount_cents=6400,
                    platform_fee_cents=960,
                    cleaner_payout_cents=5440,
                ),
                BookingModel(
                    customer_profile_id=customer_profile_2.id,
                    cleaner_profile_id=cleaner_profile_2.id,
                    service_date=datetime.date(2026, 3, 18),
                    start_hour=12,
                    end_hour=14,
                    duration_hours=2,
                    address_line1="200 Filter Ave",
                    city="Guayaquil",
                    state="Guayas",
                    postal_code="090101",
                    country_code="EC",
                    status=BookingStatus.CONFIRMED,
                    quoted_hourly_rate_cents=3600,
                    gross_amount_cents=7200,
                    platform_fee_cents=1080,
                    cleaner_payout_cents=6120,
                ),
            ]
        )
        await session.commit()
        cleaner_profile_id = cleaner_profile_1.id
        customer_profile_id = customer_profile_2.id

    login_response = await admin_test_client.post(
        "/admin/login",
        data={"username": "admin@example.com", "password": "TestPassword123"},
        follow_redirects=False,
    )
    assert login_response.status_code == 303

    cleaner_list_response = await admin_test_client.get(
        f"/admin/booking/list?cleaner_profile_id={cleaner_profile_id}"
    )
    assert cleaner_list_response.status_code == 200
    assert "booking-list-filters.js" in cleaner_list_response.text
    assert (
        f"/admin/api/booking?cleaner_profile_id={cleaner_profile_id}"
        in cleaner_list_response.text
    )

    cleaner_api_response = await admin_test_client.get(
        "/admin/api/booking",
        params={"skip": 0, "limit": 10, "cleaner_profile_id": cleaner_profile_id},
    )
    assert cleaner_api_response.status_code == 200
    assert cleaner_api_response.json()["total"] == 1

    customer_api_response = await admin_test_client.get(
        "/admin/api/booking",
        params={"skip": 0, "limit": 10, "customer_profile_id": customer_profile_id},
    )
    assert customer_api_response.status_code == 200
    assert customer_api_response.json()["total"] == 1
