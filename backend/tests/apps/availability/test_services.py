import datetime
from types import SimpleNamespace
from typing import cast

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from backend.apps.availability.schemas import AvailabilityDayView, AvailabilitySlot
from backend.apps.availability.services import AvailabilityService
from backend.apps.users.models import CleanerProfileModel


@pytest.mark.asyncio
async def test_check_availability_reuses_precomputed_day_view() -> None:
    target_date = datetime.date(2026, 3, 20)
    day_view = AvailabilityDayView(
        date=target_date,
        day_name="Friday",
        is_working=True,
        source="weekly",
        start_hour=9,
        end_hour=11,
        slots=[
            AvailabilitySlot(hour=9, label="9:00 AM"),
            AvailabilitySlot(hour=10, label="10:00 AM"),
        ],
    )

    class _TestAvailabilityService(AvailabilityService):
        def __init__(self) -> None:
            super().__init__(cast(AsyncSession, object()))
            self.require_cleaner_calls: list[int] = []
            self.build_day_view_calls: list[tuple[int, datetime.date]] = []
            self.list_booked_hours_calls: list[tuple[int, datetime.date]] = []

        async def _require_cleaner_profile_by_id(
            self,
            *,
            cleaner_id: int,
        ) -> CleanerProfileModel:
            self.require_cleaner_calls.append(cleaner_id)
            return cast("CleanerProfileModel", SimpleNamespace(id=12))

        async def _build_day_view(
            self,
            *,
            cleaner_profile_id: int,
            target_date: datetime.date,
        ) -> AvailabilityDayView:
            self.build_day_view_calls.append((cleaner_profile_id, target_date))
            return day_view

        async def _list_booked_hours(
            self,
            *,
            cleaner_profile_id: int,
            target_date: datetime.date,
        ) -> list[int]:
            self.list_booked_hours_calls.append((cleaner_profile_id, target_date))
            return [10]

    service = _TestAvailabilityService()

    response = await service.check_availability(cleaner_id=12, target_date=target_date)

    assert [slot.hour for slot in response.slots] == [9]
    assert service.require_cleaner_calls == [12]
    assert service.build_day_view_calls == [(12, target_date)]
    assert service.list_booked_hours_calls == [(12, target_date)]
