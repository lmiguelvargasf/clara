from collections.abc import AsyncIterator

import pytest
from argon2 import PasswordHasher
from litestar import Litestar
from litestar.testing import AsyncTestClient
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import NullPool

from backend.application import create_app
from backend.apps.users.models import UserModel, UserType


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
