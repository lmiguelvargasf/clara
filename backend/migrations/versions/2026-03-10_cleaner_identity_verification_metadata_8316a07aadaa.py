"""cleaner identity verification metadata

Revision ID: 8316a07aadaa
Revises: 7a201ee62ef8
Create Date: 2026-03-10 10:05:18.176752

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
revision = "8316a07aadaa"
down_revision = "7a201ee62ef8"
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
    with op.batch_alter_table("cleaner_profile", schema=None) as batch_op:
        batch_op.add_column(
            sa.Column(
                "automated_identity_verification_at",
                sa.DateTimeUTC(timezone=True),
                nullable=True,
            )
        )
        batch_op.add_column(
            sa.Column(
                "automated_identity_verification_confidence",
                sa.Float(),
                nullable=True,
            )
        )
        batch_op.add_column(
            sa.Column(
                "automated_identity_verification_summary",
                sa.Text(),
                nullable=True,
            )
        )


def schema_downgrades() -> None:
    with op.batch_alter_table("cleaner_profile", schema=None) as batch_op:
        batch_op.drop_column("automated_identity_verification_summary")
        batch_op.drop_column("automated_identity_verification_confidence")
        batch_op.drop_column("automated_identity_verification_at")


def data_upgrades() -> None:
    pass


def data_downgrades() -> None:
    pass
