"""Sprint minimal control-plane/runtime service used for PI workflow smoke validation."""

from __future__ import annotations

import json
import re
from copy import deepcopy
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from http.server import BaseHTTPRequestHandler, HTTPServer
from threading import Lock
from typing import Final, cast
from urllib.parse import urlparse
from uuid import uuid4

API_ROOTS: Final = (
    "/api/v1/m01",
    "/api/v1/m12",
    "/api/v1/m13",
    "/api/v1/m02",
    "/api/v1/m03",
    "/api/v1/m04",
    "/api/v1/m07",
    "/api/v1/m08",
    "/api/v1/m09",
    "/api/v1/m10",
)
ALLOWED_SUBJECT_PAIRS: Final = {
    ("tenant-1", "human-1", "employee-1"),
    ("tenant-2", "human-2", "employee-2"),
}
LEASE_ENDPOINTS: Final = {"executionlease", "runtimecommand"}
LEASE_DEFAULT_TTL_SECONDS: Final = 180
LEASE_TTL_MIN_SECONDS: Final = 1
LEASE_TTL_MAX_SECONDS: Final = 3600
IDEMPOTENCY_HEADER: Final = "Idempotency-Key"
CHECKPOINT_SENSITIVE_FIELDS: Final = {"access_token", "bearer_token", "refresh_token", "token"}
M02_ROOT: Final = "/api/v1/m02"
M02_CREATE_PROTECTED_FIELDS: Final = {
    "collection",
    "created_at",
    "id",
    "lease_epoch",
    "lease_expires_at",
    "recovered_at",
    "recovery_status",
    "replay_count",
    "replay_status",
    "retired_at",
    "updated_at",
    "version",
}
M02_UPDATE_PROTECTED_FIELDS: Final = {
    "recovered_at",
    "recovery_status",
    "replay_count",
    "replay_status",
    "retired_at",
    "version",
}
SERVER_CONTROLLED_FIELDS: Final = {
    "id",
    "tenant",
    "tenant_id",
    "collection",
    "module",
    "module_name",
    "scope",
    "operations",
    "lease_epoch",
    "created_at",
    "updated_at",
    "lease_expires_at",
    "recovered_at",
    "recovery_status",
    "replay_count",
    "retired_at",
    "version",
}


@dataclass(frozen=True)
class ApiProjection:
    module_id: str
    module_name: str
    scope: str


MODULES: dict[str, ApiProjection] = {
    "/api/v1/m01": ApiProjection(module_id="m01", module_name="Identity Profile", scope="control-plane"),
    "/api/v1/m12": ApiProjection(module_id="m12", module_name="Organization Access", scope="authorization"),
    "/api/v1/m13": ApiProjection(module_id="m13", module_name="Tenant Configuration", scope="configuration"),
    "/api/v1/m02": ApiProjection(module_id="m02", module_name="Runtime State", scope="runtime"),
    "/api/v1/m03": ApiProjection(module_id="m03", module_name="Artifact & Approval", scope="governance"),
    "/api/v1/m04": ApiProjection(module_id="m04", module_name="Applications & Outputs", scope="application"),
    "/api/v1/m07": ApiProjection(module_id="m07", module_name="Skills & Capability", scope="capability"),
    "/api/v1/m08": ApiProjection(module_id="m08", module_name="MCP & Host Control", scope="mcp"),
    "/api/v1/m09": ApiProjection(module_id="m09", module_name="Action & Workflow", scope="orchestration"),
    "/api/v1/m10": ApiProjection(module_id="m10", module_name="Data Knowledge", scope="data"),
}

MODULE_OPERATIONS: Final = {
    "/api/v1/m02": [
        "runtime_status",
        "runtime_lifecycle",
        "lease_validation",
        "checkpoint_trace",
        "dlq_view",
    ],
    "/api/v1/m03": [
        "artifact_lifecycle",
        "approval_lifecycle",
        "receipt_traceability",
        "outcome_bundle",
    ],
    "/api/v1/m04": [
        "application_lifecycle",
        "artifact_output_packaging",
        "marketplace_lifecycle",
        "installation_lifecycle",
    ],
    "/api/v1/m07": [
        "skill_catalog",
        "capability_binding",
        "evaluation_lifecycle",
        "consumer_binding",
    ],
    "/api/v1/m08": [
        "mcp_server_definition",
        "mcp_server_instance",
        "tool_definition",
        "resource_definition",
        "prompt_definition",
        "schema_snapshot",
        "auth_profile_binding",
        "mcp_route",
        "capability_catalog_projection",
        "consumer_binding",
        "compatibility_test",
    ],
    "/api/v1/m09": [
        "action_lifecycle",
        "workflow_lifecycle",
        "orchestration_plan_lifecycle",
    ],
    "/api/v1/m10": [
        "datasource_lifecycle",
        "dataconnector_lifecycle",
        "dataproduct_lifecycle",
        "knowledge_lifecycle",
    ],
}

RUNTIME_COLLECTIONS: Final = {
    "businesssession",
    "workitem",
    "employeerun",
    "subrun",
    "hostsession",
    "executionlease",
    "runcheckpoint",
    "runtimecommand",
    "capabilityavailabilityprojection",
    "inboxoutboxdlqview",
}

M01_COLLECTIONS: Final = {
    "myworkview",
    "preferencecandidate",
    "savedviewfavorite",
    "userconsentrecord",
    "usercontextprojection",
    "useremployeerelationship",
    "userpreferenceset",
    "userprofile",
}

M12_COLLECTIONS: Final = {
    "accessreviewcampaign",
    "delegationgrant",
    "dynamicrole",
    "humanuser",
    "identitylinksession",
    "organizationunit",
    "permissiondefinition",
    "permissionpackage",
    "policydefinitionversion",
    "positiongroup",
    "relationshiptuple",
    "roleassignment",
    "serviceprincipal",
    "sodrule",
}

