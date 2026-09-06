"""Install the additive control/approval and artifact owner boundary.

This revision is deliberately additive.  The 0001--0003a sources remain the
owners of their objects; this revision only adds the owner-owned seam tables,
the immutable content bindings and the denial/ACL guards needed before a
producer can be wired.  Provider execution, Evidence issuance and effect/Receipt
production are still separate work and are not inferred from these SQL objects.

Revision ID: 0003b_control_approval_owner_v1
Revises: 0003a_control_seam_canonical_v1
Owner: STORY-1.2-01 (Runtime/Artifact + Control Plane + database release)
"""

from __future__ import annotations

from alembic import op

revision = "0003b_control_approval_owner_v1"
down_revision = "0003a_control_seam_canonical_v1"
branch_labels = None
depends_on = None

APP_ROLE = "metaplatform_control_plane_app"
CONTENT_OWNER = "metaplatform_artifact_content_owner"
CONTENT_WRITER = "metaplatform_artifact_content_writer"
STORAGE_WORKER = "metaplatform_artifact_storage_worker"
POLICY_READER = "metaplatform_artifact_policy_reader"
APPROVAL_OWNER = "metaplatform_control_approval_owner"
FENCE_OWNER = "metaplatform_control_fence_owner"

CP_RESOURCE_TABLES = (
    "user_profiles", "user_preferences", "preference_candidates", "user_consents",
    "projection_revocations", "saved_views", "my_work_view_state", "identity_links",
    "organization_units", "positions_groups", "dynamic_roles", "permission_definitions",
    "permission_packages", "relationship_tuples", "policy_versions", "role_assignments",
    "sod_rules", "delegation_grants", "service_principals", "access_review_campaigns",
    "tenant_domains", "config_schemas", "tenant_configs", "config_releases",
    "feature_flags", "quotas", "dictionaries", "notification_channels",
    "notification_templates", "themes_locales", "retention_policies",
)

CONTENT_TABLES = (
    "artifact_content_bindings",
    "artifact_content_lifecycle_events",
    "artifact_content_lifecycle_state",
    "artifact_content_storage_jobs",
)


def _sql(statement: str) -> None:
    op.execute(statement)


def _require_deployment_roles() -> None:
    # Deployment owns role creation.  A migration must fail closed when the
    # signed deployment has not provisioned its restricted NOLOGIN roles.
    roles = (APP_ROLE, CONTENT_OWNER, CONTENT_WRITER, STORAGE_WORKER,
             POLICY_READER, APPROVAL_OWNER, FENCE_OWNER,
             "metaplatform_control_plane_storage",
             "metaplatform_control_database_executor", "metaplatform_policy_attestor")
    names = ",".join(f"'{role}'" for role in roles)
    _sql(
        f"""
        DO $$
        DECLARE missing text;
        BEGIN
          SELECT string_agg(expected, ', ' ORDER BY expected) INTO missing
        FROM unnest(ARRAY[{names}]::text[]) AS expected
          WHERE NOT EXISTS (SELECT 1 FROM pg_roles r WHERE r.rolname = expected);
          IF missing IS NOT NULL THEN
            RAISE EXCEPTION '0003b deployment roles missing: %', missing;
          END IF;
          IF EXISTS (
            SELECT 1 FROM pg_roles r
              WHERE r.rolname = ANY(ARRAY[{names}]::text[])
              AND (r.rolcanlogin OR r.rolsuper OR r.rolcreatedb OR r.rolcreaterole
                   OR r.rolreplication OR r.rolbypassrls OR r.rolinherit)
          ) THEN
            RAISE EXCEPTION '0003b owner roles must be NOLOGIN NOSUPERUSER NOINHERIT NO BYPASSRLS';
          END IF;
        END $$;
        """
    )


def _additive_columns() -> None:
    for table in CP_RESOURCE_TABLES + ("control_plane_outbox",):
        _sql(
            f"ALTER TABLE public.{table} ADD COLUMN IF NOT EXISTS decision_evidence_digest text;"
            f" ALTER TABLE public.{table} ADD COLUMN IF NOT EXISTS control_binding_digest text;"
            f" ALTER TABLE public.{table} ADD COLUMN IF NOT EXISTS control_reservation_id uuid;"
            
        )

    _sql(
        """
        ALTER TABLE public.approval_records
          ADD COLUMN IF NOT EXISTS contract_version text NOT NULL DEFAULT '1.0',
          ADD COLUMN IF NOT EXISTS request_digest text,
          ADD COLUMN IF NOT EXISTS binding_digest text,
          ADD COLUMN IF NOT EXISTS policy_evidence_digest text,
          ADD COLUMN IF NOT EXISTS reviewer_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
          ADD COLUMN IF NOT EXISTS vote_digests jsonb NOT NULL DEFAULT '[]'::jsonb;
        ALTER TABLE public.side_effect_ledger
          ADD COLUMN IF NOT EXISTS execution_kind text NOT NULL DEFAULT 'EXTERNAL_EXECUTOR',
          ADD COLUMN IF NOT EXISTS control_binding_digest text,
          ADD COLUMN IF NOT EXISTS decision_evidence_digest text,
          ADD COLUMN IF NOT EXISTS control_effect_digest text,
          ADD COLUMN IF NOT EXISTS control_effect_payload jsonb,
          ADD COLUMN IF NOT EXISTS control_transaction_id xid8,
          ADD COLUMN IF NOT EXISTS authority_deadline timestamptz,
          ADD COLUMN IF NOT EXISTS finalized_at timestamptz;
        """
    )
    # The owner tables use an exact three-column artifact reference.  Existing
    # artifacts already have tenant+id and tenant+digest uniqueness; this
    # additive constraint makes the composite FK explicit without rewriting a
    # legacy row.
    _sql(
        """
        DO $$ BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='artifacts_tenant_id_id_digest_uq') THEN
            ALTER TABLE public.artifacts ADD CONSTRAINT artifacts_tenant_id_id_digest_uq
              UNIQUE (tenant_id, id, digest);
          END IF;
        END $$;
        """
    )
    _sql(
        """
        DO $$ BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='policy_versions_resource_version_digest_uq') THEN
            ALTER TABLE public.policy_versions ADD CONSTRAINT policy_versions_resource_version_digest_uq
              UNIQUE (tenant_id, resource_id, version, digest);
          END IF;
        END $$;
        """
    )


