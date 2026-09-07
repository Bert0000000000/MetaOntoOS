"""Create tenant-isolated, versioned Control Plane V1 storage.

Revision ID: 0002_control_plane_v1
Revises: 0001_platform_foundation
"""

from __future__ import annotations

from typing import Any
from uuid import UUID

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0002_control_plane_v1"
down_revision = "0001_platform_foundation"
branch_labels = None
depends_on = None


CONTROL_PLANE_TABLES = (
    "user_profiles",
    "user_preferences",
    "preference_candidates",
    "user_consents",
    "projection_revocations",
    "saved_views",
    "my_work_view_state",
    "identity_links",
    "organization_units",
    "positions_groups",
    "dynamic_roles",
    "permission_definitions",
    "permission_packages",
    "relationship_tuples",
    "policy_versions",
    "role_assignments",
    "sod_rules",
    "delegation_grants",
    "service_principals",
    "access_review_campaigns",
    "tenant_domains",
    "config_schemas",
    "tenant_configs",
    "config_releases",
    "feature_flags",
    "quotas",
    "dictionaries",
    "notification_channels",
    "notification_templates",
    "themes_locales",
    "retention_policies",
    "control_plane_outbox",
)
RESOURCE_TABLES = CONTROL_PLANE_TABLES[:-1]
RUNTIME_ROLE = "metaplatform_control_plane_app"


_NATURAL_KEYS: dict[str, tuple[tuple[str, str], ...]] = {
    "user_profiles": (("subject_id", "uuid"), ("profile_key", "text")),
    "user_preferences": (("subject_id", "uuid"), ("preference_key", "text")),
    "preference_candidates": (("subject_id", "uuid"), ("candidate_key", "text")),
    "user_consents": (("subject_id", "uuid"), ("consent_scope", "text"), ("purpose", "text"), ("term", "text")),
    "projection_revocations": (("audience", "text"), ("session_key", "text"), ("revocation_scope", "text")),
    "saved_views": (("owner_subject_id", "uuid"), ("view_key", "text")),
    "my_work_view_state": (("subject_id", "uuid"), ("view_key", "text")),
    "identity_links": (("subject_id", "uuid"), ("identity_provider", "text"), ("external_subject", "text")),
    "organization_units": (("org_unit_code", "text"),),
    "positions_groups": (("resource_kind", "text"), ("position_group_key", "text")),
    "dynamic_roles": (("role_code", "text"),),
    "permission_definitions": (("permission_code", "text"),),
    "permission_packages": (("package_key", "text"),),
    "relationship_tuples": (("tuple_key", "text"),),
    "policy_versions": (("resource_kind", "text"), ("policy_key", "text")),
    "role_assignments": (("assignment_key", "text"),),
    "sod_rules": (("rule_key", "text"),),
    "delegation_grants": (("grant_key", "text"),),
    "service_principals": (("client_key", "text"),),
    "access_review_campaigns": (("campaign_key", "text"),),
    "tenant_domains": (("resource_kind", "text"), ("domain_name", "text")),
    "config_schemas": (("schema_key", "text"),),
    "tenant_configs": (("config_key", "text"),),
    "config_releases": (("release_key", "text"),),
    "feature_flags": (("flag_key", "text"),),
    "quotas": (("resource_kind", "text"), ("quota_key", "text")),
    "dictionaries": (("resource_kind", "text"), ("dictionary_key", "text")),
    "notification_channels": (("resource_kind", "text"), ("channel_key", "text")),
    "notification_templates": (("template_key", "text"),),
    "themes_locales": (("resource_kind", "text"), ("theme_locale_key", "text")),
    "retention_policies": (("policy_key", "text"),),
    "control_plane_outbox": (("event_key", "text"),),
}

_EXTRA_COLUMNS: dict[str, tuple[tuple[str, str], ...]] = {
    "user_consents": (("revoked_at", "timestamp"),),
    "my_work_view_state": (("sort_state", "json"), ("filter_state", "json"), ("read_markers", "json"), ("cache_cleared_at", "timestamp")),
}

_RESOURCE_KIND_VALUES: dict[str, tuple[str, str]] = {
    "positions_groups": ("Position", "Group"),
    "policy_versions": ("PolicyDefinition", "Version"),
    "tenant_domains": ("TenantDomain", "Brand"),
    "quotas": ("Quota", "Budget"),
    "dictionaries": ("Dictionary", "Taxonomy"),
    "notification_channels": ("NotificationChannel", "Webhook"),
    "themes_locales": ("Theme", "Locale"),
}


