"""PostgreSQL authority for governed digital-employee lifecycle facts."""

from __future__ import annotations

import json
from collections.abc import Mapping
from datetime import datetime
from typing import Any
from uuid import UUID, uuid4

import sqlalchemy as sa
from mate_kernel.artifact.contracts import canonical_content_digest
from mate_tech_orchestrator.repositories.sql_models import (
    EmployeeAssignmentRecord,
    EmployeeDefinitionRecord,
    EmployeeInstanceRecord,
    EmployeePackageRecord,
    EmployeePolicyBindingRecord,
    EmployeeVersionRecord,
)
from mate_tech_orchestrator.repositories.sql_store import PostgreSQLAuthorityStore


class EmployeeResourceNotFound(LookupError):
    """The employee fact is absent or invisible in the current tenant."""


class EmployeeLifecycleConflict(RuntimeError):
    """An employee lifecycle state/version precondition was not met."""


class PublishedVersionImmutable(EmployeeLifecycleConflict):
    """A published employee version can only be superseded by a new version."""


class EmployeeIdempotencyConflict(EmployeeLifecycleConflict):
    """An employee mutation key was replayed with different content."""


def _mapping(result: Any) -> Mapping[str, Any] | None:
    return result.mappings().one_or_none()  # type: ignore[attr-defined,no-any-return]


def _definition(row: Mapping[str, Any]) -> EmployeeDefinitionRecord:
    return EmployeeDefinitionRecord(
        id=UUID(str(row["id"])),
        tenant_id=UUID(str(row["tenant_id"])),
        definition_key=str(row["definition_key"]),
        name=str(row["name"]),
        state=str(row["state"]),
        state_version=int(row["state_version"]),
        fact_digest=str(row["fact_digest"]),
    )


def _package(row: Mapping[str, Any]) -> EmployeePackageRecord:
    return EmployeePackageRecord(
        id=UUID(str(row["id"])),
        tenant_id=UUID(str(row["tenant_id"])),
        employee_definition_id=UUID(str(row["employee_definition_id"])),
        package_key=str(row["package_key"]),
        digest=str(row["digest"]),
        state=str(row["state"]),
    )


def _version(row: Mapping[str, Any]) -> EmployeeVersionRecord:
    previous = row.get("previous_version_id")
    return EmployeeVersionRecord(
        id=UUID(str(row["id"])),
        tenant_id=UUID(str(row["tenant_id"])),
        employee_definition_id=UUID(str(row["employee_definition_id"])),
        version_number=int(row["version_number"]),
        state=str(row["state"]),
        state_version=int(row["state_version"]),
        digest=str(row["digest"]),
        package_digest=str(row["package_digest"]),
        capabilities=frozenset(str(value) for value in row["capabilities"]),
        model_policy_digest=str(row["model_policy_digest"]),
        knowledge_policy_digest=str(row["knowledge_policy_digest"]),
        memory_policy_digest=str(row["memory_policy_digest"]),
        capability_catalog_digest=str(row["capability_catalog_digest"]),
        previous_version_id=None if previous is None else UUID(str(previous)),
    )


def _instance(row: Mapping[str, Any]) -> EmployeeInstanceRecord:
    return EmployeeInstanceRecord(
        id=UUID(str(row["id"])),
        tenant_id=UUID(str(row["tenant_id"])),
        employee_id=str(row["employee_id"]),
        employee_subject_id=UUID(str(row["employee_subject_id"])),
        employee_version_id=UUID(str(row["employee_version_id"])),
        employee_version_digest=str(row["employee_version_digest"]),
        state=str(row["state"]),
        state_version=int(row["state_version"]),
    )


def _assignment(row: Mapping[str, Any]) -> EmployeeAssignmentRecord:
    expires_at = row.get("expires_at")
    return EmployeeAssignmentRecord(
        id=UUID(str(row["id"])),
        tenant_id=UUID(str(row["tenant_id"])),
        assignment_key=str(row["assignment_key"]),
        employee_instance_id=UUID(str(row["employee_instance_id"])),
        human_subject_id=UUID(str(row["human_subject_id"])),
        digest=str(row["digest"]),
        authorization_digest=str(row["authorization_digest"]),
        policy_watermark=str(row["policy_watermark"]),
        relationship_watermark=str(row["relationship_watermark"]),
        revocation_watermark=str(row["revocation_watermark"]),
        granted_scopes=frozenset(str(value) for value in row["granted_scopes"]),
        state=str(row["state"]),
        state_version=int(row["state_version"]),
        expires_at=expires_at if isinstance(expires_at, datetime) else None,
    )


