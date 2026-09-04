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
        _digest("policy_version_digest"),
        _digest("binding_digest"),
        _json("allowed_scopes", default="'[]'::jsonb"),
        sa.Column("state", sa.Text(), nullable=False),
        sa.Column("state_version", sa.Integer(), nullable=False, server_default="0"),
        sa.ForeignKeyConstraint(
            ["tenant_id", "employee_instance_id"],
            ["employee_instances.tenant_id", "employee_instances.id"],
            ondelete="RESTRICT",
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
        _digest("action_plan_digest"),
        _digest("approval_digest", nullable=True),
        _digest("execution_receipt_digest", nullable=True),
        _digest("executor_outcome_digest"),
        sa.Column("lease_epoch", sa.BigInteger(), nullable=False),
        sa.Column("state", sa.Text(), nullable=False),
        sa.Column("state_version", sa.Integer(), nullable=False, server_default="0"),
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
            "state IN ('PENDING', 'SUCCEEDED', 'FAILED', 'INDETERMINATE', 'COMPENSATED')",
            name="side_effect_ledger_state_valid",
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
        sa.Column("host", sa.Text(), nullable=False),
        sa.Column("host_version", sa.Text(), nullable=False),
        sa.Column("connector_version", sa.Text(), nullable=False),
        sa.Column("transport", sa.Text(), nullable=False),
        _json("capabilities"),
        _digest("digest"),
        sa.Column("captured_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint(
            "tenant_id",
            "host",
            "host_version",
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
    op.execute(
        f"""
        DO $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM pg_roles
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
            LIMIT 1
        $$ LANGUAGE sql STABLE SECURITY DEFINER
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
            IF OLD.state = 'PUBLISHED' THEN
                RAISE EXCEPTION 'published employee versions are immutable';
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
                  AND version.state = 'PUBLISHED'
                  AND version.capability_catalog_digest = NEW.capability_catalog_digest
                  AND version.model_policy_digest = NEW.model_policy_digest
                  AND version.memory_policy_digest = NEW.memory_policy_digest
                  AND version.capabilities = NEW.employee_capabilities
                  AND assignment.state = 'ACTIVE'
                  AND (assignment.expires_at IS NULL
                       OR assignment.expires_at > timezone('utc', now()))
                  AND assignment.granted_scopes = NEW.human_grants
                  AND binding.state = 'ACTIVE'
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
        CREATE OR REPLACE FUNCTION public.validate_execution_lease_authority()
        RETURNS trigger AS $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM public.employee_runs AS run
                JOIN public.host_sessions AS host
                  ON host.tenant_id = run.tenant_id
                 AND host.id = NEW.host_session_id
                 AND host.business_session_id = run.business_session_id
                WHERE run.tenant_id = NEW.tenant_id
                  AND run.id = NEW.run_id
                  AND run.human_subject_id = host.human_subject_id
                  AND run.employee_subject_id = host.employee_subject_id
                  AND run.authorization_digest = host.authorization_digest
                  AND run.policy_watermark = host.policy_watermark
                  AND run.relationship_watermark = host.relationship_watermark
                  AND run.revocation_watermark = host.revocation_watermark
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
        CREATE OR REPLACE FUNCTION public.validate_execution_receipt_authority()
        RETURNS trigger AS $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM public.side_effect_ledger AS ledger
                JOIN public.employee_runs AS run
                  ON run.tenant_id = ledger.tenant_id AND run.id = ledger.run_id
                JOIN public.execution_leases AS lease
                  ON lease.tenant_id = run.tenant_id
                 AND lease.run_id = run.id AND lease.epoch = ledger.lease_epoch
                WHERE ledger.tenant_id = NEW.tenant_id
                  AND ledger.action_plan_digest = NEW.action_plan_digest
                  AND ledger.approval_digest = NEW.approval_digest
                  AND ledger.idempotency_key = NEW.idempotency_key
                  AND ledger.state = 'PENDING'
                  AND ledger.execution_receipt_digest IS NULL
                  AND run.lease_epoch = ledger.lease_epoch
                  AND run.human_subject_id = NEW.created_by
                  AND lease.revoked_at IS NULL
                  AND lease.expires_at > timezone('utc', now())
            ) THEN
                RAISE EXCEPTION 'ExecutionReceipt requires a pending fenced side effect transition';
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
                JOIN public.execution_leases AS lease
                  ON lease.tenant_id = run.tenant_id
                 AND lease.run_id = run.id AND lease.epoch = NEW.lease_epoch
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
                  AND lease.revoked_at IS NULL
                  AND lease.expires_at > timezone('utc', now())
                  AND approval.approved_by = run.human_subject_id
                  AND approval.expires_at > timezone('utc', now())
                  AND action.expires_at > timezone('utc', now())
                  AND (
                    (NEW.state = 'PENDING' AND NEW.execution_receipt_digest IS NULL)
                    OR
                    (NEW.state <> 'PENDING'
                     AND receipt.action_plan_digest = action.digest
                     AND receipt.approval_digest = approval.digest
                     AND receipt.status = NEW.state)
                  )
            ) THEN
                RAISE EXCEPTION 'side effect transition requires a current Lease and exact action/approval/receipt';
            END IF;
            RETURN NEW;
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
    ):
        op.execute(
            f"REVOKE ALL ON FUNCTION public.{function_name}({signature}) FROM PUBLIC;"
        )
        op.execute(
            f"GRANT EXECUTE ON FUNCTION public.{function_name}({signature}) TO {RUNTIME_ROLE};"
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

    for table_name in RUNTIME_TABLES:
        op.execute(
            f"DROP POLICY IF EXISTS {table_name}_tenant_isolation ON {table_name};"
        )
    for table_name in reversed(RUNTIME_TABLES):
        op.drop_table(table_name)
    op.execute("DROP FUNCTION IF EXISTS public.validate_subrun_narrowing();")
    op.execute("DROP FUNCTION IF EXISTS public.validate_side_effect_ledger();")
    op.execute("DROP FUNCTION IF EXISTS public.validate_execution_receipt_authority();")
    op.execute("DROP FUNCTION IF EXISTS public.validate_execution_lease_authority();")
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
