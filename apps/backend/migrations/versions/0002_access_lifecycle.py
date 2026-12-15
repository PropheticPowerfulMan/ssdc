"""Persist request chronology and the original grant deadline.

Legacy requests have no known creation date: leave it NULL instead of inventing one.
"""
from alembic import op
import sqlalchemy as sa

revision = "0002"
down_revision = "0001"


def upgrade():
    op.add_column("access_requests", sa.Column("created_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("access_requests", sa.Column("decision_reason", sa.String(1000), nullable=True))
    op.add_column("access_requests", sa.Column("granted_until", sa.DateTime(timezone=True), nullable=True))


def downgrade():
    op.drop_column("access_requests", "granted_until")
    op.drop_column("access_requests", "decision_reason")
    op.drop_column("access_requests", "created_at")
