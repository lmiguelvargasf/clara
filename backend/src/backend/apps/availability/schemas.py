import datetime
from typing import Literal

from msgspec import Struct


class WeeklyAvailabilityInput(Struct, kw_only=True):
    day_of_week: int
    is_active: bool
    start_hour: int | None = None
    end_hour: int | None = None


class WeeklyAvailabilityDay(Struct, kw_only=True):
    day_of_week: int
    day_name: str
    is_active: bool
    start_hour: int | None = None
    end_hour: int | None = None


class AvailabilityOverrideUpsert(Struct, kw_only=True):
    date: datetime.date
    is_working: bool
    start_hour: int | None = None
    end_hour: int | None = None


class AvailabilityOverrideItem(Struct, kw_only=True):
    id: int
    date: datetime.date
    day_name: str
    is_working: bool
    start_hour: int | None = None
    end_hour: int | None = None


class AvailabilitySlot(Struct, kw_only=True):
    hour: int
    label: str


class AvailabilityDayView(Struct, kw_only=True):
    date: datetime.date
    day_name: str
    is_working: bool
    source: Literal["weekly", "override"]
    slots: list[AvailabilitySlot]
    start_hour: int | None = None
    end_hour: int | None = None


class AvailabilityCheckResponse(Struct, kw_only=True):
    cleaner_id: int
    date: datetime.date
    day_name: str
    is_working: bool
    source: Literal["weekly", "override"]
    slots: list[AvailabilitySlot]
    start_hour: int | None = None
    end_hour: int | None = None


class AvailabilityDisplayResponse(Struct, kw_only=True):
    cleaner_id: int
    schedule: list[AvailabilityDayView]


class AvailabilityDeleteResponse(Struct, kw_only=True):
    deleted: bool
