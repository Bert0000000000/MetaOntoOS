"""Add the append-only Control Plane projection owner snapshot boundary.

Revision ID: 0015_control_plane_projection_owner_v1
Revises: 0014_deployment_operations_v1
Owner: STORY-1.2-01 (Control Plane projection owner)

The table stores only owner-issued, host-bound payloads for the canonical
``BoundUserContextProjection`` and ``CapabilityCatalog`` contracts.  Runtime
ledger rows remain owned by 0003 and are never copied into this table by a
Runtime connection.  Cloud and Connected Private deployments use this same
contract; each topology supplies its own owner-role connection.
"""

from __future__ import annotations

from alembic import op

revision = "0015_control_plane_projection_owner_v1"
down_revision = "0014_deployment_operations_v1"
branch_labels = None
depends_on = None

PROJECTION_OWNER = "metaplatform_control_plane_projection_owner"
RUNTIME_ROLE = "metaplatform_runtime_app"
CONTROL_PLANE_APP = "metaplatform_control_plane_app"
TABLE = "control_plane_projection_snapshots"


def _sql(statement: str) -> None:
    op.execute(statement)


def _require_owner_role() -> None:
    _sql(
        f"""
        DO $$
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '{PROJECTION_OWNER}') THEN
            RAISE EXCEPTION '0015 projection owner role is not provisioned';
          END IF;
          IF EXISTS (
            SELECT 1 FROM pg_roles
            WHERE rolname = '{PROJECTION_OWNER}'
              AND (rolcanlogin OR rolsuper OR rolcreatedb OR rolcreaterole
                   OR rolreplication OR rolbypassrls OR rolinherit)
          ) THEN
            RAISE EXCEPTION '0015 projection owner role must be NOLOGIN, NOINHERIT, and non-bypass';
          END IF;
        END $$;
        """
    )


