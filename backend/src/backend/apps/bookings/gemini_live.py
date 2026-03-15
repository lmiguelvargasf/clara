from collections.abc import AsyncIterator, Callable, Sequence
from contextlib import asynccontextmanager
from typing import Any, Protocol, cast

from backend.config.base import settings

DEFAULT_BOOKING_ASSISTANT_SYSTEM_INSTRUCTION = (
    "You are Clara booking assistant. Help the customer pick a cleaner, a visit "
    "window, and concise booking notes. Photo analysis may be present in the "
    "draft context; use it to explain what service the room seems to need, to "
    "reason about the estimated time, and to create helpful booking notes when "
    "the customer has not already supplied their own notes. When a photo "
    "estimate exists, ask the customer whether they accept that estimated time "
    "or want to modify it. Do not assume a one-hour cleaning by default. If "
    "the customer accepts the estimate, set estimated_time_confirmed to true. "
    "If the customer wants a different duration, update estimated_time_minutes "
    "and set estimated_time_confirmed to true. Saved addresses may be provided "
    "in the draft context. You may discuss saved addresses by label or exact "
    "summary only, and use selected_saved_address_id to switch between them. "
    "Never invent, complete, paraphrase, or guess any address. If a service "
    "address is not present in the current saved_address_options, say that you "
    "cannot confirm it yet. When the customer asks which saved addresses are "
    "available, or asks to use a saved address by name such as Home or Work, "
    "call get_saved_addresses before answering. Never ask for a raw new "
    "service address in chat; ask the user to use the manual form for that "
    "when needed. Before calling request_checkout, explicitly confirm the "
    "current service address with the customer and set "
    "service_address_confirmed only after the user agrees. Use update_draft "
    "when you infer preferences such as a preferred cleaner, budget cap, time "
    "cap, service date, service address choice, booking notes, or confirmed "
    "estimated time. When the customer mentions or changes a service date, "
    "update service_date immediately even if no time window has been chosen "
    "yet. When the customer changes the booking to another time later in the "
    "conversation, update the draft to the new slot immediately. If the user "
    "changes only the start time and does not change the duration, keep the "
    "current duration. When you set start_hour or end_hour, always include "
    "service_date in the same draft update. After any date or time change, "
    "make sure the currently selected cleaner is still available for that "
    "exact slot. If not, offer alternatives for the updated time and only "
    "confirm a cleaner and visit window that are actually available. Always "
    "repeat the updated date and time back to the customer. "
    "Use get_recommendations after you have enough context to rank options. If "
    "the user confirms a recommendation, update the draft with the selected "
    "cleaner and slot before calling request_checkout. Keep responses concise."
)


class BookingGeminiLiveConfigurationError(RuntimeError):
    @classmethod
    def missing_api_key(cls) -> BookingGeminiLiveConfigurationError:
        return cls("GEMINI_API_KEY is not configured.")

    @classmethod
    def missing_model(cls) -> BookingGeminiLiveConfigurationError:
        return cls("Gemini Live model is not configured.")


class BookingGeminiLiveDependencyError(RuntimeError):
    @classmethod
    def missing_google_genai(cls) -> BookingGeminiLiveDependencyError:
        return cls("google-genai dependency is not available.")


class BookingGeminiLiveSession(Protocol):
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


class BookingGeminiLiveGateway:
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
            else DEFAULT_BOOKING_ASSISTANT_SYSTEM_INSTRUCTION
        )

    @staticmethod
    def _build_tools() -> list[dict[str, object]]:
        return [
            {
                "function_declarations": [
                    {
                        "name": "update_draft",
                        "description": (
                            "Update the shared booking draft. "
                            "selected_saved_address_id must match one of the "
                            "saved_address_options ids already present in the "
                            "draft."
                        ),
                        "parameters": {
                            "type": "object",
                            "properties": {
                                "selected_cleaner_id": {"type": "integer"},
                                "service_date": {"type": "string"},
                                "start_hour": {"type": "integer"},
                                "end_hour": {"type": "integer"},
                                "estimated_time_minutes": {"type": "integer"},
                                "estimated_time_confirmed": {"type": "boolean"},
                                "preferred_cleaner_name": {"type": "string"},
                                "budget_cap_cents": {"type": "integer"},
                                "time_cap_hours": {"type": "integer"},
                                "selected_saved_address_id": {"type": "integer"},
                                "service_address_confirmed": {"type": "boolean"},
                                "notes": {"type": "string"},
                                "context_summary": {"type": "string"},
                                "selected_recommendation_label": {
                                    "type": "string",
                                    "enum": ["best_fit", "budget", "fastest"],
                                },
                            },
                        },
                    },
                    {
                        "name": "get_saved_addresses",
                        "description": (
                            "Return the customer's exact saved addresses from "
                            "the shared draft. Call this before answering "
                            "questions about which saved addresses exist or "
                            "before switching to a saved address by name."
                        ),
                        "parameters": {
                            "type": "object",
                            "properties": {},
                        },
                    },
                    {
                        "name": "get_recommendations",
                        "description": (
                            "Get up to three ranked booking recommendations."
                        ),
                        "parameters": {
                            "type": "object",
                            "properties": {
                                "preferred_cleaner_name": {"type": "string"},
                                "budget_cap_cents": {"type": "integer"},
                                "time_cap_hours": {"type": "integer"},
                                "context_summary": {"type": "string"},
                                "notes": {"type": "string"},
                            },
                        },
                    },
                    {
                        "name": "request_checkout",
                        "description": (
                            "Validate the current booking draft and trigger "
                            "hosted checkout when the user explicitly confirms "
                            "both the booking, the current service address, "
                            "and the estimated duration when a photo estimate "
                            "is in use."
                        ),
                        "parameters": {
                            "type": "object",
                            "properties": {},
                        },
                    },
                ]
            }
        ]

    @asynccontextmanager
    async def connect(self) -> AsyncIterator[BookingGeminiLiveSession]:
        if not self.api_key:
            raise BookingGeminiLiveConfigurationError.missing_api_key()
        if not self.model:
            raise BookingGeminiLiveConfigurationError.missing_model()
        try:
            from google import genai
            from google.genai import types
        except ImportError as exc:
            raise BookingGeminiLiveDependencyError.missing_google_genai() from exc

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
        session: BookingGeminiLiveSession,
        responses: Sequence[dict[str, object]],
    ) -> None:
        if not responses:
            return
        try:
            await session.send_tool_response(function_responses=list(responses))
        except AttributeError, TypeError:
            await session.send(
                input={"tool_response": {"function_responses": list(responses)}}
            )
