"""phase 5: orders can be closed as Not delivered with a reason; a new round starts in equal mode

Revision ID: 0011
Revises: 0010
Create Date: 2026-12-24
"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

revision: str = '0011'
down_revision: str | None = '0010'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column('orders', sa.Column('not_delivered_reason', sa.String(length=200), nullable=True))
    op.drop_constraint('ck_orders_status', 'orders', type_='check')
    op.create_check_constraint('ck_orders_status', 'orders', "status IN ('Pending','Postponed','Completed','Not delivered')")
    op.create_check_constraint('ck_orders_reason_only_when_not_delivered', 'orders', "status = 'Not delivered' OR not_delivered_reason IS NULL")
    op.alter_column('delivery_rounds', 'mode', server_default=sa.text("'equal'"))


def downgrade() -> None:
    op.alter_column('delivery_rounds', 'mode', server_default=sa.text("'smart'"))
    op.drop_constraint('ck_orders_reason_only_when_not_delivered', 'orders', type_='check')
    op.drop_constraint('ck_orders_status', 'orders', type_='check')
    # The older release knows no closed order. Postponed is the nearest true status: never Completed.
    op.execute("UPDATE orders SET status = 'Postponed' WHERE status = 'Not delivered'")
    op.create_check_constraint('ck_orders_status', 'orders', "status IN ('Pending','Postponed','Completed')")
    op.drop_column('orders', 'not_delivered_reason')