def _uuid_column(name: str, *, nullable: bool = False) -> sa.Column[UUID]:
    return sa.Column(name, postgresql.UUID(as_uuid=True), nullable=nullable)


def _common_columns(table_name: str) -> list[sa.Column[Any]]:
    columns: list[sa.Column[Any]] = [
        _uuid_column("tenant_id"),
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text("gen_random_uuid()")),
        _uuid_column("resource_id"),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("timezone('utc', now())")),
        _uuid_column("created_by"),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("timezone('utc', now())")),
        _uuid_column("updated_by"),
        sa.Column("digest", sa.String(length=64), nullable=False),
        _uuid_column("audit_event_id", nullable=True),
        _uuid_column("outbox_event_id", nullable=True),
        _uuid_column("previous_version_id", nullable=True),
        sa.Column("idempotency_operation", sa.Text(), nullable=False),
        sa.Column("idempotency_key", sa.Text(), nullable=False),
        # Null only for existing owner SQL contracts. Never authoritative for replay.
        sa.Column("request_digest", sa.Text(), nullable=True),
        sa.Column("natural_key", sa.Text(), nullable=False),
    ]
    if table_name != "control_plane_outbox":
        columns.append(sa.Column("payload", postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default=sa.text("'{}'::jsonb")))
    return columns


def _natural_column(name: str, kind: str) -> sa.Column[Any]:
    if kind == "uuid":
        return _uuid_column(name)
    if kind == "json":
        return sa.Column(name, postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default=sa.text("'{}'::jsonb"))
    if kind == "timestamp":
        return sa.Column(name, sa.DateTime(timezone=True), nullable=True)
    return sa.Column(name, sa.Text(), nullable=False)


