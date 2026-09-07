"""Live PostgreSQL projection-source acceptance tests."""

from __future__ import annotations

from uuid import uuid4

from conftest import verified_principal
from fastapi.testclient import TestClient
from mate_kernel.artifact.contracts import canonical_content_digest
from mate_kernel.runtime.contracts import CapabilityCatalog, HostCapabilityContract
from mate_tech_orchestrator.api.app import create_app
from mate_tech_orchestrator.runtime.projections import PostgresProjectionSource


class _ControlPlaneReader:
    """Test owner adapter; the projection itself remains sourced from SQL Runtime facts."""

    def __init__(self, *, context: object, catalog: CapabilityCatalog) -> None:
        self._context = context
        self._catalog = catalog

    def get_user_context(self, **_values: object) -> object:
        return self._context

    def get_capability_catalog(self, **_values: object) -> CapabilityCatalog:
        return self._catalog


def test_live_postgres_api_reads_current_runtime_projection(
    live_engine, seeded_authority
) -> None:
    from mate_kernel.runtime.contracts import CapabilityDescriptor
    from mate_tech_orchestrator.repositories.sql_store import (
        VerifiedRuntimePrincipal,
    )
    from mate_tech_orchestrator.runtime.repository import RuntimeRepository
    with live_engine.begin() as connection:
        principal = verified_principal(connection)
        assert isinstance(principal, VerifiedRuntimePrincipal)
        host = seeded_authority["host"]
        version = seeded_authority["version"]
        contract = HostCapabilityContract(
            host="codex",
            host_version="2026.09",
            connector_version="runtime-test-1",
            transport="streamable-http",
            capabilities={"orders.read": "SUPPORTED"},
        )
        contract_digest = canonical_content_digest(
            "host-capability-contract", "1.0", contract.model_dump(mode="json")
        )
        RuntimeRepository(connection).put_host_capability_contract(
            contract,
            host_session_id=host.id,
            contract_digest=contract_digest,
            idempotency_key=f"projection-contract-{uuid4().hex}",
            principal=principal,
        )
        expires_at = host.expires_at
        descriptor = CapabilityDescriptor(
            capability_id="orders.read",
            display_name="Read orders",
            description="Read order data",
            invocation_kind="READ_ONLY",
            input_schema_digest="1" * 64,
            output_schema_digest="2" * 64,
        )
        catalog = CapabilityCatalog.issue(
            tenant_id=str(principal.tenant_id),
            catalog_id=version.capability_catalog_digest,
            employee_version_digest=version.digest,
            capabilities=(descriptor,),
            source_watermark=contract_digest,
            audience="codex",
            expires_at=expires_at,
        )
        source = PostgresProjectionSource(
            connection,
            _ControlPlaneReader(
                context=seeded_authority["control_plane"]["projection"],
                catalog=catalog,
            ),
        )
        app = create_app(projection_source=source, principal=principal)
        response = TestClient(app).get(
            f"/api/v1/runtime/projections/{host.id}"
        )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["user_context"]["tenant_id"] == str(principal.tenant_id)
    assert body["employee_projection"]["employee_version_digest"] == version.digest
    assert body["capability_catalog"]["catalog_id"] == version.capability_catalog_digest
    assert body["availability"][0]["capability_id"] == "orders.read"
    assert body["availability"][0]["status"] == "AVAILABLE"
