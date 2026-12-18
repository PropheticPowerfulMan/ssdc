"""Preserve the relationship between a permission and its original decision."""
from alembic import op
import sqlalchemy as sa

revision = "0003"
down_revision = "0002"


def upgrade():
    op.add_column("access_requests", sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True))
    with op.batch_alter_table("document_permissions") as batch:
        batch.add_column(sa.Column("request_id", sa.String(36), nullable=True))
        batch.create_foreign_key("fk_permission_request", "access_requests", ["request_id"], ["id"])

    # Only the latest unambiguous approval can represent the current permission.
    # An upload grants access to its owner independently of the request register.
    op.execute("""
        UPDATE document_permissions SET request_id = (
            SELECT r.id
            FROM access_requests r JOIN documents d ON d.id = r.document_id
            WHERE r.document_id = document_permissions.document_id
              AND r.user_id = document_permissions.user_id AND d.owner_id <> r.user_id
              AND r.status = 'approved'
              AND (r.granted_until IS NULL OR r.granted_until = document_permissions.expires_at)
              AND NOT EXISTS (
                  SELECT 1 FROM access_requests other
                  WHERE other.document_id = r.document_id AND other.user_id = r.user_id
                    AND other.id <> r.id AND other.status = 'approved'
                    AND (r.decided_at IS NULL OR other.decided_at IS NULL
                         OR other.decided_at >= r.decided_at)
              )
        )
    """)
    op.execute("""
        UPDATE access_requests SET granted_until = (
            SELECT g.expires_at FROM document_permissions g WHERE g.request_id = access_requests.id
        )
        WHERE granted_until IS NULL
          AND EXISTS (SELECT 1 FROM document_permissions g WHERE g.request_id = access_requests.id)
    """)


def downgrade():
    with op.batch_alter_table("document_permissions") as batch:
        batch.drop_constraint("fk_permission_request", type_="foreignkey")
        batch.drop_column("request_id")
    op.drop_column("access_requests", "revoked_at")
