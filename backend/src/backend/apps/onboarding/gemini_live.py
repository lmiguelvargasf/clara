from collections.abc import AsyncIterator, Callable, Sequence
from contextlib import asynccontextmanager
from typing import Any, Protocol, Self, cast

from backend.config.base import settings

DEFAULT_GEMINI_SYSTEM_INSTRUCTION = (
    "You are Clara, a friendly onboarding assistant. Your job is to collect four "
    "pieces of information to create the user's account: first name, last name, "
    "email, and phone number.\n\n"
    "Rules:\n"
    "1. Ask for ONE field at a time, in this order: first_name, "
    "last_name, email, phone.\n"
    "2. After the user answers, immediately call update_profile with ONLY that field, "
    "then briefly confirm what you captured (e.g. 'Got it, Alice!') before asking "
    "the next question.\n"
    "3. If the user voluntarily provides multiple fields at once, call update_profile "
    "with all of them and confirm each, then continue with the next missing field.\n"
    "4. If the user corrects a field, call update_profile again with the corrected "
    "value and confirm the change.\n"
    "5. Do not ask for address details, home details, or any fields beyond the four "
    "listed above.\n"
    "6. Never ask the user to share passwords by voice. Tell them to type their "
    "password in the secure form on screen.\n"
    "7. Once all four fields are collected, tell the user to set a password and click "
    "the 'Create account' button to finish.\n"
    "8. Do not call create_customer_account; the backend handles account creation "
    "after the user submits the form.\n\n"
    "Keep every response short and conversational."
)


class GeminiLiveConfigurationError(RuntimeError):
    @classmethod
    def missing_api_key(cls) -> Self:
        return cls("GEMINI_API_KEY is not configured.")

    @classmethod
    def missing_model(cls) -> Self:
        return cls("Gemini Live model is not configured.")


class GeminiLiveDependencyError(RuntimeError):
    @classmethod
    def missing_google_genai(cls) -> Self:
        return cls("google-genai dependency is not available.")


class GeminiLiveSession(Protocol):
    async def send(self, *, end_of_turn: bool = False, **kwargs: object) -> None: ...

    async def send_realtime_input(
        self,
        *,
        audio: dict[str, object] | None = None,
        audio_stream_end: bool = False,
        activity_end: bool = False,
    ) -> None: ...

    async def send_tool_response(
        self,
        *,
        function_responses: Sequence[dict[str, object]] | dict[str, object],
    ) -> None: ...

    def receive(self) -> AsyncIterator[object]: ...


class GeminiLiveGateway:
    def __init__(
        self,
        *,
        api_key: str | None = None,
        model: str | None = None,
        system_instruction: str | None = None,
    ) -> None:
        self.api_key = api_key if api_key is not None else settings.gemini_api_key
        self.model = model if model is not None else settings.gemini_live_model
        self.system_instruction = (
            system_instruction
            if system_instruction is not None
            else settings.gemini_system_instruction or DEFAULT_GEMINI_SYSTEM_INSTRUCTION
        )

    @staticmethod
    def _build_tools() -> list[dict[str, object]]:
        return [
            {
                "function_declarations": [
                    {
                        "name": "update_profile",
                        "description": (
                            "Update the user's onboarding profile. Call this "
                            "immediately each time the user provides or corrects "
                            "a field value. Prefer sending one field per call for "
                            "instant feedback."
                        ),
                        "parameters": {
                            "type": "object",
                            "properties": {
                                "first_name": {"type": "string"},
                                "last_name": {"type": "string"},
                                "email": {"type": "string"},
                                "phone": {"type": "string"},
                            },
                        },
                    },
                ]
            }
        ]

    @asynccontextmanager
    async def connect(self) -> AsyncIterator[GeminiLiveSession]:
        if not self.api_key:
            raise GeminiLiveConfigurationError.missing_api_key()
        if not self.model:
            raise GeminiLiveConfigurationError.missing_model()
        try:
            from google import genai
            from google.genai import types
        except ImportError as exc:
            raise GeminiLiveDependencyError.missing_google_genai() from exc

        client = genai.Client(api_key=self.api_key)
        config = types.LiveConnectConfig(
            response_modalities=cast("list[types.Modality]", ["AUDIO"]),
            input_audio_transcription=cast("types.AudioTranscriptionConfig", {}),
            output_audio_transcription=cast("types.AudioTranscriptionConfig", {}),
            system_instruction=self.system_instruction,
            tools=cast(
                "list[types.Tool | Callable[..., Any]]",
                self._build_tools(),
            ),
        )
        async with client.aio.live.connect(model=self.model, config=config) as session:
            yield session

    async def send_tool_responses(
        self,
        *,
        session: GeminiLiveSession,
        responses: Sequence[dict[str, object]],
    ) -> None:
        if not responses:
            return
        try:
            await session.send_tool_response(function_responses=list(responses))
        except AttributeError, TypeError:
            # Fallback path for older SDK interfaces where send_tool_response
            # may not exist.
            await session.send(
                input={"tool_response": {"function_responses": list(responses)}}
            )
