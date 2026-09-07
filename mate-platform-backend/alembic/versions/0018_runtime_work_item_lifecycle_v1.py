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


def upgrade() -> None:
    """Install the tenant/session-scoped immutable command fact ledger."""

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
          IF NOT EXISTS (
            SELECT 1 FROM public.platform_subjects subject
             WHERE subject.tenant_id = NEW.tenant_id
               AND subject.subject_id = NEW.human_subject_id
          ) OR NOT EXISTS (
            SELECT 1 FROM public.platform_subjects subject
             WHERE subject.tenant_id = NEW.tenant_id
               AND subject.subject_id = NEW.employee_subject_id
          ) THEN
            RAISE EXCEPTION 'work item lifecycle command actor ownership mismatch'
              USING ERRCODE = '23503';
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