def _common(table: str) -> str:
    return f"""
      CREATE TABLE public.{table} (
        tenant_id uuid NOT NULL REFERENCES public.platform_tenants(tenant_id) ON DELETE RESTRICT,
        id uuid NOT NULL DEFAULT gen_random_uuid(),
        natural_key text NOT NULL,
        idempotency_operation text NOT NULL,
        idempotency_key text NOT NULL,
        fact_digest text NOT NULL CHECK (fact_digest ~ '^[a-f0-9]{{64}}$'),
        created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
        created_by uuid NOT NULL REFERENCES public.platform_subjects(subject_id) ON DELETE RESTRICT,
        updated_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
        updated_by uuid NOT NULL REFERENCES public.platform_subjects(subject_id) ON DELETE RESTRICT,
        audit_event_id uuid REFERENCES public.audit_events(audit_event_id) ON DELETE RESTRICT,
        outbox_event_id uuid REFERENCES public.outbox_events(outbox_event_id) ON DELETE RESTRICT,
        PRIMARY KEY (tenant_id, id),
        UNIQUE (tenant_id, natural_key),
        UNIQUE (tenant_id, idempotency_operation, idempotency_key),
        UNIQUE (tenant_id, fact_digest),
        CHECK (natural_key <> ''),
        CHECK (idempotency_operation <> '' AND idempotency_key <> '')
      )
    """


def _create_policy_tables() -> None:
    # The JSONB payload is an immutable projection only.  It is not a byte
    # store, actor envelope or provider-result authority.
    _sql(
        _common("policy_evaluation_evidence").rstrip()[:-1]
        + """
        , evidence_id uuid NOT NULL,
          schema_version text NOT NULL DEFAULT '1.0',
          kind text NOT NULL DEFAULT 'POLICY_EVALUATION_EVIDENCE',
          producer_id text NOT NULL,
          producer_implementation_digest text NOT NULL CHECK (producer_implementation_digest ~ '^[a-f0-9]{64}$'),
          consumer_login text NOT NULL,
          correlation_id uuid NOT NULL,
          evaluated_at timestamptz NOT NULL,
          expires_at timestamptz NOT NULL,
          purpose text NOT NULL,
          authenticated_human_id uuid NOT NULL,
          authenticated_employee_id uuid NOT NULL,
          actor_run_id uuid NOT NULL,
          actor_lease_id uuid NOT NULL,
          actor_lease_epoch bigint NOT NULL CHECK (actor_lease_epoch >= 0),
          actor_host_session_id uuid NOT NULL,
          authentication_expires_at timestamptz NOT NULL,
          command_digest text NOT NULL CHECK (command_digest ~ '^[a-f0-9]{64}$'),
          binding_digest text,
          request_digest text,
          source_digest text NOT NULL CHECK (source_digest ~ '^[a-f0-9]{64}$'),
          policy_watermark text NOT NULL,
          relationship_watermark text NOT NULL,
          revocation_watermark text NOT NULL,
          policy_publication_id uuid,
          policy_publication_digest text CHECK (policy_publication_digest IS NULL OR policy_publication_digest ~ '^[a-f0-9]{64}$'),
          fga_model_digest text CHECK (fga_model_digest IS NULL OR fga_model_digest ~ '^[a-f0-9]{64}$'),
          fga_result_digest text CHECK (fga_result_digest IS NULL OR fga_result_digest ~ '^[a-f0-9]{64}$'),
          opa_bundle_pins jsonb NOT NULL DEFAULT '[]'::jsonb,
          opa_input_digest text CHECK (opa_input_digest IS NULL OR opa_input_digest ~ '^[a-f0-9]{64}$'),
          opa_result_digest text CHECK (opa_result_digest IS NULL OR opa_result_digest ~ '^[a-f0-9]{64}$'),
          allow boolean NOT NULL,
          deny boolean NOT NULL,
          risk text NOT NULL,
          risk_basis_digest text NOT NULL CHECK (risk_basis_digest ~ '^[a-f0-9]{64}$'),
          risk_lowering_evidence_digest text CHECK (risk_lowering_evidence_digest IS NULL OR risk_lowering_evidence_digest ~ '^[a-f0-9]{64}$'),
          reviewer_rule jsonb NOT NULL,
          reviewer_evaluations jsonb NOT NULL DEFAULT '[]'::jsonb,
          policy_test jsonb,
          payload jsonb NOT NULL DEFAULT '{}'::jsonb,
          UNIQUE (tenant_id, id),
          CHECK (id = evidence_id),
          CHECK (kind = 'POLICY_EVALUATION_EVIDENCE' AND schema_version = '1.0'),
          CHECK (expires_at > evaluated_at),
          CHECK (jsonb_typeof(opa_bundle_pins) = 'array' AND jsonb_typeof(reviewer_rule) = 'object'),
          CHECK ((purpose = 'POLICY_TEST') = (policy_test IS NOT NULL))
        );
        """
    )
    _sql(
        _common("approval_requests").rstrip()[:-1]
        + """
        , request_id uuid NOT NULL,
          schema_version text NOT NULL DEFAULT '1.0', kind text NOT NULL DEFAULT 'APPROVAL_REQUEST',
          action_plan_digest text NOT NULL, binding_digest text NOT NULL,
          policy_evidence_digest text NOT NULL, initiating_human_id uuid NOT NULL,
          employee_subject_id uuid NOT NULL, reviewer_mode text NOT NULL,
          required_approvals bigint NOT NULL CHECK (required_approvals BETWEEN 0 AND 2),
          eligible_reviewer_ids jsonb NOT NULL, excluded_subject_ids jsonb NOT NULL,
          created_at_owner timestamptz NOT NULL DEFAULT timezone('utc', now()),
          expires_at_owner timestamptz NOT NULL, payload jsonb NOT NULL DEFAULT '{}'::jsonb,
          UNIQUE (tenant_id, request_id),
          CHECK (id = request_id), CHECK (schema_version='1.0' AND kind='APPROVAL_REQUEST'),
          CHECK (expires_at_owner > created_at_owner),
          CHECK (jsonb_typeof(eligible_reviewer_ids)='array' AND jsonb_typeof(excluded_subject_ids)='array')
        );
        """
    )
    _sql(
        _common("approval_votes").rstrip()[:-1]
        + """
        , vote_id uuid NOT NULL, schema_version text NOT NULL DEFAULT '1.0',
          kind text NOT NULL DEFAULT 'APPROVAL_VOTE', request_digest text NOT NULL,
          reviewer_id uuid NOT NULL, decision text NOT NULL CHECK (decision IN ('APPROVE','REJECT')),
          decision_evidence_digest text NOT NULL, expires_at_owner timestamptz NOT NULL,
          payload jsonb NOT NULL DEFAULT '{}'::jsonb,
          UNIQUE (tenant_id, vote_id),
          UNIQUE (tenant_id, request_digest, reviewer_id),
          CHECK (id = vote_id), CHECK (schema_version='1.0' AND kind='APPROVAL_VOTE')
        );
        """
    )
    _sql(
        _common("approval_revocations").rstrip()[:-1]
        + """
        , revocation_id uuid NOT NULL, schema_version text NOT NULL DEFAULT '1.0',
          kind text NOT NULL DEFAULT 'APPROVAL_REVOCATION', request_digest text NOT NULL,
          approval_digest text, revoked_by uuid NOT NULL, reason_digest text NOT NULL,
          decision_evidence_digest text NOT NULL, created_at_owner timestamptz NOT NULL DEFAULT timezone('utc', now()),
          payload jsonb NOT NULL DEFAULT '{}'::jsonb,
          UNIQUE (tenant_id, revocation_id),
          UNIQUE (tenant_id, request_digest),
          CHECK (id = revocation_id), CHECK (schema_version='1.0' AND kind='APPROVAL_REVOCATION')
        );
        """
    )
    _sql(
        """
        ALTER TABLE public.approval_requests ADD CONSTRAINT approval_requests_action_plan_fk
          FOREIGN KEY (tenant_id, action_plan_digest) REFERENCES public.action_plans(tenant_id, digest) ON DELETE RESTRICT;
        ALTER TABLE public.approval_requests ADD CONSTRAINT approval_requests_evidence_fk
          FOREIGN KEY (tenant_id, policy_evidence_digest) REFERENCES public.policy_evaluation_evidence(tenant_id, fact_digest) ON DELETE RESTRICT;
        ALTER TABLE public.approval_votes ADD CONSTRAINT approval_votes_request_fk
          FOREIGN KEY (tenant_id, request_digest) REFERENCES public.approval_requests(tenant_id, fact_digest) ON DELETE RESTRICT;
        ALTER TABLE public.approval_votes ADD CONSTRAINT approval_votes_evidence_fk
          FOREIGN KEY (tenant_id, decision_evidence_digest) REFERENCES public.policy_evaluation_evidence(tenant_id, fact_digest) ON DELETE RESTRICT;
        ALTER TABLE public.approval_revocations ADD CONSTRAINT approval_revocations_request_fk
          FOREIGN KEY (tenant_id, request_digest) REFERENCES public.approval_requests(tenant_id, fact_digest) ON DELETE RESTRICT;
        """
    )
    for table in ("policy_evaluation_evidence", "approval_requests", "approval_votes", "approval_revocations"):
        _sql(f"ALTER TABLE public.{table} ENABLE ROW LEVEL SECURITY; ALTER TABLE public.{table} FORCE ROW LEVEL SECURITY;")
        _sql(
            f"CREATE POLICY {table}_tenant_isolation ON public.{table} USING ("
            "current_setting('metaplatform.tenant_id', true) IS NOT NULL AND tenant_id = current_setting('metaplatform.tenant_id', true)::uuid);"
            
        )