def _policy_binding(row: Mapping[str, Any]) -> EmployeePolicyBindingRecord:
    return EmployeePolicyBindingRecord(
        id=UUID(str(row["id"])),
        tenant_id=UUID(str(row["tenant_id"])),
        binding_key=str(row["binding_key"]),
        employee_instance_id=UUID(str(row["employee_instance_id"])),
        policy_version_digest=str(row["policy_version_digest"]),
        binding_digest=str(row["binding_digest"]),
        allowed_scopes=frozenset(str(value) for value in row["allowed_scopes"]),
        state=str(row["state"]),
        state_version=int(row["state_version"]),
    )


_VERSION_COLUMNS = (
    "id, tenant_id, employee_definition_id, version_number, state, state_version, "
    "digest, package_digest, capabilities, model_policy_digest, knowledge_policy_digest, "
    "memory_policy_digest, capability_catalog_digest, previous_version_id"
)


class EmployeeControlRepository(PostgreSQLAuthorityStore):
    def create_definition(
        self,
        *,
        definition_key: str,
        name: str,
        idempotency_key: str,
        principal: object,
    ) -> EmployeeDefinitionRecord:
        if not definition_key or not name or not idempotency_key:
            raise ValueError("definition key, name, and idempotency key are required")
        with self.transaction(principal) as actor:
            self.lock_idempotency(
                actor.tenant_id, "employee-definition", idempotency_key
            )
            existing = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT id, tenant_id, definition_key, name, state, state_version, fact_digest "
                        "FROM employee_definitions WHERE tenant_id = :tenant_id "
                        "AND idempotency_operation = 'create' AND idempotency_key = :key"
                    ),
                    {"tenant_id": actor.tenant_id, "key": idempotency_key},
                )
            )
            if existing is not None:
                if (str(existing["definition_key"]), str(existing["name"])) != (
                    definition_key,
                    name,
                ):
                    raise EmployeeIdempotencyConflict(
                        "employee definition key has different content"
                    )
                return _definition(existing)
            identifier = uuid4()
            digest = canonical_content_digest(
                "employee-definition",
                "1.0",
                {"id": str(identifier), "definition_key": definition_key, "name": name},
            )
            row = _mapping(
                self.session.execute(
                    sa.text(
                        "INSERT INTO employee_definitions "
                        "(id, tenant_id, natural_key, definition_key, name, state, state_version, "
                        "idempotency_operation, idempotency_key, fact_digest, created_by, updated_by) "
                        "VALUES (:id, :tenant_id, :natural_key, :definition_key, :name, 'DRAFT', 0, "
                        "'create', :idempotency_key, :digest, :actor, :actor) "
                        "RETURNING id, tenant_id, definition_key, name, state, state_version, fact_digest"
                    ),
                    {
                        "id": identifier,
                        "tenant_id": actor.tenant_id,
                        "natural_key": definition_key,
                        "definition_key": definition_key,
                        "name": name,
                        "idempotency_key": idempotency_key,
                        "digest": digest,
                        "actor": actor.human_id,
                    },
                )
            )
            if row is None:
                raise EmployeeResourceNotFound("employee definition was not persisted")
            return _definition(row)

    def register_package(
        self,
        *,
        employee_definition_id: UUID,
        package_key: str,
        digest: str,
        manifest_digest: str,
        signature_ref: str,
        sbom_digest: str,
        license_id: str,
        idempotency_key: str,
        principal: object,
    ) -> EmployeePackageRecord:
        with self.transaction(principal) as actor:
            self.lock_idempotency(actor.tenant_id, "employee-package", idempotency_key)
            existing = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT id, tenant_id, employee_definition_id, package_key, digest, state, "
                        "manifest_digest, signature_ref, sbom_digest, license_id "
                        "FROM employee_packages WHERE tenant_id = :tenant_id "
                        "AND idempotency_operation = 'register' AND idempotency_key = :key"
                    ),
                    {"tenant_id": actor.tenant_id, "key": idempotency_key},
                )
            )
            if existing is not None:
                if (
                    UUID(str(existing["employee_definition_id"])),
                    str(existing["package_key"]),
                    str(existing["digest"]),
                    str(existing["manifest_digest"]),
                    str(existing["signature_ref"]),
                    str(existing["sbom_digest"]),
                    str(existing["license_id"]),
                ) != (
                    employee_definition_id,
                    package_key,
                    digest,
                    manifest_digest,
                    signature_ref,
                    sbom_digest,
                    license_id,
                ):
                    raise EmployeeIdempotencyConflict(
                        "employee package key has different content"
                    )
                return _package(existing)
            row = _mapping(
                self.session.execute(
                    sa.text(
                        "INSERT INTO employee_packages "
                        "(id, tenant_id, natural_key, employee_definition_id, package_key, digest, "
                        "manifest_digest, signature_ref, sbom_digest, license_id, state, "
                        "idempotency_operation, idempotency_key, fact_digest, created_by, updated_by) "
                        "VALUES (:id, :tenant_id, :natural_key, :definition_id, :package_key, :digest, "
                        ":manifest_digest, :signature_ref, :sbom_digest, :license_id, 'VERIFIED', "
                        "'register', :idempotency_key, :digest, :actor, :actor) "
                        "RETURNING id, tenant_id, employee_definition_id, package_key, digest, state"
                    ),
                    {
                        "id": uuid4(),
                        "tenant_id": actor.tenant_id,
                        "natural_key": package_key,
                        "definition_id": employee_definition_id,
                        "package_key": package_key,
                        "digest": digest,
                        "manifest_digest": manifest_digest,
                        "signature_ref": signature_ref,
                        "sbom_digest": sbom_digest,
                        "license_id": license_id,
                        "idempotency_key": idempotency_key,
                        "actor": actor.human_id,
                    },
                )
            )
            if row is None:
                raise EmployeeResourceNotFound("employee package was not persisted")
            return _package(row)

    def create_version(
        self,
        *,
        definition_id: UUID,
        version_number: int,
        capabilities: frozenset[str],
        package_digest: str,
        model_policy_digest: str,
        knowledge_policy_digest: str,
        memory_policy_digest: str,
        capability_catalog_digest: str,
        idempotency_key: str,
        principal: object,
        previous_version_id: UUID | None = None,
    ) -> EmployeeVersionRecord:
        if version_number <= 0 or not capabilities:
            raise ValueError(
                "version number and capabilities must be positive/non-empty"
            )
        identifier = uuid4()
        payload = {
            "employee_definition_id": str(definition_id),
            "version_number": version_number,
            "capabilities": sorted(capabilities),
            "package_digest": package_digest,
            "model_policy_digest": model_policy_digest,
            "knowledge_policy_digest": knowledge_policy_digest,
            "memory_policy_digest": memory_policy_digest,
            "capability_catalog_digest": capability_catalog_digest,
            "previous_version_id": None
            if previous_version_id is None
            else str(previous_version_id),
        }
        digest = canonical_content_digest("employee-version", "1.0", payload)
        with self.transaction(principal) as actor:
            self.lock_idempotency(actor.tenant_id, "employee-version", idempotency_key)
            existing = _mapping(
                self.session.execute(
                    sa.text(
                        f"SELECT {_VERSION_COLUMNS} FROM employee_versions "
                        "WHERE tenant_id = :tenant_id AND idempotency_operation = 'create' "
                        "AND idempotency_key = :key"
                    ),
                    {"tenant_id": actor.tenant_id, "key": idempotency_key},
                )
            )
            if existing is not None:
                if str(existing["digest"]) != digest:
                    raise EmployeeIdempotencyConflict(
                        "employee version key has different content"
                    )
                return _version(existing)
            row = _mapping(
                self.session.execute(
                    sa.text(
                        "INSERT INTO employee_versions "
                        "(id, tenant_id, natural_key, employee_definition_id, version_number, state, "
                        "state_version, digest, package_digest, capabilities, model_policy_digest, "
                        "knowledge_policy_digest, memory_policy_digest, capability_catalog_digest, "
                        "previous_version_id, idempotency_operation, idempotency_key, fact_digest, "
                        "created_by, updated_by) VALUES "
                        "(:id, :tenant_id, :natural_key, :definition_id, :version_number, 'DRAFT', 0, "
                        ":digest, :package_digest, CAST(:capabilities AS jsonb), :model_digest, "
                        ":knowledge_digest, :memory_digest, :catalog_digest, :previous_id, 'create', "
                        ":idempotency_key, :digest, :actor, :actor) "
                        f"RETURNING {_VERSION_COLUMNS}"
                    ),
                    {
                        "id": identifier,
                        "tenant_id": actor.tenant_id,
                        "natural_key": f"{definition_id}:{version_number}",
                        "definition_id": definition_id,
                        "version_number": version_number,
                        "digest": digest,
                        "package_digest": package_digest,
                        "capabilities": json.dumps(sorted(capabilities)),
                        "model_digest": model_policy_digest,
                        "knowledge_digest": knowledge_policy_digest,
                        "memory_digest": memory_policy_digest,
                        "catalog_digest": capability_catalog_digest,
                        "previous_id": previous_version_id,
                        "idempotency_key": idempotency_key,
                        "actor": actor.human_id,
                    },
                )
            )
            if row is None:
                raise EmployeeResourceNotFound("employee version was not persisted")
            return _version(row)

    def get_version(self, version_id: UUID, principal: object) -> EmployeeVersionRecord:
        with self.transaction(principal) as actor:
            row = _mapping(
                self.session.execute(
                    sa.text(
                        f"SELECT {_VERSION_COLUMNS}, publish_idempotency_key FROM employee_versions "
                        "WHERE tenant_id = :tenant_id AND id = :id"
                    ),
                    {"tenant_id": actor.tenant_id, "id": version_id},
                )
            )
            if row is None:
                raise EmployeeResourceNotFound("employee version is not visible")
            return _version(row)

    def publish(
        self,
        *,
        version_id: UUID,
        expected_state_version: int,
        idempotency_key: str,
        principal: object,
    ) -> EmployeeVersionRecord:
        with self.transaction(principal) as actor:
            self.lock_idempotency(actor.tenant_id, "publish-version", idempotency_key)
            current = _mapping(
                self.session.execute(
                    sa.text(
                        f"SELECT {_VERSION_COLUMNS}, publish_idempotency_key FROM employee_versions "
                        "WHERE tenant_id = :tenant_id AND id = :id"
                    ),
                    {"tenant_id": actor.tenant_id, "id": version_id},
                )
            )
            if current is None:
                raise EmployeeResourceNotFound("employee version is not visible")
            if current["state"] == "PUBLISHED":
                if (
                    current["state_version"] == expected_state_version + 1
                    and current["publish_idempotency_key"] == idempotency_key
                ):
                    return _version(current)
                raise PublishedVersionImmutable(
                    "published employee version is immutable"
                )
            if (
                current["state"] != "DRAFT"
                or int(current["state_version"]) != expected_state_version
            ):
                raise EmployeeLifecycleConflict("employee version publish CAS failed")
            row = _mapping(
                self.session.execute(
                    sa.text(
                        "UPDATE employee_versions SET state = 'PUBLISHED', state_version = state_version + 1, "
                        "publish_idempotency_key = :idempotency_key, "
                        "updated_by = :actor WHERE tenant_id = :tenant_id AND id = :id "
                        "AND state = 'DRAFT' AND state_version = :expected "
                        f"RETURNING {_VERSION_COLUMNS}"
                    ),
                    {
                        "idempotency_key": idempotency_key,
                        "actor": actor.human_id,
                        "tenant_id": actor.tenant_id,
                        "id": version_id,
                        "expected": expected_state_version,
                    },
                )
            )
            if row is None:
                raise EmployeeLifecycleConflict("employee version publish CAS failed")
            return _version(row)

    def update_version(
        self,
        *,
        version_id: UUID,
        expected_state_version: int,
        changes: Mapping[str, str],
        idempotency_key: str,
        principal: object,
    ) -> EmployeeVersionRecord:
        allowed = {
            "model_policy_digest",
            "knowledge_policy_digest",
            "memory_policy_digest",
            "capability_catalog_digest",
        }
        if not changes or not set(changes) <= allowed:
            raise ValueError("only draft policy digest fields may be changed")
        with self.transaction(principal) as actor:
            self.lock_idempotency(actor.tenant_id, "update-version", idempotency_key)
            replay = _mapping(
                self.session.execute(
                    sa.text(
                        f"SELECT {_VERSION_COLUMNS} FROM employee_versions "
                        "WHERE tenant_id = :tenant_id AND idempotency_operation = 'update' "
                        "AND idempotency_key = :key"
                    ),
                    {"tenant_id": actor.tenant_id, "key": idempotency_key},
                )
            )
            if replay is not None:
                if (
                    UUID(str(replay["id"])) != version_id
                    or int(replay["state_version"]) != expected_state_version + 1
                    or any(
                        str(replay[name]) != value for name, value in changes.items()
                    )
                ):
                    raise EmployeeIdempotencyConflict(
                        "employee version update key has different content"
                    )
                return _version(replay)
            current = _mapping(
                self.session.execute(
                    sa.text(
                        f"SELECT {_VERSION_COLUMNS} FROM employee_versions "
                        "WHERE tenant_id = :tenant_id AND id = :id"
                    ),
                    {"tenant_id": actor.tenant_id, "id": version_id},
                )
            )
            if current is None:
                raise EmployeeResourceNotFound("employee version is not visible")
            if current["state"] == "PUBLISHED":
                raise PublishedVersionImmutable(
                    "published employee version is immutable"
                )
            if (
                current["state"] != "DRAFT"
                or int(current["state_version"]) != expected_state_version
            ):
                raise EmployeeLifecycleConflict("draft employee version CAS failed")
            values = dict(current)
            values.update(changes)
            digest = canonical_content_digest(
                "employee-version",
                "1.0",
                {
                    "employee_definition_id": str(values["employee_definition_id"]),
                    "version_number": int(values["version_number"]),
                    "capabilities": sorted(
                        str(item) for item in values["capabilities"]
                    ),
                    "package_digest": str(values["package_digest"]),
                    "model_policy_digest": str(values["model_policy_digest"]),
                    "knowledge_policy_digest": str(values["knowledge_policy_digest"]),
                    "memory_policy_digest": str(values["memory_policy_digest"]),
                    "capability_catalog_digest": str(
                        values["capability_catalog_digest"]
                    ),
                    "previous_version_id": None
                    if values.get("previous_version_id") is None
                    else str(values["previous_version_id"]),
                },
            )
            assignments = ", ".join(f"{name} = :{name}" for name in changes)
            row = _mapping(
                self.session.execute(
                    sa.text(
                        f"UPDATE employee_versions SET {assignments}, digest = :digest, "
                        "fact_digest = :digest, state_version = state_version + 1, "
                        "idempotency_operation = 'update', idempotency_key = :idempotency_key, "
                        "updated_by = :actor WHERE tenant_id = :tenant_id AND id = :id "
                        "AND state = 'DRAFT' AND state_version = :expected "
                        f"RETURNING {_VERSION_COLUMNS}"
                    ),
                    {
                        **changes,
                        "digest": digest,
                        "idempotency_key": idempotency_key,
                        "actor": actor.human_id,
                        "tenant_id": actor.tenant_id,
                        "id": version_id,
                        "expected": expected_state_version,
                    },
                )
            )
            if row is None:
                raise EmployeeLifecycleConflict("draft employee version CAS failed")
            return _version(row)

    def revise_policy(
        self,
        *,
        published_version_id: UUID,
        model_policy_digest: str,
        idempotency_key: str,
        principal: object,
    ) -> EmployeeVersionRecord:
        published = self.get_version(published_version_id, principal)
        if published.state != "PUBLISHED":
            raise EmployeeLifecycleConflict(
                "policy revision requires a published version"
            )
        with self.transaction(principal) as actor:
            self.lock_idempotency(
                actor.tenant_id,
                "employee-version-number",
                published.employee_definition_id,
            )
            next_version = self.session.execute(
                sa.text(
                    "SELECT COALESCE(max(version_number), 0) + 1 FROM employee_versions "
                    "WHERE tenant_id = :tenant_id AND employee_definition_id = :definition_id"
                ),
                {
                    "tenant_id": actor.tenant_id,
                    "definition_id": published.employee_definition_id,
                },
            ).scalar_one()  # type: ignore[attr-defined]
        return self.create_version(
            definition_id=published.employee_definition_id,
            version_number=int(next_version),
            capabilities=published.capabilities,
            package_digest=published.package_digest,
            model_policy_digest=model_policy_digest,
            knowledge_policy_digest=published.knowledge_policy_digest,
            memory_policy_digest=published.memory_policy_digest,
            capability_catalog_digest=published.capability_catalog_digest,
            previous_version_id=published.id,
            idempotency_key=idempotency_key,
            principal=principal,
        )

    def create_instance(
        self,
        *,
        employee_id: str,
        employee_subject_id: UUID,
        employee_version_id: UUID,
        employee_version_digest: str,
        idempotency_key: str,
        principal: object,
    ) -> EmployeeInstanceRecord:
        with self.transaction(principal) as actor:
            if employee_subject_id != actor.employee_id:
                raise ValueError("employee subject must come from current dual subject")
            version = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT id, digest, state FROM employee_versions WHERE tenant_id = :tenant_id "
                        "AND id = :id AND digest = :digest"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "id": employee_version_id,
                        "digest": employee_version_digest,
                    },
                )
            )
            if version is None or version["state"] != "PUBLISHED":
                raise ValueError(
                    "employee version digest is not the current published fact"
                )
            self.lock_idempotency(actor.tenant_id, "employee-instance", idempotency_key)
            existing = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT id, tenant_id, employee_id, employee_subject_id, employee_version_id, "
                        "employee_version_digest, state, state_version FROM employee_instances "
                        "WHERE tenant_id = :tenant_id AND idempotency_operation = 'create' "
                        "AND idempotency_key = :key"
                    ),
                    {"tenant_id": actor.tenant_id, "key": idempotency_key},
                )
            )
            if existing is not None:
                if (
                    str(existing["employee_id"]),
                    UUID(str(existing["employee_subject_id"])),
                    UUID(str(existing["employee_version_id"])),
                    str(existing["employee_version_digest"]),
                ) != (
                    employee_id,
                    employee_subject_id,
                    employee_version_id,
                    employee_version_digest,
                ):
                    raise EmployeeIdempotencyConflict(
                        "employee instance key has different content"
                    )
                return _instance(existing)
            identifier = uuid4()
            digest = canonical_content_digest(
                "employee-instance",
                "1.0",
                {
                    "id": str(identifier),
                    "employee_id": employee_id,
                    "employee_subject_id": str(employee_subject_id),
                    "employee_version_digest": employee_version_digest,
                },
            )
            row = _mapping(
                self.session.execute(
                    sa.text(
                        "INSERT INTO employee_instances "
                        "(id, tenant_id, natural_key, employee_id, employee_subject_id, employee_version_id, "
                        "employee_version_digest, state, state_version, idempotency_operation, idempotency_key, "
                        "fact_digest, created_by, updated_by) VALUES "
                        "(:id, :tenant_id, :natural_key, :employee_id, :employee_subject_id, :version_id, "
                        ":version_digest, 'ACTIVE', 0, 'create', :idempotency_key, :digest, :actor, :actor) "
                        "RETURNING id, tenant_id, employee_id, employee_subject_id, employee_version_id, "
                        "employee_version_digest, state, state_version"
                    ),
                    {
                        "id": identifier,
                        "tenant_id": actor.tenant_id,
                        "natural_key": employee_id,
                        "employee_id": employee_id,
                        "employee_subject_id": employee_subject_id,
                        "version_id": employee_version_id,
                        "version_digest": employee_version_digest,
                        "idempotency_key": idempotency_key,
                        "digest": digest,
                        "actor": actor.human_id,
                    },
                )
            )
            if row is None:
                raise EmployeeResourceNotFound("employee instance was not persisted")
            return _instance(row)

    def assign(
        self,
        *,
        assignment_key: str,
        employee_instance_id: UUID,
        human_subject_id: UUID,
        authorization_digest: str,
        policy_watermark: str,
        relationship_watermark: str,
        revocation_watermark: str,
        granted_scopes: frozenset[str],
        idempotency_key: str,
        principal: object,
        expires_at: datetime | None = None,
    ) -> EmployeeAssignmentRecord:
        if not granted_scopes:
            raise ValueError("assignment grants must be non-empty")
        with self.transaction(principal) as actor:
            if (
                human_subject_id != actor.human_id
                or authorization_digest != actor.authorization_digest
                or policy_watermark != actor.policy_watermark
                or relationship_watermark != actor.relationship_watermark
                or revocation_watermark != actor.revocation_watermark
            ):
                raise ValueError(
                    "assignment authority must match the current dual subject"
                )
            self.lock_idempotency(
                actor.tenant_id, "employee-assignment", idempotency_key
            )
            existing = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT id, tenant_id, assignment_key, employee_instance_id, human_subject_id, "
                        "digest, authorization_digest, policy_watermark, relationship_watermark, "
                        "revocation_watermark, granted_scopes, state, state_version, expires_at "
                        "FROM employee_assignments WHERE tenant_id = :tenant_id "
                        "AND idempotency_operation = 'create' AND idempotency_key = :key"
                    ),
                    {"tenant_id": actor.tenant_id, "key": idempotency_key},
                )
            )
            if existing is not None:
                if (
                    str(existing["assignment_key"]),
                    UUID(str(existing["employee_instance_id"])),
                    UUID(str(existing["human_subject_id"])),
                    str(existing["authorization_digest"]),
                    str(existing["policy_watermark"]),
                    str(existing["relationship_watermark"]),
                    str(existing["revocation_watermark"]),
                    frozenset(str(value) for value in existing["granted_scopes"]),
                    existing.get("expires_at"),
                ) != (
                    assignment_key,
                    employee_instance_id,
                    human_subject_id,
                    authorization_digest,
                    policy_watermark,
                    relationship_watermark,
                    revocation_watermark,
                    granted_scopes,
                    expires_at,
                ):
                    raise EmployeeIdempotencyConflict(
                        "employee assignment key has different content"
                    )
                return _assignment(existing)
            identifier = uuid4()
            digest = canonical_content_digest(
                "employee-assignment",
                "1.0",
                {
                    "id": str(identifier),
                    "assignment_key": assignment_key,
                    "employee_instance_id": str(employee_instance_id),
                    "human_subject_id": str(human_subject_id),
                    "authorization_digest": authorization_digest,
                    "policy_watermark": policy_watermark,
                    "relationship_watermark": relationship_watermark,
                    "revocation_watermark": revocation_watermark,
                    "granted_scopes": sorted(granted_scopes),
                    "expires_at": expires_at,
                },
            )
            row = _mapping(
                self.session.execute(
                    sa.text(
                        "INSERT INTO employee_assignments "
                        "(id, tenant_id, natural_key, assignment_key, employee_instance_id, human_subject_id, "
                        "digest, authorization_digest, policy_watermark, relationship_watermark, "
                        "revocation_watermark, granted_scopes, state, state_version, expires_at, idempotency_operation, "
                        "idempotency_key, fact_digest, created_by, updated_by) VALUES "
                        "(:id, :tenant_id, :natural_key, :assignment_key, :instance_id, :human_id, :digest, "
                        ":authorization_digest, :policy_watermark, :relationship_watermark, :revocation_watermark, "
                        "CAST(:granted_scopes AS jsonb), "
                        "'ACTIVE', 0, :expires_at, 'create', :idempotency_key, :digest, :actor, :actor) "
                        "RETURNING id, tenant_id, assignment_key, employee_instance_id, human_subject_id, "
                        "digest, authorization_digest, policy_watermark, relationship_watermark, "
                        "revocation_watermark, granted_scopes, state, state_version, expires_at"
                    ),
                    {
                        "id": identifier,
                        "tenant_id": actor.tenant_id,
                        "natural_key": assignment_key,
                        "assignment_key": assignment_key,
                        "instance_id": employee_instance_id,
                        "human_id": human_subject_id,
                        "digest": digest,
                        "authorization_digest": authorization_digest,
                        "policy_watermark": policy_watermark,
                        "relationship_watermark": relationship_watermark,
                        "revocation_watermark": revocation_watermark,
                        "granted_scopes": json.dumps(sorted(granted_scopes)),
                        "expires_at": expires_at,
                        "idempotency_key": idempotency_key,
                        "actor": actor.human_id,
                    },
                )
            )
            if row is None:
                raise EmployeeResourceNotFound("employee assignment was not persisted")
            return _assignment(row)

    def get_assignment(
        self, assignment_id: UUID, principal: object
    ) -> EmployeeAssignmentRecord:
        with self.transaction(principal) as actor:
            row = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT id, tenant_id, assignment_key, employee_instance_id, human_subject_id, "
                        "digest, authorization_digest, policy_watermark, relationship_watermark, "
                        "revocation_watermark, granted_scopes, state, state_version, expires_at "
                        "FROM employee_assignments WHERE tenant_id = :tenant_id AND id = :id"
                    ),
                    {"tenant_id": actor.tenant_id, "id": assignment_id},
                )
            )
            if row is None:
                raise EmployeeResourceNotFound("employee assignment is not visible")
            return _assignment(row)

    def bind_policy(
        self,
        *,
        binding_key: str,
        employee_instance_id: UUID,
        policy_version_digest: str,
        allowed_scopes: frozenset[str],
        idempotency_key: str,
        principal: object,
    ) -> EmployeePolicyBindingRecord:
        if not allowed_scopes:
            raise ValueError("policy binding scopes must be non-empty")
        with self.transaction(principal) as actor:
            owned_instance = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT id FROM employee_instances WHERE tenant_id = :tenant_id "
                        "AND id = :instance_id AND employee_subject_id = :employee_id "
                        "AND state = 'ACTIVE'"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "instance_id": employee_instance_id,
                        "employee_id": actor.employee_id,
                    },
                )
            )
            if owned_instance is None:
                raise EmployeeResourceNotFound(
                    "policy binding employee instance is not owned by the current subject"
                )
            self.lock_idempotency(
                actor.tenant_id, "employee-policy-binding", idempotency_key
            )
            existing = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT id, tenant_id, binding_key, employee_instance_id, policy_version_digest, "
                        "binding_digest, allowed_scopes, state, state_version FROM employee_policy_bindings "
                        "WHERE tenant_id = :tenant_id AND idempotency_operation = 'bind' AND idempotency_key = :key"
                    ),
                    {"tenant_id": actor.tenant_id, "key": idempotency_key},
                )
            )
            if existing is not None:
                if (
                    str(existing["binding_key"]),
                    UUID(str(existing["employee_instance_id"])),
                    str(existing["policy_version_digest"]),
                    frozenset(str(value) for value in existing["allowed_scopes"]),
                ) != (
                    binding_key,
                    employee_instance_id,
                    policy_version_digest,
                    allowed_scopes,
                ):
                    raise EmployeeIdempotencyConflict(
                        "employee policy binding key has different content"
                    )
                return _policy_binding(existing)
            identifier = uuid4()
            digest = canonical_content_digest(
                "employee-policy-binding",
                "1.0",
                {
                    "id": str(identifier),
                    "binding_key": binding_key,
                    "employee_instance_id": str(employee_instance_id),
                    "policy_version_digest": policy_version_digest,
                    "allowed_scopes": sorted(allowed_scopes),
                },
            )
            row = _mapping(
                self.session.execute(
                    sa.text(
                        "INSERT INTO employee_policy_bindings "
                        "(id, tenant_id, natural_key, binding_key, employee_instance_id, policy_version_digest, "
                        "binding_digest, allowed_scopes, state, state_version, idempotency_operation, "
                        "idempotency_key, fact_digest, created_by, updated_by) VALUES "
                        "(:id, :tenant_id, :natural_key, :binding_key, :instance_id, :policy_digest, "
                        ":digest, CAST(:scopes AS jsonb), 'ACTIVE', 0, 'bind', :key, :digest, :actor, :actor) "
                        "RETURNING id, tenant_id, binding_key, employee_instance_id, policy_version_digest, "
                        "binding_digest, allowed_scopes, state, state_version"
                    ),
                    {
                        "id": identifier,
                        "tenant_id": actor.tenant_id,
                        "natural_key": binding_key,
                        "binding_key": binding_key,
                        "instance_id": employee_instance_id,
                        "policy_digest": policy_version_digest,
                        "digest": digest,
                        "scopes": json.dumps(sorted(allowed_scopes)),
                        "key": idempotency_key,
                        "actor": actor.human_id,
                    },
                )
            )
            if row is None:
                raise EmployeeResourceNotFound(
                    "employee policy binding was not persisted"
                )
            return _policy_binding(row)


__all__ = [
    "EmployeeControlRepository",
    "EmployeeIdempotencyConflict",
    "EmployeeLifecycleConflict",
    "EmployeeResourceNotFound",
    "PublishedVersionImmutable",
]
