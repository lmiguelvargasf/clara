import asyncio
import base64
import binascii
import json
import logging
from collections.abc import Mapping, Sequence
from contextlib import suppress
from dataclasses import asdict
from decimal import Decimal
from typing import cast

from litestar import Controller, websocket
from litestar.connection import WebSocket
from litestar.exceptions import NotAuthorizedException, WebSocketDisconnect
from sqlalchemy.ext.asyncio import AsyncSession

from backend.apps.bookings.gemini_live import (
    BookingGeminiLiveConfigurationError,
    BookingGeminiLiveDependencyError,
    BookingGeminiLiveGateway,
    BookingGeminiLiveSession,
)
from backend.apps.bookings.live_schemas import (
    BookingAssistantProtocolError,
    BookingAssistantRecommendationPayload,
    ClientMessage,
    build_assistant_error_message,
    build_status_message,
    parse_client_message,
)
from backend.apps.bookings.live_state import BookingAssistantSessionState
from backend.apps.bookings.services import (
    BookingRecommendation,
    BookingService,
    BookingValidationError,
)
from backend.auth.jwt import (
    BOOKING_ASSISTANT_SUBPROTOCOL,
    authenticate_connection,
    select_requested_connection_subprotocol,
)

logger = logging.getLogger(__name__)


