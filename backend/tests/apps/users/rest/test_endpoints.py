import pytest
from argon2 import PasswordHasher
from litestar import Litestar
from litestar.status_codes import (
    HTTP_200_OK,
    HTTP_201_CREATED,
    HTTP_400_BAD_REQUEST,
    HTTP_401_UNAUTHORIZED,
    HTTP_404_NOT_FOUND,
    HTTP_409_CONFLICT,
)
from litestar.testing import AsyncTestClient
from sqlalchemy import select

from backend.apps.users.controllers import UserController
from backend.apps.users.models import (
    CustomerProfileModel,
    CustomerStatus,
    UserModel,
    UserType,
)
from backend.auth.jwt import jwt_auth

pytestmark = pytest.mark.integration


class _FakeProfilePictureStorage:
    def __init__(self) -> None:
        self.deleted: list[str] = []
        self.files: dict[str, tuple[bytes, str]] = {}
        self.uploaded: list[str] = []

    async def upload_profile_picture(self, upload) -> str:
        payload = await upload.read()
        storage_uri = f"file:///profile-pictures/{upload.filename}"
        self.files[storage_uri] = (
            payload,
            upload.content_type or "application/octet-stream",
        )
        self.uploaded.append(storage_uri)
        return storage_uri

    async def delete_profile_picture(self, storage_uri: str) -> None:
        self.deleted.append(storage_uri)
        self.files.pop(storage_uri, None)

    async def read_profile_picture(self, storage_uri: str) -> tuple[bytes, str]:
        return self.files[storage_uri]


async def test_rest_soft_delete_reactivates_user(
    rest_client: AsyncTestClient[Litestar],
    db_sessionmaker,
) -> None:
    payload = {
        "email": "rest@example.com",
        "password": "SecurePassword123!",
        "first_name": "Rest",
        "last_name": "User",
    }
    register_response = await rest_client.post(
        "/api/auth/register",
        json=payload,
    )
    assert register_response.status_code == HTTP_201_CREATED
    register_data = register_response.json()
    token = register_data["token"]
    assert register_data["reactivated"] is False
    assert register_data["user"]["email"] == payload["email"]
    assert register_data["user"]["phone_number"] is None
    assert register_data["user"]["profile_picture_url"] is None
    assert register_data["user"]["bio"] is None

    headers = {"Authorization": f"Bearer {token}"}
    me_response = await rest_client.get("/api/users/me", headers=headers)
    assert me_response.status_code == HTTP_200_OK
    assert me_response.json() == {
        "id": register_data["user"]["id"],
        "email": payload["email"],
        "first_name": payload["first_name"],
        "last_name": payload["last_name"],
        "user_type": "customer",
        "phone_number": None,
        "profile_picture_url": None,
        "bio": None,
        "cleaner_profile": None,
    }

    delete_response = await rest_client.delete("/api/users/me", headers=headers)
    assert delete_response.status_code == HTTP_200_OK
    assert delete_response.json() == {"deleted": True}

    async with db_sessionmaker() as session:
        user = await session.scalar(
            select(UserModel).where(UserModel.email == payload["email"])
        )
        assert user is not None
        assert user.user_type is UserType.CUSTOMER
        assert user.deleted_at is not None
        profile = await session.scalar(
            select(CustomerProfileModel).where(CustomerProfileModel.user_id == user.id)
        )
        assert profile is not None
        assert profile.status is CustomerStatus.ACTIVE

    login_response = await rest_client.post(
        "/api/auth/login",
        json={"email": payload["email"], "password": payload["password"]},
    )
    assert login_response.status_code == HTTP_201_CREATED
    login_data = login_response.json()
    assert login_data["reactivated"] is True
    assert login_data["token"]
    assert login_data["user"]["phone_number"] is None
    assert login_data["user"]["profile_picture_url"] is None
    assert login_data["user"]["bio"] is None

    async with db_sessionmaker() as session:
        user = await session.scalar(
            select(UserModel).where(UserModel.email == payload["email"])
        )
        assert user is not None
        assert user.deleted_at is None


async def test_rest_me_unauthenticated(rest_client: AsyncTestClient[Litestar]) -> None:
    response = await rest_client.get("/api/users/me")
    assert response.status_code == HTTP_401_UNAUTHORIZED