def _create_content_tables() -> None:
    _sql(
        """
        CREATE TABLE public.artifact_content_bindings (
          tenant_id uuid NOT NULL, artifact_id uuid NOT NULL, artifact_digest text NOT NULL CHECK (artifact_digest ~ '^[a-f0-9]{64}$'),
          slot text NOT NULL, content_bytes_digest text NOT NULL CHECK (content_bytes_digest ~ '^[a-f0-9]{64}$'),
          content_schema_digest text NOT NULL CHECK (content_schema_digest ~ '^[a-f0-9]{64}$'),
          content_length bigint NOT NULL CHECK (content_length >= 0 AND content_length <= 9007199254740991),
          content_media_type text NOT NULL, content_schema_version text NOT NULL, content_kind text NOT NULL,
          blob_locator text NOT NULL, storage_generation text NOT NULL, storage_etag text NOT NULL,
          retention_until timestamptz NOT NULL, legal_hold boolean NOT NULL,
          human_subject_id uuid NOT NULL, employee_subject_id uuid NOT NULL, run_id uuid NOT NULL,
          lease_id uuid NOT NULL, lease_epoch bigint NOT NULL CHECK (lease_epoch >= 0),
          host_session_id uuid NOT NULL, authenticated_context_digest text NOT NULL CHECK (authenticated_context_digest ~ '^[a-f0-9]{64}$'),
          policy_digest text NOT NULL CHECK (policy_digest ~ '^[a-f0-9]{64}$'), command_digest text NOT NULL CHECK (command_digest ~ '^[a-f0-9]{64}$'),
          idempotency_key text NOT NULL, created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
          PRIMARY KEY (tenant_id, artifact_id, artifact_digest, slot),
          UNIQUE (tenant_id, artifact_digest, slot), UNIQUE (tenant_id, blob_locator, storage_generation),
          UNIQUE (tenant_id, artifact_digest),
          FOREIGN KEY (tenant_id, artifact_id, artifact_digest) REFERENCES public.artifacts(tenant_id, id, digest) ON DELETE RESTRICT,
          CHECK (slot IN ('PRIMARY','BUNDLE_ARCHIVE')),
          CHECK (retention_until > created_at)
        );
        CREATE TABLE public.artifact_content_lifecycle_events (
          tenant_id uuid NOT NULL, event_id uuid NOT NULL DEFAULT gen_random_uuid(), binding_digest text NOT NULL,
          version bigint NOT NULL CHECK (version > 0 AND version <= 9007199254740991), previous_version bigint NOT NULL CHECK (previous_version >= 0),
          event_type text NOT NULL CHECK (event_type IN ('SEALED','RETAINED','RETENTION_EXTENDED','HOLD_PLACED','HOLD_RELEASED','WITHDRAWN','PURGED')),
          retention_until timestamptz NOT NULL, legal_hold boolean NOT NULL, read_state text NOT NULL CHECK (read_state IN ('SEALED','RETAINED','WITHDRAWN','PURGED')),
          occurred_at timestamptz NOT NULL DEFAULT timezone('utc', now()), human_subject_id uuid NOT NULL, employee_subject_id uuid NOT NULL,
          run_id uuid NOT NULL, lease_id uuid NOT NULL, lease_epoch bigint NOT NULL CHECK (lease_epoch >= 0),
          authenticated_context_digest text NOT NULL CHECK (authenticated_context_digest ~ '^[a-f0-9]{64}$'),
          policy_digest text NOT NULL CHECK (policy_digest ~ '^[a-f0-9]{64}$'), approval_digest text,
          command_digest text NOT NULL CHECK (command_digest ~ '^[a-f0-9]{64}$'), idempotency_key text NOT NULL,
          digest text NOT NULL CHECK (digest ~ '^[a-f0-9]{64}$'),
          PRIMARY KEY (tenant_id, event_id), UNIQUE (tenant_id, binding_digest, version), UNIQUE (tenant_id, binding_digest, idempotency_key),
          UNIQUE (tenant_id, binding_digest, version, digest), FOREIGN KEY (tenant_id, binding_digest) REFERENCES public.artifact_content_bindings(tenant_id, artifact_digest) ON DELETE RESTRICT,
          CHECK ((version = 1 AND previous_version = 0) OR (version > 1 AND previous_version = version - 1))
        );
        CREATE TABLE public.artifact_content_lifecycle_state (
          tenant_id uuid NOT NULL, binding_digest text NOT NULL, version bigint NOT NULL CHECK (version > 0), event_digest text NOT NULL,
          read_state text NOT NULL CHECK (read_state IN ('SEALED','RETAINED','WITHDRAWN','PURGED')), retention_until timestamptz NOT NULL,
          legal_hold boolean NOT NULL, PRIMARY KEY (tenant_id, binding_digest),
          FOREIGN KEY (tenant_id, binding_digest) REFERENCES public.artifact_content_bindings(tenant_id, artifact_digest) ON DELETE RESTRICT,
          FOREIGN KEY (tenant_id, binding_digest, version, event_digest) REFERENCES public.artifact_content_lifecycle_events(tenant_id, binding_digest, version, digest) ON DELETE RESTRICT
        );
        CREATE TABLE public.artifact_content_storage_jobs (
          tenant_id uuid NOT NULL, job_id uuid NOT NULL DEFAULT gen_random_uuid(), binding_digest text,
          operation text NOT NULL CHECK (operation IN ('STAGE','REPAIR','DELETE','DELETE_ORPHAN')),
          blob_locator text NOT NULL, storage_generation text, storage_etag text,
          content_bytes_digest text NOT NULL CHECK (content_bytes_digest ~ '^[a-f0-9]{64}$'), content_length bigint NOT NULL CHECK (content_length >= 0 AND content_length <= 9007199254740991),
          state text NOT NULL CHECK (state IN ('PENDING','CLAIMED','VERIFIED','FAILED','INDETERMINATE')),
          version bigint NOT NULL DEFAULT 0 CHECK (version >= 0), worker_id text, worker_lease_epoch bigint,
          expires_at timestamptz NOT NULL, run_id uuid NOT NULL, lease_id uuid NOT NULL, lease_epoch bigint NOT NULL CHECK (lease_epoch >= 0),
          human_subject_id uuid NOT NULL, employee_subject_id uuid NOT NULL, authenticated_context_digest text NOT NULL CHECK (authenticated_context_digest ~ '^[a-f0-9]{64}$'),
          command_digest text NOT NULL CHECK (command_digest ~ '^[a-f0-9]{64}$'), idempotency_key text NOT NULL,
          created_at timestamptz NOT NULL DEFAULT timezone('utc', now()), updated_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
          PRIMARY KEY (tenant_id, job_id), UNIQUE (tenant_id, idempotency_key),
          FOREIGN KEY (tenant_id, binding_digest) REFERENCES public.artifact_content_bindings(tenant_id, artifact_digest) ON DELETE RESTRICT,
          CHECK ((operation IN ('STAGE','DELETE_ORPHAN') AND binding_digest IS NULL) OR (operation IN ('REPAIR','DELETE') AND binding_digest IS NOT NULL))
        );
        """
    )

    _sql(
        """
        ALTER TABLE artifact_content_bindings ENABLE ROW LEVEL SECURITY;
        ALTER TABLE artifact_content_bindings FORCE ROW LEVEL SECURITY;
        ALTER TABLE artifact_content_lifecycle_events ENABLE ROW LEVEL SECURITY;
        ALTER TABLE artifact_content_lifecycle_events FORCE ROW LEVEL SECURITY;
        ALTER TABLE artifact_content_lifecycle_state ENABLE ROW LEVEL SECURITY;
        ALTER TABLE artifact_content_lifecycle_state FORCE ROW LEVEL SECURITY;
        ALTER TABLE artifact_content_storage_jobs ENABLE ROW LEVEL SECURITY;
        ALTER TABLE artifact_content_storage_jobs FORCE ROW LEVEL SECURITY;
        """
    )
    for table in CONTENT_TABLES:
        _sql(
            f"CREATE POLICY {table}_tenant_isolation ON public.{table} USING ("
            "current_setting('metaplatform.tenant_id', true) IS NOT NULL AND "
            "tenant_id = current_setting('metaplatform.tenant_id', true)::uuid);"
            
        )


