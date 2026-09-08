from __future__ import annotations

import hmac
import json
from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

import pytest
from conftest import AUTH_AUDIENCE, AUTH_ISSUER, AUTH_KEY
from mate_kernel.artifact.contracts import canonical_content_digest
from mate_tech_orchestrator.repositories.sql_store import (
    ExecutorOutcomeAssertion,
    ExecutorOutcomeAssertionValidator,
)
from mate_tech_orchestrator.runtime.repository import ExecutorOutcomeRepository


class FailingOutcomeSession:
    """A narrow DB-API recorder for the role/context cleanup boundary."""

    def __init__(self) -> None:
        self.calls: list[tuple[str, str]] = []
        self.settings: list[str] = []

    def exec_driver_sql(self, statement: str) -> None:
        self.calls.append(("driver", statement))

    def execute(self, statement: object, parameters: Any = None) -> Any:
        rendered = str(statement)
        self.calls.append(("execute", rendered))
        if isinstance(parameters, dict) and "setting" in parameters:
            self.settings.append(str(parameters["setting"]))
        if "runtime_record_executor_outcome" in rendered:
            raise RuntimeError("database outcome write failed")
        return None


def _validated_outcome() -> object:
    assertion = ExecutorOutcomeAssertion(
        issuer=AUTH_ISSUER,
        audience=AUTH_AUDIENCE,
        reservation_id=uuid4(),
        reservation_digest="a" * 64,
        tenant_id=uuid4(),
        run_id=uuid4(),
        lease_id=uuid4(),
        host_session_id=uuid4(),
        lease_epoch=1,
        executor_id=uuid4(),
        status="SUCCEEDED",
        effect_reference="orders/42/confirmation",
        occurred_at=datetime.now(UTC),
        outcome_digest="",
        signature=b"",
    )
    payload = {
        "audience": assertion.audience,
        "issuer": assertion.issuer,
        "reservation_id": str(assertion.reservation_id),
        "reservation_digest": assertion.reservation_digest,
        "tenant_id": str(assertion.tenant_id),
        "run_id": str(assertion.run_id),
        "lease_id": str(assertion.lease_id),
        "host_session_id": str(assertion.host_session_id),
        "lease_epoch": assertion.lease_epoch,
        "executor_id": str(assertion.executor_id),
        "status": assertion.status,
        "effect_reference": assertion.effect_reference,
        "occurred_at": assertion.occurred_at.isoformat().replace("+00:00", "Z"),
    }
    digest = canonical_content_digest("executor-outcome", "1.0", payload)
    signed = {**payload, "outcome_digest": digest}
    signature = hmac.digest(
        AUTH_KEY,
        json.dumps(signed, sort_keys=True, separators=(",", ":")).encode("utf-8"),
        "sha256",
    )
    return ExecutorOutcomeAssertionValidator(
        trusted_issuer=AUTH_ISSUER,
        trusted_audience=AUTH_AUDIENCE,
        verification_key=AUTH_KEY,
    ).validate(
        ExecutorOutcomeAssertion(
            **{
                **assertion.__dict__,
                "outcome_digest": digest,
                "signature": signature,
            }
        )
    )


def test_executor_outcome_failure_cleans_role_and_runtime_context() -> None:
    session = FailingOutcomeSession()

    with pytest.raises(RuntimeError, match="database outcome write failed"):
        ExecutorOutcomeRepository(session).record(outcome=_validated_outcome())

    assert ("driver", "RESET ROLE") in session.calls
    assert session.settings == [
        "app.correlation_id",
        "app.principal_id",
        "app.tenant_id",
    ]
