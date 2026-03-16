import datetime
import re
from collections.abc import Mapping
from typing import cast

from backend.apps.bookings.live_schemas import (
    BookingAssistantDraftPatch,
    BookingAssistantSavedAddressOption,
    BookingRecommendationLabel,
)
from backend.apps.bookings.services import BookingRecommendationContext

_NON_ALPHANUMERIC_PATTERN = re.compile(r"[^a-z0-9]+")
_DEFAULT_ADDRESS_QUERY_TOKENS = {
    "default",
    "default address",
    "main address",
    "primary",
    "primary address",
}


class SavedAddressSelectionError(ValueError):
    @classmethod
    def missing_saved_addresses(cls) -> SavedAddressSelectionError:
        return cls(
            "No saved addresses are available. Call get_saved_addresses only "
            "after the shared draft includes saved_address_options."
        )

    @classmethod
    def unknown_assignment_id(cls, assignment_id: int) -> SavedAddressSelectionError:
        return cls(
            "No saved address matches assignment_id "
            f"{assignment_id}. Use an assignment_id returned by "
            "get_saved_addresses."
        )

    @classmethod
    def missing_default(cls) -> SavedAddressSelectionError:
        return cls("There is no default saved address to select.")

    @classmethod
    def ambiguous_label(cls) -> SavedAddressSelectionError:
        return cls(
            "More than one saved address matches that label. Use the exact "
            "assignment_id returned by get_saved_addresses."
        )

    @classmethod
    def ambiguous_query(cls) -> SavedAddressSelectionError:
        return cls(
            "More than one saved address matches that query. Use the exact "
            "assignment_id returned by get_saved_addresses."
        )

    @classmethod
    def unknown_query(cls, query: str) -> SavedAddressSelectionError:
        return cls(
            f"No saved address matches {query!r}. Use an exact label, "
            "assignment_id, or the default address returned by "
            "get_saved_addresses."
        )

    @classmethod
    def missing_selection_inputs(cls) -> SavedAddressSelectionError:
        return cls(
            "Provide assignment_id, label, query, or use_default to select a "
            "saved address."
        )


