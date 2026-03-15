from collections.abc import Mapping
from typing import cast

from backend.apps.bookings.live_schemas import (
    BookingAssistantDraftPatch,
    BookingAssistantSavedAddressOption,
    BookingRecommendationLabel,
)
from backend.apps.bookings.services import BookingRecommendationContext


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
            "selected_saved_address_id": selected_saved_address_id,
            "selected_saved_address": selected_saved_address,
            "service_address_confirmed": (
                self._draft.get("service_address_confirmed") is True
            ),
        }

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
        if self._draft.get("has_service_address") is not True:
            missing.append("service_address")
        if (
            self._as_optional_int(self._draft.get("estimated_time_minutes")) is not None
            and self._draft.get("estimated_time_confirmed") is not True
        ):
            missing.append("estimated_time_confirmation")
        if self._draft.get("service_address_confirmed") is not True:
            missing.append("service_address_confirmation")
        return missing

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
            lines.append(f"- Service date: {service_date}")
        start_hour = self._as_optional_int(self._draft.get("start_hour"))
        end_hour = self._as_optional_int(self._draft.get("end_hour"))
        if start_hour is not None and end_hour is not None:
            lines.append(f"- Time window: {start_hour}:00 to {end_hour}:00")
        if (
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
        if self._draft.get("has_service_address") is True:
            lines.append("- Service address is complete in the booking form.")
        else:
            lines.append("- Service address is still missing in the booking form.")
        saved_address_options = self._as_saved_address_options(
            self._draft.get("saved_address_options")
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
        if self._draft.get("service_address_confirmed") is True:
            lines.append("- The customer has confirmed the current service address.")
        else:
            lines.append(
                "- The customer still needs to confirm the current service address."
            )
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
        if obstacles:
            lines.append("- Visible obstacles: " + ", ".join(obstacles))
        equipment = self._as_string_list(self._draft.get("special_equipment_needed"))
        if equipment:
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
