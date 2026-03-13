"""add bookings and payments

Revision ID: e565ff0b9a94
Revises: e1c5708e8cc9
Create Date: 2026-03-12 17:59:18.759226
"""

import warnings

import sqlalchemy as sa
from advanced_alchemy.types import DateTimeUTC
from alembic import op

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
revision = "e565ff0b9a94"
down_revision = "e1c5708e8cc9"
branch_labels = None
depends_on = None


def _booking_status_enum() -> sa.Enum:
    return sa.Enum(
        "pending_payment",
        "confirmed",
        "completed",
        "cancelled",
        "refunded",
        name="booking_status",
        native_enum=False,
    )


def _payment_status_enum() -> sa.Enum:
    return sa.Enum(
        "pending",
        "succeeded",
        "expired",
        "refunded",
        name="payment_status",
        native_enum=False,
    )


def _payout_status_enum() -> sa.Enum:
    return sa.Enum(
        "succeeded",
        "failed",
        name="payout_status",
        native_enum=False,
    )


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
    booking_status_enum = _booking_status_enum()
    payment_status_enum = _payment_status_enum()
    payout_status_enum = _payout_status_enum()

    op.create_table(
        "stripe_event",
        sa.Column(
            "id",
            sa.BigInteger().with_variant(sa.Integer(), "sqlite"),
            sa.Identity(always=False, start=1, increment=1),
            nullable=False,
        ),
        sa.Column("stripe_event_id", sa.String(length=255), nullable=False),
        sa.Column("event_type", sa.String(length=255), nullable=False),
        sa.Column("stripe_account_id", sa.String(length=255), nullable=True),
        sa.Column("livemode", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("payload_json", sa.JSON(), nullable=False),
        sa.Column("processed_at", sa.DateTimeUTC(timezone=True), nullable=True),
        sa.Column("processing_error", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTimeUTC(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTimeUTC(timezone=True), nullable=False),
        sa.CheckConstraint(
            "char_length(event_type) > 0",
            name="ck_stripe_event_type_non_empty",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_stripe_event")),
    )
    with op.batch_alter_table("stripe_event", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_stripe_event_event_type"), ["event_type"], unique=False
        )
        batch_op.create_index(
            batch_op.f("ix_stripe_event_stripe_account_id"),
            ["stripe_account_id"],
            unique=False,
        )
        batch_op.create_index(
            batch_op.f("ix_stripe_event_stripe_event_id"),
            ["stripe_event_id"],
            unique=True,
        )

    op.create_table(
        "booking",
        sa.Column(
            "id",
            sa.BigInteger().with_variant(sa.Integer(), "sqlite"),
            sa.Identity(always=False, start=1, increment=1),
            nullable=False,
        ),
        sa.Column("customer_profile_id", sa.BigInteger(), nullable=False),
        sa.Column("cleaner_profile_id", sa.BigInteger(), nullable=False),
        sa.Column("service_date", sa.Date(), nullable=False),
        sa.Column("start_hour", sa.Integer(), nullable=False),
        sa.Column("end_hour", sa.Integer(), nullable=False),
        sa.Column("duration_hours", sa.Integer(), nullable=False),
        sa.Column("address_line1", sa.String(length=255), nullable=False),
        sa.Column("address_line2", sa.String(length=255), nullable=True),
        sa.Column("city", sa.String(length=255), nullable=False),
        sa.Column("state", sa.String(length=255), nullable=False),
        sa.Column("postal_code", sa.String(length=32), nullable=False),
        sa.Column("country_code", sa.String(length=2), nullable=False),
        sa.Column("formatted", sa.Text(), nullable=True),
        sa.Column("address_instructions", sa.Text(), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("status", booking_status_enum, nullable=False),
        sa.Column("currency", sa.String(length=3), nullable=False),
        sa.Column("quoted_hourly_rate_cents", sa.Integer(), nullable=False),
        sa.Column("gross_amount_cents", sa.Integer(), nullable=False),
        sa.Column("platform_fee_cents", sa.Integer(), nullable=False),
        sa.Column("cleaner_payout_cents", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTimeUTC(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTimeUTC(timezone=True), nullable=False),
        sa.CheckConstraint(
            "char_length(country_code) = 2 AND country_code = upper(country_code)",
            name="ck_booking_country_code_iso2_upper",
        ),
        sa.CheckConstraint(
            "char_length(currency) = 3 AND currency = upper(currency)",
            name="ck_booking_currency_iso3_upper",
        ),
        sa.CheckConstraint(
            "cleaner_payout_cents >= 0",
            name="ck_booking_cleaner_payout_non_negative",
        ),
        sa.CheckConstraint(
            "duration_hours > 0",
            name="ck_booking_duration_positive",
        ),
        sa.CheckConstraint(
            "end_hour >= 1 AND end_hour <= 24",
            name="ck_booking_end_hour_range",
        ),
        sa.CheckConstraint(
            "gross_amount_cents > 0",
            name="ck_booking_gross_positive",
        ),
        sa.CheckConstraint(
            "platform_fee_cents + cleaner_payout_cents = gross_amount_cents",
            name="ck_booking_amount_split_matches_gross",
        ),
        sa.CheckConstraint(
            "platform_fee_cents >= 0",
            name="ck_booking_platform_fee_non_negative",
        ),
        sa.CheckConstraint(
            "start_hour < end_hour",
            name="ck_booking_hour_order",
        ),
        sa.CheckConstraint(
            "start_hour >= 0 AND start_hour <= 23",
            name="ck_booking_start_hour_range",
        ),
        sa.ForeignKeyConstraint(["cleaner_profile_id"], ["cleaner_profile.id"]),
        sa.ForeignKeyConstraint(["customer_profile_id"], ["customer_profile.id"]),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_booking")),
    )
    with op.batch_alter_table("booking", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_booking_cleaner_profile_id"),
            ["cleaner_profile_id"],
            unique=False,
        )
        batch_op.create_index(
            batch_op.f("ix_booking_customer_profile_id"),
            ["customer_profile_id"],
            unique=False,
        )
        batch_op.create_index(
            batch_op.f("ix_booking_service_date"), ["service_date"], unique=False
        )
        batch_op.create_index(batch_op.f("ix_booking_status"), ["status"], unique=False)

    op.create_table(
        "booking_slot",
        sa.Column(
            "id",
            sa.BigInteger().with_variant(sa.Integer(), "sqlite"),
            sa.Identity(always=False, start=1, increment=1),
            nullable=False,
        ),
        sa.Column("booking_id", sa.BigInteger(), nullable=False),
        sa.Column("cleaner_profile_id", sa.BigInteger(), nullable=False),
        sa.Column("service_date", sa.Date(), nullable=False),
        sa.Column("hour", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTimeUTC(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTimeUTC(timezone=True), nullable=False),
        sa.CheckConstraint(
            "hour >= 0 AND hour <= 23", name="ck_booking_slot_hour_range"
        ),
        sa.ForeignKeyConstraint(["booking_id"], ["booking.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["cleaner_profile_id"], ["cleaner_profile.id"]),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_booking_slot")),
        sa.UniqueConstraint(
            "cleaner_profile_id",
            "service_date",
            "hour",
            name="uq_booking_slot_cleaner_date_hour",
        ),
    )
    with op.batch_alter_table("booking_slot", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_booking_slot_booking_id"), ["booking_id"], unique=False
        )
        batch_op.create_index(
            batch_op.f("ix_booking_slot_cleaner_profile_id"),
            ["cleaner_profile_id"],
            unique=False,
        )
        batch_op.create_index(
            batch_op.f("ix_booking_slot_service_date"),
            ["service_date"],
            unique=False,
        )

    op.create_table(
        "payment",
        sa.Column(
            "id",
            sa.BigInteger().with_variant(sa.Integer(), "sqlite"),
            sa.Identity(always=False, start=1, increment=1),
            nullable=False,
        ),
        sa.Column("booking_id", sa.BigInteger(), nullable=False),
        sa.Column("status", payment_status_enum, nullable=False),
        sa.Column("stripe_checkout_session_id", sa.String(length=255), nullable=True),
        sa.Column("stripe_payment_intent_id", sa.String(length=255), nullable=True),
        sa.Column("stripe_charge_id", sa.String(length=255), nullable=True),
        sa.Column("amount_cents", sa.Integer(), nullable=False),
        sa.Column("currency", sa.String(length=3), nullable=False),
        sa.Column("checkout_url", sa.String(length=2048), nullable=True),
        sa.Column("paid_at", sa.DateTimeUTC(timezone=True), nullable=True),
        sa.Column("refunded_at", sa.DateTimeUTC(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTimeUTC(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTimeUTC(timezone=True), nullable=False),
        sa.CheckConstraint("amount_cents > 0", name="ck_payment_amount_positive"),
        sa.CheckConstraint(
            "char_length(currency) = 3 AND currency = upper(currency)",
            name="ck_payment_currency_iso3_upper",
        ),
        sa.ForeignKeyConstraint(["booking_id"], ["booking.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_payment")),
    )
    with op.batch_alter_table("payment", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_payment_booking_id"), ["booking_id"], unique=True
        )
        batch_op.create_index(batch_op.f("ix_payment_status"), ["status"], unique=False)
        batch_op.create_index(
            batch_op.f("ix_payment_stripe_charge_id"),
            ["stripe_charge_id"],
            unique=True,
        )
        batch_op.create_index(
            batch_op.f("ix_payment_stripe_checkout_session_id"),
            ["stripe_checkout_session_id"],
            unique=True,
        )
        batch_op.create_index(
            batch_op.f("ix_payment_stripe_payment_intent_id"),
            ["stripe_payment_intent_id"],
            unique=True,
        )

    op.create_table(
        "payout",
        sa.Column(
            "id",
            sa.BigInteger().with_variant(sa.Integer(), "sqlite"),
            sa.Identity(always=False, start=1, increment=1),
            nullable=False,
        ),
        sa.Column("booking_id", sa.BigInteger(), nullable=False),
        sa.Column("cleaner_profile_id", sa.BigInteger(), nullable=False),
        sa.Column("status", payout_status_enum, nullable=False),
        sa.Column("amount_cents", sa.Integer(), nullable=False),
        sa.Column("currency", sa.String(length=3), nullable=False),
        sa.Column("stripe_transfer_id", sa.String(length=255), nullable=True),
        sa.Column("paid_at", sa.DateTimeUTC(timezone=True), nullable=True),
        sa.Column("failure_reason", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTimeUTC(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTimeUTC(timezone=True), nullable=False),
        sa.CheckConstraint("amount_cents > 0", name="ck_payout_amount_positive"),
        sa.CheckConstraint(
            "char_length(currency) = 3 AND currency = upper(currency)",
            name="ck_payout_currency_iso3_upper",
        ),
        sa.ForeignKeyConstraint(["booking_id"], ["booking.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["cleaner_profile_id"], ["cleaner_profile.id"]),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_payout")),
    )
    with op.batch_alter_table("payout", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_payout_booking_id"), ["booking_id"], unique=True
        )
        batch_op.create_index(
            batch_op.f("ix_payout_cleaner_profile_id"),
            ["cleaner_profile_id"],
            unique=False,
        )
        batch_op.create_index(batch_op.f("ix_payout_status"), ["status"], unique=False)
        batch_op.create_index(
            batch_op.f("ix_payout_stripe_transfer_id"),
            ["stripe_transfer_id"],
            unique=True,
        )

    with op.batch_alter_table("cleaner_profile", schema=None) as batch_op:
        batch_op.add_column(sa.Column("hourly_rate_cents", sa.Integer(), nullable=True))
        batch_op.add_column(
            sa.Column(
                "currency",
                sa.String(length=3),
                nullable=False,
                server_default="USD",
            )
        )
        batch_op.add_column(
            sa.Column("stripe_account_id", sa.String(length=255), nullable=True)
        )
        batch_op.add_column(
            sa.Column(
                "stripe_charges_enabled",
                sa.Boolean(),
                nullable=False,
                server_default=sa.false(),
            )
        )
        batch_op.add_column(
            sa.Column(
                "stripe_payouts_enabled",
                sa.Boolean(),
                nullable=False,
                server_default=sa.false(),
            )
        )
        batch_op.create_index(
            batch_op.f("ix_cleaner_profile_stripe_account_id"),
            ["stripe_account_id"],
            unique=True,
        )
        batch_op.create_check_constraint(
            "ck_cleaner_profile_hourly_rate_positive",
            "hourly_rate_cents IS NULL OR hourly_rate_cents > 0",
        )
        batch_op.create_check_constraint(
            "ck_cleaner_profile_currency_iso3_upper",
            "char_length(currency) = 3 AND currency = upper(currency)",
        )

    with op.batch_alter_table("cleaner_profile", schema=None) as batch_op:
        batch_op.alter_column("currency", server_default=None)
        batch_op.alter_column("stripe_charges_enabled", server_default=None)
        batch_op.alter_column("stripe_payouts_enabled", server_default=None)

    with op.batch_alter_table("customer_profile", schema=None) as batch_op:
        batch_op.add_column(
            sa.Column("stripe_customer_id", sa.String(length=255), nullable=True)
        )
        batch_op.create_index(
            batch_op.f("ix_customer_profile_stripe_customer_id"),
            ["stripe_customer_id"],
            unique=True,
        )


def schema_downgrades() -> None:
    with op.batch_alter_table("customer_profile", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_customer_profile_stripe_customer_id"))
        batch_op.drop_column("stripe_customer_id")

    with op.batch_alter_table("cleaner_profile", schema=None) as batch_op:
        batch_op.drop_constraint(
            "ck_cleaner_profile_currency_iso3_upper", type_="check"
        )
        batch_op.drop_constraint(
            "ck_cleaner_profile_hourly_rate_positive", type_="check"
        )
        batch_op.drop_index(batch_op.f("ix_cleaner_profile_stripe_account_id"))
        batch_op.drop_column("stripe_payouts_enabled")
        batch_op.drop_column("stripe_charges_enabled")
        batch_op.drop_column("stripe_account_id")
        batch_op.drop_column("currency")
        batch_op.drop_column("hourly_rate_cents")

    with op.batch_alter_table("payout", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_payout_stripe_transfer_id"))
        batch_op.drop_index(batch_op.f("ix_payout_status"))
        batch_op.drop_index(batch_op.f("ix_payout_cleaner_profile_id"))
        batch_op.drop_index(batch_op.f("ix_payout_booking_id"))
    op.drop_table("payout")

    with op.batch_alter_table("payment", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_payment_stripe_payment_intent_id"))
        batch_op.drop_index(batch_op.f("ix_payment_stripe_checkout_session_id"))
        batch_op.drop_index(batch_op.f("ix_payment_stripe_charge_id"))
        batch_op.drop_index(batch_op.f("ix_payment_status"))
        batch_op.drop_index(batch_op.f("ix_payment_booking_id"))
    op.drop_table("payment")

    with op.batch_alter_table("booking_slot", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_booking_slot_service_date"))
        batch_op.drop_index(batch_op.f("ix_booking_slot_cleaner_profile_id"))
        batch_op.drop_index(batch_op.f("ix_booking_slot_booking_id"))
    op.drop_table("booking_slot")

    with op.batch_alter_table("booking", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_booking_status"))
        batch_op.drop_index(batch_op.f("ix_booking_service_date"))
        batch_op.drop_index(batch_op.f("ix_booking_customer_profile_id"))
        batch_op.drop_index(batch_op.f("ix_booking_cleaner_profile_id"))
    op.drop_table("booking")

    with op.batch_alter_table("stripe_event", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_stripe_event_stripe_event_id"))
        batch_op.drop_index(batch_op.f("ix_stripe_event_stripe_account_id"))
        batch_op.drop_index(batch_op.f("ix_stripe_event_event_type"))
    op.drop_table("stripe_event")


def data_upgrades() -> None:
    """No-op data upgrade."""


def data_downgrades() -> None:
    """No-op data downgrade."""