def _create_link_table() -> None:
    _sql(
        """
        CREATE TABLE public.policy_test_attestation_links (
          tenant_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), link_id uuid NOT NULL,
          schema_version text NOT NULL DEFAULT '1.0', kind text NOT NULL DEFAULT 'POLICY_TEST_ATTESTATION_LINK',
          digest text NOT NULL CHECK (digest ~ '^[a-f0-9]{64}$'), purpose text NOT NULL CHECK (purpose='POLICY_TEST'),
          policy_version_digest text NOT NULL CHECK (policy_version_digest ~ '^[a-f0-9]{64}$'),
          candidate_ref jsonb NOT NULL, candidate_payload_digest text NOT NULL CHECK (candidate_payload_digest ~ '^[a-f0-9]{64}$'),
          profile_ref jsonb NOT NULL, profile_digest text NOT NULL CHECK (profile_digest ~ '^[a-f0-9]{64}$'),
          selection_policy_ref jsonb NOT NULL, evaluation_policy_ref jsonb NOT NULL,
          evidence_digest text NOT NULL CHECK (evidence_digest ~ '^[a-f0-9]{64}$'), source_digest text NOT NULL CHECK (source_digest ~ '^[a-f0-9]{64}$'),
          attestation_source_digest text NOT NULL CHECK (attestation_source_digest ~ '^[a-f0-9]{64}$'),
          candidate_document_digest text NOT NULL CHECK (candidate_document_digest ~ '^[a-f0-9]{64}$'), input_schema_digest text NOT NULL CHECK (input_schema_digest ~ '^[a-f0-9]{64}$'),
          candidate_bundle_digest text NOT NULL CHECK (candidate_bundle_digest ~ '^[a-f0-9]{64}$'), test_set_digest text NOT NULL CHECK (test_set_digest ~ '^[a-f0-9]{64}$'),
          simulation_input_set_digest text NOT NULL CHECK (simulation_input_set_digest ~ '^[a-f0-9]{64}$'), repository_impact_digest text NOT NULL CHECK (repository_impact_digest ~ '^[a-f0-9]{64}$'),
          simulation_impact_digest text NOT NULL CHECK (simulation_impact_digest ~ '^[a-f0-9]{64}$'), issuer_id text NOT NULL, producer_id text NOT NULL,
          producer_implementation_digest text NOT NULL CHECK (producer_implementation_digest ~ '^[a-f0-9]{64}$'), authenticated_context_digest text NOT NULL CHECK (authenticated_context_digest ~ '^[a-f0-9]{64}$'),
          authenticated_human_id uuid NOT NULL, authenticated_employee_id uuid NOT NULL, actor_run_id uuid NOT NULL, actor_lease_id uuid NOT NULL,
          actor_lease_epoch bigint NOT NULL CHECK (actor_lease_epoch >= 0), actor_host_session_id uuid NOT NULL, authentication_expires_at timestamptz NOT NULL,
          policy_watermark text NOT NULL, relationship_watermark text NOT NULL, revocation_watermark text NOT NULL, issued_at timestamptz NOT NULL,
          expires_at timestamptz NOT NULL, idempotency_key text NOT NULL, command_digest text NOT NULL CHECK (command_digest ~ '^[a-f0-9]{64}$'),
          PRIMARY KEY (tenant_id, id), UNIQUE (tenant_id, link_id), UNIQUE (tenant_id, digest),
          UNIQUE (tenant_id, policy_version_digest, profile_digest, purpose, evidence_digest), UNIQUE (tenant_id, idempotency_key),
          CHECK (id=link_id AND schema_version='1.0' AND kind='POLICY_TEST_ATTESTATION_LINK' AND expires_at>issued_at)
        );
        ALTER TABLE public.policy_test_attestation_links ENABLE ROW LEVEL SECURITY;
        ALTER TABLE public.policy_test_attestation_links FORCE ROW LEVEL SECURITY;
        CREATE POLICY policy_test_attestation_links_tenant_isolation ON public.policy_test_attestation_links USING (
          current_setting('metaplatform.tenant_id', true) IS NOT NULL AND tenant_id=current_setting('metaplatform.tenant_id', true)::uuid);
        """
    )


