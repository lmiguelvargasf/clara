import pytest
from advanced_alchemy.extensions.litestar import SQLAlchemyAsyncConfig
from litestar.status_codes import (
    HTTP_200_OK,
    HTTP_400_BAD_REQUEST,
    HTTP_401_UNAUTHORIZED,
    HTTP_429_TOO_MANY_REQUESTS,
    HTTP_503_SERVICE_UNAVAILABLE,
)
from litestar.testing import AsyncTestClient

from backend.application import create_app
from backend.apps import models as app_models
from backend.auth.jwt import jwt_auth
from backend.config.alchemy import build_connection_string, session_config

pytestmark = pytest.mark.unit
LOGIN_PAYLOAD = {"email": "rate-limit@example.com", "password": "wrong-password"}


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("path", "count", "expected_status", "payload"),
    [
        ("/health", 15, HTTP_200_OK, None),
        ("/api/auth/login", 10, HTTP_400_BAD_REQUEST, LOGIN_PAYLOAD),
    ],
    ids=["health-path-excluded", "rest-anon-within-limit"],
)
async def test_rate_limit_allows_expected_requests(
    test_client,
    path,
    count,
    expected_status,
    payload,
):
    for _ in range(count):
        if payload is None:
            response = await test_client.get(path)
        else:
            response = await test_client.post(path, json=payload)
        assert response.status_code == expected_status


@pytest.mark.asyncio
async def test_rate_limit_anonymous_exceeds_limit(test_client):
    for _ in range(10):
        await test_client.post("/api/auth/login", json=LOGIN_PAYLOAD)

    response = await test_client.post("/api/auth/login", json=LOGIN_PAYLOAD)
    assert response.status_code == HTTP_429_TOO_MANY_REQUESTS


@pytest.mark.asyncio
async def test_rate_limit_authenticated(test_client):
    token = jwt_auth.create_token(identifier="1")
    headers = {"Authorization": f"Bearer {token}"}

    for _ in range(15):
        response = await test_client.get(
            "/api/users/me",
            headers=headers,
        )
        assert response.status_code == HTTP_401_UNAUTHORIZED


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "path",
    [
        "/api/payments/webhook",
        "/api/payments/connect-webhook",
    ],
)
async def test_rate_limit_excludes_payment_webhooks(
    db_schema: None,
    test_db_name: str,
    path: str,
) -> None:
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
        for _ in range(15):
            response = await client.post(path, content=b"{}")
            assert response.status_code in {
                HTTP_400_BAD_REQUEST,
                HTTP_503_SERVICE_UNAVAILABLE,
            }
