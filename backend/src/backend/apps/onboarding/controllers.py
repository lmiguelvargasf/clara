import asyncio
import base64
import binascii
import json
import logging
from collections.abc import Mapping
from contextlib import suppress
from typing import cast

from litestar import Controller, websocket
from litestar.connection import WebSocket
from litestar.exceptions import WebSocketDisconnect
from sqlalchemy.ext.asyncio import AsyncSession

from backend.apps.onboarding.gemini_live import (
    GeminiLiveConfigurationError,
    GeminiLiveDependencyError,
    GeminiLiveGateway,
    GeminiLiveSession,
)
from backend.apps.onboarding.schemas import (
    ClientMessage,
    OnboardingProtocolError,
    ServerMessage,
    build_account_error_message,
    build_status_message,
    parse_client_message,
)
from backend.apps.onboarding.services import (
    OnboardingSessionError,
    OnboardingSessionState,
)
from backend.apps.users.services import UserService

UvicornClientDisconnected: type[BaseException] | None
try:
    from uvicorn.protocols.utils import (
        ClientDisconnected as _UvicornClientDisconnected,
    )
except ImportError:
    UvicornClientDisconnected = None
else:
    UvicornClientDisconnected = _UvicornClientDisconnected

logger = logging.getLogger(__name__)

DISCONNECT_EXCEPTIONS: tuple[type[BaseException], ...] = (WebSocketDisconnect,)
if UvicornClientDisconnected is not None:
    DISCONNECT_EXCEPTIONS = (WebSocketDisconnect, UvicornClientDisconnected)

INITIAL_CUSTOMER_GREETING = (
    "Hi, my name is Clara, let's create your account. What's your first name?"
)


