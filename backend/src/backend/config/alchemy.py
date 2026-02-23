from urllib.parse import quote_plus

from advanced_alchemy.extensions.litestar import (
    AsyncSessionConfig,
    SQLAlchemyAsyncConfig,
)

from backend.apps import models as app_models

from .base import settings


def build_connection_string(db_name: str | None = None) -> str:
    """
    Build the SQLAlchemy async Postgres connection string from existing settings.
    """
    target_db = db_name or settings.postgres_db
    if settings.postgres_host.startswith("/"):
        # Cloud SQL connector sockets (VM or Cloud Run) are Unix domain sockets.
        socket_host = quote_plus(settings.postgres_host)
        return (
            "postgresql+asyncpg://"
            f"{settings.postgres_user}:{settings.postgres_password}"
            f"@/{target_db}?host={socket_host}&port={settings.postgres_port}"
        )
    return (
        "postgresql+asyncpg://"
        f"{settings.postgres_user}:{settings.postgres_password}"
        f"@{settings.postgres_host}:{settings.postgres_port}/{target_db}"
    )


session_config = AsyncSessionConfig(expire_on_commit=False)

alchemy_config = SQLAlchemyAsyncConfig(
    connection_string=build_connection_string(),
    before_send_handler="autocommit",
    session_config=session_config,
    # Ensure Advanced Alchemy sees all imported models
    metadata=app_models.metadata,
    # Advanced Alchemy manages schema migrations
    create_all=False,
)
