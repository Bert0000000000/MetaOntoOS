"""Create inactive, append-only MVP1 order reference facts.

Owner: STORY-1.3-02 / REQ-MVP-1-OUTCOME.  This migration owns no Runtime,
Artifact, Approval, Receipt, or side-effect authority and exposes no order-app
write path until those prerequisite owners provide a reviewed fenced writer.
"""

from __future__ import annotations

from alembic import op

revision = "0004_order_insight_action_v1"
down_revision = "0003b_control_approval_owner_v1"
branch_labels = None
depends_on = None

ORDER_APP_ROLE = "metaplatform_order_insight_app"
ORDER_TABLES = (
    "orders", "order_source_snapshots", "order_evidence_links",
    "order_action_requests", "order_action_effects",
)


def _sql(statement: str) -> None:
    op.execute(statement)


def _require_order_role() -> None:
    _sql(f"""
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='{ORDER_APP_ROLE}') THEN
        RAISE EXCEPTION '0004 deployment role missing: {ORDER_APP_ROLE}';
      END IF;
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='{ORDER_APP_ROLE}' AND
        (rolcanlogin OR rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls OR rolinherit)) THEN
        RAISE EXCEPTION '0004 order role must be NOLOGIN NOSUPERUSER NOINHERIT NO BYPASSRLS';
      END IF;
    END $$;
    """)


