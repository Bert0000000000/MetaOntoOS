"""Add the authoritative WorkItem priority and dependency facts.

Revision ID: 0017_runtime_work_item_priority_dependency_v1
Revises: 0016_control_plane_outbox_retry_v1
Owner: STORY-1.2-01 (Runtime WorkItem authority)

This revision is deliberately additive.  Migration 0003 remains the owner of
``work_items`` and its tenant/session keys; this revision only owns the
priority column, enum and normalized dependency edge table.
"""

from __future__ import annotations

from alembic import op

revision = "0017_runtime_work_item_priority_dependency_v1"
down_revision = "0016_control_plane_outbox_retry_v1"
branch_labels = None
depends_on = None


_PRIORITY_TYPE = "work_item_priority"
_DEPENDENCY_TABLE = "work_item_dependencies"
_FENCE_OWNER = "metaplatform_control_fence_owner"
_DEPLOYMENT_EXECUTOR = "metaplatform_control_database_executor"


def _extend_maintenance_rollback_attestation() -> None:
    """Add the exact 0017 rollback pair without changing the 0003b seam."""

    op.execute(
        f"""
        ALTER TABLE public.maintenance_rollback_attestations
          DROP CONSTRAINT IF EXISTS maintenance_rollback_attestations_source_revision_check;
        ALTER TABLE public.maintenance_rollback_attestations
          DROP CONSTRAINT IF EXISTS maintenance_rollback_attestations_target_revision_check;
        ALTER TABLE public.maintenance_rollback_attestations
          DROP CONSTRAINT IF EXISTS maintenance_rollback_attestations_revision_pair_check;
        ALTER TABLE public.maintenance_rollback_attestations
          ADD CONSTRAINT maintenance_rollback_attestations_revision_pair_check
          CHECK (
            (source_revision='0003b_control_approval_owner_v1'
             AND target_revision='0003a_control_seam_canonical_v1')
            OR
            (source_revision='{revision}' AND target_revision='{down_revision}')
          );
        COMMENT ON CONSTRAINT maintenance_rollback_attestations_revision_pair_check
          ON public.maintenance_rollback_attestations IS
          'Exact immutable rollback pairs retained for 0003b and 0017 maintenance evidence.';

        CREATE OR REPLACE FUNCTION public.runtime_record_maintenance_rollback_attestation(
            requested_payload jsonb,
            requested_payload_canonical text,
            requested_payload_digest text,
            requested_signature_digest text,
            requested_signing_key_id text,
            requested_issuer_id text,
            requested_verified_at timestamptz,
            expected_source_revision text,
            expected_target_revision text
        ) RETURNS uuid
        LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = pg_catalog, public SET row_security=on AS $$
        DECLARE
          expected_keys text[] := ARRAY[
            'schema_version','kind','source_revision','target_revision','database_identity',
            'topology','environment','manifest_digest','migration_receipt_digest','quiescence_digest',
            'storage_inventory_digest','backup_reconciliation_digest','retained_acl_digest','issuer_id',
            'signing_key_id','nonce','issued_at','expires_at'
          ];
          computed_payload_digest text;
          current_head text;
          existing_id uuid;
          existing_digest text;
        BEGIN
          IF current_user <> '{_FENCE_OWNER}'
             OR NOT EXISTS (
               SELECT 1 FROM pg_roles r
                WHERE r.rolname=session_user AND r.rolcanlogin
                  AND NOT r.rolsuper AND NOT r.rolbypassrls
             )
             OR NOT pg_has_role(session_user, '{_DEPLOYMENT_EXECUTOR}', 'member')
             OR EXISTS (
               SELECT 1
                 FROM pg_auth_members m
                 JOIN pg_roles member ON member.oid=m.member
                 JOIN pg_roles granted ON granted.oid=m.roleid
                WHERE member.rolname=session_user
                  AND granted.rolname IN ('metaplatform_artifact_content_owner',
                    'metaplatform_artifact_content_writer',
                    'metaplatform_artifact_storage_worker',
                    'metaplatform_artifact_policy_reader',
                    'metaplatform_control_approval_owner', '{_FENCE_OWNER}')
             ) THEN
            RAISE EXCEPTION 'deployment verifier session denied';
          END IF;
          IF expected_source_revision <> '{revision}'
             OR expected_target_revision <> '{down_revision}'
             OR jsonb_typeof(requested_payload) IS DISTINCT FROM 'object'
             OR requested_payload_canonical IS NULL
             OR requested_payload_canonical::jsonb IS DISTINCT FROM requested_payload
             OR (SELECT count(*) FROM jsonb_object_keys(requested_payload)) <> 18
             OR NOT (requested_payload ?& expected_keys)
             OR requested_payload_digest !~ '^[a-f0-9]{{64}}$'
             OR requested_signature_digest !~ '^[a-f0-9]{{64}}$'
             OR requested_signing_key_id <> requested_payload->>'signing_key_id'
             OR requested_issuer_id <> requested_payload->>'issuer_id'
             OR requested_payload->>'schema_version' <> '1.0'
             OR requested_payload->>'kind' <> 'MAINTENANCE_ROLLBACK_ATTESTATION'
             OR requested_payload->>'source_revision' <> expected_source_revision
             OR requested_payload->>'target_revision' <> expected_target_revision
             OR requested_payload->>'database_identity' <> current_database()
             OR requested_payload->>'manifest_digest' !~ '^[a-f0-9]{{64}}$'
             OR requested_payload->>'migration_receipt_digest' !~ '^[a-f0-9]{{64}}$'
             OR requested_payload->>'quiescence_digest' !~ '^[a-f0-9]{{64}}$'
             OR requested_payload->>'storage_inventory_digest' !~ '^[a-f0-9]{{64}}$'
             OR requested_payload->>'backup_reconciliation_digest' !~ '^[a-f0-9]{{64}}$'
             OR requested_payload->>'retained_acl_digest' !~ '^[a-f0-9]{{64}}$'
             OR requested_payload->>'issuer_id' = ''
             OR requested_payload->>'signing_key_id' = ''
             OR requested_payload->>'nonce' = '' THEN
            RAISE EXCEPTION 'deployment rollback attestation payload invalid';
          END IF;
          computed_payload_digest := encode(
            digest(convert_to(requested_payload_canonical, 'utf8'), 'sha256'), 'hex'
          );
          IF computed_payload_digest <> requested_payload_digest THEN
            RAISE EXCEPTION 'deployment rollback payload digest mismatch';
          END IF;
          IF requested_payload->>'issued_at' IS NULL
             OR requested_payload->>'expires_at' IS NULL
             OR (requested_payload->>'expires_at')::timestamptz
                  <= (requested_payload->>'issued_at')::timestamptz
             OR (requested_payload->>'issued_at')::timestamptz > clock_timestamp()
             OR (requested_payload->>'expires_at')::timestamptz <= clock_timestamp()
             OR requested_verified_at IS NULL
             OR requested_verified_at < (requested_payload->>'issued_at')::timestamptz
             OR requested_verified_at > (requested_payload->>'expires_at')::timestamptz THEN
            RAISE EXCEPTION 'deployment rollback attestation deadline invalid';
          END IF;
          SELECT version_num INTO current_head FROM public.alembic_version;
          IF current_head <> expected_source_revision THEN
            RAISE EXCEPTION 'deployment rollback source head mismatch';
          END IF;
          IF requested_payload->>'retained_acl_digest'
             <> public.runtime_current_maintenance_acl_digest() THEN
            RAISE EXCEPTION 'deployment rollback retained ACL digest mismatch';
          END IF;
          SELECT attestation_id, a.payload_digest
            INTO existing_id, existing_digest
            FROM public.maintenance_rollback_attestations a
           WHERE a.database_identity=requested_payload->>'database_identity'
             AND a.nonce=requested_payload->>'nonce'
           FOR UPDATE;
          IF existing_id IS NOT NULL THEN
            IF existing_digest <> computed_payload_digest THEN
              RAISE EXCEPTION 'deployment rollback nonce reuse';
            END IF;
            RETURN existing_id;
          END IF;
          INSERT INTO public.maintenance_rollback_attestations
            (payload, payload_digest, signature_digest, signing_key_id, issuer_id,
             source_revision, target_revision, database_identity, topology,
             environment, manifest_digest, migration_receipt_digest,
             quiescence_digest, storage_inventory_digest,
             backup_reconciliation_digest, retained_acl_digest, nonce,
             issued_at, expires_at, verified_by, verified_at)
          VALUES
            (requested_payload, computed_payload_digest, requested_signature_digest,
             requested_signing_key_id, requested_issuer_id,
             requested_payload->>'source_revision', requested_payload->>'target_revision',
             requested_payload->>'database_identity', requested_payload->>'topology',
             requested_payload->>'environment', requested_payload->>'manifest_digest',
             requested_payload->>'migration_receipt_digest',
             requested_payload->>'quiescence_digest',
             requested_payload->>'storage_inventory_digest',
             requested_payload->>'backup_reconciliation_digest',
             requested_payload->>'retained_acl_digest', requested_payload->>'nonce',
             (requested_payload->>'issued_at')::timestamptz,
             (requested_payload->>'expires_at')::timestamptz, session_user,
             requested_verified_at)
          RETURNING attestation_id INTO existing_id;
          RETURN existing_id;
        END $$;
        ALTER FUNCTION public.runtime_record_maintenance_rollback_attestation(
          jsonb,text,text,text,text,text,timestamptz,text,text
        ) OWNER TO {_FENCE_OWNER};
        REVOKE ALL ON FUNCTION public.runtime_record_maintenance_rollback_attestation(
          jsonb,text,text,text,text,text,timestamptz,text,text
        ) FROM PUBLIC;
        GRANT EXECUTE ON FUNCTION public.runtime_record_maintenance_rollback_attestation(
          jsonb,text,text,text,text,text,timestamptz,text,text
        ) TO {_DEPLOYMENT_EXECUTOR};

        CREATE OR REPLACE FUNCTION public.runtime_assert_maintenance_rollback_attestation(
          expected_source_revision text,
          expected_target_revision text
        ) RETURNS void
        LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = pg_catalog, public SET row_security=on AS $$
        DECLARE current_head text;
        BEGIN
          IF current_user <> '{_FENCE_OWNER}'
             OR NOT EXISTS (
               SELECT 1 FROM pg_roles r
                WHERE r.rolname=session_user AND r.rolcanlogin
                  AND (r.rolsuper OR pg_has_role(
                    session_user, '{_DEPLOYMENT_EXECUTOR}', 'member'
                  ))
             ) THEN
            RAISE EXCEPTION 'deployment migration session denied';
          END IF;
          IF expected_source_revision <> '{revision}'
             OR expected_target_revision <> '{down_revision}' THEN
            RAISE EXCEPTION '0017 rollback attestation revision pair invalid';
          END IF;
          SELECT version_num INTO current_head FROM public.alembic_version;
          IF NOT EXISTS (
            SELECT 1 FROM public.maintenance_rollback_attestations a
             WHERE a.schema_version='1.0'
               AND a.kind='MAINTENANCE_ROLLBACK_ATTESTATION'
               AND a.source_revision=expected_source_revision
               AND a.target_revision=expected_target_revision
               AND a.database_identity=current_database()
               AND a.expires_at > clock_timestamp()
               AND a.retained_acl_digest=
                   public.runtime_current_maintenance_acl_digest()
               AND current_head=a.source_revision
          ) THEN
            RAISE EXCEPTION
              '0017 rollback requires deployment-signed maintenance attestation for the current database, head, revision pair, expiry, and retained ACL';
          END IF;
        END
        $$;
        ALTER FUNCTION public.runtime_assert_maintenance_rollback_attestation(text,text)
          OWNER TO {_FENCE_OWNER};
        REVOKE ALL ON FUNCTION public.runtime_assert_maintenance_rollback_attestation(text,text)
          FROM PUBLIC;
        GRANT EXECUTE ON FUNCTION public.runtime_assert_maintenance_rollback_attestation(text,text)
          TO {_DEPLOYMENT_EXECUTOR};
        """
    )


