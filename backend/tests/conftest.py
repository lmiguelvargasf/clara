from collections.abc import AsyncIterator

import pytest
import pytest_asyncio
from litestar import Litestar
from litestar.testing import AsyncTestClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from backend.application import create_app
from backend.apps.users.services import UserService


class DevelopmentDatabaseError(RuntimeError):
    def __init__(self) -> None:
        super().__init__("Refusing to run tests against the development database.")


class InvalidTestDatabaseNameError(RuntimeError):
    def __init__(self, db_name: str) -> None:
        super().__init__(f"Unsafe test database name generated: {db_name}")


def _validate_test_db_name(db_name: str) -> str:
    if not db_name.replace("_", "").isalnum():
        raise InvalidTestDatabaseNameError(db_name)
    return db_name


def _test_db_name_for_worker(base_name: str, worker_id: str) -> str:
    safe_worker = worker_id.replace("-", "_")
    return _validate_test_db_name(f"{base_name}_{safe_worker}")


def _base_test_db_name(main_db_name: str) -> str:
    return _validate_test_db_name(f"{main_db_name}_test")


@pytest.fixture(scope="session")
def test_db_name(worker_id: str) -> str:
    from backend.config.base import settings

    base_test_db_name = _base_test_db_name(settings.postgres_db)
    if base_test_db_name == settings.postgres_db:
        raise DevelopmentDatabaseError
    return _test_db_name_for_worker(base_test_db_name, worker_id)


@pytest_asyncio.fixture(scope="session", loop_scope="session")
async def worker_test_database(test_db_name: str) -> AsyncIterator[str]:
    from backend.config.alchemy import build_connection_string
    from backend.config.base import settings

    admin_engine = create_async_engine(
        build_connection_string(db_name=settings.postgres_db),
        pool_pre_ping=True,
        isolation_level="AUTOCOMMIT",
    )

    async with admin_engine.connect() as conn:
        exists = await conn.scalar(
            text("SELECT 1 FROM pg_database WHERE datname = :db_name"),
            {"db_name": test_db_name},
        )
        if not exists:
            await conn.execute(text(f'CREATE DATABASE "{test_db_name}"'))

    test_db_admin_engine = create_async_engine(
        build_connection_string(db_name=test_db_name),
        pool_pre_ping=True,
        isolation_level="AUTOCOMMIT",
    )
    async with test_db_admin_engine.connect() as conn:
        await conn.execute(text("CREATE EXTENSION IF NOT EXISTS postgis"))

    try:
        yield test_db_name
    finally:
        await test_db_admin_engine.dispose()
        async with admin_engine.connect() as conn:
            await conn.execute(
                text(
                    """
                    SELECT pg_terminate_backend(pid)
                    FROM pg_stat_activity
                    WHERE datname = :db_name
                      AND pid <> pg_backend_pid()
                    """
                ),
                {"db_name": test_db_name},
            )
            await conn.execute(text(f'DROP DATABASE IF EXISTS "{test_db_name}"'))
        await admin_engine.dispose()


@pytest.fixture
async def db_engine(worker_test_database: str) -> AsyncIterator[AsyncEngine]:
    from backend.config.alchemy import build_connection_string

    engine = create_async_engine(
        build_connection_string(db_name=worker_test_database),
        pool_pre_ping=True,
    )
    try:
        yield engine
    finally:
        await engine.dispose()


@pytest.fixture
async def db_schema(db_engine: AsyncEngine) -> AsyncIterator[None]:
    from backend.apps import models as app_models

    async with db_engine.begin() as conn:
        await conn.run_sync(app_models.metadata.drop_all)
        await conn.run_sync(app_models.metadata.create_all)
    try:
        yield
    finally:
        async with db_engine.begin() as conn:
            await conn.run_sync(app_models.metadata.drop_all)


@pytest.fixture
async def db_sessionmaker(db_engine: AsyncEngine, db_schema: None):
    return async_sessionmaker(db_engine, expire_on_commit=False)


@pytest.fixture
async def db_session(db_sessionmaker: async_sessionmaker[AsyncSession]):
    async with db_sessionmaker() as session:
        try:
            yield session
        finally:
            await session.rollback()


@pytest.fixture
def db_session_mock(mocker) -> AsyncSession:
    session = mocker.Mock(spec=AsyncSession)
    session.scalar = mocker.AsyncMock()
    session.flush = mocker.AsyncMock()
    session.add = mocker.Mock()
    session.commit = mocker.AsyncMock()
    session.rollback = mocker.AsyncMock()
    return session


@pytest.fixture
def user_service_mock(mocker) -> UserService:
    service = mocker.Mock()
    service.get = mocker.AsyncMock()
    service.get_one_or_none = mocker.AsyncMock()
    service.create = mocker.AsyncMock()
    service.create_user_account = mocker.AsyncMock()
    service.create_customer_account = mocker.AsyncMock()
    service.create_cleaner_account = mocker.AsyncMock()
    service.create_admin_account = mocker.AsyncMock()
    service.authenticate_for_login = mocker.AsyncMock()
    service.apply_user_updates = mocker.AsyncMock()
    service.soft_delete_user = mocker.AsyncMock()
    service.get_authenticated_user = mocker.AsyncMock()
    return service


@pytest.fixture
async def test_client() -> AsyncIterator[AsyncTestClient[Litestar]]:
    test_app = create_app(
        use_sqlalchemy_plugin=False,
        enable_admin=False,
    )

    async with AsyncTestClient(app=test_app) as client:
        yield client
