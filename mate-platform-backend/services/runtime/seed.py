"""Seed a complete disposable Runtime/Control Plane projection path."""

from __future__ import annotations

import hashlib
import hmac
import json
import os
from datetime import UTC, datetime, timedelta
from uuid import UUID

import sqlalchemy as sa
from mate_kernel.artifact.contracts import canonical_content_digest
from mate_kernel.control_plane.contracts import (
    BootstrapSubject,
    BoundUserContextProjection,
    EffectiveContext,
)
from mate_kernel.runtime.contracts import (
    CapabilityCatalog,
    CapabilityDescriptor,
    HostCapabilityContract,
)
from mate_platform.employee_control.repository import EmployeeControlRepository
from mate_platform.employee_control.service import EmployeeControlService
from mate_tech_orchestrator.repositories.sql_store import (
    RuntimeAuthenticationAssertion,
    RuntimeAuthenticationAssertionValidator,
    RuntimePrincipalVerifier,
)
from mate_tech_orchestrator.runtime.repository import RuntimeRepository
from mate_tech_orchestrator.runtime.service import RuntimeService
from sqlalchemy import create_engine

TENANT = UUID("10000000-0000-0000-0000-000000000001")
HUMAN = UUID("10000000-0000-0000-0000-000000000002")
EMPLOYEE = UUID("10000000-0000-0000-0000-000000000003")
ISSUER = "https://auth.metaplatform.test"
AUDIENCE = "metaplatform-runtime"
AUTHORIZATION_DIGEST = "1" * 64
MODEL_DIGEST = "4" * 64
KNOWLEDGE_DIGEST = "5" * 64
MEMORY_DIGEST = "6" * 64
CATALOG_DIGEST = "7" * 64
CONFIGURATION_DIGEST = "8" * 64
PACKAGE_DIGEST = "9" * 64
ONTOLOGY_DIGEST = "3" * 64


def _key() -> bytes:
    value = os.environ.get("SPRINT12_RUNTIME_ASSERTION_KEY", "").encode("utf-8")
    if len(value) < 32:
        raise RuntimeError(
            "SPRINT12_RUNTIME_ASSERTION_KEY must be injected and contain 32 bytes"
        )
    return value


def _principal(connection: sa.Connection, key: bytes) -> object:
    correlation_id = UUID("10000000-0000-0000-0000-000000000099")
    values = {
        "audience": AUDIENCE,
        "authorization_digest": AUTHORIZATION_DIGEST,
        "correlation_id": str(correlation_id),
        "employee_id": str(EMPLOYEE),
        "human_id": str(HUMAN),
        "issuer": ISSUER,
        "policy_watermark": "11",
        "relationship_watermark": "12",
        "revocation_watermark": "13",
        "tenant_id": str(TENANT),
    }
    message = json.dumps(values, sort_keys=True, separators=(",", ":")).encode()
    assertion = RuntimeAuthenticationAssertion(
        issuer=ISSUER,
        audience=AUDIENCE,
        tenant_id=TENANT,
        human_id=HUMAN,
        employee_id=EMPLOYEE,
        correlation_id=correlation_id,
        authorization_digest=AUTHORIZATION_DIGEST,
        policy_watermark="11",
        relationship_watermark="12",
        revocation_watermark="13",
        signature=hmac.digest(key, message, hashlib.sha256),
    )
    validator = RuntimeAuthenticationAssertionValidator(
        trusted_issuer=ISSUER,
        trusted_audience=AUDIENCE,
        verification_key=key,
    )
    return RuntimePrincipalVerifier(connection, validator).verify(assertion)


def _set_context(connection: sa.Connection, principal: object) -> None:
    for setting, value in (
        ("app.tenant_id", principal.tenant_id),
        ("app.principal_id", principal.human_id),
        ("app.correlation_id", principal.correlation_id),
    ):
        connection.execute(
            sa.text("SELECT set_config(:setting, :value, true)"),
            {"setting": setting, "value": str(value)},
        )


