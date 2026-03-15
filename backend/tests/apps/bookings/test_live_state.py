from backend.apps.bookings.live_state import BookingAssistantSessionState


def test_merge_patch_rejects_unknown_saved_address_selection() -> None:
    state = BookingAssistantSessionState()

    changes = state.merge_patch(
        {
            "saved_address_options": [
                {
                    "assignment_id": 10,
                    "label": "Home",
                    "summary": "123 Main St\nSan Francisco, CA 94110",
                    "is_default": True,
                    "address_instructions": "Gate code 1234",
                }
            ],
            "selected_saved_address_id": 999,
            "service_address_confirmed": True,
        }
    )

    assert changes == {
        "saved_address_options": [
            {
                "assignment_id": 10,
                "label": "Home",
                "summary": "123 Main St\nSan Francisco, CA 94110",
                "is_default": True,
                "address_instructions": "Gate code 1234",
            }
        ],
        "selected_saved_address_id": None,
        "service_address_confirmed": False,
    }
    assert state.draft == {
        "saved_address_options": [
            {
                "assignment_id": 10,
                "label": "Home",
                "summary": "123 Main St\nSan Francisco, CA 94110",
                "is_default": True,
                "address_instructions": "Gate code 1234",
            }
        ],
        "service_address_confirmed": False,
    }