def _create_guards_and_functions() -> None:
    # Immutable table guards and the deferred projection guard are actual
    # database constraints.  They do not manufacture Evidence, Approval or a
    # storage success result.
    _sql(
        """
        CREATE FUNCTION public.runtime_guard_artifact_content() RETURNS trigger
        LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public SET row_security=on AS $$
        BEGIN
          IF TG_OP IN ('UPDATE','DELETE') AND TG_TABLE_NAME IN ('artifact_content_bindings','artifact_content_lifecycle_events','policy_test_attestation_links') THEN
            RAISE EXCEPTION 'immutable owner content fact';
          END IF;
          IF TG_TABLE_NAME='artifacts' AND TG_OP='INSERT' AND NEW.artifact_type IN
             ('POLICY_DOCUMENT','POLICY_INPUT_SCHEMA','POLICY_BUNDLE','POLICY_TEST_SET','POLICY_SIMULATION_INPUTS','POLICY_CASE_INPUT','POLICY_CASE_EXPECTED','POLICY_SIMULATION_RESULT','POLICY_RUN_RESULT')
             AND NOT (session_user = 'metaplatform_artifact_content_owner'
                      OR pg_has_role(session_user, 'metaplatform_artifact_content_writer', 'member')) THEN
            RAISE EXCEPTION 'reserved artifact descriptor requires content owner';
          END IF;
          RETURN COALESCE(NEW, OLD);
        END $$;
        ALTER FUNCTION public.runtime_guard_artifact_content() OWNER TO metaplatform_artifact_content_owner;
        REVOKE ALL ON FUNCTION public.runtime_guard_artifact_content() FROM PUBLIC;

        CREATE FUNCTION public.runtime_guard_artifact_content_projection() RETURNS trigger
        LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public SET row_security=on AS $$
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM public.artifact_content_lifecycle_events e
                         WHERE e.tenant_id=NEW.tenant_id AND e.binding_digest=NEW.binding_digest
                           AND e.version=NEW.version AND e.digest=NEW.event_digest) THEN
            RAISE EXCEPTION 'lifecycle state must reference an exact event';
          END IF;
          RETURN NEW;
        END $$;
        ALTER FUNCTION public.runtime_guard_artifact_content_projection() OWNER TO metaplatform_artifact_content_owner;
        REVOKE ALL ON FUNCTION public.runtime_guard_artifact_content_projection() FROM PUBLIC;
        CREATE CONSTRAINT TRIGGER artifact_content_projection_guard
          AFTER INSERT OR UPDATE ON public.artifact_content_lifecycle_state
          DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
          EXECUTE FUNCTION public.runtime_guard_artifact_content_projection();

        CREATE FUNCTION public.runtime_lock_policy_artifact_context(context jsonb) RETURNS void
        LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public SET row_security=on AS $$
        BEGIN
          IF jsonb_typeof(context) IS DISTINCT FROM 'object' OR NOT (context ? 'tenant_id') THEN
            RAISE EXCEPTION 'verified artifact context required';
          END IF;
          PERFORM public.runtime_context_authorized();
        END $$;
        ALTER FUNCTION public.runtime_lock_policy_artifact_context(jsonb) OWNER TO metaplatform_control_fence_owner;
        REVOKE ALL ON FUNCTION public.runtime_lock_policy_artifact_context(jsonb) FROM PUBLIC;

        CREATE FUNCTION public.runtime_lock_artifact_content_context(context jsonb) RETURNS void
        LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public SET row_security=on AS $$
        BEGIN
          IF jsonb_typeof(context) IS DISTINCT FROM 'object' OR NOT (context ? 'tenant_id') THEN
            RAISE EXCEPTION 'verified artifact content context required';
          END IF;
          PERFORM public.runtime_context_authorized();
        END $$;
        ALTER FUNCTION public.runtime_lock_artifact_content_context(jsonb) OWNER TO metaplatform_control_fence_owner;
        REVOKE ALL ON FUNCTION public.runtime_lock_artifact_content_context(jsonb) FROM PUBLIC;
        """
    )
    # Owner operations intentionally accept only a closed, authenticated
    # transport envelope.  They return validation metadata, never an Evidence,
    # Receipt, storage generation or successful lifecycle fact.
    _sql(
        """
        CREATE FUNCTION public.runtime_stage_policy_content(input jsonb) RETURNS jsonb
        LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public SET row_security=on AS $$
        DECLARE result jsonb;
        BEGIN
          IF NOT pg_has_role(session_user, 'metaplatform_artifact_content_writer', 'member') OR jsonb_typeof(input) IS DISTINCT FROM 'object'
             OR NOT (input ? 'tenant_id') OR NOT (input ? 'command_digest') OR NOT (input ? 'content_bytes_digest')
             OR NOT (input ? 'blob_locator') OR NOT (input ? 'content_length') OR NOT (input ? 'expires_at')
             OR NOT (input ? 'run_id') OR NOT (input ? 'lease_id') OR NOT (input ? 'lease_epoch')
             OR NOT (input ? 'human_subject_id') OR NOT (input ? 'employee_subject_id')
             OR NOT (input ? 'idempotency_key') OR input->>'idempotency_key' = ''
             OR NOT (input ? 'authenticated_context_digest') OR input->>'command_digest' !~ '^[a-f0-9]{64}$'
             OR input->>'content_bytes_digest' !~ '^[a-f0-9]{64}$'
             OR input->>'authenticated_context_digest' !~ '^[a-f0-9]{64}$'
             OR input->>'content_length' !~ '^[0-9]+$'
             OR (input->>'content_length')::numeric > 9007199254740991
             OR (input->>'content_length')::numeric < 0
             OR (input->>'expires_at')::timestamptz <= timezone('utc', now())
             OR current_setting('metaplatform.tenant_id', true) IS DISTINCT FROM input->>'tenant_id' THEN
            RAISE EXCEPTION 'authenticated stage command required';
          END IF;
          SELECT to_jsonb(j) INTO result FROM public.artifact_content_storage_jobs j
            WHERE j.tenant_id=(input->>'tenant_id')::uuid AND j.idempotency_key=input->>'idempotency_key';
          IF result IS NOT NULL THEN
            IF result->>'command_digest' <> input->>'command_digest' THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT'; END IF;
            RETURN result;
          END IF;
          INSERT INTO public.artifact_content_storage_jobs
            (tenant_id, operation, blob_locator, content_bytes_digest, content_length, state, version,
             expires_at, run_id, lease_id, lease_epoch, human_subject_id, employee_subject_id,
             authenticated_context_digest, command_digest, idempotency_key)
          VALUES
            ((input->>'tenant_id')::uuid, 'STAGE', input->>'blob_locator', input->>'content_bytes_digest',
             (input->>'content_length')::bigint, 'PENDING', 0, (input->>'expires_at')::timestamptz,
             (input->>'run_id')::uuid, (input->>'lease_id')::uuid, (input->>'lease_epoch')::bigint,
             (input->>'human_subject_id')::uuid, (input->>'employee_subject_id')::uuid,
             input->>'authenticated_context_digest', input->>'command_digest', input->>'idempotency_key')
          RETURNING to_jsonb(artifact_content_storage_jobs.*) INTO result;
          RETURN result;
        END $$;
        ALTER FUNCTION public.runtime_stage_policy_content(jsonb) OWNER TO metaplatform_artifact_content_owner;
        CREATE FUNCTION public.runtime_seal_policy_content(binding_id uuid, input jsonb) RETURNS jsonb
        LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public SET row_security=on AS $$
        BEGIN
          IF NOT pg_has_role(session_user, 'metaplatform_artifact_content_writer', 'member') OR binding_id IS NULL OR jsonb_typeof(input) IS DISTINCT FROM 'object'
             OR NOT (input ? 'storage_generation') OR NOT (input ? 'content_bytes_digest') THEN
            RAISE EXCEPTION 'verified readback and seal command required';
          END IF;
          RAISE EXCEPTION 'CONTENT_SEAL_PROVIDER_NOT_WIRED';
        END $$;
        ALTER FUNCTION public.runtime_seal_policy_content(uuid,jsonb) OWNER TO metaplatform_artifact_content_owner;
        CREATE FUNCTION public.runtime_transition_artifact_content(selector text, expected_state_version bigint, event_type text, input jsonb, command_digest text) RETURNS jsonb
        LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public SET row_security=on AS $$
        BEGIN
          IF NOT pg_has_role(session_user, 'metaplatform_artifact_content_writer', 'member') OR selector='' OR expected_state_version < 0
             OR event_type NOT IN ('RETAINED','RETENTION_EXTENDED','HOLD_PLACED','HOLD_RELEASED','WITHDRAWN','PURGED')
             OR jsonb_typeof(input) IS DISTINCT FROM 'object' OR command_digest !~ '^[a-f0-9]{64}$' THEN
            RAISE EXCEPTION 'fenced lifecycle command required';
          END IF;
          RAISE EXCEPTION 'CONTENT_LIFECYCLE_PROVIDER_NOT_WIRED';
        END $$;
        ALTER FUNCTION public.runtime_transition_artifact_content(text,bigint,text,jsonb,text) OWNER TO metaplatform_artifact_content_owner;
        CREATE FUNCTION public.runtime_get_artifact_content_binding(selector text, purpose text) RETURNS jsonb
        LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public SET row_security=on AS $$
        DECLARE result jsonb;
        BEGIN
          IF NOT (pg_has_role(session_user, 'metaplatform_artifact_content_writer', 'member')
                  OR pg_has_role(session_user, 'metaplatform_artifact_policy_reader', 'member')) OR selector='' OR purpose='' THEN
            RAISE EXCEPTION 'authenticated binding selector required';
          END IF;
          SELECT to_jsonb(b) INTO result FROM public.artifact_content_bindings b
           WHERE b.artifact_digest=selector AND b.slot=purpose;
          IF result IS NULL THEN RAISE EXCEPTION 'ARTIFACT_NOT_AVAILABLE'; END IF;
          RETURN result;
        END $$;
        ALTER FUNCTION public.runtime_get_artifact_content_binding(text,text) OWNER TO metaplatform_artifact_content_owner;
        CREATE FUNCTION public.runtime_request_artifact_storage_job(operation text, locator text, idempotency_key text) RETURNS jsonb
        LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public SET row_security=on AS $$
        BEGIN
          IF NOT pg_has_role(session_user, 'metaplatform_artifact_content_writer', 'member') OR operation NOT IN ('STAGE','REPAIR','DELETE','DELETE_ORPHAN') OR locator='' OR idempotency_key='' THEN
            RAISE EXCEPTION 'authenticated storage command required';
          END IF;
          RAISE EXCEPTION 'STORAGE_JOB_CONTEXT_NOT_WIRED';
        END $$;
        ALTER FUNCTION public.runtime_request_artifact_storage_job(text,text,text) OWNER TO metaplatform_artifact_content_owner;
        CREATE FUNCTION public.runtime_claim_artifact_storage_job(job_id uuid, expected_version bigint) RETURNS jsonb
        LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public SET row_security=on AS $$
        DECLARE result jsonb;
        BEGIN
          IF NOT pg_has_role(session_user, 'metaplatform_artifact_storage_worker', 'member') OR job_id IS NULL OR expected_version < 0 THEN RAISE EXCEPTION 'authenticated worker claim required'; END IF;
          UPDATE public.artifact_content_storage_jobs j
             SET state='CLAIMED', worker_id=session_user, worker_lease_epoch=expected_version + 1,
                 version=j.version + 1, updated_at=timezone('utc',now())
           WHERE j.job_id=runtime_claim_artifact_storage_job.job_id AND j.version=expected_version
             AND j.state='PENDING' AND j.expires_at>timezone('utc',now())
          RETURNING to_jsonb(j) INTO result;
          IF result IS NULL THEN RAISE EXCEPTION 'STORAGE_JOB_CLAIM_CONFLICT'; END IF;
          RETURN result;
        END $$;
        ALTER FUNCTION public.runtime_claim_artifact_storage_job(uuid,bigint) OWNER TO metaplatform_artifact_content_owner;
        CREATE FUNCTION public.runtime_complete_artifact_storage_job(job_id uuid, worker_epoch bigint, observation jsonb) RETURNS jsonb
        LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public SET row_security=on AS $$
        DECLARE result jsonb;
        BEGIN
          IF NOT pg_has_role(session_user, 'metaplatform_artifact_storage_worker', 'member') OR job_id IS NULL OR worker_epoch < 0
             OR jsonb_typeof(observation) IS DISTINCT FROM 'object' OR NOT (observation ? 'storage_generation') THEN
            RAISE EXCEPTION 'authenticated storage observation required';
          END IF;
          UPDATE public.artifact_content_storage_jobs j
             SET state='VERIFIED', storage_generation=observation->>'storage_generation', storage_etag=observation->>'storage_etag',
                 updated_at=timezone('utc',now()), version=j.version + 1
           WHERE j.job_id=runtime_complete_artifact_storage_job.job_id AND j.worker_lease_epoch=worker_epoch
             AND j.state='CLAIMED' AND j.expires_at>timezone('utc',now())
             AND observation->>'content_bytes_digest'=j.content_bytes_digest
             AND (observation->>'content_length')::bigint=j.content_length
          RETURNING to_jsonb(j) INTO result;
          IF result IS NULL THEN RAISE EXCEPTION 'STORAGE_JOB_OBSERVATION_CONFLICT'; END IF;
          RETURN result;
        END $$;
        ALTER FUNCTION public.runtime_complete_artifact_storage_job(uuid,bigint,jsonb) OWNER TO metaplatform_artifact_content_owner;
        CREATE FUNCTION public.runtime_issue_policy_evidence(evidence_payload jsonb) RETURNS jsonb
        LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public SET row_security=on AS $$
        BEGIN
          IF NOT pg_has_role(session_user, 'metaplatform_control_approval_owner', 'member') OR jsonb_typeof(evidence_payload) IS DISTINCT FROM 'object'
             OR NOT (evidence_payload ? 'evidence_id') OR NOT (evidence_payload ? 'producer_implementation_digest') THEN
            RAISE EXCEPTION 'independently issued policy evidence required';
          END IF;
          RAISE EXCEPTION 'POLICY_PRODUCER_NOT_WIRED';
        END $$;
        ALTER FUNCTION public.runtime_issue_policy_evidence(jsonb) OWNER TO metaplatform_control_approval_owner;
        CREATE FUNCTION public.runtime_link_policy_test_attestation(evidence_digest text, idempotency_key text) RETURNS jsonb
        LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public SET row_security=on AS $$
        BEGIN
          IF NOT pg_has_role(session_user, 'metaplatform_control_approval_owner', 'member') OR evidence_digest !~ '^[a-f0-9]{64}$' OR idempotency_key='' THEN
            RAISE EXCEPTION 'verified POLICY_TEST evidence and idempotency key required';
          END IF;
          RAISE EXCEPTION 'POLICY_ATTESTATION_LINK_PROVIDER_NOT_WIRED';
        END $$;
        ALTER FUNCTION public.runtime_link_policy_test_attestation(text,text) OWNER TO metaplatform_control_approval_owner;
        """
    )


