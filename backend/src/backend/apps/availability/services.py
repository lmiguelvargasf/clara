import datetime
from collections.abc import Sequence

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.apps.availability.models import (
    AvailabilityOverrideModel,
    WeeklyScheduleModel,
)
from backend.apps.availability.schemas import (
    AvailabilityCheckResponse,
    AvailabilityDayView,
    AvailabilityDeleteResponse,
    AvailabilityDisplayResponse,
    AvailabilityOverrideItem,
    AvailabilityOverrideUpsert,
    AvailabilitySlot,
    WeeklyAvailabilityDay,
    WeeklyAvailabilityInput,
)
from backend.apps.bookings.models import BookingSlotModel
from backend.apps.users.models import CleanerProfileModel, UserModel, UserType

_DAY_NAMES = {
    0: "Sunday",
    1: "Monday",
    2: "Tuesday",
    3: "Wednesday",
    4: "Thursday",
    5: "Friday",
    6: "Saturday",
}
_MONDAY_FIRST_DAY_ORDER = (1, 2, 3, 4, 5, 6, 0)


class AvailabilityError(ValueError):
    pass


class AvailabilityValidationError(AvailabilityError):
    @classmethod
    def invalid_day_of_week(cls, day_of_week: int) -> AvailabilityValidationError:
        return cls(f"day_of_week must be between 0 and 6. Received: {day_of_week}.")

    @classmethod
    def duplicate_day_of_week(cls, day_of_week: int) -> AvailabilityValidationError:
        return cls(f"Weekly schedule contains duplicate day_of_week={day_of_week}.")

    @classmethod
    def invalid_hour_range(
        cls,
        *,
        start_hour: int | None,
        end_hour: int | None,
    ) -> AvailabilityValidationError:
        return cls(
            "Hours must be whole-hour values where start_hour is between 0 and 23, "
            "end_hour is between 1 and 24, and start_hour is earlier than end_hour. "
            f"Received start_hour={start_hour}, end_hour={end_hour}."
        )

    @classmethod
    def weekly_hours_required(cls) -> AvailabilityValidationError:
        return cls("Active weekly schedule days require both start_hour and end_hour.")

    @classmethod
    def weekly_hours_must_be_empty(cls) -> AvailabilityValidationError:
        return cls(
            "Inactive weekly schedule days must not include start_hour or end_hour."
        )

    @classmethod
    def override_hours_required(cls) -> AvailabilityValidationError:
        return cls("Working overrides require both start_hour and end_hour.")

    @classmethod
    def override_hours_must_be_empty(cls) -> AvailabilityValidationError:
        return cls("Unavailable overrides must not include start_hour or end_hour.")

    @classmethod
    def invalid_date_range(
        cls,
        *,
        start_date: datetime.date,
        end_date: datetime.date,
    ) -> AvailabilityValidationError:
        return cls(
            "end_date must be on or after start_date. "
            f"Received start_date={start_date.isoformat()}, "
            f"end_date={end_date.isoformat()}."
        )


class AvailabilityAccessError(AvailabilityError):
    @classmethod
    def cleaner_profile_required(cls) -> AvailabilityAccessError:
        return cls("Availability is only available for cleaner accounts.")


class AvailabilityNotFoundError(AvailabilityError):
    @classmethod
    def cleaner_not_found(cls, *, cleaner_id: int) -> AvailabilityNotFoundError:
        return cls(f"Cleaner not found: {cleaner_id}.")

    @classmethod
    def override_not_found(
        cls,
        *,
        override_id: int,
    ) -> AvailabilityNotFoundError:
        return cls(f"Availability override not found: {override_id}.")


def _day_of_week_for_date(value: datetime.date) -> int:
    return (value.weekday() + 1) % 7


def _day_sort_key(day_of_week: int) -> int:
    return _MONDAY_FIRST_DAY_ORDER.index(day_of_week)


def _day_name(day_of_week: int) -> str:
    day_name = _DAY_NAMES.get(day_of_week)
    if day_name is None:
        raise AvailabilityValidationError.invalid_day_of_week(day_of_week)
    return day_name


