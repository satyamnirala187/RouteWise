"""phase 5 (production UI M7): account_events, the audit log of account changes

Revision ID: 0008
Revises: 0007
Create Date: 2026-12-22
"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

revision: str = '0008'
down_revision: str | None = '0007'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        'account_events',
        sa.Column('id', sa.BigInteger(), autoincrement=True, primary_key=True),
        sa.Column('at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('actor_id', sa.UUID(), sa.ForeignKey('users.id'), nullable=True),
        sa.Column('action', sa.String(length=16), nullable=False),
        sa.Column('user_id', sa.UUID(), sa.ForeignKey('users.id'), nullable=False),
        sa.CheckConstraint("action IN ('create','set_password','deactivate','reactivate')", name='ck_account_events_action'),
    )


def downgrade() -> None:
    op.drop_table('account_events')
