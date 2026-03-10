import datetime
from typing import TYPE_CHECKING

from advanced_alchemy.base import IdentityAuditBase
from sqlalchemy import Boolean, CheckConstraint, ForeignKey, Integer, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

if TYPE_CHECKING:
    from backend.apps.users.models import CleanerProfileModel


class WeeklyScheduleModel(IdentityAuditBase):
    __tablename__ = "weekly_schedule"
    __table_args__ = (
        CheckConstraint(
            "day_of_week >= 0 AND day_of_week <= 6",
            name="ck_weekly_schedule_day_of_week_range",
        ),
        CheckConstraint(
            "(start_hour IS NULL OR (start_hour >= 0 AND start_hour <= 23))",
            name="ck_weekly_schedule_start_hour_range",
        ),
        CheckConstraint(
            "(end_hour IS NULL OR (end_hour >= 1 AND end_hour <= 24))",
            name="ck_weekly_schedule_end_hour_range",
        ),
        CheckConstraint(
            (
                "(is_active = false AND start_hour IS NULL AND end_hour IS NULL) OR "
                "(is_active = true AND start_hour IS NOT NULL AND end_hour IS NOT NULL)"
            ),
            name="ck_weekly_schedule_hours_match_active_state",
        ),
        CheckConstraint(
            "(start_hour IS NULL OR end_hour IS NULL OR start_hour < end_hour)",
            name="ck_weekly_schedule_hour_order",
        ),
        UniqueConstraint(
            "cleaner_profile_id",
            "day_of_week",
            name="uq_weekly_schedule_cleaner_day",
        ),
    )

    cleaner_profile_id: Mapped[int] = mapped_column(
        ForeignKey("cleaner_profile.id", ondelete="CASCADE"),
        index=True,
    )
    day_of_week: Mapped[int] = mapped_column(Integer)
    start_hour: Mapped[int | None] = mapped_column(Integer, default=None)
    end_hour: Mapped[int | None] = mapped_column(Integer, default=None)
    is_active: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    cleaner_profile: Mapped[CleanerProfileModel] = relationship(
        "CleanerProfileModel",
        back_populates="weekly_schedules",
        lazy="selectin",
        passive_deletes=True,
    )


class AvailabilityOverrideModel(IdentityAuditBase):
    __tablename__ = "availability_override"
    __table_args__ = (
        CheckConstraint(
            "(start_hour IS NULL OR (start_hour >= 0 AND start_hour <= 23))",
            name="ck_availability_override_start_hour_range",
        ),
        CheckConstraint(
            "(end_hour IS NULL OR (end_hour >= 1 AND end_hour <= 24))",
            name="ck_availability_override_end_hour_range",
        ),
        CheckConstraint(
            (
                "(is_working = false AND start_hour IS NULL AND end_hour IS NULL) "
                "OR (is_working = true AND start_hour IS NOT NULL AND end_hour IS "
                "NOT NULL)"
            ),
            name="ck_availability_override_hours_match_working_state",
        ),
        CheckConstraint(
            "(start_hour IS NULL OR end_hour IS NULL OR start_hour < end_hour)",
            name="ck_availability_override_hour_order",
        ),
        UniqueConstraint(
            "cleaner_profile_id",
            "override_date",
            name="uq_availability_override_cleaner_date",
        ),
    )

    cleaner_profile_id: Mapped[int] = mapped_column(
        ForeignKey("cleaner_profile.id", ondelete="CASCADE"),
        index=True,
    )
    override_date: Mapped[datetime.date]
    is_working: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    start_hour: Mapped[int | None] = mapped_column(Integer, default=None)
    end_hour: Mapped[int | None] = mapped_column(Integer, default=None)

    cleaner_profile: Mapped[CleanerProfileModel] = relationship(
        "CleanerProfileModel",
        back_populates="availability_overrides",
        lazy="selectin",
        passive_deletes=True,
    )
