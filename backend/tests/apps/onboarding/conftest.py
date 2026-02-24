from collections.abc import AsyncIterator

import pytest_asyncio
from advanced_alchemy.extensions.litestar import SQLAlchemyAsyncConfig
from litestar import Litestar
from litestar.testing import AsyncTestClient

from backend.application import create_app
from backend.apps import models as app_models
from backend.config.alchemy import build_connection_string, session_config


@pytest_asyncio.fixture
async def onboarding_client(
    db_schema: None,
    test_db_name: str,
) -> AsyncIterator[AsyncTestClient[Litestar]]:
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