def _foundation(connection: sa.Connection) -> None:
    connection.execute(
        sa.text(
            "INSERT INTO platform_tenants (tenant_id, tenant_code, tenant_name) "
            "VALUES (:tenant_id, 'sprint12-runtime-disposable', 'Sprint 1.2 Runtime Disposable') "
            "ON CONFLICT (tenant_id) DO NOTHING"
        ),
        {"tenant_id": TENANT},
    )
    connection.execute(
        sa.text(
            "INSERT INTO platform_subjects (subject_id, tenant_id, subject_type, subject_locator, is_enabled) "
            "VALUES (:human, :tenant, 'human', 'sprint12-disposable-human', true), "
            "(:employee, :tenant, 'employee', 'sprint12-disposable-employee', true) "
            "ON CONFLICT (subject_id) DO UPDATE SET is_enabled = EXCLUDED.is_enabled"
        ),
        {"tenant": TENANT, "human": HUMAN, "employee": EMPLOYEE},
    )
    for policy_key, watermark in (
        ("runtime.authorization", 11),
        ("runtime.relationship", 12),
        ("runtime.revocation", 13),
    ):
        connection.execute(
            sa.text(
                "INSERT INTO policy_watermarks (tenant_id, policy_key, watermark_value) "
                "VALUES (:tenant, :key, :value) ON CONFLICT (tenant_id, policy_key) "
                "DO UPDATE SET watermark_value = EXCLUDED.watermark_value"
            ),
            {"tenant": TENANT, "key": policy_key, "value": watermark},
        )


def _control_facts(
    connection: sa.Connection,
    principal: object,
    instance_id: UUID,
    projection: BoundUserContextProjection,
) -> dict[str, object]:
    relationship_id = UUID("10000000-0000-0000-0000-000000000011")
    grant_id = UUID("10000000-0000-0000-0000-000000000012")
    policy_id = UUID("10000000-0000-0000-0000-000000000013")
    relationship_payload = {
        "human_subject_id": str(principal.human_id),
        "employee_subject_id": str(principal.employee_id),
        "authorization_digest": principal.authorization_digest,
        "policy_watermark": principal.policy_watermark,
        "relationship_watermark": principal.relationship_watermark,
        "revocation_watermark": principal.revocation_watermark,
        "user_context_projection_digest": projection.digest,
        "expires_at": projection.expires_at.isoformat(),
    }
    relationship_digest = canonical_content_digest(
        "control-plane-relationship", "1.0", relationship_payload
    )
    grant_payload = {
        **relationship_payload,
        "relationship_fact_digest": relationship_digest,
        "granted_scopes": ["orders.read"],
    }
    grant_digest = canonical_content_digest(
        "control-plane-delegation-grant", "1.0", grant_payload
    )
    policy_payload = {
        **relationship_payload,
        "employee_instance_id": str(instance_id),
        "relationship_fact_digest": relationship_digest,
        "allowed_scopes": ["orders.read"],
        "executor_outcome_issuer": ISSUER,
        "executor_outcome_audience": AUDIENCE,
    }
    # Runtime's policy resolver binds the assignment to the published policy
    # digest carried by the EmployeeVersion.  This is an owner fact, not a
    # digest manufactured by the seed from a second payload shape.
    policy_digest = MODEL_DIGEST
    _set_context(connection, principal)
    common = {"tenant": TENANT, "actor": principal.human_id}
    records = (
        (
            "relationship_tuples",
            relationship_id,
            relationship_digest,
            "tuple_key",
            relationship_payload,
            None,
        ),
        ("delegation_grants", grant_id, grant_digest, "grant_key", grant_payload, None),
        (
            "policy_versions",
            policy_id,
            policy_digest,
            "policy_key",
            policy_payload,
            "PolicyDefinition",
        ),
    )
    for table, identifier, digest, natural_column, payload, resource_kind in records:
        kind_sql = ", resource_kind" if resource_kind else ""
        value_sql = ", :resource_kind" if resource_kind else ""
        connection.execute(
            sa.text(
                f"INSERT INTO {table} (tenant_id, id, resource_id, version, status, created_by, updated_by, digest, idempotency_operation, idempotency_key, natural_key, payload, {natural_column}{kind_sql}) "
                f"VALUES (:tenant, :id, :id, 1, 'PUBLISHED', :actor, :actor, :digest, 'publish', :key, :key, CAST(:payload AS jsonb), :key{value_sql}) ON CONFLICT DO NOTHING"
            ),
            {
                **common,
                "id": identifier,
                "digest": digest,
                "key": f"sprint12-{table}",
                "payload": json.dumps(payload),
                "resource_kind": resource_kind,
            },
        )
    return {
        "delegation_grant_id": grant_id,
        "delegation_grant_digest": grant_digest,
        "relationship_fact_id": relationship_id,
        "relationship_fact_digest": relationship_digest,
        "policy_fact_id": policy_id,
        "policy_fact_digest": policy_digest,
    }


