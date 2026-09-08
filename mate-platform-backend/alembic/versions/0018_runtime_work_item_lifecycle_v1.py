"""Add the append-only WorkItem retire command ledger.

Revision ID: 0018_runtime_work_item_lifecycle_v1
Revises: 0017_runtime_work_item_priority_dependency_v1
Owner: STORY-1.2-01 (Runtime WorkItem authority)

The existing ``work_items`` row remains the state authority.  This revision
only stores immutable command/result facts so the Runtime owner can reconcile
idempotent retries without creating a second WorkItem state machine.
"""

from __future__ import annotations

from alembic import op

revision = "0018_runtime_work_item_lifecycle_v1"
down_revision = "0017_runtime_work_item_priority_dependency_v1"
branch_labels = None
depends_on = None


_TABLE = "work_item_lifecycle_commands"
_RUNTIME_ROLE = "metaplatform_runtime_app"
_FENCE_OWNER = "metaplatform_control_fence_owner"
_DEPLOYMENT_EXECUTOR = "metaplatform_control_database_executor"
_ROLLBACK_RECORD = "runtime_record_work_item_lifecycle_rollback_attestation"
_ROLLBACK_ASSERT = "runtime_assert_work_item_lifecycle_rollback_attestation"
_ROLLBACK_CONSUME = "runtime_consume_work_item_lifecycle_rollback_attestation"
_ROLLBACK_ATTESTATION_TABLE = "work_item_lifecycle_rollback_attestations"
_ROLLBACK_RECEIPT_TABLE = "work_item_lifecycle_rollback_receipts"