def _install_maintenance_rollback_receipts() -> None:
    """Retain immutable one-time execution receipts across 0017 replay."""

    op.execute(
        f"""
        CREATE TABLE IF NOT EXISTS public.maintenance_rollback_attestation_receipts (
          receipt_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          attestation_id uuid NOT NULL UNIQUE,
          source_revision text NOT NULL,
          target_revision text NOT NULL,
          database_identity text NOT NULL,
          attestation_payload_digest text NOT NULL
            CHECK (attestation_payload_digest ~ '^[a-f0-9]{{64}}$'),
          attestation_signature_digest text NOT NULL
            CHECK (attestation_signature_digest ~ '^[a-f0-9]{{64}}$'),
          retained_acl_digest text NOT NULL
            CHECK (retained_acl_digest ~ '^[a-f0-9]{{64}}$'),
          execution_binding_digest text NOT NULL UNIQUE
            CHECK (execution_binding_digest ~ '^[a-f0-9]{{64}}$'),
          consumed_by text NOT NULL,
          consumption_txid bigint NOT NULL,
          consumed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
          CONSTRAINT maintenance_rollback_attestation_receipts_payload_digest_uq
            UNIQUE (attestation_payload_digest),
          CHECK (source_revision='{revision}' AND target_revision='{down_revision}'),
          CHECK (database_identity <> '' AND consumed_by <> '')
        );
        ALTER TABLE public.maintenance_rollback_attestation_receipts
          DROP CONSTRAINT IF EXISTS
            maintenance_rollback_attestation_receipts_attestation_id_fkey;
        DO $$ BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
             WHERE conrelid=
               'public.maintenance_rollback_attestation_receipts'::regclass
               AND conname=
                 'maintenance_rollback_attestation_receipts_payload_digest_uq'
          ) THEN
            ALTER TABLE public.maintenance_rollback_attestation_receipts
              ADD CONSTRAINT
                maintenance_rollback_attestation_receipts_payload_digest_uq
              UNIQUE (attestation_payload_digest);
          END IF;
        END $$;
        COMMENT ON TABLE public.maintenance_rollback_attestation_receipts IS
          'Self-contained immutable rollback consumption evidence; no parent-table lifecycle dependency.';
        ALTER TABLE public.maintenance_rollback_attestation_receipts
          OWNER TO {_FENCE_OWNER};
        ALTER TABLE public.maintenance_rollback_attestation_receipts
          ENABLE ROW LEVEL SECURITY;
        ALTER TABLE public.maintenance_rollback_attestation_receipts
          FORCE ROW LEVEL SECURITY;
        DROP POLICY IF EXISTS maintenance_rollback_attestation_receipts_fence_only
          ON public.maintenance_rollback_attestation_receipts;
        CREATE POLICY maintenance_rollback_attestation_receipts_fence_only
          ON public.maintenance_rollback_attestation_receipts
          USING (current_user = '{_FENCE_OWNER}')
          WITH CHECK (current_user = '{_FENCE_OWNER}');

        CREATE OR REPLACE FUNCTION public.runtime_guard_maintenance_rollback_receipt()
        RETURNS trigger
        LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = pg_catalog, public SET row_security=on AS $$
        BEGIN
          RAISE EXCEPTION 'maintenance rollback consumption receipts are immutable';
        END
        $$;
        ALTER FUNCTION public.runtime_guard_maintenance_rollback_receipt()
          OWNER TO {_FENCE_OWNER};
        REVOKE ALL ON FUNCTION public.runtime_guard_maintenance_rollback_receipt()
          FROM PUBLIC;
        DROP TRIGGER IF EXISTS maintenance_rollback_attestation_receipt_immutable
          ON public.maintenance_rollback_attestation_receipts;
        CREATE TRIGGER maintenance_rollback_attestation_receipt_immutable
          BEFORE UPDATE OR DELETE
          ON public.maintenance_rollback_attestation_receipts
          FOR EACH ROW
          EXECUTE FUNCTION public.runtime_guard_maintenance_rollback_receipt();
        REVOKE ALL ON TABLE public.maintenance_rollback_attestation_receipts
          FROM PUBLIC, {_DEPLOYMENT_EXECUTOR}, metaplatform_control_plane_app,
            metaplatform_runtime_app;

        CREATE OR REPLACE FUNCTION public.runtime_consume_maintenance_rollback_attestation(
          expected_source_revision text,
          expected_target_revision text
        ) RETURNS uuid
        LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = pg_catalog, public SET row_security=on AS $$
        DECLARE
          selected_attestation public.maintenance_rollback_attestations%ROWTYPE;
          new_receipt_id uuid;
          binding_digest text;
        BEGIN
          PERFORM public.runtime_assert_maintenance_rollback_attestation(
            expected_source_revision, expected_target_revision
          );
          PERFORM pg_advisory_xact_lock(hashtextextended(
            'maintenance-rollback-consume:' || current_database() || ':' ||
            expected_source_revision || ':' || expected_target_revision, 0
          ));
          SELECT a.* INTO selected_attestation
            FROM public.maintenance_rollback_attestations a
           WHERE a.source_revision=expected_source_revision
             AND a.target_revision=expected_target_revision
             AND a.database_identity=current_database()
             AND a.expires_at > clock_timestamp()
             AND a.retained_acl_digest=
                 public.runtime_current_maintenance_acl_digest()
             AND NOT EXISTS (
               SELECT 1
                 FROM public.maintenance_rollback_attestation_receipts receipt
                WHERE receipt.attestation_payload_digest=a.payload_digest
             )
           ORDER BY a.verified_at, a.attestation_id
           LIMIT 1
           FOR UPDATE OF a;
          IF NOT FOUND THEN
            RAISE EXCEPTION
              '0017 rollback attestation already consumed or unavailable for this execution';
          END IF;
          binding_digest := encode(digest(convert_to(
            selected_attestation.attestation_id::text || '|' ||
            selected_attestation.payload_digest || '|' ||
            selected_attestation.signature_digest || '|' || current_database() || '|' ||
            expected_source_revision || '|' || expected_target_revision || '|' ||
            txid_current()::text || '|' || clock_timestamp()::text,
            'utf8'), 'sha256'), 'hex');
          INSERT INTO public.maintenance_rollback_attestation_receipts
            (attestation_id, source_revision, target_revision, database_identity,
             attestation_payload_digest, attestation_signature_digest,
             retained_acl_digest, execution_binding_digest, consumed_by,
             consumption_txid)
          VALUES
            (selected_attestation.attestation_id, expected_source_revision,
             expected_target_revision, current_database(),
             selected_attestation.payload_digest,
             selected_attestation.signature_digest,
             selected_attestation.retained_acl_digest, binding_digest,
             session_user, txid_current())
          RETURNING receipt_id INTO new_receipt_id;
          RETURN new_receipt_id;
        END
        $$;
        ALTER FUNCTION public.runtime_consume_maintenance_rollback_attestation(text,text)
          OWNER TO {_FENCE_OWNER};
        REVOKE ALL ON FUNCTION public.runtime_consume_maintenance_rollback_attestation(text,text)
          FROM PUBLIC;
        GRANT EXECUTE ON FUNCTION public.runtime_consume_maintenance_rollback_attestation(text,text)
          TO {_DEPLOYMENT_EXECUTOR};
        """
    )