class BookingAssistantSessionState:
    def __init__(self) -> None:
        self._draft: dict[str, object] = {}

    @property
    def draft(self) -> BookingAssistantDraftPatch:
        return cast(BookingAssistantDraftPatch, dict(self._draft))

    def merge_patch(
        self,
        patch: Mapping[str, object | None],
    ) -> BookingAssistantDraftPatch:
        changes: dict[str, object] = {}
        for key, raw_value in patch.items():
            normalized = self._normalize_value(key=key, value=raw_value)
            current = self._draft.get(key)
            if normalized is None:
                if key in self._draft:
                    self._draft.pop(key, None)
                    changes[key] = None
                continue
            if current == normalized:
                continue
            self._draft[key] = normalized
            changes[key] = normalized
        self._enforce_saved_address_constraints(changes)
        return cast(BookingAssistantDraftPatch, changes)

    def as_recommendation_context(
        self,
        extra_patch: Mapping[str, object | None] | None = None,
    ) -> BookingRecommendationContext:
        merged = dict(self._draft)
        if extra_patch:
            merged.update(extra_patch)
        return BookingRecommendationContext(
            preferred_cleaner_name=self._as_optional_string(
                merged.get("preferred_cleaner_name")
            ),
            selected_cleaner_id=self._as_optional_int(
                merged.get("selected_cleaner_id")
            ),
            service_date=self._as_optional_string(merged.get("service_date")),
            start_hour=self._as_optional_int(merged.get("start_hour")),
            end_hour=self._as_optional_int(merged.get("end_hour")),
            estimated_time_minutes=self._as_optional_int(
                merged.get("estimated_time_minutes")
            ),
            budget_cap_cents=self._as_optional_int(merged.get("budget_cap_cents")),
            time_cap_hours=self._as_optional_int(merged.get("time_cap_hours")),
            context_summary=self._as_optional_string(merged.get("context_summary")),
            identified_obstacles=tuple(
                self._as_string_list(merged.get("identified_obstacles"))
            ),
            special_equipment_needed=tuple(
                self._as_string_list(merged.get("special_equipment_needed"))
            ),
        )

    def build_checkout_patch(self) -> BookingAssistantDraftPatch:
        patch: BookingAssistantDraftPatch = {}

        if (
            selected_cleaner_id := self._as_optional_int(
                self._draft.get("selected_cleaner_id")
            )
        ) is not None:
            patch["selected_cleaner_id"] = selected_cleaner_id
        if (
            service_date := self._as_optional_string(self._draft.get("service_date"))
        ) is not None:
            patch["service_date"] = service_date
        if (
            start_hour := self._as_optional_int(self._draft.get("start_hour"))
        ) is not None:
            patch["start_hour"] = start_hour
        if (end_hour := self._as_optional_int(self._draft.get("end_hour"))) is not None:
            patch["end_hour"] = end_hour
        if (
            selected_saved_address_id := self._as_optional_int(
                self._draft.get("selected_saved_address_id")
            )
        ) is not None:
            patch["selected_saved_address_id"] = selected_saved_address_id
        if "estimated_time_confirmed" in self._draft:
            patch["estimated_time_confirmed"] = (
                self._draft.get("estimated_time_confirmed") is True
            )
        if "service_address_confirmed" in self._draft:
            patch["service_address_confirmed"] = (
                self._draft.get("service_address_confirmed") is True
            )
        if "notes" in self._draft:
            patch["notes"] = self._as_optional_string(self._draft.get("notes"))
        if "selected_recommendation_label" in self._draft:
            label = self._as_optional_string(
                self._draft.get("selected_recommendation_label")
            )
            if label in {"best_fit", "budget", "fastest"}:
                patch["selected_recommendation_label"] = cast(
                    BookingRecommendationLabel, label
                )
            elif label is None:
                patch["selected_recommendation_label"] = None
        return patch

    def build_saved_addresses_payload(self) -> dict[str, object]:
        saved_address_options = self._as_saved_address_options(
            self._draft.get("saved_address_options")
        )
        default_saved_address = next(
            (option for option in saved_address_options if option["is_default"]),
            None,
        )
        selected_saved_address_id = self._as_optional_int(
            self._draft.get("selected_saved_address_id")
        )
        selected_saved_address = next(
            (
                option
                for option in saved_address_options
                if option["assignment_id"] == selected_saved_address_id
            ),
            None,
        )
        return {
            "saved_address_options": saved_address_options,
            "default_saved_address_id": (
                default_saved_address["assignment_id"]
                if default_saved_address is not None
                else None
            ),
            "default_saved_address": default_saved_address,
            "selected_saved_address_id": selected_saved_address_id,
            "selected_saved_address": selected_saved_address,
            "service_address_confirmed": (
                self._draft.get("service_address_confirmed") is True
            ),
        }

    def select_saved_address(
        self,
        *,
        assignment_id: int | None = None,
        label: str | None = None,
        query: str | None = None,
        use_default: bool = False,
    ) -> tuple[BookingAssistantDraftPatch, BookingAssistantSavedAddressOption]:
        option = self._resolve_saved_address_option(
            assignment_id=assignment_id,
            label=label,
            query=query,
            use_default=use_default,
        )
        changes = self.merge_patch(
            {
                "selected_saved_address_id": option["assignment_id"],
                "service_address_confirmed": False,
            }
        )
        return changes, option

    def has_service_address(self) -> bool:
        if self._draft.get("has_service_address") is True:
            return True
        return self._selected_saved_address() is not None

    def missing_schedule_preference_fields(self) -> list[str]:
        missing: list[str] = []
        if self._as_optional_string(self._draft.get("service_date")) is None:
            missing.append("service_date")
        if self._as_optional_int(self._draft.get("start_hour")) is None:
            missing.append("start_hour")
        if self._as_optional_int(self._draft.get("end_hour")) is None:
            missing.append("end_hour")
        return missing

    def missing_checkout_fields(self) -> list[str]:
        missing: list[str] = []
        if self._as_optional_int(self._draft.get("selected_cleaner_id")) is None:
            missing.append("cleaner")
        if self._as_optional_string(self._draft.get("service_date")) is None:
            missing.append("service_date")
        if self._as_optional_int(self._draft.get("start_hour")) is None:
            missing.append("start_hour")
        if self._as_optional_int(self._draft.get("end_hour")) is None:
            missing.append("end_hour")
        if not self.has_service_address():
            missing.append("service_address")
        if (
            self._as_optional_int(self._draft.get("estimated_time_minutes")) is not None
            and self._draft.get("estimated_time_confirmed") is not True
        ):
            missing.append("estimated_time_confirmation")
        if self._draft.get("service_address_confirmed") is not True:
            missing.append("service_address_confirmation")
        return missing

    def build_schedule_preferences_prompt(self) -> str:
        service_date = self._as_optional_string(self._draft.get("service_date"))
        start_hour = self._as_optional_int(self._draft.get("start_hour"))
        end_hour = self._as_optional_int(self._draft.get("end_hour"))
        has_time_window = start_hour is not None and end_hour is not None

        if service_date is None and not has_time_window:
            return (
                "Before I recommend a cleaner, what date and time would you "
                "like for the cleaning? You can share a specific date and "
                "start time or a window like morning or afternoon."
            )
        if service_date is None:
            return (
                "Before I recommend a cleaner, what date would you like for "
                "the cleaning?"
            )
        return (
            "Before I recommend a cleaner, what time would you like for the "
            f"cleaning on {service_date}? You can share a specific start time "
            "or a window like morning or afternoon."
        )

    def build_service_address_confirmation_prompt(self) -> str:
        saved_address_options = self._as_saved_address_options(
            self._draft.get("saved_address_options")
        )
        selected_saved_address_id = self._as_optional_int(
            self._draft.get("selected_saved_address_id")
        )
        selected_saved_address = next(
            (
                option
                for option in saved_address_options
                if option["assignment_id"] == selected_saved_address_id
            ),
            None,
        )
        if selected_saved_address is not None:
            summary = selected_saved_address["summary"].replace("\n", ", ")
            return (
                "Before I open checkout, can you confirm we'll use your "
                f"{selected_saved_address['label']} address at {summary}?"
            )

        default_saved_address = next(
            (option for option in saved_address_options if option["is_default"]),
            None,
        )
        if default_saved_address is not None:
            summary = default_saved_address["summary"].replace("\n", ", ")
            return (
                "Before I open checkout, can you confirm we'll use your "
                f"default {default_saved_address['label']} address at {summary}?"
            )

        if self._draft.get("has_service_address") is True:
            return (
                "Before I open checkout, can you confirm the current service "
                "address from the booking form?"
            )

        return "Before I open checkout, can you confirm the service address?"

    def build_context_message(self) -> str:
        lines = ["Current booking draft:"]
        if (
            selected_cleaner_id := self._as_optional_int(
                self._draft.get("selected_cleaner_id")
            )
        ) is not None:
            lines.append(f"- Selected cleaner id: {selected_cleaner_id}")
        if (
            preferred_cleaner_name := self._as_optional_string(
                self._draft.get("preferred_cleaner_name")
            )
        ) is not None:
            lines.append(f"- Preferred cleaner: {preferred_cleaner_name}")
        if (
            service_date := self._as_optional_string(self._draft.get("service_date"))
        ) is not None:
            lines.append(
                "- Service date: "
                + self._format_service_date_with_weekday(service_date)
            )
        start_hour = self._as_optional_int(self._draft.get("start_hour"))
        end_hour = self._as_optional_int(self._draft.get("end_hour"))
        if start_hour is not None and end_hour is not None:
            lines.append(f"- Time window: {start_hour}:00 to {end_hour}:00")
        has_time_window = start_hour is not None and end_hour is not None
        if service_date is None and not has_time_window:
            lines.append(
                "- The customer has not chosen a service date or time window "
                "yet. Ask for their preferred date and time before "
                "recommending cleaners or setting a booking slot. Never "
                "assume today, tomorrow, morning, or any other default visit "
                "window."
            )
        elif service_date is None:
            lines.append(
                "- The customer still needs to choose a service date. Ask for "
                "the date explicitly before recommending cleaners or setting a "
                "booking slot."
            )
        elif not has_time_window:
            lines.append(
                "- The customer still needs to choose a time window for "
                f"{service_date}. Ask whether they prefer morning, afternoon, "
                "or a specific start time before recommending cleaners or "
                "setting a booking slot."
            )
        photo_analysis_pending = self._draft.get("photo_analysis_pending") is True
        if photo_analysis_pending:
            lines.append(
                "- Photo analysis is still running. Do not describe findings, "
                "estimated time, visible obstacles, or equipment from the "
                "photos yet. If the customer asks, say you are still waiting "
                "for the analyzer result."
            )
        elif (
            estimated_time_minutes := self._as_optional_int(
                self._draft.get("estimated_time_minutes")
            )
        ) is not None:
            lines.append(f"- Estimated time: {estimated_time_minutes} minutes")
            if self._draft.get("estimated_time_confirmed") is True:
                lines.append(
                    "- The customer has confirmed or updated the estimated duration."
                )
            else:
                lines.append(
                    "- The customer still needs to confirm or modify the "
                    "estimated duration."
                )
        if (
            context_summary := self._as_optional_string(
                self._draft.get("context_summary")
            )
        ) is not None:
            lines.append(f"- Service context: {context_summary}")
        if self.has_service_address():
            lines.append("- Service address is complete in the booking form.")
        else:
            lines.append("- Service address is still missing in the booking form.")
        saved_address_options = self._as_saved_address_options(
            self._draft.get("saved_address_options")
        )
        default_saved_address = next(
            (option for option in saved_address_options if option["is_default"]),
            None,
        )
        if saved_address_options:
            lines.append("- Saved addresses available to the customer:")
            for option in saved_address_options:
                default_suffix = " (default)" if option["is_default"] else ""
                lines.append(
                    "  - "
                    f"{option['assignment_id']}: "
                    f"{option['label']}{default_suffix} - " + option["summary"]
                )
                if option["address_instructions"]:
                    lines.append("    instructions: " + option["address_instructions"])
            lines.append(
                "- Only discuss saved addresses using the exact options listed "
                "here. Never invent, complete, or paraphrase an address."
            )
        if (
            selected_saved_address_id := self._as_optional_int(
                self._draft.get("selected_saved_address_id")
            )
        ) is not None:
            selected_option = next(
                (
                    option
                    for option in saved_address_options
                    if option["assignment_id"] == selected_saved_address_id
                ),
                None,
            )
            if selected_option is not None:
                lines.append(
                    "- Selected saved address: "
                    f"{selected_option['label']} - {selected_option['summary']}"
                )
            else:
                lines.append(
                    f"- Selected saved address id: {selected_saved_address_id}"
                )
        elif default_saved_address is not None:
            lines.append(
                "- Default saved address available to use as the working address: "
                f"{default_saved_address['label']} - "
                f"{default_saved_address['summary']}"
            )
        if self._draft.get("service_address_confirmed") is True:
            lines.append("- The customer has confirmed the current service address.")
        elif selected_saved_address_id is not None:
            lines.append(
                "- Keep the selected saved address as the working address while "
                "you finish the booking. Do not keep asking for address "
                "confirmation on every turn. Explicitly confirm it once in the "
                "final recap before checkout, or sooner only if the customer "
                "changes or questions it."
            )
        elif default_saved_address is not None:
            lines.append(
                "- If the customer does not choose another saved address, you "
                "may keep using the default saved address as the working "
                "address. Do not keep asking for address confirmation on every "
                "turn. Explicitly confirm the current address once in the "
                "final recap before checkout."
            )
        elif self._draft.get("has_service_address") is True:
            lines.append(
                "- A complete service address already exists in the booking "
                "form. Treat it as the working address and do not keep asking "
                "for address confirmation on every turn. Explicitly confirm it "
                "once in the final recap before checkout."
            )
        else:
            lines.append("- The customer still needs a service address.")
        if (notes := self._as_optional_string(self._draft.get("notes"))) is not None:
            lines.append(f"- Current booking notes: {notes}")
        if (
            budget_cap_cents := self._as_optional_int(
                self._draft.get("budget_cap_cents")
            )
        ) is not None:
            lines.append(f"- Budget cap: {budget_cap_cents} cents")
        if (
            time_cap_hours := self._as_optional_int(self._draft.get("time_cap_hours"))
        ) is not None:
            lines.append(f"- Time cap: {time_cap_hours} hours")
        obstacles = self._as_string_list(self._draft.get("identified_obstacles"))
        if obstacles and not photo_analysis_pending:
            lines.append("- Visible obstacles: " + ", ".join(obstacles))
        equipment = self._as_string_list(self._draft.get("special_equipment_needed"))
        if equipment and not photo_analysis_pending:
            lines.append("- Suggested equipment: " + ", ".join(equipment))
        return "\n".join(lines)

    @staticmethod
    def _normalize_value(*, key: str, value: object | None) -> object | None:
        if value is None:
            return None
        if key in {
            "service_date",
            "preferred_cleaner_name",
            "notes",
            "context_summary",
            "selected_recommendation_label",
        }:
            if not isinstance(value, str):
                return None
            cleaned = value.strip()
            return cleaned or None
        if key in {
            "selected_cleaner_id",
            "start_hour",
            "end_hour",
            "estimated_time_minutes",
            "budget_cap_cents",
            "time_cap_hours",
            "selected_saved_address_id",
        }:
            if not isinstance(value, int) or isinstance(value, bool):
                return None
            return value
        if key in {
            "photo_analysis_pending",
            "estimated_time_confirmed",
            "has_service_address",
            "service_address_confirmed",
        }:
            return bool(value)
        if key in {"identified_obstacles", "special_equipment_needed"}:
            if not isinstance(value, list):
                return []
            return [
                item.strip() for item in value if isinstance(item, str) and item.strip()
            ]
        if key == "saved_address_options":
            return BookingAssistantSessionState._normalize_saved_address_options(value)
        return None

    @staticmethod
    def _as_optional_string(value: object | None) -> str | None:
        if not isinstance(value, str):
            return None
        cleaned = value.strip()
        return cleaned or None

    @staticmethod
    def _as_optional_int(value: object | None) -> int | None:
        if not isinstance(value, int) or isinstance(value, bool):
            return None
        return value

    @staticmethod
    def _as_string_list(value: object | None) -> list[str]:
        if not isinstance(value, list):
            return []
        return [item for item in value if isinstance(item, str)]

    @staticmethod
    def _normalize_saved_address_options(
        value: object | None,
    ) -> list[BookingAssistantSavedAddressOption]:
        if not isinstance(value, list):
            return []
        normalized: list[BookingAssistantSavedAddressOption] = []
        for item in value:
            if not isinstance(item, Mapping):
                continue
            mapping = cast(Mapping[str, object], item)
            assignment_id = mapping.get("assignment_id")
            label = mapping.get("label")
            summary = mapping.get("summary")
            is_default = mapping.get("is_default")
            address_instructions = mapping.get("address_instructions")
            if not isinstance(assignment_id, int) or isinstance(assignment_id, bool):
                continue
            if not isinstance(label, str) or not label.strip():
                continue
            if not isinstance(summary, str) or not summary.strip():
                continue
            if not isinstance(is_default, bool):
                continue
            if address_instructions is not None and not isinstance(
                address_instructions, str
            ):
                continue
            normalized.append(
                {
                    "assignment_id": assignment_id,
                    "label": label.strip(),
                    "summary": summary.strip(),
                    "is_default": is_default,
                    "address_instructions": (
                        address_instructions.strip()
                        if isinstance(address_instructions, str)
                        and address_instructions.strip()
                        else None
                    ),
                }
            )
        return normalized

    @staticmethod
    def _as_saved_address_options(
        value: object | None,
    ) -> list[BookingAssistantSavedAddressOption]:
        return BookingAssistantSessionState._normalize_saved_address_options(value)

    @staticmethod
    def _format_service_date_with_weekday(service_date: str) -> str:
        weekday = BookingAssistantSessionState._weekday_for_service_date(service_date)
        if weekday is None:
            return service_date
        return f"{service_date} ({weekday})"

    @staticmethod
    def _weekday_for_service_date(service_date: str) -> str | None:
        try:
            return datetime.date.fromisoformat(service_date).strftime("%A")
        except ValueError:
            return None

    @staticmethod
    def _normalize_lookup_text(value: str) -> str:
        cleaned = _NON_ALPHANUMERIC_PATTERN.sub(" ", value.casefold()).strip()
        return " ".join(cleaned.split())

    def _selected_saved_address(self) -> BookingAssistantSavedAddressOption | None:
        selected_saved_address_id = self._as_optional_int(
            self._draft.get("selected_saved_address_id")
        )
        if selected_saved_address_id is None:
            return None
        saved_address_options = self._as_saved_address_options(
            self._draft.get("saved_address_options")
        )
        return next(
            (
                option
                for option in saved_address_options
                if option["assignment_id"] == selected_saved_address_id
            ),
            None,
        )

    def _resolve_saved_address_option(
        self,
        *,
        assignment_id: int | None,
        label: str | None,
        query: str | None,
        use_default: bool,
    ) -> BookingAssistantSavedAddressOption:
        saved_address_options = self._as_saved_address_options(
            self._draft.get("saved_address_options")
        )
        if not saved_address_options:
            raise SavedAddressSelectionError.missing_saved_addresses()

        if assignment_id is not None:
            selected = next(
                (
                    option
                    for option in saved_address_options
                    if option["assignment_id"] == assignment_id
                ),
                None,
            )
            if selected is None:
                raise SavedAddressSelectionError.unknown_assignment_id(assignment_id)
            return selected

        if use_default:
            default_saved_address = next(
                (option for option in saved_address_options if option["is_default"]),
                None,
            )
            if default_saved_address is None:
                raise SavedAddressSelectionError.missing_default()
            return default_saved_address

        normalized_label = (
            self._normalize_lookup_text(label) if isinstance(label, str) else ""
        )
        if normalized_label:
            label_matches = [
                option
                for option in saved_address_options
                if self._normalize_lookup_text(option["label"]) == normalized_label
            ]
            if len(label_matches) == 1:
                return label_matches[0]
            if len(label_matches) > 1:
                raise SavedAddressSelectionError.ambiguous_label()

        normalized_query = (
            self._normalize_lookup_text(query) if isinstance(query, str) else ""
        )
        if normalized_query:
            if normalized_query in _DEFAULT_ADDRESS_QUERY_TOKENS:
                return self._resolve_saved_address_option(
                    assignment_id=None,
                    label=None,
                    query=None,
                    use_default=True,
                )
            query_matches = [
                option
                for option in saved_address_options
                if (
                    normalized_query
                    in self._normalize_lookup_text(
                        " ".join(
                            part
                            for part in (
                                option["label"],
                                option["summary"],
                                option["address_instructions"] or "",
                            )
                            if part
                        )
                    )
                    or self._normalize_lookup_text(option["label"]) in normalized_query
                )
            ]
            if len(query_matches) == 1:
                return query_matches[0]
            if len(query_matches) > 1:
                raise SavedAddressSelectionError.ambiguous_query()
            raise SavedAddressSelectionError.unknown_query(query or "")

        raise SavedAddressSelectionError.missing_selection_inputs()

    def _enforce_saved_address_constraints(self, changes: dict[str, object]) -> None:
        saved_address_options = self._as_saved_address_options(
            self._draft.get("saved_address_options")
        )
        valid_saved_address_ids = {
            option["assignment_id"] for option in saved_address_options
        }
        selected_saved_address_id = self._as_optional_int(
            self._draft.get("selected_saved_address_id")
        )
        if (
            selected_saved_address_id is not None
            and selected_saved_address_id not in valid_saved_address_ids
        ):
            self._draft.pop("selected_saved_address_id", None)
            changes["selected_saved_address_id"] = None
            if self._draft.get("service_address_confirmed") is True:
                self._draft["service_address_confirmed"] = False
                changes["service_address_confirmed"] = False
