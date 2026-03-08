"""cla_39_cleaner_availability_module

Revision ID: 7a201ee62ef8
Revises: 463a7d5bd8b0
Create Date: 2026-03-07 21:15:33.455831

"""

import warnings
from typing import TYPE_CHECKING

import sqlalchemy as sa
from advanced_alchemy.types import DateTimeUTC
from alembic import op

if TYPE_CHECKING:
    pass

__all__ = [
    "data_downgrades",
    "data_upgrades",
    "downgrade",
    "schema_downgrades",
    "schema_upgrades",
    "upgrade",
]

sa.DateTimeUTC = DateTimeUTC

# revision identifiers, used by Alembic.
revision = "7a201ee62ef8"
down_revision = "463a7d5bd8b0"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with warnings.catch_warnings():
        warnings.filterwarnings("ignore", category=UserWarning)
        with op.get_context().autocommit_block():
            schema_upgrades()
            data_upgrades()


def downgrade() -> None:
    with warnings.catch_warnings():
        warnings.filterwarnings("ignore", category=UserWarning)
        with op.get_context().autocommit_block():
            data_downgrades()
            schema_downgrades()


def schema_upgrades() -> None:
    op.create_table(
        "availability_override",
        sa.Column(
            "id",
            sa.BigInteger().with_variant(sa.Integer(), "sqlite"),
            sa.Identity(always=False, start=1, increment=1),
            nullable=False,
        ),
        sa.Column("cleaner_profile_id", sa.BigInteger(), nullable=False),
        sa.Column("override_date", sa.Date(), nullable=False),
        sa.Column("is_working", sa.Boolean(), nullable=False),
        sa.Column("start_hour", sa.Integer(), nullable=True),
        sa.Column("end_hour", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTimeUTC(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTimeUTC(timezone=True), nullable=False),
        sa.CheckConstraint(
            "(start_hour IS NULL OR (start_hour >= 0 AND start_hour <= 23))",
            name="ck_availability_override_start_hour_range",
        ),
        sa.CheckConstraint(
            "(end_hour IS NULL OR (end_hour >= 1 AND end_hour <= 24))",
            name="ck_availability_override_end_hour_range",
        ),
        sa.CheckConstraint(
            (
                "(is_working = false AND start_hour IS NULL AND end_hour IS NULL) "
                "OR (is_working = true AND start_hour IS NOT NULL AND end_hour IS "
                "NOT NULL)"
            ),
            name="ck_availability_override_hours_match_working_state",
        ),
        sa.CheckConstraint(
            "(start_hour IS NULL OR end_hour IS NULL OR start_hour < end_hour)",
            name="ck_availability_override_hour_order",
        ),
        sa.ForeignKeyConstraint(
            ["cleaner_profile_id"],
            ["cleaner_profile.id"],
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_availability_override")),
        sa.UniqueConstraint(
            "cleaner_profile_id",
            "override_date",
            name="uq_availability_override_cleaner_date",
        ),
    )
    with op.batch_alter_table("availability_override", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_availability_override_cleaner_profile_id"),
            ["cleaner_profile_id"],
            unique=False,
        )

    op.create_table(
        "weekly_schedule",
        sa.Column(
            "id",
            sa.BigInteger().with_variant(sa.Integer(), "sqlite"),
            sa.Identity(always=False, start=1, increment=1),
            nullable=False,
        ),
        sa.Column("cleaner_profile_id", sa.BigInteger(), nullable=False),
        sa.Column("day_of_week", sa.Integer(), nullable=False),
        sa.Column("start_hour", sa.Integer(), nullable=True),
        sa.Column("end_hour", sa.Integer(), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTimeUTC(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTimeUTC(timezone=True), nullable=False),
        sa.CheckConstraint(
            "day_of_week >= 0 AND day_of_week <= 6",
            name="ck_weekly_schedule_day_of_week_range",
        ),
        sa.CheckConstraint(
            "(start_hour IS NULL OR (start_hour >= 0 AND start_hour <= 23))",
            name="ck_weekly_schedule_start_hour_range",
        ),
        sa.CheckConstraint(
            "(end_hour IS NULL OR (end_hour >= 1 AND end_hour <= 24))",
            name="ck_weekly_schedule_end_hour_range",
        ),
        sa.CheckConstraint(
            (
                "(is_active = false AND start_hour IS NULL AND end_hour IS NULL) OR "
                "(is_active = true AND start_hour IS NOT NULL AND end_hour IS NOT NULL)"
            ),
            name="ck_weekly_schedule_hours_match_active_state",
        ),
        sa.CheckConstraint(
            "(start_hour IS NULL OR end_hour IS NULL OR start_hour < end_hour)",
            name="ck_weekly_schedule_hour_order",
        ),
        sa.ForeignKeyConstraint(
            ["cleaner_profile_id"],
            ["cleaner_profile.id"],
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_weekly_schedule")),
        sa.UniqueConstraint(
            "cleaner_profile_id",
            "day_of_week",
            name="uq_weekly_schedule_cleaner_day",
        ),
    )
    with op.batch_alter_table("weekly_schedule", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_weekly_schedule_cleaner_profile_id"),
            ["cleaner_profile_id"],
            unique=False,
        )


def schema_downgrades() -> None:
    with op.batch_alter_table("weekly_schedule", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_weekly_schedule_cleaner_profile_id"))
    op.drop_table("weekly_schedule")

    with op.batch_alter_table("availability_override", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_availability_override_cleaner_profile_id"))
    op.drop_table("availability_override")


def data_upgrades() -> None:
    pass


def data_downgrades() -> None:
    pass