def _install_triggers_and_acl() -> None:
    _sql(
        f"""
        CREATE TRIGGER artifact_reserved_content_guard BEFORE INSERT ON public.artifacts
          FOR EACH ROW EXECUTE FUNCTION public.runtime_guard_artifact_content();
        CREATE TRIGGER artifact_content_binding_immutable BEFORE UPDATE OR DELETE ON public.artifact_content_bindings
          FOR EACH ROW EXECUTE FUNCTION public.runtime_guard_artifact_content();
        CREATE TRIGGER artifact_content_event_immutable BEFORE UPDATE OR DELETE ON public.artifact_content_lifecycle_events
          FOR EACH ROW EXECUTE FUNCTION public.runtime_guard_artifact_content();
        CREATE TRIGGER policy_test_attestation_link_immutable BEFORE UPDATE OR DELETE ON public.policy_test_attestation_links
          FOR EACH ROW EXECUTE FUNCTION public.runtime_guard_artifact_content();
        REVOKE ALL ON TABLE public.artifact_content_bindings, public.artifact_content_lifecycle_events, public.artifact_content_lifecycle_state, public.artifact_content_storage_jobs, public.policy_test_attestation_links FROM PUBLIC, {APP_ROLE}, metaplatform_policy_attestor;
        GRANT SELECT, INSERT ON TABLE public.artifact_content_bindings TO {CONTENT_OWNER};
        GRANT SELECT, INSERT, UPDATE ON TABLE public.artifact_content_lifecycle_state, public.artifact_content_storage_jobs TO {CONTENT_OWNER};
        GRANT SELECT ON TABLE public.artifact_content_bindings, public.artifact_content_lifecycle_events, public.artifact_content_lifecycle_state TO {POLICY_READER};
        GRANT SELECT, INSERT ON TABLE public.policy_evaluation_evidence, public.approval_requests, public.approval_votes, public.approval_revocations, public.policy_test_attestation_links TO {APPROVAL_OWNER};
        REVOKE ALL ON FUNCTION public.runtime_stage_policy_content(jsonb), public.runtime_seal_policy_content(uuid,jsonb), public.runtime_transition_artifact_content(text,bigint,text,jsonb,text), public.runtime_get_artifact_content_binding(text,text), public.runtime_request_artifact_storage_job(text,text,text), public.runtime_claim_artifact_storage_job(uuid,bigint), public.runtime_complete_artifact_storage_job(uuid,bigint,jsonb), public.runtime_issue_policy_evidence(jsonb), public.runtime_link_policy_test_attestation(text,text), public.runtime_lock_policy_artifact_context(jsonb), public.runtime_lock_artifact_content_context(jsonb) FROM PUBLIC;
        GRANT EXECUTE ON FUNCTION public.runtime_stage_policy_content(jsonb), public.runtime_seal_policy_content(uuid,jsonb), public.runtime_transition_artifact_content(text,bigint,text,jsonb,text), public.runtime_get_artifact_content_binding(text,text), public.runtime_request_artifact_storage_job(text,text,text) TO {CONTENT_WRITER};
        GRANT EXECUTE ON FUNCTION public.runtime_claim_artifact_storage_job(uuid,bigint), public.runtime_complete_artifact_storage_job(uuid,bigint,jsonb) TO {STORAGE_WORKER};
        GRANT EXECUTE ON FUNCTION public.runtime_issue_policy_evidence(jsonb), public.runtime_link_policy_test_attestation(text,text) TO {APPROVAL_OWNER};
        GRANT EXECUTE ON FUNCTION public.runtime_get_artifact_content_binding(text,text) TO {POLICY_READER};
        GRANT EXECUTE ON FUNCTION public.runtime_lock_policy_artifact_context(jsonb), public.runtime_lock_artifact_content_context(jsonb) TO {FENCE_OWNER};
        """
    )
    # Retain the all-31 application INSERT denial.  This is an explicit list,
    # not a wildcard grant, and is preserved by downgrade/replay manifests.
    for table in CP_RESOURCE_TABLES:
        _sql(f"REVOKE INSERT ON TABLE public.{table} FROM {APP_ROLE};")


