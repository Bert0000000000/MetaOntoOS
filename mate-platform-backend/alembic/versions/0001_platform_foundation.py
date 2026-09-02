"""Platform foundation migration metadata.

Revision ID: 0001_platform_foundation
Revises: None (canonical registry sentinel: base)
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql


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


def _tenant_id_column() -> sa.Column:
    """Return the shared tenant binding column."""

    return sa.Column(
        "tenant_id",
        postgresql.UUID(as_uuid=True),
        nullable=False,
        index=False,
    )


def upgrade() -> None:
    """Create bounded foundation tables for the greenfield runtime baseline."""

    op.execute("CREATE EXTENSION IF NOT EXISTS pgcrypto;")

    op.create_table(
        "platform_tenants",
        sa.Column(
            "tenant_id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("tenant_code", sa.Text(), nullable=False, unique=True),
        sa.Column("tenant_name", sa.Text(), nullable=False),
        sa.Column(
            "tenant_metadata",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("timezone('utc', now())"),
        ),
        sa.CheckConstraint("tenant_code <> ''", name="platform_tenants_tenant_code_non_empty"),
    )

    op.execute(
        """
        CREATE OR REPLACE FUNCTION platform_tenants_touch_updated_at()
        RETURNS trigger AS $$
        BEGIN
            NEW.created_at = COALESCE(NEW.created_at, timezone('utc', now()));
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;
        """
    )
    op.execute(
        """
        DROP TRIGGER IF EXISTS platform_tenants_touch_updated_at ON platform_tenants;
        CREATE TRIGGER platform_tenants_touch_updated_at
            BEFORE INSERT ON platform_tenants
            FOR EACH ROW
            EXECUTE FUNCTION platform_tenants_touch_updated_at();
        """
    )

    op.create_table(
        "platform_subjects",
        sa.Column(
            "subject_id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        _tenant_id_column(),
        sa.ForeignKeyConstraint(["tenant_id"], ["platform_tenants.tenant_id"], ondelete="RESTRICT"),
        sa.Column("subject_type", sa.Text(), nullable=False),
        sa.Column("subject_locator", sa.Text(), nullable=False),
        sa.Column("is_enabled", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("timezone('utc', now())"),
        ),
        sa.CheckConstraint(
            "subject_type IN ('human', 'employee', 'system')",
            name="platform_subjects_subject_type_valid",
        ),
        sa.UniqueConstraint("tenant_id", "subject_locator", name="platform_subjects_tenant_locator_uq"),
    )

    op.create_table(
        "policy_watermarks",
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.ForeignKeyConstraint(["tenant_id"], ["platform_tenants.tenant_id"], ondelete="RESTRICT"),
        sa.Column("policy_key", sa.Text(), nullable=False),
        sa.Column("watermark_value", sa.BigInteger(), nullable=False),
        sa.Column(
            "watermark_created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("timezone('utc', now())"),
        ),
        sa.PrimaryKeyConstraint("tenant_id", "policy_key", name="policy_watermarks_tenant_key_pk"),
    )

    op.create_table(
        "audit_events",
        sa.Column(
            "audit_event_id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        _tenant_id_column(),
        sa.ForeignKeyConstraint(["tenant_id"], ["platform_tenants.tenant_id"], ondelete="RESTRICT"),
        sa.Column("event_type", sa.Text(), nullable=False),
        sa.Column("subject_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("subject_type", sa.Text(), nullable=False),
        sa.Column("payload", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column(
            "immutable_payload",
            sa.Text(),
            sa.Computed("md5(payload::text)", persisted=True),
        ),
        sa.CheckConstraint("jsonb_typeof(payload) = 'object'", name="audit_events_payload_object"),
        sa.CheckConstraint("payload <> '{}'::jsonb", name="audit_events_payload_non_empty"),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("timezone('utc', now())"),
        ),
    )

    op.create_table(
        "outbox_events",
        sa.Column(
            "outbox_event_id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        _tenant_id_column(),
        sa.ForeignKeyConstraint(["tenant_id"], ["platform_tenants.tenant_id"], ondelete="RESTRICT"),
        sa.Column("event_type", sa.Text(), nullable=False),
        sa.Column("payload", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("dedupe_key", sa.Text(), nullable=False),
        sa.Column(
            "status",
            sa.Text(),
            nullable=False,
            server_default=sa.text("'pending'"),
        ),
        sa.CheckConstraint(
            "status IN ('pending', 'dispatched', 'acknowledged', 'failed')",
            name="outbox_events_status_allowed",
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("timezone('utc', now())"),
        ),
        sa.UniqueConstraint("tenant_id", "dedupe_key", name="outbox_events_tenant_dedupe_uq"),
    )

    op.create_table(
        "migration_receipts",
        sa.Column(
            "migration_receipt_id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        _tenant_id_column(),
        sa.ForeignKeyConstraint(["tenant_id"], ["platform_tenants.tenant_id"], ondelete="RESTRICT"),
        sa.Column("migration_revision", sa.Text(), nullable=False),
        sa.Column("migration_digest", sa.Text(), nullable=False),
        sa.Column("applied_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("tenant_id", "migration_revision", name="migration_receipts_tenant_revision_uq"),
    )

    for table_name in (
        "platform_tenants",
        "platform_subjects",
        "policy_watermarks",
        "audit_events",
        "outbox_events",
        "migration_receipts",
    ):
        op.execute(f"ALTER TABLE {table_name} ENABLE ROW LEVEL SECURITY;")
        op.execute(
            f"""
            CREATE POLICY {table_name}_tenant_isolation
            ON {table_name}
            USING (tenant_id = current_setting('app.current_tenant_id', true)::uuid)
            WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true)::uuid);
            """
        )

    op.execute(
        """
        CREATE OR REPLACE FUNCTION reject_audit_event_mutation()
        RETURNS trigger AS $$
        BEGIN
            RAISE EXCEPTION 'audit_events rows are immutable';
        END;
        $$ LANGUAGE plpgsql;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION reject_outbox_event_mutation()
        RETURNS trigger AS $$
        BEGIN
            IF TG_OP = 'DELETE' OR NEW.status = 'dispatched' THEN
                RAISE EXCEPTION 'dispatched outbox events are durable';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;
        """
    )
    op.execute(
        """
        DROP TRIGGER IF EXISTS audit_events_no_mutation ON audit_events;
        CREATE TRIGGER audit_events_no_mutation
            BEFORE UPDATE OR DELETE ON audit_events
            FOR EACH ROW
            EXECUTE FUNCTION reject_audit_event_mutation();
        """
    )
    op.execute(
        """
        DROP TRIGGER IF EXISTS outbox_events_durable_guard ON outbox_events;
        CREATE TRIGGER outbox_events_durable_guard
            BEFORE UPDATE OR DELETE ON outbox_events
            FOR EACH ROW
            WHEN (OLD.status = 'dispatched')
            EXECUTE FUNCTION reject_outbox_event_mutation();
        """
    )


def downgrade() -> None:
    """Drop the bounded foundation schema objects."""

    op.execute("DROP TRIGGER IF EXISTS outbox_events_durable_guard ON outbox_events;")
    op.execute("DROP TRIGGER IF EXISTS audit_events_no_mutation ON audit_events;")
    op.execute("DROP FUNCTION IF EXISTS reject_outbox_event_mutation();")
    op.execute("DROP FUNCTION IF EXISTS reject_audit_event_mutation();")

    for table_name in (
        "migration_receipts",
        "outbox_events",
        "audit_events",
        "policy_watermarks",
        "platform_subjects",
        "platform_tenants",
    ):
        op.execute(f"DROP POLICY IF EXISTS {table_name}_tenant_isolation ON {table_name};")
        op.execute(f"ALTER TABLE {table_name} DISABLE ROW LEVEL SECURITY;")
        op.execute(f"DROP TABLE IF EXISTS {table_name};")

    op.execute("DROP FUNCTION IF EXISTS platform_tenants_touch_updated_at();")
