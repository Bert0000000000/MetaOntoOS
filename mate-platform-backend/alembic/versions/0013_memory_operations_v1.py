"""No-op migration placeholder for registered revision 0013."""

revision = "0013_memory_operations_v1"
down_revision = "0012_event_inbox_dlq_v1"
branch_labels = None
depends_on = None


def upgrade() -> None:
    return None


def downgrade() -> None:
    return None
