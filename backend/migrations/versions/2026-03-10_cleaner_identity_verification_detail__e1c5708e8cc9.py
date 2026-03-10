"""cleaner identity verification detail fields

Revision ID: e1c5708e8cc9
Revises: 8316a07aadaa
Create Date: 2026-03-10 12:19:54.034496

"""

import warnings
from typing import TYPE_CHECKING

import sqlalchemy as sa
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

# revision identifiers, used by Alembic.
revision = "e1c5708e8cc9"
down_revision = "8316a07aadaa"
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
                "automated_identity_verification_is_government_identity_document",
                sa.Boolean(),
                nullable=True,
            )
        )
        batch_op.add_column(
            sa.Column(
                "automated_identity_verification_document_is_legible",
                sa.Boolean(),
                nullable=True,
            )
        )
        batch_op.add_column(
            sa.Column(
                "automated_identity_verification_submitted_identity_number_matches",
                sa.Boolean(),
                nullable=True,
            )
        )
        batch_op.add_column(
            sa.Column(
                "automated_identity_verification_detected_identity_document_number",
                sa.String(length=128),
                nullable=True,
            )
        )
        batch_op.add_column(
            sa.Column(
                "automated_identity_verification_applicant_name_matches",
                sa.Boolean(),
                nullable=True,
            )
        )
        batch_op.add_column(
            sa.Column(
                "automated_identity_verification_reasons",
                sa.Text(),
                nullable=True,
            )
        )


def schema_downgrades() -> None:
    with op.batch_alter_table("cleaner_profile", schema=None) as batch_op:
        batch_op.drop_column("automated_identity_verification_reasons")
        batch_op.drop_column("automated_identity_verification_applicant_name_matches")
        batch_op.drop_column(
            "automated_identity_verification_detected_identity_document_number"
        )
        batch_op.drop_column(
            "automated_identity_verification_submitted_identity_number_matches"
        )
        batch_op.drop_column("automated_identity_verification_document_is_legible")
        batch_op.drop_column(
            "automated_identity_verification_is_government_identity_document"
        )


def data_upgrades() -> None:
    pass


def data_downgrades() -> None:
    pass