M13_COLLECTIONS: Final = {
    "configrelease",
    "configschema",
    "configvalueoverride",
    "dictionarytaxonomy",
    "featureflag",
    "notificationchannelwebhook",
    "notificationtemplate",
    "quotabudget",
    "retentiondataresidencypolicy",
    "tenant",
    "tenantdomainbrand",
    "themelocale",
}

ARTIFACT_COLLECTIONS: Final = {
    "artifacttypeschema",
    "artifactenvelope",
    "evidencebundle",
    "reportartifact",
    "actionplan",
    "approvalrequest",
    "approvalrecord",
    "decisionrecord",
    "executionreceipt",
    "artifactrepresentation",
    "retentionlegalhold",
}

APPLICATION_COLLECTIONS: Final = {
    "applicationdefinition",
    "applicationversionmanifest",
    "applicationpackagerelease",
    "templatedefinitionversion",
    "outputprofile",
    "pageformdashboard",
    "mcpappuiextension",
    "pluginconnector",
    "marketplaceentry",
    "applicationinstallplan",
    "applicationinstance",
    "subscriptionreview",
}

SKILL_COLLECTIONS: Final = {
    "capabilitydefinition",
    "skilldefinition",
    "skillversion",
    "skillinputoutputschema",
    "skilldependencybinding",
    "skilltestsuite",
    "skillevaluationrun",
    "skillpackagerelease",
    "skillconsumerbinding",
}

M08_COLLECTIONS: Final = {
    "mcpserverdefinition",
    "mcpserverinstance",
    "tooldefinition",
    "resourcedefinition",
    "promptdefinition",
    "schemasnapshot",
    "authprofilecredentialbinding",
    "mcproute",
    "capabilitycatalogprojection",
    "consumerbinding",
    "mcpcompatibilitytest",
}

M09_COLLECTIONS: Final = {
    "actiondefinition",
    "actionversion",
    "ontologyactionbinding",
    "actionimplementationbinding",
    "actionriskpolicy",
    "prepostcondition",
    "compensationdefinition",
    "intelligentorchestrationdefinitionversion",
    "orchestrationplan",
    "workflowdefinitionversion",
    "workflownodeedge",
    "triggerschedule",
    "workflowexecution",
    "activityledgerinbox",
}

M10_COLLECTIONS: Final = {
    "datasourcedefinition",
    "dataconnector",
    "dataconnection",
    "dataassetdataset",
    "dataproduct",
    "fieldsemanticmapping",
    "pipelinedefinitionversion",
    "pipelinerun",
    "dataqualityruleresult",
    "knowledgebase",
    "governedsourcedocument",
    "knowledgechunkindexsnapshot",
    "knowledgegraphprojection",
    "federatedquerytemplate",
    "queryexecutionevidence",
    "lineageimpactview",
}

ALLOWED_OPERATIONS: Final = ("create", "read", "update", "retire")
ALLOWED_TRANSITIONS: Final = {
    "created": {"active", "failed", "retired"},
    "active": {"completed", "failed", "retired"},
    "completed": {"retired"},
    "failed": {"active", "retired"},
    "retired": set(),
}


def _to_utc_iso(now: datetime | None = None) -> str:
    current = now or datetime.now(UTC)
    return current.isoformat()


def _normalize_payload_signature(payload: dict[str, object]) -> str:
    """
    Stable signature for idempotent request replay.
    """
    return json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def _normalize_update_signature(payload: dict[str, object]) -> str:
    """Exclude the transport-level CAS hint from replay identity.

    Clients may re-read a record before replaying the same idempotency key;
    the expected version then differs even though the requested mutation is
    the same. The server still validates CAS on the first execution.
    """
    comparable = dict(payload)
    comparable.pop("expected_version", None)
    return _normalize_payload_signature(comparable)


def _parse_tenant_payload(payload: dict[str, object], tenant_id: str) -> tuple[dict[str, object], str]:
    """
    Enforce tenant binding on writes.
    """
    if "tenant" in payload and "tenant_id" in payload and str(payload["tenant"]) != str(payload["tenant_id"]):
        raise ValueError("TENANT_SCOPE_MISMATCH")
    tenant_candidate = payload.get("tenant_id", payload.get("tenant", tenant_id))
    if tenant_candidate is None:
        candidate_payload = dict(payload)
        tenant_value = tenant_id
    else:
        tenant_value = str(tenant_candidate)
        if tenant_value != tenant_id:
            raise ValueError("TENANT_SCOPE_MISMATCH")
        candidate_payload = dict(payload)
        candidate_payload.pop("tenant", None)
        candidate_payload.pop("tenant_id", None)
    return candidate_payload, tenant_value


def _filter_client_payload(payload: dict[str, object]) -> dict[str, object]:
    """Remove server-controlled fields from mutable fields supplied by clients."""
    return {key: value for key, value in payload.items() if key not in SERVER_CONTROLLED_FIELDS}


def _normalize_lease_ttl(payload: dict[str, object], *, fallback_ttl: int | str | None = None) -> int:
    ttl_source = payload.get("lease_ttl_seconds")
    if ttl_source is None:
        ttl_source = fallback_ttl if fallback_ttl is not None else LEASE_DEFAULT_TTL_SECONDS

    if not isinstance(ttl_source, int | str):
        raise ValueError("INVALID_LEASE_TTL")  # noqa: TRY004 -- HTTP dispatch maps ValueError to 400

    try:
        ttl_value = int(ttl_source)
    except (TypeError, ValueError) as exc:
        raise ValueError("INVALID_LEASE_TTL") from exc

    if ttl_value < LEASE_TTL_MIN_SECONDS or ttl_value > LEASE_TTL_MAX_SECONDS:
        raise ValueError("INVALID_LEASE_TTL")
    return ttl_value


