"""Real disposable policy engines. Synthetic facts and test bundle are not a Gate."""

from __future__ import annotations

import os
from uuid import UUID

import httpx
import pytest
from test_control_plane_authorization import (
    ACTOR,
    PERMISSION,
    RESOURCE,
    ROLE,
    module,
    snapshot,
)


class DisposableEngineTransport(httpx.BaseTransport):
    """Exercise actual local engines through an explicit test-only HTTP mapping."""

    def __init__(self, fga: str, opa: str) -> None:
        self._origins = {"fga.invalid": fga, "opa.invalid": opa}
        self._transport = httpx.HTTPTransport()

    def handle_request(self, request: httpx.Request) -> httpx.Response:
        target = self._origins[request.url.host] + request.url.raw_path.decode()
        return self._transport.handle_request(
            httpx.Request(
                request.method, target, headers=request.headers, content=request.read()
            )
        )

    def close(self) -> None:
        self._transport.close()


@pytest.fixture
def real_evaluator():
    fga = os.environ.get("METAPLATFORM_CP3B_FGA_URL")
    opa = os.environ.get("METAPLATFORM_CP3B_OPA_URL")
    if not fga or not opa:
        pytest.skip(
            "requires task-owned disposable OpenFGA/OPA; run run-3b-providers.ps1"
        )
    for url in (fga, opa):
        assert url.startswith("http://127.0.0.1:"), (
            "only task-owned loopback engines are allowed"
        )
    m = module()
    with httpx.Client(timeout=10) as client:
        created = client.post(fga + "/stores", json={"name": "metaplatform-cp3b-test"})
        created.raise_for_status()
        store = created.json()["id"]
        try:
            model = client.post(
                fga + "/stores/" + store + "/authorization-models",
                json=m.CONTROL_AUTHORIZATION_MODEL,
            )
            model.raise_for_status()
            model_id = model.json()["authorization_model_id"]
            with httpx.Client(
                transport=DisposableEngineTransport(fga, opa)
            ) as policy_client:
                yield (
                    m.ProviderPolicyEvaluator(
                        client=policy_client,
                        openfga_url="https://fga.invalid",
                        store_id=store,
                        model_id=model_id,
                        opa_url="https://opa.invalid",
                    ),
                    client,
                    fga,
                    store,
                    model_id,
                )
        finally:
            client.delete(fga + "/stores/" + store).raise_for_status()


def live_snapshot():
    return snapshot().model_copy(
        update={"policy_bundle_revisions": {"/bundle": "c" * 64}}
    )


def test_real_provider_role_inheritance_group_membership_and_actual_bundle_binding(
    real_evaluator,
):
    evaluator, _, _, _, _ = real_evaluator
    m = module()
    value = live_snapshot()
    group_id = UUID(int=71)
    inherited_role = UUID(int=72)
    root = value.facts[0]
    graph = (
        root.model_copy(update={"target": m.GraphNode(kind="group", id=group_id)}),
        root.model_copy(
            update={
                "subject": m.GraphNode(kind="group", id=group_id, relation="member")
            }
        ),
        root.model_copy(
            update={
                "subject": m.GraphNode(kind="role", id=ROLE, relation="member"),
                "target": m.GraphNode(kind="role", id=inherited_role),
            }
        ),
        value.facts[1].model_copy(
            update={
                "subject": m.GraphNode(
                    kind="role", id=inherited_role, relation="member"
                )
            }
        ),
        value.facts[2],
    )
    inherited = value.model_copy(update={"facts": graph})
    result = evaluator.evaluate(inherited)
    assert result.principal_id == ACTOR
    assert result.policy_bundle_revisions == {"/bundle": "c" * 64}
    broken = inherited.model_copy(update={"facts": (graph[0], *graph[2:])})
    with pytest.raises(m.ControlPlaneError) as error:
        evaluator.evaluate(broken)
    assert error.value.code == "POLICY_DENIED"


def test_real_stored_grants_cannot_restore_revoked_snapshot_edges(real_evaluator):
    evaluator, client, fga, store, model = real_evaluator
    m = module()
    # Persisted historical relationships are intentionally broad, including
    # a stored role userset. Every current decision must be isolated from them.
    stale = [
        {"user": f"principal:{ACTOR}", "relation": "member", "object": f"role:{ROLE}"},
        {
            "user": f"role:{ROLE}#member",
            "relation": "grantee",
            "object": f"permission:{PERMISSION}",
        },
        {
            "user": f"permission:{PERMISSION}#grantee",
            "relation": "can_act",
            "object": f"control_resource:{RESOURCE}",
        },
    ]
    client.post(
        fga + "/stores/" + store + "/write",
        json={"authorization_model_id": model, "writes": {"tuple_keys": stale}},
    ).raise_for_status()
    baseline = client.post(
        fga + "/stores/" + store + "/check",
        json={
            "authorization_model_id": model,
            "tuple_key": {
                "user": f"principal:{ACTOR}",
                "relation": "can_act",
                "object": f"control_resource:{RESOURCE}",
            },
        },
    )
    assert baseline.json()["allowed"] is True
    source = live_snapshot()
    # Actor has a live but unrelated group membership; the revoked role edge is absent.
    unrelated = source.facts[0].model_copy(
        update={"target": m.GraphNode(kind="group", id=UUID(int=91))}
    )
    revoked = source.model_copy(update={"facts": (unrelated, *source.facts[1:])})
    with pytest.raises(m.ControlPlaneError) as error:
        evaluator.evaluate(revoked)
    assert error.value.code == "POLICY_DENIED"


def test_real_opa_loaded_bundle_revision_beats_expected_client_value(real_evaluator):
    evaluator, _, _, _, _ = real_evaluator
    m = module()
    changed = live_snapshot().model_copy(
        update={"policy_bundle_revisions": {"/bundle": "d" * 64}}
    )
    with pytest.raises(m.ControlPlaneError) as error:
        evaluator.evaluate(changed)
    assert error.value.availability_code == "POLICY_BUNDLE_MISMATCH"


def test_real_opa_deny_survives_fga_graph_allow(real_evaluator):
    evaluator, _, _, _, _ = real_evaluator
    with pytest.raises(module().ControlPlaneError) as error:
        evaluator.evaluate(live_snapshot().model_copy(update={"action": "retire"}))
    assert error.value.code == "POLICY_DENIED"