class OnboardingController(Controller):
    path = "/api/onboarding"

    @staticmethod
    def _build_session_opening_prompt(
        onboarding: OnboardingSessionState,
    ) -> str | None:
        if onboarding.profile.get("first_name"):
            return None
        return (
            "Start the customer account creation conversation now. "
            f'Say exactly: "{INITIAL_CUSTOMER_GREETING}" '
            "Do not add anything before or after that sentence."
        )

    @websocket(path="/live")
    async def live(
        self,
        socket: WebSocket,
        db_session: AsyncSession,
    ) -> None:
        await socket.accept()
        gateway = GeminiLiveGateway()
        onboarding = OnboardingSessionState()
        users_service = UserService(db_session)

        try:
            async with gateway.connect() as gemini_session:
                await socket.send_json(build_status_message(status="connected"))
                consumer_task = asyncio.create_task(
                    self._consume_gemini_messages(
                        socket=socket,
                        gemini_session=gemini_session,
                        gateway=gateway,
                        onboarding=onboarding,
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
                        except OnboardingProtocolError as exc:
                            await socket.send_json(
                                build_account_error_message(exc.detail)
                            )
                            continue
                        should_continue = await self._handle_client_message(
                            socket=socket,
                            message=message,
                            gemini_session=gemini_session,
                            onboarding=onboarding,
                            db_session=db_session,
                            users_service=users_service,
                        )
                        if not should_continue:
                            await socket.close()
                            break
                finally:
                    consumer_task.cancel()
                    with suppress(asyncio.CancelledError):
                        await consumer_task
        except DISCONNECT_EXCEPTIONS:
            return
        except GeminiLiveConfigurationError as exc:
            with suppress(*DISCONNECT_EXCEPTIONS):
                await socket.send_json(build_account_error_message(str(exc)))
                await socket.close(code=1011)
        except GeminiLiveDependencyError as exc:
            with suppress(*DISCONNECT_EXCEPTIONS):
                await socket.send_json(build_account_error_message(str(exc)))
                await socket.close(code=1011)
        except Exception:
            logger.exception("Unexpected onboarding websocket error.")
            with suppress(*DISCONNECT_EXCEPTIONS):
                await socket.send_json(
                    build_account_error_message(
                        "Unexpected onboarding service error. Please try again."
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

    @staticmethod
    def _as_confirmed(value: object) -> bool:
        if isinstance(value, bool):
            return value
        if isinstance(value, str):
            return value.strip().lower() == "true"
        return False

    async def _handle_client_message(
        self,
        *,
        socket: WebSocket,
        message: ClientMessage,
        gemini_session: GeminiLiveSession,
        onboarding: OnboardingSessionState,
        db_session: AsyncSession,
        users_service: UserService,
    ) -> bool:
        message_type = message["type"]
        if message_type == "session.start":
            profile_patch = message.get("profile")
            if isinstance(profile_patch, Mapping):
                onboarding.merge_profile_patch(profile_patch)
            await socket.send_json(build_status_message(status="ready"))
            await socket.send_json(
                {
                    "type": "profile.patch",
                    "profile": onboarding.profile,
                }
            )
            return True

        if message_type == "onboarding.begin":
            opening_prompt = self._build_session_opening_prompt(onboarding)
            if opening_prompt is not None:
                await gemini_session.send(input=opening_prompt, end_of_turn=True)
            return True

        if message_type == "session.keepalive":
            return True

        if message_type == "session.close":
            return False

        if message_type == "user.text":
            text = message.get("text", "").strip()
            if not text:
                await socket.send_json(
                    build_account_error_message("Text input cannot be empty.")
                )
                return True
            await gemini_session.send(input=text, end_of_turn=True)
            return True

        if message_type == "user.audio.chunk":
            audio_base64 = message.get("data", "")
            if not audio_base64:
                await socket.send_json(
                    build_account_error_message("Audio data chunk is required.")
                )
                return True
            try:
                audio_bytes = base64.b64decode(audio_base64, validate=True)
            except binascii.Error:
                await socket.send_json(
                    build_account_error_message("Audio payload must be valid base64.")
                )
                return True
            mime_type = message.get("mime_type", "audio/pcm;rate=16000")
            await gemini_session.send_realtime_input(
                audio={"data": audio_bytes, "mime_type": mime_type}
            )
            return True

        if message_type == "user.audio.end":
            await gemini_session.send_realtime_input(audio_stream_end=True)
            return True

        if message_type == "submit.account":
            profile_patch = message.get("profile")
            if isinstance(profile_patch, Mapping):
                merged_profile = onboarding.merge_profile_patch(profile_patch)
                if merged_profile:
                    await socket.send_json(
                        {
                            "type": "profile.patch",
                            "profile": merged_profile,
                        }
                    )
            password = message.get("password", "")
            password_confirmation = message.get("password_confirmation", "")
            try:
                onboarding.set_pending_password(
                    password=password,
                    password_confirmation=password_confirmation,
                )
            except OnboardingSessionError as exc:
                await socket.send_json(build_account_error_message(str(exc)))
                return True
            await socket.send_json(build_status_message(status="submit.received"))
            try:
                account = await onboarding.create_customer_account(
                    db_session=db_session,
                    users_service=users_service,
                )
            except OnboardingSessionError as exc:
                await socket.send_json(build_account_error_message(str(exc)))
                return True
            created_message: ServerMessage = {
                "type": "account.created",
                "token": account.token,
                "user": account.user,
            }
            await socket.send_json(created_message)
            return True

        await socket.send_json(
            build_account_error_message(f"Unsupported message type: {message_type}.")
        )
        return True

    async def _consume_gemini_messages(
        self,
        *,
        socket: WebSocket,
        gemini_session: GeminiLiveSession,
        gateway: GeminiLiveGateway,
        onboarding: OnboardingSessionState,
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
                        onboarding=onboarding,
                    )
                    if responses:
                        await gateway.send_tool_responses(
                            session=gemini_session,
                            responses=responses,
                        )
                if not received_any:
                    break
        except DISCONNECT_EXCEPTIONS:
            return

    async def _handle_tool_calls(
        self,
        *,
        socket: WebSocket,
        server_message: object,
        onboarding: OnboardingSessionState,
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

            if function_name == "update_profile":
                profile_patch = onboarding.merge_profile_patch(function_args)
                if profile_patch:
                    await socket.send_json(
                        {
                            "type": "profile.patch",
                            "profile": profile_patch,
                        }
                    )
                responses.append(
                    {
                        "id": function_id,
                        "name": function_name,
                        "response": {"ok": True, "profile": profile_patch},
                    }
                )
                continue

            if function_name == "create_customer_account":
                _ = self._as_confirmed(function_args.get("confirmed", False))
                responses.append(
                    {
                        "id": function_id,
                        "name": function_name,
                        "response": {
                            "ok": False,
                            "error": (
                                "Account creation is handled by submit.account after "
                                "the user types and confirms password in the secure "
                                "form."
                            ),
                        },
                    }
                )
                continue

            error_detail = f"Unsupported tool call: {function_name!r}."
            responses.append(
                {
                    "id": function_id,
                    "name": function_name,
                    "response": {"ok": False, "error": error_detail},
                }
            )
        return responses
