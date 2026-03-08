import datetime

from litestar import Controller, Request, delete, get, post
from litestar.exceptions import HTTPException
from litestar.params import Parameter
from sqlalchemy.ext.asyncio import AsyncSession

from backend.apps.availability.schemas import (
    AvailabilityCheckResponse,
    AvailabilityDeleteResponse,
    AvailabilityDisplayResponse,
    AvailabilityOverrideItem,
    AvailabilityOverrideUpsert,
    WeeklyAvailabilityDay,
    WeeklyAvailabilityInput,
)
from backend.apps.availability.services import (
    AvailabilityAccessError,
    AvailabilityNotFoundError,
    AvailabilityService,
    AvailabilityValidationError,
)
from backend.apps.users.models import UserModel
from backend.apps.users.services import UserService


def _require_user(request: Request) -> UserModel:
    user = request.user
    if not isinstance(user, UserModel):
        raise HTTPException(status_code=401, detail="User is not authenticated")
    return user


async def _require_authenticated_cleaner(
    request: Request,
    users_service: UserService,
) -> UserModel:
    user = _require_user(request)
    db_user = await users_service.get_authenticated_user(user.id)
    if db_user is None:
        raise HTTPException(status_code=401, detail="User is not authenticated")
    return db_user


def _parse_iso_date(*, value: str, field_name: str) -> datetime.date:
    try:
        return datetime.date.fromisoformat(value)
    except ValueError:
        raise HTTPException(
            status_code=400,
            detail=f"{field_name} must be a valid ISO date.",
        ) from None


class AvailabilityController(Controller):
    path = "/api/availability"

    @get(path="/weekly")
    async def get_my_weekly_schedule(
        self,
        request: Request,
        db_session: AsyncSession,
    ) -> list[WeeklyAvailabilityDay]:
        users_service = UserService(db_session)
        db_user = await _require_authenticated_cleaner(request, users_service)
        availability_service = AvailabilityService(db_session)
        try:
            cleaner_profile = availability_service.require_cleaner_profile(db_user)
        except AvailabilityAccessError as exc:
            raise HTTPException(status_code=403, detail=str(exc)) from None

        return await availability_service.list_weekly_schedule(
            cleaner_profile_id=cleaner_profile.id
        )

    @post(path="/weekly", status_code=200)
    async def upsert_my_weekly_schedule(
        self,
        request: Request,
        db_session: AsyncSession,
        data: list[WeeklyAvailabilityInput],
    ) -> list[WeeklyAvailabilityDay]:
        users_service = UserService(db_session)
        db_user = await _require_authenticated_cleaner(request, users_service)
        availability_service = AvailabilityService(db_session)
        try:
            cleaner_profile = availability_service.require_cleaner_profile(db_user)
            return await availability_service.upsert_weekly_schedule(
                cleaner_profile=cleaner_profile,
                schedules=data,
            )
        except AvailabilityAccessError as exc:
            raise HTTPException(status_code=403, detail=str(exc)) from None
        except AvailabilityValidationError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from None

    @get(path="/override")
    async def list_my_overrides(
        self,
        request: Request,
        db_session: AsyncSession,
        start_date: str | None = Parameter(query="start_date", default=None),
        end_date: str | None = Parameter(query="end_date", default=None),
    ) -> list[AvailabilityOverrideItem]:
        users_service = UserService(db_session)
        db_user = await _require_authenticated_cleaner(request, users_service)
        availability_service = AvailabilityService(db_session)
        try:
            cleaner_profile = availability_service.require_cleaner_profile(db_user)
        except AvailabilityAccessError as exc:
            raise HTTPException(status_code=403, detail=str(exc)) from None

        parsed_start_date = (
            _parse_iso_date(value=start_date, field_name="start_date")
            if start_date is not None
            else datetime.datetime.now(datetime.UTC).date()
        )
        parsed_end_date = (
            _parse_iso_date(value=end_date, field_name="end_date")
            if end_date is not None
            else None
        )
        try:
            return await availability_service.list_overrides(
                cleaner_profile_id=cleaner_profile.id,
                start_date=parsed_start_date,
                end_date=parsed_end_date,
            )
        except AvailabilityValidationError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from None

    @post(path="/override", status_code=200)
    async def upsert_my_override(
        self,
        request: Request,
        db_session: AsyncSession,
        data: AvailabilityOverrideUpsert,
    ) -> AvailabilityOverrideItem:
        users_service = UserService(db_session)
        db_user = await _require_authenticated_cleaner(request, users_service)
        availability_service = AvailabilityService(db_session)
        try:
            cleaner_profile = availability_service.require_cleaner_profile(db_user)
            return await availability_service.upsert_override(
                cleaner_profile=cleaner_profile,
                override=data,
            )
        except AvailabilityAccessError as exc:
            raise HTTPException(status_code=403, detail=str(exc)) from None
        except AvailabilityValidationError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from None

    @delete(path="/override/{override_id:int}", status_code=200)
    async def delete_my_override(
        self,
        request: Request,
        db_session: AsyncSession,
        override_id: int = Parameter(title="Override ID"),
    ) -> AvailabilityDeleteResponse:
        users_service = UserService(db_session)
        db_user = await _require_authenticated_cleaner(request, users_service)
        availability_service = AvailabilityService(db_session)
        try:
            cleaner_profile = availability_service.require_cleaner_profile(db_user)
            return await availability_service.delete_override(
                cleaner_profile=cleaner_profile,
                override_id=override_id,
            )
        except AvailabilityAccessError as exc:
            raise HTTPException(status_code=403, detail=str(exc)) from None
        except AvailabilityNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from None

    @get(path="/check")
    async def check_availability(
        self,
        db_session: AsyncSession,
        cleaner_id: int = Parameter(query="cleaner_id", ge=1),
        date: str = Parameter(query="date"),
    ) -> AvailabilityCheckResponse:
        availability_service = AvailabilityService(db_session)
        try:
            return await availability_service.check_availability(
                cleaner_id=cleaner_id,
                target_date=_parse_iso_date(value=date, field_name="date"),
            )
        except AvailabilityNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from None

    @get(path="/display/{cleaner_id:int}")
    async def display_availability(
        self,
        db_session: AsyncSession,
        cleaner_id: int = Parameter(title="Cleaner Profile ID", ge=1),
        start_date: str | None = Parameter(query="start_date", default=None),
        end_date: str | None = Parameter(query="end_date", default=None),
    ) -> AvailabilityDisplayResponse:
        parsed_start_date = (
            _parse_iso_date(value=start_date, field_name="start_date")
            if start_date is not None
            else None
        )
        parsed_end_date = (
            _parse_iso_date(value=end_date, field_name="end_date")
            if end_date is not None
            else None
        )
        availability_service = AvailabilityService(db_session)
        try:
            return await availability_service.build_display(
                cleaner_id=cleaner_id,
                start_date=parsed_start_date,
                end_date=parsed_end_date,
            )
        except AvailabilityValidationError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from None
        except AvailabilityNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from None
