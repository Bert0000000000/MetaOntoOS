"""HTTP protocol simulations for bound policy evaluation, not deployed provider Gates."""

from __future__ import annotations

import importlib
import json
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path
from uuid import UUID

import httpx
import pytest

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "services" / "control-plane" / "src"))
sys.path.insert(0, str(ROOT / "packages" / "mate-kernel" / "src"))

TENANT = UUID("00000000-0000-0000-0000-000000000001")
ACTOR = UUID("00000000-0000-0000-0000-000000000002")
RESOURCE = UUID("00000000-0000-0000-0000-000000000003")
ROLE = UUID("00000000-0000-0000-0000-000000000004")
PERMISSION = UUID("00000000-0000-0000-0000-000000000005")
MODEL_ID = "01HVMMBCMGZNT3SED4Z17ECXCA"
STORE_ID = "01HVMMBCMGZNT3SED4Z17ECXCB"


def module():
    return importlib.import_module("mate_control_plane.services.authorization")


def snapshot(**changes):
    m = module()
    source = m.VersionedReference(resource_id=ROLE, version=2, digest="a" * 64)
    facts = (
        m.RelationshipFact(
            tenant_id=TENANT,
            source_ref=source,
            subject=m.GraphNode(kind="principal", id=ACTOR),
            relation="member",
            target=m.GraphNode(kind="role", id=ROLE),
        ),
        m.RelationshipFact(
            tenant_id=TENANT,
            source_ref=source,
            subject=m.GraphNode(kind="role", id=ROLE, relation="member"),
            relation="grantee",
            target=m.GraphNode(kind="permission", id=PERMISSION),
        ),
        m.RelationshipFact(
            tenant_id=TENANT,
            source_ref=source,
            subject=m.GraphNode(kind="permission", id=PERMISSION, relation="grantee"),
            relation="can_act",
            target=m.GraphNode(kind="control_resource", id=RESOURCE),
        ),
    )
    return m.PolicySourceSnapshot(
        tenant_id=TENANT,
        principal_id=ACTOR,
        resource_ref=m.VersionedReference(
            resource_id=RESOURCE, version=2, digest="b" * 64
        ),
        resource_type="dynamic_roles",
        action="publish",
        policy_watermark=4,
        relationship_watermark=5,
        revocation_watermark=6,
        policy_bundle_revisions={"control": "c" * 64},
        facts=facts,
        expires_at=datetime.now(UTC) + timedelta(minutes=2),
        **changes,
    )


def transports(
    *,
    allowed=True,
    opa_allow=True,
    model_change=None,
    revisions=None,
    status=200,
    malformed=False,
):
    m = module()
    calls = []

    def handle(request):
        calls.append(request)
        if request.url.path.endswith("/authorization-models/" + MODEL_ID):
            model = json.loads(json.dumps(m.CONTROL_AUTHORIZATION_MODEL))
            if model_change:
                model_change(model)
            return httpx.Response(
                200, json={"authorization_model": {"id": MODEL_ID, **model}}
            )
        if request.url.path.endswith("/check"):
            return httpx.Response(
                status, json={"allowed": "true" if malformed else allowed}
            )
        if request.url.path == "/v1/query":
            request_input = json.loads(request.content)["input"]
            bindings = {
                "decision": {
                    "allow": opa_allow,
                    "deny": False,
                    "source_digest": request_input["source_digest"],
                },
                "bundles": {
                    name: {
                        "manifest": {"revision": revision, "roots": ["control_plane"]}
                    }
                    for name, revision in (revisions or {"control": "c" * 64}).items()
                },
            }
            return httpx.Response(status, json={"result": [bindings]})
        return httpx.Response(404)

    client = httpx.Client(transport=httpx.MockTransport(handle))
    return m.ProviderPolicyEvaluator(
        client=client,
        openfga_url="https://fga.invalid",
        store_id=STORE_ID,
        model_id=MODEL_ID,
        opa_url="https://opa.invalid",
    ), calls


def test_provider_evaluation_binds_actor_resource_action_and_source_not_client_grants():
    evaluator, calls = transports()
    source = snapshot()
    result = evaluator.evaluate(source)
    assert result.tenant_id == TENANT
    assert result.principal_id == ACTOR
    assert result.resource_ref.resource_id == RESOURCE
    assert result.resource_type == "dynamic_roles"
    assert result.expires_at == source.expires_at
    assert result.action == "publish"
    assert result.policy_watermark == 4
    assert result.relationship_watermark == 5
    assert result.revocation_watermark == 6
    opa = json.loads(calls[-1].content)
    assert (
        opa["query"]
        == "decision := data.control_plane.decision; bundles := data.system.bundles"
    )
    assert "policy_bundle_revisions" not in opa["input"]
    assert "c" * 64 not in json.dumps(opa["input"])


def test_every_graph_node_and_userset_uses_new_namespace_for_each_evaluation():
    evaluator, calls = transports()
    evaluator.evaluate(snapshot())
    evaluator.evaluate(snapshot())
    requests = [
        json.loads(call.content) for call in calls if call.url.path.endswith("/check")
    ]
    first, second = requests
    assert first["tuple_key"] != second["tuple_key"]
    assert first["authorization_model_id"] == MODEL_ID
    assert first["consistency"] == "HIGHER_CONSISTENCY"
    assert len(first["contextual_tuples"]["tuple_keys"]) == 3
    first_namespace = first["tuple_key"]["object"].split(":", 1)[1].split("/", 1)[0]
    for edge in first["contextual_tuples"]["tuple_keys"]:
        assert ":" + first_namespace + "/" in edge["user"]
        assert ":" + first_namespace + "/" in edge["object"]
    assert any(
        edge["user"].endswith("#member")
        for edge in first["contextual_tuples"]["tuple_keys"]
    )