def _install_rollback_attestation_seam() -> None:
    """Install a self-contained signed seam for the 0018 -> 0017 pair.

    The parent maintenance tables are owned by 0003b/0017 and must retain
    their exact revision checks when 0018 is downgraded.  0018 therefore owns
    dedicated attestation and receipt archives instead of widening those
    parent constraints.
    """

    op.execute(
        f"""
        CREATE TABLE IF NOT EXISTS public.{_ROLLBACK_ATTESTATION_TABLE} (
          attestation_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          schema_version text NOT NULL DEFAULT '1.0',
          kind text NOT NULL DEFAULT 'MAINTENANCE_ROLLBACK_ATTESTATION',
          payload jsonb NOT NULL,
          payload_digest text NOT NULL UNIQUE CHECK (payload_digest ~ '^[a-f0-9]{{64}}$'),
          signature_digest text NOT NULL CHECK (signature_digest ~ '^[a-f0-9]{{64}}$'),
          signing_key_id text NOT NULL,
          issuer_id text NOT NULL,
          source_revision text NOT NULL,
          target_revision text NOT NULL,
          database_identity text NOT NULL,
          topology text NOT NULL,
          environment text NOT NULL,
          manifest_digest text NOT NULL CHECK (manifest_digest ~ '^[a-f0-9]{{64}}$'),
          migration_receipt_digest text NOT NULL CHECK (migration_receipt_digest ~ '^[a-f0-9]{{64}}$'),
          quiescence_digest text NOT NULL CHECK (quiescence_digest ~ '^[a-f0-9]{{64}}$'),
          storage_inventory_digest text NOT NULL CHECK (storage_inventory_digest ~ '^[a-f0-9]{{64}}$'),
          backup_reconciliation_digest text NOT NULL CHECK (backup_reconciliation_digest ~ '^[a-f0-9]{{64}}$'),
          retained_acl_digest text NOT NULL CHECK (retained_acl_digest ~ '^[a-f0-9]{{64}}$'),
          nonce text NOT NULL,
          issued_at timestamptz NOT NULL,
          expires_at timestamptz NOT NULL,
          verified_by text NOT NULL,
          verified_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
          UNIQUE (database_identity, nonce),
          CHECK (schema_version='1.0' AND kind='MAINTENANCE_ROLLBACK_ATTESTATION'),
          CHECK (source_revision='{revision}' AND target_revision='{down_revision}'),
          CHECK (database_identity <> '' AND topology <> '' AND environment <> ''),
          CHECK (issuer_id <> '' AND signing_key_id <> '' AND nonce <> ''),
          CHECK (expires_at > issued_at AND verified_at >= issued_at AND verified_at <= expires_at)
        );
        ALTER TABLE public.{_ROLLBACK_ATTESTATION_TABLE} OWNER TO {_FENCE_OWNER};
        ALTER TABLE public.{_ROLLBACK_ATTESTATION_TABLE} ENABLE ROW LEVEL SECURITY;
        ALTER TABLE public.{_ROLLBACK_ATTESTATION_TABLE} FORCE ROW LEVEL SECURITY;
        DROP POLICY IF EXISTS {_ROLLBACK_ATTESTATION_TABLE}_fence_only
          ON public.{_ROLLBACK_ATTESTATION_TABLE};
        CREATE POLICY {_ROLLBACK_ATTESTATION_TABLE}_fence_only
          ON public.{_ROLLBACK_ATTESTATION_TABLE}
          USING (current_user = '{_FENCE_OWNER}')
          WITH CHECK (current_user = '{_FENCE_OWNER}');
        REVOKE ALL ON TABLE public.{_ROLLBACK_ATTESTATION_TABLE} FROM PUBLIC;

        CREATE TABLE IF NOT EXISTS public.{_ROLLBACK_RECEIPT_TABLE} (
          receipt_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          attestation_id uuid NOT NULL UNIQUE,
          source_revision text NOT NULL,
          target_revision text NOT NULL,
          database_identity text NOT NULL,
          attestation_payload_digest text NOT NULL UNIQUE
            CHECK (attestation_payload_digest ~ '^[a-f0-9]{{64}}$'),
          attestation_signature_digest text NOT NULL
            CHECK (attestation_signature_digest ~ '^[a-f0-9]{{64}}$'),
          retained_acl_digest text NOT NULL CHECK (retained_acl_digest ~ '^[a-f0-9]{{64}}$'),
          execution_binding_digest text NOT NULL UNIQUE
            CHECK (execution_binding_digest ~ '^[a-f0-9]{{64}}$'),
          consumed_by text NOT NULL,
          consumption_txid bigint NOT NULL,
          consumed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
          CHECK (source_revision='{revision}' AND target_revision='{down_revision}'),
          CHECK (database_identity <> '' AND consumed_by <> '')
        );
        ALTER TABLE public.{_ROLLBACK_RECEIPT_TABLE} OWNER TO {_FENCE_OWNER};
        ALTER TABLE public.{_ROLLBACK_RECEIPT_TABLE} ENABLE ROW LEVEL SECURITY;
        ALTER TABLE public.{_ROLLBACK_RECEIPT_TABLE} FORCE ROW LEVEL SECURITY;
        DROP POLICY IF EXISTS {_ROLLBACK_RECEIPT_TABLE}_fence_only
          ON public.{_ROLLBACK_RECEIPT_TABLE};
        CREATE POLICY {_ROLLBACK_RECEIPT_TABLE}_fence_only
          ON public.{_ROLLBACK_RECEIPT_TABLE}
          USING (current_user = '{_FENCE_OWNER}')
          WITH CHECK (current_user = '{_FENCE_OWNER}');
        REVOKE ALL ON TABLE public.{_ROLLBACK_RECEIPT_TABLE} FROM PUBLIC;

        CREATE OR REPLACE FUNCTION public.runtime_guard_work_item_lifecycle_rollback_archive()
        RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = pg_catalog, public AS $$
        BEGIN
          RAISE EXCEPTION '0018 rollback archives are immutable';
        END $$;
        ALTER FUNCTION public.runtime_guard_work_item_lifecycle_rollback_archive()
          OWNER TO {_FENCE_OWNER};
        REVOKE ALL ON FUNCTION public.runtime_guard_work_item_lifecycle_rollback_archive()
          FROM PUBLIC;
        DROP TRIGGER IF EXISTS {_ROLLBACK_ATTESTATION_TABLE}_immutable
          ON public.{_ROLLBACK_ATTESTATION_TABLE};
        CREATE TRIGGER {_ROLLBACK_ATTESTATION_TABLE}_immutable
          BEFORE UPDATE OR DELETE ON public.{_ROLLBACK_ATTESTATION_TABLE}
          FOR EACH ROW EXECUTE FUNCTION public.runtime_guard_work_item_lifecycle_rollback_archive();
        DROP TRIGGER IF EXISTS {_ROLLBACK_RECEIPT_TABLE}_immutable
          ON public.{_ROLLBACK_RECEIPT_TABLE};
        CREATE TRIGGER {_ROLLBACK_RECEIPT_TABLE}_immutable
          BEFORE UPDATE OR DELETE ON public.{_ROLLBACK_RECEIPT_TABLE}
          FOR EACH ROW EXECUTE FUNCTION public.runtime_guard_work_item_lifecycle_rollback_archive();

        CREATE OR REPLACE FUNCTION public.{_ROLLBACK_RECORD}(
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
            FROM public.{_ROLLBACK_ATTESTATION_TABLE} a
           WHERE a.database_identity=requested_payload->>'database_identity'
             AND a.nonce=requested_payload->>'nonce'
           FOR UPDATE;
          IF existing_id IS NOT NULL THEN
            IF existing_digest <> computed_payload_digest THEN
              RAISE EXCEPTION 'deployment rollback nonce reuse';
            END IF;
            RETURN existing_id;
          END IF;
          INSERT INTO public.{_ROLLBACK_ATTESTATION_TABLE}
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
        ALTER FUNCTION public.{_ROLLBACK_RECORD}(
          jsonb,text,text,text,text,text,timestamptz,text,text
        ) OWNER TO {_FENCE_OWNER};
        REVOKE ALL ON FUNCTION public.{_ROLLBACK_RECORD}(
          jsonb,text,text,text,text,text,timestamptz,text,text
        ) FROM PUBLIC;
        GRANT EXECUTE ON FUNCTION public.{_ROLLBACK_RECORD}(
          jsonb,text,text,text,text,text,timestamptz,text,text
        ) TO {_DEPLOYMENT_EXECUTOR};

        CREATE OR REPLACE FUNCTION public.{_ROLLBACK_ASSERT}(
          expected_source_revision text, expected_target_revision text
        ) RETURNS void
        LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = pg_catalog, public SET row_security=on AS $$
        DECLARE current_head text;
        BEGIN
          IF current_user <> '{_FENCE_OWNER}'
             OR NOT EXISTS (
               SELECT 1 FROM pg_roles r
                WHERE r.rolname=session_user AND r.rolcanlogin
                  AND (r.rolsuper OR pg_has_role(session_user, '{_DEPLOYMENT_EXECUTOR}', 'member'))
             ) THEN
            RAISE EXCEPTION 'deployment migration session denied';
          END IF;
          IF expected_source_revision <> '{revision}'
             OR expected_target_revision <> '{down_revision}' THEN
            RAISE EXCEPTION '0018 rollback attestation revision pair invalid';
          END IF;
          SELECT version_num INTO current_head FROM public.alembic_version;
          IF NOT EXISTS (
            SELECT 1 FROM public.{_ROLLBACK_ATTESTATION_TABLE} a
             WHERE a.schema_version='1.0'
               AND a.kind='MAINTENANCE_ROLLBACK_ATTESTATION'
               AND a.source_revision=expected_source_revision
               AND a.target_revision=expected_target_revision
               AND a.database_identity=current_database()
               AND a.expires_at > clock_timestamp()
               AND a.retained_acl_digest=public.runtime_current_maintenance_acl_digest()
               AND current_head=a.source_revision
          ) THEN
            RAISE EXCEPTION
              '0018 rollback requires deployment-signed maintenance attestation for the current database, head, revision pair, expiry, and retained ACL';
          END IF;
        END $$;
        ALTER FUNCTION public.{_ROLLBACK_ASSERT}(text,text) OWNER TO {_FENCE_OWNER};
        REVOKE ALL ON FUNCTION public.{_ROLLBACK_ASSERT}(text,text) FROM PUBLIC;
        GRANT EXECUTE ON FUNCTION public.{_ROLLBACK_ASSERT}(text,text)
          TO {_DEPLOYMENT_EXECUTOR};

        CREATE OR REPLACE FUNCTION public.{_ROLLBACK_CONSUME}(
          expected_source_revision text, expected_target_revision text
        ) RETURNS uuid
        LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = pg_catalog, public SET row_security=on AS $$
        DECLARE
          selected_attestation public.{_ROLLBACK_ATTESTATION_TABLE}%ROWTYPE;
          new_receipt_id uuid;
          binding_digest text;
        BEGIN
          PERFORM public.{_ROLLBACK_ASSERT}(
            expected_source_revision, expected_target_revision
          );
          PERFORM pg_advisory_xact_lock(hashtextextended(
            'maintenance-rollback-consume:' || current_database() || ':' ||
            expected_source_revision || ':' || expected_target_revision, 0
          ));
          SELECT a.* INTO selected_attestation
            FROM public.{_ROLLBACK_ATTESTATION_TABLE} a
           WHERE a.source_revision=expected_source_revision
             AND a.target_revision=expected_target_revision
             AND a.database_identity=current_database()
             AND a.expires_at > clock_timestamp()
             AND a.retained_acl_digest=public.runtime_current_maintenance_acl_digest()
             AND NOT EXISTS (
               SELECT 1 FROM public.{_ROLLBACK_RECEIPT_TABLE} receipt
                WHERE receipt.attestation_payload_digest=a.payload_digest
             )
           ORDER BY a.verified_at, a.attestation_id
           LIMIT 1
           FOR UPDATE OF a;
          IF NOT FOUND THEN
            RAISE EXCEPTION
              '0018 rollback attestation already consumed or unavailable for this execution';
          END IF;
          binding_digest := encode(digest(convert_to(
            selected_attestation.attestation_id::text || '|' ||
            selected_attestation.payload_digest || '|' ||
            selected_attestation.signature_digest || '|' || current_database() || '|' ||
            expected_source_revision || '|' || expected_target_revision || '|' ||
            txid_current()::text || '|' || clock_timestamp()::text,
            'utf8'), 'sha256'), 'hex');
          INSERT INTO public.{_ROLLBACK_RECEIPT_TABLE}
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
        END $$;
        ALTER FUNCTION public.{_ROLLBACK_CONSUME}(text,text) OWNER TO {_FENCE_OWNER};
        REVOKE ALL ON FUNCTION public.{_ROLLBACK_CONSUME}(text,text) FROM PUBLIC;
        GRANT EXECUTE ON FUNCTION public.{_ROLLBACK_CONSUME}(text,text)
          TO {_DEPLOYMENT_EXECUTOR};
        """
    )