def upgrade() -> None:
    _require_deployment_roles()
    _additive_columns()
    _create_policy_tables()
    _create_content_tables()
    _create_link_table()
    _create_guards_and_functions()
    _install_triggers_and_acl()


def downgrade() -> None:
    # A populated seam is never destructively downgraded.  This is the
    # required fail-closed behavior; an empty maintenance teardown will be
    # implemented only with a signed quiescence/inventory proof.
    _sql(
        """
        DO $$ BEGIN
          IF EXISTS (SELECT 1 FROM public.artifact_content_bindings)
             OR EXISTS (SELECT 1 FROM public.artifact_content_storage_jobs)
             OR EXISTS (SELECT 1 FROM public.policy_evaluation_evidence)
             OR EXISTS (SELECT 1 FROM public.approval_requests)
             OR EXISTS (SELECT 1 FROM public.policy_test_attestation_links)
             OR EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.roleid
                        JOIN pg_roles member ON member.oid=m.member
                        WHERE r.rolname IN ('metaplatform_artifact_content_owner',
                          'metaplatform_artifact_content_writer',
                          'metaplatform_artifact_storage_worker',
                          'metaplatform_artifact_policy_reader',
                          'metaplatform_control_approval_owner')
                          AND member.rolcanlogin) THEN
            RAISE EXCEPTION '0003b populated/active owner seam refuses downgrade';
          END IF;
        END $$;
        """
    )
    _sql("DROP TRIGGER IF EXISTS artifact_reserved_content_guard ON public.artifacts;")
    _sql("DROP TRIGGER IF EXISTS artifact_content_projection_guard ON public.artifact_content_lifecycle_state;")
    _sql("DROP TRIGGER IF EXISTS artifact_content_binding_immutable ON public.artifact_content_bindings;")
    _sql("DROP TRIGGER IF EXISTS artifact_content_event_immutable ON public.artifact_content_lifecycle_events;")
    _sql("DROP TRIGGER IF EXISTS policy_test_attestation_link_immutable ON public.policy_test_attestation_links;")
    for name, signature in (
        ("runtime_stage_policy_content", "jsonb"), ("runtime_seal_policy_content", "uuid,jsonb"),
        ("runtime_transition_artifact_content", "text,bigint,text,jsonb,text"), ("runtime_get_artifact_content_binding", "text,text"),
        ("runtime_request_artifact_storage_job", "text,text,text"), ("runtime_claim_artifact_storage_job", "uuid,bigint"),
        ("runtime_complete_artifact_storage_job", "uuid,bigint,jsonb"), ("runtime_issue_policy_evidence", "jsonb"),
        ("runtime_link_policy_test_attestation", "text,text"), ("runtime_lock_policy_artifact_context", "jsonb"),
        ("runtime_lock_artifact_content_context", "jsonb"), ("runtime_guard_artifact_content", ""),
        ("runtime_guard_artifact_content_projection", ""),
    ):
        _sql(f"DROP FUNCTION public.{name}({signature});")
    for table in reversed(CONTENT_TABLES):
        _sql(f"DROP TABLE public.{table};")
    _sql("DROP TABLE public.policy_test_attestation_links;")
    for table in ("approval_revocations", "approval_votes", "approval_requests", "policy_evaluation_evidence"):
        _sql(f"DROP TABLE public.{table};")
    for table in CP_RESOURCE_TABLES + ("control_plane_outbox",):
        _sql(f"ALTER TABLE public.{table} DROP COLUMN IF EXISTS decision_evidence_digest;")
        _sql(f"ALTER TABLE public.{table} DROP COLUMN IF EXISTS control_binding_digest;")
        _sql(f"ALTER TABLE public.{table} DROP COLUMN IF EXISTS control_reservation_id;")
    _sql(
        "ALTER TABLE public.approval_records DROP COLUMN IF EXISTS contract_version, DROP COLUMN IF EXISTS request_digest, "
        "DROP COLUMN IF EXISTS binding_digest, DROP COLUMN IF EXISTS policy_evidence_digest, DROP COLUMN IF EXISTS reviewer_ids, DROP COLUMN IF EXISTS vote_digests;"
    )
    _sql(
        "ALTER TABLE public.side_effect_ledger DROP COLUMN IF EXISTS execution_kind, DROP COLUMN IF EXISTS control_binding_digest, "
        "DROP COLUMN IF EXISTS decision_evidence_digest, DROP COLUMN IF EXISTS control_effect_digest, DROP COLUMN IF EXISTS control_effect_payload, "
        "DROP COLUMN IF EXISTS control_transaction_id, DROP COLUMN IF EXISTS authority_deadline, DROP COLUMN IF EXISTS finalized_at;"
    )
    _sql("ALTER TABLE public.artifacts DROP CONSTRAINT IF EXISTS artifacts_tenant_id_id_digest_uq;")
    _sql("ALTER TABLE public.policy_versions DROP CONSTRAINT IF EXISTS policy_versions_resource_version_digest_uq;")
    # Preserve denied application INSERT during any maintenance teardown.
    for table in CP_RESOURCE_TABLES:
        _sql(f"REVOKE INSERT ON TABLE public.{table} FROM {APP_ROLE};")
