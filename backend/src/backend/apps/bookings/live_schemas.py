from collections.abc import Mapping
from typing import Literal, NotRequired, Self, TypedDict, cast

BookingRecommendationLabel = Literal["best_fit", "budget", "fastest"]
ClientMessageType = Literal[
    "session.start",
    "session.keepalive",
    "user.text",
    "user.audio.chunk",
    "user.audio.end",
    "draft.patch",
    "session.close",
]
ServerMessageType = Literal[
    "assistant.text",
    "assistant.audio.chunk",
    "assistant.interrupted",
    "draft.patch",
    "recommendations.updated",
    "checkout.requested",
    "status",
    "assistant.error",
]


class BookingAssistantSavedAddressOption(TypedDict):
    assignment_id: int
    label: str
    summary: str
    is_default: bool
    address_instructions: str | None


class BookingAssistantDraftPatch(TypedDict, total=False):
    selected_cleaner_id: int | None
    service_date: str | None
    start_hour: int | None
    end_hour: int | None
    photo_analysis_pending: bool
    estimated_time_minutes: int | None
    identified_obstacles: list[str]
    special_equipment_needed: list[str]
    preferred_cleaner_name: str | None
    budget_cap_cents: int | None
    time_cap_hours: int | None
    estimated_time_confirmed: bool
    has_service_address: bool
    saved_address_options: list[BookingAssistantSavedAddressOption]
    selected_saved_address_id: int | None
    service_address_confirmed: bool
    notes: str | None
    context_summary: str | None
    selected_recommendation_label: BookingRecommendationLabel | None


class BookingAssistantRecommendationPayload(TypedDict):
    label: BookingRecommendationLabel
    cleaner_id: int
    cleaner_first_name: str
    cleaner_last_name: str
    average_rating: float | None
    bio: str | None
    service_date: str
    start_hour: int
    end_hour: int
    duration_hours: int
    total_amount_cents: int
    hourly_rate_cents: int
    currency: str
    rationale: str


class ClientMessage(TypedDict):
    type: ClientMessageType
    text: NotRequired[str]
    data: NotRequired[str]
    mime_type: NotRequired[str]
    draft: NotRequired[BookingAssistantDraftPatch]


class ServerMessage(TypedDict):
    type: ServerMessageType
    text: NotRequired[str]
    data: NotRequired[str]
    mime_type: NotRequired[str]
    draft: NotRequired[BookingAssistantDraftPatch]
    recommendations: NotRequired[list[BookingAssistantRecommendationPayload]]
    status: NotRequired[str]
    detail: NotRequired[str]


class BookingAssistantProtocolError(ValueError):
    def __init__(self, detail: str) -> None:
        super().__init__(detail)
        self.detail = detail

    @classmethod
    def payload_must_be_object(cls) -> Self:
        return cls("Message payload must be an object.")

    @classmethod
    def type_must_be_provided(cls) -> Self:
        return cls("Message 'type' must be provided.")

    @classmethod
    def unsupported_message_type(cls, message_type: str) -> Self:
        return cls(f"Unsupported message type: {message_type!r}.")

    @classmethod
    def unsupported_draft_field(cls, key: str) -> Self:
        return cls(f"Unsupported draft field: {key!r}.")

    @classmethod
    def field_must_be_string(cls, key: str) -> Self:
        return cls(f"Message field '{key}' must be a string.")

    @classmethod
    def field_must_be_integer(cls, key: str) -> Self:
        return cls(f"Message field '{key}' must be an integer.")

    @classmethod
    def field_must_be_boolean(cls, key: str) -> Self:
        return cls(f"Message field '{key}' must be a boolean.")

    @classmethod
    def field_must_be_object(cls, key: str) -> Self:
        return cls(f"Message field '{key}' must be an object.")

    @classmethod
    def field_must_be_string_list(cls, key: str) -> Self:
        return cls(f"Message field '{key}' must be a list of strings.")


_VALID_CLIENT_MESSAGE_TYPES: set[str] = {
    "session.start",
    "session.keepalive",
    "user.text",
    "user.audio.chunk",
    "user.audio.end",
    "draft.patch",
    "session.close",
}
_DRAFT_STRING_FIELDS = {
    "service_date",
    "preferred_cleaner_name",
    "notes",
    "context_summary",
    "selected_recommendation_label",
}
_DRAFT_INTEGER_FIELDS = {
    "selected_cleaner_id",
    "start_hour",
    "end_hour",
    "estimated_time_minutes",
    "budget_cap_cents",
    "time_cap_hours",
    "selected_saved_address_id",
}
_DRAFT_BOOLEAN_FIELDS = {
    "photo_analysis_pending",
    "estimated_time_confirmed",
    "has_service_address",
    "service_address_confirmed",
}
_DRAFT_STRING_LIST_FIELDS = {"identified_obstacles", "special_equipment_needed"}
_DRAFT_OBJECT_LIST_FIELDS = {"saved_address_options"}


