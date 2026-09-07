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


def upgrade() -> None:
    """Install the WorkItem priority and same-session dependency authority."""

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