class BookingAssistantController(Controller):
    path = "/api/bookings"

    @websocket(path="/live")
    async def live(
        self,
        socket: WebSocket,
        db_session: AsyncSession,
    ) -> None:
        try:
            await authenticate_connection(socket)
        except NotAuthorizedException:
            await socket.close(code=4401)
            return

        await socket.accept(
            subprotocols=select_requested_connection_subprotocol(
                socket,
                expected_subprotocol=BOOKING_ASSISTANT_SUBPROTOCOL,
            )
        )
        gateway = BookingGeminiLiveGateway()
        state = BookingAssistantSessionState()
        booking_service = BookingService(db_session)

        try:
            async with gateway.connect() as gemini_session:
                await socket.send_json(build_status_message(status="connected"))
                consumer_task = asyncio.create_task(
                    self._consume_gemini_messages(
                        socket=socket,
                        gemini_session=gemini_session,
                        gateway=gateway,
                        state=state,
                        booking_service=booking_service,
                    )
                )
                try:
                    while True:
                        try:
                            payload = await socket.receive_json()
                        except WebSocketDisconnect, json.JSONDecodeError, ValueError:
                            break
                        try:
                            message = parse_client_message(payload)
                        except BookingAssistantProtocolError as exc:
                            await socket.send_json(
                                build_assistant_error_message(exc.detail)
                            )
                            continue
                        should_continue = await self._handle_client_message(
                            socket=socket,
                            message=message,
                            gemini_session=gemini_session,
                            state=state,
                            booking_service=booking_service,
                        )
                        if not should_continue:
                            await socket.close()
                            break
                finally:
                    consumer_task.cancel()
                    with suppress(asyncio.CancelledError):
                        await consumer_task
        except WebSocketDisconnect:
            return
        except BookingGeminiLiveConfigurationError as exc:
            with suppress(WebSocketDisconnect):
                await socket.send_json(build_assistant_error_message(str(exc)))
                await socket.close(code=1011)
        except BookingGeminiLiveDependencyError as exc:
            with suppress(WebSocketDisconnect):
                await socket.send_json(build_assistant_error_message(str(exc)))
                await socket.close(code=1011)
        except Exception:
            logger.exception("Unexpected booking assistant websocket error.")
            with suppress(WebSocketDisconnect):
                await socket.send_json(
                    build_assistant_error_message(
                        "Unexpected booking assistant error. Please try again."
                    )
                )
                await socket.close(code=1011)

    @staticmethod
    def _parse_function_args(raw_args: object) -> Mapping[str, object]:
        if isinstance(raw_args, Mapping):
            return cast(Mapping[str, object], raw_args)
        if isinstance(raw_args, str):
            with suppress(json.JSONDecodeError):
                parsed = json.loads(raw_args)
                if isinstance(parsed, Mapping):
                    return cast(Mapping[str, object], parsed)
        return {}

    async def _handle_client_message(
        self,
        *,
        socket: WebSocket,
        message: ClientMessage,
        gemini_session: BookingGeminiLiveSession,
        state: BookingAssistantSessionState,
        booking_service: BookingService,
    ) -> bool:
        message_type = message["type"]
        if message_type == "session.start":
            draft = message.get("draft")
            if isinstance(draft, Mapping):
                state.merge_patch(cast(Mapping[str, object | None], draft))
            await socket.send_json(build_status_message(status="ready"))
            await socket.send_json({"type": "draft.patch", "draft": state.draft})
            return True

        if message_type == "session.keepalive":
            return True

        if message_type == "session.close":
            return False

        if message_type == "draft.patch":
            draft = message.get("draft")
            if isinstance(draft, Mapping):
                changes = state.merge_patch(
                    self._normalize_slot_patch(
                        state=state,
                        patch=cast(Mapping[str, object | None], draft),
                    )
                )
                try:
                    await self._sync_requested_slot_state(
                        socket=socket,
                        state=state,
                        booking_service=booking_service,
                        changes=changes,
                    )
                except BookingValidationError as exc:
                    await socket.send_json(build_assistant_error_message(str(exc)))
            return True

        if message_type == "user.text":
            text = message.get("text", "").strip()
            if not text:
                await socket.send_json(
                    build_assistant_error_message("Text input cannot be empty.")
                )
                return True
            await gemini_session.send(
                input=state.build_context_message(),
                end_of_turn=False,
            )
            await gemini_session.send(input=text, end_of_turn=True)
            return True

        if message_type == "user.audio.chunk":
            audio_base64 = message.get("data", "")
            if not audio_base64:
                await socket.send_json(
                    build_assistant_error_message("Audio data chunk is required.")
                )
                return True
            try:
                audio_bytes = base64.b64decode(audio_base64, validate=True)
            except binascii.Error:
                await socket.send_json(
                    build_assistant_error_message("Audio payload must be valid base64.")
                )
                return True
            mime_type = message.get("mime_type", "audio/pcm;rate=16000")
            await gemini_session.send_realtime_input(
                audio={"data": audio_bytes, "mime_type": mime_type}
            )
            return True

        if message_type == "user.audio.end":
            await gemini_session.send(
                input=state.build_context_message(),
                end_of_turn=False,
            )
            await gemini_session.send_realtime_input(audio_stream_end=True)
            return True

        await socket.send_json(
            build_assistant_error_message(f"Unsupported message type: {message_type}.")
        )
        return True

    async def _consume_gemini_messages(
        self,
        *,
        socket: WebSocket,
        gemini_session: BookingGeminiLiveSession,
        gateway: BookingGeminiLiveGateway,
        state: BookingAssistantSessionState,
        booking_service: BookingService,
    ) -> None:
        try:
            while True:
                received_any = False
                async for server_message in gemini_session.receive():
                    received_any = True
                    server_content = getattr(server_message, "server_content", None)
                    if getattr(server_content, "interrupted", False):
                        await socket.send_json({"type": "assistant.interrupted"})

                    text = getattr(server_message, "text", None)
                    if isinstance(text, str) and text.strip():
                        await socket.send_json({"type": "assistant.text", "text": text})

                    audio_data = getattr(server_message, "data", None)
                    if isinstance(audio_data, (bytes, bytearray)) and audio_data:
                        await socket.send_json(
                            {
                                "type": "assistant.audio.chunk",
                                "mime_type": "audio/pcm;rate=24000",
                                "data": base64.b64encode(bytes(audio_data)).decode(
                                    "utf-8"
                                ),
                            }
                        )

                    responses = await self._handle_tool_calls(
                        socket=socket,
                        server_message=server_message,
                        state=state,
                        booking_service=booking_service,
                    )
                    if responses:
                        await gateway.send_tool_responses(
                            session=gemini_session,
                            responses=responses,
                        )
                if not received_any:
                    break
        except WebSocketDisconnect:
            return

    async def _handle_tool_calls(
        self,
        *,
        socket: WebSocket,
        server_message: object,
        state: BookingAssistantSessionState,
        booking_service: BookingService,
    ) -> list[dict[str, object]]:
        tool_call = getattr(server_message, "tool_call", None)
        function_calls = getattr(tool_call, "function_calls", None)
        if not function_calls:
            return []

        responses: list[dict[str, object]] = []
        for function_call in function_calls:
            function_name = getattr(function_call, "name", "")
            function_id = getattr(function_call, "id", "")
            function_args = self._parse_function_args(
                getattr(function_call, "args", {})
            )

            if function_name == "update_draft":
                changes = state.merge_patch(
                    self._normalize_slot_patch(
                        state=state,
                        patch=function_args,
                    )
                )
                if changes:
                    await socket.send_json({"type": "draft.patch", "draft": changes})
                sync_payload: dict[str, object] | None = None
                try:
                    sync_payload = await self._sync_requested_slot_state(
                        socket=socket,
                        state=state,
                        booking_service=booking_service,
                        changes=changes,
                    )
                except BookingValidationError as exc:
                    await socket.send_json(build_assistant_error_message(str(exc)))
                    responses.append(
                        {
                            "id": function_id,
                            "name": function_name,
                            "response": {"ok": False, "error": str(exc)},
                        }
                    )
                    continue
                responses.append(
                    {
                        "id": function_id,
                        "name": function_name,
                        "response": {
                            "ok": True,
                            "draft": changes,
                            **(sync_payload or {}),
                        },
                    }
                )
                continue

            if function_name == "get_recommendations":
                normalized_function_args = self._normalize_slot_patch(
                    state=state,
                    patch=function_args,
                )
                changes = state.merge_patch(normalized_function_args)
                if changes:
                    await socket.send_json({"type": "draft.patch", "draft": changes})
                missing_schedule_fields = state.missing_schedule_preference_fields()
                if missing_schedule_fields:
                    detail = state.build_schedule_preferences_prompt()
                    await socket.send_json({"type": "assistant.text", "text": detail})
                    responses.append(
                        {
                            "id": function_id,
                            "name": function_name,
                            "response": {
                                "ok": False,
                                "draft": changes,
                                "needs_input": "service_schedule_preferences",
                                "missing_fields": missing_schedule_fields,
                                "message": detail,
                            },
                        }
                    )
                    continue
                try:
                    recommendations = await booking_service.recommend_bookable_cleaners(
                        context=state.as_recommendation_context(
                            normalized_function_args
                        )
                    )
                except BookingValidationError as exc:
                    await socket.send_json(build_assistant_error_message(str(exc)))
                    responses.append(
                        {
                            "id": function_id,
                            "name": function_name,
                            "response": {"ok": False, "error": str(exc)},
                        }
                    )
                    continue
                payload = [
                    cast(
                        BookingAssistantRecommendationPayload,
                        {
                            **asdict(recommendation),
                            "service_date": recommendation.service_date.isoformat(),
                        },
                    )
                    for recommendation in recommendations
                ]
                await socket.send_json(
                    {
                        "type": "recommendations.updated",
                        "recommendations": payload,
                    }
                )
                responses.append(
                    {
                        "id": function_id,
                        "name": function_name,
                        "response": {
                            "ok": True,
                            "recommendations": self._serialize_tool_recommendations(
                                recommendations
                            ),
                        },
                    }
                )
                continue

            if function_name == "get_saved_addresses":
                responses.append(
                    {
                        "id": function_id,
                        "name": function_name,
                        "response": {
                            "ok": True,
                            **state.build_saved_addresses_payload(),
                        },
                    }
                )
                continue

            if function_name == "select_saved_address":
                assignment_id = function_args.get("assignment_id")
                label = function_args.get("label")
                query = function_args.get("query")
                use_default = function_args.get("use_default")
                try:
                    changes, selected_address = state.select_saved_address(
                        assignment_id=(
                            assignment_id
                            if isinstance(assignment_id, int)
                            and not isinstance(assignment_id, bool)
                            else None
                        ),
                        label=label if isinstance(label, str) else None,
                        query=query if isinstance(query, str) else None,
                        use_default=use_default is True,
                    )
                except ValueError as exc:
                    responses.append(
                        {
                            "id": function_id,
                            "name": function_name,
                            "response": {"ok": False, "error": str(exc)},
                        }
                    )
                    continue
                if changes:
                    await socket.send_json({"type": "draft.patch", "draft": changes})
                responses.append(
                    {
                        "id": function_id,
                        "name": function_name,
                        "response": {
                            "ok": True,
                            "draft": changes,
                            "selected_saved_address_id": selected_address[
                                "assignment_id"
                            ],
                            "selected_saved_address": selected_address,
                            "service_address_confirmed": (
                                state.draft.get("service_address_confirmed") is True
                            ),
                        },
                    }
                )
                continue

            if function_name == "request_checkout":
                missing_fields = state.missing_checkout_fields()
                if missing_fields:
                    if missing_fields == ["service_address_confirmation"]:
                        detail = state.build_service_address_confirmation_prompt()
                        await socket.send_json(
                            {"type": "assistant.text", "text": detail}
                        )
                        responses.append(
                            {
                                "id": function_id,
                                "name": function_name,
                                "response": {
                                    "ok": False,
                                    "needs_confirmation": (
                                        "service_address_confirmation"
                                    ),
                                    "message": detail,
                                },
                            }
                        )
                        continue
                    detail = (
                        "Finish the following before checkout: "
                        + ", ".join(missing_fields)
                        + "."
                    )
                    await socket.send_json(build_assistant_error_message(detail))
                    responses.append(
                        {
                            "id": function_id,
                            "name": function_name,
                            "response": {"ok": False, "error": detail},
                        }
                    )
                    continue
                await socket.send_json(
                    {
                        "type": "checkout.requested",
                        "draft": state.build_checkout_patch(),
                    }
                )
                responses.append(
                    {
                        "id": function_id,
                        "name": function_name,
                        "response": {"ok": True},
                    }
                )
                continue

            await socket.send_json(
                build_assistant_error_message(
                    f"Unsupported tool call: {function_name}."
                )
            )
            responses.append(
                {
                    "id": function_id,
                    "name": function_name,
                    "response": {
                        "ok": False,
                        "error": f"Unsupported tool call: {function_name}.",
                    },
                }
            )

        return responses

    @staticmethod
    def _serialize_recommendations(
        recommendations: Sequence[BookingRecommendation],
    ) -> list[BookingAssistantRecommendationPayload]:
        return [
            cast(
                BookingAssistantRecommendationPayload,
                {
                    **asdict(recommendation),
                    "service_date": recommendation.service_date.isoformat(),
                },
            )
            for recommendation in recommendations
        ]

    @staticmethod
    def _serialize_tool_recommendations(
        recommendations: Sequence[BookingRecommendation],
    ) -> list[dict[str, object]]:
        return [
            {
                **asdict(recommendation),
                "service_date": recommendation.service_date.isoformat(),
                "service_weekday": recommendation.service_date.strftime("%A"),
                "total_amount_display": BookingAssistantController._format_currency(
                    amount_cents=recommendation.total_amount_cents,
                    currency=recommendation.currency,
                ),
                "hourly_rate_display": BookingAssistantController._format_currency(
                    amount_cents=recommendation.hourly_rate_cents,
                    currency=recommendation.currency,
                    suffix="/hour",
                ),
            }
            for recommendation in recommendations
        ]

    @staticmethod
    def _format_currency(
        *,
        amount_cents: int,
        currency: str,
        suffix: str = "",
    ) -> str:
        amount = Decimal(amount_cents) / Decimal(100)
        if currency == "USD":
            return f"${amount:.2f}{suffix}"
        return f"{currency} {amount:.2f}{suffix}"

    @staticmethod
    def _has_slot_change(changes: Mapping[str, object | None]) -> bool:
        return any(
            key in changes
            for key in (
                "selected_cleaner_id",
                "service_date",
                "start_hour",
                "end_hour",
            )
        )

    @staticmethod
    def _resolve_current_duration_hours(
        state: BookingAssistantSessionState,
    ) -> int | None:
        draft = state.draft
        start_hour = draft.get("start_hour")
        end_hour = draft.get("end_hour")
        if (
            isinstance(start_hour, int)
            and not isinstance(start_hour, bool)
            and isinstance(end_hour, int)
            and not isinstance(end_hour, bool)
            and end_hour > start_hour
        ):
            return end_hour - start_hour
        estimated_time_minutes = draft.get("estimated_time_minutes")
        if (
            isinstance(estimated_time_minutes, int)
            and not isinstance(estimated_time_minutes, bool)
            and estimated_time_minutes > 0
        ):
            return max(1, (estimated_time_minutes + 59) // 60)
        return None

    @classmethod
    def _normalize_slot_patch(
        cls,
        *,
        state: BookingAssistantSessionState,
        patch: Mapping[str, object | None],
    ) -> Mapping[str, object | None]:
        normalized_patch = dict(patch)
        if "start_hour" in patch and "end_hour" not in patch:
            if patch.get("start_hour") is None:
                normalized_patch["end_hour"] = None
                return normalized_patch
            start_hour = patch.get("start_hour")
            if not isinstance(start_hour, int) or isinstance(start_hour, bool):
                return normalized_patch
            duration_hours = cls._resolve_current_duration_hours(state)
            if duration_hours is None:
                return normalized_patch
            inferred_end_hour = start_hour + duration_hours
            if inferred_end_hour <= 24:
                normalized_patch["end_hour"] = inferred_end_hour
        if (
            "end_hour" in patch
            and "start_hour" not in patch
            and patch.get("end_hour") is None
        ):
            normalized_patch["start_hour"] = None
        return normalized_patch

    async def _sync_requested_slot_state(
        self,
        *,
        socket: WebSocket,
        state: BookingAssistantSessionState,
        booking_service: BookingService,
        changes: Mapping[str, object | None],
    ) -> dict[str, object] | None:
        if not changes or not self._has_slot_change(changes):
            return None

        automatic_draft_adjustments: dict[str, object | None] = {}
        if (
            any(key in changes for key in ("service_date", "start_hour", "end_hour"))
            and "selected_recommendation_label" not in changes
        ):
            cleared_label_changes = state.merge_patch(
                {"selected_recommendation_label": None}
            )
            if cleared_label_changes:
                for key, value in cleared_label_changes.items():
                    automatic_draft_adjustments[key] = value
                await socket.send_json(
                    {"type": "draft.patch", "draft": cleared_label_changes}
                )

        context = state.as_recommendation_context()
        if (
            context.service_date is None
            or context.start_hour is None
            or context.end_hour is None
        ):
            return None

        selected_cleaner_available: bool | None = None
        cleared_selection_changes: Mapping[str, object | None] = {}

        if context.selected_cleaner_id is not None:
            selected_cleaner_available = (
                await booking_service.is_cleaner_available_for_slot(
                    cleaner_id=context.selected_cleaner_id,
                    service_date=context.service_date,
                    start_hour=context.start_hour,
                    end_hour=context.end_hour,
                )
            )
            if not selected_cleaner_available:
                cleared_selection_changes = state.merge_patch(
                    {
                        "selected_cleaner_id": None,
                        "selected_recommendation_label": None,
                    }
                )
                if cleared_selection_changes:
                    for key, value in cleared_selection_changes.items():
                        automatic_draft_adjustments[key] = value
                    await socket.send_json(
                        {"type": "draft.patch", "draft": cleared_selection_changes}
                    )

        recommendations = await booking_service.recommend_bookable_cleaners(
            context=state.as_recommendation_context()
        )
        payload = self._serialize_recommendations(recommendations)
        await socket.send_json(
            {
                "type": "recommendations.updated",
                "recommendations": payload,
            }
        )
        payload_response: dict[str, object] = {
            "requested_slot": {
                "service_date": context.service_date,
                "start_hour": context.start_hour,
                "end_hour": context.end_hour,
            },
            "selected_cleaner_available": selected_cleaner_available,
            "recommendations": self._serialize_tool_recommendations(recommendations),
        }
        if automatic_draft_adjustments:
            payload_response["automatic_draft_adjustments"] = (
                automatic_draft_adjustments
            )
        return payload_response
