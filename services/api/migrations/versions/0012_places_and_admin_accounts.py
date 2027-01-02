"""places A and B for riders and rounds, order quantity, and temporary passwords

Existing riders and rounds get no place and existing orders no quantity: nobody recorded them, so nothing is made up.

Revision ID: 0012
Revises: 0011
Create Date: 2027-01-02
"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

revision: str = '0012'
down_revision: str | None = '0011'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column('users', sa.Column('must_change_password', sa.Boolean(), server_default=sa.text('false'), nullable=False))
    op.add_column('riders', sa.Column('place', sa.String(length=1), nullable=True))
    op.create_check_constraint('ck_riders_place', 'riders', "place IN ('A','B')")
    op.add_column('delivery_rounds', sa.Column('place', sa.String(length=1), nullable=True))
    op.create_check_constraint('ck_rounds_place', 'delivery_rounds', "place IN ('A','B')")
    op.add_column('orders', sa.Column('quantity', sa.Integer(), nullable=True))
    op.create_check_constraint('ck_orders_quantity', 'orders', 'quantity BETWEEN 1 AND 9999')


def downgrade() -> None:
    op.drop_column('orders', 'quantity')   # PostgreSQL drops each column's check with it
    op.drop_column('delivery_rounds', 'place')
    op.drop_column('riders', 'place')
    op.drop_column('users', 'must_change_password')
