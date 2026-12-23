"""phase 5 (step 2B): status_operations, the riders' status changes the server has already accepted

Revision ID: 0009
Revises: 0008
Create Date: 2026-12-23
"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

revision: str = '0009'
down_revision: str | None = '0008'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        'status_operations',
        sa.Column('rider_id', sa.UUID(), sa.ForeignKey('riders.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('op_id', sa.UUID(), primary_key=True),
        sa.Column('order_id', sa.UUID(), sa.ForeignKey('orders.id', ondelete='CASCADE'), nullable=False, index=True),
        sa.Column('status', sa.String(length=16), nullable=False),
        sa.Column('version', sa.Integer(), nullable=False),
        sa.Column('at', sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    op.drop_table('status_operations')
