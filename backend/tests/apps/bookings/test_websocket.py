import asyncio
import datetime
from types import SimpleNamespace
from typing import cast

import pytest
import pytest_asyncio
from advanced_alchemy.extensions.litestar import SQLAlchemyAsyncConfig
from litestar import Litestar
from litestar.testing import AsyncTestClient

from backend.application import create_app
from backend.apps import models as app_models
from backend.apps.bookings.gemini_live import BookingGeminiLiveGateway
from backend.apps.bookings.services import BookingRecommendation, BookingService
from backend.apps.users.models import UserModel, UserType
from backend.auth.jwt import (
    BOOKING_ASSISTANT_SUBPROTOCOL,
    build_connection_auth_subprotocol,
    jwt_auth,
)
from backend.config.alchemy import build_connection_string, session_config

pytestmark = pytest.mark.integration


def _booking_ws_subprotocols(token: str) -> list[str]:
    return [
        BOOKING_ASSISTANT_SUBPROTOCOL,
        build_connection_auth_subprotocol(token),
    ]


class _FakeBookingGeminiSession:
    def __init__(self) -> None:
        self._queue: asyncio.Queue[SimpleNamespace | None] = asyncio.Queue()
        self.realtime_input_calls: list[dict[str, object]] = []
        self.tool_responses: list[object] = []

    async def send(
        self,
        *,
        end_of_turn: bool = False,
        **kwargs: object,
    ) -> None:
        _ = end_of_turn
        payload = kwargs.get("input")
        if not isinstance(payload, str):
            return
        normalized = payload.strip().lower()
        if normalized == "prefer jordan":
            await self._queue.put(
                SimpleNamespace(
                    text=None,
                    data=None,
                    tool_call=SimpleNamespace(
                        function_calls=[
                            SimpleNamespace(
                                id="call-update",
                                name="update_draft",
                                args={"preferred_cleaner_name": "Jordan"},
                            )
                        ]
                    ),
                    server_content=None,
                )
            )
            return
        if normalized == "recommend matches":
            await self._queue.put(
                SimpleNamespace(
                    text=None,
                    data=None,
                    tool_call=SimpleNamespace(
                        function_calls=[
                            SimpleNamespace(
                                id="call-recommend",
                                name="get_recommendations",
                                args={"notes": "Focus on the kitchen grease."},
                            )
                        ]
                    ),
                    server_content=None,
                )
            )
            return
        if normalized == "checkout please":
            await self._queue.put(
                SimpleNamespace(
                    text=None,
                    data=None,
                    tool_call=SimpleNamespace(
                        function_calls=[
                            SimpleNamespace(
                                id="call-checkout",
                                name="request_checkout",
                                args={},
                            )
                        ]
                    ),
                    server_content=None,
                )
            )
            return
        if normalized == "use my work address":
            await self._queue.put(
                SimpleNamespace(
                    text=None,
                    data=None,
                    tool_call=SimpleNamespace(
                        function_calls=[
                            SimpleNamespace(
                                id="call-saved-addresses",
                                name="get_saved_addresses",
                                args={},
                            )
                        ]
                    ),
                    server_content=None,
                )
            )
            return
        if normalized == "move it to monday 3pm":
            await self._queue.put(
                SimpleNamespace(
                    text=(
                        "I updated the booking to Monday at 3 PM and rechecked "
                        "availability for that time."
                    ),
                    data=None,
                    tool_call=SimpleNamespace(
                        function_calls=[
                            SimpleNamespace(
                                id="call-move-slot",
                                name="update_draft",
                                args={
                                    "service_date": "2026-03-23",
                                    "start_hour": 15,
                                },
                            )
                        ]
                    ),
                    server_content=None,
                )
            )

    async def send_realtime_input(self, **kwargs: object) -> None:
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

    async def send_tool_response(
        self,
        *,
        function_responses: list[dict[str, object]] | dict[str, object],
    ) -> None:
        self.tool_responses.append(function_responses)
        responses = (
            function_responses
            if isinstance(function_responses, list)
            else [function_responses]
        )
        for response in responses:
            if response.get("name") != "get_saved_addresses":
                continue
            payload = response.get("response")
            if not isinstance(payload, dict):
                continue
            payload_mapping = cast("dict[str, object]", payload)
            saved_address_options = payload_mapping.get("saved_address_options")
            if not isinstance(saved_address_options, list):
                continue
            work_address: dict[str, object] | None = None
            for raw_item in saved_address_options:
                if not isinstance(raw_item, dict):
                    continue
                item = cast("dict[str, object]", raw_item)
                label = item.get("label")
                if isinstance(label, str) and label.strip().lower() == "work":
                    work_address = item
                    break
            if work_address is None:
                continue
            assignment_id = work_address.get("assignment_id")
            if not isinstance(assignment_id, int) or isinstance(assignment_id, bool):
                continue
            await self._queue.put(
                SimpleNamespace(
                    text="I found your Work address and can switch the booking to it.",
                    data=None,
                    tool_call=SimpleNamespace(
                        function_calls=[
                            SimpleNamespace(
                                id="call-select-work",
                                name="select_saved_address",
                                args={"assignment_id": assignment_id},
                            )
                        ]
                    ),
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
    def __init__(self, session: _FakeBookingGeminiSession) -> None:
        self._session = session

    async def __aenter__(self) -> _FakeBookingGeminiSession:
        return self._session

    async def __aexit__(self, exc_type, exc, tb) -> bool:
        await self._session.close()
        return False


@pytest_asyncio.fixture
async def booking_client(
    db_schema: None,
    test_db_name: str,
    monkeypatch: pytest.MonkeyPatch,
):
    async def retrieve_user_handler(token, _connection):
        try:
            user_id = int(token.sub)
        except TypeError, ValueError:
            return None
        return UserModel(id=user_id, user_type=UserType.CUSTOMER)

    monkeypatch.setattr(jwt_auth, "retrieve_user_handler", retrieve_user_handler)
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


@pytest.mark.asyncio
async def test_booking_live_ws_emits_draft_patch_recommendations_and_checkout(
    booking_client: AsyncTestClient[Litestar],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake_session = _FakeBookingGeminiSession()

    def _fake_connect(
        self: BookingGeminiLiveGateway,
    ) -> _FakeGeminiConnectContext:
        return _FakeGeminiConnectContext(fake_session)

    async def _fake_recommend(
        self: BookingService,
        *,
        context,
    ) -> list[BookingRecommendation]:
        assert context.preferred_cleaner_name == "Jordan"
        return [
            BookingRecommendation(
                label="best_fit",
                cleaner_id=9,
                cleaner_first_name="Jordan",
                cleaner_last_name="Sparkle",
                average_rating=4.9,
                bio="Deep cleaning specialist.",
                service_date=datetime.date(2026, 3, 21),
                start_hour=10,
                end_hour=13,
                duration_hours=3,
                total_amount_cents=18000,
                hourly_rate_cents=6000,
                currency="USD",
                rationale="Best fit for the requested cleaning details.",
            )
        ]

    async def _fake_is_available(
        self: BookingService,
        *,
        cleaner_id: int,
        service_date: str,
        start_hour: int,
        end_hour: int,
    ) -> bool:
        assert cleaner_id == 9
        assert service_date == "2026-03-21"
        assert start_hour == 10
        assert end_hour == 13
        return True

    monkeypatch.setattr(BookingGeminiLiveGateway, "connect", _fake_connect)
    monkeypatch.setattr(BookingService, "recommend_bookable_cleaners", _fake_recommend)
    monkeypatch.setattr(
        BookingService,
        "is_cleaner_available_for_slot",
        _fake_is_available,
    )
    token = jwt_auth.create_token(identifier="42")

    with await booking_client.websocket_connect(
        "/api/bookings/live",
        subprotocols=_booking_ws_subprotocols(token),
    ) as ws:
        connected = ws.receive_json()
        assert connected == {"type": "status", "status": "connected"}

        ws.send_json({"type": "session.start"})

        ready = ws.receive_json()
        assert ready == {"type": "status", "status": "ready"}

        draft = ws.receive_json()
        assert draft == {"type": "draft.patch", "draft": {}}

        ws.send_json({"type": "user.text", "text": "prefer Jordan"})
        preferred_cleaner_patch = ws.receive_json()
        assert preferred_cleaner_patch == {
            "type": "draft.patch",
            "draft": {"preferred_cleaner_name": "Jordan"},
        }

        ws.send_json({"type": "user.text", "text": "recommend matches"})
        notes_patch = ws.receive_json()
        assert notes_patch == {
            "type": "draft.patch",
            "draft": {"notes": "Focus on the kitchen grease."},
        }
        schedule_prompt = ws.receive_json()
        assert schedule_prompt == {
            "type": "assistant.text",
            "text": (
                "Before I recommend a cleaner, what date and time would you "
                "like for the cleaning? You can share a specific date and "
                "start time or a window like morning or afternoon."
            ),
        }

        ws.send_json({"type": "user.text", "text": "checkout please"})
        checkout_error = ws.receive_json()
        assert checkout_error == {
            "type": "assistant.error",
            "detail": (
                "Finish the following before checkout: cleaner, service_date, "
                "start_hour, end_hour, service_address, "
                "service_address_confirmation."
            ),
        }

        ws.send_json(
            {
                "type": "draft.patch",
                "draft": {
                    "selected_cleaner_id": 9,
                    "service_date": "2026-03-21",
                    "start_hour": 10,
                    "end_hour": 13,
                    "estimated_time_minutes": 150,
                    "has_service_address": True,
                    "saved_address_options": [
                        {
                            "assignment_id": 10,
                            "label": "Home",
                            "summary": "123 Main St\nSan Francisco, CA 94110",
                            "is_default": True,
                            "address_instructions": "Gate code 1234",
                        }
                    ],
                    "selected_saved_address_id": 10,
                    "service_address_confirmed": True,
                    "notes": "Focus on the kitchen grease.",
                },
            }
        )
        post_selection_recommendations = ws.receive_json()
        assert post_selection_recommendations == {
            "type": "recommendations.updated",
            "recommendations": [
                {
                    "label": "best_fit",
                    "cleaner_id": 9,
                    "cleaner_first_name": "Jordan",
                    "cleaner_last_name": "Sparkle",
                    "average_rating": 4.9,
                    "bio": "Deep cleaning specialist.",
                    "service_date": "2026-03-21",
                    "start_hour": 10,
                    "end_hour": 13,
                    "duration_hours": 3,
                    "total_amount_cents": 18000,
                    "hourly_rate_cents": 6000,
                    "currency": "USD",
                    "rationale": "Best fit for the requested cleaning details.",
                }
            ],
        }
        ws.send_json({"type": "user.text", "text": "checkout please"})

        duration_confirmation_error = ws.receive_json()
        assert duration_confirmation_error == {
            "type": "assistant.error",
            "detail": (
                "Finish the following before checkout: estimated_time_confirmation."
            ),
        }

        ws.send_json(
            {
                "type": "draft.patch",
                "draft": {
                    "estimated_time_minutes": 180,
                    "estimated_time_confirmed": True,
                },
            }
        )
        ws.send_json({"type": "user.text", "text": "checkout please"})

        checkout_requested = ws.receive_json()
        assert checkout_requested == {
            "type": "checkout.requested",
            "draft": {
                "selected_cleaner_id": 9,
                "service_date": "2026-03-21",
                "start_hour": 10,
                "end_hour": 13,
                "selected_saved_address_id": 10,
                "estimated_time_confirmed": True,
                "service_address_confirmed": True,
                "notes": "Focus on the kitchen grease.",
            },
        }

        ws.send_json({"type": "session.close"})
        ws.close()

    assert fake_session.tool_responses[1] == [
        {
            "id": "call-recommend",
            "name": "get_recommendations",
            "response": {
                "ok": False,
                "draft": {"notes": "Focus on the kitchen grease."},
                "needs_input": "service_schedule_preferences",
                "missing_fields": ["service_date", "start_hour", "end_hour"],
                "message": (
                    "Before I recommend a cleaner, what date and time would "
                    "you like for the cleaning? You can share a specific date "
                    "and start time or a window like morning or afternoon."
                ),
            },
        }
    ]


@pytest.mark.asyncio
async def test_booking_live_ws_marks_audio_stream_end_for_voice_turns(
    booking_client: AsyncTestClient[Litestar],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake_session = _FakeBookingGeminiSession()

    def _fake_connect(
        self: BookingGeminiLiveGateway,
    ) -> _FakeGeminiConnectContext:
        return _FakeGeminiConnectContext(fake_session)

    monkeypatch.setattr(BookingGeminiLiveGateway, "connect", _fake_connect)
    token = jwt_auth.create_token(identifier="42")

    with await booking_client.websocket_connect(
        "/api/bookings/live",
        subprotocols=_booking_ws_subprotocols(token),
    ) as ws:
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


@pytest.mark.asyncio
async def test_booking_live_ws_can_fetch_saved_addresses_before_switching(
    booking_client: AsyncTestClient[Litestar],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake_session = _FakeBookingGeminiSession()

    def _fake_connect(
        self: BookingGeminiLiveGateway,
    ) -> _FakeGeminiConnectContext:
        return _FakeGeminiConnectContext(fake_session)

    monkeypatch.setattr(BookingGeminiLiveGateway, "connect", _fake_connect)
    token = jwt_auth.create_token(identifier="42")

    with await booking_client.websocket_connect(
        "/api/bookings/live",
        subprotocols=_booking_ws_subprotocols(token),
    ) as ws:
        ws.receive_json()
        ws.send_json(
            {
                "type": "session.start",
                "draft": {
                    "saved_address_options": [
                        {
                            "assignment_id": 10,
                            "label": "Home",
                            "summary": "123 Main St\nSan Francisco, CA 94110",
                            "is_default": True,
                            "address_instructions": "Gate code 1234",
                        },
                        {
                            "assignment_id": 11,
                            "label": "Work",
                            "summary": "456 Market St\nSan Francisco, CA 94104",
                            "is_default": False,
                            "address_instructions": "Front desk will buzz you in.",
                        },
                    ],
                    "selected_saved_address_id": 10,
                    "service_address_confirmed": True,
                },
            }
        )
        ws.receive_json()
        initial_draft = ws.receive_json()
        assert initial_draft == {
            "type": "draft.patch",
            "draft": {
                "saved_address_options": [
                    {
                        "assignment_id": 10,
                        "label": "Home",
                        "summary": "123 Main St\nSan Francisco, CA 94110",
                        "is_default": True,
                        "address_instructions": "Gate code 1234",
                    },
                    {
                        "assignment_id": 11,
                        "label": "Work",
                        "summary": "456 Market St\nSan Francisco, CA 94104",
                        "is_default": False,
                        "address_instructions": "Front desk will buzz you in.",
                    },
                ],
                "selected_saved_address_id": 10,
                "service_address_confirmed": True,
            },
        }

        ws.send_json({"type": "user.text", "text": "use my work address"})

        assistant = ws.receive_json()
        assert assistant == {
            "type": "assistant.text",
            "text": "I found your Work address and can switch the booking to it.",
        }

        switched_draft = ws.receive_json()
        assert switched_draft == {
            "type": "draft.patch",
            "draft": {
                "selected_saved_address_id": 11,
                "service_address_confirmed": False,
            },
        }

        assert fake_session.tool_responses[0] == [
            {
                "id": "call-saved-addresses",
                "name": "get_saved_addresses",
                "response": {
                    "ok": True,
                    "saved_address_options": [
                        {
                            "assignment_id": 10,
                            "label": "Home",
                            "summary": "123 Main St\nSan Francisco, CA 94110",
                            "is_default": True,
                            "address_instructions": "Gate code 1234",
                        },
                        {
                            "assignment_id": 11,
                            "label": "Work",
                            "summary": "456 Market St\nSan Francisco, CA 94104",
                            "is_default": False,
                            "address_instructions": "Front desk will buzz you in.",
                        },
                    ],
                    "default_saved_address_id": 10,
                    "default_saved_address": {
                        "assignment_id": 10,
                        "label": "Home",
                        "summary": "123 Main St\nSan Francisco, CA 94110",
                        "is_default": True,
                        "address_instructions": "Gate code 1234",
                    },
                    "selected_saved_address_id": 10,
                    "selected_saved_address": {
                        "assignment_id": 10,
                        "label": "Home",
                        "summary": "123 Main St\nSan Francisco, CA 94110",
                        "is_default": True,
                        "address_instructions": "Gate code 1234",
                    },
                    "service_address_confirmed": True,
                },
            }
        ]
        assert fake_session.tool_responses[1] == [
            {
                "id": "call-select-work",
                "name": "select_saved_address",
                "response": {
                    "ok": True,
                    "draft": {
                        "selected_saved_address_id": 11,
                        "service_address_confirmed": False,
                    },
                    "selected_saved_address_id": 11,
                    "selected_saved_address": {
                        "assignment_id": 11,
                        "label": "Work",
                        "summary": "456 Market St\nSan Francisco, CA 94104",
                        "is_default": False,
                        "address_instructions": "Front desk will buzz you in.",
                    },
                    "service_address_confirmed": False,
                },
            }
        ]


@pytest.mark.asyncio
async def test_booking_live_ws_requires_customer_date_and_time_before_recommendations(
    booking_client: AsyncTestClient[Litestar],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake_session = _FakeBookingGeminiSession()

    def _fake_connect(
        self: BookingGeminiLiveGateway,
    ) -> _FakeGeminiConnectContext:
        return _FakeGeminiConnectContext(fake_session)

    async def _unexpected_recommend(
        self: BookingService,
        *,
        context,
    ) -> list[BookingRecommendation]:
        _ = context
        raise AssertionError

    monkeypatch.setattr(BookingGeminiLiveGateway, "connect", _fake_connect)
    monkeypatch.setattr(
        BookingService,
        "recommend_bookable_cleaners",
        _unexpected_recommend,
    )
    token = jwt_auth.create_token(identifier="42")

    with await booking_client.websocket_connect(
        "/api/bookings/live",
        subprotocols=_booking_ws_subprotocols(token),
    ) as ws:
        ws.receive_json()
        ws.send_json(
            {
                "type": "session.start",
                "draft": {
                    "estimated_time_minutes": 180,
                    "estimated_time_confirmed": True,
                },
            }
        )
        ws.receive_json()
        ws.receive_json()

        ws.send_json({"type": "user.text", "text": "recommend matches"})

        notes_patch = ws.receive_json()
        assert notes_patch == {
            "type": "draft.patch",
            "draft": {"notes": "Focus on the kitchen grease."},
        }
        assistant = ws.receive_json()
        assert assistant == {
            "type": "assistant.text",
            "text": (
                "Before I recommend a cleaner, what date and time would you "
                "like for the cleaning? You can share a specific date and "
                "start time or a window like morning or afternoon."
            ),
        }

    assert fake_session.tool_responses[0] == [
        {
            "id": "call-recommend",
            "name": "get_recommendations",
            "response": {
                "ok": False,
                "draft": {"notes": "Focus on the kitchen grease."},
                "needs_input": "service_schedule_preferences",
                "missing_fields": ["service_date", "start_hour", "end_hour"],
                "message": (
                    "Before I recommend a cleaner, what date and time would "
                    "you like for the cleaning? You can share a specific date "
                    "and start time or a window like morning or afternoon."
                ),
            },
        }
    ]


@pytest.mark.asyncio
async def test_booking_live_ws_prompts_for_service_address_confirmation_before_checkout(
    booking_client: AsyncTestClient[Litestar],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake_session = _FakeBookingGeminiSession()

    def _fake_connect(
        self: BookingGeminiLiveGateway,
    ) -> _FakeGeminiConnectContext:
        return _FakeGeminiConnectContext(fake_session)

    monkeypatch.setattr(BookingGeminiLiveGateway, "connect", _fake_connect)
    token = jwt_auth.create_token(identifier="42")

    with await booking_client.websocket_connect(
        "/api/bookings/live",
        subprotocols=_booking_ws_subprotocols(token),
    ) as ws:
        ws.receive_json()
        ws.send_json(
            {
                "type": "session.start",
                "draft": {
                    "selected_cleaner_id": 9,
                    "service_date": "2026-03-21",
                    "start_hour": 10,
                    "end_hour": 13,
                    "has_service_address": True,
                    "saved_address_options": [
                        {
                            "assignment_id": 10,
                            "label": "Home",
                            "summary": "123 Main St\nSan Francisco, CA 94110",
                            "is_default": True,
                            "address_instructions": "Gate code 1234",
                        }
                    ],
                    "selected_saved_address_id": 10,
                    "service_address_confirmed": False,
                    "estimated_time_minutes": 180,
                    "estimated_time_confirmed": True,
                    "notes": "Focus on the kitchen grease.",
                },
            }
        )
        ws.receive_json()
        ws.receive_json()

        ws.send_json({"type": "user.text", "text": "checkout please"})

        assistant = ws.receive_json()
        assert assistant == {
            "type": "assistant.text",
            "text": (
                "Before I open checkout, can you confirm we'll use your Home "
                "address at 123 Main St, San Francisco, CA 94110?"
            ),
        }

        assert fake_session.tool_responses[0] == [
            {
                "id": "call-checkout",
                "name": "request_checkout",
                "response": {
                    "ok": False,
                    "needs_confirmation": "service_address_confirmation",
                    "message": (
                        "Before I open checkout, can you confirm we'll use your "
                        "Home address at 123 Main St, San Francisco, CA 94110?"
                    ),
                },
            }
        ]


@pytest.mark.asyncio
async def test_booking_live_ws_uses_selected_saved_address_for_checkout_validation(
    booking_client: AsyncTestClient[Litestar],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake_session = _FakeBookingGeminiSession()

    def _fake_connect(
        self: BookingGeminiLiveGateway,
    ) -> _FakeGeminiConnectContext:
        return _FakeGeminiConnectContext(fake_session)

    monkeypatch.setattr(BookingGeminiLiveGateway, "connect", _fake_connect)
    token = jwt_auth.create_token(identifier="42")

    with await booking_client.websocket_connect(
        "/api/bookings/live",
        subprotocols=_booking_ws_subprotocols(token),
    ) as ws:
        ws.receive_json()
        ws.send_json(
            {
                "type": "session.start",
                "draft": {
                    "selected_cleaner_id": 9,
                    "service_date": "2026-03-21",
                    "start_hour": 10,
                    "end_hour": 13,
                    "saved_address_options": [
                        {
                            "assignment_id": 10,
                            "label": "Home",
                            "summary": "123 Main St\nSan Francisco, CA 94110",
                            "is_default": True,
                            "address_instructions": "Gate code 1234",
                        }
                    ],
                    "selected_saved_address_id": 10,
                    "service_address_confirmed": True,
                    "estimated_time_minutes": 180,
                    "estimated_time_confirmed": True,
                    "notes": "Focus on the kitchen grease.",
                },
            }
        )
        ws.receive_json()
        ws.receive_json()

        ws.send_json({"type": "user.text", "text": "checkout please"})

        checkout_requested = ws.receive_json()
        assert checkout_requested == {
            "type": "checkout.requested",
            "draft": {
                "selected_cleaner_id": 9,
                "service_date": "2026-03-21",
                "start_hour": 10,
                "end_hour": 13,
                "selected_saved_address_id": 10,
                "estimated_time_confirmed": True,
                "service_address_confirmed": True,
                "notes": "Focus on the kitchen grease.",
            },
        }

        assert fake_session.tool_responses[0] == [
            {
                "id": "call-checkout",
                "name": "request_checkout",
                "response": {"ok": True},
            }
        ]


@pytest.mark.asyncio
async def test_booking_live_ws_rechecks_availability_when_time_changes(
    booking_client: AsyncTestClient[Litestar],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake_session = _FakeBookingGeminiSession()

    def _fake_connect(
        self: BookingGeminiLiveGateway,
    ) -> _FakeGeminiConnectContext:
        return _FakeGeminiConnectContext(fake_session)

    async def _fake_is_available(
        self: BookingService,
        *,
        cleaner_id: int,
        service_date: str,
        start_hour: int,
        end_hour: int,
    ) -> bool:
        assert cleaner_id == 9
        assert service_date == "2026-03-23"
        assert start_hour == 15
        assert end_hour == 18
        return False

    async def _fake_recommend(
        self: BookingService,
        *,
        context,
    ) -> list[BookingRecommendation]:
        assert context.selected_cleaner_id is None
        assert context.service_date == "2026-03-23"
        assert context.start_hour == 15
        assert context.end_hour == 18
        return [
            BookingRecommendation(
                label="fastest",
                cleaner_id=12,
                cleaner_first_name="Taylor",
                cleaner_last_name="Swiftclean",
                average_rating=4.7,
                bio="Great for office refreshes and afternoon visits.",
                service_date=datetime.date(2026, 3, 23),
                start_hour=15,
                end_hour=18,
                duration_hours=3,
                total_amount_cents=16500,
                hourly_rate_cents=5500,
                currency="USD",
                rationale="Earliest available visit window.",
            )
        ]

    monkeypatch.setattr(BookingGeminiLiveGateway, "connect", _fake_connect)
    monkeypatch.setattr(
        BookingService,
        "is_cleaner_available_for_slot",
        _fake_is_available,
    )
    monkeypatch.setattr(BookingService, "recommend_bookable_cleaners", _fake_recommend)
    token = jwt_auth.create_token(identifier="42")

    with await booking_client.websocket_connect(
        "/api/bookings/live",
        subprotocols=_booking_ws_subprotocols(token),
    ) as ws:
        ws.receive_json()
        ws.send_json(
            {
                "type": "session.start",
                "draft": {
                    "selected_cleaner_id": 9,
                    "service_date": "2026-03-23",
                    "start_hour": 9,
                    "end_hour": 12,
                    "estimated_time_minutes": 180,
                    "estimated_time_confirmed": True,
                    "has_service_address": True,
                    "saved_address_options": [
                        {
                            "assignment_id": 10,
                            "label": "Home",
                            "summary": "123 Main St\nSan Francisco, CA 94110",
                            "is_default": True,
                            "address_instructions": "Gate code 1234",
                        }
                    ],
                    "selected_saved_address_id": 10,
                    "service_address_confirmed": True,
                    "notes": "Office refresh before a client visit.",
                },
            }
        )
        ws.receive_json()
        ws.receive_json()

        ws.send_json({"type": "user.text", "text": "move it to monday 3pm"})

        assistant = ws.receive_json()
        assert assistant == {
            "type": "assistant.text",
            "text": (
                "I updated the booking to Monday at 3 PM and rechecked "
                "availability for that time."
            ),
        }

        updated_slot_patch = ws.receive_json()
        assert updated_slot_patch == {
            "type": "draft.patch",
            "draft": {
                "start_hour": 15,
                "end_hour": 18,
            },
        }

        cleared_cleaner_patch = ws.receive_json()
        assert cleared_cleaner_patch == {
            "type": "draft.patch",
            "draft": {
                "selected_cleaner_id": None,
            },
        }

        updated_recommendations = ws.receive_json()
        assert updated_recommendations == {
            "type": "recommendations.updated",
            "recommendations": [
                {
                    "label": "fastest",
                    "cleaner_id": 12,
                    "cleaner_first_name": "Taylor",
                    "cleaner_last_name": "Swiftclean",
                    "average_rating": 4.7,
                    "bio": "Great for office refreshes and afternoon visits.",
                    "service_date": "2026-03-23",
                    "start_hour": 15,
                    "end_hour": 18,
                    "duration_hours": 3,
                    "total_amount_cents": 16500,
                    "hourly_rate_cents": 5500,
                    "currency": "USD",
                    "rationale": "Earliest available visit window.",
                }
            ],
        }

        assert fake_session.tool_responses[0] == [
            {
                "id": "call-move-slot",
                "name": "update_draft",
                "response": {
                    "ok": True,
                    "draft": {
                        "start_hour": 15,
                        "end_hour": 18,
                    },
                    "requested_slot": {
                        "service_date": "2026-03-23",
                        "start_hour": 15,
                        "end_hour": 18,
                    },
                    "selected_cleaner_available": False,
                    "recommendations": [
                        {
                            "label": "fastest",
                            "cleaner_id": 12,
                            "cleaner_first_name": "Taylor",
                            "cleaner_last_name": "Swiftclean",
                            "average_rating": 4.7,
                            "bio": "Great for office refreshes and afternoon visits.",
                            "service_date": "2026-03-23",
                            "service_weekday": "Monday",
                            "start_hour": 15,
                            "end_hour": 18,
                            "duration_hours": 3,
                            "total_amount_cents": 16500,
                            "hourly_rate_cents": 5500,
                            "currency": "USD",
                            "total_amount_display": "$165.00",
                            "hourly_rate_display": "$55.00/hour",
                            "rationale": "Earliest available visit window.",
                        }
                    ],
                    "automatic_draft_adjustments": {
                        "selected_cleaner_id": None,
                    },
                },
            }
        ]

        ws.send_json({"type": "session.close"})
        ws.close()