def parse_client_message(payload: object) -> ClientMessage:
    if not isinstance(payload, Mapping):
        raise BookingAssistantProtocolError.payload_must_be_object()
    payload_mapping = cast(Mapping[str, object], payload)
    message_type = payload_mapping.get("type")
    if not isinstance(message_type, str):
        raise BookingAssistantProtocolError.type_must_be_provided()
    if message_type not in _VALID_CLIENT_MESSAGE_TYPES:
        raise BookingAssistantProtocolError.unsupported_message_type(message_type)

    result: dict[str, object] = {"type": message_type}
    for key in ("text", "data", "mime_type"):
        value = payload_mapping.get(key)
        if value is None:
            continue
        if not isinstance(value, str):
            raise BookingAssistantProtocolError.field_must_be_string(key)
        result[key] = value

    draft = payload_mapping.get("draft")
    if draft is not None:
        if not isinstance(draft, Mapping):
            raise BookingAssistantProtocolError.field_must_be_object("draft")
        result["draft"] = _parse_draft_patch(cast(Mapping[str, object], draft))

    return cast(ClientMessage, result)


def _parse_draft_patch(payload: Mapping[str, object]) -> BookingAssistantDraftPatch:
    parsed: dict[str, object] = {}
    for key, value in payload.items():
        if key in _DRAFT_STRING_FIELDS:
            if value is not None and not isinstance(value, str):
                raise BookingAssistantProtocolError.field_must_be_string(f"draft.{key}")
            parsed[key] = value
            continue
        if key in _DRAFT_INTEGER_FIELDS:
            if value is not None and (
                not isinstance(value, int) or isinstance(value, bool)
            ):
                raise BookingAssistantProtocolError.field_must_be_integer(
                    f"draft.{key}"
                )
            parsed[key] = value
            continue
        if key in _DRAFT_BOOLEAN_FIELDS:
            if not isinstance(value, bool):
                raise BookingAssistantProtocolError.field_must_be_boolean(
                    f"draft.{key}"
                )
            parsed[key] = value
            continue
        if key in _DRAFT_STRING_LIST_FIELDS:
            if not isinstance(value, list) or any(
                not isinstance(item, str) for item in value
            ):
                raise BookingAssistantProtocolError.field_must_be_string_list(
                    f"draft.{key}"
                )
            parsed[key] = value
            continue
        if key in _DRAFT_OBJECT_LIST_FIELDS:
            if not isinstance(value, list):
                raise BookingAssistantProtocolError.field_must_be_object(f"draft.{key}")
            parsed[key] = [_parse_saved_address_option(item) for item in value]
            continue
        raise BookingAssistantProtocolError.unsupported_draft_field(f"draft.{key}")
    return cast(BookingAssistantDraftPatch, parsed)


def _parse_saved_address_option(
    payload: object,
) -> BookingAssistantSavedAddressOption:
    if not isinstance(payload, Mapping):
        raise BookingAssistantProtocolError.field_must_be_object(
            "draft.saved_address_options[]"
        )
    mapping = cast(Mapping[str, object], payload)
    assignment_id = mapping.get("assignment_id")
    label = mapping.get("label")
    summary = mapping.get("summary")
    is_default = mapping.get("is_default")
    address_instructions = mapping.get("address_instructions")

    if not isinstance(assignment_id, int) or isinstance(assignment_id, bool):
        raise BookingAssistantProtocolError.field_must_be_integer(
            "draft.saved_address_options[].assignment_id"
        )
    if not isinstance(label, str):
        raise BookingAssistantProtocolError.field_must_be_string(
            "draft.saved_address_options[].label"
        )
    if not isinstance(summary, str):
        raise BookingAssistantProtocolError.field_must_be_string(
            "draft.saved_address_options[].summary"
        )
    if not isinstance(is_default, bool):
        raise BookingAssistantProtocolError.field_must_be_boolean(
            "draft.saved_address_options[].is_default"
        )
    if address_instructions is not None and not isinstance(address_instructions, str):
        raise BookingAssistantProtocolError.field_must_be_string(
            "draft.saved_address_options[].address_instructions"
        )

    return {
        "assignment_id": assignment_id,
        "label": label,
        "summary": summary,
        "is_default": is_default,
        "address_instructions": address_instructions,
    }


def build_status_message(*, status: str, detail: str | None = None) -> ServerMessage:
    message: ServerMessage = {"type": "status", "status": status}
    if detail is not None:
        message["detail"] = detail
    return message


def build_assistant_error_message(detail: str) -> ServerMessage:
    return {"type": "assistant.error", "detail": detail}