def upgrade() -> None:
    """Install the WorkItem priority and same-session dependency authority."""

    _extend_maintenance_rollback_attestation()
    _install_maintenance_rollback_receipts()

    # Owner: this migration owns the enum and priority column only.  The DO
    # guard makes a deployment retry safe without changing migration 0003.
    op.execute(
        """
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_type WHERE typname = 'work_item_priority'
          ) THEN
            CREATE TYPE public.work_item_priority AS ENUM ('LOW', 'NORMAL', 'HIGH', 'URGENT');
          END IF;
        END $$;
        ALTER TABLE public.work_items
          ADD COLUMN IF NOT EXISTS priority public.work_item_priority
          NOT NULL DEFAULT 'NORMAL';
        UPDATE public.work_items
           SET priority = 'NORMAL'
         WHERE priority IS NULL;
        ALTER TABLE public.work_items
          ALTER COLUMN priority SET DEFAULT 'NORMAL';
        ALTER TABLE public.work_items
          ALTER COLUMN priority SET NOT NULL;
        ALTER TABLE public.work_items
          DROP CONSTRAINT IF EXISTS work_items_priority_valid;
        ALTER TABLE public.work_items
          ADD CONSTRAINT work_items_priority_valid
          CHECK (priority IN ('LOW', 'NORMAL', 'HIGH', 'URGENT'));
        COMMENT ON COLUMN public.work_items.priority IS
          '0017 Runtime WorkItem authority; server-owned LOW/NORMAL/HIGH/URGENT priority.';
        """
    )

    # Owner: dependency rows are immutable Runtime facts.  Both composite
    # foreign keys carry tenant and BusinessSession ownership, so PostgreSQL
    # itself rejects cross-tenant and cross-session edges.
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS public.work_item_dependencies (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          tenant_id uuid NOT NULL,
          business_session_id uuid NOT NULL,
          work_item_id uuid NOT NULL,
          depends_on_work_item_id uuid NOT NULL,
          created_by uuid NOT NULL,
          created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
          fact_digest text NOT NULL,
          CONSTRAINT work_item_dependencies_tenant_id_uq
            UNIQUE (tenant_id, id),
          CONSTRAINT work_item_dependencies_edge_uq
            UNIQUE (tenant_id, work_item_id, depends_on_work_item_id),
          CONSTRAINT work_item_dependencies_no_self_edge
            CHECK (work_item_id <> depends_on_work_item_id),
          CONSTRAINT work_item_dependencies_fact_digest_sha256
            CHECK (fact_digest ~ '^[a-f0-9]{64}$'),
          CONSTRAINT work_item_dependencies_work_item_fk
            FOREIGN KEY (tenant_id, business_session_id, work_item_id)
            REFERENCES public.work_items (tenant_id, business_session_id, id)
            ON DELETE RESTRICT,
          CONSTRAINT work_item_dependencies_prerequisite_fk
            FOREIGN KEY (tenant_id, business_session_id, depends_on_work_item_id)
            REFERENCES public.work_items (tenant_id, business_session_id, id)
            ON DELETE RESTRICT,
          CONSTRAINT work_item_dependencies_creator_fk
            FOREIGN KEY (created_by)
            REFERENCES public.platform_subjects (subject_id)
            ON DELETE RESTRICT
        );
        COMMENT ON TABLE public.work_item_dependencies IS
          '0017 Runtime authority: immutable same-tenant, same-BusinessSession prerequisite edges.';
        COMMENT ON COLUMN public.work_item_dependencies.fact_digest IS
          'Digest of the immutable dependency fact envelope; recomputed by the Runtime owner.';
        CREATE INDEX IF NOT EXISTS work_item_dependencies_prerequisite_idx
          ON public.work_item_dependencies (tenant_id, business_session_id, depends_on_work_item_id);
        """
    )

    # Owner: a trigger-local advisory lock serializes edge validation within a
    # tenant/session.  The recursive walk then rejects self, transitive and
    # concurrent cycles before an edge becomes authoritative.
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.runtime_validate_work_item_dependency()
        RETURNS trigger AS $$
        DECLARE
          session_state text;
        BEGIN
          IF NEW.work_item_id = NEW.depends_on_work_item_id THEN
            RAISE EXCEPTION 'work item dependency cannot depend on itself'
              USING ERRCODE = '23514';
          END IF;
          PERFORM pg_advisory_xact_lock(hashtextextended(
            'work-item-dependency:' || NEW.tenant_id::text || ':' || NEW.business_session_id::text,
            0));
          SELECT state INTO session_state
            FROM public.business_sessions
           WHERE tenant_id = NEW.tenant_id
             AND id = NEW.business_session_id;
          IF session_state IS DISTINCT FROM 'OPEN' THEN
            RAISE EXCEPTION 'business session must be open for dependency edges'
              USING ERRCODE = '23514';
          END IF;
          IF NOT EXISTS (
            SELECT 1
              FROM public.platform_subjects creator
             WHERE creator.tenant_id = NEW.tenant_id
               AND creator.subject_id = NEW.created_by
          ) THEN
            RAISE EXCEPTION 'work item dependency creator ownership mismatch'
              USING ERRCODE = '23503';
          END IF;
          IF NOT EXISTS (
            SELECT 1
              FROM public.work_items source_item
              JOIN public.work_items prerequisite_item
                ON prerequisite_item.tenant_id = source_item.tenant_id
               AND prerequisite_item.business_session_id = source_item.business_session_id
             WHERE source_item.tenant_id = NEW.tenant_id
               AND source_item.business_session_id = NEW.business_session_id
               AND source_item.id = NEW.work_item_id
               AND prerequisite_item.id = NEW.depends_on_work_item_id
          ) THEN
            RAISE EXCEPTION 'work item dependency ownership mismatch'
              USING ERRCODE = '23503';
          END IF;
          IF EXISTS (
            WITH RECURSIVE reachable(work_item_id) AS (
              SELECT NEW.depends_on_work_item_id
              UNION
              SELECT edge.depends_on_work_item_id
                FROM public.work_item_dependencies edge
                JOIN reachable current_node
                  ON current_node.work_item_id = edge.work_item_id
               WHERE edge.tenant_id = NEW.tenant_id
                 AND edge.business_session_id = NEW.business_session_id
            )
            SELECT 1 FROM reachable
             WHERE work_item_id = NEW.work_item_id
          ) THEN
            RAISE EXCEPTION 'runtime dependency cycle detected'
              USING ERRCODE = '23514';
          END IF;
          RETURN NEW;
        END;
        $$ LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = pg_catalog, public;
        COMMENT ON FUNCTION public.runtime_validate_work_item_dependency() IS
          '0017 owner guard: same-session ownership, open-session and transaction-safe cycle validation.';

        CREATE OR REPLACE FUNCTION public.reject_work_item_dependency_mutation()
        RETURNS trigger AS $$
        BEGIN
          RAISE EXCEPTION 'work item dependency facts are immutable'
            USING ERRCODE = '55000';
        END;
        $$ LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = pg_catalog, public;

        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_trigger
             WHERE tgname = 'aa_work_item_dependencies_authority'
               AND tgrelid = 'public.work_item_dependencies'::regclass
          ) THEN
            CREATE TRIGGER aa_work_item_dependencies_authority
              BEFORE INSERT ON public.work_item_dependencies
              FOR EACH ROW EXECUTE FUNCTION public.runtime_validate_work_item_dependency();
          END IF;
          IF NOT EXISTS (
            SELECT 1 FROM pg_trigger
             WHERE tgname = 'zz_work_item_dependencies_immutable'
               AND tgrelid = 'public.work_item_dependencies'::regclass
          ) THEN
            CREATE TRIGGER zz_work_item_dependencies_immutable
              BEFORE UPDATE OR DELETE ON public.work_item_dependencies
              FOR EACH ROW EXECUTE FUNCTION public.reject_work_item_dependency_mutation();
          END IF;
        END $$;
        """
    )

    # The table follows the same tenant-context boundary as the 0003 Runtime
    # ledger.  No direct UPDATE/DELETE path is granted to the application role.
    op.execute(
        """
        ALTER TABLE public.work_item_dependencies ENABLE ROW LEVEL SECURITY;
        ALTER TABLE public.work_item_dependencies FORCE ROW LEVEL SECURITY;
        DROP POLICY IF EXISTS work_item_dependencies_tenant_isolation
          ON public.work_item_dependencies;
        CREATE POLICY work_item_dependencies_tenant_isolation
          ON public.work_item_dependencies
          USING (
            tenant_id = public.runtime_current_tenant()
            AND public.runtime_context_authorized()
          )
          WITH CHECK (
            tenant_id = public.runtime_current_tenant()
            AND public.runtime_context_authorized()
          );
        REVOKE ALL ON TABLE public.work_item_dependencies FROM PUBLIC;
        REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.work_item_dependencies
          FROM metaplatform_runtime_app;
        GRANT SELECT, INSERT ON TABLE public.work_item_dependencies
          TO metaplatform_runtime_app;
        REVOKE ALL ON FUNCTION public.runtime_validate_work_item_dependency() FROM PUBLIC;
        GRANT EXECUTE ON FUNCTION public.runtime_validate_work_item_dependency()
          TO metaplatform_runtime_app;
        REVOKE ALL ON FUNCTION public.reject_work_item_dependency_mutation() FROM PUBLIC;
        """
    )


