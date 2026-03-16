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


def test_context_message_defers_confirmation_for_selected_saved_address() -> None:
    state = BookingAssistantSessionState()
    state.merge_patch(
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
            "selected_saved_address_id": 10,
            "service_address_confirmed": False,
        }
    )

    context = state.build_context_message()

    assert "Selected saved address: Home - 123 Main St" in context
    assert "Do not keep asking for address confirmation on every turn." in context
    assert "Service address is complete in the booking form." in context
    assert (
        "The customer still needs to confirm the current service address."
        not in context
    )


def test_context_message_surfaces_default_saved_address_as_working_option() -> None:
    state = BookingAssistantSessionState()
    state.merge_patch(
        {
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
                    "address_instructions": None,
                },
            ],
            "service_address_confirmed": False,
        }
    )

    context = state.build_context_message()

    assert "Default saved address available to use as the working address:" in context
    assert (
        "you may keep using the default saved address as the working address."
        in context
    )
    assert (
        "The customer still needs to confirm the current service address."
        not in context
    )


def test_context_message_requires_explicit_schedule_preferences() -> None:
    state = BookingAssistantSessionState()
    state.merge_patch({"estimated_time_minutes": 180})

    context = state.build_context_message()

    assert "The customer has not chosen a service date or time window yet." in context
    assert "Never assume today, tomorrow, morning" in context


def test_context_message_marks_pending_photo_analysis_as_unavailable() -> None:
    state = BookingAssistantSessionState()
    state.merge_patch(
        {
            "photo_analysis_pending": True,
            "estimated_time_minutes": 180,
            "identified_obstacles": ["grease buildup"],
            "special_equipment_needed": ["degreaser"],
        }
    )

    context = state.build_context_message()

    assert "Photo analysis is still running." in context
    assert "Do not describe findings, estimated time" in context
    assert "- Estimated time: 180 minutes" not in context
    assert "- Visible obstacles: grease buildup" not in context
    assert "- Suggested equipment: degreaser" not in context


def test_context_message_includes_correct_service_weekday() -> None:
    state = BookingAssistantSessionState()
    state.merge_patch({"service_date": "2026-03-18"})

    context = state.build_context_message()

    assert "- Service date: 2026-03-18 (Wednesday)" in context


def test_select_saved_address_resolves_exact_label_and_clears_confirmation() -> None:
    state = BookingAssistantSessionState()
    state.merge_patch(
        {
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
        }
    )

    changes, selected_address = state.select_saved_address(label="work")

    assert changes == {
        "selected_saved_address_id": 11,
        "service_address_confirmed": False,
    }
    assert selected_address == {
        "assignment_id": 11,
        "label": "Work",
        "summary": "456 Market St\nSan Francisco, CA 94104",
        "is_default": False,
        "address_instructions": "Front desk will buzz you in.",
    }
    assert state.draft["selected_saved_address_id"] == 11
    assert state.draft["service_address_confirmed"] is False


def test_select_saved_address_resolves_default_request() -> None:
    state = BookingAssistantSessionState()
    state.merge_patch(
        {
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
            ]
        }
    )

    changes, selected_address = state.select_saved_address(use_default=True)

    assert changes == {
        "selected_saved_address_id": 10,
        "service_address_confirmed": False,
    }
    assert selected_address["assignment_id"] == 10


def test_build_schedule_preferences_prompt_requires_date_and_time() -> None:
    state = BookingAssistantSessionState()
    state.merge_patch({"estimated_time_minutes": 180})

    prompt = state.build_schedule_preferences_prompt()

    assert (
        prompt == "Before I recommend a cleaner, what date and time would you like "
        "for the cleaning? You can share a specific date and start time or a "
        "window like morning or afternoon."
    )


def test_missing_checkout_fields_accept_selected_saved_address() -> None:
    state = BookingAssistantSessionState()
    state.merge_patch(
        {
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
        }
    )

    missing_fields = state.missing_checkout_fields()

    assert missing_fields == []


def test_build_service_address_confirmation_prompt_uses_selected_saved_address() -> (
    None
):
    state = BookingAssistantSessionState()
    state.merge_patch(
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
            "selected_saved_address_id": 10,
            "service_address_confirmed": False,
        }
    )

    prompt = state.build_service_address_confirmation_prompt()

    assert (
        prompt == "Before I open checkout, can you confirm we'll use your Home "
        "address at 123 Main St, San Francisco, CA 94110?"
    )
