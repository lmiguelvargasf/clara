import asyncio
import base64
import logging
from types import SimpleNamespace

import pytest
from litestar.connection import WebSocket
from litestar.exceptions import WebSocketDisconnect
from sqlalchemy import func, select

from backend.apps.addresses.models import AddressModel
from backend.apps.onboarding.controllers import (
    DISCONNECT_EXCEPTIONS,
    INITIAL_CUSTOMER_GREETING,
    OnboardingController,
)
from backend.apps.onboarding.gemini_live import GeminiLiveGateway
from backend.apps.users.services import UserService
from backend.config.base import settings

pytestmark = pytest.mark.integration


class _FakeGeminiTransport:
    async def send(self, payload) -> None:
        return None


class _FakeGeminiSession:
    def __init__(self) -> None:
        self._queue: asyncio.Queue[SimpleNamespace | None] = asyncio.Queue()
        self._ws = _FakeGeminiTransport()
        self.realtime_input_calls: list[dict[str, object]] = []

    async def send(
        self,
        *,
        end_of_turn: bool = False,
        **kwargs: object,
    ) -> None:
        payload = kwargs.get("input")
        if isinstance(payload, str) and payload.strip():
            if "Start the customer account creation conversation now" in payload:
                return
            await self._queue.put(
                SimpleNamespace(
                    text=f"Echo: {payload}",
                    data=None,
                    tool_call=None,
                    server_content=None,
                )
            )

    async def send_realtime_input(self, **kwargs) -> None:
        self.realtime_input_calls.append(dict(kwargs))
        if kwargs.get("audio_stream_end"):
            await self._queue.put(
                SimpleNamespace(
                    text="Voice input received.",
                    data=None,
                    tool_call=None,
                    server_content=None,
                )
            )

    async def receive(self):
        while True:
            item = await self._queue.get()
            if item is None:
                return
            yield item

    async def close(self) -> None:
        await self._queue.put(None)


class _FakeGeminiConnectContext:
    def __init__(self, session: _FakeGeminiSession) -> None:
        self._session = session

    async def __aenter__(self) -> _FakeGeminiSession:
        return self._session

    async def __aexit__(self, exc_type, exc, tb) -> bool:
        await self._session.close()
        return False


class _DuplicateEmailToolCallSession(_FakeGeminiSession):
    async def send(
        self,
        *,
        end_of_turn: bool = False,
        **kwargs: object,
    ) -> None:
        payload = kwargs.get("input")
        if not isinstance(payload, str):
            return
        if "duplicate profile" not in payload.lower():
            return
        await self._queue.put(
            SimpleNamespace(
                text=None,
                data=None,
                tool_call=SimpleNamespace(
                    function_calls=[
                        SimpleNamespace(
                            id="call-update",
                            name="update_profile",
                            args={
                                "first_name": "Existing",
                                "last_name": "User",
                                "email": "duplicate-flow@example.com",
                                "phone": "+15555550131",
                                "address_line1": "400 Duplicate St",
                                "city": "Oakland",
                                "home_details": "Duplex.",
                            },
                        ),
                    ]
                ),
                server_content=None,
            )
        )


class _MinimalProfileToolCallSession(_FakeGeminiSession):
    async def send(
        self,
        *,
        end_of_turn: bool = False,
        **kwargs: object,
    ) -> None:
        payload = kwargs.get("input")
        if not isinstance(payload, str):
            return
        if "create profile" not in payload.lower():
            return
        await self._queue.put(
            SimpleNamespace(
                text=None,
                data=None,
                tool_call=SimpleNamespace(
                    function_calls=[
                        SimpleNamespace(
                            id="call-update-minimal",
                            name="update_profile",
                            args={
                                "first_name": "Tayler",
                                "last_name": "Stone",
                                "email": "minimal-onboarding@example.com",
                                "phone": "+15555550149",
                            },
                        ),
                    ]
                ),
                server_content=None,
            )
        )


class _InterruptedResponseSession(_FakeGeminiSession):
    async def send(
        self,
        *,
        end_of_turn: bool = False,
        **kwargs: object,
    ) -> None:
        payload = kwargs.get("input")
        if not isinstance(payload, str) or "interrupt" not in payload.lower():
            return
        await self._queue.put(
            SimpleNamespace(
                text=None,
                data=None,
                tool_call=None,
                server_content=SimpleNamespace(interrupted=True),
            )
        )


class _GreetingSession(_FakeGeminiSession):
    async def send(
        self,
        *,
        end_of_turn: bool = False,
        **kwargs: object,
    ) -> None:
        payload = kwargs.get("input")
        if not isinstance(payload, str):
            return
        if "Start the customer account creation conversation now" not in payload:
            return
        await self._queue.put(
            SimpleNamespace(
                text=INITIAL_CUSTOMER_GREETING,
                data=b"\x00\x00",
                tool_call=None,
                server_content=None,
            )
        )


