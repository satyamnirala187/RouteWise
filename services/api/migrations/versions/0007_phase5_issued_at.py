"""phase 5 (production UI M5): delivery_rounds.issued_at

Riders see a round's routes and orders only once the admin has issued them (decision D2). A round
that already has a plan was visible to its riders before this migration, so it is backfilled as
issued at the time of its first plan: nobody loses a route they are delivering. Rounds without a
plan stay unissued.

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-22
"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

revision: str = '0007'
down_revision: str | None = '0006'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column('delivery_rounds', sa.Column('issued_at', sa.DateTime(timezone=True), nullable=True))
    op.execute("UPDATE delivery_rounds r SET issued_at = p.first_plan FROM "
               "(SELECT round_id, min(created_at) AS first_plan FROM route_plans GROUP BY round_id) p "
               "WHERE p.round_id = r.id")


def downgrade() -> None:
    op.drop_column('delivery_rounds', 'issued_at')