def _format_hour_label(hour: int) -> str:
    normalized_hour = hour % 24
    suffix = "AM" if normalized_hour < 12 else "PM"
    display_hour = normalized_hour % 12 or 12
    return f"{display_hour}:00 {suffix}"


def _build_slots(
    *,
    start_hour: int | None,
    end_hour: int | None,
) -> list[AvailabilitySlot]:
    if start_hour is None or end_hour is None:
        return []
    return [
        AvailabilitySlot(hour=hour, label=_format_hour_label(hour))
        for hour in range(start_hour, end_hour)
    ]


class AvailabilityService:
    def __init__(self, db_session: AsyncSession) -> None:
        self.db_session = db_session

    @staticmethod
    def require_cleaner_profile(user: UserModel) -> CleanerProfileModel:
        if user.user_type is not UserType.CLEANER or user.cleaner_profile is None:
            raise AvailabilityAccessError.cleaner_profile_required()
        return user.cleaner_profile

    async def list_weekly_schedule(
        self,
        *,
        cleaner_profile_id: int,
    ) -> list[WeeklyAvailabilityDay]:
        rows = await self.db_session.scalars(
            select(WeeklyScheduleModel).where(
                WeeklyScheduleModel.cleaner_profile_id == cleaner_profile_id
            )
        )
        by_day = {row.day_of_week: row for row in rows}
        return [
            self._serialize_weekly_day(day_of_week=day, row=by_day.get(day))
            for day in _MONDAY_FIRST_DAY_ORDER
        ]

    async def upsert_weekly_schedule(
        self,
        *,
        cleaner_profile: CleanerProfileModel,
        schedules: Sequence[WeeklyAvailabilityInput],
    ) -> list[WeeklyAvailabilityDay]:
        seen_days: set[int] = set()
        existing_rows = await self.db_session.scalars(
            select(WeeklyScheduleModel).where(
                WeeklyScheduleModel.cleaner_profile_id == cleaner_profile.id
            )
        )
        existing_by_day = {row.day_of_week: row for row in existing_rows}

        for schedule in schedules:
            self._validate_day_of_week(schedule.day_of_week)
            if schedule.day_of_week in seen_days:
                raise AvailabilityValidationError.duplicate_day_of_week(
                    schedule.day_of_week
                )
            seen_days.add(schedule.day_of_week)
            self._validate_weekly_schedule_input(schedule)

            row = existing_by_day.get(schedule.day_of_week)
            if row is None:
                row = WeeklyScheduleModel(
                    cleaner_profile_id=cleaner_profile.id,
                    day_of_week=schedule.day_of_week,
                )
                self.db_session.add(row)
                existing_by_day[schedule.day_of_week] = row

            row.is_active = schedule.is_active
            row.start_hour = schedule.start_hour if schedule.is_active else None
            row.end_hour = schedule.end_hour if schedule.is_active else None

        await self.db_session.commit()
        return await self.list_weekly_schedule(cleaner_profile_id=cleaner_profile.id)

    async def list_overrides(
        self,
        *,
        cleaner_profile_id: int,
        start_date: datetime.date | None = None,
        end_date: datetime.date | None = None,
    ) -> list[AvailabilityOverrideItem]:
        if start_date is not None and end_date is not None and end_date < start_date:
            raise AvailabilityValidationError.invalid_date_range(
                start_date=start_date,
                end_date=end_date,
            )
        query = select(AvailabilityOverrideModel).where(
            AvailabilityOverrideModel.cleaner_profile_id == cleaner_profile_id
        )
        if start_date is not None:
            query = query.where(AvailabilityOverrideModel.override_date >= start_date)
        if end_date is not None:
            query = query.where(AvailabilityOverrideModel.override_date <= end_date)
        rows = await self.db_session.scalars(
            query.order_by(AvailabilityOverrideModel.override_date)
        )
        return [self._serialize_override(row) for row in rows]

    async def upsert_override(
        self,
        *,
        cleaner_profile: CleanerProfileModel,
        override: AvailabilityOverrideUpsert,
    ) -> AvailabilityOverrideItem:
        self._validate_override_input(override)
        row = await self.db_session.scalar(
            select(AvailabilityOverrideModel).where(
                AvailabilityOverrideModel.cleaner_profile_id == cleaner_profile.id,
                AvailabilityOverrideModel.override_date == override.date,
            )
        )
        if row is None:
            row = AvailabilityOverrideModel(
                cleaner_profile_id=cleaner_profile.id,
                override_date=override.date,
            )
            self.db_session.add(row)

        row.is_working = override.is_working
        row.start_hour = override.start_hour if override.is_working else None
        row.end_hour = override.end_hour if override.is_working else None

        await self.db_session.commit()
        await self.db_session.refresh(row)
        return self._serialize_override(row)

    async def delete_override(
        self,
        *,
        cleaner_profile: CleanerProfileModel,
        override_id: int,
    ) -> AvailabilityDeleteResponse:
        row = await self.db_session.scalar(
            select(AvailabilityOverrideModel).where(
                AvailabilityOverrideModel.id == override_id,
                AvailabilityOverrideModel.cleaner_profile_id == cleaner_profile.id,
            )
        )
        if row is None:
            raise AvailabilityNotFoundError.override_not_found(override_id=override_id)

        await self.db_session.delete(row)
        await self.db_session.commit()
        return AvailabilityDeleteResponse(deleted=True)

    async def check_availability(
        self,
        *,
        cleaner_id: int,
        target_date: datetime.date,
    ) -> AvailabilityCheckResponse:
        cleaner_profile = await self._require_cleaner_profile_by_id(
            cleaner_id=cleaner_id
        )
        day_view = await self._build_day_view(
            cleaner_profile_id=cleaner_profile.id,
            target_date=target_date,
        )
        open_slots = await self._build_open_slots(
            cleaner_profile_id=cleaner_profile.id,
            target_date=target_date,
            day_view=day_view,
        )
        return AvailabilityCheckResponse(
            cleaner_id=cleaner_profile.id,
            date=day_view.date,
            day_name=day_view.day_name,
            is_working=day_view.is_working,
            source=day_view.source,
            start_hour=day_view.start_hour,
            end_hour=day_view.end_hour,
            slots=open_slots,
        )

    async def build_display(
        self,
        *,
        cleaner_id: int,
        start_date: datetime.date | None = None,
        end_date: datetime.date | None = None,
    ) -> AvailabilityDisplayResponse:
        cleaner_profile = await self._require_cleaner_profile_by_id(
            cleaner_id=cleaner_id
        )
        resolved_start_date, resolved_end_date = self._resolve_date_range(
            start_date=start_date,
            end_date=end_date,
        )
        weekly_rows = await self.db_session.scalars(
            select(WeeklyScheduleModel).where(
                WeeklyScheduleModel.cleaner_profile_id == cleaner_profile.id
            )
        )
        weekly_by_day = {row.day_of_week: row for row in weekly_rows}

        override_rows = await self.db_session.scalars(
            select(AvailabilityOverrideModel).where(
                AvailabilityOverrideModel.cleaner_profile_id == cleaner_profile.id,
                AvailabilityOverrideModel.override_date >= resolved_start_date,
                AvailabilityOverrideModel.override_date <= resolved_end_date,
            )
        )
        override_by_date = {row.override_date: row for row in override_rows}
        booked_slot_rows = await self.db_session.scalars(
            select(BookingSlotModel).where(
                BookingSlotModel.cleaner_profile_id == cleaner_profile.id,
                BookingSlotModel.service_date >= resolved_start_date,
                BookingSlotModel.service_date <= resolved_end_date,
            )
        )
        booked_hours_by_date: dict[datetime.date, set[int]] = {}
        for row in booked_slot_rows:
            booked_hours_by_date.setdefault(row.service_date, set()).add(row.hour)

        schedule: list[AvailabilityDayView] = []
        current_date = resolved_start_date
        while current_date <= resolved_end_date:
            day_of_week = _day_of_week_for_date(current_date)
            override_row = override_by_date.get(current_date)
            if override_row is not None:
                schedule.append(self._serialize_day_view_from_override(override_row))
            else:
                schedule.append(
                    self._serialize_day_view_from_weekly(
                        date=current_date,
                        row=weekly_by_day.get(day_of_week),
                    )
                )
            schedule[-1].slots = [
                slot
                for slot in schedule[-1].slots
                if slot.hour not in booked_hours_by_date.get(current_date, set())
            ]
            current_date += datetime.timedelta(days=1)

        return AvailabilityDisplayResponse(
            cleaner_id=cleaner_profile.id,
            schedule=schedule,
        )

    async def _build_day_view(
        self,
        *,
        cleaner_profile_id: int,
        target_date: datetime.date,
    ) -> AvailabilityDayView:
        override_row = await self.db_session.scalar(
            select(AvailabilityOverrideModel).where(
                AvailabilityOverrideModel.cleaner_profile_id == cleaner_profile_id,
                AvailabilityOverrideModel.override_date == target_date,
            )
        )
        if override_row is not None:
            return self._serialize_day_view_from_override(override_row)

        weekly_row = await self.db_session.scalar(
            select(WeeklyScheduleModel).where(
                WeeklyScheduleModel.cleaner_profile_id == cleaner_profile_id,
                WeeklyScheduleModel.day_of_week == _day_of_week_for_date(target_date),
            )
        )
        return self._serialize_day_view_from_weekly(date=target_date, row=weekly_row)

    async def get_open_slot_hours(
        self,
        *,
        cleaner_id: int,
        target_date: datetime.date,
    ) -> list[int]:
        cleaner_profile = await self._require_cleaner_profile_by_id(
            cleaner_id=cleaner_id
        )
        open_slots = await self._build_open_slots(
            cleaner_profile_id=cleaner_profile.id,
            target_date=target_date,
        )
        return [slot.hour for slot in open_slots]

    async def _list_booked_hours(
        self,
        *,
        cleaner_profile_id: int,
        target_date: datetime.date,
    ) -> list[int]:
        booked_hours = await self.db_session.scalars(
            select(BookingSlotModel.hour).where(
                BookingSlotModel.cleaner_profile_id == cleaner_profile_id,
                BookingSlotModel.service_date == target_date,
            )
        )
        return list(booked_hours)

    async def _build_open_slots(
        self,
        *,
        cleaner_profile_id: int,
        target_date: datetime.date,
        day_view: AvailabilityDayView | None = None,
    ) -> list[AvailabilitySlot]:
        resolved_day_view = day_view or await self._build_day_view(
            cleaner_profile_id=cleaner_profile_id,
            target_date=target_date,
        )
        booked_hour_set = set(
            await self._list_booked_hours(
                cleaner_profile_id=cleaner_profile_id,
                target_date=target_date,
            )
        )
        return [
            slot for slot in resolved_day_view.slots if slot.hour not in booked_hour_set
        ]

    async def _require_cleaner_profile_by_id(
        self,
        *,
        cleaner_id: int,
    ) -> CleanerProfileModel:
        cleaner_profile = await self.db_session.get(CleanerProfileModel, cleaner_id)
        if cleaner_profile is None:
            raise AvailabilityNotFoundError.cleaner_not_found(cleaner_id=cleaner_id)
        return cleaner_profile

    @staticmethod
    def _resolve_date_range(
        *,
        start_date: datetime.date | None,
        end_date: datetime.date | None,
    ) -> tuple[datetime.date, datetime.date]:
        resolved_start_date = start_date or datetime.datetime.now(datetime.UTC).date()
        resolved_end_date = end_date or (
            resolved_start_date + datetime.timedelta(days=6)
        )
        if resolved_end_date < resolved_start_date:
            raise AvailabilityValidationError.invalid_date_range(
                start_date=resolved_start_date,
                end_date=resolved_end_date,
            )
        return resolved_start_date, resolved_end_date

    @staticmethod
    def _validate_day_of_week(day_of_week: int) -> None:
        if day_of_week < 0 or day_of_week > 6:
            raise AvailabilityValidationError.invalid_day_of_week(day_of_week)

    @classmethod
    def _validate_hour_range(
        cls,
        *,
        start_hour: int | None,
        end_hour: int | None,
    ) -> None:
        if (
            start_hour is None
            or end_hour is None
            or start_hour < 0
            or start_hour > 23
            or end_hour < 1
            or end_hour > 24
            or start_hour >= end_hour
        ):
            raise AvailabilityValidationError.invalid_hour_range(
                start_hour=start_hour,
                end_hour=end_hour,
            )

    @classmethod
    def _validate_weekly_schedule_input(cls, schedule: WeeklyAvailabilityInput) -> None:
        if schedule.is_active:
            if schedule.start_hour is None or schedule.end_hour is None:
                raise AvailabilityValidationError.weekly_hours_required()
            cls._validate_hour_range(
                start_hour=schedule.start_hour,
                end_hour=schedule.end_hour,
            )
            return

        if schedule.start_hour is not None or schedule.end_hour is not None:
            raise AvailabilityValidationError.weekly_hours_must_be_empty()

    @classmethod
    def _validate_override_input(cls, override: AvailabilityOverrideUpsert) -> None:
        if override.is_working:
            if override.start_hour is None or override.end_hour is None:
                raise AvailabilityValidationError.override_hours_required()
            cls._validate_hour_range(
                start_hour=override.start_hour,
                end_hour=override.end_hour,
            )
            return

        if override.start_hour is not None or override.end_hour is not None:
            raise AvailabilityValidationError.override_hours_must_be_empty()

    @staticmethod
    def _serialize_weekly_day(
        *,
        day_of_week: int,
        row: WeeklyScheduleModel | None,
    ) -> WeeklyAvailabilityDay:
        return WeeklyAvailabilityDay(
            day_of_week=day_of_week,
            day_name=_day_name(day_of_week),
            is_active=row.is_active if row is not None else False,
            start_hour=row.start_hour if row is not None else None,
            end_hour=row.end_hour if row is not None else None,
        )

    @staticmethod
    def _serialize_override(row: AvailabilityOverrideModel) -> AvailabilityOverrideItem:
        return AvailabilityOverrideItem(
            id=row.id,
            date=row.override_date,
            day_name=_day_name(_day_of_week_for_date(row.override_date)),
            is_working=row.is_working,
            start_hour=row.start_hour,
            end_hour=row.end_hour,
        )

    @staticmethod
    def _serialize_day_view_from_weekly(
        *,
        date: datetime.date,
        row: WeeklyScheduleModel | None,
    ) -> AvailabilityDayView:
        start_hour = row.start_hour if row is not None and row.is_active else None
        end_hour = row.end_hour if row is not None and row.is_active else None
        return AvailabilityDayView(
            date=date,
            day_name=_day_name(_day_of_week_for_date(date)),
            is_working=start_hour is not None and end_hour is not None,
            source="weekly",
            start_hour=start_hour,
            end_hour=end_hour,
            slots=_build_slots(start_hour=start_hour, end_hour=end_hour),
        )

    @staticmethod
    def _serialize_day_view_from_override(
        row: AvailabilityOverrideModel,
    ) -> AvailabilityDayView:
        start_hour = row.start_hour if row.is_working else None
        end_hour = row.end_hour if row.is_working else None
        return AvailabilityDayView(
            date=row.override_date,
            day_name=_day_name(_day_of_week_for_date(row.override_date)),
            is_working=row.is_working,
            source="override",
            start_hour=start_hour,
            end_hour=end_hour,
            slots=_build_slots(start_hour=start_hour, end_hour=end_hour),
        )
