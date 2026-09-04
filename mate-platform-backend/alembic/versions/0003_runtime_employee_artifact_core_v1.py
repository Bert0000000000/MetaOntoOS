"""Create the tenant Runtime, employee, and immutable Artifact core authority.

Revision ID: 0003_runtime_employee_artifact_core_v1
Revises: 0002_control_plane_v1
Owner: STORY-1.2-01
"""

from __future__ import annotations

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0003_runtime_employee_artifact_core_v1"
down_revision = "0002_control_plane_v1"
branch_labels = None
depends_on = None

RUNTIME_ROLE = "metaplatform_runtime_app"
EXECUTOR_ROLE = "metaplatform_runtime_executor"
MAINTENANCE_ROLE = "metaplatform_runtime_maintenance"
CONTROL_PLANE_AUTHORITY_TABLES = (
    "delegation_grants",
    "relationship_tuples",
    "policy_versions",
    "projection_revocations",
)
RUNTIME_TABLES = (
    "employee_definitions",
    "employee_packages",
    "employee_versions",
    "employee_instances",
    "employee_assignments",
    "employee_teams",
    "employee_policy_bindings",
    "business_sessions",
    "work_items",
    "employee_runs",
    "host_sessions",
    "execution_leases",
    "checkpoints",
    "runtime_commands",
    "sub_runs",
    "artifacts",
    "action_plans",
    "approval_records",
    "decision_records",
    "execution_receipts",
    "side_effect_ledger",
    "employee_assembly_plans",
    "ephemeral_employee_instances",
    "assembly_receipts",
    "host_capability_contracts",
    "runtime_outbox",
)
RESOURCE_TABLES = RUNTIME_TABLES[:-1]
IMMUTABLE_TABLES = (
    "employee_packages",
    "checkpoints",
    "runtime_commands",
    "sub_runs",
    "artifacts",
    "action_plans",
    "approval_records",
    "decision_records",
    "execution_receipts",
    "employee_assembly_plans",
    "assembly_receipts",
    "host_capability_contracts",
    "runtime_outbox",
)
MUTABLE_TABLES = tuple(
    table for table in RESOURCE_TABLES if table not in IMMUTABLE_TABLES
)


def _uuid(name: str, *, nullable: bool = False) -> sa.Column[object]:
    return sa.Column(name, postgresql.UUID(as_uuid=True), nullable=nullable)


def _digest(name: str, *, nullable: bool = False) -> sa.Column[object]:
    return sa.Column(name, sa.String(length=64), nullable=nullable)


def _json(name: str, *, default: str = "'{}'::jsonb") -> sa.Column[object]:
    return sa.Column(
        name,
        postgresql.JSONB(astext_type=sa.Text()),
        nullable=False,
        server_default=sa.text(default),
    )


def _common_columns() -> tuple[sa.Column[object], ...]:
    return (
        _uuid("tenant_id"),
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("natural_key", sa.Text(), nullable=False),
        sa.Column("idempotency_operation", sa.Text(), nullable=False),
        sa.Column("idempotency_key", sa.Text(), nullable=False),
        _digest("fact_digest"),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("timezone('utc', now())"),
        ),
        _uuid("created_by"),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("timezone('utc', now())"),
        ),
        _uuid("updated_by"),
        _uuid("audit_event_id", nullable=True),
        _uuid("outbox_event_id", nullable=True),
    )


def _create_table(
    table_name: str,
    *columns_and_constraints: sa.SchemaItem,
) -> None:
    op.create_table(
        table_name,
        *_common_columns(),
        *columns_and_constraints,
        sa.ForeignKeyConstraint(
            ["tenant_id"], ["platform_tenants.tenant_id"], ondelete="RESTRICT"
        ),
        sa.ForeignKeyConstraint(
            ["created_by"], ["platform_subjects.subject_id"], ondelete="RESTRICT"
        ),
        sa.ForeignKeyConstraint(
            ["updated_by"], ["platform_subjects.subject_id"], ondelete="RESTRICT"
        ),
        sa.ForeignKeyConstraint(
            ["audit_event_id"], ["audit_events.audit_event_id"], ondelete="RESTRICT"
        ),
        sa.ForeignKeyConstraint(
            ["outbox_event_id"], ["outbox_events.outbox_event_id"], ondelete="RESTRICT"
        ),
        sa.UniqueConstraint("tenant_id", "id", name=f"{table_name}_tenant_id_uq"),
        sa.UniqueConstraint(
            "tenant_id", "natural_key", name=f"{table_name}_tenant_natural_uq"
        ),
        sa.UniqueConstraint(
            "tenant_id",
            "idempotency_operation",
            "idempotency_key",
            name=f"{table_name}_tenant_idempotency_uq",
        ),
        sa.CheckConstraint(
            "natural_key <> ''", name=f"{table_name}_natural_key_non_empty"
        ),
        sa.CheckConstraint(
            "idempotency_operation <> '' AND idempotency_key <> ''",
            name=f"{table_name}_idempotency_non_empty",
        ),
        sa.CheckConstraint(
            "fact_digest ~ '^[a-f0-9]{64}$'",
            name=f"{table_name}_fact_digest_sha256",
        ),
    )


