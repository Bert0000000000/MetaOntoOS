"""Durable cross-process event delivery schema.

``outbox_events`` remains the immutable foundation event authority from 0001.
This revision adds only delivery state: an outbox claim ledger, Inbox rows,
tenant-scoped consumer cursors, a redacted DLQ and immutable replay attempts.
The broker is deliberately absent from the migration; a worker may acknowledge
an event only after JetStream has returned a durable publish acknowledgement.
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0012_event_inbox_dlq_v1"
down_revision = "0011_ontology_operations_v1"
branch_labels = None
depends_on = None

RUNTIME_ROLE = "metaplatform_runtime_app"
MAINTENANCE_ROLE = "metaplatform_runtime_maintenance"

EVENT_RELIABILITY_TABLES = (
    "event_outbox_claims",
    "event_inbox",
    "event_consumer_cursors",
    "event_dead_letter_queue",
    "event_replay_attempts",
)


def _uuid(name: str, *, nullable: bool = False) -> sa.Column:
    return sa.Column(name, postgresql.UUID(as_uuid=True), nullable=nullable)


def _tenant() -> sa.Column:
    return sa.Column("tenant_id", postgresql.UUID(as_uuid=True), nullable=False)


def _json(name: str, *, nullable: bool = False) -> sa.Column:
    return sa.Column(
        name,
        postgresql.JSONB(astext_type=sa.Text()),
        nullable=nullable,
        server_default=None if nullable else sa.text("'{}'::jsonb"),
    )


def _timestamp(name: str, *, nullable: bool = False) -> sa.Column:
    return sa.Column(
        name,
        sa.DateTime(timezone=True),
        nullable=nullable,
        server_default=None
        if nullable
        else sa.text("timezone('utc', clock_timestamp())"),
    )


def _create_tables() -> None:
    op.create_table(
        "event_outbox_claims",
        _uuid("claim_id"),
        _tenant(),
        sa.Column("outbox_event_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("worker_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("lease_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("lease_epoch", sa.BigInteger(), nullable=False),
        sa.Column(
            "status", sa.Text(), nullable=False, server_default=sa.text("'CLAIMED'")
        ),
        sa.Column("claim_expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("published_stream", sa.Text(), nullable=True),
        sa.Column("published_sequence", sa.BigInteger(), nullable=True),
        sa.Column("published_duplicate", sa.Boolean(), nullable=True),
        _timestamp("claimed_at"),
        _timestamp("acknowledged_at", nullable=True),
        _timestamp("failed_at", nullable=True),
        sa.ForeignKeyConstraint(
            ["outbox_event_id"],
            ["outbox_events.outbox_event_id"],
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("claim_id"),
        sa.CheckConstraint(
            "status IN ('CLAIMED', 'PUBLISHED', 'FAILED', 'EXPIRED')",
            name="event_outbox_claims_status_valid",
        ),
        sa.CheckConstraint("lease_epoch > 0", name="event_outbox_claims_epoch_positive"),
        sa.CheckConstraint(
            "claim_expires_at > claimed_at", name="event_outbox_claims_expiry_valid"
        ),
        sa.CheckConstraint(
            "published_sequence IS NULL OR published_sequence > 0",
            name="event_outbox_claims_sequence_positive",
        ),
        sa.UniqueConstraint(
            "tenant_id", "claim_id", name="event_outbox_claims_tenant_claim_uq"
        ),
    )
    op.create_index(
        "event_outbox_claims_one_active",
        "event_outbox_claims",
        ["tenant_id", "outbox_event_id"],
        unique=True,
        postgresql_where=sa.text("status = 'CLAIMED'"),
    )

    op.create_table(
        "event_inbox",
        _uuid("inbox_event_id"),
        _tenant(),
        sa.Column("event_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("event_type", sa.Text(), nullable=False),
        _json("payload"),
        sa.Column("dedupe_key", sa.Text(), nullable=False),
        sa.Column("stream", sa.Text(), nullable=False),
        sa.Column("stream_sequence", sa.BigInteger(), nullable=False),
        sa.Column("causation_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("correlation_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("run_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("lease_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("lease_epoch", sa.BigInteger(), nullable=True),
        sa.Column("policy_watermark", sa.Text(), nullable=True),
        sa.Column("relationship_watermark", sa.Text(), nullable=True),
        sa.Column("revocation_watermark", sa.Text(), nullable=True),
        sa.Column("status", sa.Text(), nullable=False, server_default=sa.text("'PENDING'")),
        sa.Column("attempt_count", sa.Integer(), nullable=False, server_default=sa.text("0")),
        _timestamp("available_at"),
        sa.Column("claimed_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("claim_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("claim_epoch", sa.BigInteger(), nullable=True),
        sa.Column("claim_expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_error_code", sa.Text(), nullable=True),
        _json("last_error_metadata", nullable=True),
        _timestamp("created_at"),
        _timestamp("updated_at"),
        _timestamp("processed_at", nullable=True),
        sa.PrimaryKeyConstraint("inbox_event_id"),
        sa.UniqueConstraint("tenant_id", "event_id", name="event_inbox_event_uq"),
        sa.UniqueConstraint("tenant_id", "dedupe_key", name="event_inbox_dedupe_uq"),
        sa.CheckConstraint(
            "status IN ('PENDING', 'CLAIMED', 'SUCCEEDED', 'RETRYABLE', 'POISON', 'FAILED')",
            name="event_inbox_status_valid",
        ),
        sa.CheckConstraint("stream <> ''", name="event_inbox_stream_non_empty"),
        sa.CheckConstraint("event_type <> ''", name="event_inbox_type_non_empty"),
        sa.CheckConstraint("dedupe_key <> ''", name="event_inbox_dedupe_non_empty"),
        sa.CheckConstraint("stream_sequence > 0", name="event_inbox_sequence_positive"),
        sa.CheckConstraint("attempt_count >= 0", name="event_inbox_attempt_non_negative"),
    )
    op.create_index(
        "event_inbox_claimable",
        "event_inbox",
        ["tenant_id", "stream", "status", "available_at", "stream_sequence"],
    )

    op.create_table(
        "event_consumer_cursors",
        _tenant(),
        sa.Column("stream", sa.Text(), nullable=False),
        sa.Column("consumer", sa.Text(), nullable=False),
        sa.Column("last_sequence", sa.BigInteger(), nullable=False, server_default=sa.text("0")),
        sa.Column("last_event_id", postgresql.UUID(as_uuid=True), nullable=True),
        _timestamp("updated_at"),
        sa.PrimaryKeyConstraint("tenant_id", "stream", "consumer"),
        sa.CheckConstraint("stream <> ''", name="event_cursor_stream_non_empty"),
        sa.CheckConstraint("consumer <> ''", name="event_cursor_consumer_non_empty"),
        sa.CheckConstraint("last_sequence >= 0", name="event_cursor_sequence_non_negative"),
    )

    op.create_table(
        "event_dead_letter_queue",
        _uuid("dlq_event_id"),
        _tenant(),
        sa.Column("inbox_event_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("event_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("event_type", sa.Text(), nullable=False),
        _json("redacted_payload"),
        sa.Column("failure_code", sa.Text(), nullable=False),
        _json("diagnostic_metadata"),
        sa.Column("attempt_count", sa.Integer(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False, server_default=sa.text("'PENDING'")),
        sa.Column("replay_count", sa.Integer(), nullable=False, server_default=sa.text("0")),
        sa.Column("last_replay_id", postgresql.UUID(as_uuid=True), nullable=True),
        _timestamp("created_at"),
        _timestamp("replayed_at", nullable=True),
        _timestamp("acknowledged_at", nullable=True),
        sa.ForeignKeyConstraint(
            ["inbox_event_id"],
            ["event_inbox.inbox_event_id"],
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("dlq_event_id"),
        sa.UniqueConstraint("tenant_id", "inbox_event_id", name="event_dlq_inbox_uq"),
        sa.CheckConstraint(
            "status IN ('PENDING', 'REPLAY_REQUESTED', 'REPLAYED', 'ACKNOWLEDGED')",
            name="event_dlq_status_valid",
        ),
        sa.CheckConstraint("attempt_count > 0", name="event_dlq_attempt_positive"),
        sa.CheckConstraint("replay_count >= 0", name="event_dlq_replay_non_negative"),
    )

    op.create_table(
        "event_replay_attempts",
        _uuid("replay_attempt_id"),
        _tenant(),
        sa.Column("dlq_event_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("idempotency_key", sa.Text(), nullable=False),
        sa.Column("lease_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("lease_epoch", sa.BigInteger(), nullable=False),
        sa.Column("expected_policy_watermark", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False, server_default=sa.text("'REQUESTED'")),
        sa.Column("result_event_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("failure_code", sa.Text(), nullable=True),
        _timestamp("created_at"),
        _timestamp("completed_at", nullable=True),
        sa.ForeignKeyConstraint(
            ["dlq_event_id"],
            ["event_dead_letter_queue.dlq_event_id"],
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("replay_attempt_id"),
        sa.UniqueConstraint("tenant_id", "idempotency_key", name="event_replay_idempotency_uq"),
        sa.CheckConstraint("idempotency_key <> ''", name="event_replay_key_non_empty"),
        sa.CheckConstraint("lease_epoch > 0", name="event_replay_epoch_positive"),
        sa.CheckConstraint(
            "status IN ('REQUESTED', 'PUBLISHED', 'SUCCEEDED', 'FAILED')",
            name="event_replay_status_valid",
        ),
    )


def _install_guards() -> None:
    op.execute(
        """
        CREATE OR REPLACE FUNCTION event_cursor_monotonic_guard()
        RETURNS trigger AS $$
        BEGIN
            IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
               OR NEW.stream IS DISTINCT FROM OLD.stream
               OR NEW.consumer IS DISTINCT FROM OLD.consumer
               OR NEW.last_sequence < OLD.last_sequence
            THEN RAISE EXCEPTION 'event consumer cursor is immutable or regressed'; END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;
        DROP TRIGGER IF EXISTS event_cursor_monotonic ON event_consumer_cursors;
        CREATE TRIGGER event_cursor_monotonic
        BEFORE UPDATE ON event_consumer_cursors
        FOR EACH ROW EXECUTE FUNCTION event_cursor_monotonic_guard();
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION event_inbox_identity_guard()
        RETURNS trigger AS $$
        BEGIN
            IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
               OR NEW.event_id IS DISTINCT FROM OLD.event_id
               OR NEW.event_type IS DISTINCT FROM OLD.event_type
               OR NEW.payload IS DISTINCT FROM OLD.payload
               OR NEW.dedupe_key IS DISTINCT FROM OLD.dedupe_key
               OR NEW.stream IS DISTINCT FROM OLD.stream
               OR NEW.stream_sequence IS DISTINCT FROM OLD.stream_sequence
            THEN RAISE EXCEPTION 'event Inbox identity is immutable'; END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;
        DROP TRIGGER IF EXISTS event_inbox_identity ON event_inbox;
        CREATE TRIGGER event_inbox_identity
        BEFORE UPDATE ON event_inbox
        FOR EACH ROW EXECUTE FUNCTION event_inbox_identity_guard();
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION event_outbox_claim_transition_guard()
        RETURNS trigger AS $$
        BEGIN
            IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
               OR NEW.outbox_event_id IS DISTINCT FROM OLD.outbox_event_id
               OR NEW.worker_id IS DISTINCT FROM OLD.worker_id
               OR NEW.lease_id IS DISTINCT FROM OLD.lease_id
               OR NEW.lease_epoch IS DISTINCT FROM OLD.lease_epoch
               OR (OLD.status = 'PUBLISHED' AND NEW.status <> OLD.status)
               OR (OLD.status IN ('FAILED', 'EXPIRED') AND NEW.status <> OLD.status)
               OR (OLD.status = 'CLAIMED' AND NEW.status NOT IN ('CLAIMED', 'PUBLISHED', 'FAILED', 'EXPIRED'))
            THEN RAISE EXCEPTION 'invalid event outbox claim transition'; END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;
        DROP TRIGGER IF EXISTS event_outbox_claim_transition ON event_outbox_claims;
        CREATE TRIGGER event_outbox_claim_transition
        BEFORE UPDATE ON event_outbox_claims
        FOR EACH ROW EXECUTE FUNCTION event_outbox_claim_transition_guard();
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION event_replay_attempt_immutable_guard()
        RETURNS trigger AS $$
        BEGIN
            IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
               OR NEW.dlq_event_id IS DISTINCT FROM OLD.dlq_event_id
               OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
               OR NEW.lease_id IS DISTINCT FROM OLD.lease_id
               OR NEW.lease_epoch IS DISTINCT FROM OLD.lease_epoch
               OR NEW.expected_policy_watermark IS DISTINCT FROM OLD.expected_policy_watermark
            THEN RAISE EXCEPTION 'event replay attempt identity is immutable'; END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;
        DROP TRIGGER IF EXISTS event_replay_attempt_identity ON event_replay_attempts;
        CREATE TRIGGER event_replay_attempt_identity
        BEFORE UPDATE ON event_replay_attempts
        FOR EACH ROW EXECUTE FUNCTION event_replay_attempt_immutable_guard();
        """
    )


def _install_security() -> None:
    for table_name in EVENT_RELIABILITY_TABLES:
        op.execute(f"ALTER TABLE {table_name} ENABLE ROW LEVEL SECURITY;")
        op.execute(f"ALTER TABLE {table_name} FORCE ROW LEVEL SECURITY;")
        op.execute(
            f"""
            CREATE POLICY {table_name}_tenant_isolation ON {table_name}
            USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
            WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
            """
        )
        op.execute(f"REVOKE ALL ON TABLE {table_name} FROM PUBLIC;")

    op.execute(
        f"GRANT SELECT, INSERT, UPDATE ON event_outbox_claims, event_inbox, "
        f"event_consumer_cursors, event_replay_attempts TO {RUNTIME_ROLE};"
    )
    op.execute(f"GRANT SELECT, INSERT, UPDATE ON event_dead_letter_queue TO {RUNTIME_ROLE};")
    # Delivery may only transition the foundation Outbox status after a
    # durable broker acknowledgement; its payload and dedupe identity remain
    # inaccessible to application writes.
    op.execute(f"GRANT SELECT ON outbox_events TO {RUNTIME_ROLE};")
    op.execute(f"GRANT UPDATE (status) ON outbox_events TO {RUNTIME_ROLE};")
    op.execute(
        f"GRANT SELECT, UPDATE ON event_outbox_claims, event_inbox, event_consumer_cursors, "
        f"event_dead_letter_queue, event_replay_attempts TO {MAINTENANCE_ROLE};"
    )


def upgrade() -> None:
    _create_tables()
    _install_guards()
    _install_security()


def downgrade() -> None:
    for table_name in EVENT_RELIABILITY_TABLES:
        op.execute(f"DROP POLICY IF EXISTS {table_name}_tenant_isolation ON {table_name};")
        op.execute(f"ALTER TABLE {table_name} DISABLE ROW LEVEL SECURITY;")
    op.execute("DROP TRIGGER IF EXISTS event_replay_attempt_identity ON event_replay_attempts;")
    op.execute("DROP TRIGGER IF EXISTS event_outbox_claim_transition ON event_outbox_claims;")
    op.execute("DROP TRIGGER IF EXISTS event_inbox_identity ON event_inbox;")
    op.execute("DROP TRIGGER IF EXISTS event_cursor_monotonic ON event_consumer_cursors;")
    op.execute("DROP FUNCTION IF EXISTS event_replay_attempt_immutable_guard();")
    op.execute("DROP FUNCTION IF EXISTS event_outbox_claim_transition_guard();")
    op.execute("DROP FUNCTION IF EXISTS event_inbox_identity_guard();")
    op.execute("DROP FUNCTION IF EXISTS event_cursor_monotonic_guard();")
    for table_name in reversed(EVENT_RELIABILITY_TABLES):
        op.drop_table(table_name)