def _create_versioned_table(table_name: str) -> None:
    natural_keys = _NATURAL_KEYS[table_name]
    natural_names = [name for name, _kind in natural_keys]
    human_subject_constraint: tuple[sa.ForeignKeyConstraint, ...] = ()
    if table_name in {"user_profiles", "identity_links"}:
        human_subject_constraint = (
            sa.ForeignKeyConstraint(["subject_id"], ["platform_subjects.subject_id"], ondelete="RESTRICT"),
        )
    resource_kind_constraint: tuple[sa.CheckConstraint, ...] = ()
    if table_name in _RESOURCE_KIND_VALUES:
        allowed = ", ".join(f"'{value}'" for value in _RESOURCE_KIND_VALUES[table_name])
        resource_kind_constraint = (
            sa.CheckConstraint(
                f"resource_kind IN ({allowed})",
                name=f"{table_name}_resource_kind_valid",
            ),
        )
    op.create_table(
        table_name,
        *_common_columns(table_name),
        *[_natural_column(name, kind) for name, kind in natural_keys],
        *[_natural_column(name, kind) for name, kind in _EXTRA_COLUMNS.get(table_name, ())],
        sa.ForeignKeyConstraint(["tenant_id"], ["platform_tenants.tenant_id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["audit_event_id"], ["audit_events.audit_event_id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["outbox_event_id"], ["outbox_events.outbox_event_id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(
            ["tenant_id", "previous_version_id"],
            [f"{table_name}.tenant_id", f"{table_name}.id"],
            ondelete="RESTRICT",
        ),
        *human_subject_constraint,
        *resource_kind_constraint,
        sa.UniqueConstraint("tenant_id", "id", name=f"{table_name}_tenant_id_uq"),
        sa.UniqueConstraint(
            "tenant_id",
            "idempotency_operation",
            "idempotency_key",
            name=f"{table_name}_tenant_idempotency_uq",
        ),
        (sa.UniqueConstraint("tenant_id", "event_key", name="control_plane_outbox_source_version_uq")
         if table_name == "control_plane_outbox" else
         sa.UniqueConstraint("tenant_id", "resource_id", "version", name=f"{table_name}_resource_version_uq")),
        sa.UniqueConstraint("tenant_id", *natural_names, "version", name=f"{table_name}_natural_version_uq"),
        sa.CheckConstraint("version > 0", name=f"{table_name}_version_positive"),
        sa.CheckConstraint(
            "idempotency_operation IN ('create_draft', 'publish', 'revise', 'retire', 'revoke', 'archive')",
            name=f"{table_name}_idempotency_operation_valid",
        ),
        sa.CheckConstraint(
            "status = 'REFERENCED'" if table_name == "control_plane_outbox" else "status IN ('DRAFT', 'PUBLISHED', 'RETIRED', 'REVOKED', 'ARCHIVED')",
            name=f"{table_name}_status_valid",
        ),
        sa.CheckConstraint("digest ~ '^[a-f0-9]{64}$'", name=f"{table_name}_digest_sha256"),
        sa.CheckConstraint("request_digest IS NULL OR request_digest ~ '^[a-f0-9]{64}$'",
                           name=f"{table_name}_request_digest_sha256"),
    )


def upgrade() -> None:
    """Create only Control Plane V1 tables and their tenant-scoped guards."""
    for table_name in CONTROL_PLANE_TABLES:
        _create_versioned_table(table_name)

    op.execute(
        f"""
        DO $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1
                FROM pg_roles
                WHERE rolname = '{RUNTIME_ROLE}'
                  AND rolsuper = false
                  AND rolbypassrls = false
                  AND rolcreatedb = false
                  AND rolcreaterole = false
                  AND rolreplication = false
                  AND rolcanlogin = false
                  AND rolinherit = false
            ) THEN
                RAISE EXCEPTION '{RUNTIME_ROLE} must be a pre-provisioned NOLOGIN NOBYPASSRLS runtime role';
            END IF;
        END;
        $$;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.control_plane_current_tenant()
        RETURNS uuid AS $$
        DECLARE
            raw_tenant text;
        BEGIN
            raw_tenant := nullif(current_setting('app.tenant_id', true), '');
            IF raw_tenant IS NULL OR raw_tenant !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
                RETURN NULL;
            END IF;
            RETURN raw_tenant::uuid;
        END;
        $$ LANGUAGE plpgsql STABLE;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.control_plane_current_principal()
        RETURNS uuid AS $$
        DECLARE
            raw_principal text;
        BEGIN
            raw_principal := nullif(current_setting('app.principal_id', true), '');
            IF raw_principal IS NULL OR raw_principal !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
                RETURN NULL;
            END IF;
            RETURN raw_principal::uuid;
        END;
        $$ LANGUAGE plpgsql STABLE;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.control_plane_current_correlation()
        RETURNS uuid AS $$
        DECLARE
            raw_correlation text;
        BEGIN
            raw_correlation := nullif(current_setting('app.correlation_id', true), '');
            IF raw_correlation IS NULL OR raw_correlation !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
                RETURN NULL;
            END IF;
            RETURN raw_correlation::uuid;
        END;
        $$ LANGUAGE plpgsql STABLE;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.control_plane_context_authorized()
        RETURNS boolean AS $$
            SELECT
                context.tenant_id IS NOT NULL
                AND context.principal_id IS NOT NULL
                AND context.correlation_id IS NOT NULL
                AND EXISTS (
                    SELECT 1
                    FROM public.platform_subjects AS subjects
                    JOIN public.platform_tenants AS tenants
                      ON tenants.tenant_id = subjects.tenant_id
                    WHERE subjects.tenant_id = context.tenant_id
                      AND subjects.subject_id = context.principal_id
                      AND subjects.is_enabled = true
                      AND subjects.subject_type IN ('human', 'system')
                )
            FROM (
                SELECT public.control_plane_current_tenant() AS tenant_id,
                       public.control_plane_current_principal() AS principal_id,
                       public.control_plane_current_correlation() AS correlation_id
            ) AS context
        $$ LANGUAGE sql STABLE SECURITY DEFINER
        SET search_path = pg_catalog, public;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.verify_control_plane_principal(
            requested_tenant_id uuid,
            requested_principal_id uuid
        )
        RETURNS TABLE (tenant_id uuid, principal_id uuid, subject_type text) AS $$
            SELECT subjects.tenant_id, subjects.subject_id, subjects.subject_type
            FROM public.platform_subjects AS subjects
            JOIN public.platform_tenants AS tenants
              ON tenants.tenant_id = subjects.tenant_id
            WHERE subjects.tenant_id = requested_tenant_id
              AND subjects.subject_id = requested_principal_id
              AND subjects.is_enabled = true
              AND subjects.subject_type IN ('human', 'system')
            LIMIT 1
        $$ LANGUAGE sql STABLE SECURITY DEFINER
        SET search_path = pg_catalog, public;
        """
    )
    op.execute("REVOKE ALL ON FUNCTION public.control_plane_current_tenant() FROM PUBLIC;")
    op.execute("REVOKE ALL ON FUNCTION public.control_plane_current_principal() FROM PUBLIC;")
    op.execute("REVOKE ALL ON FUNCTION public.control_plane_current_correlation() FROM PUBLIC;")
    op.execute("REVOKE ALL ON FUNCTION public.control_plane_context_authorized() FROM PUBLIC;")
    op.execute(
        "REVOKE ALL ON FUNCTION public.verify_control_plane_principal(uuid, uuid) FROM PUBLIC;"
    )
    op.execute(
        f"GRANT EXECUTE ON FUNCTION public.control_plane_current_tenant() TO {RUNTIME_ROLE};"
    )
    op.execute(
        f"GRANT EXECUTE ON FUNCTION public.control_plane_current_principal() TO {RUNTIME_ROLE};"
    )
    op.execute(
        f"GRANT EXECUTE ON FUNCTION public.control_plane_current_correlation() TO {RUNTIME_ROLE};"
    )
    op.execute(
        f"GRANT EXECUTE ON FUNCTION public.control_plane_context_authorized() TO {RUNTIME_ROLE};"
    )
    op.execute(
        f"GRANT EXECUTE ON FUNCTION public.verify_control_plane_principal(uuid, uuid) TO {RUNTIME_ROLE};"
    )

    op.execute("""
        CREATE FUNCTION public.control_plane_lock_policy_sources()
        RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
        SET search_path = pg_catalog, public AS $$
        DECLARE tenant uuid; subjects jsonb; watermarks jsonb;
        BEGIN
            IF current_setting('transaction_isolation') <> 'read committed' THEN
                RAISE EXCEPTION 'current policy requires READ COMMITTED' USING ERRCODE='25000';
            END IF;
            IF NOT public.control_plane_context_authorized() THEN
                RAISE EXCEPTION 'current policy context denied' USING ERRCODE='42501';
            END IF;
            tenant := public.control_plane_current_tenant();
            PERFORM pg_advisory_xact_lock(hashtextextended('control-plane:tenant:' || tenant::text, 0));
            PERFORM 1 FROM public.platform_subjects s WHERE s.tenant_id=tenant
                ORDER BY s.subject_id FOR SHARE;
            PERFORM 1 FROM public.policy_watermarks w WHERE w.tenant_id=tenant
                AND w.policy_key IN ('runtime.authorization','runtime.relationship','runtime.revocation')
                ORDER BY w.policy_key FOR UPDATE;
            SELECT jsonb_object_agg(w.policy_key, w.watermark_value) INTO watermarks
                FROM public.policy_watermarks w WHERE w.tenant_id=tenant
                AND w.policy_key IN ('runtime.authorization','runtime.relationship','runtime.revocation');
            IF watermarks IS NULL OR NOT watermarks ?& ARRAY[
                'runtime.authorization','runtime.relationship','runtime.revocation']
                OR NOT public.control_plane_context_authorized() THEN
                RAISE EXCEPTION 'current policy source unavailable' USING ERRCODE='42501';
            END IF;
            SELECT jsonb_agg(jsonb_build_object('subject_id',s.subject_id,
                'subject_type',s.subject_type,'is_enabled',s.is_enabled) ORDER BY s.subject_id)
                INTO subjects FROM public.platform_subjects s WHERE s.tenant_id=tenant;
            RETURN jsonb_build_object('subjects',subjects,'watermarks',watermarks);
        END $$;
        REVOKE ALL ON FUNCTION public.control_plane_lock_policy_sources() FROM PUBLIC;
    """)
    op.execute(f"GRANT EXECUTE ON FUNCTION public.control_plane_lock_policy_sources() TO {RUNTIME_ROLE};")

    op.execute(
        """
        CREATE OR REPLACE FUNCTION require_control_plane_human_subject()
        RETURNS trigger AS $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM platform_subjects
                WHERE subject_id = NEW.subject_id
                  AND tenant_id = NEW.tenant_id
                  AND subject_type = 'human'
            ) THEN
                RAISE EXCEPTION 'control-plane identity rows require a human platform_subject';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = pg_catalog, public;
        """
    )
    op.execute(
        """
        CREATE FUNCTION control_plane_is_derived_storage_variant(
            owner_table text, tenant uuid, lifecycle_status text, body jsonb, predecessor uuid
        ) RETURNS boolean AS $$
        DECLARE
            common_keys text[] := ARRAY['human_subject_id', 'employee_subject_id',
                'authorization_digest', 'policy_watermark', 'relationship_watermark',
                'revocation_watermark', 'user_context_projection_digest', 'expires_at'];
            reserved_keys text[] := ARRAY['human_subject_id', 'employee_subject_id',
                'authorization_digest', 'policy_watermark', 'relationship_watermark',
                'revocation_watermark', 'user_context_projection_digest',
                'relationship_fact_digest', 'granted_scopes', 'allowed_scopes',
                'employee_instance_id', 'executor_outcome_issuer', 'executor_outcome_audience'];
            expected_keys text[];
            field text;
            scope_key text;
            uuid_pattern text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
            prior_payload jsonb;
            relation_count integer;
            expiry timestamptz;
        BEGIN
            -- This is storage classification, never proof of issuance or permission.
            IF NOT body ?| reserved_keys THEN RETURN false; END IF;
            IF owner_table NOT IN ('relationship_tuples', 'delegation_grants', 'policy_versions')
                OR jsonb_typeof(body) <> 'object' THEN
                RAISE EXCEPTION 'invalid derived storage owner or payload';
            END IF;
            expected_keys := common_keys;
            IF owner_table = 'delegation_grants' THEN
                expected_keys := expected_keys || ARRAY['relationship_fact_digest', 'granted_scopes'];
                scope_key := 'granted_scopes';
            ELSIF owner_table = 'policy_versions' THEN
                expected_keys := expected_keys || ARRAY['relationship_fact_digest', 'allowed_scopes',
                    'employee_instance_id', 'executor_outcome_issuer', 'executor_outcome_audience'];
                scope_key := 'allowed_scopes';
            END IF;
            IF NOT body ?& expected_keys OR body - expected_keys <> '{}'::jsonb THEN
                RAISE EXCEPTION 'invalid derived storage key set';
            END IF;
            FOREACH field IN ARRAY expected_keys LOOP
                IF field IS DISTINCT FROM scope_key AND
                    (jsonb_typeof(body->field) <> 'string' OR length(body->>field) = 0) THEN
                    RAISE EXCEPTION 'invalid derived storage field type';
                END IF;
                IF field LIKE '%digest' AND (body->>field) !~ '^[a-f0-9]{64}$' THEN
                    RAISE EXCEPTION 'invalid derived storage digest';
                END IF;
            END LOOP;
            IF (body->>'human_subject_id') !~ uuid_pattern
                OR (body->>'employee_subject_id') !~ uuid_pattern
                OR (owner_table = 'policy_versions' AND (body->>'employee_instance_id') !~ uuid_pattern) THEN
                RAISE EXCEPTION 'invalid derived storage subject UUID';
            END IF;
            IF scope_key IS NOT NULL THEN
                IF jsonb_typeof(body->scope_key) <> 'array' OR jsonb_array_length(body->scope_key) = 0 THEN
                    RAISE EXCEPTION 'invalid derived storage scopes';
                END IF;
                IF EXISTS (SELECT 1 FROM jsonb_array_elements(body->scope_key) s(value)
                           WHERE jsonb_typeof(value) <> 'string' OR length(btrim(value#>>'{}')) = 0)
                    OR (SELECT count(*) <> count(DISTINCT value) FROM jsonb_array_elements(body->scope_key) s(value)) THEN
                    RAISE EXCEPTION 'invalid derived storage scope values';
                END IF;
            END IF;
            -- Expired or stale authority must still be revocable by append-only transition.
            IF lifecycle_status IN ('REVOKED', 'RETIRED', 'ARCHIVED') THEN
                EXECUTE format('SELECT payload FROM public.%I WHERE tenant_id=$1 AND id=$2', owner_table)
                    INTO prior_payload USING tenant, predecessor;
                IF prior_payload IS DISTINCT FROM body THEN
                    RAISE EXCEPTION 'invalid derived storage terminal predecessor';
                END IF;
                RETURN false;
            END IF;
            IF lifecycle_status <> 'PUBLISHED' THEN
                RAISE EXCEPTION 'invalid derived storage lifecycle';
            END IF;
            IF NOT EXISTS (SELECT 1 FROM public.platform_subjects WHERE tenant_id=tenant
                AND subject_id=(body->>'human_subject_id')::uuid AND subject_type='human' AND is_enabled)
                OR NOT EXISTS (SELECT 1 FROM public.platform_subjects WHERE tenant_id=tenant
                AND subject_id=(body->>'employee_subject_id')::uuid AND subject_type='employee' AND is_enabled)
                OR (body->>'human_subject_id')::uuid <> public.control_plane_current_principal() THEN
                RAISE EXCEPTION 'invalid derived storage enabled subject binding';
            END IF;
            IF (SELECT watermark_value::text FROM public.policy_watermarks
                WHERE tenant_id=tenant AND policy_key='runtime.authorization') IS DISTINCT FROM body->>'policy_watermark'
                OR (SELECT watermark_value::text FROM public.policy_watermarks
                WHERE tenant_id=tenant AND policy_key='runtime.relationship') IS DISTINCT FROM body->>'relationship_watermark'
                OR (SELECT watermark_value::text FROM public.policy_watermarks
                WHERE tenant_id=tenant AND policy_key='runtime.revocation') IS DISTINCT FROM body->>'revocation_watermark' THEN
                RAISE EXCEPTION 'stale derived storage watermarks';
            END IF;
            BEGIN
                expiry := (body->>'expires_at')::timestamptz;
            EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN
                RAISE EXCEPTION 'invalid derived storage expiry';
            END;
            IF NOT isfinite(expiry) OR expiry <= clock_timestamp()
                OR (body->>'expires_at') !~ '(Z|[+-][0-9]{2}:[0-9]{2})$' THEN
                RAISE EXCEPTION 'expired or unbound derived storage lifetime';
            END IF;
            IF scope_key IS NOT NULL THEN
                SELECT count(*) INTO relation_count FROM public.relationship_tuples r
                WHERE r.tenant_id=tenant AND r.status='PUBLISHED'
                  AND r.digest=body->>'relationship_fact_digest'
                  AND r.payload ?& common_keys
                  AND r.payload - 'expires_at' =
                      (SELECT jsonb_object_agg(k, body->k) FROM unnest(common_keys) k WHERE k <> 'expires_at')
                  AND (r.payload->>'expires_at')::timestamptz >= expiry
                  AND NOT EXISTS (SELECT 1 FROM public.relationship_tuples newer
                      WHERE newer.tenant_id=r.tenant_id AND newer.resource_id=r.resource_id
                        AND newer.version>r.version AND newer.status<>'DRAFT');
                IF relation_count <> 1 THEN
                    RAISE EXCEPTION 'missing or ambiguous current derived storage relationship';
                END IF;
            END IF;
            RETURN true;
        END;
        $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public;
        REVOKE ALL ON FUNCTION control_plane_is_derived_storage_variant(text,uuid,text,jsonb,uuid) FROM PUBLIC;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION advance_control_plane_projection_watermark()
        RETURNS trigger AS $$
        DECLARE
            previous_effective_status text;
            keys text[] := ARRAY[]::text[];
            watermark_key text;
        BEGIN
            IF public.control_plane_is_derived_storage_variant(
                TG_TABLE_NAME, NEW.tenant_id, NEW.status, NEW.payload, NEW.previous_version_id
            ) THEN RETURN NEW; END IF;
            IF NEW.status = 'DRAFT' THEN RETURN NEW; END IF;
            EXECUTE format(
                'SELECT status FROM public.%I WHERE tenant_id = $1 AND resource_id = $2 '
                'AND version < $3 AND status <> ''DRAFT'' ORDER BY version DESC LIMIT 1',
                TG_TABLE_NAME)
                INTO previous_effective_status USING NEW.tenant_id, NEW.resource_id, NEW.version;
            -- A terminal successor fences the last non-draft fact, including across drafts.
            IF NEW.status <> 'PUBLISHED' AND previous_effective_status IS DISTINCT FROM 'PUBLISHED'
                THEN RETURN NEW; END IF;
            IF TG_TABLE_NAME IN ('identity_links', 'organization_units', 'positions_groups',
                'dynamic_roles', 'permission_definitions', 'permission_packages', 'relationship_tuples',
                'policy_versions', 'role_assignments', 'sod_rules', 'delegation_grants',
                'service_principals', 'access_review_campaigns') THEN
                keys := array_append(keys, 'runtime.authorization');
            END IF;
            IF TG_TABLE_NAME IN ('organization_units', 'positions_groups', 'relationship_tuples',
                'role_assignments', 'delegation_grants') THEN
                keys := array_append(keys, 'runtime.relationship');
            END IF;
            IF TG_TABLE_NAME IN ('tenant_domains', 'config_schemas', 'tenant_configs', 'config_releases',
                'feature_flags', 'quotas', 'dictionaries', 'notification_channels',
                'notification_templates', 'themes_locales', 'retention_policies') THEN
                keys := array_append(keys, 'control_plane.config');
            END IF;
            IF TG_TABLE_NAME = 'projection_revocations' THEN
                keys := array_append(keys, 'control_plane.projection_revocations');
                keys := array_append(keys, 'runtime.revocation');
            ELSIF (NEW.status IN ('REVOKED', 'RETIRED', 'ARCHIVED'))
                  AND (TG_TABLE_NAME = 'user_consents' OR 'runtime.authorization' = ANY(keys)) THEN
                keys := array_append(keys, 'runtime.revocation');
            END IF;
            FOREACH watermark_key IN ARRAY keys LOOP
                INSERT INTO policy_watermarks (tenant_id, policy_key, watermark_value)
                VALUES (NEW.tenant_id, watermark_key, 1)
                ON CONFLICT (tenant_id, policy_key)
                DO UPDATE SET watermark_value = policy_watermarks.watermark_value + 1;
            END LOOP;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = pg_catalog, public;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION require_control_plane_enabled_subject()
        RETURNS trigger AS $$
        DECLARE
            context_tenant uuid;
            context_principal uuid;
        BEGIN
            context_tenant := public.control_plane_current_tenant();
            context_principal := public.control_plane_current_principal();
            IF context_tenant IS NULL
               OR context_principal IS NULL
               OR NOT public.control_plane_context_authorized()
               OR NEW.tenant_id <> context_tenant
               OR NEW.created_by <> context_principal
               OR NEW.updated_by <> context_principal THEN
                RAISE EXCEPTION 'control-plane writers must be the current enabled tenant subject';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = pg_catalog, public;
        """
    )
    for table_name in ("user_profiles", "identity_links"):
        op.execute(
            f"""
            CREATE TRIGGER {table_name}_human_subject_guard
            BEFORE INSERT OR UPDATE ON {table_name}
            FOR EACH ROW EXECUTE FUNCTION require_control_plane_human_subject();
            """
        )

    op.execute(
        """
        CREATE OR REPLACE FUNCTION reject_published_control_plane_mutation()
        RETURNS trigger AS $$
        BEGIN
            RAISE EXCEPTION 'control-plane versions are immutable';
        END;
        $$ LANGUAGE plpgsql;
        """
    )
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
            -- A retry can execute this BEFORE trigger even when the owning
            -- INSERT later resolves with ON CONFLICT DO NOTHING.  Reuse the
            -- immutable references already attached to the first write so
            -- the retry never attempts a second audit/outbox append.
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
    )

    for table_name in CONTROL_PLANE_TABLES:
        op.execute(f"ALTER TABLE {table_name} ENABLE ROW LEVEL SECURITY;")
        op.execute(f"ALTER TABLE {table_name} FORCE ROW LEVEL SECURITY;")
        op.execute(
            f"""
            CREATE POLICY {table_name}_tenant_isolation ON {table_name}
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
        op.execute(
            f"""
            CREATE TRIGGER {table_name}_published_guard
            BEFORE UPDATE OR DELETE ON {table_name}
            FOR EACH ROW EXECUTE FUNCTION reject_published_control_plane_mutation();
            """
        )
        op.execute(
            f"""
            CREATE TRIGGER {table_name}_enabled_subject_guard
            BEFORE INSERT OR UPDATE ON {table_name}
            FOR EACH ROW EXECUTE FUNCTION require_control_plane_enabled_subject();
            """
        )

    op.execute(
        """
        CREATE OR REPLACE FUNCTION reject_control_plane_outbox_mutation()
        RETURNS trigger AS $$
        BEGIN
            RAISE EXCEPTION 'control_plane_outbox rows are immutable references';
        END;
        $$ LANGUAGE plpgsql;
        """
    )
    op.execute(
        """
        CREATE TRIGGER control_plane_outbox_immutable_reference
        BEFORE UPDATE OR DELETE ON control_plane_outbox
        FOR EACH ROW EXECUTE FUNCTION reject_control_plane_outbox_mutation();
        """
    )
    for table_name in CONTROL_PLANE_TABLES:
        if table_name != "control_plane_outbox":
            op.execute(
                f"""
                CREATE TRIGGER {table_name}_advance_watermark
                AFTER INSERT ON {table_name}
                FOR EACH ROW EXECUTE FUNCTION advance_control_plane_projection_watermark();
                """
            )
            op.execute(
                f"""
                CREATE TRIGGER {table_name}_append_change
                BEFORE INSERT ON {table_name}
                FOR EACH ROW EXECUTE FUNCTION append_control_plane_change();
                """
            )

    op.execute(f"GRANT USAGE ON SCHEMA public TO {RUNTIME_ROLE};")
    for table_name in RESOURCE_TABLES:
        op.execute(f"REVOKE ALL ON TABLE {table_name} FROM PUBLIC;")
        op.execute(f"GRANT SELECT, INSERT ON TABLE {table_name} TO {RUNTIME_ROLE};")
    op.execute("REVOKE ALL ON TABLE control_plane_outbox FROM PUBLIC;")
    op.execute(f"GRANT SELECT ON TABLE control_plane_outbox TO {RUNTIME_ROLE};")


def downgrade() -> None:
    """Drop only this revision's tables, policies, triggers, and functions."""
    op.execute("DROP TRIGGER IF EXISTS projection_revocations_advance_watermark ON projection_revocations;")
    op.execute("DROP TRIGGER IF EXISTS control_plane_outbox_immutable_reference ON control_plane_outbox;")
    for table_name in reversed(CONTROL_PLANE_TABLES):
        op.execute(f"DROP TRIGGER IF EXISTS {table_name}_advance_watermark ON {table_name};")
        op.execute(f"DROP TRIGGER IF EXISTS {table_name}_append_change ON {table_name};")
        op.execute(f"DROP TRIGGER IF EXISTS {table_name}_published_guard ON {table_name};")
        op.execute(f"DROP TRIGGER IF EXISTS {table_name}_enabled_subject_guard ON {table_name};")
        if table_name in {"user_profiles", "identity_links"}:
            op.execute(f"DROP TRIGGER IF EXISTS {table_name}_human_subject_guard ON {table_name};")
        op.execute(f"DROP POLICY IF EXISTS {table_name}_tenant_isolation ON {table_name};")
        op.execute(f"ALTER TABLE {table_name} DISABLE ROW LEVEL SECURITY;")
        op.drop_table(table_name)
    op.execute("DROP FUNCTION IF EXISTS append_control_plane_change();")
    op.execute("DROP FUNCTION IF EXISTS require_control_plane_enabled_subject();")
    op.execute("DROP FUNCTION IF EXISTS reject_control_plane_outbox_mutation();")
    op.execute("DROP FUNCTION IF EXISTS advance_control_plane_projection_watermark();")
    op.execute("DROP FUNCTION IF EXISTS control_plane_is_derived_storage_variant(text,uuid,text,jsonb,uuid);")
    op.execute("DROP FUNCTION IF EXISTS reject_published_control_plane_mutation();")
    op.execute("DROP FUNCTION IF EXISTS require_control_plane_human_subject();")
    op.execute("DROP FUNCTION IF EXISTS public.verify_control_plane_principal(uuid, uuid);")
    op.execute("DROP FUNCTION IF EXISTS public.control_plane_lock_policy_sources();")
    op.execute("DROP FUNCTION IF EXISTS public.control_plane_context_authorized();")
    op.execute("DROP FUNCTION IF EXISTS public.control_plane_current_correlation();")
    op.execute("DROP FUNCTION IF EXISTS public.control_plane_current_principal();")
    op.execute("DROP FUNCTION IF EXISTS public.control_plane_current_tenant();")