def _create_authority_tables() -> None:
    _create_table(
        "employee_definitions",
        sa.Column("definition_key", sa.Text(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("state", sa.Text(), nullable=False),
        sa.Column("state_version", sa.Integer(), nullable=False, server_default="0"),
        sa.UniqueConstraint(
            "tenant_id", "definition_key", name="employee_definitions_key_uq"
        ),
        sa.CheckConstraint(
            "state IN ('DRAFT', 'ACTIVE', 'RETIRED', 'ARCHIVED')",
            name="employee_definitions_state_valid",
        ),
        sa.CheckConstraint(
            "state_version >= 0", name="employee_definitions_state_version_valid"
        ),
    )
    _create_table(
        "employee_packages",
        _uuid("employee_definition_id"),
        sa.Column("package_key", sa.Text(), nullable=False),
        _digest("digest"),
        _digest("manifest_digest"),
        sa.Column("signature_ref", sa.Text(), nullable=False),
        _digest("sbom_digest"),
        sa.Column("license_id", sa.Text(), nullable=False),
        sa.Column("state", sa.Text(), nullable=False),
        sa.ForeignKeyConstraint(
            ["tenant_id", "employee_definition_id"],
            ["employee_definitions.tenant_id", "employee_definitions.id"],
            ondelete="RESTRICT",
        ),
        sa.UniqueConstraint(
            "tenant_id", "package_key", name="employee_packages_key_uq"
        ),
        sa.UniqueConstraint("tenant_id", "digest", name="employee_packages_digest_uq"),
        sa.CheckConstraint(
            "digest = fact_digest", name="employee_packages_fact_digest_match"
        ),
        sa.CheckConstraint(
            "state IN ('STAGED', 'VERIFIED', 'REVOKED')",
            name="employee_packages_state_valid",
        ),
    )
    _create_table(
        "employee_versions",
        _uuid("employee_definition_id"),
        sa.Column("version_number", sa.Integer(), nullable=False),
        sa.Column("state", sa.Text(), nullable=False),
        sa.Column("state_version", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("publish_idempotency_key", sa.Text(), nullable=True),
        _digest("digest"),
        _digest("package_digest"),
        _json("capabilities", default="'[]'::jsonb"),
        _digest("model_policy_digest"),
        _digest("knowledge_policy_digest"),
        _digest("memory_policy_digest"),
        _digest("capability_catalog_digest"),
        _uuid("previous_version_id", nullable=True),
        sa.ForeignKeyConstraint(
            ["tenant_id", "employee_definition_id"],
            ["employee_definitions.tenant_id", "employee_definitions.id"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "package_digest"],
            ["employee_packages.tenant_id", "employee_packages.digest"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "previous_version_id"],
            ["employee_versions.tenant_id", "employee_versions.id"],
            ondelete="RESTRICT",
        ),
        sa.UniqueConstraint(
            "tenant_id",
            "employee_definition_id",
            "version_number",
            name="employee_versions_definition_number_uq",
        ),
        sa.UniqueConstraint("tenant_id", "digest", name="employee_versions_digest_uq"),
        sa.UniqueConstraint(
            "tenant_id", "id", "digest", name="employee_versions_id_digest_uq"
        ),
        sa.CheckConstraint(
            "version_number > 0 AND state_version >= 0",
            name="employee_versions_versions_valid",
        ),
        sa.CheckConstraint(
            "state IN ('DRAFT', 'PUBLISHED', 'REVOKED', 'RETIRED')",
            name="employee_versions_state_valid",
        ),
        sa.CheckConstraint(
            "digest = fact_digest", name="employee_versions_fact_digest_match"
        ),
        sa.CheckConstraint(
            "jsonb_typeof(capabilities) = 'array'",
            name="employee_versions_capabilities_array",
        ),
    )
    _create_table(
        "employee_instances",
        sa.Column("employee_id", sa.Text(), nullable=False),
        _uuid("employee_subject_id"),
        _uuid("employee_version_id"),
        _digest("employee_version_digest"),
        sa.Column("state", sa.Text(), nullable=False),
        sa.Column("state_version", sa.Integer(), nullable=False, server_default="0"),
        sa.ForeignKeyConstraint(
            ["employee_subject_id"],
            ["platform_subjects.subject_id"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "employee_version_id", "employee_version_digest"],
            [
                "employee_versions.tenant_id",
                "employee_versions.id",
                "employee_versions.digest",
            ],
            ondelete="RESTRICT",
        ),
        sa.UniqueConstraint(
            "tenant_id", "employee_id", name="employee_instances_employee_id_uq"
        ),
        sa.UniqueConstraint(
            "tenant_id", "employee_subject_id", name="employee_instances_subject_uq"
        ),
        sa.CheckConstraint(
            "state IN ('ACTIVE', 'SUSPENDED', 'REVOKED', 'RETIRED')",
            name="employee_instances_state_valid",
        ),
    )
    _create_table(
        "employee_assignments",
        sa.Column("assignment_key", sa.Text(), nullable=False),
        _uuid("employee_instance_id"),
        _uuid("human_subject_id"),
        _digest("digest"),
        _digest("user_context_projection_digest"),
        sa.Column("projection_expires_at", sa.DateTime(timezone=True), nullable=False),
        _uuid("delegation_grant_id"),
        _digest("delegation_grant_digest"),
        _uuid("relationship_fact_id"),
        _digest("relationship_fact_digest"),
        _digest("authorization_digest"),
        sa.Column("policy_watermark", sa.Text(), nullable=False),
        sa.Column("relationship_watermark", sa.Text(), nullable=False),
        sa.Column("revocation_watermark", sa.Text(), nullable=False),
        _json("granted_scopes", default="'[]'::jsonb"),
        sa.Column("state", sa.Text(), nullable=False),
        sa.Column("state_version", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(
            ["tenant_id", "employee_instance_id"],
            ["employee_instances.tenant_id", "employee_instances.id"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["human_subject_id"], ["platform_subjects.subject_id"], ondelete="RESTRICT"
        ),
        sa.ForeignKeyConstraint(
            ["delegation_grant_id"], ["delegation_grants.id"], ondelete="RESTRICT"
        ),
        sa.ForeignKeyConstraint(
            ["relationship_fact_id"], ["relationship_tuples.id"], ondelete="RESTRICT"
        ),
        sa.UniqueConstraint(
            "tenant_id", "assignment_key", name="employee_assignments_key_uq"
        ),
        sa.UniqueConstraint(
            "tenant_id", "digest", name="employee_assignments_digest_uq"
        ),
        sa.UniqueConstraint(
            "tenant_id", "id", "digest", name="employee_assignments_id_digest_uq"
        ),
        sa.CheckConstraint(
            "digest = fact_digest", name="employee_assignments_fact_digest_match"
        ),
        sa.CheckConstraint(
            "state IN ('ACTIVE', 'SUSPENDED', 'REVOKED', 'EXPIRED')",
            name="employee_assignments_state_valid",
        ),
        sa.CheckConstraint(
            "jsonb_typeof(granted_scopes) = 'array' AND jsonb_array_length(granted_scopes) > 0",
            name="employee_assignments_granted_scopes_non_empty",
        ),
    )
    _create_table(
        "employee_teams",
        sa.Column("team_key", sa.Text(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        _json("member_employee_ids", default="'[]'::jsonb"),
        sa.Column("state", sa.Text(), nullable=False),
        sa.Column("state_version", sa.Integer(), nullable=False, server_default="0"),
        sa.UniqueConstraint("tenant_id", "team_key", name="employee_teams_key_uq"),
        sa.CheckConstraint(
            "jsonb_typeof(member_employee_ids) = 'array'",
            name="employee_teams_members_array",
        ),
    )
    _create_table(
        "employee_policy_bindings",
        sa.Column("binding_key", sa.Text(), nullable=False),
        _uuid("employee_instance_id"),
        _uuid("assignment_id"),
        _digest("assignment_digest"),
        _uuid("policy_fact_id"),
        _digest("policy_fact_digest"),
        _digest("policy_version_digest"),
        _digest("binding_digest"),
        _json("allowed_scopes", default="'[]'::jsonb"),
        sa.Column("state", sa.Text(), nullable=False),
        sa.Column("state_version", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["tenant_id", "employee_instance_id"],
            ["employee_instances.tenant_id", "employee_instances.id"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "assignment_id", "assignment_digest"],
            [
                "employee_assignments.tenant_id",
                "employee_assignments.id",
                "employee_assignments.digest",
            ],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["policy_fact_id"], ["policy_versions.id"], ondelete="RESTRICT"
        ),
        sa.UniqueConstraint(
            "tenant_id", "binding_key", name="employee_policy_bindings_key_uq"
        ),
        sa.UniqueConstraint(
            "tenant_id", "binding_digest", name="employee_policy_bindings_digest_uq"
        ),
        sa.CheckConstraint(
            "binding_digest = fact_digest",
            name="employee_policy_bindings_fact_digest_match",
        ),
        sa.CheckConstraint(
            "state IN ('ACTIVE', 'REVOKED', 'EXPIRED')",
            name="employee_policy_bindings_state_valid",
        ),
        sa.CheckConstraint(
            "jsonb_typeof(allowed_scopes) = 'array' AND jsonb_array_length(allowed_scopes) > 0",
            name="employee_policy_bindings_allowed_scopes_non_empty",
        ),
    )
    op.create_index(
        "employee_policy_bindings_one_active_uq",
        "employee_policy_bindings",
        ["tenant_id", "employee_instance_id"],
        unique=True,
        postgresql_where=sa.text("state = 'ACTIVE'"),
    )

    _create_table(
        "business_sessions",
        sa.Column("session_key", sa.Text(), nullable=False),
        _uuid("created_by_human_id"),
        _digest("user_context_projection_digest"),
        _digest("authorization_digest"),
        sa.Column("policy_watermark", sa.Text(), nullable=False),
        sa.Column("relationship_watermark", sa.Text(), nullable=False),
        sa.Column("revocation_watermark", sa.Text(), nullable=False),
        sa.Column("state", sa.Text(), nullable=False),
        sa.Column("state_version", sa.Integer(), nullable=False, server_default="0"),
        sa.ForeignKeyConstraint(
            ["created_by_human_id"],
            ["platform_subjects.subject_id"],
            ondelete="RESTRICT",
        ),
        sa.UniqueConstraint(
            "tenant_id", "session_key", name="business_sessions_key_uq"
        ),
        sa.CheckConstraint(
            "state IN ('OPEN', 'CLOSED', 'ARCHIVED')",
            name="business_sessions_state_valid",
        ),
    )
    _create_table(
        "work_items",
        _uuid("business_session_id"),
        sa.Column("work_item_key", sa.Text(), nullable=False),
        _uuid("assigned_employee_instance_id", nullable=True),
        _json("scopes", default="'[]'::jsonb"),
        sa.Column("budget", sa.Numeric(20, 6), nullable=False),
        sa.Column("deadline", sa.DateTime(timezone=True), nullable=False),
        sa.Column("state", sa.Text(), nullable=False),
        sa.Column("state_version", sa.Integer(), nullable=False, server_default="0"),
        sa.ForeignKeyConstraint(
            ["tenant_id", "business_session_id"],
            ["business_sessions.tenant_id", "business_sessions.id"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "assigned_employee_instance_id"],
            ["employee_instances.tenant_id", "employee_instances.id"],
            ondelete="RESTRICT",
        ),
        sa.UniqueConstraint(
            "tenant_id",
            "business_session_id",
            "work_item_key",
            name="work_items_session_key_uq",
        ),
        sa.UniqueConstraint(
            "tenant_id",
            "business_session_id",
            "id",
            name="work_items_tenant_session_id_uq",
        ),
        sa.CheckConstraint("budget > 0", name="work_items_budget_positive"),
        sa.CheckConstraint(
            "jsonb_typeof(scopes) = 'array' AND jsonb_array_length(scopes) > 0",
            name="work_items_scopes_non_empty",
        ),
        sa.CheckConstraint(
            "state IN ('OPEN', 'IN_PROGRESS', 'BLOCKED', 'CANCELLED', 'CLOSED', 'ARCHIVED')",
            name="work_items_state_valid",
        ),
    )
    _create_table(
        "employee_runs",
        sa.Column("run_key", sa.Text(), nullable=False),
        _uuid("business_session_id"),
        _uuid("work_item_id"),
        _uuid("human_subject_id"),
        _uuid("employee_subject_id"),
        _uuid("employee_instance_id"),
        _uuid("employee_version_id"),
        _digest("employee_version_digest"),
        _uuid("assignment_id"),
        _digest("assignment_digest"),
        _digest("ontology_digest"),
        _digest("model_policy_digest"),
        _digest("knowledge_policy_digest"),
        _digest("memory_policy_digest"),
        _digest("capability_catalog_digest"),
        _digest("authorization_digest"),
        _digest("configuration_digest"),
        sa.Column("policy_watermark", sa.Text(), nullable=False),
        sa.Column("relationship_watermark", sa.Text(), nullable=False),
        sa.Column("revocation_watermark", sa.Text(), nullable=False),
        sa.Column("state", sa.Text(), nullable=False),
        sa.Column("state_version", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("lease_epoch", sa.BigInteger(), nullable=False, server_default="0"),
        _json("scopes", default="'[]'::jsonb"),
        sa.Column("budget", sa.Numeric(20, 6), nullable=False),
        sa.Column("deadline", sa.DateTime(timezone=True), nullable=False),
        _json("delegation_chain", default="'[]'::jsonb"),
        sa.Column("delegation_depth", sa.Integer(), nullable=False, server_default="0"),
        sa.Column(
            "max_delegation_depth", sa.Integer(), nullable=False, server_default="4"
        ),
        _uuid("root_run_id", nullable=True),
        sa.ForeignKeyConstraint(
            ["tenant_id", "business_session_id"],
            ["business_sessions.tenant_id", "business_sessions.id"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "work_item_id"],
            ["work_items.tenant_id", "work_items.id"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "business_session_id", "work_item_id"],
            ["work_items.tenant_id", "work_items.business_session_id", "work_items.id"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["human_subject_id"], ["platform_subjects.subject_id"], ondelete="RESTRICT"
        ),
        sa.ForeignKeyConstraint(
            ["employee_subject_id"],
            ["platform_subjects.subject_id"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "employee_instance_id"],
            ["employee_instances.tenant_id", "employee_instances.id"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "employee_version_id", "employee_version_digest"],
            [
                "employee_versions.tenant_id",
                "employee_versions.id",
                "employee_versions.digest",
            ],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "assignment_id", "assignment_digest"],
            [
                "employee_assignments.tenant_id",
                "employee_assignments.id",
                "employee_assignments.digest",
            ],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "root_run_id"],
            ["employee_runs.tenant_id", "employee_runs.id"],
            ondelete="RESTRICT",
        ),
        sa.UniqueConstraint("tenant_id", "run_key", name="employee_runs_key_uq"),
        sa.CheckConstraint(
            "state IN ('PENDING', 'RUNNING', 'WAITING', 'FAILED', 'SUCCEEDED', 'CANCELLED')",
            name="employee_runs_state_valid",
        ),
        sa.CheckConstraint(
            "state_version >= 0 AND lease_epoch >= 0",
            name="employee_runs_versions_valid",
        ),
        sa.CheckConstraint(
            "budget > 0 AND delegation_depth >= 0 "
            "AND delegation_depth <= max_delegation_depth",
            name="employee_runs_delegation_bounds",
        ),
        sa.CheckConstraint(
            "jsonb_typeof(scopes) = 'array' AND jsonb_array_length(scopes) > 0",
            name="employee_runs_scopes_non_empty",
        ),
    )
    _create_table(
        "host_sessions",
        _uuid("business_session_id"),
        _uuid("human_subject_id"),
        _uuid("employee_subject_id"),
        _digest("authorization_digest"),
        sa.Column("policy_watermark", sa.Text(), nullable=False),
        sa.Column("relationship_watermark", sa.Text(), nullable=False),
        sa.Column("revocation_watermark", sa.Text(), nullable=False),
        sa.Column("host_session_key", sa.Text(), nullable=False),
        sa.Column("host", sa.Text(), nullable=False),
        sa.Column("host_version", sa.Text(), nullable=False),
        _uuid("connector_instance_id"),
        sa.Column("state", sa.Text(), nullable=False),
        sa.Column("state_version", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("opened_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoke_idempotency_key", sa.Text(), nullable=True),
        sa.ForeignKeyConstraint(
            ["tenant_id", "business_session_id"],
            ["business_sessions.tenant_id", "business_sessions.id"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["human_subject_id"], ["platform_subjects.subject_id"], ondelete="RESTRICT"
        ),
        sa.ForeignKeyConstraint(
            ["employee_subject_id"],
            ["platform_subjects.subject_id"],
            ondelete="RESTRICT",
        ),
        sa.UniqueConstraint(
            "tenant_id", "host_session_key", name="host_sessions_key_uq"
        ),
        sa.UniqueConstraint(
            "tenant_id",
            "connector_instance_id",
            "host_session_key",
            name="host_sessions_connector_key_uq",
        ),
        sa.CheckConstraint(
            "host IN ('codex', 'claude-code', 'deepseek-harness', 'hermes')",
            name="host_sessions_host_valid",
        ),
        sa.CheckConstraint(
            "state IN ('ACTIVE', 'REVOKED', 'EXPIRED')",
            name="host_sessions_state_valid",
        ),
        sa.CheckConstraint("expires_at > opened_at", name="host_sessions_expiry_valid"),
    )
    _create_table(
        "execution_leases",
        _uuid("run_id"),
        _uuid("host_session_id"),
        sa.Column("epoch", sa.BigInteger(), nullable=False),
        sa.Column("issued_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(
            ["tenant_id", "run_id"],
            ["employee_runs.tenant_id", "employee_runs.id"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "host_session_id"],
            ["host_sessions.tenant_id", "host_sessions.id"],
            ondelete="RESTRICT",
        ),
        sa.UniqueConstraint(
            "tenant_id", "run_id", "epoch", name="execution_leases_run_epoch_uq"
        ),
        sa.CheckConstraint("epoch > 0", name="execution_leases_epoch_positive"),
        sa.CheckConstraint(
            "expires_at > issued_at", name="execution_leases_expiry_valid"
        ),
    )
    op.create_index(
        "execution_leases_one_current_uq",
        "execution_leases",
        ["tenant_id", "run_id"],
        unique=True,
        postgresql_where=sa.text("revoked_at IS NULL"),
    )
    _create_table(
        "checkpoints",
        _uuid("run_id"),
        _uuid("execution_lease_id"),
        _uuid("host_session_id"),
        sa.Column("lease_epoch", sa.BigInteger(), nullable=False),
        sa.Column("sequence", sa.Integer(), nullable=False),
        sa.Column("state_ref", sa.Text(), nullable=False),
        _digest("state_digest"),
        _digest("employee_version_digest"),
        _digest("authorization_digest"),
        sa.ForeignKeyConstraint(
            ["tenant_id", "run_id"],
            ["employee_runs.tenant_id", "employee_runs.id"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "execution_lease_id"],
            ["execution_leases.tenant_id", "execution_leases.id"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "host_session_id"],
            ["host_sessions.tenant_id", "host_sessions.id"],
            ondelete="RESTRICT",
        ),
        sa.UniqueConstraint(
            "tenant_id", "run_id", "sequence", name="checkpoints_run_sequence_uq"
        ),
        sa.CheckConstraint("sequence > 0", name="checkpoints_sequence_positive"),
    )
    _create_table(
        "runtime_commands",
        _uuid("run_id"),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("expected_state_version", sa.Integer(), nullable=False),
        sa.Column("result_state_version", sa.Integer(), nullable=False),
        sa.Column("result_state", sa.Text(), nullable=False),
        sa.Column("lease_epoch", sa.BigInteger(), nullable=False),
        _digest("command_digest"),
        sa.ForeignKeyConstraint(
            ["tenant_id", "run_id"],
            ["employee_runs.tenant_id", "employee_runs.id"],
            ondelete="RESTRICT",
        ),
        sa.UniqueConstraint(
            "tenant_id",
            "run_id",
            "idempotency_key",
            name="runtime_commands_run_idempotency_uq",
        ),
        sa.CheckConstraint(
            "kind IN ('pause', 'resume', 'cancel', 'retry')",
            name="runtime_commands_kind_valid",
        ),
        sa.CheckConstraint(
            "result_state_version = expected_state_version + 1",
            name="runtime_commands_single_version_advance",
        ),
    )
    _create_table(
        "sub_runs",
        _uuid("root_run_id"),
        _uuid("parent_run_id"),
        sa.Column("employee_id", sa.Text(), nullable=False),
        _uuid("employee_version_id"),
        _digest("employee_version_digest"),
        _json("scopes", default="'[]'::jsonb"),
        sa.Column("budget", sa.Numeric(20, 6), nullable=False),
        sa.Column("deadline", sa.DateTime(timezone=True), nullable=False),
        _json("delegation_chain", default="'[]'::jsonb"),
        sa.Column("delegation_depth", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(
            ["tenant_id", "root_run_id"],
            ["employee_runs.tenant_id", "employee_runs.id"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "parent_run_id"],
            ["employee_runs.tenant_id", "employee_runs.id"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "employee_version_id", "employee_version_digest"],
            [
                "employee_versions.tenant_id",
                "employee_versions.id",
                "employee_versions.digest",
            ],
            ondelete="RESTRICT",
        ),
        sa.UniqueConstraint(
            "tenant_id",
            "parent_run_id",
            "idempotency_key",
            name="sub_runs_parent_idempotency_uq",
        ),
        sa.CheckConstraint(
            "budget > 0 AND delegation_depth > 0",
            name="sub_runs_delegation_positive",
        ),
    )

    _create_table(
        "artifacts",
        _uuid("run_id"),
        _uuid("business_session_id"),
        _uuid("work_item_id"),
        sa.Column("artifact_type", sa.Text(), nullable=False),
        _digest("digest"),
        _digest("employee_version_digest"),
        _digest("ontology_digest"),
        _json("payload"),
        _json("evidence_digests", default="'[]'::jsonb"),
        sa.ForeignKeyConstraint(
            ["tenant_id", "run_id"],
            ["employee_runs.tenant_id", "employee_runs.id"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "business_session_id"],
            ["business_sessions.tenant_id", "business_sessions.id"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "work_item_id"],
            ["work_items.tenant_id", "work_items.id"],
            ondelete="RESTRICT",
        ),
        sa.UniqueConstraint("tenant_id", "digest", name="artifacts_digest_uq"),
        sa.CheckConstraint("digest = fact_digest", name="artifacts_fact_digest_match"),
    )
    _create_table(
        "action_plans",
        _uuid("run_id"),
        _digest("digest"),
        _digest("action_version_digest"),
        _json("parameters"),
        _digest("parameter_digest"),
        _digest("evidence_digest"),
        _digest("data_snapshot_digest"),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["tenant_id", "run_id"],
            ["employee_runs.tenant_id", "employee_runs.id"],
            ondelete="RESTRICT",
        ),
        sa.UniqueConstraint("tenant_id", "digest", name="action_plans_digest_uq"),
        sa.CheckConstraint(
            "digest = fact_digest", name="action_plans_fact_digest_match"
        ),
    )
    _create_table(
        "approval_records",
        _digest("digest"),
        _digest("action_plan_digest"),
        _digest("parameter_digest"),
        _digest("evidence_digest"),
        _digest("data_snapshot_digest"),
        _digest("policy_version_digest"),
        _uuid("approved_by"),
        sa.Column("allowed_uses", sa.Integer(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["tenant_id", "action_plan_digest"],
            ["action_plans.tenant_id", "action_plans.digest"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["approved_by"], ["platform_subjects.subject_id"], ondelete="RESTRICT"
        ),
        sa.UniqueConstraint("tenant_id", "digest", name="approval_records_digest_uq"),
        sa.CheckConstraint(
            "digest = fact_digest", name="approval_records_fact_digest_match"
        ),
        sa.CheckConstraint(
            "allowed_uses > 0", name="approval_records_allowed_uses_positive"
        ),
    )
    _create_table(
        "decision_records",
        _digest("digest"),
        _digest("artifact_digest"),
        sa.Column("decision", sa.Text(), nullable=False),
        _uuid("decided_by"),
        _json("evidence_digests", default="'[]'::jsonb"),
        sa.ForeignKeyConstraint(
            ["tenant_id", "artifact_digest"],
            ["artifacts.tenant_id", "artifacts.digest"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["decided_by"], ["platform_subjects.subject_id"], ondelete="RESTRICT"
        ),
        sa.UniqueConstraint("tenant_id", "digest", name="decision_records_digest_uq"),
        sa.CheckConstraint(
            "digest = fact_digest", name="decision_records_fact_digest_match"
        ),
    )
    _create_table(
        "execution_receipts",
        _digest("digest"),
        _digest("action_plan_digest"),
        _digest("approval_digest", nullable=True),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("effect_reference", sa.Text(), nullable=False),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["tenant_id", "action_plan_digest"],
            ["action_plans.tenant_id", "action_plans.digest"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "approval_digest"],
            ["approval_records.tenant_id", "approval_records.digest"],
            ondelete="RESTRICT",
        ),
        sa.UniqueConstraint("tenant_id", "digest", name="execution_receipts_digest_uq"),
        sa.CheckConstraint(
            "digest = fact_digest", name="execution_receipts_fact_digest_match"
        ),
        sa.CheckConstraint(
            "status IN ('SUCCEEDED', 'FAILED', 'INDETERMINATE', 'COMPENSATED')",
            name="execution_receipts_status_valid",
        ),
    )
    _create_table(
        "side_effect_ledger",
        _uuid("run_id"),
        _uuid("execution_lease_id"),
        _uuid("host_session_id"),
        _digest("action_plan_digest"),
        _digest("approval_digest", nullable=True),
        _digest("execution_receipt_digest", nullable=True),
        _digest("reservation_digest"),
        _digest("executor_outcome_digest", nullable=True),
        _uuid("executor_id", nullable=True),
        sa.Column("outcome_issuer", sa.Text(), nullable=True),
        sa.Column("outcome_audience", sa.Text(), nullable=True),
        sa.Column("outcome_status", sa.Text(), nullable=True),
        sa.Column("effect_reference", sa.Text(), nullable=True),
        sa.Column("outcome_occurred_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("reserved_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("reservation_expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("lease_epoch", sa.BigInteger(), nullable=False),
        sa.Column("state", sa.Text(), nullable=False),
        sa.Column("state_version", sa.Integer(), nullable=False, server_default="0"),
        sa.ForeignKeyConstraint(
            ["tenant_id", "run_id"],
            ["employee_runs.tenant_id", "employee_runs.id"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "execution_lease_id"],
            ["execution_leases.tenant_id", "execution_leases.id"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "host_session_id"],
            ["host_sessions.tenant_id", "host_sessions.id"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "action_plan_digest"],
            ["action_plans.tenant_id", "action_plans.digest"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "approval_digest"],
            ["approval_records.tenant_id", "approval_records.digest"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "execution_receipt_digest"],
            ["execution_receipts.tenant_id", "execution_receipts.digest"],
            ondelete="RESTRICT",
        ),
        sa.UniqueConstraint(
            "tenant_id",
            "run_id",
            "action_plan_digest",
            "idempotency_key",
            name="side_effect_ledger_effect_uq",
        ),
        sa.CheckConstraint(
            "state IN ('RESERVED', 'OUTCOME_RECORDED', 'SUCCEEDED', 'FAILED', 'INDETERMINATE', 'COMPENSATED')",
            name="side_effect_ledger_state_valid",
        ),
        sa.CheckConstraint(
            "reservation_expires_at > reserved_at",
            name="side_effect_ledger_reservation_ttl_valid",
        ),
        sa.CheckConstraint(
            "(state = 'RESERVED' AND executor_outcome_digest IS NULL AND outcome_status IS NULL "
            "AND executor_id IS NULL AND outcome_issuer IS NULL AND outcome_audience IS NULL "
            "AND effect_reference IS NULL AND outcome_occurred_at IS NULL "
            "AND execution_receipt_digest IS NULL) OR "
            "(state = 'OUTCOME_RECORDED' AND executor_outcome_digest IS NOT NULL "
            "AND executor_id IS NOT NULL AND outcome_issuer IS NOT NULL AND outcome_audience IS NOT NULL "
            "AND outcome_status IS NOT NULL AND effect_reference IS NOT NULL "
            "AND outcome_occurred_at IS NOT NULL AND execution_receipt_digest IS NULL) OR "
            "(state IN ('SUCCEEDED', 'FAILED', 'INDETERMINATE', 'COMPENSATED') "
            "AND executor_id IS NOT NULL AND outcome_issuer IS NOT NULL AND outcome_audience IS NOT NULL "
            "AND executor_outcome_digest IS NOT NULL AND outcome_status = state "
            "AND effect_reference IS NOT NULL AND outcome_occurred_at IS NOT NULL "
            "AND execution_receipt_digest IS NOT NULL)",
            name="side_effect_ledger_phase_shape_valid",
        ),
    )

    _create_table(
        "employee_assembly_plans",
        _uuid("run_id"),
        _digest("action_plan_digest"),
        _digest("assignment_digest"),
        _digest("resource_policy_digest"),
        sa.Column("plan_key", sa.Text(), nullable=False),
        sa.Column("state", sa.Text(), nullable=False),
        sa.Column("state_version", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("employee_id", sa.Text(), nullable=False),
        _uuid("employee_version_id"),
        _digest("employee_version_digest"),
        _digest("capability_catalog_digest"),
        _digest("knowledge_snapshot_digest"),
        _digest("model_policy_digest"),
        _digest("memory_policy_digest"),
        _digest("authorization_digest"),
        _digest("approval_digest"),
        _json("human_grants", default="'[]'::jsonb"),
        _json("employee_capabilities", default="'[]'::jsonb"),
        _json("resource_policy_scopes", default="'[]'::jsonb"),
        _json("plan_scopes", default="'[]'::jsonb"),
        sa.Column("budget", sa.Numeric(20, 6), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["tenant_id", "run_id"],
            ["employee_runs.tenant_id", "employee_runs.id"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "action_plan_digest"],
            ["action_plans.tenant_id", "action_plans.digest"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "assignment_digest"],
            ["employee_assignments.tenant_id", "employee_assignments.digest"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "resource_policy_digest"],
            [
                "employee_policy_bindings.tenant_id",
                "employee_policy_bindings.binding_digest",
            ],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "employee_version_id", "employee_version_digest"],
            [
                "employee_versions.tenant_id",
                "employee_versions.id",
                "employee_versions.digest",
            ],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "approval_digest"],
            ["approval_records.tenant_id", "approval_records.digest"],
            ondelete="RESTRICT",
        ),
        sa.UniqueConstraint(
            "tenant_id", "plan_key", name="employee_assembly_plans_key_uq"
        ),
        sa.CheckConstraint(
            "state IN ('DRAFT', 'APPROVED', 'REVOKED', 'EXPIRED')",
            name="employee_assembly_plans_state_valid",
        ),
        sa.CheckConstraint(
            "budget > 0", name="employee_assembly_plans_budget_positive"
        ),
    )
    _create_table(
        "ephemeral_employee_instances",
        _uuid("run_id"),
        _uuid("assembly_plan_id"),
        sa.Column("employee_id", sa.Text(), nullable=False),
        _uuid("employee_version_id"),
        _digest("employee_version_digest"),
        _digest("capability_catalog_digest"),
        _digest("knowledge_snapshot_digest"),
        _digest("model_policy_digest"),
        _digest("memory_policy_digest"),
        _digest("authorization_digest"),
        _json("scopes", default="'[]'::jsonb"),
        sa.Column("budget", sa.Numeric(20, 6), nullable=False),
        sa.Column("state", sa.Text(), nullable=False),
        sa.Column("state_version", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(
            ["tenant_id", "run_id"],
            ["employee_runs.tenant_id", "employee_runs.id"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "assembly_plan_id"],
            ["employee_assembly_plans.tenant_id", "employee_assembly_plans.id"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "employee_version_id", "employee_version_digest"],
            [
                "employee_versions.tenant_id",
                "employee_versions.id",
                "employee_versions.digest",
            ],
            ondelete="RESTRICT",
        ),
        sa.UniqueConstraint(
            "tenant_id",
            "run_id",
            "assembly_plan_id",
            name="ephemeral_employee_instances_run_plan_uq",
        ),
        sa.CheckConstraint(
            "state IN ('ACTIVE', 'REVOKED', 'EXPIRED', 'CLEANED')",
            name="ephemeral_employee_instances_state_valid",
        ),
    )
    _create_table(
        "assembly_receipts",
        _uuid("run_id"),
        _uuid("assembly_plan_id"),
        _uuid("employee_instance_id"),
        sa.Column("receipt_kind", sa.Text(), nullable=False),
        _digest("digest"),
        _digest("employee_version_digest"),
        _digest("capability_catalog_digest"),
        _digest("knowledge_snapshot_digest"),
        _digest("model_policy_digest"),
        _digest("memory_policy_digest"),
        _digest("authorization_digest"),
        _digest("approval_digest"),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["tenant_id", "run_id"],
            ["employee_runs.tenant_id", "employee_runs.id"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "assembly_plan_id"],
            ["employee_assembly_plans.tenant_id", "employee_assembly_plans.id"],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "employee_instance_id"],
            [
                "ephemeral_employee_instances.tenant_id",
                "ephemeral_employee_instances.id",
            ],
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "approval_digest"],
            ["approval_records.tenant_id", "approval_records.digest"],
            ondelete="RESTRICT",
        ),
        sa.UniqueConstraint("tenant_id", "digest", name="assembly_receipts_digest_uq"),
        sa.CheckConstraint(
            "digest = fact_digest", name="assembly_receipts_fact_digest_match"
        ),
        sa.CheckConstraint(
            "receipt_kind IN ('ASSEMBLED', 'CLEANED', 'REVOKED', 'EXPIRED')",
            name="assembly_receipts_kind_valid",
        ),
    )
    _create_table(
        "host_capability_contracts",
        _uuid("host_session_id"),
        _uuid("connector_instance_id"),
        sa.Column("host", sa.Text(), nullable=False),
        sa.Column("host_version", sa.Text(), nullable=False),
        sa.Column("connector_version", sa.Text(), nullable=False),
        sa.Column("transport", sa.Text(), nullable=False),
        _json("capabilities"),
        _digest("digest"),
        sa.Column("captured_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(
            ["tenant_id", "host_session_id"],
            ["host_sessions.tenant_id", "host_sessions.id"],
            ondelete="RESTRICT",
        ),
        sa.UniqueConstraint(
            "tenant_id",
            "host_session_id",
            "connector_version",
            name="host_capability_contracts_version_uq",
        ),
        sa.UniqueConstraint(
            "tenant_id", "digest", name="host_capability_contracts_digest_uq"
        ),
        sa.CheckConstraint(
            "digest = fact_digest", name="host_capability_contracts_fact_digest_match"
        ),
        sa.CheckConstraint(
            "host IN ('codex', 'claude-code', 'deepseek-harness', 'hermes')",
            name="host_capability_contracts_host_valid",
        ),
        sa.CheckConstraint(
            "transport = 'streamable-http'",
            name="host_capability_contracts_transport_valid",
        ),
    )
    op.create_table(
        "runtime_outbox",
        _uuid("tenant_id"),
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("event_key", sa.Text(), nullable=False),
        sa.Column("resource_table", sa.Text(), nullable=False),
        _uuid("resource_id"),
        _digest("resource_digest"),
        _uuid("audit_event_id"),
        _uuid("outbox_event_id"),
        _uuid("created_by"),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("timezone('utc', now())"),
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id"], ["platform_tenants.tenant_id"], ondelete="RESTRICT"
        ),
        sa.ForeignKeyConstraint(
            ["audit_event_id"], ["audit_events.audit_event_id"], ondelete="RESTRICT"
        ),
        sa.ForeignKeyConstraint(
            ["outbox_event_id"], ["outbox_events.outbox_event_id"], ondelete="RESTRICT"
        ),
        sa.ForeignKeyConstraint(
            ["created_by"], ["platform_subjects.subject_id"], ondelete="RESTRICT"
        ),
        sa.UniqueConstraint(
            "tenant_id", "event_key", name="runtime_outbox_event_key_uq"
        ),
        sa.UniqueConstraint(
            "tenant_id", "outbox_event_id", name="runtime_outbox_foundation_ref_uq"
        ),
        sa.CheckConstraint(
            "event_key <> ''", name="runtime_outbox_event_key_non_empty"
        ),
        sa.CheckConstraint(
            "resource_digest ~ '^[a-f0-9]{64}$'",
            name="runtime_outbox_resource_digest_sha256",
        ),
    )


def _install_security() -> None:
    for authority_role in (RUNTIME_ROLE, EXECUTOR_ROLE, MAINTENANCE_ROLE):
        op.execute(
            f"""
        DO $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM pg_roles
                WHERE rolname = '{authority_role}'
                  AND rolsuper = false
                  AND rolbypassrls = false
                  AND rolcreatedb = false
                  AND rolcreaterole = false
                  AND rolreplication = false
                  AND rolcanlogin = false
                  AND rolinherit = false
            ) THEN
                RAISE EXCEPTION '{authority_role} must be a pre-provisioned NOLOGIN NOBYPASSRLS authority role';
            END IF;
        END;
        $$;
        """
        )
    for suffix, setting in (
        ("tenant", "app.tenant_id"),
        ("principal", "app.principal_id"),
        ("correlation", "app.correlation_id"),
    ):
        op.execute(
            f"""
            CREATE OR REPLACE FUNCTION public.runtime_current_{suffix}()
            RETURNS uuid AS $$
            DECLARE raw_value text;
            BEGIN
                raw_value := nullif(current_setting('{setting}', true), '');
                IF raw_value IS NULL OR raw_value !~* '^[0-9a-f]{{8}}-[0-9a-f]{{4}}-[0-9a-f]{{4}}-[0-9a-f]{{4}}-[0-9a-f]{{12}}$' THEN
                    RETURN NULL;
                END IF;
                RETURN raw_value::uuid;
            END;
            $$ LANGUAGE plpgsql STABLE;
            """
        )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.runtime_context_authorized()
        RETURNS boolean AS $$
            SELECT context.tenant_id IS NOT NULL
               AND context.principal_id IS NOT NULL
               AND context.correlation_id IS NOT NULL
               AND EXISTS (
                    SELECT 1 FROM public.platform_subjects AS subjects
                    WHERE subjects.tenant_id = context.tenant_id
                      AND subjects.subject_id = context.principal_id
                      AND subjects.subject_type = 'human'
                      AND subjects.is_enabled = true
               )
            FROM (
                SELECT public.runtime_current_tenant() AS tenant_id,
                       public.runtime_current_principal() AS principal_id,
                       public.runtime_current_correlation() AS correlation_id
            ) AS context
        $$ LANGUAGE sql STABLE SECURITY DEFINER
        SET search_path = pg_catalog, public;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.verify_runtime_dual_subject(
            requested_tenant_id uuid,
            requested_human_id uuid,
            requested_employee_id uuid,
            requested_policy_watermark text,
            requested_relationship_watermark text,
            requested_revocation_watermark text
        )
        RETURNS TABLE (
            tenant_id uuid,
            human_id uuid,
            employee_id uuid,
            policy_watermark text,
            relationship_watermark text,
            revocation_watermark text
        ) AS $$
            SELECT humans.tenant_id,
                   humans.subject_id,
                   employees.subject_id,
                   policy.watermark_value::text,
                   relationship.watermark_value::text,
                   revocation.watermark_value::text
            FROM public.platform_subjects AS humans
            JOIN public.platform_subjects AS employees
              ON employees.tenant_id = humans.tenant_id
             AND employees.subject_id = requested_employee_id
             AND employees.subject_type = 'employee'
             AND employees.is_enabled = true
            JOIN public.policy_watermarks AS policy
              ON policy.tenant_id = humans.tenant_id
             AND policy.policy_key = 'runtime.authorization'
             AND policy.watermark_value::text = requested_policy_watermark
            JOIN public.policy_watermarks AS relationship
              ON relationship.tenant_id = humans.tenant_id
             AND relationship.policy_key = 'runtime.relationship'
             AND relationship.watermark_value::text = requested_relationship_watermark
            JOIN public.policy_watermarks AS revocation
              ON revocation.tenant_id = humans.tenant_id
             AND revocation.policy_key = 'runtime.revocation'
             AND revocation.watermark_value::text = requested_revocation_watermark
            WHERE humans.tenant_id = requested_tenant_id
              AND humans.subject_id = requested_human_id
              AND humans.subject_type = 'human'
              AND humans.is_enabled = true
              AND public.runtime_context_authorized()
              AND requested_tenant_id = public.runtime_current_tenant()
              AND requested_human_id = public.runtime_current_principal()
            LIMIT 1
        $$ LANGUAGE sql STABLE SECURITY DEFINER
        SET search_path = pg_catalog, public;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.runtime_resolve_assignment_scopes(
            requested_tenant_id uuid,
            requested_human_id uuid,
            requested_employee_id uuid,
            requested_authorization_digest text,
            requested_policy_watermark text,
            requested_relationship_watermark text,
            requested_revocation_watermark text,
            requested_projection_digest text,
            requested_projection_expires_at timestamptz,
            requested_grant_id uuid,
            requested_grant_digest text,
            requested_relationship_id uuid,
            requested_relationship_digest text
        )
        RETURNS TABLE (granted_scopes jsonb, authority_expires_at timestamptz) AS $$
            SELECT delegated.payload->'granted_scopes',
                   LEAST(
                       requested_projection_expires_at,
                       (delegated.payload->>'expires_at')::timestamptz,
                       (relationship.payload->>'expires_at')::timestamptz
                   )
            FROM public.delegation_grants AS delegated
            JOIN public.relationship_tuples AS relationship
              ON relationship.tenant_id = delegated.tenant_id
             AND relationship.id = requested_relationship_id
             AND relationship.digest = requested_relationship_digest
             AND relationship.status = 'PUBLISHED'
            WHERE delegated.tenant_id = requested_tenant_id
              AND requested_tenant_id = public.runtime_current_tenant()
              AND requested_human_id = public.runtime_current_principal()
              AND delegated.id = requested_grant_id
              AND delegated.digest = requested_grant_digest
              AND delegated.status = 'PUBLISHED'
              AND EXISTS (
                    SELECT 1 FROM public.verify_runtime_dual_subject(
                        requested_tenant_id,
                        requested_human_id,
                        requested_employee_id,
                        requested_policy_watermark,
                        requested_relationship_watermark,
                        requested_revocation_watermark
                    )
              )
              AND requested_projection_expires_at > clock_timestamp()
              AND delegated.payload->>'human_subject_id' = requested_human_id::text
              AND delegated.payload->>'employee_subject_id' = requested_employee_id::text
              AND delegated.payload->>'authorization_digest' = requested_authorization_digest
              AND delegated.payload->>'policy_watermark' = requested_policy_watermark
              AND delegated.payload->>'relationship_watermark' = requested_relationship_watermark
              AND delegated.payload->>'revocation_watermark' = requested_revocation_watermark
              AND delegated.payload->>'user_context_projection_digest' = requested_projection_digest
              AND delegated.payload->>'relationship_fact_digest' = requested_relationship_digest
              AND relationship.payload->>'human_subject_id' = requested_human_id::text
              AND relationship.payload->>'employee_subject_id' = requested_employee_id::text
              AND relationship.payload->>'authorization_digest' = requested_authorization_digest
              AND relationship.payload->>'policy_watermark' = requested_policy_watermark
              AND relationship.payload->>'relationship_watermark' = requested_relationship_watermark
              AND relationship.payload->>'revocation_watermark' = requested_revocation_watermark
              AND relationship.payload->>'user_context_projection_digest' = requested_projection_digest
              AND jsonb_typeof(delegated.payload->'granted_scopes') = 'array'
              AND jsonb_array_length(delegated.payload->'granted_scopes') > 0
              AND (delegated.payload->>'expires_at')::timestamptz > clock_timestamp()
              AND (relationship.payload->>'expires_at')::timestamptz > clock_timestamp()
              AND NOT EXISTS (
                    SELECT 1 FROM public.projection_revocations AS revoked
                    WHERE revoked.tenant_id = requested_tenant_id
                      AND revoked.status = 'PUBLISHED'
                      AND revoked.payload->>'projection_digest' = requested_projection_digest
              )
            LIMIT 1
        $$ LANGUAGE sql STABLE SECURITY DEFINER
        SET search_path = pg_catalog, public;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.runtime_assignment_authority_current(
            requested_assignment_id uuid
        ) RETURNS boolean AS $$
            SELECT EXISTS (
                SELECT 1
                FROM public.employee_assignments AS assignment
                JOIN public.employee_instances AS instance
                  ON instance.tenant_id = assignment.tenant_id
                 AND instance.id = assignment.employee_instance_id
                 AND instance.state = 'ACTIVE'
                JOIN LATERAL public.runtime_resolve_assignment_scopes(
                    assignment.tenant_id,
                    assignment.human_subject_id,
                    instance.employee_subject_id,
                    assignment.authorization_digest,
                    assignment.policy_watermark,
                    assignment.relationship_watermark,
                    assignment.revocation_watermark,
                    assignment.user_context_projection_digest,
                    assignment.projection_expires_at,
                    assignment.delegation_grant_id,
                    assignment.delegation_grant_digest,
                    assignment.relationship_fact_id,
                    assignment.relationship_fact_digest
                ) AS resolved ON resolved.granted_scopes = assignment.granted_scopes
                              AND resolved.authority_expires_at = assignment.expires_at
                WHERE assignment.id = requested_assignment_id
                  AND assignment.tenant_id = public.runtime_current_tenant()
                  AND assignment.human_subject_id = public.runtime_current_principal()
                  AND assignment.state = 'ACTIVE'
                  AND assignment.expires_at > clock_timestamp()
            )
        $$ LANGUAGE sql STABLE SECURITY DEFINER
        SET search_path = pg_catalog, public;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.runtime_resolve_policy_scopes(
            requested_tenant_id uuid,
            requested_employee_instance_id uuid,
            requested_assignment_id uuid,
            requested_assignment_digest text,
            requested_policy_fact_id uuid,
            requested_policy_fact_digest text
        )
        RETURNS TABLE (allowed_scopes jsonb, authority_expires_at timestamptz) AS $$
            SELECT policy.payload->'allowed_scopes',
                   LEAST(
                       assignment.expires_at,
                       (policy.payload->>'expires_at')::timestamptz
                   )
            FROM public.employee_assignments AS assignment
            JOIN public.employee_instances AS instance
              ON instance.tenant_id = assignment.tenant_id
             AND instance.id = requested_employee_instance_id
             AND instance.id = assignment.employee_instance_id
             AND instance.state = 'ACTIVE'
            JOIN public.employee_versions AS version
              ON version.tenant_id = instance.tenant_id
             AND version.id = instance.employee_version_id
             AND version.digest = instance.employee_version_digest
             AND version.state = 'PUBLISHED'
            JOIN public.policy_versions AS policy
              ON policy.tenant_id = assignment.tenant_id
             AND policy.id = requested_policy_fact_id
             AND policy.digest = requested_policy_fact_digest
             AND policy.status = 'PUBLISHED'
            WHERE assignment.tenant_id = requested_tenant_id
              AND requested_tenant_id = public.runtime_current_tenant()
              AND assignment.human_subject_id = public.runtime_current_principal()
              AND assignment.id = requested_assignment_id
              AND assignment.digest = requested_assignment_digest
              AND assignment.state = 'ACTIVE'
              AND public.runtime_assignment_authority_current(assignment.id)
              AND policy.digest = version.model_policy_digest
              AND policy.payload->>'employee_instance_id' = requested_employee_instance_id::text
              AND policy.payload->>'human_subject_id' = assignment.human_subject_id::text
              AND policy.payload->>'employee_subject_id' = instance.employee_subject_id::text
              AND policy.payload->>'authorization_digest' = assignment.authorization_digest
              AND policy.payload->>'policy_watermark' = assignment.policy_watermark
              AND policy.payload->>'relationship_watermark' = assignment.relationship_watermark
              AND policy.payload->>'revocation_watermark' = assignment.revocation_watermark
              AND policy.payload->>'user_context_projection_digest' = assignment.user_context_projection_digest
              AND policy.payload->>'relationship_fact_digest' = assignment.relationship_fact_digest
              AND jsonb_typeof(policy.payload->'allowed_scopes') = 'array'
              AND jsonb_array_length(policy.payload->'allowed_scopes') > 0
              AND (policy.payload->>'expires_at')::timestamptz > clock_timestamp()
            LIMIT 1
        $$ LANGUAGE sql STABLE SECURITY DEFINER
        SET search_path = pg_catalog, public;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.runtime_policy_binding_authority_current(
            requested_binding_id uuid
        ) RETURNS boolean AS $$
            SELECT EXISTS (
                SELECT 1
                FROM public.employee_policy_bindings AS binding
                JOIN LATERAL public.runtime_resolve_policy_scopes(
                    binding.tenant_id,
                    binding.employee_instance_id,
                    binding.assignment_id,
                    binding.assignment_digest,
                    binding.policy_fact_id,
                    binding.policy_fact_digest
                ) AS resolved ON resolved.allowed_scopes = binding.allowed_scopes
                              AND resolved.authority_expires_at = binding.expires_at
                WHERE binding.id = requested_binding_id
                  AND binding.tenant_id = public.runtime_current_tenant()
                  AND binding.state = 'ACTIVE'
                  AND binding.expires_at > clock_timestamp()
            )
        $$ LANGUAGE sql STABLE SECURITY DEFINER
        SET search_path = pg_catalog, public;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.validate_employee_assignment_authority()
        RETURNS trigger AS $$
        DECLARE resolved record;
        BEGIN
            IF NEW.human_subject_id IS DISTINCT FROM public.runtime_current_principal() THEN
                RAISE EXCEPTION 'employee assignment human must be the current principal';
            END IF;
            IF TG_OP = 'UPDATE' AND (
                OLD.employee_instance_id IS DISTINCT FROM NEW.employee_instance_id
                OR OLD.human_subject_id IS DISTINCT FROM NEW.human_subject_id
                OR OLD.user_context_projection_digest IS DISTINCT FROM NEW.user_context_projection_digest
                OR OLD.projection_expires_at IS DISTINCT FROM NEW.projection_expires_at
                OR OLD.delegation_grant_id IS DISTINCT FROM NEW.delegation_grant_id
                OR OLD.delegation_grant_digest IS DISTINCT FROM NEW.delegation_grant_digest
                OR OLD.relationship_fact_id IS DISTINCT FROM NEW.relationship_fact_id
                OR OLD.relationship_fact_digest IS DISTINCT FROM NEW.relationship_fact_digest
                OR OLD.authorization_digest IS DISTINCT FROM NEW.authorization_digest
                OR OLD.policy_watermark IS DISTINCT FROM NEW.policy_watermark
                OR OLD.relationship_watermark IS DISTINCT FROM NEW.relationship_watermark
                OR OLD.revocation_watermark IS DISTINCT FROM NEW.revocation_watermark
                OR OLD.granted_scopes IS DISTINCT FROM NEW.granted_scopes
                OR OLD.expires_at IS DISTINCT FROM NEW.expires_at
            ) THEN
                RAISE EXCEPTION 'employee assignment authority facts are immutable';
            END IF;
            SELECT * INTO resolved
            FROM public.runtime_resolve_assignment_scopes(
                NEW.tenant_id,
                NEW.human_subject_id,
                (SELECT employee_subject_id FROM public.employee_instances
                 WHERE tenant_id = NEW.tenant_id AND id = NEW.employee_instance_id),
                NEW.authorization_digest,
                NEW.policy_watermark,
                NEW.relationship_watermark,
                NEW.revocation_watermark,
                NEW.user_context_projection_digest,
                NEW.projection_expires_at,
                NEW.delegation_grant_id,
                NEW.delegation_grant_digest,
                NEW.relationship_fact_id,
                NEW.relationship_fact_digest
            );
            IF NOT FOUND
               OR resolved.granted_scopes IS DISTINCT FROM NEW.granted_scopes
               OR resolved.authority_expires_at IS DISTINCT FROM NEW.expires_at THEN
                RAISE EXCEPTION 'employee assignment requires current sealed Control Plane authority';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = pg_catalog, public;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.validate_employee_policy_binding_authority()
        RETURNS trigger AS $$
        DECLARE resolved record;
        BEGIN
            IF TG_OP = 'UPDATE' AND (
                OLD.employee_instance_id IS DISTINCT FROM NEW.employee_instance_id
                OR OLD.assignment_id IS DISTINCT FROM NEW.assignment_id
                OR OLD.assignment_digest IS DISTINCT FROM NEW.assignment_digest
                OR OLD.policy_fact_id IS DISTINCT FROM NEW.policy_fact_id
                OR OLD.policy_fact_digest IS DISTINCT FROM NEW.policy_fact_digest
                OR OLD.policy_version_digest IS DISTINCT FROM NEW.policy_version_digest
                OR OLD.allowed_scopes IS DISTINCT FROM NEW.allowed_scopes
                OR OLD.expires_at IS DISTINCT FROM NEW.expires_at
            ) THEN
                RAISE EXCEPTION 'employee policy binding authority facts are immutable';
            END IF;
            SELECT * INTO resolved
            FROM public.runtime_resolve_policy_scopes(
                NEW.tenant_id,
                NEW.employee_instance_id,
                NEW.assignment_id,
                NEW.assignment_digest,
                NEW.policy_fact_id,
                NEW.policy_fact_digest
            );
            IF NOT FOUND
               OR NEW.policy_version_digest IS DISTINCT FROM NEW.policy_fact_digest
               OR resolved.allowed_scopes IS DISTINCT FROM NEW.allowed_scopes
               OR resolved.authority_expires_at IS DISTINCT FROM NEW.expires_at THEN
                RAISE EXCEPTION 'employee policy binding requires current published Control Plane policy';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = pg_catalog, public;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.require_runtime_write_context()
        RETURNS trigger AS $$
        DECLARE
            row_value jsonb;
            context_tenant uuid;
            context_principal uuid;
        BEGIN
            row_value := to_jsonb(NEW);
            context_tenant := public.runtime_current_tenant();
            context_principal := public.runtime_current_principal();
            IF current_setting('role', true) = 'metaplatform_runtime_maintenance'
               AND TG_TABLE_NAME IN (
                    'employee_runs',
                    'host_sessions',
                    'execution_leases',
                    'ephemeral_employee_instances',
                    'assembly_receipts'
               )
               AND context_tenant IS NOT NULL
               AND context_principal IS NOT NULL
               AND NEW.tenant_id = context_tenant
               AND NEW.created_by = context_principal
               AND NEW.updated_by = context_principal THEN
                RETURN NEW;
            END IF;
            IF context_tenant IS NULL
               OR context_principal IS NULL
               OR NOT public.runtime_context_authorized()
               OR NEW.tenant_id <> context_tenant
               OR NEW.created_by <> context_principal
               OR NEW.updated_by <> context_principal THEN
                RAISE EXCEPTION 'runtime writers require the current enabled tenant human subject';
            END IF;
            IF row_value ? 'human_subject_id' AND NOT EXISTS (
                SELECT 1 FROM public.platform_subjects
                WHERE tenant_id = context_tenant
                  AND subject_id = (row_value->>'human_subject_id')::uuid
                  AND subject_type = 'human' AND is_enabled = true
            ) THEN
                RAISE EXCEPTION 'runtime human subject binding is not current';
            END IF;
            IF row_value ? 'created_by_human_id' AND NOT EXISTS (
                SELECT 1 FROM public.platform_subjects
                WHERE tenant_id = context_tenant
                  AND subject_id = (row_value->>'created_by_human_id')::uuid
                  AND subject_type = 'human' AND is_enabled = true
            ) THEN
                RAISE EXCEPTION 'runtime session human binding is not current';
            END IF;
            IF row_value ? 'employee_subject_id' AND NOT EXISTS (
                SELECT 1 FROM public.platform_subjects
                WHERE tenant_id = context_tenant
                  AND subject_id = (row_value->>'employee_subject_id')::uuid
                  AND subject_type = 'employee' AND is_enabled = true
            ) THEN
                RAISE EXCEPTION 'runtime employee subject binding is not current';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = pg_catalog, public;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.append_runtime_change()
        RETURNS trigger AS $$
        DECLARE
            recorded_audit_id uuid;
            recorded_outbox_id uuid;
            row_value jsonb;
            operation_token text;
            event_key text;
            resource_digest text;
            event_domain text;
        BEGIN
            row_value := to_jsonb(NEW);
            resource_digest := row_value->>'fact_digest';
            IF TG_OP = 'INSERT' THEN
                operation_token := row_value->>'idempotency_key';
            ELSE
                operation_token := concat_ws('-', row_value->>'state_version',
                    row_value->>'lease_epoch', row_value->>'state', txid_current()::text);
            END IF;
            event_key := 'runtime:' || TG_TABLE_NAME || ':' || NEW.id::text || ':'
                         || lower(TG_OP) || ':' || operation_token;
            event_domain := CASE
                WHEN TG_TABLE_NAME LIKE 'employee_%' OR TG_TABLE_NAME LIKE 'assembly_%'
                  OR TG_TABLE_NAME = 'ephemeral_employee_instances'
                    THEN 'employee.authority.changed.v1'
                WHEN TG_TABLE_NAME LIKE 'host_%' OR TG_TABLE_NAME = 'execution_leases'
                    THEN 'host.authority.changed.v1'
                WHEN TG_TABLE_NAME IN (
                    'artifacts', 'action_plans', 'approval_records',
                    'decision_records', 'execution_receipts', 'side_effect_ledger'
                ) THEN 'artifact.authority.changed.v1'
                ELSE 'runtime.authority.changed.v1'
            END;
            INSERT INTO public.audit_events
                (tenant_id, event_type, subject_id, subject_type, payload)
            VALUES
                (NEW.tenant_id, event_domain, public.runtime_current_principal(), 'human',
                 jsonb_build_object(
                    'resource_table', TG_TABLE_NAME,
                    'resource_id', NEW.id,
                    'operation', TG_OP,
                    'resource_digest', resource_digest,
                    'correlation_id', public.runtime_current_correlation()
                 ))
            RETURNING audit_event_id INTO recorded_audit_id;
            INSERT INTO public.outbox_events
                (tenant_id, event_type, payload, dedupe_key)
            VALUES
                (NEW.tenant_id, event_domain,
                 jsonb_build_object(
                    'resource_table', TG_TABLE_NAME,
                    'resource_id', NEW.id,
                    'resource_digest', resource_digest,
                    'correlation_id', public.runtime_current_correlation()
                 ),
                 event_key)
            RETURNING outbox_event_id INTO recorded_outbox_id;
            NEW.audit_event_id := recorded_audit_id;
            NEW.outbox_event_id := recorded_outbox_id;
            NEW.updated_at := timezone('utc', now());
            INSERT INTO public.runtime_outbox
                (tenant_id, event_key, resource_table, resource_id, resource_digest,
                 audit_event_id, outbox_event_id, created_by)
            VALUES
                (NEW.tenant_id, event_key, TG_TABLE_NAME, NEW.id, resource_digest,
                 recorded_audit_id, recorded_outbox_id, public.runtime_current_principal());
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = pg_catalog, public;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.reject_runtime_immutable_mutation()
        RETURNS trigger AS $$
        BEGIN
            RAISE EXCEPTION 'runtime immutable facts cannot be updated or deleted';
        END;
        $$ LANGUAGE plpgsql;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.reject_published_employee_version_mutation()
        RETURNS trigger AS $$
        BEGIN
            IF TG_OP = 'DELETE' THEN
                IF OLD.state = 'PUBLISHED' THEN
                    RAISE EXCEPTION 'published employee versions are immutable';
                END IF;
                RAISE EXCEPTION 'employee version facts are append-only';
            END IF;
            IF OLD.state = 'PUBLISHED' THEN
                RAISE EXCEPTION 'published employee versions are immutable';
            END IF;
            IF OLD.state <> 'DRAFT'
               OR NEW.state <> 'PUBLISHED'
               OR NEW.state_version <> OLD.state_version + 1
               OR NEW.publish_idempotency_key IS NULL
               OR NEW.publish_idempotency_key = ''
               OR (
                    to_jsonb(NEW) - ARRAY[
                        'state', 'state_version', 'publish_idempotency_key',
                        'updated_at', 'updated_by', 'audit_event_id', 'outbox_event_id'
                    ]
                    IS DISTINCT FROM
                    to_jsonb(OLD) - ARRAY[
                        'state', 'state_version', 'publish_idempotency_key',
                        'updated_at', 'updated_by', 'audit_event_id', 'outbox_event_id'
                    ]
               ) THEN
                RAISE EXCEPTION 'employee version facts are append-only';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.validate_employee_run_dependencies()
        RETURNS trigger AS $$
        BEGIN
            IF TG_OP = 'UPDATE'
               AND current_setting('role', true) = 'metaplatform_runtime_maintenance'
               AND NEW.lease_epoch = OLD.lease_epoch + 1
               AND (
                    to_jsonb(NEW) - ARRAY[
                        'lease_epoch', 'updated_at', 'updated_by', 'audit_event_id', 'outbox_event_id'
                    ]
                    IS NOT DISTINCT FROM
                    to_jsonb(OLD) - ARRAY[
                        'lease_epoch', 'updated_at', 'updated_by', 'audit_event_id', 'outbox_event_id'
                    ]
               ) THEN
                RETURN NEW;
            END IF;
            IF NOT EXISTS (
                SELECT 1
                FROM public.business_sessions AS session
                JOIN public.work_items AS work
                  ON work.tenant_id = session.tenant_id
                 AND work.business_session_id = session.id
                 AND work.id = NEW.work_item_id
                JOIN public.employee_instances AS instance
                  ON instance.tenant_id = session.tenant_id
                 AND instance.id = NEW.employee_instance_id
                JOIN public.employee_versions AS version
                  ON version.tenant_id = instance.tenant_id
                 AND version.id = NEW.employee_version_id
                 AND version.id = instance.employee_version_id
                 AND version.digest = NEW.employee_version_digest
                 AND version.digest = instance.employee_version_digest
                JOIN public.employee_assignments AS assignment
                  ON assignment.tenant_id = instance.tenant_id
                 AND assignment.id = NEW.assignment_id
                 AND assignment.employee_instance_id = instance.id
                 AND assignment.digest = NEW.assignment_digest
                WHERE session.tenant_id = NEW.tenant_id
                  AND session.id = NEW.business_session_id
                  AND session.created_by_human_id = NEW.human_subject_id
                  AND session.user_context_projection_digest = assignment.user_context_projection_digest
                  AND session.authorization_digest = NEW.authorization_digest
                  AND session.policy_watermark = NEW.policy_watermark
                  AND session.relationship_watermark = NEW.relationship_watermark
                  AND session.revocation_watermark = NEW.revocation_watermark
                  AND session.state = 'OPEN'
                  AND work.state IN ('OPEN', 'IN_PROGRESS')
                  AND work.scopes @> NEW.scopes
                  AND version.capabilities @> NEW.scopes
                  AND work.assigned_employee_instance_id = NEW.employee_instance_id
                  AND work.budget >= NEW.budget
                  AND work.deadline >= NEW.deadline
                  AND instance.employee_subject_id = NEW.employee_subject_id
                  AND instance.state = 'ACTIVE'
                  AND version.state = 'PUBLISHED'
                  AND version.model_policy_digest = NEW.model_policy_digest
                  AND version.knowledge_policy_digest = NEW.knowledge_policy_digest
                  AND version.memory_policy_digest = NEW.memory_policy_digest
                  AND version.capability_catalog_digest = NEW.capability_catalog_digest
                  AND assignment.human_subject_id = NEW.human_subject_id
                  AND assignment.state = 'ACTIVE'
                  AND (assignment.expires_at IS NULL
                       OR assignment.expires_at > timezone('utc', now()))
                  AND assignment.authorization_digest = NEW.authorization_digest
                  AND assignment.policy_watermark = NEW.policy_watermark
                  AND assignment.relationship_watermark = NEW.relationship_watermark
                  AND assignment.revocation_watermark = NEW.revocation_watermark
                  AND public.runtime_assignment_authority_current(assignment.id)
            ) THEN
                RAISE EXCEPTION 'Run dependencies must match the current WorkItem, employee version, and assignment';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = pg_catalog, public;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.validate_employee_assembly_plan()
        RETURNS trigger AS $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1
                FROM public.employee_runs AS run
                JOIN public.business_sessions AS session
                  ON session.tenant_id = run.tenant_id
                 AND session.id = run.business_session_id
                JOIN public.employee_versions AS version
                  ON version.tenant_id = run.tenant_id
                 AND version.id = NEW.employee_version_id
                 AND version.digest = NEW.employee_version_digest
                JOIN public.employee_assignments AS assignment
                  ON assignment.tenant_id = run.tenant_id
                 AND assignment.digest = NEW.assignment_digest
                 AND assignment.id = run.assignment_id
                JOIN public.employee_policy_bindings AS binding
                  ON binding.tenant_id = run.tenant_id
                 AND binding.employee_instance_id = run.employee_instance_id
                  AND binding.binding_digest = NEW.resource_policy_digest
                 AND binding.assignment_id = assignment.id
                 AND binding.assignment_digest = assignment.digest
                JOIN public.action_plans AS action
                  ON action.tenant_id = run.tenant_id
                 AND action.digest = NEW.action_plan_digest
                JOIN public.approval_records AS approval
                  ON approval.tenant_id = run.tenant_id
                 AND approval.digest = NEW.approval_digest
                 AND approval.action_plan_digest = action.digest
                WHERE run.tenant_id = NEW.tenant_id
                  AND run.id = NEW.run_id
                  AND run.employee_version_id = version.id
                  AND run.employee_version_digest = version.digest
                  AND run.assignment_digest = assignment.digest
                  AND run.human_subject_id = public.runtime_current_principal()
                  AND run.authorization_digest = NEW.authorization_digest
                  AND session.state = 'OPEN'
                  AND session.created_by_human_id = run.human_subject_id
                  AND session.user_context_projection_digest = assignment.user_context_projection_digest
                  AND session.authorization_digest = run.authorization_digest
                  AND session.policy_watermark = run.policy_watermark
                  AND session.relationship_watermark = run.relationship_watermark
                  AND session.revocation_watermark = run.revocation_watermark
                  AND version.state = 'PUBLISHED'
                  AND version.capability_catalog_digest = NEW.capability_catalog_digest
                  AND version.model_policy_digest = NEW.model_policy_digest
                  AND version.memory_policy_digest = NEW.memory_policy_digest
                  AND version.capabilities = NEW.employee_capabilities
                  AND assignment.state = 'ACTIVE'
                  AND (assignment.expires_at IS NULL
                       OR assignment.expires_at > timezone('utc', now()))
                   AND assignment.granted_scopes = NEW.human_grants
                   AND public.runtime_assignment_authority_current(assignment.id)
                   AND binding.state = 'ACTIVE'
                   AND binding.expires_at > timezone('utc', now())
                   AND public.runtime_policy_binding_authority_current(binding.id)
                  AND binding.policy_version_digest = run.model_policy_digest
                  AND binding.allowed_scopes = NEW.resource_policy_scopes
                  AND action.run_id = run.id
                  AND action.action_version_digest = run.employee_version_digest
                  AND action.evidence_digest = run.ontology_digest
                  AND action.data_snapshot_digest = run.configuration_digest
                  AND approval.parameter_digest = action.parameter_digest
                  AND approval.evidence_digest = action.evidence_digest
                  AND approval.data_snapshot_digest = action.data_snapshot_digest
                  AND approval.policy_version_digest = run.model_policy_digest
                  AND approval.approved_by = public.runtime_current_principal()
                  AND approval.allowed_uses > 0
                  AND approval.expires_at > timezone('utc', now())
                  AND NEW.expires_at <= approval.expires_at
                  AND action.expires_at >= NEW.expires_at
                  AND action.parameters->>'operation' = 'assemble-employee'
                  AND action.parameters->>'plan_key' = NEW.plan_key
                  AND action.parameters->>'state' = NEW.state
                  AND (action.parameters->>'run_id')::uuid = NEW.run_id
                  AND action.parameters->>'employee_id' = NEW.employee_id
                  AND (action.parameters->>'employee_version_id')::uuid = NEW.employee_version_id
                  AND action.parameters->>'employee_version_digest' = NEW.employee_version_digest
                  AND action.parameters->>'capability_catalog_digest' = NEW.capability_catalog_digest
                  AND action.parameters->>'knowledge_snapshot_digest' = NEW.knowledge_snapshot_digest
                  AND action.parameters->>'model_policy_digest' = NEW.model_policy_digest
                  AND action.parameters->>'memory_policy_digest' = NEW.memory_policy_digest
                  AND action.parameters->>'authorization_digest' = NEW.authorization_digest
                  AND action.parameters->>'policy_watermark' = run.policy_watermark
                  AND action.parameters->>'relationship_watermark' = run.relationship_watermark
                  AND action.parameters->>'revocation_watermark' = run.revocation_watermark
                  AND action.parameters->>'assignment_digest' = NEW.assignment_digest
                  AND action.parameters->>'resource_policy_digest' = NEW.resource_policy_digest
                  AND action.parameters->'human_grants' = NEW.human_grants
                  AND action.parameters->'employee_capabilities' = NEW.employee_capabilities
                  AND action.parameters->'resource_policy_scopes' = NEW.resource_policy_scopes
                  AND action.parameters->'plan_scopes' = NEW.plan_scopes
                  AND action.parameters->'run_scopes' = run.scopes
                  AND (action.parameters->>'budget')::numeric = NEW.budget
                  AND (action.parameters->>'run_deadline')::timestamptz = run.deadline
                  AND (action.parameters->>'expires_at')::timestamptz = NEW.expires_at
            ) THEN
                RAISE EXCEPTION 'EmployeeAssemblyPlan requires current immutable version and approval dependencies';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = pg_catalog, public;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.validate_approval_dependencies()
        RETURNS trigger AS $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM public.action_plans AS action
                JOIN public.employee_runs AS run
                  ON run.tenant_id = action.tenant_id AND run.id = action.run_id
                WHERE action.tenant_id = NEW.tenant_id
                  AND action.digest = NEW.action_plan_digest
                  AND action.parameter_digest = NEW.parameter_digest
                  AND action.evidence_digest = NEW.evidence_digest
                  AND action.data_snapshot_digest = NEW.data_snapshot_digest
                  AND run.model_policy_digest = NEW.policy_version_digest
                  AND run.human_subject_id = NEW.approved_by
                  AND action.expires_at >= NEW.expires_at
                  AND NEW.expires_at > timezone('utc', now())
            ) THEN
                RAISE EXCEPTION 'Approval dependencies must exactly match its ActionPlan and Run';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = pg_catalog, public;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.validate_host_session_authority()
        RETURNS trigger AS $$
        BEGIN
            IF TG_OP = 'UPDATE'
               AND current_setting('role', true) = 'metaplatform_runtime_maintenance'
               AND OLD.state = 'ACTIVE' AND NEW.state = 'REVOKED'
               AND NEW.state_version = OLD.state_version + 1
               AND OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL
               AND (
                    to_jsonb(NEW) - ARRAY[
                        'state', 'state_version', 'revoked_at', 'revoke_idempotency_key',
                        'updated_at', 'updated_by', 'audit_event_id', 'outbox_event_id'
                    ]
                    IS NOT DISTINCT FROM
                    to_jsonb(OLD) - ARRAY[
                        'state', 'state_version', 'revoked_at', 'revoke_idempotency_key',
                        'updated_at', 'updated_by', 'audit_event_id', 'outbox_event_id'
                    ]
               ) THEN
                RETURN NEW;
            END IF;
            IF public.runtime_current_principal() IS NULL
               OR public.runtime_current_principal() <> NEW.human_subject_id THEN
                RAISE EXCEPTION 'host session current principal must match its immutable human subject';
            END IF;
            IF TG_OP = 'UPDATE' AND (
                OLD.tenant_id <> NEW.tenant_id
                OR OLD.id <> NEW.id
                OR OLD.business_session_id <> NEW.business_session_id
                OR OLD.human_subject_id <> NEW.human_subject_id
                OR OLD.employee_subject_id <> NEW.employee_subject_id
                OR OLD.authorization_digest <> NEW.authorization_digest
                OR OLD.policy_watermark <> NEW.policy_watermark
                OR OLD.relationship_watermark <> NEW.relationship_watermark
                OR OLD.revocation_watermark <> NEW.revocation_watermark
                OR OLD.host <> NEW.host
                OR OLD.host_version <> NEW.host_version
                OR OLD.connector_instance_id <> NEW.connector_instance_id
                OR OLD.opened_at <> NEW.opened_at
                OR OLD.created_by <> NEW.created_by
            ) THEN
                RAISE EXCEPTION 'host session immutable creator and subject authority cannot change';
            END IF;
            IF NOT EXISTS (
                SELECT 1 FROM public.business_sessions AS session
                JOIN public.employee_instances AS instance
                  ON instance.tenant_id = session.tenant_id
                 AND instance.employee_subject_id = NEW.employee_subject_id
                 AND instance.state = 'ACTIVE'
                JOIN public.employee_assignments AS assignment
                  ON assignment.tenant_id = instance.tenant_id
                 AND assignment.employee_instance_id = instance.id
                 AND assignment.human_subject_id = NEW.human_subject_id
                 AND assignment.state = 'ACTIVE'
                WHERE session.tenant_id = NEW.tenant_id
                  AND session.id = NEW.business_session_id
                  AND session.state = 'OPEN'
                  AND session.created_by_human_id = NEW.human_subject_id
                  AND session.user_context_projection_digest = assignment.user_context_projection_digest
                  AND session.authorization_digest = NEW.authorization_digest
                  AND session.policy_watermark = NEW.policy_watermark
                  AND session.relationship_watermark = NEW.relationship_watermark
                  AND session.revocation_watermark = NEW.revocation_watermark
                  AND assignment.authorization_digest = NEW.authorization_digest
                  AND assignment.policy_watermark = NEW.policy_watermark
                  AND assignment.relationship_watermark = NEW.relationship_watermark
                  AND assignment.revocation_watermark = NEW.revocation_watermark
                  AND (assignment.expires_at IS NULL
                       OR assignment.expires_at > timezone('utc', now()))
                  AND public.runtime_assignment_authority_current(assignment.id)
            ) THEN
                RAISE EXCEPTION 'HostSession authority must match its owning BusinessSession and assignment';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = pg_catalog, public;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.validate_checkpoint_authority()
        RETURNS trigger AS $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM public.employee_runs AS run
                JOIN public.business_sessions AS session
                  ON session.tenant_id = run.tenant_id
                 AND session.id = run.business_session_id
                JOIN public.execution_leases AS lease
                  ON lease.tenant_id = run.tenant_id
                 AND lease.run_id = run.id
                 AND lease.id = NEW.execution_lease_id
                 AND lease.host_session_id = NEW.host_session_id
                 AND lease.epoch = NEW.lease_epoch
                JOIN public.host_sessions AS host
                  ON host.tenant_id = lease.tenant_id AND host.id = lease.host_session_id
                JOIN public.employee_assignments AS assignment
                  ON assignment.tenant_id = run.tenant_id
                 AND assignment.id = run.assignment_id
                 AND assignment.digest = run.assignment_digest
                JOIN public.employee_policy_bindings AS binding
                  ON binding.tenant_id = run.tenant_id
                 AND binding.employee_instance_id = run.employee_instance_id
                 AND binding.assignment_id = assignment.id
                 AND binding.assignment_digest = assignment.digest
                 AND binding.policy_version_digest = run.model_policy_digest
                WHERE run.tenant_id = NEW.tenant_id
                  AND run.id = NEW.run_id
                  AND run.human_subject_id = public.runtime_current_principal()
                  AND run.state NOT IN ('FAILED', 'SUCCEEDED', 'CANCELLED')
                  AND run.deadline > CURRENT_TIMESTAMP
                  AND run.lease_epoch = NEW.lease_epoch
                  AND run.employee_version_digest = NEW.employee_version_digest
                  AND run.authorization_digest = NEW.authorization_digest
                  AND session.state = 'OPEN'
                  AND session.created_by_human_id = run.human_subject_id
                  AND session.user_context_projection_digest = assignment.user_context_projection_digest
                  AND session.authorization_digest = run.authorization_digest
                  AND session.policy_watermark = run.policy_watermark
                  AND session.relationship_watermark = run.relationship_watermark
                  AND session.revocation_watermark = run.revocation_watermark
                  AND lease.revoked_at IS NULL AND lease.expires_at > CURRENT_TIMESTAMP
                  AND host.state = 'ACTIVE' AND host.revoked_at IS NULL
                  AND host.expires_at > CURRENT_TIMESTAMP
                  AND host.human_subject_id = run.human_subject_id
                  AND host.employee_subject_id = run.employee_subject_id
                  AND host.authorization_digest = run.authorization_digest
                  AND host.policy_watermark = run.policy_watermark
                  AND host.relationship_watermark = run.relationship_watermark
                  AND host.revocation_watermark = run.revocation_watermark
                  AND public.runtime_assignment_authority_current(assignment.id)
                  AND public.runtime_policy_binding_authority_current(binding.id)
            ) THEN
                RAISE EXCEPTION 'checkpoint requires current Run, Lease, HostSession, assignment, and policy';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = pg_catalog, public;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.validate_host_capability_authority()
        RETURNS trigger AS $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM public.host_sessions AS host
                JOIN public.business_sessions AS session
                  ON session.tenant_id = host.tenant_id
                 AND session.id = host.business_session_id
                JOIN public.employee_instances AS instance
                  ON instance.tenant_id = host.tenant_id
                 AND instance.employee_subject_id = host.employee_subject_id
                 AND instance.state = 'ACTIVE'
                JOIN public.employee_assignments AS assignment
                  ON assignment.tenant_id = instance.tenant_id
                 AND assignment.employee_instance_id = instance.id
                 AND assignment.human_subject_id = host.human_subject_id
                JOIN public.employee_policy_bindings AS binding
                  ON binding.tenant_id = instance.tenant_id
                 AND binding.employee_instance_id = instance.id
                 AND binding.assignment_id = assignment.id
                 AND binding.assignment_digest = assignment.digest
                WHERE host.tenant_id = NEW.tenant_id
                  AND host.id = NEW.host_session_id
                  AND host.connector_instance_id = NEW.connector_instance_id
                  AND host.host = NEW.host
                  AND host.host_version = NEW.host_version
                  AND host.human_subject_id = public.runtime_current_principal()
                  AND session.state = 'OPEN'
                  AND session.created_by_human_id = host.human_subject_id
                  AND session.user_context_projection_digest = assignment.user_context_projection_digest
                  AND session.authorization_digest = host.authorization_digest
                  AND session.policy_watermark = host.policy_watermark
                  AND session.relationship_watermark = host.relationship_watermark
                  AND session.revocation_watermark = host.revocation_watermark
                  AND host.state = 'ACTIVE' AND host.revoked_at IS NULL
                  AND host.expires_at > CURRENT_TIMESTAMP
                  AND public.runtime_assignment_authority_current(assignment.id)
                  AND public.runtime_policy_binding_authority_current(binding.id)
            ) THEN
                RAISE EXCEPTION 'HostCapabilityContract requires exact current HostSession authority';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = pg_catalog, public;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.validate_execution_lease_authority()
        RETURNS trigger AS $$
        BEGIN
            IF TG_OP = 'UPDATE'
               AND current_setting('role', true) = 'metaplatform_runtime_maintenance'
               AND OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL
               AND (
                    to_jsonb(NEW) - ARRAY[
                        'revoked_at', 'updated_at', 'updated_by', 'audit_event_id', 'outbox_event_id'
                    ]
                    IS NOT DISTINCT FROM
                    to_jsonb(OLD) - ARRAY[
                        'revoked_at', 'updated_at', 'updated_by', 'audit_event_id', 'outbox_event_id'
                    ]
               ) THEN
                RETURN NEW;
            END IF;
            IF NOT EXISTS (
                SELECT 1 FROM public.employee_runs AS run
                JOIN public.business_sessions AS session
                  ON session.tenant_id = run.tenant_id
                 AND session.id = run.business_session_id
                JOIN public.host_sessions AS host
                  ON host.tenant_id = run.tenant_id
                 AND host.id = NEW.host_session_id
                 AND host.business_session_id = run.business_session_id
                JOIN public.employee_assignments AS assignment
                  ON assignment.tenant_id = run.tenant_id
                 AND assignment.id = run.assignment_id
                 AND assignment.digest = run.assignment_digest
                WHERE run.tenant_id = NEW.tenant_id
                  AND run.id = NEW.run_id
                  AND run.human_subject_id = host.human_subject_id
                  AND run.employee_subject_id = host.employee_subject_id
                  AND run.authorization_digest = host.authorization_digest
                  AND run.policy_watermark = host.policy_watermark
                  AND run.relationship_watermark = host.relationship_watermark
                  AND run.revocation_watermark = host.revocation_watermark
                  AND session.state = 'OPEN'
                  AND session.created_by_human_id = run.human_subject_id
                  AND session.user_context_projection_digest = assignment.user_context_projection_digest
                  AND session.authorization_digest = run.authorization_digest
                  AND session.policy_watermark = run.policy_watermark
                  AND session.relationship_watermark = run.relationship_watermark
                  AND session.revocation_watermark = run.revocation_watermark
                  AND public.runtime_assignment_authority_current(assignment.id)
                  AND NEW.created_by = run.human_subject_id
                  AND host.state = 'ACTIVE' AND host.revoked_at IS NULL
                  AND host.expires_at > timezone('utc', now())
            ) THEN
                RAISE EXCEPTION 'ExecutionLease authority must match its Run and HostSession';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = pg_catalog, public;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.runtime_canonical_json(input_value jsonb)
        RETURNS text AS $$
        DECLARE canonical text;
        DECLARE entry record;
        DECLARE item jsonb;
        DECLARE separator text := '';
        BEGIN
            CASE jsonb_typeof(input_value)
                WHEN 'object' THEN
                    canonical := '{';
                    FOR entry IN
                        SELECT key, value FROM jsonb_each(input_value) ORDER BY key
                    LOOP
                        canonical := canonical || separator || to_json(entry.key)::text
                                     || chr(58)
                                     || public.runtime_canonical_json(entry.value);
                        separator := ',';
                    END LOOP;
                    RETURN canonical || '}';
                WHEN 'array' THEN
                    canonical := '[';
                    FOR item IN SELECT value FROM jsonb_array_elements(input_value)
                    LOOP
                        canonical := canonical || separator
                                     || public.runtime_canonical_json(item);
                        separator := ',';
                    END LOOP;
                    RETURN canonical || ']';
                ELSE
                    RETURN input_value::text;
            END CASE;
        END;
        $$ LANGUAGE plpgsql IMMUTABLE STRICT
        SET search_path = pg_catalog, public;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.runtime_canonical_timestamp(input_value timestamptz)
        RETURNS text AS $$
            SELECT to_char(input_value AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS')
                   || CASE
                        WHEN mod(extract(microseconds FROM input_value)::bigint, 1000000) = 0
                            THEN ''
                        ELSE '.' || lpad(
                            mod(extract(microseconds FROM input_value)::bigint, 1000000)::text,
                            6,
                            '0'
                        )
                      END
                   || 'Z'
        $$ LANGUAGE sql IMMUTABLE STRICT
        SET search_path = pg_catalog, public;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.runtime_content_digest(
            object_type text,
            schema_version text,
            payload jsonb
        ) RETURNS text AS $$
            SELECT encode(
                public.digest(
                    convert_to(
                        'metaplatform' || chr(58) || object_type || chr(58) || schema_version,
                        'UTF8'
                    )
                    || decode('00', 'hex')
                    || convert_to(public.runtime_canonical_json(payload), 'UTF8'),
                    'sha256'
                ),
                'hex'
            )
        $$ LANGUAGE sql IMMUTABLE STRICT
        SET search_path = pg_catalog, public;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.runtime_execution_receipt_digest(
            receipt_id uuid,
            tenant_id uuid,
            action_plan_digest text,
            approval_digest text,
            idempotency_key text,
            status text,
            effect_reference text,
            occurred_at timestamptz
        ) RETURNS text AS $$
            SELECT public.runtime_content_digest(
                'execution-receipt',
                '1.0',
                jsonb_build_object(
                    'kind', 'EXECUTION_RECEIPT',
                    'tenant_id', tenant_id::text,
                    'receipt_id', receipt_id::text,
                    'action_plan_digest', action_plan_digest,
                    'approval_digest', approval_digest,
                    'idempotency_key', idempotency_key,
                    'status', status,
                    'effect_reference', effect_reference,
                    'occurred_at', public.runtime_canonical_timestamp(occurred_at)
                )
            )
        $$ LANGUAGE sql IMMUTABLE
        SET search_path = pg_catalog, public;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.runtime_executor_outcome_digest(
            issuer text,
            audience text,
            reservation_id uuid,
            reservation_digest text,
            tenant_id uuid,
            run_id uuid,
            lease_id uuid,
            host_session_id uuid,
            lease_epoch bigint,
            executor_id uuid,
            status text,
            effect_reference text,
            occurred_at timestamptz
        ) RETURNS text AS $$
            SELECT public.runtime_content_digest(
                'executor-outcome',
                '1.0',
                jsonb_build_object(
                    'issuer', issuer,
                    'audience', audience,
                    'reservation_id', reservation_id::text,
                    'reservation_digest', reservation_digest,
                    'tenant_id', tenant_id::text,
                    'run_id', run_id::text,
                    'lease_id', lease_id::text,
                    'host_session_id', host_session_id::text,
                    'lease_epoch', lease_epoch,
                    'executor_id', executor_id::text,
                    'status', status,
                    'effect_reference', effect_reference,
                    'occurred_at', public.runtime_canonical_timestamp(occurred_at)
                )
            )
        $$ LANGUAGE sql IMMUTABLE STRICT
        SET search_path = pg_catalog, public;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.runtime_assembly_receipt_digest(
            receipt_kind text,
            receipt_id uuid,
            tenant_id uuid,
            run_id uuid,
            assembly_plan_id uuid,
            employee_instance_id uuid,
            employee_version_digest text,
            capability_catalog_digest text,
            knowledge_snapshot_digest text,
            model_policy_digest text,
            memory_policy_digest text,
            authorization_digest text,
            approval_digest text,
            created_at timestamptz,
            expires_at timestamptz
        ) RETURNS text AS $$
            SELECT public.runtime_content_digest(
                'employee-assembly-receipt',
                '1.1',
                jsonb_build_object(
                    'kind', 'ASSEMBLY_RECEIPT',
                    'receipt_kind', receipt_kind,
                    'id', receipt_id::text,
                    'tenant_id', tenant_id::text,
                    'run_id', run_id::text,
                    'assembly_plan_id', assembly_plan_id::text,
                    'employee_instance_id', employee_instance_id::text,
                    'employee_version_digest', employee_version_digest,
                    'capability_catalog_digest', capability_catalog_digest,
                    'knowledge_snapshot_digest', knowledge_snapshot_digest,
                    'model_policy_digest', model_policy_digest,
                    'memory_policy_digest', memory_policy_digest,
                    'authorization_digest', authorization_digest,
                    'approval_digest', approval_digest,
                    'created_at', public.runtime_canonical_timestamp(created_at),
                    'expires_at', public.runtime_canonical_timestamp(expires_at)
                )
            )
        $$ LANGUAGE sql IMMUTABLE STRICT
        SET search_path = pg_catalog, public;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.validate_assembly_receipt_digest()
        RETURNS trigger AS $$
        DECLARE expected_digest text;
        BEGIN
            expected_digest := public.runtime_assembly_receipt_digest(
                NEW.receipt_kind,
                NEW.id,
                NEW.tenant_id,
                NEW.run_id,
                NEW.assembly_plan_id,
                NEW.employee_instance_id,
                NEW.employee_version_digest,
                NEW.capability_catalog_digest,
                NEW.knowledge_snapshot_digest,
                NEW.model_policy_digest,
                NEW.memory_policy_digest,
                NEW.authorization_digest,
                NEW.approval_digest,
                NEW.created_at,
                NEW.expires_at
            );
            IF NEW.digest IS DISTINCT FROM expected_digest
               OR NEW.fact_digest IS DISTINCT FROM expected_digest THEN
                RAISE EXCEPTION 'AssemblyReceipt digest does not match canonical content';
            END IF;
            IF NEW.receipt_kind = 'ASSEMBLED' AND NEW.expires_at <= NEW.created_at THEN
                RAISE EXCEPTION 'ASSEMBLED AssemblyReceipt requires unexpired authority';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = pg_catalog, public;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.validate_execution_receipt_authority()
        RETURNS trigger AS $$
        DECLARE expected_digest text;
        BEGIN
            expected_digest := public.runtime_execution_receipt_digest(
                NEW.id,
                NEW.tenant_id,
                NEW.action_plan_digest,
                NEW.approval_digest,
                NEW.idempotency_key,
                NEW.status,
                NEW.effect_reference,
                NEW.occurred_at
            );
            IF NEW.digest IS DISTINCT FROM expected_digest
               OR NEW.fact_digest IS DISTINCT FROM expected_digest THEN
                RAISE EXCEPTION 'ExecutionReceipt digest does not match canonical content';
            END IF;
            IF NOT EXISTS (
                SELECT 1 FROM public.side_effect_ledger AS ledger
                JOIN public.employee_runs AS run
                  ON run.tenant_id = ledger.tenant_id AND run.id = ledger.run_id
                JOIN public.execution_leases AS lease
                  ON lease.tenant_id = run.tenant_id
                 AND lease.run_id = run.id
                 AND lease.id = ledger.execution_lease_id
                 AND lease.host_session_id = ledger.host_session_id
                 AND lease.epoch = ledger.lease_epoch
                WHERE ledger.tenant_id = NEW.tenant_id
                  AND ledger.action_plan_digest = NEW.action_plan_digest
                  AND ledger.approval_digest = NEW.approval_digest
                  AND ledger.idempotency_key = NEW.idempotency_key
                  AND ledger.state = 'OUTCOME_RECORDED'
                  AND ledger.execution_receipt_digest IS NULL
                  AND run.lease_epoch = ledger.lease_epoch
                  AND run.human_subject_id = NEW.created_by
                  AND lease.revoked_at IS NULL
                  AND lease.expires_at > timezone('utc', now())
                  AND ledger.reservation_expires_at > timezone('utc', now())
                  AND run.state NOT IN ('FAILED', 'SUCCEEDED', 'CANCELLED')
                  AND run.deadline > timezone('utc', now())
                  AND NEW.status = ledger.outcome_status
                  AND NEW.effect_reference = ledger.effect_reference
                  AND NEW.occurred_at = ledger.outcome_occurred_at
            ) THEN
                RAISE EXCEPTION 'ExecutionReceipt requires an authenticated recorded outcome';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = pg_catalog, public;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.validate_side_effect_ledger()
        RETURNS trigger AS $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM public.employee_runs AS run
                JOIN public.business_sessions AS session
                  ON session.tenant_id = run.tenant_id
                 AND session.id = run.business_session_id
                JOIN public.execution_leases AS lease
                  ON lease.tenant_id = run.tenant_id
                 AND lease.run_id = run.id
                 AND lease.id = NEW.execution_lease_id
                 AND lease.host_session_id = NEW.host_session_id
                 AND lease.epoch = NEW.lease_epoch
                JOIN public.host_sessions AS host
                  ON host.tenant_id = lease.tenant_id
                 AND host.id = lease.host_session_id
                JOIN public.employee_assignments AS assignment
                  ON assignment.tenant_id = run.tenant_id
                 AND assignment.id = run.assignment_id
                 AND assignment.digest = run.assignment_digest
                JOIN public.action_plans AS action
                  ON action.tenant_id = run.tenant_id
                 AND action.run_id = run.id AND action.digest = NEW.action_plan_digest
                JOIN public.approval_records AS approval
                  ON approval.tenant_id = run.tenant_id
                 AND approval.digest = NEW.approval_digest
                 AND approval.action_plan_digest = action.digest
                 AND approval.parameter_digest = action.parameter_digest
                 AND approval.evidence_digest = action.evidence_digest
                 AND approval.data_snapshot_digest = action.data_snapshot_digest
                 AND approval.policy_version_digest = run.model_policy_digest
                LEFT JOIN public.execution_receipts AS receipt
                  ON receipt.tenant_id = run.tenant_id
                 AND receipt.digest = NEW.execution_receipt_digest
                WHERE run.tenant_id = NEW.tenant_id
                  AND run.id = NEW.run_id
                  AND run.lease_epoch = NEW.lease_epoch
                  AND run.human_subject_id = NEW.created_by
                  AND run.human_subject_id = public.runtime_current_principal()
                  AND session.state = 'OPEN'
                  AND session.created_by_human_id = run.human_subject_id
                  AND session.user_context_projection_digest = assignment.user_context_projection_digest
                  AND session.authorization_digest = run.authorization_digest
                  AND session.policy_watermark = run.policy_watermark
                  AND session.relationship_watermark = run.relationship_watermark
                  AND session.revocation_watermark = run.revocation_watermark
                  AND run.state NOT IN ('FAILED', 'SUCCEEDED', 'CANCELLED')
                  AND run.deadline > timezone('utc', now())
                  AND lease.revoked_at IS NULL
                  AND lease.expires_at > timezone('utc', now())
                  AND lease.issued_at <= NEW.reserved_at
                  AND host.state = 'ACTIVE'
                  AND host.revoked_at IS NULL
                  AND host.expires_at > timezone('utc', now())
                  AND host.human_subject_id = run.human_subject_id
                  AND host.employee_subject_id = run.employee_subject_id
                  AND host.authorization_digest = run.authorization_digest
                  AND host.policy_watermark = run.policy_watermark
                  AND host.relationship_watermark = run.relationship_watermark
                  AND host.revocation_watermark = run.revocation_watermark
                  AND public.runtime_assignment_authority_current(run.assignment_id)
                  AND EXISTS (
                        SELECT 1 FROM public.employee_policy_bindings AS binding
                        WHERE binding.tenant_id = run.tenant_id
                          AND binding.employee_instance_id = run.employee_instance_id
                          AND binding.assignment_id = run.assignment_id
                          AND binding.assignment_digest = run.assignment_digest
                          AND binding.policy_version_digest = run.model_policy_digest
                          AND public.runtime_policy_binding_authority_current(binding.id)
                  )
                  AND approval.approved_by = run.human_subject_id
                  AND approval.expires_at > timezone('utc', now())
                  AND action.expires_at > timezone('utc', now())
                  AND (
                    (NEW.state = 'RESERVED'
                     AND NEW.execution_receipt_digest IS NULL
                     AND NEW.executor_outcome_digest IS NULL)
                    OR
                    (NEW.state = 'OUTCOME_RECORDED'
                     AND NEW.execution_receipt_digest IS NULL
                     AND NEW.executor_outcome_digest IS NOT NULL
                     AND NEW.executor_id = host.connector_instance_id
                     AND NEW.outcome_issuer IS NOT NULL
                     AND NEW.outcome_audience IS NOT NULL)
                    OR
                    (NEW.state IN ('SUCCEEDED', 'FAILED', 'INDETERMINATE', 'COMPENSATED')
                     AND receipt.action_plan_digest = action.digest
                     AND receipt.approval_digest = approval.digest
                     AND receipt.status = NEW.state)
                  )
            ) THEN
                RAISE EXCEPTION 'side effect transition requires a current Lease and exact action/approval/receipt';
            END IF;
            IF TG_OP = 'INSERT' AND NEW.state <> 'RESERVED' THEN
                RAISE EXCEPTION 'side effect must begin with a fenced reservation';
            END IF;
            IF TG_OP = 'UPDATE' AND NOT (
                (OLD.state = 'RESERVED' AND NEW.state = 'OUTCOME_RECORDED'
                 AND NEW.state_version = OLD.state_version + 1
                 AND current_setting('role', true) = 'metaplatform_runtime_executor')
                OR
                (OLD.state = 'OUTCOME_RECORDED'
                 AND NEW.state = NEW.outcome_status
                 AND NEW.state_version = OLD.state_version + 1
                 AND current_setting('role', true) = 'metaplatform_runtime_app')
            ) THEN
                RAISE EXCEPTION 'side effect phase transition is invalid';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = pg_catalog, public;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.runtime_record_executor_outcome(
            requested_reservation_id uuid,
            requested_reservation_digest text,
            requested_tenant_id uuid,
            requested_run_id uuid,
            requested_lease_id uuid,
            requested_host_session_id uuid,
            requested_lease_epoch bigint,
            requested_status text,
            requested_effect_reference text,
            requested_occurred_at timestamptz,
            requested_outcome_digest text
        ) RETURNS jsonb AS $$
        DECLARE authority record;
        DECLARE existing public.side_effect_ledger%ROWTYPE;
        DECLARE result jsonb;
        DECLARE authenticated_executor_id uuid;
        DECLARE executor_hex text;
        DECLARE trusted_issuer text;
        DECLARE trusted_audience text;
        DECLARE expected_outcome_digest text;
        DECLARE login_is_constrained boolean;
        BEGIN
            IF current_setting('role', true) <> 'metaplatform_runtime_executor' THEN
                RAISE EXCEPTION 'executor outcome requires the authenticated executor database role';
            END IF;
            executor_hex := substring(
                session_user FROM '^metaplatform_executor_([0-9a-f]{32})$'
            );
            SELECT role.rolcanlogin
                   AND NOT role.rolsuper
                   AND NOT role.rolinherit
                   AND NOT role.rolcreatedb
                   AND NOT role.rolcreaterole
                   AND NOT role.rolreplication
                   AND NOT role.rolbypassrls
                   AND EXISTS (
                        SELECT 1
                          FROM pg_auth_members AS membership
                          JOIN pg_roles AS granted_role
                            ON granted_role.oid = membership.roleid
                         WHERE membership.member = role.oid
                           AND granted_role.rolname = 'metaplatform_runtime_executor'
                   )
                   AND NOT EXISTS (
                        SELECT 1
                          FROM pg_auth_members AS membership
                          JOIN pg_roles AS granted_role
                            ON granted_role.oid = membership.roleid
                         WHERE membership.member = role.oid
                           AND granted_role.rolname <> 'metaplatform_runtime_executor'
                   )
              INTO login_is_constrained
              FROM pg_roles AS role
             WHERE role.rolname = session_user;
            IF executor_hex IS NULL OR NOT COALESCE(login_is_constrained, false) THEN
                RAISE EXCEPTION 'executor outcome requires a constrained dedicated executor login';
            END IF;
            authenticated_executor_id := (
                substr(executor_hex, 1, 8) || '-' ||
                substr(executor_hex, 9, 4) || '-' ||
                substr(executor_hex, 13, 4) || '-' ||
                substr(executor_hex, 17, 4) || '-' ||
                substr(executor_hex, 21, 12)
            )::uuid;
            SELECT ledger.*, run.human_subject_id
              INTO authority
              FROM public.side_effect_ledger AS ledger
              JOIN public.employee_runs AS run
                ON run.tenant_id = ledger.tenant_id AND run.id = ledger.run_id
              JOIN public.host_sessions AS host
                ON host.tenant_id = ledger.tenant_id AND host.id = ledger.host_session_id
             WHERE ledger.id = requested_reservation_id
               AND host.connector_instance_id = authenticated_executor_id
             FOR UPDATE OF ledger;
            IF NOT FOUND THEN
                RAISE EXCEPTION 'dedicated executor login does not own HostSession';
            END IF;
            IF authority.tenant_id <> requested_tenant_id THEN
                RAISE EXCEPTION 'executor reservation is unavailable';
            END IF;
            PERFORM set_config('app.tenant_id', authority.tenant_id::text, true);
            PERFORM set_config('app.principal_id', authority.human_subject_id::text, true);
            PERFORM set_config('app.correlation_id', gen_random_uuid()::text, true);
            SELECT policy.payload->>'executor_outcome_issuer',
                   policy.payload->>'executor_outcome_audience'
              INTO trusted_issuer, trusted_audience
              FROM public.side_effect_ledger AS ledger
              JOIN public.employee_runs AS run
                ON run.tenant_id = ledger.tenant_id AND run.id = ledger.run_id
              JOIN public.employee_assignments AS assignment
                ON assignment.tenant_id = run.tenant_id AND assignment.id = run.assignment_id
               AND assignment.digest = run.assignment_digest
              JOIN public.employee_policy_bindings AS binding
                ON binding.tenant_id = run.tenant_id
               AND binding.employee_instance_id = run.employee_instance_id
               AND binding.assignment_id = assignment.id
               AND binding.assignment_digest = assignment.digest
               AND binding.policy_version_digest = run.model_policy_digest
              JOIN public.policy_versions AS policy
                ON policy.tenant_id = binding.tenant_id
               AND policy.id = binding.policy_fact_id
               AND policy.digest = binding.policy_fact_digest
               AND policy.status = 'PUBLISHED'
             WHERE ledger.tenant_id = authority.tenant_id
               AND ledger.id = requested_reservation_id;
            IF trusted_issuer IS NULL OR trusted_issuer = ''
               OR trusted_audience IS NULL OR trusted_audience = '' THEN
                RAISE EXCEPTION 'trusted executor outcome policy is unavailable';
            END IF;
            expected_outcome_digest := public.runtime_executor_outcome_digest(
                trusted_issuer,
                trusted_audience,
                requested_reservation_id,
                requested_reservation_digest,
                requested_tenant_id,
                requested_run_id,
                requested_lease_id,
                requested_host_session_id,
                requested_lease_epoch,
                authenticated_executor_id,
                requested_status,
                requested_effect_reference,
                requested_occurred_at
            );
            IF requested_outcome_digest IS DISTINCT FROM expected_outcome_digest THEN
                RAISE EXCEPTION 'executor outcome digest does not match canonical content';
            END IF;
            SELECT * INTO existing FROM public.side_effect_ledger
             WHERE tenant_id = requested_tenant_id AND id = requested_reservation_id;
            IF existing.state IN (
                'OUTCOME_RECORDED', 'SUCCEEDED', 'FAILED', 'INDETERMINATE', 'COMPENSATED'
            ) THEN
                IF existing.executor_outcome_digest = requested_outcome_digest
                   AND existing.executor_id = authenticated_executor_id
                   AND existing.outcome_status = requested_status
                   AND existing.effect_reference = requested_effect_reference
                   AND existing.outcome_occurred_at = requested_occurred_at
                   AND existing.outcome_issuer = trusted_issuer
                   AND existing.outcome_audience = trusted_audience THEN
                    SELECT to_jsonb(existing) INTO result;
                    RETURN result;
                END IF;
                RAISE EXCEPTION 'executor reservation already has a different outcome';
            END IF;
            IF requested_status NOT IN ('SUCCEEDED', 'FAILED', 'INDETERMINATE', 'COMPENSATED')
               OR requested_effect_reference IS NULL OR requested_effect_reference = ''
               OR NOT EXISTS (
                    SELECT 1
                      FROM public.side_effect_ledger AS ledger
                      JOIN public.employee_runs AS run
                        ON run.tenant_id = ledger.tenant_id AND run.id = ledger.run_id
                      JOIN public.business_sessions AS session
                        ON session.tenant_id = run.tenant_id AND session.id = run.business_session_id
                      JOIN public.execution_leases AS lease
                        ON lease.tenant_id = run.tenant_id AND lease.id = ledger.execution_lease_id
                       AND lease.run_id = run.id AND lease.host_session_id = ledger.host_session_id
                       AND lease.epoch = ledger.lease_epoch
                      JOIN public.host_sessions AS host
                        ON host.tenant_id = lease.tenant_id AND host.id = lease.host_session_id
                      JOIN public.employee_assignments AS assignment
                        ON assignment.tenant_id = run.tenant_id AND assignment.id = run.assignment_id
                       AND assignment.digest = run.assignment_digest
                      JOIN public.employee_policy_bindings AS binding
                        ON binding.tenant_id = run.tenant_id
                       AND binding.employee_instance_id = run.employee_instance_id
                       AND binding.assignment_id = assignment.id
                       AND binding.assignment_digest = assignment.digest
                       AND binding.policy_version_digest = run.model_policy_digest
                     WHERE ledger.tenant_id = requested_tenant_id
                       AND ledger.id = requested_reservation_id
                       AND ledger.state = 'RESERVED'
                       AND ledger.reservation_digest = requested_reservation_digest
                       AND ledger.run_id = requested_run_id
                       AND ledger.execution_lease_id = requested_lease_id
                       AND ledger.host_session_id = requested_host_session_id
                       AND ledger.lease_epoch = requested_lease_epoch
                       AND ledger.reserved_at <= requested_occurred_at
                       AND ledger.reservation_expires_at > clock_timestamp()
                       AND requested_occurred_at <= clock_timestamp() + interval '5 minutes'
                       AND run.lease_epoch = ledger.lease_epoch
                       AND run.state NOT IN ('FAILED', 'SUCCEEDED', 'CANCELLED')
                       AND run.deadline > clock_timestamp()
                       AND session.state = 'OPEN'
                       AND session.created_by_human_id = run.human_subject_id
                       AND session.user_context_projection_digest = assignment.user_context_projection_digest
                       AND session.authorization_digest = run.authorization_digest
                       AND session.policy_watermark = run.policy_watermark
                       AND session.relationship_watermark = run.relationship_watermark
                       AND session.revocation_watermark = run.revocation_watermark
                       AND lease.revoked_at IS NULL AND lease.expires_at > clock_timestamp()
                       AND host.connector_instance_id = authenticated_executor_id
                       AND host.state = 'ACTIVE' AND host.revoked_at IS NULL
                       AND host.expires_at > clock_timestamp()
                       AND host.human_subject_id = run.human_subject_id
                       AND host.employee_subject_id = run.employee_subject_id
                       AND host.authorization_digest = run.authorization_digest
                       AND host.policy_watermark = run.policy_watermark
                       AND host.relationship_watermark = run.relationship_watermark
                       AND host.revocation_watermark = run.revocation_watermark
                       AND public.runtime_assignment_authority_current(assignment.id)
                       AND public.runtime_policy_binding_authority_current(binding.id)
               ) THEN
                RAISE EXCEPTION 'executor outcome does not match current fenced authority';
            END IF;
            UPDATE public.side_effect_ledger
               SET state = 'OUTCOME_RECORDED', state_version = state_version + 1,
                   executor_outcome_digest = requested_outcome_digest,
                   executor_id = authenticated_executor_id,
                   outcome_issuer = trusted_issuer,
                   outcome_audience = trusted_audience,
                   outcome_status = requested_status,
                   effect_reference = requested_effect_reference,
                   outcome_occurred_at = requested_occurred_at,
                   updated_by = authority.human_subject_id
             WHERE tenant_id = requested_tenant_id AND id = requested_reservation_id
               AND state = 'RESERVED' AND state_version = 0;
            IF NOT FOUND THEN
                RAISE EXCEPTION 'executor outcome compare-and-swap failed';
            END IF;
            SELECT to_jsonb(ledger) INTO result FROM public.side_effect_ledger AS ledger
             WHERE ledger.tenant_id = requested_tenant_id AND ledger.id = requested_reservation_id;
            RETURN result;
        END;
        $$ LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = pg_catalog, public;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.runtime_complete_execution(
            requested_reservation_id uuid
        ) RETURNS jsonb AS $$
        DECLARE authority record;
        DECLARE result jsonb;
        DECLARE receipt_id uuid;
        DECLARE receipt_digest text;
        DECLARE completion_at timestamptz;
        BEGIN
            IF current_setting('role', true) <> 'metaplatform_runtime_app'
               OR NOT public.runtime_context_authorized() THEN
                RAISE EXCEPTION 'execution completion requires the authenticated runtime role';
            END IF;
            SELECT ledger.*, run.human_subject_id, assignment.user_context_projection_digest
              INTO authority
              FROM public.side_effect_ledger AS ledger
              JOIN public.employee_runs AS run
                ON run.tenant_id = ledger.tenant_id AND run.id = ledger.run_id
              JOIN public.employee_assignments AS assignment
                ON assignment.tenant_id = run.tenant_id AND assignment.id = run.assignment_id
               AND assignment.digest = run.assignment_digest
             WHERE ledger.tenant_id = public.runtime_current_tenant()
               AND ledger.id = requested_reservation_id
             FOR UPDATE OF ledger;
            IF NOT FOUND OR authority.human_subject_id <> public.runtime_current_principal() THEN
                RAISE EXCEPTION 'execution reservation is unavailable';
            END IF;
            IF authority.state IN ('SUCCEEDED', 'FAILED', 'INDETERMINATE', 'COMPENSATED') THEN
                SELECT to_jsonb(receipt) INTO result FROM public.execution_receipts AS receipt
                 WHERE receipt.tenant_id = authority.tenant_id
                   AND receipt.digest = authority.execution_receipt_digest;
                RETURN result;
            END IF;
            IF NOT EXISTS (
                    SELECT 1
                      FROM public.employee_runs AS run
                      JOIN public.business_sessions AS session
                        ON session.tenant_id = run.tenant_id AND session.id = run.business_session_id
                      JOIN public.execution_leases AS lease
                        ON lease.tenant_id = run.tenant_id AND lease.run_id = run.id
                       AND lease.id = authority.execution_lease_id
                       AND lease.host_session_id = authority.host_session_id
                       AND lease.epoch = authority.lease_epoch
                      JOIN public.host_sessions AS host
                        ON host.tenant_id = lease.tenant_id AND host.id = lease.host_session_id
                      JOIN public.employee_assignments AS assignment
                        ON assignment.tenant_id = run.tenant_id AND assignment.id = run.assignment_id
                       AND assignment.digest = run.assignment_digest
                      JOIN public.employee_policy_bindings AS binding
                        ON binding.tenant_id = run.tenant_id
                       AND binding.employee_instance_id = run.employee_instance_id
                       AND binding.assignment_id = assignment.id
                       AND binding.assignment_digest = assignment.digest
                       AND binding.policy_version_digest = run.model_policy_digest
                     WHERE run.tenant_id = authority.tenant_id AND run.id = authority.run_id
                       AND authority.state = 'OUTCOME_RECORDED'
                       AND authority.reservation_expires_at > clock_timestamp()
                       AND run.lease_epoch = authority.lease_epoch
                       AND run.state NOT IN ('FAILED', 'SUCCEEDED', 'CANCELLED')
                       AND run.deadline > clock_timestamp()
                       AND session.state = 'OPEN'
                       AND session.created_by_human_id = run.human_subject_id
                       AND session.user_context_projection_digest = assignment.user_context_projection_digest
                       AND session.authorization_digest = run.authorization_digest
                       AND session.policy_watermark = run.policy_watermark
                       AND session.relationship_watermark = run.relationship_watermark
                       AND session.revocation_watermark = run.revocation_watermark
                       AND lease.revoked_at IS NULL AND lease.expires_at > clock_timestamp()
                       AND host.state = 'ACTIVE' AND host.revoked_at IS NULL
                       AND host.expires_at > clock_timestamp()
                       AND host.human_subject_id = run.human_subject_id
                       AND host.employee_subject_id = run.employee_subject_id
                       AND host.authorization_digest = run.authorization_digest
                       AND host.policy_watermark = run.policy_watermark
                       AND host.relationship_watermark = run.relationship_watermark
                       AND host.revocation_watermark = run.revocation_watermark
                       AND public.runtime_assignment_authority_current(assignment.id)
                       AND public.runtime_policy_binding_authority_current(binding.id)
               ) THEN
                RAISE EXCEPTION 'execution completion authority is stale';
            END IF;
            receipt_id := gen_random_uuid();
            completion_at := clock_timestamp();
            receipt_digest := public.runtime_execution_receipt_digest(
                receipt_id,
                authority.tenant_id,
                authority.action_plan_digest,
                authority.approval_digest,
                authority.idempotency_key,
                authority.outcome_status,
                authority.effect_reference,
                authority.outcome_occurred_at
            );
            INSERT INTO public.execution_receipts
                (id, tenant_id, natural_key, digest, action_plan_digest, approval_digest,
                 status, effect_reference, occurred_at, idempotency_operation, idempotency_key,
                 fact_digest, created_at, created_by, updated_by)
            VALUES
                (receipt_id, authority.tenant_id, authority.idempotency_key,
                 receipt_digest, authority.action_plan_digest, authority.approval_digest,
                 authority.outcome_status, authority.effect_reference, authority.outcome_occurred_at,
                 'effect', authority.idempotency_key, receipt_digest,
                 completion_at, authority.human_subject_id, authority.human_subject_id);
            UPDATE public.side_effect_ledger
               SET state = outcome_status, state_version = state_version + 1,
                   execution_receipt_digest = receipt_digest,
                   updated_by = authority.human_subject_id
             WHERE tenant_id = authority.tenant_id AND id = requested_reservation_id
               AND state = 'OUTCOME_RECORDED' AND state_version = 1;
            IF NOT FOUND THEN
                RAISE EXCEPTION 'execution completion compare-and-swap failed';
            END IF;
            SELECT to_jsonb(receipt) INTO result FROM public.execution_receipts AS receipt
             WHERE receipt.tenant_id = authority.tenant_id AND receipt.id = receipt_id;
            RETURN result;
        END;
        $$ LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = pg_catalog, public;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.runtime_revoke_run_leases(
            requested_run_id uuid,
            requested_at timestamptz
        ) RETURNS integer AS $$
        DECLARE changed integer;
        BEGIN
            IF current_setting('role', true) <> 'metaplatform_runtime_app'
               OR NOT public.runtime_context_authorized()
               OR NOT EXISTS (
                    SELECT 1 FROM public.employee_runs AS run
                    JOIN public.business_sessions AS session
                      ON session.tenant_id = run.tenant_id AND session.id = run.business_session_id
                    JOIN public.employee_assignments AS assignment
                      ON assignment.tenant_id = run.tenant_id AND assignment.id = run.assignment_id
                     AND assignment.digest = run.assignment_digest
                    WHERE run.tenant_id = public.runtime_current_tenant()
                      AND run.id = requested_run_id
                      AND run.human_subject_id = public.runtime_current_principal()
                      AND session.state = 'OPEN'
                      AND session.created_by_human_id = run.human_subject_id
                      AND session.user_context_projection_digest = assignment.user_context_projection_digest
                      AND session.authorization_digest = run.authorization_digest
                      AND session.policy_watermark = run.policy_watermark
                      AND session.relationship_watermark = run.relationship_watermark
                      AND session.revocation_watermark = run.revocation_watermark
                      AND public.runtime_assignment_authority_current(assignment.id)
               ) THEN
                RAISE EXCEPTION 'lease revocation requires current Run authority';
            END IF;
            UPDATE public.execution_leases AS lease
               SET revoked_at = requested_at, updated_by = public.runtime_current_principal()
              FROM public.employee_runs AS run
             WHERE lease.tenant_id = public.runtime_current_tenant()
               AND lease.run_id = requested_run_id AND lease.revoked_at IS NULL
               AND run.tenant_id = lease.tenant_id AND run.id = lease.run_id
               AND run.human_subject_id = public.runtime_current_principal();
            GET DIAGNOSTICS changed = ROW_COUNT;
            RETURN changed;
        END;
        $$ LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = pg_catalog, public;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.runtime_revoke_host_session(
            requested_host_session_id uuid,
            requested_idempotency_key text
        ) RETURNS boolean AS $$
        DECLARE host_row public.host_sessions%ROWTYPE;
        DECLARE lease_row record;
        DECLARE terminal_at timestamptz := clock_timestamp();
        BEGIN
            IF current_setting('role', true) <> 'metaplatform_runtime_app'
               OR NOT public.runtime_context_authorized() THEN
                RAISE EXCEPTION 'host revocation requires the authenticated runtime role';
            END IF;
            SELECT * INTO host_row FROM public.host_sessions
             WHERE tenant_id = public.runtime_current_tenant()
               AND id = requested_host_session_id
               AND human_subject_id = public.runtime_current_principal()
             FOR UPDATE;
            IF NOT FOUND THEN
                RAISE EXCEPTION 'host revocation authority does not own HostSession';
            END IF;
            IF host_row.state = 'REVOKED' THEN
                IF host_row.revoke_idempotency_key = requested_idempotency_key THEN
                    RETURN true;
                END IF;
                RAISE EXCEPTION 'host session is already revoked';
            END IF;
            FOR lease_row IN
                SELECT run_id FROM public.execution_leases
                 WHERE tenant_id = host_row.tenant_id
                   AND host_session_id = host_row.id AND revoked_at IS NULL
                 FOR UPDATE
            LOOP
                UPDATE public.employee_runs SET lease_epoch = lease_epoch + 1,
                       updated_by = host_row.human_subject_id
                 WHERE tenant_id = host_row.tenant_id AND id = lease_row.run_id;
            END LOOP;
            UPDATE public.execution_leases SET revoked_at = terminal_at,
                   updated_by = host_row.human_subject_id
             WHERE tenant_id = host_row.tenant_id
               AND host_session_id = host_row.id AND revoked_at IS NULL;
            UPDATE public.host_sessions SET state = 'REVOKED',
                   state_version = state_version + 1, revoked_at = terminal_at,
                   revoke_idempotency_key = requested_idempotency_key,
                   updated_by = host_row.human_subject_id
             WHERE tenant_id = host_row.tenant_id AND id = host_row.id AND state = 'ACTIVE';
            IF NOT FOUND THEN
                RAISE EXCEPTION 'host session is absent or already revoked';
            END IF;
            RETURN true;
        END;
        $$ LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = pg_catalog, public;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.runtime_run_scope_authority_current(
            requested_run_id uuid
        ) RETURNS boolean AS $$
            SELECT public.runtime_context_authorized()
               AND EXISTS (
                    SELECT 1
                      FROM public.employee_runs AS run
                      JOIN public.business_sessions AS session
                        ON session.tenant_id = run.tenant_id
                       AND session.id = run.business_session_id
                      JOIN public.employee_assignments AS assignment
                        ON assignment.tenant_id = run.tenant_id
                       AND assignment.id = run.assignment_id
                       AND assignment.digest = run.assignment_digest
                      JOIN public.employee_policy_bindings AS binding
                        ON binding.tenant_id = run.tenant_id
                       AND binding.employee_instance_id = run.employee_instance_id
                       AND binding.assignment_id = assignment.id
                       AND binding.assignment_digest = assignment.digest
                       AND binding.policy_version_digest = run.model_policy_digest
                      JOIN public.platform_subjects AS human_subject
                        ON human_subject.tenant_id = run.tenant_id
                       AND human_subject.subject_id = run.human_subject_id
                       AND human_subject.subject_type = 'human'
                       AND human_subject.is_enabled = true
                      JOIN public.platform_subjects AS employee_subject
                        ON employee_subject.tenant_id = run.tenant_id
                       AND employee_subject.subject_id = run.employee_subject_id
                       AND employee_subject.subject_type = 'employee'
                       AND employee_subject.is_enabled = true
                     WHERE run.tenant_id = public.runtime_current_tenant()
                       AND run.id = requested_run_id
                       AND run.human_subject_id = public.runtime_current_principal()
                       AND run.state NOT IN ('FAILED', 'SUCCEEDED', 'CANCELLED')
                       AND run.deadline > clock_timestamp()
                       AND session.state = 'OPEN'
                       AND session.created_by_human_id = run.human_subject_id
                       AND session.user_context_projection_digest = assignment.user_context_projection_digest
                       AND session.authorization_digest = run.authorization_digest
                       AND session.policy_watermark = run.policy_watermark
                       AND session.relationship_watermark = run.relationship_watermark
                       AND session.revocation_watermark = run.revocation_watermark
                       AND public.runtime_assignment_authority_current(assignment.id)
                       AND public.runtime_policy_binding_authority_current(binding.id)
               )
        $$ LANGUAGE sql STABLE SECURITY DEFINER
        SET search_path = pg_catalog, public;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.runtime_execution_authority_current(
            requested_run_id uuid
        ) RETURNS boolean AS $$
            SELECT public.runtime_run_scope_authority_current(requested_run_id)
               AND EXISTS (
                    SELECT 1
                      FROM public.employee_runs AS run
                      JOIN public.execution_leases AS lease
                        ON lease.tenant_id = run.tenant_id
                       AND lease.run_id = run.id
                       AND lease.epoch = run.lease_epoch
                      JOIN public.host_sessions AS host
                        ON host.tenant_id = lease.tenant_id
                       AND host.id = lease.host_session_id
                       AND host.business_session_id = run.business_session_id
                     WHERE run.tenant_id = public.runtime_current_tenant()
                       AND run.id = requested_run_id
                       AND lease.revoked_at IS NULL
                       AND lease.expires_at > clock_timestamp()
                       AND host.state = 'ACTIVE'
                       AND host.revoked_at IS NULL
                       AND host.expires_at > clock_timestamp()
                       AND host.human_subject_id = run.human_subject_id
                       AND host.employee_subject_id = run.employee_subject_id
                       AND host.authorization_digest = run.authorization_digest
                       AND host.policy_watermark = run.policy_watermark
                       AND host.relationship_watermark = run.relationship_watermark
                       AND host.revocation_watermark = run.revocation_watermark
               )
        $$ LANGUAGE sql STABLE SECURITY DEFINER
        SET search_path = pg_catalog, public;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.runtime_host_authority_current(
            requested_host_session_id uuid
        ) RETURNS boolean AS $$
            SELECT public.runtime_context_authorized()
               AND EXISTS (
                    SELECT 1
                      FROM public.host_sessions AS host
                      JOIN public.business_sessions AS session
                        ON session.tenant_id = host.tenant_id
                       AND session.id = host.business_session_id
                      JOIN public.employee_instances AS instance
                        ON instance.tenant_id = host.tenant_id
                       AND instance.employee_subject_id = host.employee_subject_id
                       AND instance.state = 'ACTIVE'
                      JOIN public.employee_assignments AS assignment
                        ON assignment.tenant_id = instance.tenant_id
                       AND assignment.employee_instance_id = instance.id
                       AND assignment.human_subject_id = host.human_subject_id
                      JOIN public.employee_policy_bindings AS binding
                        ON binding.tenant_id = instance.tenant_id
                       AND binding.employee_instance_id = instance.id
                       AND binding.assignment_id = assignment.id
                       AND binding.assignment_digest = assignment.digest
                      JOIN public.platform_subjects AS employee_subject
                        ON employee_subject.tenant_id = host.tenant_id
                       AND employee_subject.subject_id = host.employee_subject_id
                       AND employee_subject.subject_type = 'employee'
                       AND employee_subject.is_enabled = true
                     WHERE host.tenant_id = public.runtime_current_tenant()
                       AND host.id = requested_host_session_id
                       AND host.human_subject_id = public.runtime_current_principal()
                       AND host.state = 'ACTIVE'
                       AND host.revoked_at IS NULL
                       AND host.expires_at > clock_timestamp()
                       AND session.state = 'OPEN'
                       AND session.created_by_human_id = host.human_subject_id
                       AND session.user_context_projection_digest = assignment.user_context_projection_digest
                       AND session.authorization_digest = host.authorization_digest
                       AND session.policy_watermark = host.policy_watermark
                       AND session.relationship_watermark = host.relationship_watermark
                       AND session.revocation_watermark = host.revocation_watermark
                       AND public.runtime_assignment_authority_current(assignment.id)
                       AND public.runtime_policy_binding_authority_current(binding.id)
               )
        $$ LANGUAGE sql STABLE SECURITY DEFINER
        SET search_path = pg_catalog, public;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.runtime_maintenance_fence_host_session(
            requested_host_session_id uuid
        ) RETURNS boolean AS $$
        DECLARE host_row public.host_sessions%ROWTYPE;
        DECLARE lease_row record;
        DECLARE terminal_at timestamptz := clock_timestamp();
        BEGIN
            IF current_setting('role', true) <> 'metaplatform_runtime_maintenance' THEN
                RAISE EXCEPTION 'terminal fencing requires the maintenance database role';
            END IF;
            SELECT * INTO host_row FROM public.host_sessions
             WHERE id = requested_host_session_id FOR UPDATE;
            IF NOT FOUND THEN
                RAISE EXCEPTION 'HostSession is unavailable for terminal fencing';
            END IF;
            PERFORM set_config('app.tenant_id', host_row.tenant_id::text, true);
            PERFORM set_config('app.principal_id', host_row.human_subject_id::text, true);
            PERFORM set_config('app.correlation_id', gen_random_uuid()::text, true);
            IF host_row.state = 'REVOKED' THEN
                RETURN true;
            END IF;
            IF public.runtime_host_authority_current(host_row.id) THEN
                RAISE EXCEPTION 'normal authority remains current; maintenance fencing is denied';
            END IF;
            FOR lease_row IN
                SELECT run_id, epoch FROM public.execution_leases
                 WHERE tenant_id = host_row.tenant_id
                   AND host_session_id = host_row.id AND revoked_at IS NULL
                 FOR UPDATE
            LOOP
                UPDATE public.employee_runs SET lease_epoch = lease_epoch + 1,
                       updated_by = host_row.human_subject_id
                 WHERE tenant_id = host_row.tenant_id AND id = lease_row.run_id
                   AND lease_epoch = lease_row.epoch;
            END LOOP;
            UPDATE public.execution_leases SET revoked_at = terminal_at,
                   updated_by = host_row.human_subject_id
             WHERE tenant_id = host_row.tenant_id
               AND host_session_id = host_row.id AND revoked_at IS NULL;
            UPDATE public.host_sessions SET state = 'REVOKED',
                   state_version = state_version + 1, revoked_at = terminal_at,
                   revoke_idempotency_key = 'maintenance:' || host_row.id::text,
                   updated_by = host_row.human_subject_id
             WHERE tenant_id = host_row.tenant_id AND id = host_row.id AND state = 'ACTIVE';
            RETURN true;
        END;
        $$ LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = pg_catalog, public;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.runtime_cleanup_expired_run(
            requested_run_id uuid,
            requested_lease_id uuid,
            requested_host_session_id uuid,
            requested_lease_epoch bigint
        ) RETURNS SETOF jsonb AS $$
        DECLARE authority record;
        DECLARE candidate record;
        DECLARE receipt_id uuid;
        DECLARE receipt_digest text;
        DECLARE operation_at timestamptz := clock_timestamp();
        BEGIN
            IF current_setting('role', true) <> 'metaplatform_runtime_app'
               OR NOT public.runtime_context_authorized() THEN
                RAISE EXCEPTION 'normal cleanup requires the authenticated runtime role';
            END IF;
            SELECT run.tenant_id, run.human_subject_id
              INTO authority
              FROM public.employee_runs AS run
              JOIN public.business_sessions AS session
                ON session.tenant_id = run.tenant_id AND session.id = run.business_session_id
              JOIN public.execution_leases AS lease
                ON lease.tenant_id = run.tenant_id AND lease.run_id = run.id
               AND lease.id = requested_lease_id
               AND lease.host_session_id = requested_host_session_id
               AND lease.epoch = requested_lease_epoch
              JOIN public.host_sessions AS host
                ON host.tenant_id = lease.tenant_id AND host.id = lease.host_session_id
              JOIN public.employee_assignments AS assignment
                ON assignment.tenant_id = run.tenant_id AND assignment.id = run.assignment_id
               AND assignment.digest = run.assignment_digest
              JOIN public.employee_policy_bindings AS binding
                ON binding.tenant_id = run.tenant_id
               AND binding.employee_instance_id = run.employee_instance_id
               AND binding.assignment_id = assignment.id
               AND binding.assignment_digest = assignment.digest
               AND binding.policy_version_digest = run.model_policy_digest
             WHERE run.tenant_id = public.runtime_current_tenant()
               AND run.id = requested_run_id
               AND run.human_subject_id = public.runtime_current_principal()
               AND run.lease_epoch = requested_lease_epoch
               AND run.state NOT IN ('FAILED', 'SUCCEEDED', 'CANCELLED')
               AND run.deadline > operation_at
               AND session.state = 'OPEN'
               AND session.created_by_human_id = run.human_subject_id
               AND session.user_context_projection_digest = assignment.user_context_projection_digest
               AND session.authorization_digest = run.authorization_digest
               AND session.policy_watermark = run.policy_watermark
               AND session.relationship_watermark = run.relationship_watermark
               AND session.revocation_watermark = run.revocation_watermark
               AND lease.revoked_at IS NULL AND lease.expires_at > operation_at
               AND host.state = 'ACTIVE' AND host.revoked_at IS NULL
               AND host.expires_at > operation_at
               AND host.human_subject_id = run.human_subject_id
               AND host.employee_subject_id = run.employee_subject_id
               AND host.authorization_digest = run.authorization_digest
               AND host.policy_watermark = run.policy_watermark
               AND host.relationship_watermark = run.relationship_watermark
               AND host.revocation_watermark = run.revocation_watermark
               AND public.runtime_assignment_authority_current(assignment.id)
               AND public.runtime_policy_binding_authority_current(binding.id)
             FOR UPDATE OF run;
            IF NOT FOUND THEN
                RAISE EXCEPTION 'normal cleanup authority is stale';
            END IF;
            FOR candidate IN
                SELECT instance.*, plan.approval_digest
                  FROM public.ephemeral_employee_instances AS instance
                  JOIN public.employee_assembly_plans AS plan
                    ON plan.tenant_id = instance.tenant_id AND plan.id = instance.assembly_plan_id
                 WHERE instance.tenant_id = authority.tenant_id
                   AND instance.run_id = requested_run_id AND instance.state = 'ACTIVE'
                   AND instance.expires_at <= operation_at
                 FOR UPDATE OF instance
            LOOP
                receipt_id := gen_random_uuid();
                receipt_digest := public.runtime_assembly_receipt_digest(
                    'CLEANED',
                    receipt_id,
                    authority.tenant_id,
                    candidate.run_id,
                    candidate.assembly_plan_id,
                    candidate.id,
                    candidate.employee_version_digest,
                    candidate.capability_catalog_digest,
                    candidate.knowledge_snapshot_digest,
                    candidate.model_policy_digest,
                    candidate.memory_policy_digest,
                    candidate.authorization_digest,
                    candidate.approval_digest,
                    operation_at,
                    candidate.expires_at
                );
                UPDATE public.ephemeral_employee_instances
                   SET state = 'CLEANED', state_version = state_version + 1,
                       revoked_at = operation_at, updated_by = authority.human_subject_id
                 WHERE tenant_id = authority.tenant_id AND id = candidate.id AND state = 'ACTIVE';
                INSERT INTO public.assembly_receipts
                    (id, tenant_id, natural_key, run_id, assembly_plan_id, employee_instance_id,
                     receipt_kind, digest, employee_version_digest, capability_catalog_digest,
                     knowledge_snapshot_digest, model_policy_digest, memory_policy_digest,
                     authorization_digest, approval_digest, expires_at, idempotency_operation,
                     idempotency_key, fact_digest, created_at, created_by, updated_by)
                VALUES
                    (receipt_id, authority.tenant_id, candidate.id::text || '-' || 'CLEANED',
                     candidate.run_id, candidate.assembly_plan_id, candidate.id, 'CLEANED',
                     receipt_digest, candidate.employee_version_digest,
                     candidate.capability_catalog_digest, candidate.knowledge_snapshot_digest,
                     candidate.model_policy_digest, candidate.memory_policy_digest,
                     candidate.authorization_digest, candidate.approval_digest,
                     candidate.expires_at, 'cleanup', 'cleanup:' || candidate.id::text,
                     receipt_digest, operation_at, authority.human_subject_id,
                     authority.human_subject_id);
            END LOOP;
            RETURN QUERY
                SELECT to_jsonb(receipt) FROM public.assembly_receipts AS receipt
                 WHERE receipt.tenant_id = authority.tenant_id
                   AND receipt.run_id = requested_run_id
                   AND receipt.receipt_kind = 'CLEANED'
                 ORDER BY receipt.created_at, receipt.id;
        END;
        $$ LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = pg_catalog, public;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.runtime_maintenance_cleanup_run(
            requested_run_id uuid
        ) RETURNS SETOF jsonb AS $$
        DECLARE authority record;
        DECLARE candidate record;
        DECLARE receipt_id uuid;
        DECLARE receipt_digest text;
        DECLARE operation_at timestamptz := clock_timestamp();
        DECLARE run_scope_current boolean;
        DECLARE execution_current boolean;
        DECLARE has_active_instance boolean;
        DECLARE has_expired_instance boolean;
        BEGIN
            IF current_setting('role', true) <> 'metaplatform_runtime_maintenance' THEN
                RAISE EXCEPTION 'terminal cleanup requires the maintenance database role';
            END IF;
            SELECT run.tenant_id, run.human_subject_id
              INTO authority
              FROM public.employee_runs AS run
             WHERE run.id = requested_run_id FOR UPDATE OF run;
            IF NOT FOUND THEN
                RAISE EXCEPTION 'Run is unavailable for terminal cleanup';
            END IF;
            PERFORM set_config('app.tenant_id', authority.tenant_id::text, true);
            PERFORM set_config('app.principal_id', authority.human_subject_id::text, true);
            PERFORM set_config('app.correlation_id', gen_random_uuid()::text, true);
            run_scope_current := public.runtime_run_scope_authority_current(requested_run_id);
            execution_current := public.runtime_execution_authority_current(requested_run_id);
            SELECT EXISTS (
                       SELECT 1 FROM public.ephemeral_employee_instances AS instance
                        WHERE instance.tenant_id = authority.tenant_id
                          AND instance.run_id = requested_run_id
                          AND instance.state = 'ACTIVE'
                   ),
                   EXISTS (
                       SELECT 1 FROM public.ephemeral_employee_instances AS instance
                        WHERE instance.tenant_id = authority.tenant_id
                          AND instance.run_id = requested_run_id
                          AND instance.state = 'ACTIVE'
                          AND instance.expires_at <= operation_at
                   )
              INTO has_active_instance, has_expired_instance;
            IF run_scope_current AND (execution_current OR NOT has_expired_instance) THEN
                -- Mutation eligibility does not invalidate already committed cleanup evidence.
                RETURN QUERY
                    SELECT to_jsonb(receipt) FROM public.assembly_receipts AS receipt
                     WHERE receipt.tenant_id = authority.tenant_id
                       AND receipt.run_id = requested_run_id
                       AND receipt.receipt_kind = 'CLEANED'
                     ORDER BY receipt.created_at, receipt.id;
                IF FOUND THEN
                    RETURN;
                END IF;
                IF has_active_instance THEN
                    RAISE EXCEPTION 'run-scoped authority remains resumable; maintenance cleanup is denied';
                END IF;
                RAISE EXCEPTION 'run-scoped authority remains current; maintenance cleanup is denied';
            END IF;
            FOR candidate IN
                SELECT instance.*, plan.approval_digest
                  FROM public.ephemeral_employee_instances AS instance
                  JOIN public.employee_assembly_plans AS plan
                    ON plan.tenant_id = instance.tenant_id AND plan.id = instance.assembly_plan_id
                 WHERE instance.tenant_id = authority.tenant_id
                   AND instance.run_id = requested_run_id AND instance.state = 'ACTIVE'
                   AND (NOT run_scope_current OR instance.expires_at <= operation_at)
                 FOR UPDATE OF instance
            LOOP
                receipt_id := gen_random_uuid();
                receipt_digest := public.runtime_assembly_receipt_digest(
                    'CLEANED',
                    receipt_id,
                    authority.tenant_id,
                    candidate.run_id,
                    candidate.assembly_plan_id,
                    candidate.id,
                    candidate.employee_version_digest,
                    candidate.capability_catalog_digest,
                    candidate.knowledge_snapshot_digest,
                    candidate.model_policy_digest,
                    candidate.memory_policy_digest,
                    candidate.authorization_digest,
                    candidate.approval_digest,
                    operation_at,
                    candidate.expires_at
                );
                UPDATE public.ephemeral_employee_instances
                   SET state = 'CLEANED', state_version = state_version + 1,
                       revoked_at = operation_at, updated_by = authority.human_subject_id
                 WHERE tenant_id = authority.tenant_id AND id = candidate.id AND state = 'ACTIVE';
                INSERT INTO public.assembly_receipts
                    (id, tenant_id, natural_key, run_id, assembly_plan_id, employee_instance_id,
                     receipt_kind, digest, employee_version_digest, capability_catalog_digest,
                     knowledge_snapshot_digest, model_policy_digest, memory_policy_digest,
                     authorization_digest, approval_digest, expires_at, idempotency_operation,
                     idempotency_key, fact_digest, created_at, created_by, updated_by)
                VALUES
                    (receipt_id, authority.tenant_id, candidate.id::text || '-' || 'CLEANED',
                     candidate.run_id, candidate.assembly_plan_id, candidate.id, 'CLEANED',
                     receipt_digest, candidate.employee_version_digest,
                     candidate.capability_catalog_digest, candidate.knowledge_snapshot_digest,
                     candidate.model_policy_digest, candidate.memory_policy_digest,
                     candidate.authorization_digest, candidate.approval_digest,
                     candidate.expires_at, 'cleanup', 'cleanup:' || candidate.id::text,
                     receipt_digest, operation_at, authority.human_subject_id,
                     authority.human_subject_id);
            END LOOP;
            RETURN QUERY
                SELECT to_jsonb(receipt) FROM public.assembly_receipts AS receipt
                 WHERE receipt.tenant_id = authority.tenant_id
                   AND receipt.run_id = requested_run_id
                   AND receipt.receipt_kind = 'CLEANED'
                 ORDER BY receipt.created_at, receipt.id;
        END;
        $$ LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = pg_catalog, public;
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION public.validate_subrun_narrowing()
        RETURNS trigger AS $$
        DECLARE parent_row public.employee_runs%ROWTYPE;
        BEGIN
            SELECT * INTO parent_row FROM public.employee_runs
            WHERE tenant_id = NEW.tenant_id AND id = NEW.parent_run_id;
            IF NOT FOUND
               OR parent_row.human_subject_id <> public.runtime_current_principal()
               OR parent_row.state IN ('FAILED', 'SUCCEEDED', 'CANCELLED')
               OR parent_row.deadline <= timezone('utc', now())
               OR NEW.root_run_id <> COALESCE(parent_row.root_run_id, parent_row.id)
               OR NOT parent_row.scopes @> NEW.scopes
               OR NEW.budget > parent_row.budget
               OR NEW.deadline > parent_row.deadline
               OR NEW.delegation_depth <> parent_row.delegation_depth + 1
               OR NEW.delegation_depth > parent_row.max_delegation_depth
               OR NEW.delegation_chain <> parent_row.delegation_chain
                    || jsonb_build_array(parent_row.employee_subject_id::text)
               OR NEW.delegation_chain ? NEW.employee_id THEN
                RAISE EXCEPTION 'SubRun authority, depth, budget, deadline, or cycle is invalid';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = pg_catalog, public;
        """
    )

    for function_name, signature in (
        ("runtime_current_tenant", ""),
        ("runtime_current_principal", ""),
        ("runtime_current_correlation", ""),
        ("runtime_context_authorized", ""),
        ("verify_runtime_dual_subject", "uuid, uuid, uuid, text, text, text"),
        (
            "runtime_resolve_assignment_scopes",
            "uuid, uuid, uuid, text, text, text, text, text, timestamptz, uuid, text, uuid, text",
        ),
        ("runtime_assignment_authority_current", "uuid"),
        (
            "runtime_resolve_policy_scopes",
            "uuid, uuid, uuid, text, uuid, text",
        ),
        ("runtime_policy_binding_authority_current", "uuid"),
    ):
        op.execute(
            f"REVOKE ALL ON FUNCTION public.{function_name}({signature}) FROM PUBLIC;"
        )
        op.execute(
            f"GRANT EXECUTE ON FUNCTION public.{function_name}({signature}) TO {RUNTIME_ROLE};"
        )

    for function_name, signature in (
        ("runtime_canonical_json", "jsonb"),
        ("runtime_canonical_timestamp", "timestamptz"),
        ("runtime_content_digest", "text, text, jsonb"),
        (
            "runtime_execution_receipt_digest",
            "uuid, uuid, text, text, text, text, text, timestamptz",
        ),
        (
            "runtime_executor_outcome_digest",
            "text, text, uuid, text, uuid, uuid, uuid, uuid, bigint, uuid, text, text, timestamptz",
        ),
        (
            "runtime_assembly_receipt_digest",
            "text, uuid, uuid, uuid, uuid, uuid, text, text, text, text, text, text, text, timestamptz, timestamptz",
        ),
        ("runtime_run_scope_authority_current", "uuid"),
        ("runtime_execution_authority_current", "uuid"),
        ("runtime_host_authority_current", "uuid"),
    ):
        op.execute(
            f"REVOKE ALL ON FUNCTION public.{function_name}({signature}) FROM PUBLIC;"
        )

    for table_name in RUNTIME_TABLES:
        op.execute(f"ALTER TABLE {table_name} ENABLE ROW LEVEL SECURITY;")
        op.execute(f"ALTER TABLE {table_name} FORCE ROW LEVEL SECURITY;")
        op.execute(
            f"""
            CREATE POLICY {table_name}_tenant_isolation ON {table_name}
            USING (
                tenant_id = public.runtime_current_tenant()
                AND public.runtime_context_authorized()
            )
            WITH CHECK (
                tenant_id = public.runtime_current_tenant()
                AND public.runtime_context_authorized()
            );
            """
        )
    for table_name in RESOURCE_TABLES:
        op.execute(
            f"""
            CREATE TRIGGER aa_{table_name}_write_context
            BEFORE INSERT OR UPDATE ON {table_name}
            FOR EACH ROW EXECUTE FUNCTION public.require_runtime_write_context();
            """
        )
        op.execute(
            f"""
            CREATE TRIGGER ab_{table_name}_append_change
            BEFORE INSERT OR UPDATE ON {table_name}
            FOR EACH ROW EXECUTE FUNCTION public.append_runtime_change();
            """
        )
    for table_name in IMMUTABLE_TABLES:
        if table_name == "runtime_outbox":
            continue
        op.execute(
            f"""
            CREATE TRIGGER zz_{table_name}_immutable
            BEFORE UPDATE OR DELETE ON {table_name}
            FOR EACH ROW EXECUTE FUNCTION public.reject_runtime_immutable_mutation();
            """
        )
    op.execute(
        """
        CREATE TRIGGER zz_runtime_outbox_immutable
        BEFORE UPDATE OR DELETE ON runtime_outbox
        FOR EACH ROW EXECUTE FUNCTION public.reject_runtime_immutable_mutation();
        """
    )
    op.execute(
        """
        CREATE TRIGGER zy_employee_versions_published_immutable
        BEFORE UPDATE OR DELETE ON employee_versions
        FOR EACH ROW EXECUTE FUNCTION public.reject_published_employee_version_mutation();
        """
    )
    op.execute(
        """
        CREATE TRIGGER ac_employee_assignments_authority
        BEFORE INSERT OR UPDATE ON employee_assignments
        FOR EACH ROW EXECUTE FUNCTION public.validate_employee_assignment_authority();
        """
    )
    op.execute(
        """
        CREATE TRIGGER ac_employee_policy_bindings_authority
        BEFORE INSERT OR UPDATE ON employee_policy_bindings
        FOR EACH ROW EXECUTE FUNCTION public.validate_employee_policy_binding_authority();
        """
    )
    op.execute(
        """
        CREATE TRIGGER ac_employee_runs_dependencies
        BEFORE INSERT OR UPDATE ON employee_runs
        FOR EACH ROW EXECUTE FUNCTION public.validate_employee_run_dependencies();
        """
    )
    op.execute(
        """
        CREATE TRIGGER ac_employee_assembly_plans_dependencies
        BEFORE INSERT ON employee_assembly_plans
        FOR EACH ROW EXECUTE FUNCTION public.validate_employee_assembly_plan();
        """
    )
    op.execute(
        """
        CREATE TRIGGER ac_approval_records_dependencies
        BEFORE INSERT ON approval_records
        FOR EACH ROW EXECUTE FUNCTION public.validate_approval_dependencies();
        """
    )
    op.execute(
        """
        CREATE TRIGGER ac_host_sessions_authority
        BEFORE INSERT OR UPDATE ON host_sessions
        FOR EACH ROW EXECUTE FUNCTION public.validate_host_session_authority();
        """
    )
    op.execute(
        """
        CREATE TRIGGER ac_checkpoints_authority
        BEFORE INSERT ON checkpoints
        FOR EACH ROW EXECUTE FUNCTION public.validate_checkpoint_authority();
        """
    )
    op.execute(
        """
        CREATE TRIGGER ac_host_capability_contracts_authority
        BEFORE INSERT ON host_capability_contracts
        FOR EACH ROW EXECUTE FUNCTION public.validate_host_capability_authority();
        """
    )
    op.execute(
        """
        CREATE TRIGGER ac_execution_leases_authority
        BEFORE INSERT OR UPDATE ON execution_leases
        FOR EACH ROW EXECUTE FUNCTION public.validate_execution_lease_authority();
        """
    )
    op.execute(
        """
        CREATE TRIGGER ac_execution_receipts_authority
        BEFORE INSERT ON execution_receipts
        FOR EACH ROW EXECUTE FUNCTION public.validate_execution_receipt_authority();
        """
    )
    op.execute(
        """
        CREATE TRIGGER ac_assembly_receipts_digest
        BEFORE INSERT ON assembly_receipts
        FOR EACH ROW EXECUTE FUNCTION public.validate_assembly_receipt_digest();
        """
    )
    op.execute(
        """
        CREATE TRIGGER ac_side_effect_ledger_dependencies
        BEFORE INSERT OR UPDATE ON side_effect_ledger
        FOR EACH ROW EXECUTE FUNCTION public.validate_side_effect_ledger();
        """
    )
    op.execute(
        """
        CREATE TRIGGER aa_sub_runs_narrowing
        BEFORE INSERT ON sub_runs
        FOR EACH ROW EXECUTE FUNCTION public.validate_subrun_narrowing();
        """
    )

    for table_name in RESOURCE_TABLES:
        op.execute(f"GRANT SELECT, INSERT ON TABLE {table_name} TO {RUNTIME_ROLE};")
    for table_name in MUTABLE_TABLES:
        op.execute(f"GRANT UPDATE ON TABLE {table_name} TO {RUNTIME_ROLE};")
    op.execute(f"GRANT SELECT ON TABLE runtime_outbox TO {RUNTIME_ROLE};")
    op.execute(f"REVOKE UPDATE ON TABLE side_effect_ledger FROM {RUNTIME_ROLE};")
    op.execute(f"REVOKE INSERT ON TABLE execution_receipts FROM {RUNTIME_ROLE};")
    op.execute(f"REVOKE UPDATE ON TABLE host_sessions FROM {RUNTIME_ROLE};")
    op.execute(f"REVOKE UPDATE ON TABLE execution_leases FROM {RUNTIME_ROLE};")
    op.execute(
        f"REVOKE UPDATE ON TABLE ephemeral_employee_instances FROM {RUNTIME_ROLE};"
    )
    for table_name in CONTROL_PLANE_AUTHORITY_TABLES:
        op.execute(
            f"REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLE {table_name} FROM {RUNTIME_ROLE};"
        )
    op.execute(
        "REVOKE ALL ON FUNCTION public.runtime_record_executor_outcome("
        "uuid, text, uuid, uuid, uuid, uuid, bigint, text, text, timestamptz, text) "
        "FROM PUBLIC;"
    )
    op.execute(
        f"GRANT EXECUTE ON FUNCTION public.runtime_record_executor_outcome("
        "uuid, text, uuid, uuid, uuid, uuid, bigint, text, text, timestamptz, text) "
        f"TO {EXECUTOR_ROLE};"
    )
    op.execute(
        "REVOKE ALL ON FUNCTION public.runtime_complete_execution(uuid) FROM PUBLIC;"
    )
    op.execute(
        f"GRANT EXECUTE ON FUNCTION public.runtime_complete_execution(uuid) TO {RUNTIME_ROLE};"
    )
    for function_name, signature, authority_role in (
        ("runtime_revoke_run_leases", "uuid, timestamptz", RUNTIME_ROLE),
        ("runtime_revoke_host_session", "uuid, text", RUNTIME_ROLE),
        ("runtime_cleanup_expired_run", "uuid, uuid, uuid, bigint", RUNTIME_ROLE),
        ("runtime_maintenance_fence_host_session", "uuid", MAINTENANCE_ROLE),
        ("runtime_maintenance_cleanup_run", "uuid", MAINTENANCE_ROLE),
    ):
        op.execute(
            f"REVOKE ALL ON FUNCTION public.{function_name}({signature}) FROM PUBLIC;"
        )
        op.execute(
            f"GRANT EXECUTE ON FUNCTION public.{function_name}({signature}) TO {authority_role};"
        )


def upgrade() -> None:
    """Create only revision-0003 owned authority and its fail-closed guards."""

    # Alembic creates ``version_num`` as VARCHAR(32), but this revision's
    # governance-mandated identifier is longer.  Widen it before Alembic writes
    # the new head.  It intentionally remains widened on downgrade because the
    # framework records 0002 only after this migration body has returned.
    op.alter_column(
        "alembic_version",
        "version_num",
        existing_type=sa.String(length=32),
        type_=sa.String(length=64),
        existing_nullable=False,
    )
    _create_authority_tables()
    _install_security()


def downgrade() -> None:
    """Remove only revision-0003 objects; prior roots and shared facts survive."""

    op.execute(
        "DROP TRIGGER IF EXISTS ac_employee_policy_bindings_authority ON employee_policy_bindings;"
    )
    op.execute(
        "DROP TRIGGER IF EXISTS ac_employee_assignments_authority ON employee_assignments;"
    )
    op.execute(
        "DROP FUNCTION IF EXISTS public.validate_employee_policy_binding_authority();"
    )
    op.execute(
        "DROP FUNCTION IF EXISTS public.validate_employee_assignment_authority();"
    )
    op.execute(
        "DROP FUNCTION IF EXISTS public.runtime_policy_binding_authority_current(uuid);"
    )
    op.execute(
        "DROP FUNCTION IF EXISTS public.runtime_resolve_policy_scopes(uuid, uuid, uuid, text, uuid, text);"
    )
    op.execute(
        "DROP FUNCTION IF EXISTS public.runtime_assignment_authority_current(uuid);"
    )
    op.execute(
        "DROP FUNCTION IF EXISTS public.runtime_resolve_assignment_scopes(uuid, uuid, uuid, text, text, text, text, text, timestamptz, uuid, text, uuid, text);"
    )
    for table_name in RUNTIME_TABLES:
        op.execute(
            f"DROP POLICY IF EXISTS {table_name}_tenant_isolation ON {table_name};"
        )
    for table_name in reversed(RUNTIME_TABLES):
        op.drop_table(table_name)
    op.execute("DROP FUNCTION IF EXISTS public.validate_subrun_narrowing();")
    op.execute("DROP FUNCTION IF EXISTS public.runtime_maintenance_cleanup_run(uuid);")
    op.execute(
        "DROP FUNCTION IF EXISTS public.runtime_cleanup_expired_run(uuid, uuid, uuid, bigint);"
    )
    op.execute(
        "DROP FUNCTION IF EXISTS public.runtime_maintenance_fence_host_session(uuid);"
    )
    op.execute(
        "DROP FUNCTION IF EXISTS public.runtime_execution_authority_current(uuid);"
    )
    op.execute(
        "DROP FUNCTION IF EXISTS public.runtime_run_scope_authority_current(uuid);"
    )
    op.execute("DROP FUNCTION IF EXISTS public.runtime_host_authority_current(uuid);")
    op.execute(
        "DROP FUNCTION IF EXISTS public.runtime_revoke_host_session(uuid, text);"
    )
    op.execute(
        "DROP FUNCTION IF EXISTS public.runtime_revoke_run_leases(uuid, timestamptz);"
    )
    op.execute("DROP FUNCTION IF EXISTS public.runtime_complete_execution(uuid);")
    op.execute(
        "DROP FUNCTION IF EXISTS public.runtime_record_executor_outcome("
        "uuid, text, uuid, uuid, uuid, uuid, bigint, text, text, timestamptz, text);"
    )
    op.execute("DROP FUNCTION IF EXISTS public.validate_side_effect_ledger();")
    op.execute("DROP FUNCTION IF EXISTS public.validate_assembly_receipt_digest();")
    op.execute("DROP FUNCTION IF EXISTS public.validate_execution_receipt_authority();")
    op.execute(
        "DROP FUNCTION IF EXISTS public.runtime_assembly_receipt_digest("
        "text, uuid, uuid, uuid, uuid, uuid, text, text, text, text, text, text, text, "
        "timestamptz, timestamptz);"
    )
    op.execute(
        "DROP FUNCTION IF EXISTS public.runtime_executor_outcome_digest("
        "text, text, uuid, text, uuid, uuid, uuid, uuid, bigint, uuid, text, text, timestamptz);"
    )
    op.execute(
        "DROP FUNCTION IF EXISTS public.runtime_execution_receipt_digest("
        "uuid, uuid, text, text, text, text, text, timestamptz);"
    )
    op.execute(
        "DROP FUNCTION IF EXISTS public.runtime_content_digest(text, text, jsonb);"
    )
    op.execute(
        "DROP FUNCTION IF EXISTS public.runtime_canonical_timestamp(timestamptz);"
    )
    op.execute("DROP FUNCTION IF EXISTS public.runtime_canonical_json(jsonb);")
    op.execute("DROP FUNCTION IF EXISTS public.validate_execution_lease_authority();")
    op.execute("DROP FUNCTION IF EXISTS public.validate_host_capability_authority();")
    op.execute("DROP FUNCTION IF EXISTS public.validate_checkpoint_authority();")
    op.execute("DROP FUNCTION IF EXISTS public.validate_host_session_authority();")
    op.execute("DROP FUNCTION IF EXISTS public.validate_approval_dependencies();")
    op.execute("DROP FUNCTION IF EXISTS public.validate_employee_assembly_plan();")
    op.execute("DROP FUNCTION IF EXISTS public.validate_employee_run_dependencies();")
    op.execute(
        "DROP FUNCTION IF EXISTS public.reject_published_employee_version_mutation();"
    )
    op.execute("DROP FUNCTION IF EXISTS public.reject_runtime_immutable_mutation();")
    op.execute("DROP FUNCTION IF EXISTS public.append_runtime_change();")
    op.execute("DROP FUNCTION IF EXISTS public.require_runtime_write_context();")
    op.execute(
        "DROP FUNCTION IF EXISTS public.verify_runtime_dual_subject(uuid, uuid, uuid, text, text, text);"
    )
    op.execute("DROP FUNCTION IF EXISTS public.runtime_context_authorized();")
    op.execute("DROP FUNCTION IF EXISTS public.runtime_current_correlation();")
    op.execute("DROP FUNCTION IF EXISTS public.runtime_current_principal();")
    op.execute("DROP FUNCTION IF EXISTS public.runtime_current_tenant();")
