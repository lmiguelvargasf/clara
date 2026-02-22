from urllib.parse import quote_plus

import pytest

from backend.config import alchemy


@pytest.fixture
def postgres_settings(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(alchemy.settings, "postgres_db", "clara")
    monkeypatch.setattr(alchemy.settings, "postgres_user", "clara_user")
    monkeypatch.setattr(alchemy.settings, "postgres_password", "secret")
    monkeypatch.setattr(alchemy.settings, "postgres_host", "localhost")
    monkeypatch.setattr(alchemy.settings, "postgres_port", 5432)


def test_build_connection_string_uses_tcp_host_by_default(
    postgres_settings: None,
) -> None:
    assert alchemy.build_connection_string() == (
        "postgresql+asyncpg://clara_user:secret@localhost:5432/clara"
    )


def test_build_connection_string_supports_unix_socket_host(
    postgres_settings: None,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    socket_host = "/cloudsql/example-project:us-central1:clara-prod"
    monkeypatch.setattr(alchemy.settings, "postgres_host", socket_host)

    assert alchemy.build_connection_string() == (
        "postgresql+asyncpg://"
        "clara_user:secret@/clara"
        f"?host={quote_plus(socket_host)}&port=5432"
    )