def _stored_int(value: object) -> int:
    """Convert an integer field retained in the in-memory record store.

    Records are assembled from JSON-compatible values, while the store-owned
    counters are integers. Narrowing the JSON union here keeps the mutation
    paths typed without weakening the record representation to ``Any``.
    """
    return int(cast(int | float | str | bytes | bytearray, value))


def _json_response(payload: dict[str, object], status: int = 200) -> tuple[bytes, str]:
    body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    return body, f"{status}"


def _validate_dual_subject_headers(headers) -> tuple[bool, str, str]:
    tenant_id = headers.get("X-Tenant-Id")
    human_subject = headers.get("X-Human-Subject")
    employee_subject = headers.get("X-Employee-Subject")

    tenant_id = tenant_id.strip() if isinstance(tenant_id, str) else None
    human_subject = human_subject.strip() if isinstance(human_subject, str) else None
    employee_subject = employee_subject.strip() if isinstance(employee_subject, str) else None

    missing = [
        key
        for key, value in (
            ("X-Tenant-Id", tenant_id),
            ("X-Human-Subject", human_subject),
            ("X-Employee-Subject", employee_subject),
        )
        if not value
    ]
    if missing:
        return False, ", ".join(missing), ""
    if (tenant_id, human_subject, employee_subject) not in ALLOWED_SUBJECT_PAIRS:
        return False, "POLICY_DENIED", tenant_id or ""
    return True, "", tenant_id or ""


def _normalize_path(path: str) -> str:
    if not path or path == "/":
        return path
    return path.rstrip("/")


def _normalize_collection(value: str) -> str:
    normalized = re.sub(r"[^a-z0-9]+", "", value.lower())
    replacements = {
        "businesssession": "businesssession",
        "workitem": "workitem",
        "employeerun": "employeerun",
        "subrun": "subrun",
        "hostsession": "hostsession",
        "executionlease": "executionlease",
        "runcheckpoint": "runcheckpoint",
        "runtimecommand": "runtimecommand",
        "capabilityavailabilityprojection": "capabilityavailabilityprojection",
        "inboxoutboxdlqview": "inboxoutboxdlqview",
        "artifacttypeschema": "artifacttypeschema",
        "artifactenvelope": "artifactenvelope",
        "evidencebundle": "evidencebundle",
        "reportartifact": "reportartifact",
        "approvalrequest": "approvalrequest",
        "approvalrecord": "approvalrecord",
        "decisionrecord": "decisionrecord",
        "executionreceipt": "executionreceipt",
        "artifactrepresentation": "artifactrepresentation",
        "retentionlegalhold": "retentionlegalhold",
        "applicationdefinition": "applicationdefinition",
        "applicationversionmanifest": "applicationversionmanifest",
        "applicationpackagerelease": "applicationpackagerelease",
        "templatedefinitionversion": "templatedefinitionversion",
        "outputprofile": "outputprofile",
        "pageformdashboard": "pageformdashboard",
        "mcpappuiextension": "mcpappuiextension",
        "pluginconnector": "pluginconnector",
        "marketplaceentry": "marketplaceentry",
        "applicationinstallplan": "applicationinstallplan",
        "applicationinstance": "applicationinstance",
        "subscriptionreview": "subscriptionreview",
        "capabilitydefinition": "capabilitydefinition",
        "skilldefinition": "skilldefinition",
        "skillversion": "skillversion",
        "skillinputoutputschema": "skillinputoutputschema",
        "skilldependencybinding": "skilldependencybinding",
        "skilltestsuite": "skilltestsuite",
        "skillevaluationrun": "skillevaluationrun",
        "skillpackagerelease": "skillpackagerelease",
        "skillconsumerbinding": "skillconsumerbinding",
        "datasourcedefinition": "datasourcedefinition",
        "dataconnector": "dataconnector",
        "dataconnection": "dataconnection",
        "dataassetdataset": "dataassetdataset",
        "dataproduct": "dataproduct",
        "fieldsemanticmapping": "fieldsemanticmapping",
        "pipelinedefinitionversion": "pipelinedefinitionversion",
        "pipelinerun": "pipelinerun",
        "dataqualityruleresult": "dataqualityruleresult",
        "knowledgebase": "knowledgebase",
        "governedsourcedocument": "governedsourcedocument",
        "knowledgechunkindexsnapshot": "knowledgechunkindexsnapshot",
        "knowledgegraphprojection": "knowledgegraphprojection",
        "federatedquerytemplate": "federatedquerytemplate",
        "queryexecutionevidence": "queryexecutionevidence",
        "lineageimpactview": "lineageimpactview",
    }
    return replacements.get(normalized, normalized)


def _payload(module_root: str, details: bool = False) -> dict[str, object]:
    projection = MODULES[module_root]
    base: dict[str, object] = {
        "module": projection.module_id,
        "module_name": projection.module_name,
        "scope": projection.scope,
        "operations": MODULE_OPERATIONS.get(module_root, ALLOWED_OPERATIONS),
    }
    if details:
        base["operations"] = list(ALLOWED_OPERATIONS)
        base["module_root"] = module_root
    return base


def _normalize_parts(path: str) -> list[str]:
    return [part for part in path.split("/") if part]


def _allowed_methods_for_path(path_parts: list[str]) -> tuple[bool, tuple[str, ...]]:
    if len(path_parts) == 3 and path_parts[:2] == ["api", "v1"]:
        return True, ("GET",)

    if len(path_parts) == 4 and path_parts[:2] == ["api", "v1"]:
        return True, ("GET", "POST")

    if len(path_parts) == 5 and path_parts[:2] == ["api", "v1"]:
        return True, ("GET", "PUT", "DELETE")

    return False, ()


