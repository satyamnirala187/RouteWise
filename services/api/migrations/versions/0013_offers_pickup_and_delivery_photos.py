"""riders go Online, answer round offers, confirm the pickup, and prove a delivery with a photo

Riders start Offline and switch themselves on. Riders already in a round count as having accepted it: they were never asked.

Revision ID: 0013
Revises: 0012
Create Date: 2027-01-02
"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

revision: str = '0013'
down_revision: str | None = '0012'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column('riders', sa.Column('online', sa.Boolean(), server_default=sa.text('false'), nullable=False))
    op.add_column('sessions', sa.Column('push_endpoint', sa.String(length=1000), nullable=True))
    op.add_column('round_riders', sa.Column('offer', sa.String(length=8), server_default=sa.text("'accepted'"), nullable=False))
    op.create_check_constraint('ck_round_riders_offer', 'round_riders', "offer IN ('open','accepted','rejected')")
    op.create_check_constraint('ck_round_riders_rejected_is_out', 'round_riders', "offer <> 'rejected' OR NOT participating")
    op.add_column('round_riders', sa.Column('picked_up_at', sa.DateTime(timezone=True), nullable=True))
    op.create_table(
        'delivery_photos',
        sa.Column('order_id', sa.UUID(), sa.ForeignKey('orders.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('rider_id', sa.UUID(), sa.ForeignKey('riders.id', ondelete='RESTRICT'), nullable=False),
        sa.Column('image', sa.LargeBinary(), nullable=False),
        sa.Column('taken_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('lat', sa.Double(), nullable=True),
        sa.Column('lng', sa.Double(), nullable=True),
        sa.Column('accuracy_m', sa.Double(), nullable=True),
        sa.Column('received_at', sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint('(lat IS NULL) = (lng IS NULL) AND (lat IS NULL) = (accuracy_m IS NULL)', name='ck_delivery_photos_position'),
    )


def downgrade() -> None:
    op.drop_table('delivery_photos')
    op.drop_column('round_riders', 'picked_up_at')
    op.drop_constraint('ck_round_riders_rejected_is_out', 'round_riders')
    op.drop_column('round_riders', 'offer')
    op.drop_column('sessions', 'push_endpoint')
    op.drop_column('riders', 'online')
