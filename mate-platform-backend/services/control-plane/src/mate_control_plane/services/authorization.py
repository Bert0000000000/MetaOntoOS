"""Pinned OpenFGA/OPA evaluation of repository-supplied current source snapshots.

This module is a protocol adapter, not an authority issuer. Only the repository
may acquire/revalidate snapshots inside its mutation transaction. The public
payload registry deliberately does not accept any of the types in this module.
"""

from __future__ import annotations

import hashlib
import json
from datetime import UTC, datetime
from typing import Annotated, Any, Literal, Self
from urllib.parse import urlsplit
from uuid import UUID, uuid4

import httpx
from mate_control_plane.domain.payloads import (
    Digest,
    PolicyArtifactSelector1,
    PolicyContractReference1,
    VersionedReference,
)
from mate_control_plane.services.security import ControlPlaneError
from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    ValidationError,
    model_validator,
)


def _direct_type(
    name: str, relation: str, users: list[dict[str, str]]
) -> dict[str, Any]:
    return {
        "type": name,
        "relations": {relation: {"this": {}}},
        "metadata": {"relations": {relation: {"directly_related_user_types": users}}},
    }


# All allowed graph traversal is through namespaced contextual usersets. There
# are no wildcards, global roots, tuple-to-userset escapes or computed booleans.
CONTROL_AUTHORIZATION_MODEL: dict[str, Any] = {
    "schema_version": "1.1",
    "type_definitions": [
        {"type": "principal"},
        _direct_type(
            "group",
            "member",
            [{"type": "principal"}, {"type": "group", "relation": "member"}],
        ),
        _direct_type(
            "role",
            "member",
            [
                {"type": "principal"},
                {"type": "group", "relation": "member"},
                {"type": "role", "relation": "member"},
            ],
        ),
        _direct_type(
            "permission",
            "grantee",
            [
                {"type": "principal"},
                {"type": "group", "relation": "member"},
                {"type": "role", "relation": "member"},
            ],
        ),
        _direct_type(
            "control_resource",
            "can_act",
            [{"type": "permission", "relation": "grantee"}],
        ),
    ],
}


def _digest(value: object) -> str:
    return hashlib.sha256(
        json.dumps(
            value, sort_keys=True, separators=(",", ":"), allow_nan=False
        ).encode()
    ).hexdigest()


MODEL_DIGEST = _digest(CONTROL_AUTHORIZATION_MODEL)
MAX_CONTEXTUAL_FACTS = 100


def _model_content(value: Any) -> Any:
    """Normalize only documented protobuf JSON defaults, never relation rewrites."""
    if isinstance(value, list):
        return [_model_content(item) for item in value]
    if not isinstance(value, dict):
        return value
    result = {}
    for key, item in value.items():
        if (
            (key in {"condition", "module"} and item == "")
            or (key in {"source_info", "metadata"} and item is None)
            or (key in {"conditions", "relations"} and item == {})
        ):
            continue
        result[key] = _model_content(item)
    return result


class _SourceModel(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)


class GraphNode(_SourceModel):
    kind: Literal["principal", "group", "role", "permission", "control_resource"]
    id: UUID
    relation: Literal["member", "grantee"] | None = None

    def namespaced(self, namespace: str) -> str:
        result = f"{self.kind}:{namespace}/{self.id}"
        return result if self.relation is None else result + "#" + self.relation


class RelationshipFact(_SourceModel):
    """A graph edge with its immutable, current CP source; never a client tuple."""

    tenant_id: UUID
    source_ref: VersionedReference
    source_status: Literal["PUBLISHED"] = "PUBLISHED"
    subject: GraphNode
    relation: Literal["member", "grantee", "can_act"]
    target: GraphNode
    expires_at: AwareDatetime | None = None