def _create_tables() -> None:
    _sql("""
    CREATE TABLE public.orders (
      tenant_id uuid NOT NULL REFERENCES public.platform_tenants(tenant_id) ON DELETE RESTRICT,
      id uuid NOT NULL DEFAULT gen_random_uuid(), source_system text NOT NULL, source_order_id text NOT NULL,
      source_reference_digest text NOT NULL CHECK (source_reference_digest ~ '^[a-f0-9]{64}$'),
      source_authorization_digest text NOT NULL CHECK (source_authorization_digest ~ '^[a-f0-9]{64}$'),
      observed_at timestamptz NOT NULL, fact_digest text NOT NULL CHECK (fact_digest ~ '^[a-f0-9]{64}$'),
      created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
      PRIMARY KEY (tenant_id,id), UNIQUE (tenant_id,id,source_system,source_order_id),
      UNIQUE (tenant_id,source_system,source_order_id), UNIQUE (tenant_id,fact_digest),
      CHECK (source_system<>'' AND source_order_id<>'')
    );
    CREATE TABLE public.order_source_snapshots (
      tenant_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), order_id uuid NOT NULL,
      source_system text NOT NULL, source_order_id text NOT NULL, source_version text NOT NULL, source_watermark text NOT NULL,
      source_snapshot_digest text NOT NULL CHECK (source_snapshot_digest ~ '^[a-f0-9]{64}$'),
      data_product_digest text NOT NULL CHECK (data_product_digest ~ '^[a-f0-9]{64}$'),
      schema_digest text NOT NULL CHECK (schema_digest ~ '^[a-f0-9]{64}$'),
      logical_query_digest text NOT NULL CHECK (logical_query_digest ~ '^[a-f0-9]{64}$'),
      physical_query_digest text NOT NULL CHECK (physical_query_digest ~ '^[a-f0-9]{64}$'),
      captured_at timestamptz NOT NULL, fact_digest text NOT NULL CHECK (fact_digest ~ '^[a-f0-9]{64}$'),
      created_at timestamptz NOT NULL DEFAULT timezone('utc', now()), PRIMARY KEY (tenant_id,id),
      UNIQUE (tenant_id,id,order_id),
      FOREIGN KEY (tenant_id,order_id,source_system,source_order_id)
        REFERENCES public.orders(tenant_id,id,source_system,source_order_id) ON DELETE RESTRICT,
      CONSTRAINT uq_order_snapshot_source_version UNIQUE (tenant_id,source_system,source_order_id,source_version),
      UNIQUE (tenant_id,fact_digest), CHECK (source_version<>'' AND source_watermark<>'')
    );
    """)
    _sql("""
    CREATE TABLE public.order_evidence_links (
      tenant_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), order_id uuid NOT NULL, snapshot_id uuid NOT NULL,
      run_id uuid NOT NULL, employee_version_id uuid NOT NULL,
      employee_version_digest text NOT NULL CHECK (employee_version_digest ~ '^[a-f0-9]{64}$'),
      assignment_id uuid NOT NULL, assignment_digest text NOT NULL CHECK (assignment_digest ~ '^[a-f0-9]{64}$'),
      artifact_id uuid NOT NULL, artifact_digest text NOT NULL CHECK (artifact_digest ~ '^[a-f0-9]{64}$'),
      ontology_digest text NOT NULL CHECK (ontology_digest ~ '^[a-f0-9]{64}$'),
      authorization_digest text NOT NULL CHECK (authorization_digest ~ '^[a-f0-9]{64}$'),
      evidence_kind text NOT NULL, fact_digest text NOT NULL CHECK (fact_digest ~ '^[a-f0-9]{64}$'),
      linked_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT timezone('utc',now()), PRIMARY KEY (tenant_id,id),
      FOREIGN KEY (tenant_id,snapshot_id,order_id) REFERENCES public.order_source_snapshots(tenant_id,id,order_id) ON DELETE RESTRICT,
      FOREIGN KEY (tenant_id,run_id) REFERENCES public.employee_runs(tenant_id,id) ON DELETE RESTRICT,
      FOREIGN KEY (tenant_id,employee_version_id,employee_version_digest) REFERENCES public.employee_versions(tenant_id,id,digest) ON DELETE RESTRICT,
      FOREIGN KEY (tenant_id,assignment_id,assignment_digest) REFERENCES public.employee_assignments(tenant_id,id,digest) ON DELETE RESTRICT,
      FOREIGN KEY (tenant_id,artifact_id,artifact_digest) REFERENCES public.artifacts(tenant_id,id,digest) ON DELETE RESTRICT,
      UNIQUE (tenant_id,run_id,snapshot_id,artifact_digest,evidence_kind), UNIQUE (tenant_id,fact_digest), CHECK (evidence_kind<>'')
    );
    CREATE TABLE public.order_action_requests (
      tenant_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), order_id uuid NOT NULL, snapshot_id uuid NOT NULL,
      run_id uuid NOT NULL, action_plan_digest text NOT NULL CHECK (action_plan_digest ~ '^[a-f0-9]{64}$'),
      approval_digest text NOT NULL CHECK (approval_digest ~ '^[a-f0-9]{64}$'),
      parameter_digest text NOT NULL CHECK (parameter_digest ~ '^[a-f0-9]{64}$'),
      evidence_digest text NOT NULL CHECK (evidence_digest ~ '^[a-f0-9]{64}$'),
      data_snapshot_digest text NOT NULL CHECK (data_snapshot_digest ~ '^[a-f0-9]{64}$'),
      action_kind text NOT NULL, command_digest text NOT NULL CHECK (command_digest ~ '^[a-f0-9]{64}$'), idempotency_key text NOT NULL,
      fact_digest text NOT NULL CHECK (fact_digest ~ '^[a-f0-9]{64}$'), requested_at timestamptz NOT NULL,
      created_at timestamptz NOT NULL DEFAULT timezone('utc',now()), PRIMARY KEY (tenant_id,id),
      FOREIGN KEY (tenant_id,snapshot_id,order_id) REFERENCES public.order_source_snapshots(tenant_id,id,order_id) ON DELETE RESTRICT,
      FOREIGN KEY (tenant_id,run_id) REFERENCES public.employee_runs(tenant_id,id) ON DELETE RESTRICT,
      FOREIGN KEY (tenant_id,action_plan_digest) REFERENCES public.action_plans(tenant_id,digest) ON DELETE RESTRICT,
      FOREIGN KEY (tenant_id,approval_digest) REFERENCES public.approval_records(tenant_id,digest) ON DELETE RESTRICT,
      CONSTRAINT uq_order_action_request_run_idempotency UNIQUE (tenant_id,run_id,idempotency_key),
      UNIQUE (tenant_id,fact_digest), CHECK (action_kind='follow_up_payment' AND idempotency_key<>'')
    );
    CREATE TABLE public.order_action_effects (
      tenant_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), action_request_id uuid NOT NULL, run_id uuid NOT NULL,
      side_effect_id uuid NOT NULL, side_effect_digest text NOT NULL CHECK (side_effect_digest ~ '^[a-f0-9]{64}$'),
      execution_receipt_digest text NOT NULL CHECK (execution_receipt_digest ~ '^[a-f0-9]{64}$'),
      external_effect_reference text NOT NULL, terminal_outcome text NOT NULL, idempotency_key text NOT NULL,
      fact_digest text NOT NULL CHECK (fact_digest ~ '^[a-f0-9]{64}$'), occurred_at timestamptz NOT NULL,
      created_at timestamptz NOT NULL DEFAULT timezone('utc',now()), PRIMARY KEY (tenant_id,id),
      FOREIGN KEY (tenant_id,action_request_id) REFERENCES public.order_action_requests(tenant_id,id) ON DELETE RESTRICT,
      FOREIGN KEY (tenant_id,run_id) REFERENCES public.employee_runs(tenant_id,id) ON DELETE RESTRICT,
      FOREIGN KEY (tenant_id,side_effect_id) REFERENCES public.side_effect_ledger(tenant_id,id) ON DELETE RESTRICT,
      FOREIGN KEY (tenant_id,execution_receipt_digest) REFERENCES public.execution_receipts(tenant_id,digest) ON DELETE RESTRICT,
      CONSTRAINT uq_order_action_effect_run_idempotency UNIQUE (tenant_id,run_id,idempotency_key),
      UNIQUE (tenant_id,side_effect_id), UNIQUE (tenant_id,execution_receipt_digest), UNIQUE (tenant_id,fact_digest),
      CHECK (terminal_outcome IN ('SUCCEEDED','FAILED','COMPENSATED') AND idempotency_key<>'')
    );
    """)


