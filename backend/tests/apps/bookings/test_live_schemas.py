import pytest

from backend.apps.bookings.live_schemas import (
    BookingAssistantProtocolError,
    parse_client_message,
)


def test_parse_client_message_reports_unsupported_draft_fields_clearly() -> None:
    with pytest.raises(BookingAssistantProtocolError) as exc_info:
        parse_client_message(
            {
                "type": "draft.patch",
                "draft": {
                    "imaginary_field": "value",
                },
            }
        )

    assert str(exc_info.value) == "Unsupported draft field: 'draft.imaginary_field'."
