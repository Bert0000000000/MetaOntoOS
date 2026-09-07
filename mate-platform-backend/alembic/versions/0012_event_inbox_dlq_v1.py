"""No-op migration placeholder for registered revision 0012."""

revision = "0012_event_inbox_dlq_v1"
down_revision = "0011_ontology_operations_v1"
branch_labels = None
depends_on = None


def upgrade() -> None:
    return None


def downgrade() -> None:
    return None
