"""add_addresses_domain

Revision ID: 463a7d5bd8b0
Revises: 8a6d6df4b0bf
Create Date: 2026-02-22 13:44:20.384372

"""

import datetime
import warnings

import sqlalchemy as sa
from advanced_alchemy.types import DateTimeUTC
from alembic import op
from geoalchemy2 import Geography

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
revision = "463a7d5bd8b0"
down_revision = "8a6d6df4b0bf"
branch_labels = None
depends_on = None

POSTGIS_EXTENSION_REQUIRED_MESSAGE = (
    "The PostGIS extension is required before applying this migration. "
    "Install it in the target database with a privileged role "
    "(for example: CREATE EXTENSION postgis) and re-run the migration."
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


def _address_owner_kind_enum() -> sa.Enum:
    return sa.Enum(
        "customer_profile",
        "cleaner_profile",
        name="address_owner_kind",
        native_enum=False,
    )


def _address_label_enum() -> sa.Enum:
    return sa.Enum(
        "home",
        "work",
        "other",
        name="address_label",
        native_enum=False,
    )


def _require_postgis_extension() -> None:
    bind = op.get_bind()
    postgis_installed = bind.scalar(
        sa.text("SELECT 1 FROM pg_extension WHERE extname = 'postgis'")
    )
    if postgis_installed:
        return
    raise RuntimeError(POSTGIS_EXTENSION_REQUIRED_MESSAGE)


def schema_upgrades() -> None:
    address_owner_kind_enum = _address_owner_kind_enum()
    address_label_enum = _address_label_enum()

    _require_postgis_extension()

    op.create_table(
        "address",
        sa.Column(
            "id",
            sa.BigInteger().with_variant(sa.Integer(), "sqlite"),
            sa.Identity(always=False, start=1, increment=1),
            nullable=False,
        ),
        sa.Column("line1", sa.String(length=255), nullable=False),
        sa.Column("line2", sa.String(length=255), nullable=True),
        sa.Column("line3", sa.String(length=255), nullable=True),
        sa.Column("city", sa.String(length=255), nullable=False),
        sa.Column("state", sa.String(length=255), nullable=True),
        sa.Column("postal_code", sa.String(length=32), nullable=True),
        sa.Column("country_code", sa.String(length=2), nullable=False),
        sa.Column("formatted", sa.Text(), nullable=True),
        sa.Column(
            "location",
            Geography(geometry_type="POINT", srid=4326, spatial_index=False),
            nullable=True,
        ),
        sa.Column("created_at", sa.DateTimeUTC(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTimeUTC(timezone=True), nullable=False),
        sa.Column("deleted_at", sa.DateTimeUTC(timezone=True), nullable=True),
        sa.CheckConstraint(
            "char_length(country_code) = 2 AND country_code = upper(country_code)",
            name="ck_address_country_code_iso2_upper",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_address")),
    )
    with op.batch_alter_table("address", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_address_deleted_at"), ["deleted_at"])
    op.create_index(
        "ix_address_location_gist",
        "address",
        ["location"],
        unique=False,
        postgresql_using="gist",
        postgresql_where=sa.text("location IS NOT NULL"),
    )

    op.create_table(
        "address_owner",
        sa.Column(
            "id",
            sa.BigInteger().with_variant(sa.Integer(), "sqlite"),
            sa.Identity(always=False, start=1, increment=1),
            nullable=False,
        ),
        sa.Column("owner_kind", address_owner_kind_enum, nullable=False),
        sa.Column("customer_profile_id", sa.BigInteger(), nullable=True),
        sa.Column("cleaner_profile_id", sa.BigInteger(), nullable=True),
        sa.Column("created_at", sa.DateTimeUTC(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTimeUTC(timezone=True), nullable=False),
        sa.CheckConstraint(
            (
                "(customer_profile_id IS NOT NULL AND cleaner_profile_id IS NULL) OR "
                "(customer_profile_id IS NULL AND cleaner_profile_id IS NOT NULL)"
            ),
            name="ck_address_owner_exactly_one_owner",
        ),
        sa.CheckConstraint(
            (
                "("
                "owner_kind = 'customer_profile' "
                "AND customer_profile_id IS NOT NULL "
                "AND cleaner_profile_id IS NULL"
                ") OR ("
                "owner_kind = 'cleaner_profile' "
                "AND cleaner_profile_id IS NOT NULL "
                "AND customer_profile_id IS NULL"
                ")"
            ),
            name="ck_address_owner_kind_matches_owner_fk",
        ),
        sa.ForeignKeyConstraint(
            ["customer_profile_id"],
            ["customer_profile.id"],
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["cleaner_profile_id"],
            ["cleaner_profile.id"],
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_address_owner")),
    )
    with op.batch_alter_table("address_owner", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_address_owner_owner_kind"), ["owner_kind"])
        batch_op.create_index(
            batch_op.f("ix_address_owner_customer_profile_id"),
            ["customer_profile_id"],
            unique=True,
        )
        batch_op.create_index(
            batch_op.f("ix_address_owner_cleaner_profile_id"),
            ["cleaner_profile_id"],
            unique=True,
        )

    op.create_table(
        "address_assignment",
        sa.Column(
            "id",
            sa.BigInteger().with_variant(sa.Integer(), "sqlite"),
            sa.Identity(always=False, start=1, increment=1),
            nullable=False,
        ),
        sa.Column("address_owner_id", sa.BigInteger(), nullable=False),
        sa.Column("address_id", sa.BigInteger(), nullable=False),
        sa.Column("label", address_label_enum, nullable=False),
        sa.Column("is_default", sa.Boolean(), nullable=False),
        sa.Column("instructions", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTimeUTC(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTimeUTC(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["address_owner_id"],
            ["address_owner.id"],
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["address_id"],
            ["address.id"],
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_address_assignment")),
        sa.UniqueConstraint(
            "address_owner_id",
            "address_id",
            name="uq_address_assignment_owner_address",
        ),
    )
    with op.batch_alter_table("address_assignment", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_address_assignment_address_owner_id"),
            ["address_owner_id"],
            unique=False,
        )
        batch_op.create_index(
            batch_op.f("ix_address_assignment_address_id"),
            ["address_id"],
            unique=False,
        )
    op.create_index(
        "uq_address_assignment_one_default_per_owner",
        "address_assignment",
        ["address_owner_id"],
        unique=True,
        postgresql_where=sa.text("is_default"),
    )

    with op.batch_alter_table("customer_profile", schema=None) as batch_op:
        batch_op.drop_column("cleaning_address")


def schema_downgrades() -> None:
    with op.batch_alter_table("customer_profile", schema=None) as batch_op:
        batch_op.add_column(sa.Column("cleaning_address", sa.Text(), nullable=True))

    op.drop_index(
        "uq_address_assignment_one_default_per_owner",
        table_name="address_assignment",
        postgresql_where=sa.text("is_default"),
    )
    with op.batch_alter_table("address_assignment", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_address_assignment_address_id"))
        batch_op.drop_index(batch_op.f("ix_address_assignment_address_owner_id"))
    op.drop_table("address_assignment")

    with op.batch_alter_table("address_owner", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_address_owner_cleaner_profile_id"))
        batch_op.drop_index(batch_op.f("ix_address_owner_customer_profile_id"))
        batch_op.drop_index(batch_op.f("ix_address_owner_owner_kind"))
    op.drop_table("address_owner")

    op.drop_index(
        "ix_address_location_gist",
        table_name="address",
        postgresql_using="gist",
        postgresql_where=sa.text("location IS NOT NULL"),
    )
    with op.batch_alter_table("address", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_address_deleted_at"))
    op.drop_table("address")


def data_upgrades() -> None:
    now = datetime.datetime.now(datetime.UTC)
    bind = op.get_bind()

    bind.execute(
        sa.text(
            """
            INSERT INTO address_owner (
                owner_kind,
                customer_profile_id,
                cleaner_profile_id,
                created_at,
                updated_at
            )
            SELECT :owner_kind, cp.id, NULL, :now_value, :now_value
            FROM customer_profile AS cp
            """
        ),
        {
            "owner_kind": "customer_profile",
            "now_value": now,
        },
    )

    bind.execute(
        sa.text(
            """
            INSERT INTO address_owner (
                owner_kind,
                customer_profile_id,
                cleaner_profile_id,
                created_at,
                updated_at
            )
            SELECT :owner_kind, NULL, clp.id, :now_value, :now_value
            FROM cleaner_profile AS clp
            """
        ),
        {
            "owner_kind": "cleaner_profile",
            "now_value": now,
        },
    )


def data_downgrades() -> None:
    """No-op data downgrade."""
