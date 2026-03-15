from types import SimpleNamespace
from typing import cast

import pytest
from advanced_alchemy.extensions.litestar import SQLAlchemyAsyncConfig
from argon2 import PasswordHasher
from jwt import InvalidTokenError
from litestar.connection import ASGIConnection
from litestar.exceptions import NotAuthorizedException
from litestar.status_codes import (
    HTTP_200_OK,
    HTTP_400_BAD_REQUEST,
    HTTP_503_SERVICE_UNAVAILABLE,
)
from litestar.testing import AsyncTestClient

from backend.application import create_app
from backend.apps import models as app_models
from backend.apps.users.models import UserModel, UserType
from backend.auth.jwt import (
    BOOKING_ASSISTANT_SUBPROTOCOL,
    authenticate_connection,
    build_connection_auth_subprotocol,
    extract_connection_token,
    jwt_auth,
)
from backend.config.alchemy import build_connection_string, session_config


@pytest.mark.asyncio
async def test_jwt_auth_allows_me_endpoint(
    db_schema: None,
    test_db_name: str,
    db_sessionmaker,
) -> None:
    async with db_sessionmaker() as session:
        ph = PasswordHasher()
        user = UserModel(
            email="jwt@example.com",
            password_hash=ph.hash("SecurePassword123!"),
            first_name="Jwt",
            last_name="User",
            user_type=UserType.CUSTOMER,
            is_admin=False,
            is_active=True,
        )
        session.add(user)
        await session.commit()
        await session.refresh(user)

    token = jwt_auth.create_token(identifier=str(user.id))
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
        response = await client.get(
            "/api/users/me",
            headers={"Authorization": f"Bearer {token}"},
        )

    assert response.status_code == HTTP_200_OK
    assert response.json()["email"] == "jwt@example.com"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "path",
    [
        "/api/payments/webhook",
        "/api/payments/connect-webhook",
    ],
)
async def test_jwt_auth_excludes_payment_webhooks(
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
        response = await client.post(path, content=b"{}")

    assert response.status_code in {
        HTTP_400_BAD_REQUEST,
        HTTP_503_SERVICE_UNAVAILABLE,
    }


def test_extract_connection_token_reads_websocket_auth_subprotocol() -> None:
    token = "jwt-token"
    connection = cast(
        "ASGIConnection",
        SimpleNamespace(
            headers={
                "sec-websocket-protocol": ", ".join(
                    [
                        BOOKING_ASSISTANT_SUBPROTOCOL,
                        build_connection_auth_subprotocol(token),
                    ]
                )
            }
        ),
    )

    assert extract_connection_token(connection) == token


@pytest.mark.asyncio
async def test_authenticate_connection_normalizes_invalid_token_errors(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    connection = cast(
        "ASGIConnection",
        SimpleNamespace(
            headers={
                "sec-websocket-protocol": ", ".join(
                    [
                        BOOKING_ASSISTANT_SUBPROTOCOL,
                        build_connection_auth_subprotocol("bad-token"),
                    ]
                )
            },
            app=SimpleNamespace(state={}),
        ),
    )

    def _raise_invalid_token(**_: object) -> None:
        raise InvalidTokenError

    monkeypatch.setattr(jwt_auth.token_cls, "decode", _raise_invalid_token)

    with pytest.raises(NotAuthorizedException, match=r"Invalid JWT token\."):
        await authenticate_connection(connection)