def _snapshot(
    connection: sa.Connection,
    principal: object,
    host_id: UUID,
    version_digest: str,
    context: BoundUserContextProjection,
    catalog: CapabilityCatalog,
) -> None:
    common = {
        "tenant": TENANT,
        "human": HUMAN,
        "employee": EMPLOYEE,
        "host": host_id,
        "audience": "codex",
        "version": version_digest,
        "policy": principal.policy_watermark,
        "relationship": principal.relationship_watermark,
        "config": context.config_watermark,
        "revocation": principal.revocation_watermark,
        "expires": context.expires_at,
        "source": catalog.source_watermark,
    }
    for kind, digest, payload, key in (
        (
            "USER_CONTEXT",
            context.digest,
            context.model_dump(mode="json"),
            "sprint12-owner-user-context",
        ),
        (
            "CAPABILITY_CATALOG",
            catalog.digest,
            catalog.model_dump(mode="json"),
            "sprint12-owner-capability-catalog",
        ),
    ):
        connection.execute(
            sa.text(
                "INSERT INTO control_plane_projection_snapshots (tenant_id, human_subject_id, employee_subject_id, host_session_id, audience, projection_kind, projection_digest, employee_version_digest, source_watermark, policy_watermark, relationship_watermark, config_watermark, revocation_watermark, payload, issued_at, expires_at, idempotency_key) "
                "VALUES (:tenant, :human, :employee, :host, :audience, :kind, :digest, :version, :source, :policy, :relationship, :config, :revocation, CAST(:payload AS jsonb), timezone('utc', now()), :expires, :key) ON CONFLICT (tenant_id, idempotency_key) DO NOTHING"
            ),
            {
                **common,
                "kind": kind,
                "digest": digest,
                "payload": json.dumps(payload),
                "key": key,
            },
        )


def _existing_seed_runtime(
    connection: sa.Connection, *, suffix: str
) -> tuple[UUID, UUID, UUID] | None:
    """Return the existing disposable Run/Host pair for an idempotent seed retry.

    Control Plane grants bind the projection digest and expiry used by the
    first seed.  Rebuilding a fresh projection on retry would therefore be a
    different authority fact, even when every idempotency key is unchanged.
    The disposable seed is allowed to reuse the already persisted pair; a
    fresh database still follows the complete creation path below.
    """

    row = (
        connection.execute(
            sa.text(
                "SELECT run.id AS run_id, run.work_item_id AS work_item_id, "
                "host.id AS host_session_id "
                "FROM employee_runs AS run "
                "JOIN business_sessions AS session "
                "  ON session.tenant_id = run.tenant_id "
                " AND session.id = run.business_session_id "
                "JOIN host_sessions AS host "
                "  ON host.tenant_id = session.tenant_id "
                " AND host.business_session_id = session.id "
                " AND host.host_session_key = :host_key "
                "WHERE run.tenant_id = :tenant_id "
                "  AND run.run_key = :run_key "
                "ORDER BY run.created_at DESC LIMIT 1"
            ),
            {
                "tenant_id": TENANT,
                "run_key": f"run-{suffix}",
                "host_key": f"host-{suffix}",
            },
        )
        .mappings()
        .one_or_none()
    )
    if row is None:
        return None
    return (
        UUID(str(row["run_id"])),
        UUID(str(row["host_session_id"])),
        UUID(str(row["work_item_id"])),
    )