class _InMemoryStore:
    def __init__(self) -> None:
        self._lock = Lock()
        self._data: dict[str, dict[str, dict[str, dict[str, object]]]] = {}
        self._create_idempotency_index: dict[tuple[str, str, str, str], dict[str, object]] = {}
        self._update_idempotency_index: dict[tuple[str, str, str, str, str], dict[str, object]] = {}
        self._retire_idempotency_index: dict[
            tuple[str, str, str, str, str], dict[str, object]
        ] = {}

    def get_module(self, module_root: str, collection: str) -> dict[str, dict[str, object]]:
        self._data.setdefault(module_root, {})
        module = self._data[module_root]
        return module.setdefault(collection, {})

    def list_collection(self, module_root: str, collection: str, tenant_id: str) -> list[dict[str, object]]:
        with self._lock:
            return [
                record
                for record in self.get_module(module_root, collection).values()
                if str(record.get("tenant_id", "")) == tenant_id
                and not (
                    module_root == M02_ROOT
                    and str(record.get("status", "created")) not in {"created", "active"}
                )
            ]

    def create(
        self,
        module_root: str,
        collection: str,
        payload: dict[str, object],
        tenant_id: str,
        idempotency_key: str | None = None,
    ) -> tuple[dict[str, object], bool]:
        with self._lock:
            normalized_idempotency = idempotency_key.strip() if isinstance(idempotency_key, str) else None
            if module_root == M02_ROOT and not normalized_idempotency:
                raise ValueError("IDEMPOTENCY_KEY_REQUIRED")
            payload, tenant_value = _parse_tenant_payload(payload, tenant_id)
            if module_root == M02_ROOT:
                protected = M02_CREATE_PROTECTED_FIELDS.intersection(payload)
                invalid_status = payload.get("status") not in {None, "created"}
                if protected or invalid_status:
                    raise ValueError("SERVER_CONTROLLED_FIELD")
            if module_root == "/api/v1/m03" and payload.get("status") not in {None, "created"}:
                raise ValueError("SERVER_CONTROLLED_FIELD")
            payload = _filter_client_payload(payload)
            payload.pop("status", None)
            if collection == "runcheckpoint" and CHECKPOINT_SENSITIVE_FIELDS.intersection(payload):
                raise ValueError("SENSITIVE_STATE_FORBIDDEN")
            if collection in LEASE_ENDPOINTS and "expected_lease_epoch" in payload:
                raise ValueError("LEASE_EPOCH_NOT_ALLOWED_ON_CREATE")
            if normalized_idempotency:
                cache_key = (module_root, collection, tenant_value, normalized_idempotency)
                cached = self._create_idempotency_index.get(cache_key)
                if (
                    cached is not None
                    and str(cached.get("tenant_id", "")) == tenant_value
                ):
                    if cached.get("payload_signature") == _normalize_payload_signature(payload):
                        snapshot = cached.get("record_snapshot")
                        if isinstance(snapshot, dict):
                            return deepcopy(snapshot), True
                    raise ValueError("IDEMPOTENCY_KEY_MISMATCH")

            lease_ttl = None
            lease_epoch = 1
            if collection in LEASE_ENDPOINTS:
                lease_ttl = _normalize_lease_ttl(payload)
                recovery_of = payload.get("recovery_of")
                if recovery_of is not None:
                    previous = self.get_module(module_root, collection).get(str(recovery_of))
                    if previous is None or str(previous.get("tenant_id", "")) != tenant_value:
                        raise ValueError("LEASE_RECOVERY_NOT_FOUND")
                    if not self._is_lease_expired(previous):
                        raise ValueError("LEASE_RECOVERY_NOT_ALLOWED")
                    if payload.get("run_id") is not None and previous.get("run_id") != payload.get("run_id"):
                        raise ValueError("LEASE_RECOVERY_RUN_MISMATCH")
                    if previous.get("recovery_status") == "recovered":
                        raise ValueError("LEASE_RECOVERY_NOT_ALLOWED")
                    lease_epoch = _stored_int(previous.get("lease_epoch", 1)) + 1

            object_id = str(uuid4())
            now = datetime.now(UTC)
            record: dict[str, object] = {
                "id": object_id,
                "collection": collection,
                "status": "created",
                "lease_epoch": lease_epoch,
                "tenant_id": tenant_value,
                "created_at": _to_utc_iso(now),
                "updated_at": _to_utc_iso(now),
                "version": 1,
                **payload,
            }
            if collection in LEASE_ENDPOINTS:
                self._set_lease_fields(record, cast(int, lease_ttl), now)
            self.get_module(module_root, collection)[object_id] = record
            if normalized_idempotency:
                self._create_idempotency_index[(module_root, collection, tenant_value, normalized_idempotency)] = {
                    "object_id": object_id,
                    "tenant_id": tenant_value,
                    "payload_signature": _normalize_payload_signature(payload),
                    "record_snapshot": deepcopy(record),
                }
            if collection in LEASE_ENDPOINTS and payload.get("recovery_of") is not None:
                previous = self.get_module(module_root, collection).get(str(payload["recovery_of"]))
                if previous is not None:
                    previous["recovery_status"] = "recovered"
                    previous["recovered_at"] = _to_utc_iso(now)
            return record, False

    def read(self, module_root: str, collection: str, object_id: str, tenant_id: str) -> dict[str, object] | None:
        with self._lock:
            record = self.get_module(module_root, collection).get(object_id)
            if not self._validate_tenant(tenant_id, record):
                return None
            return record

    def update(
        self,
        module_root: str,
        collection: str,
        object_id: str,
        payload: dict[str, object],
        tenant_id: str,
        idempotency_key: str | None = None,
    ) -> tuple[dict[str, object] | None, bool]:
        with self._lock:
            normalized_idempotency = idempotency_key.strip() if isinstance(idempotency_key, str) else None
            if module_root == M02_ROOT and not normalized_idempotency:
                raise ValueError("IDEMPOTENCY_KEY_REQUIRED")
            module = self.get_module(module_root, collection)
            record = module.get(object_id)

            payload, _ = _parse_tenant_payload(payload, tenant_id)
            if module_root == M02_ROOT and M02_UPDATE_PROTECTED_FIELDS.intersection(payload):
                raise ValueError("SERVER_CONTROLLED_FIELD")
            payload = _filter_client_payload(payload)
            if collection == "runcheckpoint":
                raise ValueError("IMMUTABLE_CHECKPOINT")

            if collection == "inboxoutboxdlqview" and not normalized_idempotency and "action" in payload:
                raise ValueError("IDEMPOTENCY_KEY_REQUIRED")
            if collection == "inboxoutboxdlqview" and "action" not in payload:
                raise ValueError("DLQ_ACTION_REQUIRED")
            request_signature = _normalize_update_signature(payload)
            if normalized_idempotency:
                update_key = (module_root, collection, tenant_id, object_id, normalized_idempotency)
                cached_update = self._update_idempotency_index.get(update_key)
                if cached_update is not None:
                    if cached_update.get("payload_signature") == request_signature:
                        snapshot = cached_update.get("record_snapshot")
                        if isinstance(snapshot, dict):
                            if collection in LEASE_ENDPOINTS:
                                if record is None or not self._validate_tenant(tenant_id, record):
                                    return None, False
                                if str(snapshot.get("lease_epoch")) != str(record.get("lease_epoch")):
                                    raise ValueError("LEASE_EPOCH_MISMATCH")
                                if self._is_lease_expired(record):
                                    raise ValueError("LEASE_EXPIRED")
                            return deepcopy(snapshot), True
                    raise ValueError("IDEMPOTENCY_KEY_MISMATCH")

            if not self._validate_tenant(tenant_id, record):
                return None, False
            if record is None:
                return None, False

            if collection in LEASE_ENDPOINTS:
                if "expected_lease_epoch" not in payload:
                    raise ValueError("LEASE_EPOCH_REQUIRED")
                if str(payload["expected_lease_epoch"]) != str(record.get("lease_epoch")):
                    raise ValueError("LEASE_EPOCH_MISMATCH")

            if collection in LEASE_ENDPOINTS and self._is_lease_expired(record):
                raise ValueError("LEASE_EXPIRED")

            if (
                module_root == M02_ROOT
                and collection not in LEASE_ENDPOINTS
                and collection not in {"runcheckpoint", "inboxoutboxdlqview"}
            ):
                expected_version = payload.get("expected_version")
                if expected_version is None:
                    raise ValueError("EXPECTED_VERSION_REQUIRED")
                if str(expected_version) != str(record.get("version", 1)):
                    raise ValueError("EXPECTED_VERSION_MISMATCH")

            next_status = payload.get("status")
            if next_status is not None:
                current = str(record.get("status", "created"))
                if str(next_status) not in ALLOWED_TRANSITIONS.get(current, {str(next_status)}):
                    raise ValueError(f"INVALID_STATUS_TRANSITION:{current}->{next_status}")

            if collection == "inboxoutboxdlqview" and "action" in payload:
                self._apply_dlq_action(module_root, record, payload, tenant_id)
                payload.pop("action", None)
                payload.pop("lease_id", None)
                payload.pop("expected_lease_epoch", None)

            lease_ttl = None
            if collection in LEASE_ENDPOINTS:
                fallback_ttl = cast(int | str | None, record.get("lease_ttl_seconds"))
                lease_ttl = _normalize_lease_ttl(payload, fallback_ttl=fallback_ttl)

            update_payload = dict(payload)
            if collection in LEASE_ENDPOINTS:
                update_payload.pop("expected_lease_epoch", None)
            update_payload.pop("expected_version", None)
            record.update(update_payload)
            record["lease_epoch"] = _stored_int(record.get("lease_epoch", 1))
            if collection in LEASE_ENDPOINTS:
                record["lease_epoch"] = _stored_int(record.get("lease_epoch", 1)) + 1
                self._set_lease_fields(record, cast(int, lease_ttl), datetime.now(UTC))
            record["version"] = _stored_int(record.get("version", 1)) + 1
            record["updated_at"] = _to_utc_iso()
            if normalized_idempotency:
                update_key = (module_root, collection, tenant_id, object_id, normalized_idempotency)
                self._update_idempotency_index[update_key] = {
                    "object_id": object_id,
                    "payload_signature": request_signature,
                    "updated_at": _to_utc_iso(),
                    "record_snapshot": deepcopy(record),
                }
            return record, False

    def _apply_dlq_action(
        self,
        module_root: str,
        record: dict[str, object],
        payload: dict[str, object],
        tenant_id: str,
    ) -> None:
        action = str(payload.get("action", ""))
        if action == "ack":
            if record.get("replay_status") != "replayed":
                raise ValueError("DLQ_NOT_REPLAYED")
            self._assert_dlq_lease(module_root, record, payload, tenant_id)
            record["replay_status"] = "acknowledged"
            return
        if action != "replay":
            raise ValueError("INVALID_DLQ_ACTION")

        self._assert_dlq_lease(module_root, record, payload, tenant_id)
        if record.get("replay_status") == "acknowledged":
            raise ValueError("DLQ_ALREADY_ACKNOWLEDGED")
        if record.get("replay_status") == "replayed":
            raise ValueError("DLQ_ALREADY_REPLAYED")
        record["replay_status"] = "replayed"
        record["replay_count"] = _stored_int(record.get("replay_count", 0)) + 1

    def _assert_dlq_lease(
        self,
        module_root: str,
        record: dict[str, object],
        payload: dict[str, object],
        tenant_id: str,
    ) -> None:
        lease_id = payload.get("lease_id")
        expected_epoch = payload.get("expected_lease_epoch")
        if not lease_id or expected_epoch is None:
            raise ValueError("LEASE_REQUIRED")
        lease = self.get_module(module_root, "executionlease").get(str(lease_id))
        if lease is None or str(lease.get("tenant_id", "")) != tenant_id:
            raise ValueError("LEASE_REQUIRED")
        if str(lease.get("lease_epoch")) != str(expected_epoch):
            raise ValueError("LEASE_EPOCH_MISMATCH")
        if self._is_lease_expired(lease):
            raise ValueError("LEASE_EXPIRED")
        if record.get("run_id") is not None and lease.get("run_id") != record.get("run_id"):
            raise ValueError("RUN_MISMATCH")

    def retire(
        self,
        module_root: str,
        collection: str,
        object_id: str,
        tenant_id: str,
        idempotency_key: str | None = None,
    ) -> dict[str, object] | None:
        with self._lock:
            normalized_idempotency = idempotency_key.strip() if isinstance(idempotency_key, str) else None
            if module_root == M02_ROOT and not normalized_idempotency:
                raise ValueError("IDEMPOTENCY_KEY_REQUIRED")
            module = self.get_module(module_root, collection)
            record = module.get(object_id)
            if normalized_idempotency:
                key = (module_root, collection, tenant_id, object_id, normalized_idempotency)
                cached_record = self._retire_idempotency_index.get(key)
                if (
                    collection != "runcheckpoint"
                    and cached_record is not None
                    and cached_record.get("id") == object_id
                ):
                    return deepcopy(cached_record)
            if not self._validate_tenant(tenant_id, record):
                return None
            record = cast(dict[str, object], record)
            if collection == "runcheckpoint":
                raise ValueError("IMMUTABLE_CHECKPOINT")
            if module_root != M02_ROOT:
                # Control-plane collections retain their historical hard-delete
                # contract. Runtime records are archived below for audit/recovery.
                retired = module.pop(object_id)
                if normalized_idempotency:
                    self._retire_idempotency_index[key] = deepcopy(retired)
                return retired
            record["status"] = "retired"
            record["retired_at"] = _to_utc_iso()
            record["version"] = _stored_int(record.get("version", 1)) + 1
            record["updated_at"] = _to_utc_iso()
            if normalized_idempotency:
                self._retire_idempotency_index[
                    (module_root, collection, tenant_id, object_id, normalized_idempotency)
                ] = deepcopy(record)
            return record

    def _validate_tenant(self, tenant_id: str, record: dict[str, object] | None) -> bool:
        if record is None:
            return False
        return str(record.get("tenant_id", "")) == tenant_id

    def _is_lease_expired(self, record: dict[str, object]) -> bool:
        expires_at = record.get("lease_expires_at")
        if not isinstance(expires_at, str):
            raise ValueError("LEASE_EXPIRY_INVALID")  # noqa: TRY004 -- HTTP dispatch maps ValueError to 409
        try:
            expires = datetime.fromisoformat(expires_at)
        except ValueError as exc:
            raise ValueError("LEASE_EXPIRY_INVALID") from exc
        if expires.tzinfo is None or expires.utcoffset() is None:
            raise ValueError("LEASE_EXPIRY_INVALID")
        return expires <= datetime.now(UTC)

    def _set_lease_fields(self, record: dict[str, object], ttl_seconds: int, now: datetime) -> None:
        record["lease_ttl_seconds"] = ttl_seconds
        record["lease_expires_at"] = (now + timedelta(seconds=ttl_seconds)).isoformat()