def downgrade() -> None:
    """Remove 0017 only after a signed operational quiescence is established.

    The migration cannot safely discard priority facts or dependency history
    while either table is populated.  The deployment operator must therefore
    drain the Runtime ledger first; this guard prevents silent data loss.
    """

    op.execute(
        """
        DO $$
        BEGIN
          IF EXISTS (SELECT 1 FROM public.work_item_dependencies LIMIT 1)
             OR EXISTS (SELECT 1 FROM public.work_items LIMIT 1) THEN
            RAISE EXCEPTION
              '0017 downgrade refused: signed Runtime quiescence required before dropping priority/dependency facts';
          END IF;
        END $$;
        SELECT public.runtime_consume_maintenance_rollback_attestation(
          '0017_runtime_work_item_priority_dependency_v1',
          '0016_control_plane_outbox_retry_v1'
        );
        DROP FUNCTION public.runtime_consume_maintenance_rollback_attestation(text,text);
        DROP FUNCTION public.runtime_assert_maintenance_rollback_attestation(text,text);
        DROP FUNCTION public.runtime_record_maintenance_rollback_attestation(
          jsonb,text,text,text,text,text,timestamptz,text,text
        );
        DROP TRIGGER IF EXISTS zz_work_item_dependencies_immutable
          ON public.work_item_dependencies;
        DROP TRIGGER IF EXISTS aa_work_item_dependencies_authority
          ON public.work_item_dependencies;
        DROP POLICY IF EXISTS work_item_dependencies_tenant_isolation
          ON public.work_item_dependencies;
        DROP FUNCTION IF EXISTS public.reject_work_item_dependency_mutation();
        DROP FUNCTION IF EXISTS public.runtime_validate_work_item_dependency();
        DROP TABLE IF EXISTS public.work_item_dependencies;
        ALTER TABLE public.work_items DROP CONSTRAINT IF EXISTS work_items_priority_valid;
        ALTER TABLE public.work_items DROP COLUMN IF EXISTS priority;
        DROP TYPE IF EXISTS public.work_item_priority;
        """
    )
