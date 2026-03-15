from collections.abc import Mapping
from typing import Literal, NotRequired, Self, TypedDict, cast

ClientMessageType = Literal[
    "session.start",
    "onboarding.begin",
    "session.keepalive",
    "user.text",
    "user.audio.chunk",
    "user.audio.end",
    "submit.account",
    "session.close",
]

ServerMessageType = Literal[
    "assistant.text",
    "assistant.audio.chunk",
    "assistant.interrupted",
    "profile.patch",
    "status",
    "account.created",
    "account.error",
]


class ClientMessage(TypedDict):
    type: ClientMessageType
    text: NotRequired[str]
    data: NotRequired[str]
    mime_type: NotRequired[str]
    password: NotRequired[str]
    password_confirmation: NotRequired[str]
    profile: NotRequired[OnboardingProfile]


class OnboardingProfile(TypedDict, total=False):
    first_name: str
    last_name: str
    email: str
    phone: str
    address_line1: str
    city: str
    state: str
    postal_code: str
    country_code: str
    formatted: str
    home_details: str


class ServerUser(TypedDict):
    id: int
    email: str
    first_name: str
    last_name: str


class ServerMessage(TypedDict):
    type: ServerMessageType
    text: NotRequired[str]
    data: NotRequired[str]
    mime_type: NotRequired[str]
    profile: NotRequired[OnboardingProfile]
    status: NotRequired[str]
    detail: NotRequired[str]
    token: NotRequired[str]
    user: NotRequired[ServerUser]


class OnboardingProtocolError(ValueError):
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
    def field_must_be_string(cls, key: str) -> Self:
        return cls(f"Message field '{key}' must be a string.")

    @classmethod
    def field_must_be_object(cls, key: str) -> Self:
        return cls(f"Message field '{key}' must be an object.")


_VALID_CLIENT_MESSAGE_TYPES: set[str] = {
    "session.start",
    "onboarding.begin",
    "session.keepalive",
    "user.text",
    "user.audio.chunk",
    "user.audio.end",
    "submit.account",
    "session.close",
}


def parse_client_message(payload: object) -> ClientMessage:
    if not isinstance(payload, Mapping):
        raise OnboardingProtocolError.payload_must_be_object()
    payload_mapping = cast(Mapping[str, object], payload)
    message_type = payload_mapping.get("type")
    if not isinstance(message_type, str):
        raise OnboardingProtocolError.type_must_be_provided()
    if message_type not in _VALID_CLIENT_MESSAGE_TYPES:
        raise OnboardingProtocolError.unsupported_message_type(message_type)

    result: dict[str, object] = {"type": message_type}
    for key in ("text", "data", "mime_type", "password", "password_confirmation"):
        value = payload_mapping.get(key)
        if value is None:
            continue
        if not isinstance(value, str):
            raise OnboardingProtocolError.field_must_be_string(key)
        result[key] = value

    profile = payload_mapping.get("profile")
    if profile is not None:
        if not isinstance(profile, Mapping):
            raise OnboardingProtocolError.field_must_be_object("profile")
        parsed_profile: dict[str, str] = {}
        for profile_key, profile_value in cast(Mapping[str, object], profile).items():
            if not isinstance(profile_value, str):
                raise OnboardingProtocolError.field_must_be_string(
                    f"profile.{profile_key}"
                )
            parsed_profile[profile_key] = profile_value
        result["profile"] = cast(OnboardingProfile, parsed_profile)
    return cast(ClientMessage, result)


def build_status_message(*, status: str, detail: str | None = None) -> ServerMessage:
    message: ServerMessage = {"type": "status", "status": status}
    if detail is not None:
        message["detail"] = detail
    return message


def build_account_error_message(detail: str) -> ServerMessage:
    return {"type": "account.error", "detail": detail}