def upgrade() -> None:
    """Install the tenant/session-scoped immutable command fact ledger."""

    _install_rollback_attestation_seam()
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS public.work_item_lifecycle_commands (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          tenant_id uuid NOT NULL,
          business_session_id uuid NOT NULL,
          work_item_id uuid NOT NULL,
          action text NOT NULL,
          command_digest text NOT NULL,
          idempotency_key text NOT NULL,
          expected_state text NOT NULL,
          expected_state_version integer NOT NULL,
          result_state text NOT NULL,
          result_state_version integer NOT NULL,
          impact_report_digest text NOT NULL,
          human_subject_id uuid NOT NULL,
          employee_subject_id uuid NOT NULL,
          policy_watermark text NOT NULL,
          relationship_watermark text NOT NULL,
          revocation_watermark text NOT NULL,
          result_fact_digest text NOT NULL,
          created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
          CONSTRAINT work_item_lifecycle_commands_work_item_fk
            FOREIGN KEY (tenant_id, business_session_id, work_item_id)
            REFERENCES public.work_items (tenant_id, business_session_id, id)
            ON DELETE RESTRICT,
          CONSTRAINT work_item_lifecycle_commands_action_valid
            CHECK (action IN ('cancel', 'close', 'archive')),
          CONSTRAINT work_item_lifecycle_commands_state_valid
            CHECK (expected_state IN ('OPEN', 'BLOCKED', 'CANCELLED', 'CLOSED', 'ARCHIVED')),
          CONSTRAINT work_item_lifecycle_commands_transition_valid
            CHECK (
              (action = 'cancel' AND expected_state IN ('OPEN', 'BLOCKED')
                AND result_state = 'CANCELLED')
              OR (action = 'close' AND expected_state IN ('OPEN', 'BLOCKED')
                AND result_state = 'CLOSED')
              OR (action = 'archive' AND expected_state IN ('CANCELLED', 'CLOSED')
                AND result_state = 'ARCHIVED')
            ),
          CONSTRAINT work_item_lifecycle_commands_result_state_valid
            CHECK (result_state IN ('CANCELLED', 'CLOSED', 'ARCHIVED')),
          CONSTRAINT work_item_lifecycle_commands_version_valid
            CHECK (
              expected_state_version >= 0
              AND result_state_version = expected_state_version + 1
            ),
          CONSTRAINT work_item_lifecycle_commands_command_digest_sha256
            CHECK (command_digest ~ '^[a-f0-9]{64}$'),
          CONSTRAINT work_item_lifecycle_commands_impact_digest_sha256
            CHECK (impact_report_digest ~ '^[a-f0-9]{64}$'),
          CONSTRAINT work_item_lifecycle_commands_result_digest_sha256
            CHECK (result_fact_digest ~ '^[a-f0-9]{64}$'),
          CONSTRAINT work_item_lifecycle_commands_idempotency_key_valid
            CHECK (idempotency_key <> '' AND length(idempotency_key) <= 512),
          CONSTRAINT work_item_lifecycle_commands_watermarks_non_empty
            CHECK (
              policy_watermark <> ''
              AND relationship_watermark <> ''
              AND revocation_watermark <> ''
            ),
          CONSTRAINT work_item_lifecycle_commands_idempotency_uq
            UNIQUE (tenant_id, work_item_id, idempotency_key),
          CONSTRAINT work_item_lifecycle_commands_command_digest_uq
            UNIQUE (tenant_id, command_digest)
        );
        COMMENT ON TABLE public.work_item_lifecycle_commands IS
          '0018 Runtime command facts: tenant/session-scoped, append-only and replayable; WorkItem state remains 0003 authority.';
        COMMENT ON COLUMN public.work_item_lifecycle_commands.result_fact_digest IS
          'Digest of the immutable command/result fact envelope, recomputed by the Runtime owner.';
        CREATE INDEX IF NOT EXISTS work_item_lifecycle_commands_work_item_idx
          ON public.work_item_lifecycle_commands
             (tenant_id, business_session_id, work_item_id, created_at, id);
        """
    )

    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.runtime_validate_work_item_lifecycle_command()
        RETURNS trigger
        LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = pg_catalog, public SET row_security = on AS $$
        BEGIN
          IF NEW.tenant_id IS DISTINCT FROM public.runtime_current_tenant()
             OR NOT public.runtime_context_authorized() THEN
            RAISE EXCEPTION 'work item lifecycle command tenant/session context is unauthorized'
              USING ERRCODE = '42501';
          END IF;
          IF NOT EXISTS (
            SELECT 1
              FROM public.business_sessions session
             WHERE session.tenant_id = NEW.tenant_id
               AND session.id = NEW.business_session_id
               AND session.state = 'OPEN'
          ) THEN
            RAISE EXCEPTION 'work item lifecycle command business session ownership mismatch'
              USING ERRCODE = '23503';
          END IF;
          IF NOT EXISTS (
            SELECT 1
              FROM public.work_items item
             WHERE item.tenant_id = NEW.tenant_id
               AND item.business_session_id = NEW.business_session_id
               AND item.id = NEW.work_item_id
          ) THEN
            RAISE EXCEPTION 'work item lifecycle command work item ownership mismatch'
              USING ERRCODE = '23503';
          END IF;
          IF NEW.human_subject_id IS DISTINCT FROM public.runtime_current_principal()
             OR NOT EXISTS (
               SELECT 1
                 FROM public.verify_runtime_dual_subject(
                   NEW.tenant_id,
                   NEW.human_subject_id,
                   NEW.employee_subject_id,
                   NEW.policy_watermark,
                   NEW.relationship_watermark,
                   NEW.revocation_watermark
                 ) AS verified
                WHERE verified.tenant_id = NEW.tenant_id
             )
             OR NOT EXISTS (
               SELECT 1
                 FROM public.business_sessions session
                 JOIN public.work_items item
                   ON item.tenant_id = session.tenant_id
                  AND item.business_session_id = session.id
                  AND item.id = NEW.work_item_id
                 JOIN public.employee_instances instance
                   ON instance.tenant_id = item.tenant_id
                  AND (item.assigned_employee_instance_id IS NULL
                       OR instance.id = item.assigned_employee_instance_id)
                  AND instance.employee_subject_id = NEW.employee_subject_id
                  AND instance.state = 'ACTIVE'
                 JOIN public.employee_assignments assignment
                   ON assignment.tenant_id = instance.tenant_id
                  AND assignment.employee_instance_id = instance.id
                  AND assignment.human_subject_id = NEW.human_subject_id
                  AND assignment.state = 'ACTIVE'
                WHERE session.tenant_id = NEW.tenant_id
                  AND session.id = NEW.business_session_id
                  AND session.created_by_human_id = NEW.human_subject_id
                  AND session.state = 'OPEN'
                  AND session.policy_watermark = NEW.policy_watermark
                  AND session.relationship_watermark = NEW.relationship_watermark
                  AND session.revocation_watermark = NEW.revocation_watermark
                  AND session.user_context_projection_digest = assignment.user_context_projection_digest
                  AND session.authorization_digest = assignment.authorization_digest
                  AND assignment.policy_watermark = NEW.policy_watermark
                  AND assignment.relationship_watermark = NEW.relationship_watermark
                  AND assignment.revocation_watermark = NEW.revocation_watermark
                  AND (assignment.expires_at IS NULL OR assignment.expires_at > CURRENT_TIMESTAMP)
                  AND public.runtime_assignment_authority_current(assignment.id)
             ) THEN
            RAISE EXCEPTION 'work item lifecycle command actor authority mismatch'
              USING ERRCODE = '42501';
          END IF;
          RETURN NEW;
        END;
        $$;
        COMMENT ON FUNCTION public.runtime_validate_work_item_lifecycle_command() IS
          '0018 owner guard: authenticated tenant, BusinessSession, WorkItem and dual-subject ownership.';

        CREATE OR REPLACE FUNCTION public.reject_work_item_lifecycle_command_mutation()
        RETURNS trigger
        LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = pg_catalog, public AS $$
        BEGIN
          RAISE EXCEPTION 'work item lifecycle command facts are immutable'
            USING ERRCODE = '55000';
        END;
        $$;
        COMMENT ON FUNCTION public.reject_work_item_lifecycle_command_mutation() IS
          '0018 append-only guard: lifecycle command facts cannot be updated or deleted.';

        DROP TRIGGER IF EXISTS aa_work_item_lifecycle_commands_authority
          ON public.work_item_lifecycle_commands;
        CREATE TRIGGER aa_work_item_lifecycle_commands_authority
          BEFORE INSERT ON public.work_item_lifecycle_commands
          FOR EACH ROW
          EXECUTE FUNCTION public.runtime_validate_work_item_lifecycle_command();
        DROP TRIGGER IF EXISTS zz_work_item_lifecycle_commands_immutable
          ON public.work_item_lifecycle_commands;
        CREATE TRIGGER zz_work_item_lifecycle_commands_immutable
          BEFORE UPDATE OR DELETE ON public.work_item_lifecycle_commands
          FOR EACH ROW
          EXECUTE FUNCTION public.reject_work_item_lifecycle_command_mutation();
        """
    )

    op.execute(
        f"""
        ALTER TABLE public.{_TABLE} ENABLE ROW LEVEL SECURITY;
        ALTER TABLE public.{_TABLE} FORCE ROW LEVEL SECURITY;
        DROP POLICY IF EXISTS work_item_lifecycle_commands_tenant_isolation
          ON public.{_TABLE};
        CREATE POLICY work_item_lifecycle_commands_tenant_isolation
          ON public.{_TABLE}
          USING (
            tenant_id = public.runtime_current_tenant()
            AND public.runtime_context_authorized()
          )
          WITH CHECK (
            tenant_id = public.runtime_current_tenant()
            AND public.runtime_context_authorized()
          );
        REVOKE ALL ON TABLE public.{_TABLE} FROM PUBLIC;
        REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.{_TABLE}
          FROM {_RUNTIME_ROLE};
        GRANT SELECT, INSERT ON TABLE public.{_TABLE} TO {_RUNTIME_ROLE};
        REVOKE ALL ON FUNCTION public.runtime_validate_work_item_lifecycle_command()
          FROM PUBLIC;
        GRANT EXECUTE ON FUNCTION public.runtime_validate_work_item_lifecycle_command()
          TO {_RUNTIME_ROLE};
        REVOKE ALL ON FUNCTION public.reject_work_item_lifecycle_command_mutation()
          FROM PUBLIC;
        """
    )


