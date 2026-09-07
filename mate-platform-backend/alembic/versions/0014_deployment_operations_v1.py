"""No-op migration placeholder for registered revision 0014."""

revision = "0014_deployment_operations_v1"
down_revision = "0013_memory_operations_v1"
branch_labels = None
depends_on = None


def upgrade() -> None:
    return None


def downgrade() -> None:
    return None
