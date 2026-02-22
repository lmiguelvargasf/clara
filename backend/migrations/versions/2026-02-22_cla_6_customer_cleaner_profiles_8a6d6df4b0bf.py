"""cla-6 customer/cleaner profiles

Revision ID: 8a6d6df4b0bf
Revises: 5c9d7140c62b
Create Date: 2026-02-22 00:00:00.000000

"""

import datetime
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
revision = "8a6d6df4b0bf"
down_revision = "5c9d7140c62b"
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


def _user_type_enum() -> sa.Enum:
    return sa.Enum("admin", "customer", "cleaner", name="user_type", native_enum=False)


def _customer_status_enum() -> sa.Enum:
    return sa.Enum(
        "active",
        "pending",
        "suspended",
        "closed",
        name="customer_status",
        native_enum=False,
    )


def _cleaner_background_check_status_enum() -> sa.Enum:
    return sa.Enum(
        "verified",
        "pending",
        "rejected",
        name="cleaner_background_check_status",
        native_enum=False,
    )


def schema_upgrades() -> None:
    user_type_enum = _user_type_enum()
    customer_status_enum = _customer_status_enum()
    cleaner_status_enum = _cleaner_background_check_status_enum()

    op.add_column("user", sa.Column("user_type", user_type_enum, nullable=True))

    op.create_table(
        "customer_profile",
        sa.Column(
            "id",
            sa.BigInteger().with_variant(sa.Integer(), "sqlite"),
            sa.Identity(always=False, start=1, increment=1),
            nullable=False,
        ),
        sa.Column("user_id", sa.BigInteger(), nullable=False),
        sa.Column("phone_number", sa.String(length=32), nullable=True),
        sa.Column("cleaning_address", sa.Text(), nullable=True),
        sa.Column("profile_picture_url", sa.String(length=2048), nullable=True),
        sa.Column("status", customer_status_enum, nullable=False),
        sa.Column("created_at", sa.DateTimeUTC(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTimeUTC(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["user.id"]),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_customer_profile")),
    )
    with op.batch_alter_table("customer_profile", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_customer_profile_user_id"), ["user_id"], unique=True
        )
        batch_op.create_index(
            batch_op.f("ix_customer_profile_status"), ["status"], unique=False
        )

    with op.batch_alter_table("user", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_user_user_type"), ["user_type"], unique=False
        )

    op.create_table(
        "cleaner_profile",
        sa.Column(
            "id",
            sa.BigInteger().with_variant(sa.Integer(), "sqlite"),
            sa.Identity(always=False, start=1, increment=1),
            nullable=False,
        ),
        sa.Column("user_id", sa.BigInteger(), nullable=False),
        sa.Column("phone_number", sa.String(length=32), nullable=False),
        sa.Column("profile_picture_url", sa.String(length=2048), nullable=True),
        sa.Column("background_check_status", cleaner_status_enum, nullable=False),
        sa.Column("identity_document_number", sa.String(length=128), nullable=False),
        sa.Column(
            "identity_document_picture_url", sa.String(length=2048), nullable=False
        ),
        sa.Column("average_rating", sa.Numeric(precision=3, scale=2), nullable=True),
        sa.Column("background_check_consent", sa.Boolean(), nullable=False),
        sa.Column("bio", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTimeUTC(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTimeUTC(timezone=True), nullable=False),
        sa.CheckConstraint(
            "average_rating IS NULL OR (average_rating >= 0 AND average_rating <= 5)",
            name="ck_cleaner_profile_average_rating_range",
        ),
        sa.ForeignKeyConstraint(["user_id"], ["user.id"]),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_cleaner_profile")),
    )
    with op.batch_alter_table("cleaner_profile", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_cleaner_profile_user_id"), ["user_id"], unique=True
        )
        batch_op.create_index(
            batch_op.f("ix_cleaner_profile_background_check_status"),
            ["background_check_status"],
            unique=False,
        )


def schema_downgrades() -> None:
    with op.batch_alter_table("cleaner_profile", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_cleaner_profile_background_check_status"))
        batch_op.drop_index(batch_op.f("ix_cleaner_profile_user_id"))
    op.drop_table("cleaner_profile")

    with op.batch_alter_table("customer_profile", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_customer_profile_status"))
        batch_op.drop_index(batch_op.f("ix_customer_profile_user_id"))
    op.drop_table("customer_profile")

    with op.batch_alter_table("user", schema=None) as batch_op:
        batch_op.drop_constraint("ck_user_is_admin_matches_user_type", type_="check")
        batch_op.drop_index(batch_op.f("ix_user_user_type"))
        batch_op.drop_column("user_type")


def data_upgrades() -> None:
    now = datetime.datetime.now(datetime.UTC)
    bind = op.get_bind()

    bind.execute(
        sa.text(
            """
            UPDATE "user"
            SET user_type = CASE
                WHEN is_admin THEN :admin_type
                ELSE :customer_type
            END
            """
        ),
        {"admin_type": "admin", "customer_type": "customer"},
    )

    bind.execute(
        sa.text(
            """
            INSERT INTO customer_profile (
                user_id,
                phone_number,
                cleaning_address,
                profile_picture_url,
                status,
                created_at,
                updated_at
            )
            SELECT
                id,
                NULL,
                NULL,
                NULL,
                :active_status,
                :now_value,
                :now_value
            FROM "user"
            WHERE user_type = :customer_type
            """
        ),
        {
            "active_status": "active",
            "customer_type": "customer",
            "now_value": now,
        },
    )

    with op.batch_alter_table("user", schema=None) as batch_op:
        batch_op.alter_column("user_type", nullable=False)
        batch_op.create_check_constraint(
            "ck_user_is_admin_matches_user_type",
            "is_admin = (user_type = 'admin')",
        )


def data_downgrades() -> None:
    """No-op data downgrade."""