def downgrade() -> None:
    """Drop 0018 only after signed quiescence has been established."""

    op.execute(
        f"""
        DO $$
        BEGIN
          IF EXISTS (SELECT 1 FROM public.{_TABLE} LIMIT 1) THEN
            RAISE EXCEPTION
              '0018 downgrade refused: signed Runtime quiescence required before dropping lifecycle command facts';
          END IF;
        END $$;
        SELECT public.{_ROLLBACK_CONSUME}(
          '{revision}', '{down_revision}'
        );
        DROP FUNCTION IF EXISTS public.{_ROLLBACK_CONSUME}(text,text);
        DROP FUNCTION IF EXISTS public.{_ROLLBACK_ASSERT}(text,text);
        DROP FUNCTION IF EXISTS public.{_ROLLBACK_RECORD}(
          jsonb,text,text,text,text,text,timestamptz,text,text
        );
        DROP TRIGGER IF EXISTS zz_work_item_lifecycle_commands_immutable
          ON public.{_TABLE};
        DROP TRIGGER IF EXISTS aa_work_item_lifecycle_commands_authority
          ON public.{_TABLE};
        DROP POLICY IF EXISTS work_item_lifecycle_commands_tenant_isolation
          ON public.{_TABLE};
        DROP FUNCTION IF EXISTS public.reject_work_item_lifecycle_command_mutation();
        DROP FUNCTION IF EXISTS public.runtime_validate_work_item_lifecycle_command();
        DROP INDEX IF EXISTS public.work_item_lifecycle_commands_work_item_idx;
        DROP TABLE IF EXISTS public.{_TABLE};
        """
    )