async def test_rest_list_users_unauthenticated(
    rest_client: AsyncTestClient[Litestar],
) -> None:
    response = await rest_client.get("/api/users")
    assert response.status_code == HTTP_401_UNAUTHORIZED


async def test_rest_list_users_non_admin(
    rest_client: AsyncTestClient[Litestar],
    user: UserModel,
) -> None:
    token = jwt_auth.create_token(identifier=str(user.id))
    response = await rest_client.get(
        "/api/users",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert response.status_code == HTTP_200_OK


async def test_rest_list_users_cursor_pagination(
    rest_client: AsyncTestClient[Litestar],
    create_user,
) -> None:
    viewer = await create_user(email="viewer@example.com")
    token = jwt_auth.create_token(identifier=str(viewer.id))

    for i in range(12):
        await create_user(email=f"user-{i}@example.com")

    response1 = await rest_client.get(
        "/api/users?limit=5",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert response1.status_code == HTTP_200_OK
    data1 = response1.json()
    assert len(data1["items"]) == 5
    assert data1["page"]["limit"] == 5
    assert data1["page"]["has_next"] is True
    assert data1["page"]["next_cursor"]

    cursor = data1["page"]["next_cursor"]
    emails1 = {u["email"] for u in data1["items"]}

    response2 = await rest_client.get(
        f"/api/users?limit=5&cursor={cursor}",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert response2.status_code == HTTP_200_OK
    data2 = response2.json()
    assert len(data2["items"]) == 5
    assert data2["page"]["has_next"] is True
    assert data2["page"]["next_cursor"]
    emails2 = {u["email"] for u in data2["items"]}
    assert emails1.isdisjoint(emails2)

    cursor2 = data2["page"]["next_cursor"]
    response3 = await rest_client.get(
        f"/api/users?limit=5&cursor={cursor2}",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert response3.status_code == HTTP_200_OK
    data3 = response3.json()
    assert len(data3["items"]) == 3
    assert data3["page"]["has_next"] is False
    assert data3["page"]["next_cursor"] is None


async def test_rest_list_users_invalid_cursor(
    rest_client: AsyncTestClient[Litestar],
    create_user,
) -> None:
    admin = await create_user(email="admin2@example.com", is_admin=True)
    token = jwt_auth.create_token(identifier=str(admin.id))

    response = await rest_client.get(
        "/api/users?limit=5&cursor=not-a-cursor",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert response.status_code == HTTP_400_BAD_REQUEST


async def test_rest_list_users_cursor_filter_mismatch(
    rest_client: AsyncTestClient[Litestar],
    create_user,
) -> None:
    admin = await create_user(email="admin4@example.com", is_admin=True)
    token = jwt_auth.create_token(identifier=str(admin.id))

    for i in range(3):
        await create_user(email=f"filter-{i}@example.com")

    response1 = await rest_client.get(
        "/api/users?limit=2&searchString=filter",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert response1.status_code == HTTP_200_OK
    cursor = response1.json()["page"]["next_cursor"]
    assert cursor

    # Change filters while reusing cursor should be rejected
    response2 = await rest_client.get(
        f"/api/users?limit=2&cursor={cursor}&searchString=other",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert response2.status_code == HTTP_400_BAD_REQUEST


async def test_rest_list_users_limit_too_large(
    rest_client: AsyncTestClient[Litestar],
    create_user,
) -> None:
    admin = await create_user(email="admin3@example.com", is_admin=True)
    token = jwt_auth.create_token(identifier=str(admin.id))

    response = await rest_client.get(
        "/api/users?limit=101",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert response.status_code == HTTP_400_BAD_REQUEST


async def test_rest_update_me_invalid_input(
    rest_client: AsyncTestClient[Litestar],
    user: UserModel,
) -> None:
    token = jwt_auth.create_token(identifier=str(user.id))
    response = await rest_client.patch(
        "/api/users/me",
        headers={"Authorization": f"Bearer {token}"},
        json={"email": "   "},
    )
    assert response.status_code == HTTP_400_BAD_REQUEST


async def test_rest_update_me_duplicate_email(
    rest_client: AsyncTestClient[Litestar],
    user: UserModel,
    other_user: UserModel,
) -> None:
    token = jwt_auth.create_token(identifier=str(user.id))
    response = await rest_client.patch(
        "/api/users/me",
        headers={"Authorization": f"Bearer {token}"},
        json={"email": other_user.email},
    )
    assert response.status_code == HTTP_409_CONFLICT


async def test_rest_register_duplicate_email(
    rest_client: AsyncTestClient[Litestar],
    user: UserModel,
) -> None:
    response = await rest_client.post(
        "/api/auth/register",
        json={
            "email": user.email,
            "password": "AnotherPassword123!",
            "first_name": "Dup",
            "last_name": "User",
        },
    )
    assert response.status_code == HTTP_409_CONFLICT


async def test_rest_update_me_password_success(
    rest_client: AsyncTestClient[Litestar],
    user: UserModel,
    db_sessionmaker,
) -> None:
    old_hash = user.password_hash
    new_password = "NewPassword123!"
    token = jwt_auth.create_token(identifier=str(user.id))
    response = await rest_client.patch(
        "/api/users/me",
        headers={"Authorization": f"Bearer {token}"},
        json={"password": new_password},
    )
    assert response.status_code == HTTP_200_OK

    async with db_sessionmaker() as session:
        updated_user = await session.get(UserModel, user.id)

    assert updated_user is not None
    assert updated_user.password_hash != old_hash
    ph = PasswordHasher()
    assert ph.verify(updated_user.password_hash, new_password)


async def test_rest_update_me_customer_phone_success(
    rest_client: AsyncTestClient[Litestar],
    user: UserModel,
    db_sessionmaker,
) -> None:
    token = jwt_auth.create_token(identifier=str(user.id))
    response = await rest_client.patch(
        "/api/users/me",
        headers={"Authorization": f"Bearer {token}"},
        json={"phone_number": "+15555550144"},
    )
    assert response.status_code == HTTP_200_OK
    assert response.json()["phone_number"] == "+15555550144"
    assert response.json()["profile_picture_url"] is None
    assert response.json()["bio"] is None

    async with db_sessionmaker() as session:
        updated_user = await session.get(UserModel, user.id)

    assert updated_user is not None
    assert updated_user.customer_profile is not None
    assert updated_user.customer_profile.phone_number == "+15555550144"


async def test_rest_update_me_cleaner_phone_and_bio_success(
    rest_client: AsyncTestClient[Litestar],
    create_user,
    db_sessionmaker,
) -> None:
    cleaner = await create_user(
        email="cleaner-profile@example.com",
        user_type=UserType.CLEANER,
        phone_number="+15555550155",
        bio="Reliable and detail-oriented.",
    )
    token = jwt_auth.create_token(identifier=str(cleaner.id))
    response = await rest_client.patch(
        "/api/users/me",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "phone_number": "+15555550156",
            "bio": "Punctual, careful, and consistent.",
        },
    )
    assert response.status_code == HTTP_200_OK
    assert response.json()["user_type"] == "cleaner"
    assert response.json()["phone_number"] == "+15555550156"
    assert response.json()["profile_picture_url"] is None
    assert response.json()["bio"] == "Punctual, careful, and consistent."
    assert response.json()["cleaner_profile"]["background_check_status"] == "pending"
    assert isinstance(response.json()["cleaner_profile"]["id"], int)

    async with db_sessionmaker() as session:
        updated_user = await session.get(UserModel, cleaner.id)

    assert updated_user is not None
    assert updated_user.cleaner_profile is not None
    assert updated_user.cleaner_profile.phone_number == "+15555550156"
    assert updated_user.cleaner_profile.bio == "Punctual, careful, and consistent."


async def test_rest_login_invalid_credentials(
    rest_client: AsyncTestClient[Litestar],
    user: UserModel,
) -> None:
    response = await rest_client.post(
        "/api/auth/login",
        json={"email": user.email, "password": "WrongPassword123!"},
    )
    assert response.status_code == HTTP_401_UNAUTHORIZED


async def test_rest_login_inactive_user(
    rest_client: AsyncTestClient[Litestar],
    create_user,
) -> None:
    user = await create_user(
        email="inactive@example.com",
        password="InactivePassword123!",
        is_active=False,
    )
    response = await rest_client.post(
        "/api/auth/login",
        json={"email": user.email, "password": "InactivePassword123!"},
    )
    assert response.status_code == HTTP_401_UNAUTHORIZED


async def test_rest_upload_profile_picture_updates_customer_profile(
    rest_client: AsyncTestClient[Litestar],
    user: UserModel,
    db_sessionmaker,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    storage = _FakeProfilePictureStorage()
    monkeypatch.setattr(
        UserController,
        "_build_profile_picture_storage",
        staticmethod(lambda: storage),
    )

    token = jwt_auth.create_token(identifier=str(user.id))
    response = await rest_client.post(
        "/api/users/me/profile-picture",
        headers={"Authorization": f"Bearer {token}"},
        files={"profile_picture": ("profile.png", b"customer-image", "image/png")},
    )

    assert response.status_code == HTTP_201_CREATED
    assert response.json()["profile_picture_url"] == (
        "file:///profile-pictures/profile.png"
    )

    async with db_sessionmaker() as session:
        updated_user = await session.get(UserModel, user.id)

    assert updated_user is not None
    assert updated_user.customer_profile is not None
    assert updated_user.customer_profile.profile_picture_url == (
        "file:///profile-pictures/profile.png"
    )


async def test_rest_get_profile_picture_returns_binary_payload(
    rest_client: AsyncTestClient[Litestar],
    user: UserModel,
    db_sessionmaker,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    storage = _FakeProfilePictureStorage()
    storage.files["file:///profile-pictures/profile.png"] = (
        b"customer-image",
        "image/png",
    )
    monkeypatch.setattr(
        UserController,
        "_build_profile_picture_storage",
        staticmethod(lambda: storage),
    )

    async with db_sessionmaker() as session:
        db_user = await session.get(UserModel, user.id)
        assert db_user is not None
        assert db_user.customer_profile is not None
        db_user.customer_profile.profile_picture_url = (
            "file:///profile-pictures/profile.png"
        )
        await session.commit()

    token = jwt_auth.create_token(identifier=str(user.id))
    response = await rest_client.get(
        "/api/users/me/profile-picture",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == HTTP_200_OK
    assert response.content == b"customer-image"
    assert response.headers["cache-control"] == "private, max-age=0, must-revalidate"
    assert response.headers["content-type"].startswith("image/png")


async def test_rest_get_profile_picture_returns_not_found_without_asset(
    rest_client: AsyncTestClient[Litestar],
    user: UserModel,
) -> None:
    token = jwt_auth.create_token(identifier=str(user.id))
    response = await rest_client.get(
        "/api/users/me/profile-picture",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == HTTP_404_NOT_FOUND


async def test_rest_update_me_cleaner_phone_requires_cleaner_profile(
    rest_client: AsyncTestClient[Litestar],
    db_sessionmaker,
) -> None:
    async with db_sessionmaker() as session:
        ph = PasswordHasher()
        cleaner = UserModel(
            email="broken-cleaner-phone@example.com",
            password_hash=ph.hash("SecurePassword123!"),
            first_name="Broken",
            last_name="Cleaner",
            user_type=UserType.CLEANER,
            is_admin=False,
            is_active=True,
        )
        session.add(cleaner)
        await session.commit()
        await session.refresh(cleaner)

    token = jwt_auth.create_token(identifier=str(cleaner.id))
    response = await rest_client.patch(
        "/api/users/me",
        headers={"Authorization": f"Bearer {token}"},
        json={"phone_number": "+15555550122"},
    )

    assert response.status_code == HTTP_400_BAD_REQUEST
    assert "Invalid user type configuration" in response.json()["detail"]


async def test_rest_update_me_cleaner_bio_requires_cleaner_profile(
    rest_client: AsyncTestClient[Litestar],
    db_sessionmaker,
) -> None:
    async with db_sessionmaker() as session:
        ph = PasswordHasher()
        cleaner = UserModel(
            email="broken-cleaner-bio@example.com",
            password_hash=ph.hash("SecurePassword123!"),
            first_name="Broken",
            last_name="Cleaner",
            user_type=UserType.CLEANER,
            is_admin=False,
            is_active=True,
        )
        session.add(cleaner)
        await session.commit()
        await session.refresh(cleaner)

    token = jwt_auth.create_token(identifier=str(cleaner.id))
    response = await rest_client.patch(
        "/api/users/me",
        headers={"Authorization": f"Bearer {token}"},
        json={"bio": "Still trying to save a bio."},
    )

    assert response.status_code == HTTP_400_BAD_REQUEST
    assert "Invalid user type configuration" in response.json()["detail"]
