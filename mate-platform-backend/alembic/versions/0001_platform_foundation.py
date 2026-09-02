"""Platform foundation migration metadata.

Revision ID: 0001_platform_foundation
Revises: None (canonical registry sentinel: base)
"""

from __future__ import annotations


revision = "0001_platform_foundation"
down_revision = None
branch_labels = None
depends_on = None

foundation_objects = (
    "platform_tenants",
    "platform_subjects",
    "policy_watermarks",
    "audit_events",
    "outbox_events",
    "migration_receipts",
)


def upgrade() -> None:
    """Reserve the bounded foundation revision for Task 3 schema DDL."""


def downgrade() -> None:
    """Reserve the bounded foundation rollback for Task 3 schema DDL."""