@pytest.mark.asyncio
async def test_onboarding_live_ws_accepts_and_processes_text(
    onboarding_client,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake_session = _FakeGeminiSession()

    def _fake_connect(self: GeminiLiveGateway) -> _FakeGeminiConnectContext:
        return _FakeGeminiConnectContext(fake_session)

    monkeypatch.setattr(GeminiLiveGateway, "connect", _fake_connect)

    with await onboarding_client.websocket_connect("/api/onboarding/live") as ws:
        connected = ws.receive_json()
        assert connected["type"] == "status"
        assert connected["status"] == "connected"

        ws.send_json({"type": "session.start"})
        ready = ws.receive_json()
        assert ready["type"] == "status"
        assert ready["status"] == "ready"

        profile = ws.receive_json()
        assert profile["type"] == "profile.patch"
        assert profile["profile"] == {}

        ws.send_json({"type": "session.keepalive"})
        ws.send_json({"type": "user.text", "text": "Hello Clara"})
        assistant = ws.receive_json()
        assert assistant["type"] == "assistant.text"
        assert assistant["text"] == "Echo: Hello Clara"

        ws.send_json({"type": "session.close"})
        ws.close()


@pytest.mark.asyncio
async def test_onboarding_live_ignores_client_disconnect_during_initial_status_send(
    onboarding_client,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    disconnect_exception = next(
        (
            exception
            for exception in DISCONNECT_EXCEPTIONS
            if exception is not WebSocketDisconnect
        ),
        None,
    )
    if disconnect_exception is None:
        pytest.skip("Uvicorn ClientDisconnected is unavailable in this environment.")

    fake_session = _FakeGeminiSession()

    def _fake_connect(self: GeminiLiveGateway) -> _FakeGeminiConnectContext:
        return _FakeGeminiConnectContext(fake_session)

    monkeypatch.setattr(GeminiLiveGateway, "connect", _fake_connect)

    async def _disconnect_on_send_json(
        self: WebSocket,
        data: object,
        mode: str = "text",
        encoding: str = "utf-8",
        serializer: object | None = None,
    ) -> None:
        _ = (self, data, mode, encoding, serializer)
        raise disconnect_exception

    monkeypatch.setattr(WebSocket, "send_json", _disconnect_on_send_json)

    with (
        caplog.at_level(
            logging.ERROR,
            logger="backend.apps.onboarding.controllers",
        ),
        await onboarding_client.websocket_connect("/api/onboarding/live"),
    ):
        pass

    assert not [
        record
        for record in caplog.records
        if record.name == "backend.apps.onboarding.controllers"
        and record.levelno >= logging.ERROR
    ]


@pytest.mark.asyncio
async def test_onboarding_live_ws_starts_customer_account_creation_with_intro(
    onboarding_client,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake_session = _GreetingSession()

    def _fake_connect(self: GeminiLiveGateway) -> _FakeGeminiConnectContext:
        return _FakeGeminiConnectContext(fake_session)

    monkeypatch.setattr(GeminiLiveGateway, "connect", _fake_connect)

    with await onboarding_client.websocket_connect("/api/onboarding/live") as ws:
        ws.receive_json()
        ws.send_json({"type": "session.start"})

        ready = ws.receive_json()
        assert ready["type"] == "status"
        assert ready["status"] == "ready"

        profile = ws.receive_json()
        assert profile == {
            "type": "profile.patch",
            "profile": {},
        }

        ws.send_json({"type": "onboarding.begin"})

        assistant = ws.receive_json()
        assert assistant == {
            "type": "assistant.text",
            "text": INITIAL_CUSTOMER_GREETING,
        }

        assistant_audio = ws.receive_json()
        assert assistant_audio == {
            "type": "assistant.audio.chunk",
            "mime_type": "audio/pcm;rate=24000",
            "data": base64.b64encode(b"\x00\x00").decode("utf-8"),
        }
        ws.close()


@pytest.mark.asyncio
async def test_onboarding_live_ws_marks_audio_stream_end_for_voice_turns(
    onboarding_client,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake_session = _FakeGeminiSession()

    def _fake_connect(self: GeminiLiveGateway) -> _FakeGeminiConnectContext:
        return _FakeGeminiConnectContext(fake_session)

    monkeypatch.setattr(GeminiLiveGateway, "connect", _fake_connect)

    with await onboarding_client.websocket_connect("/api/onboarding/live") as ws:
        ws.receive_json()
        ws.send_json({"type": "session.start"})
        ws.receive_json()
        ws.receive_json()

        ws.send_json({"type": "user.audio.end"})

        assistant = ws.receive_json()
        assert assistant == {
            "type": "assistant.text",
            "text": "Voice input received.",
        }
        assert fake_session.realtime_input_calls[-1] == {"audio_stream_end": True}
        ws.close()


@pytest.mark.asyncio
async def test_onboarding_live_ws_session_start_restores_profile_state(
    onboarding_client,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake_session = _FakeGeminiSession()

    def _fake_connect(self: GeminiLiveGateway) -> _FakeGeminiConnectContext:
        return _FakeGeminiConnectContext(fake_session)

    monkeypatch.setattr(GeminiLiveGateway, "connect", _fake_connect)

    with await onboarding_client.websocket_connect("/api/onboarding/live") as ws:
        ws.receive_json()

        ws.send_json(
            {
                "type": "session.start",
                "profile": {
                    "first_name": "Jane",
                    "last_name": "Doe",
                    "email": "jane@example.com",
                    "phone": "+15555550123",
                },
            }
        )
        ready = ws.receive_json()
        assert ready["type"] == "status"
        assert ready["status"] == "ready"

        profile = ws.receive_json()
        assert profile["type"] == "profile.patch"
        assert profile["profile"] == {
            "first_name": "Jane",
            "last_name": "Doe",
            "email": "jane@example.com",
            "phone": "+15555550123",
        }
        ws.close()


@pytest.mark.asyncio
async def test_onboarding_live_ws_forwards_gemini_interruptions(
    onboarding_client,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake_session = _InterruptedResponseSession()

    def _fake_connect(self: GeminiLiveGateway) -> _FakeGeminiConnectContext:
        return _FakeGeminiConnectContext(fake_session)

    monkeypatch.setattr(GeminiLiveGateway, "connect", _fake_connect)

    with await onboarding_client.websocket_connect("/api/onboarding/live") as ws:
        ws.receive_json()
        ws.send_json({"type": "session.start"})
        ws.receive_json()
        ws.receive_json()

        ws.send_json({"type": "user.text", "text": "interrupt me"})

        interrupted = ws.receive_json()
        assert interrupted == {"type": "assistant.interrupted"}
        ws.close()


@pytest.mark.asyncio
async def test_onboarding_live_ws_missing_gemini_key_returns_error(
    onboarding_client,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "gemini_api_key", None)
    with await onboarding_client.websocket_connect("/api/onboarding/live") as ws:
        error_message = ws.receive_json()
        assert error_message["type"] == "account.error"
        assert "GEMINI_API_KEY" in error_message["detail"]
        ws.close()


@pytest.mark.asyncio
async def test_onboarding_live_ws_unexpected_error_returns_generic_account_error(
    onboarding_client,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake_session = _FakeGeminiSession()

    def _fake_connect(self: GeminiLiveGateway) -> _FakeGeminiConnectContext:
        return _FakeGeminiConnectContext(fake_session)

    async def _raise_unexpected(*_: object, **__: object) -> bool:
        raise RuntimeError

    monkeypatch.setattr(GeminiLiveGateway, "connect", _fake_connect)
    monkeypatch.setattr(
        OnboardingController,
        "_handle_client_message",
        _raise_unexpected,
    )

    with await onboarding_client.websocket_connect("/api/onboarding/live") as ws:
        connected = ws.receive_json()
        assert connected["type"] == "status"
        assert connected["status"] == "connected"

        ws.send_json({"type": "session.start"})
        account_error = ws.receive_json()
        assert account_error == {
            "type": "account.error",
            "detail": "Unexpected onboarding service error. Please try again.",
        }
        ws.close()


@pytest.mark.asyncio
async def test_onboarding_live_ws_requires_password_confirmation(
    onboarding_client,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake_session = _FakeGeminiSession()

    def _fake_connect(self: GeminiLiveGateway) -> _FakeGeminiConnectContext:
        return _FakeGeminiConnectContext(fake_session)

    monkeypatch.setattr(GeminiLiveGateway, "connect", _fake_connect)

    with await onboarding_client.websocket_connect("/api/onboarding/live") as ws:
        ws.receive_json()
        ws.send_json({"type": "session.start"})
        ws.receive_json()
        ws.receive_json()
        ws.send_json({"type": "submit.account", "password": "Password123!"})

        account_error = ws.receive_json()
        assert account_error == {
            "type": "account.error",
            "detail": (
                "Password confirmation is required before creating the account."
            ),
        }
        ws.close()


@pytest.mark.asyncio
async def test_onboarding_live_ws_rejects_short_password(
    onboarding_client,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake_session = _FakeGeminiSession()

    def _fake_connect(self: GeminiLiveGateway) -> _FakeGeminiConnectContext:
        return _FakeGeminiConnectContext(fake_session)

    monkeypatch.setattr(GeminiLiveGateway, "connect", _fake_connect)

    with await onboarding_client.websocket_connect("/api/onboarding/live") as ws:
        ws.receive_json()
        ws.send_json({"type": "session.start"})
        ws.receive_json()
        ws.receive_json()
        ws.send_json(
            {
                "type": "submit.account",
                "password": "short",
                "password_confirmation": "short",
            }
        )

        account_error = ws.receive_json()
        assert account_error == {
            "type": "account.error",
            "detail": "Password must be at least 8 characters.",
        }
        ws.close()


@pytest.mark.asyncio
async def test_onboarding_live_ws_duplicate_email_returns_error_and_no_new_address(
    onboarding_client,
    db_sessionmaker,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake_session = _DuplicateEmailToolCallSession()

    def _fake_connect(self: GeminiLiveGateway) -> _FakeGeminiConnectContext:
        return _FakeGeminiConnectContext(fake_session)

    monkeypatch.setattr(GeminiLiveGateway, "connect", _fake_connect)

    async with db_sessionmaker() as session:
        users_service = UserService(session)
        await users_service.create_customer_account_with_home_address(
            db_session=session,
            email="duplicate-flow@example.com",
            password="SecurePassword123!",
            first_name="Existing",
            last_name="User",
            phone_number="+15555550130",
            address_line1="300 Existing St",
            city="Oakland",
            home_details="Single home.",
        )

    async with db_sessionmaker() as session:
        address_count_before = await session.scalar(
            select(func.count()).select_from(AddressModel)
        )

    with await onboarding_client.websocket_connect("/api/onboarding/live") as ws:
        ws.receive_json()
        ws.send_json({"type": "session.start"})
        ws.receive_json()
        ws.receive_json()
        ws.send_json({"type": "user.text", "text": "Duplicate profile"})

        profile_patch = ws.receive_json()
        assert profile_patch["type"] == "profile.patch"
        assert profile_patch["profile"]["email"] == "duplicate-flow@example.com"

        ws.send_json(
            {
                "type": "submit.account",
                "password": "Password123!",
                "password_confirmation": "Password123!",
            }
        )

        status_message = ws.receive_json()
        assert status_message["type"] == "status"
        assert status_message["status"] == "submit.received"

        account_error = ws.receive_json()
        assert account_error == {
            "type": "account.error",
            "detail": "User already exists.",
        }
        ws.close()

    async with db_sessionmaker() as session:
        address_count_after = await session.scalar(
            select(func.count()).select_from(AddressModel)
        )
        assert address_count_after == address_count_before


@pytest.mark.asyncio
async def test_onboarding_live_ws_creates_customer_with_minimum_profile(
    onboarding_client,
    db_sessionmaker,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake_session = _MinimalProfileToolCallSession()

    def _fake_connect(self: GeminiLiveGateway) -> _FakeGeminiConnectContext:
        return _FakeGeminiConnectContext(fake_session)

    monkeypatch.setattr(GeminiLiveGateway, "connect", _fake_connect)

    async with db_sessionmaker() as session:
        address_count_before = await session.scalar(
            select(func.count()).select_from(AddressModel)
        )

    with await onboarding_client.websocket_connect("/api/onboarding/live") as ws:
        ws.receive_json()
        ws.send_json({"type": "session.start"})
        ws.receive_json()
        ws.receive_json()
        ws.send_json({"type": "user.text", "text": "Create profile"})

        profile_patch = ws.receive_json()
        assert profile_patch["type"] == "profile.patch"
        assert profile_patch["profile"] == {
            "first_name": "Tayler",
            "last_name": "Stone",
            "email": "minimal-onboarding@example.com",
            "phone": "+15555550149",
        }

        ws.send_json(
            {
                "type": "submit.account",
                "password": "Password123!",
                "password_confirmation": "Password123!",
                "profile": {
                    "first_name": "Taylor",
                    "phone": "+15555550150",
                },
            }
        )

        manual_patch = ws.receive_json()
        assert manual_patch == {
            "type": "profile.patch",
            "profile": {
                "first_name": "Taylor",
                "phone": "+15555550150",
            },
        }

        status_message = ws.receive_json()
        assert status_message["type"] == "status"
        assert status_message["status"] == "submit.received"

        created = ws.receive_json()
        assert created["type"] == "account.created"
        assert created["user"]["email"] == "minimal-onboarding@example.com"
        assert created["user"]["first_name"] == "Taylor"
        ws.close()

    async with db_sessionmaker() as session:
        address_count_after = await session.scalar(
            select(func.count()).select_from(AddressModel)
        )
        assert address_count_after == address_count_before
