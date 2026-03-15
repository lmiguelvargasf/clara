"""cla-48-booking-flow-2

Revision ID: 9cf8f0fdd0a7
Revises: e565ff0b9a94
Create Date: 2026-03-14 18:37:40.988852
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
revision = "9cf8f0fdd0a7"
down_revision = "e565ff0b9a94"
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
            sa.Column(
                "cleaning_photo_storage_uri", sa.String(length=2048), nullable=True
            )
        )
        batch_op.add_column(
            sa.Column("cleaning_estimate_payload_json", sa.JSON(), nullable=True)
        )
        batch_op.add_column(sa.Column("mission_brief", sa.Text(), nullable=True))


def schema_downgrades() -> None:
    with op.batch_alter_table("booking", schema=None) as batch_op:
        batch_op.drop_column("mission_brief")
        batch_op.drop_column("cleaning_estimate_payload_json")
        batch_op.drop_column("cleaning_photo_storage_uri")


def data_upgrades() -> None:
    pass


def data_downgrades() -> None:
    pass
