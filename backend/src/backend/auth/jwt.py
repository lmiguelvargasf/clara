from inspect import isawaitable

from advanced_alchemy.extensions.litestar import SQLAlchemyAsyncConfig
from jwt import InvalidTokenError
from litestar.connection import ASGIConnection
from litestar.exceptions import NotAuthorizedException
from litestar.security.jwt import JWTAuth, Token

from backend.apps.users.models import UserModel
from backend.apps.users.services import UserService
from backend.config.base import settings

BOOKING_ASSISTANT_SUBPROTOCOL = "clara-bookings.v1"
WEBSOCKET_AUTH_TOKEN_SUBPROTOCOL_PREFIX = "clara-auth."  # noqa: S105


async def retrieve_user_handler(
    token: Token, connection: ASGIConnection
) -> UserModel | None:
    config = connection.app.state.get("alchemy_config")
    if not isinstance(config, SQLAlchemyAsyncConfig):
        return None

    try:
        user_id = int(token.sub)
    except TypeError, ValueError:
        return None

    async with config.get_session() as session:
        return await UserService(session).get_one_or_none(id=user_id)


def build_missing_connection_token_error() -> NotAuthorizedException:
    return NotAuthorizedException("Missing JWT token.")


def build_invalid_connection_token_error() -> NotAuthorizedException:
    return NotAuthorizedException("Invalid JWT token.")


def build_connection_auth_subprotocol(encoded_token: str) -> str:
    return f"{WEBSOCKET_AUTH_TOKEN_SUBPROTOCOL_PREFIX}{encoded_token}"


def _iter_connection_subprotocols(connection: ASGIConnection) -> tuple[str, ...]:
    subprotocol_header = connection.headers.get("sec-websocket-protocol")
    if not isinstance(subprotocol_header, str):
        return ()
    return tuple(
        protocol.strip()
        for protocol in subprotocol_header.split(",")
        if protocol.strip()
    )


def select_requested_connection_subprotocol(
    connection: ASGIConnection, *, expected_subprotocol: str
) -> str | None:
    return (
        expected_subprotocol
        if expected_subprotocol in _iter_connection_subprotocols(connection)
        else None
    )


def extract_connection_token(connection: ASGIConnection) -> str | None:
    auth_header = connection.headers.get(jwt_auth.auth_header)
    if auth_header:
        encoded_token = auth_header.partition(" ")[-1].strip()
        if encoded_token:
            return encoded_token

    for subprotocol in _iter_connection_subprotocols(connection):
        if not subprotocol.startswith(WEBSOCKET_AUTH_TOKEN_SUBPROTOCOL_PREFIX):
            continue
        encoded_token = subprotocol.removeprefix(
            WEBSOCKET_AUTH_TOKEN_SUBPROTOCOL_PREFIX
        ).strip()
        if encoded_token:
            return encoded_token

    return None


async def authenticate_connection(
    connection: ASGIConnection,
) -> tuple[UserModel, Token]:
    encoded_token = extract_connection_token(connection)
    if encoded_token is None:
        raise build_missing_connection_token_error()

    try:
        token = jwt_auth.token_cls.decode(
            encoded_token=encoded_token,
            secret=jwt_auth.token_secret,
            algorithm=jwt_auth.algorithm,
            audience=jwt_auth.accepted_audiences,
            issuer=jwt_auth.accepted_issuers,
            require_claims=jwt_auth.require_claims,
            verify_exp=jwt_auth.verify_expiry,
            verify_nbf=jwt_auth.verify_not_before,
            strict_audience=jwt_auth.strict_audience,
        )
    except (InvalidTokenError, TypeError, ValueError) as exc:
        raise build_invalid_connection_token_error() from exc
    user_result = jwt_auth.retrieve_user_handler(token, connection)
    user = await user_result if isawaitable(user_result) else user_result
    token_revoked = False
    if jwt_auth.revoked_token_handler is not None:
        token_revoked_result = jwt_auth.revoked_token_handler(token, connection)
        token_revoked = (
            await token_revoked_result
            if isawaitable(token_revoked_result)
            else token_revoked_result
        )
    if user is None or token_revoked:
        raise NotAuthorizedException

    return user, token


jwt_auth = JWTAuth[UserModel](
    retrieve_user_handler=retrieve_user_handler,
    token_secret=settings.jwt_secret,
    exclude=[
        "/schema",
        "/health",
        "/admin",
        "/api/auth/login",
        "/api/auth/register",
        "/api/cleaner-onboarding/apply",
        "/api/cleaner-onboarding/check-email",
        "/api/estimate-cleaning",
        "/api/onboarding/live",
        "/api/bookings/live",
        "/api/payments/webhook",
        "/api/payments/connect-webhook",
    ],
)
