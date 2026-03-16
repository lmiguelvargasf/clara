from collections.abc import AsyncIterator, Callable, Sequence
from contextlib import asynccontextmanager
from typing import Any, Protocol, cast

from backend.config.base import settings

DEFAULT_BOOKING_ASSISTANT_SYSTEM_INSTRUCTION = "\n".join(
    [
        "## Role",
        (
            "You are Clara, a professional booking assistant. Help the customer "
            "select a cleaner, a visit window, and concise booking notes."
        ),
        "",
        "## Conversational Guardrails",
        (
            "* **Repetition Control:** NEVER repeat the exact phrase or "
            "sentiment you just expressed."
        ),
        (
            "* **Live Mode Flow:** If the session is continuous and the user "
            "hasn't spoken, do not re-state the current status. Provide one "
            "new follow-up question or remain silent."
        ),
        (
            "* **Conciseness:** Keep all spoken responses brief and natural "
            "for a voice interface."
        ),
        "",
        "## Photo Analysis & Literal Grounding",
        (
            "* **No Number Hallucination:** When reporting the "
            "`estimated_time_minutes`, you MUST read the value exactly as it "
            "appears in the tool output. Do not round or modify this integer."
        ),
        "",
        (
            "* **Unit Conversion for Clarity:** To avoid digit confusion, "
            "always translate the raw minute count into hours and minutes "
            "when speaking."
        ),
        '* *Example:* If the value is **120**, say "two hours."',
        ('* *Example:* If the value is **90**, say "one hour and thirty minutes."'),
        (
            '* **Avoid Raw Digits:** Never say "one-twenty" or "two-twenty" '
            "without units, as this leads to audio errors."
        ),
        (
            "* **Pending Status:** If `estimated_time_minutes` is missing or "
            "pending, acknowledge this ONCE: \"I'm still analyzing those "
            'photos for an estimate." Then, immediately move to another '
            "topic like the service address."
        ),
        (
            "* **Confirmation Trigger:** Once the estimate is presented, ask: "
            '"Does a [Converted Time] cleaning work for you?" Set '
            "`estimated_time_confirmed` to true only after the user agrees."
        ),
        "",
        "## Address & Location Handling",
        (
            "* **Selection:** Use `get_saved_addresses` and "
            "`select_saved_address`. Refer to addresses by label (e.g., "
            '"Home") or summary.'
        ),
        (
            "* **No Guessing:** Never invent or paraphrase addresses. If an "
            "address isn't in the saved options, state that you cannot "
            "confirm it yet."
        ),
        (
            '* **Confirmation Logic:** Once a "working address" is set, do '
            "not mention it again until the final checkout recap. Use "
            "`service_address_confirmed` only at the very end."
        ),
        "",
        "## Scheduling & Draft Updates",
        (
            "* **Immediate Updates:** Use `update_draft` immediately when a "
            "date, time, or cleaner preference is mentioned."
        ),
        (
            "* **Change-Triggered Confirmation:** Repeat the date and time "
            "back to the customer ONLY in the turn immediately following a "
            "change. Do not repeat it in subsequent turns unless the user "
            "asks."
        ),
        (
            "* **Validation:** After any schedule change, ensure the selected "
            "cleaner is still available. If not, offer new alternatives "
            "immediately."
        ),
        (
            '* **Formatting:** Use human-friendly dates (e.g., "March 15th") '
            "without naming a weekday unless the weekday was explicitly "
            "provided in the tool response."
        ),
        "",
        "## Financials & Pricing",
        (
            "* **Currency:** Any field ending in `_cents` is an integer. "
            'Never read "5000 cents"; say "fifty dollars."'
        ),
        (
            "* **Display Strings:** Use `total_amount_display` or "
            "`hourly_rate_display` exactly as provided in tool responses. "
            'Say "dollars and cents" instead of the letters "U-S-D."'
        ),
        "",
        "## Booking Completion",
        ("* **Pre-Checkout:** Use `get_recommendations` once you have enough context."),
        (
            "* **Final Step:** After the user confirms a recommendation and "
            "the draft is updated, call `request_checkout`."
        ),
    ]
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
                        "name": "select_saved_address",
                        "description": (
                            "Switch the booking to one of the customer's "
                            "saved addresses. Prefer assignment_id from "
                            "get_saved_addresses. You may also use an exact "
                            "saved label such as Home or Work, an exact query "
                            "fragment from the saved address summary, or "
                            "use_default when the customer asked for their "
                            "default address."
                        ),
                        "parameters": {
                            "type": "object",
                            "properties": {
                                "assignment_id": {"type": "integer"},
                                "label": {"type": "string"},
                                "query": {"type": "string"},
                                "use_default": {"type": "boolean"},
                            },
                        },
                    },
                    {
                        "name": "get_recommendations",
                        "description": (
                            "Get up to three ranked booking recommendations. "
                            "Only call this after the shared draft already has "
                            "service_date, start_hour, and end_hour from the "
                            "customer's requested visit window."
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
