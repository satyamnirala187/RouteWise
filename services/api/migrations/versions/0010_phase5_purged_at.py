"""phase 5: delivery_rounds.purged_at, when a round's customer details were deleted (30-day retention)

Revision ID: 0010
Revises: 0009
Create Date: 2026-12-24
"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

revision: str = '0010'
down_revision: str | None = '0009'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column('delivery_rounds', sa.Column('purged_at', sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column('delivery_rounds', 'purged_at')