def upgrade() -> None:
    """Install immutable owner snapshots without granting Runtime authority."""

    _require_owner_role()
    _sql(
        f"""
        CREATE TABLE public.{TABLE} (
          snapshot_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          tenant_id uuid NOT NULL REFERENCES public.platform_tenants(tenant_id) ON DELETE RESTRICT,
          human_subject_id uuid NOT NULL REFERENCES public.platform_subjects(subject_id) ON DELETE RESTRICT,
          employee_subject_id uuid NOT NULL REFERENCES public.platform_subjects(subject_id) ON DELETE RESTRICT,
          host_session_id uuid NOT NULL,
          audience text NOT NULL CHECK (length(btrim(audience)) > 0),
          projection_kind text NOT NULL CHECK (projection_kind IN ('USER_CONTEXT', 'CAPABILITY_CATALOG')),
          projection_digest text NOT NULL CHECK (projection_digest ~ '^[a-f0-9]{{64}}$'),
          employee_version_digest text NOT NULL CHECK (employee_version_digest ~ '^[a-f0-9]{{64}}$'),
          source_watermark text NOT NULL CHECK (length(btrim(source_watermark)) > 0),
          policy_watermark text NOT NULL CHECK (length(btrim(policy_watermark)) > 0),
          relationship_watermark text NOT NULL CHECK (length(btrim(relationship_watermark)) > 0),
          config_watermark text NOT NULL CHECK (length(btrim(config_watermark)) > 0),
          revocation_watermark text NOT NULL CHECK (length(btrim(revocation_watermark)) > 0),
          payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
          issued_at timestamptz NOT NULL,
          expires_at timestamptz NOT NULL,
          created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
          idempotency_key text NOT NULL CHECK (length(btrim(idempotency_key)) > 0),
          CONSTRAINT {TABLE}_expiry_valid CHECK (expires_at > issued_at),
          CONSTRAINT {TABLE}_kind_digest_uq UNIQUE (tenant_id, host_session_id, projection_kind, projection_digest),
          CONSTRAINT {TABLE}_idempotency_uq UNIQUE (tenant_id, idempotency_key)
        );
        ALTER TABLE public.{TABLE} OWNER TO {PROJECTION_OWNER};
        ALTER TABLE public.{TABLE} ENABLE ROW LEVEL SECURITY;
        ALTER TABLE public.{TABLE} FORCE ROW LEVEL SECURITY;
        """
    )
    _sql(
        f"""
        CREATE POLICY {TABLE}_tenant_isolation ON public.{TABLE}
          USING (
            tenant_id = public.control_plane_current_tenant()
            AND public.control_plane_context_authorized()
          )
          WITH CHECK (
            tenant_id = public.control_plane_current_tenant()
            AND public.control_plane_context_authorized()
          );
        """
    )
    _sql(
        f"""
        CREATE FUNCTION public.require_{TABLE}_subjects()
        RETURNS trigger AS $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM public.platform_subjects
            WHERE subject_id = NEW.human_subject_id
              AND tenant_id = NEW.tenant_id
              AND subject_type = 'human'
              AND is_enabled
          ) OR NOT EXISTS (
            SELECT 1 FROM public.platform_subjects
            WHERE subject_id = NEW.employee_subject_id
              AND tenant_id = NEW.tenant_id
              AND subject_type = 'employee'
              AND is_enabled
          ) THEN
            RAISE EXCEPTION 'projection snapshot subjects are not enabled tenant-bound subjects';
          END IF;
          RETURN NEW;
        END;
        $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public;
        -- This validator must inspect FORCE-RLS subject rows while the caller
        -- remains a non-bypass owner role. Keep the narrowly scoped trigger
        -- function owned by the migration owner (normally the schema owner),
        -- and expose execution only to the projection owner below.
        CREATE TRIGGER {TABLE}_subjects_guard
          BEFORE INSERT ON public.{TABLE}
          FOR EACH ROW EXECUTE FUNCTION public.require_{TABLE}_subjects();
        """
    )
    _sql(
        f"""
        CREATE FUNCTION public.reject_{TABLE}_mutation()
        RETURNS trigger AS $$
        BEGIN
          RAISE EXCEPTION 'Control Plane projection snapshots are immutable';
        END;
        $$ LANGUAGE plpgsql;
        ALTER FUNCTION public.reject_{TABLE}_mutation() OWNER TO {PROJECTION_OWNER};
        CREATE TRIGGER {TABLE}_immutable
          BEFORE UPDATE OR DELETE ON public.{TABLE}
          FOR EACH ROW EXECUTE FUNCTION public.reject_{TABLE}_mutation();
        """
    )
    _sql(
        f"""
        REVOKE ALL ON TABLE public.{TABLE} FROM PUBLIC;
        REVOKE ALL ON TABLE public.{TABLE} FROM {RUNTIME_ROLE};
        REVOKE ALL ON TABLE public.{TABLE} FROM {CONTROL_PLANE_APP};
        REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.{TABLE} FROM {PROJECTION_OWNER};
        GRANT USAGE ON SCHEMA public TO {PROJECTION_OWNER};
        GRANT SELECT ON TABLE public.platform_tenants, public.platform_subjects TO {PROJECTION_OWNER};
        GRANT SELECT, INSERT ON TABLE public.{TABLE} TO {PROJECTION_OWNER};
        GRANT EXECUTE ON FUNCTION public.control_plane_current_tenant() TO {PROJECTION_OWNER};
        GRANT EXECUTE ON FUNCTION public.control_plane_context_authorized() TO {PROJECTION_OWNER};
        REVOKE ALL ON FUNCTION public.require_{TABLE}_subjects() FROM PUBLIC;
        GRANT EXECUTE ON FUNCTION public.require_{TABLE}_subjects() TO {PROJECTION_OWNER};
        """
    )


def downgrade() -> None:
    """Refuse destructive rollback once any immutable projection fact exists."""

    _sql(
        f"""
        DO $$
        BEGIN
          IF EXISTS (SELECT 1 FROM public.{TABLE} LIMIT 1) THEN
            RAISE EXCEPTION '0015 projection owner downgrade refused: immutable snapshots are populated';
          END IF;
        END $$;
        DROP TRIGGER IF EXISTS {TABLE}_immutable ON public.{TABLE};
        DROP TRIGGER IF EXISTS {TABLE}_subjects_guard ON public.{TABLE};
        DROP POLICY IF EXISTS {TABLE}_tenant_isolation ON public.{TABLE};
        DROP FUNCTION IF EXISTS public.require_{TABLE}_subjects();
        DROP FUNCTION IF EXISTS public.reject_{TABLE}_mutation();
        DROP TABLE IF EXISTS public.{TABLE};
        """
    )
