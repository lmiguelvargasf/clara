"""cla-48-multi-booking-photos

Revision ID: 31339f39344f
Revises: 9cf8f0fdd0a7
Create Date: 2026-03-15 09:24:55.694816
"""

import warnings

import sqlalchemy as sa
from alembic import op

__all__ = [
    "data_downgrades",
    "data_upgrades",
    "downgrade",
    "schema_downgrades",
    "schema_upgrades",
    "upgrade",
]

# revision identifiers, used by Alembic.
revision = "31339f39344f"
down_revision = "9cf8f0fdd0a7"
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
    with op.batch_alter_table("booking", schema=None) as batch_op:
        batch_op.add_column(
            sa.Column("cleaning_photo_storage_uris_json", sa.JSON(), nullable=True)
        )


def schema_downgrades() -> None:
    with op.batch_alter_table("booking", schema=None) as batch_op:
        batch_op.drop_column("cleaning_photo_storage_uris_json")


def data_upgrades() -> None:
    pass


def data_downgrades() -> None:
    pass
