"""Source-only MCP request-context contract tests.

These tests deliberately stop before JWT verification, Runtime Token exchange,
or a live MCP transport.  They prove the boundary that those adapters must
consume: only verified claims can create a tool context and request arguments
cannot replace identity or Runtime authority.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from uuid import UUID

import pytest
from mate_tech_mcp.auth_context import (
    BootstrapCallContext,
    ContextContractError,
    RequestContext,
    RuntimeToolCallContext,
    VerifiedClaims,
    assert_arguments_bound_to_context,
    context_for_tool,
)

TENANT = "tenant-a"
HUMAN = "human-a"
EMPLOYEE = "employee:collector"
OTHER_EMPLOYEE = "employee:admin"
SESSION = UUID("00000000-0000-0000-0000-000000000601")
WORK_ITEM = UUID("00000000-0000-0000-0000-000000000602")
RUN = UUID("00000000-0000-0000-0000-000000000603")
LEASE = UUID("00000000-0000-0000-0000-000000000604")
NOW = datetime(2099, 9, 7, 12, tzinfo=UTC)


def _human_claims() -> VerifiedClaims:
    return VerifiedClaims.human_login(
        tenant_id=TENANT,
        human_id=HUMAN,
        host_instance_id="codex-1",
        audience="order-mcp",
        policy_watermark="policy-7",
    )


def _runtime_claims(**changes: object) -> VerifiedClaims:
    values: dict[str, object] = {
        "tenant_id": TENANT,
        "human_id": HUMAN,
        "host_instance_id": "codex-1",
        "audience": "order-mcp",
        "policy_watermark": "policy-7",
        "human_subject": HUMAN,
        "employee_principal": EMPLOYEE,
        "authorizing_principal": HUMAN,
        "business_session_id": SESSION,
        "work_item_id": WORK_ITEM,
        "run_id": RUN,
        "lease_id": LEASE,
        "lease_epoch": 4,
        "authorization_digest": "b" * 64,
        "assignment_digest": "a" * 64,
        "revocation_watermark": "revocation-3",
        "lease_expires_at": NOW + timedelta(minutes=5),
        "expires_at": NOW + timedelta(minutes=5),
    }
    values.update(changes)
    return VerifiedClaims.runtime_token(**values)


def test_bootstrap_context_accepts_only_verified_human_login_stage() -> None:
    context = context_for_tool("employee.bootstrap", RequestContext(_human_claims()))

    assert isinstance(context, BootstrapCallContext)
    assert context.tenant_id == TENANT
    assert context.human_id == HUMAN
    assert not hasattr(context, "run_id")


def test_bootstrap_context_cannot_be_created_from_runtime_claims() -> None:
    with pytest.raises(ContextContractError) as error:
        BootstrapCallContext.from_request_context(RequestContext(_runtime_claims()))

    assert error.value.code == "BOOTSTRAP_CONTEXT_REQUIRED"


def test_runtime_tool_requires_verified_runtime_claims() -> None:
    with pytest.raises(ContextContractError) as error:
        context_for_tool("employee.resume", RequestContext(_human_claims()))

    assert error.value.code == "RUNTIME_CONTEXT_REQUIRED"


def test_runtime_context_requires_every_runtime_claim() -> None:
    with pytest.raises(ContextContractError) as error:
        RuntimeToolCallContext.from_request_context(
            RequestContext(_runtime_claims(lease_epoch=None))
        )

    assert error.value.code == "LEASE_EPOCH_INVALID"


def test_request_body_cannot_replace_verified_employee_claim() -> None:
    context = context_for_tool("order.confirm_action", RequestContext(_runtime_claims()))

    with pytest.raises(ContextContractError) as error:
        assert_arguments_bound_to_context(
            context,
            {"employee_principal": OTHER_EMPLOYEE, "run_id": str(RUN)},
        )

    assert error.value.code == "AUTH_CONTEXT_MISMATCH"


def test_bootstrap_body_cannot_introduce_a_client_declared_caller() -> None:
    context = context_for_tool("employee.bootstrap", RequestContext(_human_claims()))

    with pytest.raises(ContextContractError) as error:
        assert_arguments_bound_to_context(
            context, {"employee_principal": OTHER_EMPLOYEE, "__caller__": OTHER_EMPLOYEE}
        )

    assert error.value.code == "AUTH_CONTEXT_MISMATCH"


def test_request_body_cannot_replace_tenant_or_lease_claim() -> None:
    context = context_for_tool("order.confirm_action", RequestContext(_runtime_claims()))

    for field, value in (("tenant_id", "tenant-b"), ("lease_epoch", 3)):
        with pytest.raises(ContextContractError) as error:
            assert_arguments_bound_to_context(context, {field: value})
        assert error.value.code == "AUTH_CONTEXT_MISMATCH"


def test_request_body_cannot_replace_host_audience_lease_or_digest_claim() -> None:
    context = context_for_tool("order.confirm_action", RequestContext(_runtime_claims()))

    for field, value in (
        ("host_instance_id", "other-host"),
        ("audience", "other-audience"),
        ("lease_expires_at", (NOW + timedelta(hours=1)).isoformat()),
        ("assignment_digest", "f" * 64),
        ("authorization_digest", "e" * 64),
    ):
        with pytest.raises(ContextContractError) as error:
            assert_arguments_bound_to_context(context, {field: value})
        assert error.value.code == "AUTH_CONTEXT_MISMATCH"


def test_runtime_context_exposes_digest_bound_authority_and_lease_expiry() -> None:
    context = context_for_tool("order.inspect", RequestContext(_runtime_claims()))

    assert isinstance(context, RuntimeToolCallContext)
    assert context.assignment_digest == "a" * 64
    assert context.authorization_digest == "b" * 64
    assert context.lease_expires_at == NOW + timedelta(minutes=5)


@pytest.mark.parametrize(
    ("changes", "code"),
    [
        ({"audience": "wrong-audience"}, "AUDIENCE_MISMATCH"),
        ({"host_instance_id": "  "}, "HOST_CLAIM_MISSING"),
        ({"lease_expires_at": datetime.now(UTC) - timedelta(minutes=1)}, "LEASE_EXPIRED"),
        ({"assignment_digest": "A" * 64}, "ASSIGNMENT_DIGEST_INVALID"),
    ],
)
def test_runtime_context_fails_closed_for_unusable_verified_claims(
    changes: dict[str, object], code: str
) -> None:
    with pytest.raises(ContextContractError) as error:
        context_for_tool("order.inspect", RequestContext(_runtime_claims(**changes)))

    assert error.value.code == code


@pytest.mark.parametrize(
    "changes",
    [
        {"tenant_id": 42},
        {"human_id": 42},
        {"host_instance_id": 42},
        {"run_id": "not-a-uuid"},
        {"lease_id": "not-a-uuid"},
    ],
)
def test_runtime_context_rejects_malformed_claim_types(
    changes: dict[str, object],
) -> None:
    with pytest.raises(ContextContractError) as error:
        context_for_tool("order.inspect", RequestContext(_runtime_claims(**changes)))

    assert error.value.code in {
        "RUNTIME_CLAIM_INVALID",
        "TENANT_CLAIM_INVALID",
        "HUMAN_CLAIM_INVALID",
        "HOST_CLAIM_INVALID",
    }


def test_bootstrap_context_rejects_non_string_host_claim() -> None:
    claims = VerifiedClaims.human_login(
        tenant_id=TENANT,
        human_id=HUMAN,
        host_instance_id=42,  # type: ignore[arg-type]
        audience="order-mcp",
        policy_watermark="policy-7",
    )

    with pytest.raises(ContextContractError) as error:
        BootstrapCallContext.from_request_context(RequestContext(claims))

    assert error.value.code == "HOST_CLAIM_INVALID"


@pytest.mark.parametrize("lease_epoch", ["4", 4.0, True])
def test_runtime_context_rejects_non_integer_lease_epoch(lease_epoch: object) -> None:
    with pytest.raises(ContextContractError) as error:
        context_for_tool(
            "order.inspect",
            RequestContext(_runtime_claims(lease_epoch=lease_epoch)),
        )

    assert error.value.code == "LEASE_EPOCH_INVALID"


def test_absent_identity_arguments_are_bound_to_verified_context() -> None:
    context = context_for_tool("order.inspect", RequestContext(_runtime_claims()))

    assert_arguments_bound_to_context(context, {"order_id": "order-42"})


def test_unknown_tool_does_not_receive_a_context() -> None:
    with pytest.raises(ContextContractError) as error:
        context_for_tool("employee.admin_override", RequestContext(_runtime_claims()))

    assert error.value.code == "TOOL_NOT_REGISTERED"