STATE = _InMemoryStore()


class Sprint11Handler(BaseHTTPRequestHandler):
    server_version = "Sprint11Service/0.2"
    sys_version = ""

    def _write(self, status: int, payload: dict[str, object], headers: dict[str, str] | None = None) -> None:
        body, status_code = _json_response(payload, status=status)
        self.send_response(int(status_code))
        self.send_header("Content-Type", "application/json; charset=utf-8")
        for key, value in (headers or {}).items():
            self.send_header(key, value)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _method_not_allowed(self, allowed_methods: tuple[str, ...]) -> None:
        body, status_code = _json_response(
            {
                "error_code": "METHOD_NOT_ALLOWED",
                "detail": f"method {self.command} not allowed",
                "allowed_methods": list(allowed_methods),
            },
            status=405,
        )
        self.send_response(int(status_code))
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Allow", ", ".join(allowed_methods))
        self.end_headers()
        self.wfile.write(body)

    def _read_json_body(self) -> dict[str, object]:
        length_text = self.headers.get("Content-Length", "0")
        try:
            length = int(length_text)
        except ValueError:
            raise ValueError("INVALID_CONTENT_LENGTH")
        if length <= 0:
            raise ValueError("INVALID_PAYLOAD")
        raw = self.rfile.read(length)
        try:
            payload = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise ValueError("INVALID_JSON") from exc
        if not isinstance(payload, dict):
            raise ValueError("INVALID_PAYLOAD")  # noqa: TRY004 -- HTTP dispatch maps ValueError to 400
        return payload

    def _dispatch_known_path(self, path: str, method: str) -> bool:
        if path == "/healthz":
            if method != "GET":
                self._method_not_allowed(("GET",))
                return True
            self._write(200, {"status": "ok", "service": "sprint-1.1", "active_modules": len(MODULES)})
            return True

        path_parts = _normalize_parts(path)
        if len(path_parts) < 2:
            return False

        has_known_shape, allowed_methods = _allowed_methods_for_path(path_parts)
        if not has_known_shape:
            return False

        if method not in allowed_methods:
            self._method_not_allowed(allowed_methods)
            return True

        if not (path_parts[:2] == ["api", "v1"] and f"/{path_parts[0]}/{path_parts[1]}/{path_parts[2]}" in MODULES):
            return False

        module_root = f"/{path_parts[0]}/{path_parts[1]}/{path_parts[2]}"
        if module_root not in MODULES:
            self._write(404, {"error_code": "NOT_FOUND", "detail": f"path not found: {path}"})
            return True

        authorized, missing, tenant_id = _validate_dual_subject_headers(self.headers)
        if not authorized:
            if missing == "POLICY_DENIED":
                self._write(403, {"error_code": "POLICY_DENIED", "detail": f"forbidden {missing}"})
                return True
            self._write(
                401,
                {
                    "error_code": "AUTHORIZED_SUBJECT_MISSING",
                    "detail": f"missing {missing}",
                },
            )
            return True

        if len(path_parts) == 3:
            payload = _payload(module_root, details=True)
            payload["tenant_id"] = tenant_id
            self._write(200, payload)
            return True

        if module_root not in {
            "/api/v1/m01",
            "/api/v1/m12",
            "/api/v1/m13",
            "/api/v1/m02",
            "/api/v1/m03",
            "/api/v1/m04",
            "/api/v1/m07",
            "/api/v1/m08",
            "/api/v1/m09",
            "/api/v1/m10",
        }:
            self._write(404, {"error_code": "NOT_FOUND", "detail": f"path not found: {path}"})
            return True

        collection = _normalize_collection(path_parts[3])
        if module_root == "/api/v1/m01":
            allowed_collections = M01_COLLECTIONS
        elif module_root == "/api/v1/m12":
            allowed_collections = M12_COLLECTIONS
        elif module_root == "/api/v1/m13":
            allowed_collections = M13_COLLECTIONS
        elif module_root == "/api/v1/m02":
            allowed_collections = RUNTIME_COLLECTIONS
        elif module_root == "/api/v1/m03":
            allowed_collections = ARTIFACT_COLLECTIONS
        elif module_root == "/api/v1/m04":
            allowed_collections = APPLICATION_COLLECTIONS
        elif module_root == "/api/v1/m08":
            allowed_collections = M08_COLLECTIONS
        elif module_root == "/api/v1/m09":
            allowed_collections = M09_COLLECTIONS
        elif module_root == "/api/v1/m10":
            allowed_collections = M10_COLLECTIONS
        else:
            allowed_collections = SKILL_COLLECTIONS
        if collection not in allowed_collections:
            self._write(404, {"error_code": "UNKNOWN_COLLECTION", "detail": f"collection {path_parts[3]} not in scope"})
            return True

        object_id = path_parts[4] if len(path_parts) == 5 else None
        idempotency_key = self.headers.get(IDEMPOTENCY_HEADER)
        if method == "GET":
            if object_id is None:
                items = STATE.list_collection(module_root, collection, tenant_id)
                self._write(
                    200,
                    {
                        "module": module_root.split("/")[-1],
                        "collection": collection,
                        "items": items,
                        "count": len(items),
                        "scope": MODULES[module_root].scope,
                        "timestamp": datetime.now(UTC).isoformat(),
                    },
                )
                return True
            record = STATE.read(module_root, collection, object_id, tenant_id)
            if record is None:
                self._write(404, {"error_code": "NOT_FOUND", "detail": f"object {object_id} not found"})
                return True
            self._write(200, record)
            return True

        if method == "POST":
            if object_id is not None:
                self._method_not_allowed(("GET", "PUT", "DELETE"))
                return True
            try:
                payload = self._read_json_body()
                record, idempotent = STATE.create(module_root, collection, payload, tenant_id, idempotency_key=idempotency_key)
            except ValueError as exc:
                message = str(exc)
                if message == "TENANT_SCOPE_MISMATCH":
                    self._write(403, {"error_code": "TENANT_SCOPE_MISMATCH", "detail": message})
                    return True
                if message in {
                    "IDEMPOTENCY_KEY_MISMATCH",
                    "LEASE_RECOVERY_NOT_ALLOWED",
                    "LEASE_RECOVERY_RUN_MISMATCH",
                    "LEASE_EXPIRY_INVALID",
                }:
                    self._write(409, {"error_code": message, "detail": message})
                    return True
                if message == "LEASE_RECOVERY_NOT_FOUND":
                    self._write(404, {"error_code": message, "detail": message})
                    return True
                self._write(400, {"error_code": message, "detail": "invalid payload"})
                return True
            self._write(200 if idempotent else 201, record)
            return True

        if method in {"PUT", "DELETE"}:
            if object_id is None:
                self._method_not_allowed(("GET", "POST"))
                return True
            if method == "DELETE":
                try:
                    record = STATE.retire(
                        module_root,
                        collection,
                        object_id,
                        tenant_id,
                        idempotency_key=idempotency_key,
                    )
                except ValueError as exc:
                    message = str(exc)
                    if message == "IMMUTABLE_CHECKPOINT":
                        self._write(409, {"error_code": message, "detail": message})
                        return True
                    if message == "IDEMPOTENCY_KEY_REQUIRED":
                        self._write(400, {"error_code": message, "detail": message})
                        return True
                    self._write(400, {"error_code": message, "detail": "invalid payload"})
                    return True
                if record is not None:
                    self._write(200, {"status": "retired", "id": object_id, "collection": collection})
                    return True
                self._write(404, {"error_code": "NOT_FOUND", "detail": f"object {object_id} not found"})
                return True

            try:
                payload = self._read_json_body()
                record, _ = STATE.update(
                    module_root,
                    collection,
                    object_id,
                    payload,
                    tenant_id,
                    idempotency_key=idempotency_key,
                )
            except ValueError as exc:
                message = str(exc)
                if message in {
                    "IMMUTABLE_CHECKPOINT",
                    "LEASE_REQUIRED",
                    "RUN_MISMATCH",
                    "DLQ_NOT_REPLAYED",
                    "DLQ_ALREADY_REPLAYED",
                    "DLQ_ALREADY_ACKNOWLEDGED",
                    "INVALID_DLQ_ACTION",
                    "DLQ_ACTION_REQUIRED",
                    "EXPECTED_VERSION_REQUIRED",
                    "EXPECTED_VERSION_MISMATCH",
                    "SERVER_CONTROLLED_FIELD",
                    "LEASE_EXPIRY_INVALID",
                }:
                    self._write(409, {"error_code": message, "detail": message})
                    return True
                if message == "IDEMPOTENCY_KEY_REQUIRED":
                    self._write(400, {"error_code": message, "detail": message})
                    return True
                if message == "LEASE_EPOCH_MISMATCH":
                    self._write(409, {"error_code": "LEASE_EPOCH_MISMATCH", "detail": message})
                    return True
                if message == "LEASE_EXPIRED":
                    self._write(410, {"error_code": "LEASE_EXPIRED", "detail": message})
                    return True
                if message == "LEASE_EPOCH_REQUIRED":
                    self._write(409, {"error_code": "LEASE_EPOCH_REQUIRED", "detail": message})
                    return True
                if message == "IDEMPOTENCY_KEY_MISMATCH":
                    self._write(409, {"error_code": "IDEMPOTENCY_KEY_MISMATCH", "detail": message})
                    return True
                if message == "TENANT_SCOPE_MISMATCH":
                    self._write(403, {"error_code": "TENANT_SCOPE_MISMATCH", "detail": message})
                    return True
                if message.startswith("INVALID_STATUS_TRANSITION"):
                    self._write(409, {"error_code": "INVALID_STATUS_TRANSITION", "detail": message})
                    return True
                self._write(400, {"error_code": message, "detail": "invalid payload"})
                return True
            if record is None:
                self._write(404, {"error_code": "NOT_FOUND", "detail": f"object {object_id} not found"})
                return True
            self._write(200, record)
            return True

        self._method_not_allowed(allowed_methods)
        return True

    def do_POST(self) -> None:
        parsed_path = urlparse(self.path)
        path = _normalize_path(parsed_path.path or "/")
        if self._dispatch_known_path(path, "POST"):
            return
        self._write(404, {"error_code": "NOT_FOUND", "detail": f"path not found: {path}"})

    def do_GET(self) -> None:
        parsed_path = urlparse(self.path)
        path = _normalize_path(parsed_path.path or "/")
        if self._dispatch_known_path(path, "GET"):
            return
        self._write(404, {"error_code": "NOT_FOUND", "detail": f"path not found: {path}"})

    def do_PUT(self) -> None:
        parsed_path = urlparse(self.path)
        path = _normalize_path(parsed_path.path or "/")
        if self._dispatch_known_path(path, "PUT"):
            return
        self._write(404, {"error_code": "NOT_FOUND", "detail": f"path not found: {path}"})

    def do_DELETE(self) -> None:
        parsed_path = urlparse(self.path)
        path = _normalize_path(parsed_path.path or "/")
        if self._dispatch_known_path(path, "DELETE"):
            return
        self._write(404, {"error_code": "NOT_FOUND", "detail": f"path not found: {path}"})

    def do_PATCH(self) -> None:
        parsed_path = urlparse(self.path)
        path = _normalize_path(parsed_path.path or "/")
        if self._dispatch_known_path(path, "PATCH"):
            return
        self._write(404, {"error_code": "NOT_FOUND", "detail": f"path not found: {path}"})

    def do_OPTIONS(self) -> None:
        parsed_path = urlparse(self.path)
        path = _normalize_path(parsed_path.path or "/")
        if path == "/healthz":
            self._method_not_allowed(("GET",))
            return

        path_parts = [part for part in path.split("/") if part]
        if len(path_parts) >= 3 and path_parts[:3] in (
            ["api", "v1", "m01"],
            ["api", "v1", "m12"],
            ["api", "v1", "m13"],
            ["api", "v1", "m02"],
            ["api", "v1", "m03"],
            ["api", "v1", "m04"],
            ["api", "v1", "m07"],
            ["api", "v1", "m08"],
            ["api", "v1", "m09"],
            ["api", "v1", "m10"],
        ):
            _, allowed_methods = _allowed_methods_for_path(path_parts)
            if not allowed_methods:
                self._method_not_allowed(("GET", "POST", "PUT", "DELETE", "OPTIONS"))
                return
            self._method_not_allowed(allowed_methods)
            return
        self._write(404, {"error_code": "NOT_FOUND", "detail": f"path not found: {path}"})

    def log_message(self, *_format: object, **_kwargs: object) -> None:
        return


def create_server(host: str = "0.0.0.0", port: int = 8080) -> HTTPServer:
    return HTTPServer((host, port), Sprint11Handler)


def main() -> None:
    host = "0.0.0.0"
    port = 8080
    with create_server(host=host, port=port) as httpd:
        print(f"Serving sprint service at http://{host}:{port}")
        httpd.serve_forever()


if __name__ == "__main__":
    main()