class PolicySourceSnapshot(_SourceModel):
    """Value contract emitted by the CP source owner, not proof of authorization."""

    tenant_id: UUID
    principal_id: UUID
    resource_ref: VersionedReference
    resource_type: Annotated[str, Field(pattern=r"^[a-z][a-z0-9_]*$")]
    action: Annotated[str, Field(pattern=r"^[a-z][a-z0-9_]*$")]
    policy_watermark: Annotated[int, Field(ge=0)]
    relationship_watermark: Annotated[int, Field(ge=0)]
    revocation_watermark: Annotated[int, Field(ge=0)]
    policy_bundle_revisions: dict[str, Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")]]
    facts: tuple[RelationshipFact, ...]
    expires_at: AwareDatetime

    def source_digest(self) -> str:
        return _digest(self.model_dump(mode="json"))


class PolicyAttestationSourceSnapshot1(_SourceModel):
    """Closed owner-selected policy source snapshot for test attestation."""

    base_source_digest: Digest
    candidate_ref: PolicyContractReference1
    profile_ref: PolicyContractReference1
    profile_digest: Digest
    selection_policy_ref: PolicyContractReference1
    evaluation_policy_ref: PolicyContractReference1
    candidate_document: PolicyArtifactSelector1
    input_schema: PolicyArtifactSelector1
    candidate_bundle: PolicyArtifactSelector1
    approved_test_set: PolicyArtifactSelector1
    simulation_inputs: PolicyArtifactSelector1
    runner_profile_digest: Digest
    authenticated_context_digest: Digest
    expires_at: AwareDatetime
    digest: Digest

    @model_validator(mode="after")
    def validate_selection_and_deadline(self) -> Self:
        selectors = (
            self.candidate_document,
            self.input_schema,
            self.candidate_bundle,
            self.approved_test_set,
            self.simulation_inputs,
        )
        if len({selector.tenant_id for selector in selectors}) != 1:
            raise ValueError("policy attestation selectors must share one tenant")
        if self.profile_ref != self.selection_policy_ref:
            raise ValueError("profile_ref must equal selection_policy_ref")
        if self.expires_at <= datetime.now(UTC):
            raise ValueError("policy attestation snapshot must not be expired")
        return self


class ProviderEvaluation(_SourceModel):
    """Bound provider result; callers must revalidate its source before mutation."""

    tenant_id: UUID
    principal_id: UUID
    resource_ref: VersionedReference
    resource_type: str
    action: str
    expires_at: AwareDatetime
    source_digest: str
    policy_watermark: int
    relationship_watermark: int
    revocation_watermark: int
    model_digest: str
    policy_bundle_revisions: dict[str, str]


def _unavailable(code: str = "POLICY_UNAVAILABLE") -> ControlPlaneError:
    return ControlPlaneError(503, "CAPABILITY_UNAVAILABLE", code)


class ProviderPolicyEvaluator:
    """Evaluate a namespaced relationship graph and actual loaded OPA policy.

    TLS/authentication belongs to the injected service client. No provider write
    endpoints are used. Store/model IDs are deployment configuration, not input.
    """

    def __init__(
        self,
        *,
        client: httpx.Client,
        openfga_url: str,
        store_id: str,
        model_id: str,
        opa_url: str,
    ) -> None:
        for url in (openfga_url, opa_url):
            parsed = urlsplit(url)
            if (
                parsed.scheme != "https"
                or not parsed.hostname
                or parsed.username
                or parsed.password
                or parsed.query
                or parsed.fragment
            ):
                raise ValueError("policy providers require credential-free HTTPS URLs")
        for identifier in (store_id, model_id):
            if len(identifier) != 26 or any(
                character not in "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
                for character in identifier
            ):
                raise ValueError("OpenFGA store/model IDs must be pinned ULIDs")
        self._client = client
        self._fga = openfga_url.rstrip("/") + "/stores/" + store_id
        self._model = model_id
        self._opa = opa_url.rstrip("/")

    def _request(
        self, method: str, url: str, body: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        try:
            response = self._client.request(
                method, url, json=body, timeout=5, follow_redirects=False
            )
            if response.status_code != 200:
                raise _unavailable()
            result = response.json()
            if not isinstance(result, dict):
                raise _unavailable()
            return result
        except (httpx.HTTPError, ValueError, TypeError):
            raise _unavailable() from None

    @staticmethod
    def _valid_source(
        snapshot: PolicySourceSnapshot, now: datetime
    ) -> PolicySourceSnapshot:
        # Revalidate even instances constructed with model_copy/model_construct.
        try:
            source = PolicySourceSnapshot.model_validate_json(
                snapshot.model_dump_json()
            )
        except (ValidationError, TypeError, ValueError):
            raise ControlPlaneError(403, "POLICY_DENIED") from None
        if (
            not source.facts
            or len(source.facts) > MAX_CONTEXTUAL_FACTS
            or not source.policy_bundle_revisions
            or source.expires_at <= now
        ):
            raise ControlPlaneError(403, "POLICY_DENIED")
        allowed_subjects: dict[tuple[str, str], set[tuple[str, str | None]]] = {
            ("group", "member"): {("principal", None), ("group", "member")},
            ("role", "member"): {
                ("principal", None),
                ("group", "member"),
                ("role", "member"),
            },
            ("permission", "grantee"): {
                ("principal", None),
                ("group", "member"),
                ("role", "member"),
            },
            ("control_resource", "can_act"): {("permission", "grantee")},
        }
        has_actor = False
        has_target = False
        for edge in source.facts:
            if (
                edge.tenant_id != source.tenant_id
                or edge.target.relation is not None
                or (edge.expires_at is not None and edge.expires_at <= now)
                or (edge.subject.kind, edge.subject.relation)
                not in allowed_subjects.get((edge.target.kind, edge.relation), set())
            ):
                raise ControlPlaneError(403, "POLICY_DENIED")
            has_actor |= (
                edge.subject.kind == "principal"
                and edge.subject.id == source.principal_id
            )
            has_target |= (
                edge.target.kind == "control_resource"
                and edge.target.id == source.resource_ref.resource_id
                and edge.relation == "can_act"
            )
        if not has_actor or not has_target:
            raise ControlPlaneError(403, "POLICY_DENIED")
        return source

    def evaluate(self, snapshot: PolicySourceSnapshot) -> ProviderEvaluation:
        source = self._valid_source(snapshot, datetime.now(UTC))
        model_response = self._request(
            "GET", self._fga + "/authorization-models/" + self._model
        )
        model = model_response.get("authorization_model")
        if not isinstance(model, dict) or model.get("id") != self._model:
            raise _unavailable("POLICY_MODEL_MISMATCH")
        content = {key: value for key, value in model.items() if key != "id"}
        try:
            model_digest = _digest(_model_content(content))
        except (TypeError, ValueError):
            raise _unavailable("POLICY_MODEL_MISMATCH") from None
        if model_digest != MODEL_DIGEST:
            raise _unavailable("POLICY_MODEL_MISMATCH")

        namespace = uuid4().hex
        tuples = [
            {
                "user": edge.subject.namespaced(namespace),
                "relation": edge.relation,
                "object": edge.target.namespaced(namespace),
            }
            for edge in source.facts
        ]
        fga = self._request(
            "POST",
            self._fga + "/check",
            {
                "authorization_model_id": self._model,
                "tuple_key": {
                    "user": f"principal:{namespace}/{source.principal_id}",
                    "relation": "can_act",
                    "object": f"control_resource:{namespace}/{source.resource_ref.resource_id}",
                },
                "contextual_tuples": {"tuple_keys": tuples},
                "consistency": "HIGHER_CONSISTENCY",
            },
        )
        if type(fga.get("allowed")) is not bool:
            raise _unavailable()
        if fga["allowed"] is not True:
            raise ControlPlaneError(403, "POLICY_DENIED")

        source_digest = source.source_digest()
        policy_input = source.model_dump(
            mode="json", exclude={"policy_bundle_revisions"}
        )
        policy_input["source_digest"] = source_digest
        opa = self._request(
            "POST",
            self._opa + "/v1/query",
            {
                "query": "decision := data.control_plane.decision; bundles := data.system.bundles",
                "input": policy_input,
            },
        )
        results = opa.get("result")
        if (
            not isinstance(results, list)
            or len(results) != 1
            or not isinstance(results[0], dict)
        ):
            raise _unavailable()
        bindings = results[0]
        bundles = bindings.get("bundles")
        if not isinstance(bundles, dict) or set(bundles) != set(
            source.policy_bundle_revisions
        ):
            raise _unavailable("POLICY_BUNDLE_MISMATCH")
        for name, revision in source.policy_bundle_revisions.items():
            bundle = bundles[name]
            manifest = bundle.get("manifest") if isinstance(bundle, dict) else None
            if (
                not isinstance(manifest, dict)
                or manifest.get("revision") != revision
                or manifest.get("roots") != ["control_plane"]
            ):
                raise _unavailable("POLICY_BUNDLE_MISMATCH")
        decision = bindings.get("decision")
        if (
            not isinstance(decision, dict)
            or type(decision.get("allow")) is not bool
            or type(decision.get("deny")) is not bool
            or decision.get("source_digest") != source_digest
        ):
            raise _unavailable()
        if decision["allow"] is not True or decision["deny"] is not False:
            raise ControlPlaneError(403, "POLICY_DENIED")
        self._valid_source(source, datetime.now(UTC))
        return ProviderEvaluation(
            tenant_id=source.tenant_id,
            principal_id=source.principal_id,
            resource_ref=source.resource_ref,
            resource_type=source.resource_type,
            action=source.action,
            expires_at=source.expires_at,
            source_digest=source_digest,
            policy_watermark=source.policy_watermark,
            relationship_watermark=source.relationship_watermark,
            revocation_watermark=source.revocation_watermark,
            model_digest=MODEL_DIGEST,
            policy_bundle_revisions=source.policy_bundle_revisions,
        )