def _install_fences() -> None:
    for table in ORDER_TABLES:
        _sql(f"ALTER TABLE public.{table} ENABLE ROW LEVEL SECURITY;")
        _sql(f"ALTER TABLE public.{table} FORCE ROW LEVEL SECURITY;")
        _sql(f"""CREATE POLICY {table}_tenant_isolation ON public.{table}
          USING (tenant_id=public.runtime_current_tenant() AND public.runtime_context_authorized())
          WITH CHECK (tenant_id=public.runtime_current_tenant() AND public.runtime_context_authorized());""")
        _sql(f"REVOKE ALL ON TABLE public.{table} FROM PUBLIC;")
        _sql(f"REVOKE ALL ON TABLE public.{table} FROM {ORDER_APP_ROLE};")
        _sql(f"GRANT SELECT ON TABLE public.{table} TO {ORDER_APP_ROLE};")
    _sql(f"GRANT EXECUTE ON FUNCTION public.runtime_current_tenant(), public.runtime_current_principal(), "
         f"public.runtime_current_correlation(), public.runtime_context_authorized() TO {ORDER_APP_ROLE};")
    _sql("""CREATE FUNCTION public.order_reject_fact_mutation() RETURNS trigger LANGUAGE plpgsql
      SECURITY DEFINER SET search_path=pg_catalog,public SET row_security=on AS $$
      BEGIN RAISE EXCEPTION 'order facts are append-only'; END; $$;""")
    _sql("REVOKE ALL ON FUNCTION public.order_reject_fact_mutation() FROM PUBLIC;")
    for table in ORDER_TABLES:
        _sql(f"CREATE TRIGGER {table}_append_only BEFORE UPDATE OR DELETE ON public.{table} FOR EACH ROW EXECUTE FUNCTION public.order_reject_fact_mutation();")


def upgrade() -> None:
    _require_order_role()
    _create_tables()
    _install_fences()


def downgrade() -> None:
    _sql("""DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM public.orders LIMIT 1) OR EXISTS (SELECT 1 FROM public.order_source_snapshots LIMIT 1)
        OR EXISTS (SELECT 1 FROM public.order_evidence_links LIMIT 1) OR EXISTS (SELECT 1 FROM public.order_action_requests LIMIT 1)
        OR EXISTS (SELECT 1 FROM public.order_action_effects LIMIT 1) THEN
        RAISE EXCEPTION 'order facts prevent destructive downgrade';
      END IF;
    END $$;""")
    for table in reversed(ORDER_TABLES):
        _sql(f"DROP TRIGGER IF EXISTS {table}_append_only ON public.{table};")
        _sql(f"DROP POLICY IF EXISTS {table}_tenant_isolation ON public.{table};")
    _sql("DROP FUNCTION IF EXISTS public.order_reject_fact_mutation();")
    for table in reversed(ORDER_TABLES):
        _sql(f"DROP TABLE IF EXISTS public.{table};")
