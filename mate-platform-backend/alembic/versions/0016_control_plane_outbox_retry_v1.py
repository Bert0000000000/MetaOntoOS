"""Make Control Plane outbox references safe for idempotent retries.

Revision ID: 0016_control_plane_outbox_retry_v1
Revises: 0015_control_plane_projection_owner_v1
Owner: STORY-1.2-01 (Control Plane projection owner)

PostgreSQL evaluates a BEFORE INSERT trigger before an INSERT ... ON CONFLICT
DO NOTHING can resolve a duplicate.  The original Control Plane trigger
therefore attempted a second outbox insert during a seed retry and violated
``outbox_events_tenant_dedupe_uq``.  This revision replaces the trigger body
with the retry-safe implementation also used by a fresh 0002 installation.
"""

from __future__ import annotations

from alembic import op

revision = "0016_control_plane_outbox_retry_v1"
down_revision = "0015_control_plane_projection_owner_v1"
branch_labels = None
depends_on = None


_RETRY_SAFE_TRIGGER = """
CREATE OR REPLACE FUNCTION append_control_plane_change()
RETURNS trigger AS $$
DECLARE
    recorded_audit_id uuid;
    recorded_outbox_id uuid;
    context_principal uuid;
    context_correlation uuid;
BEGIN
    -- Shared with ControlPlaneRepository; also fences permitted direct SQL INSERTs.
    IF current_setting('transaction_isolation') <> 'read committed' THEN
        RAISE EXCEPTION 'control-plane INSERT requires READ COMMITTED'
            USING ERRCODE = '25000';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(
        'control-plane:tenant:' || NEW.tenant_id::text, 0));
    context_principal := public.control_plane_current_principal();
    context_correlation := public.control_plane_current_correlation();
    IF context_principal IS NULL
       OR context_correlation IS NULL
       OR NOT public.control_plane_context_authorized() THEN
        RAISE EXCEPTION 'control-plane change context is invalid';
    END IF;
    -- A retry can execute this BEFORE trigger even when the owning INSERT
    -- later resolves with ON CONFLICT DO NOTHING. Reuse the immutable
    -- references from the first write instead of appending again.
    SELECT existing.audit_event_id, existing.outbox_event_id
      INTO recorded_audit_id, recorded_outbox_id
      FROM control_plane_outbox AS existing
     WHERE existing.tenant_id = NEW.tenant_id
       AND existing.resource_id = NEW.resource_id
       AND existing.idempotency_operation = NEW.idempotency_operation
       AND existing.idempotency_key = NEW.idempotency_key
     ORDER BY existing.created_at DESC
     LIMIT 1;
    IF FOUND THEN
        NEW.audit_event_id := recorded_audit_id;
        NEW.outbox_event_id := recorded_outbox_id;
        RETURN NEW;
    END IF;
    INSERT INTO audit_events (tenant_id, event_type, subject_id, subject_type, payload)
    VALUES (
        NEW.tenant_id,
        'control-plane.persistence.changed.v1',
        context_principal,
        'principal',
        jsonb_build_object(
            'table', TG_TABLE_NAME,
            'resource_id', NEW.resource_id,
            'version', NEW.version,
            'idempotency_operation', NEW.idempotency_operation,
            'idempotency_key', NEW.idempotency_key,
            'correlation_id', context_correlation
        )
    ) RETURNING audit_event_id INTO recorded_audit_id;

    INSERT INTO outbox_events (tenant_id, event_type, payload, dedupe_key)
    VALUES (
        NEW.tenant_id,
        'control-plane.persistence.changed.v1',
        jsonb_build_object('audit_event_id', recorded_audit_id, 'resource_id', NEW.resource_id),
        'control-plane:' || NEW.idempotency_operation || ':' || NEW.idempotency_key
    ) RETURNING outbox_event_id INTO recorded_outbox_id;

    INSERT INTO control_plane_outbox (
        tenant_id, resource_id, version, status, created_by, updated_by, digest,
        audit_event_id, outbox_event_id, event_key, natural_key,
        idempotency_operation, idempotency_key, request_digest
    ) VALUES (
        NEW.tenant_id, NEW.resource_id, NEW.version, 'REFERENCED',
        context_principal,
        context_principal,
        NEW.digest, recorded_audit_id, recorded_outbox_id,
        TG_TABLE_NAME || ':' || NEW.id::text,
        TG_TABLE_NAME || ':' || NEW.id::text,
        NEW.idempotency_operation, NEW.idempotency_key, NEW.request_digest
    );
    NEW.audit_event_id := recorded_audit_id;
    NEW.outbox_event_id := recorded_outbox_id;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public;
"""


def upgrade() -> None:
    op.execute(_RETRY_SAFE_TRIGGER)


def downgrade() -> None:
    # Keep the downgrade explicit: 0002 remains the owner of the original
    # trigger contract, while this revision only removes its retry fence.
    op.execute(
        """
        CREATE OR REPLACE FUNCTION append_control_plane_change()
        RETURNS trigger AS $$
        DECLARE
            recorded_audit_id uuid;
            recorded_outbox_id uuid;
            context_principal uuid;
            context_correlation uuid;
        BEGIN
            IF current_setting('transaction_isolation') <> 'read committed' THEN
                RAISE EXCEPTION 'control-plane INSERT requires READ COMMITTED'
                    USING ERRCODE = '25000';
            END IF;
            PERFORM pg_advisory_xact_lock(hashtextextended(
                'control-plane:tenant:' || NEW.tenant_id::text, 0));
            context_principal := public.control_plane_current_principal();
            context_correlation := public.control_plane_current_correlation();
            IF context_principal IS NULL
               OR context_correlation IS NULL
               OR NOT public.control_plane_context_authorized() THEN
                RAISE EXCEPTION 'control-plane change context is invalid';
            END IF;
            INSERT INTO audit_events (tenant_id, event_type, subject_id, subject_type, payload)
            VALUES (
                NEW.tenant_id,
                'control-plane.persistence.changed.v1',
                context_principal,
                'principal',
                jsonb_build_object(
                    'table', TG_TABLE_NAME,
                    'resource_id', NEW.resource_id,
                    'version', NEW.version,
                    'idempotency_operation', NEW.idempotency_operation,
                    'idempotency_key', NEW.idempotency_key,
                    'correlation_id', context_correlation
                )
            ) RETURNING audit_event_id INTO recorded_audit_id;
            INSERT INTO outbox_events (tenant_id, event_type, payload, dedupe_key)
            VALUES (
                NEW.tenant_id,
                'control-plane.persistence.changed.v1',
                jsonb_build_object('audit_event_id', recorded_audit_id, 'resource_id', NEW.resource_id),
                'control-plane:' || NEW.idempotency_operation || ':' || NEW.idempotency_key
            ) RETURNING outbox_event_id INTO recorded_outbox_id;
            INSERT INTO control_plane_outbox (
                tenant_id, resource_id, version, status, created_by, updated_by, digest,
                audit_event_id, outbox_event_id, event_key, natural_key,
                idempotency_operation, idempotency_key, request_digest
            ) VALUES (
                NEW.tenant_id, NEW.resource_id, NEW.version, 'REFERENCED',
                context_principal, context_principal, NEW.digest,
                recorded_audit_id, recorded_outbox_id,
                TG_TABLE_NAME || ':' || NEW.id::text,
                TG_TABLE_NAME || ':' || NEW.id::text,
                NEW.idempotency_operation, NEW.idempotency_key, NEW.request_digest
            );
            NEW.audit_event_id := recorded_audit_id;
            NEW.outbox_event_id := recorded_outbox_id;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = pg_catalog, public;
        """
    )