@pytest.mark.parametrize("fga,opa", [(False, True), (True, False), (False, False)])
def test_either_provider_denial_overrides_the_other_allow(fga, opa):
    evaluator, _ = transports(allowed=fga, opa_allow=opa)
    with pytest.raises(module().ControlPlaneError) as error:
        evaluator.evaluate(snapshot())
    assert error.value.code == "POLICY_DENIED"


@pytest.mark.parametrize("change", ["wrong-model", "wildcard", "unnamespaced-rewrite"])
def test_model_drift_cannot_escape_namespaced_relationship_graph(change):
    def mutate(model):
        if change == "wrong-model":
            model["schema_version"] = "1.0"
        elif change == "wildcard":
            model["type_definitions"][1]["metadata"]["relations"]["member"][
                "directly_related_user_types"
            ].append({"type": "principal", "wildcard": {}})
        else:
            model["type_definitions"][-1]["relations"]["can_act"] = {
                "computedUserset": {"relation": "admin"}
            }

    evaluator, calls = transports(model_change=mutate)
    with pytest.raises(module().ControlPlaneError) as error:
        evaluator.evaluate(snapshot())
    assert error.value.availability_code == "POLICY_MODEL_MISMATCH"
    assert not any(call.url.path.endswith("/check") for call in calls)


@pytest.mark.parametrize(
    "raw_value", ["NaN", "Infinity", "1e400", '{"nested":[-1e400]}']
)
def test_nonfinite_model_json_is_typed_unavailable_before_check_or_opa(raw_value):
    m = module()
    calls = []
    model = json.dumps({"id": MODEL_ID, **m.CONTROL_AUTHORIZATION_MODEL})
    raw_body = (
        '{"authorization_model":' + model[:-1] + ',"unexpected":' + raw_value + "}}"
    )

    def handle(request):
        calls.append(request.url.path)
        return httpx.Response(
            200,
            content=raw_body.encode(),
            headers={"content-type": "application/json"},
        )

    with httpx.Client(transport=httpx.MockTransport(handle)) as client:
        evaluator = m.ProviderPolicyEvaluator(
            client=client,
            openfga_url="https://fga.invalid",
            store_id=STORE_ID,
            model_id=MODEL_ID,
            opa_url="https://opa.invalid",
        )
        with pytest.raises(m.ControlPlaneError) as error:
            evaluator.evaluate(snapshot())

    assert error.value.status == 503
    assert error.value.code == "CAPABILITY_UNAVAILABLE"
    assert error.value.availability_code == "POLICY_MODEL_MISMATCH"
    assert calls == [f"/stores/{STORE_ID}/authorization-models/{MODEL_ID}"]


@pytest.mark.parametrize(
    "revisions",
    [
        {"control": "d" * 64},
        {"unrelated": "c" * 64},
        {"control": "c" * 64, "foreign": "e" * 64},
    ],
)
def test_actual_loaded_opa_bundles_must_match_exact_pinned_policy_set(revisions):
    evaluator, _ = transports(revisions=revisions)
    with pytest.raises(module().ControlPlaneError) as error:
        evaluator.evaluate(snapshot())
    assert error.value.availability_code == "POLICY_BUNDLE_MISMATCH"


@pytest.mark.parametrize("status", [302, 401, 403, 429, 500])
def test_dependency_failures_never_become_an_allow(status):
    evaluator, _ = transports(status=status)
    with pytest.raises(module().ControlPlaneError) as error:
        evaluator.evaluate(snapshot())
    assert error.value.code == "CAPABILITY_UNAVAILABLE"


def test_boolean_strings_are_not_policy_allow():
    evaluator, _ = transports(malformed=True)
    with pytest.raises(module().ControlPlaneError):
        evaluator.evaluate(snapshot())


@pytest.mark.parametrize(
    "case", ["missing", "cross-tenant", "expired", "revoked", "overflow"]
)
def test_false_provider_allow_cannot_restore_invalid_current_source_anchors(case):
    m = module()
    value = snapshot()
    if case == "missing":
        value = value.model_copy(update={"facts": ()})
    elif case == "cross-tenant":
        value = value.model_copy(
            update={
                "facts": (
                    value.facts[0].model_copy(update={"tenant_id": UUID(int=100)}),
                    *value.facts[1:],
                )
            }
        )
    elif case == "expired":
        value = value.model_copy(
            update={"expires_at": datetime.now(UTC) - timedelta(seconds=1)}
        )
    elif case == "revoked":
        value = value.model_copy(
            update={
                "facts": (
                    value.facts[0].model_copy(update={"source_status": "REVOKED"}),
                    *value.facts[1:],
                )
            }
        )
    elif case == "overflow":
        value = value.model_copy(update={"facts": value.facts * 34})
    evaluator, calls = transports()
    with pytest.raises(m.ControlPlaneError):
        evaluator.evaluate(value)
    assert calls == []