def main() -> None:
    database_url = os.environ.get("METAPLATFORM_RUNTIME_DATABASE_URL", "").strip()
    if not database_url:
        raise RuntimeError("METAPLATFORM_RUNTIME_DATABASE_URL is required")
    engine = create_engine(database_url)
    with engine.begin() as connection:
        _foundation(connection)
        key = _key()
        principal = _principal(connection, key)
        employee = EmployeeControlService(EmployeeControlRepository(connection))
        suffix = "sprint12-disposable"
        existing = _existing_seed_runtime(connection, suffix=suffix)
        if existing is not None:
            run_id, host_session_id, work_item_id = existing
            print(
                json.dumps(
                    {
                        "run_id": str(run_id),
                        "host_session_id": str(host_session_id),
                        "work_item_id": str(work_item_id),
                    }
                )
            )
            engine.dispose()
            return
        definition = employee.create_definition(
            definition_key=f"employee-{suffix}",
            name="Sprint 1.2 Disposable Employee",
            idempotency_key=f"definition-{suffix}",
            principal=principal,
        )
        package = employee.register_package(
            employee_definition_id=definition.id,
            package_key=f"package-{suffix}",
            digest=PACKAGE_DIGEST,
            manifest_digest="d" * 64,
            signature_ref="oci://registry.test/runtime-employee@sha256:"
            + PACKAGE_DIGEST,
            sbom_digest="e" * 64,
            license_id="Apache-2.0",
            idempotency_key=f"package-{suffix}",
            principal=principal,
        )
        draft = employee.create_version(
            definition_id=definition.id,
            version_number=1,
            capabilities=frozenset({"orders.read"}),
            package_digest=package.digest,
            model_policy_digest=MODEL_DIGEST,
            knowledge_policy_digest=KNOWLEDGE_DIGEST,
            memory_policy_digest=MEMORY_DIGEST,
            capability_catalog_digest=CATALOG_DIGEST,
            idempotency_key=f"version-{suffix}",
            principal=principal,
        )
        version = employee.publish(
            version_id=draft.id,
            expected_state_version=0,
            idempotency_key=f"publish-{suffix}",
            principal=principal,
        )
        instance = employee.create_instance(
            employee_id=str(EMPLOYEE),
            employee_subject_id=EMPLOYEE,
            employee_version_id=version.id,
            employee_version_digest=version.digest,
            idempotency_key=f"instance-{suffix}",
            principal=principal,
        )
        expires = datetime.now(UTC) + timedelta(hours=1)
        context = BoundUserContextProjection.issue(
            BootstrapSubject(
                tenant_id=str(TENANT),
                human_id=str(HUMAN),
                host_instance_id="sprint12-disposable-host-instance",
                audience="codex",
                policy_watermark=principal.policy_watermark,
            ),
            EffectiveContext(display_name="Sprint 1.2 Disposable Human"),
            expires,
            relationship_watermark=principal.relationship_watermark,
            config_watermark="config-1",
            revocation_watermark=principal.revocation_watermark,
        )
        facts = _control_facts(connection, principal, instance.id, context)
        assignment = employee.assign(
            assignment_key=f"assignment-{suffix}",
            employee_instance_id=instance.id,
            user_context_projection=context,
            delegation_grant_id=facts["delegation_grant_id"],
            delegation_grant_digest=facts["delegation_grant_digest"],
            relationship_fact_id=facts["relationship_fact_id"],
            relationship_fact_digest=facts["relationship_fact_digest"],
            idempotency_key=f"assignment-{suffix}",
            principal=principal,
        )
        employee.bind_policy(
            binding_key=f"policy-binding-{suffix}",
            employee_instance_id=instance.id,
            assignment_id=assignment.id,
            assignment_digest=assignment.digest,
            policy_fact_id=facts["policy_fact_id"],
            policy_fact_digest=facts["policy_fact_digest"],
            idempotency_key=f"policy-binding-{suffix}",
            principal=principal,
        )
        runtime = RuntimeService(RuntimeRepository(connection), principal=principal)
        session = runtime.create_business_session(
            session_key=f"session-{suffix}",
            user_context_projection_digest=context.digest,
            idempotency_key=f"session-{suffix}",
        )
        deadline = datetime.now(UTC) + timedelta(hours=2)
        item = runtime.create_work_item(
            business_session_id=session.id,
            work_item_key=f"work-{suffix}",
            assigned_employee_instance_id=instance.id,
            scopes=frozenset({"orders.read"}),
            budget=100,
            deadline=deadline,
            idempotency_key=f"work-{suffix}",
        )
        run = runtime.create_run(
            run_key=f"run-{suffix}",
            business_session_id=session.id,
            work_item_id=item.id,
            employee_instance_id=instance.id,
            employee_version_id=version.id,
            employee_version_digest=version.digest,
            assignment_id=assignment.id,
            assignment_digest=assignment.digest,
            ontology_digest=ONTOLOGY_DIGEST,
            model_policy_digest=MODEL_DIGEST,
            knowledge_policy_digest=KNOWLEDGE_DIGEST,
            memory_policy_digest=MEMORY_DIGEST,
            capability_catalog_digest=CATALOG_DIGEST,
            configuration_digest=CONFIGURATION_DIGEST,
            scopes=frozenset({"orders.read"}),
            budget=100,
            deadline=deadline,
            idempotency_key=f"run-{suffix}",
        )
        host = runtime.open_host_session(
            business_session_id=session.id,
            host="codex",
            host_version="2026.09",
            connector_instance_id=UUID("10000000-0000-0000-0000-000000000098"),
            ttl=timedelta(hours=1),
            idempotency_key=f"host-{suffix}",
        )
        contract = HostCapabilityContract(
            host="codex",
            host_version="2026.09",
            connector_version="sprint12-disposable",
            transport="streamable-http",
            capabilities={"orders.read": "SUPPORTED"},
        )
        contract_digest = canonical_content_digest(
            "host-capability-contract", "1.0", contract.model_dump(mode="json")
        )
        runtime.put_host_capability_contract(
            contract,
            host_session_id=host.id,
            contract_digest=contract_digest,
            idempotency_key=f"contract-{suffix}",
        )
        catalog = CapabilityCatalog.issue(
            tenant_id=str(TENANT),
            catalog_id=CATALOG_DIGEST,
            employee_version_digest=version.digest,
            capabilities=(
                CapabilityDescriptor(
                    capability_id="orders.read",
                    display_name="Read orders",
                    description="Read order data",
                    invocation_kind="READ_ONLY",
                    input_schema_digest="c" * 64,
                    output_schema_digest="d" * 64,
                ),
            ),
            source_watermark=contract_digest,
            audience="codex",
            expires_at=expires,
        )
        _set_context(connection, principal)
        _snapshot(connection, principal, host.id, version.digest, context, catalog)
        print(
            json.dumps(
                {
                    "run_id": str(run.id),
                    "host_session_id": str(host.id),
                    "work_item_id": str(item.id),
                }
            )
        )
    engine.dispose()


if __name__ == "__main__":
    main()
