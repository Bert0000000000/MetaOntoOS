"""Real SQL source reads in the disposable MVP PostgreSQL runner only.

Admin fixtures insert synthetic source references. A restricted login reads via
the actual adapter and RLS. Transaction context is injected by a trusted test
event, not a production authentication provider or real business datasource.
"""

from __future__ import annotations

import os
import sys
from collections.abc import Iterator
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path
from uuid import UUID, uuid4

import pytest
import sqlalchemy as sa

BACKEND_ROOT = Path(__file__).resolve().parents[3]
for relative in ("services/order-insight/src", "packages/mate-tech-orchestrator/src"):
    package_source = str(BACKEND_ROOT / relative)
    if package_source not in sys.path:
        sys.path.insert(0, package_source)

from mate_order_insight.source import (
    PostgresOrderSource,
    SourceNotFound,
    StaleOrderSource,
)
from mate_tech_orchestrator.order_review.source import OrderSnapshot

APP_ROLE = "metaplatform_order_insight_app"
CAPTURED = datetime(2026, 9, 7, 8, tzinfo=UTC)


@dataclass
class SourceDatabase:
    engine: sa.Engine
    tenant_a: UUID
    tenant_b: UUID
    human_a: UUID
    human_b: UUID
    order_id: UUID
    context: dict[str, str] = field(default_factory=dict)
    backend_pids: list[int] = field(default_factory=list)

    def authorize(self, tenant: UUID, principal: UUID) -> None:
        self.context.clear()
        self.context.update(
            {
                "app.tenant_id": str(tenant),
                "app.principal_id": str(principal),
                "app.correlation_id": str(uuid4()),
            }
        )

    def load(
        self, tenant: UUID, version: str = "7", watermark: str = "orders:7"
    ) -> OrderSnapshot:
        return PostgresOrderSource(self.engine).load_order(
            tenant_id=tenant,
            order_id=self.order_id,
            source_version=version,
            source_watermark=watermark,
        )


@pytest.fixture
def source_db(request: pytest.FixtureRequest) -> Iterator[SourceDatabase]:
    marker = os.environ.get("ORDER_SOURCE_ISOLATED_TEST", "")
    assert marker.startswith("metaplatform-mvp-postgres-"), (
        "use the disposable MVP runner"
    )
    url = sa.engine.make_url(os.environ["ORDER_INSIGHT_POSTGRES_URL"])
    assert url.host == "127.0.0.1" and url.database == "meta"
    assert url.port not in (None, 5432), "refuse the existing local database"
    admin = sa.create_engine(url, hide_parameters=True)
    login = "order_source_probe_" + uuid4().hex
    password = uuid4().hex
    tenant_a, tenant_b, human_a, human_b, order_id = (uuid4() for _ in range(5))
    try:
        with admin.begin() as connection:
            # Generated hexadecimal credentials are ephemeral and never logged.
            connection.exec_driver_sql(
                f"CREATE ROLE {login} LOGIN PASSWORD '{password}' "
                "NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS"
            )
            connection.exec_driver_sql(f"GRANT {APP_ROLE} TO {login}")
            for tenant, human, code in (
                (tenant_a, human_a, "a"),
                (tenant_b, human_b, "b"),
            ):
                connection.execute(
                    sa.text(
                        "INSERT INTO platform_tenants (tenant_id,tenant_code,tenant_name) "
                        "VALUES (:tenant,:code,:code)"
                    ),
                    {"tenant": tenant, "code": str(tenant)},
                )
                connection.execute(
                    sa.text(
                        "INSERT INTO platform_subjects "
                        "(subject_id,tenant_id,subject_type,subject_locator) "
                        "VALUES (:human,:tenant,'human',:locator)"
                    ),
                    {"tenant": tenant, "human": human, "locator": str(human)},
                )
                connection.execute(
                    sa.text(
                        "INSERT INTO orders (tenant_id,id,source_system,source_order_id,"
                        "source_reference_digest,source_authorization_digest,observed_at,fact_digest) "
                        "VALUES (:tenant,:order,'sap',:code,:digest,:digest,:captured,:digest)"
                    ),
                    {
                        "tenant": tenant,
                        "order": order_id,
                        "code": code,
                        "digest": code * 64,
                        "captured": CAPTURED,
                    },
                )
                # Both versions exist; a stale selector must not retrieve history.
                for version in (6, 7):
                    connection.execute(
                        sa.text(
                            "INSERT INTO order_source_snapshots "
                            "(tenant_id,order_id,source_system,source_order_id,source_version,"
                            "source_watermark,source_snapshot_digest,data_product_digest,schema_digest,"
                            "logical_query_digest,physical_query_digest,captured_at,fact_digest) "
                            "VALUES (:tenant,:order,'sap',:code,:version,:watermark,:digest,"
                            ":digest,:digest,:digest,:digest,:captured,:digest)"
                        ),
                        {
                            "tenant": tenant,
                            "order": order_id,
                            "code": code,
                            "version": str(version),
                            "watermark": f"orders:{version}",
                            "digest": str(version) * 64,
                            "captured": (
                                CAPTURED
                                if getattr(request, "param", False)
                                else CAPTURED - timedelta(minutes=7 - version)
                            ),
                        },
                    )
        engine = sa.create_engine(
            url.set(username=login, password=password),
            pool_size=1,
            max_overflow=0,
            hide_parameters=True,
        )
        database = SourceDatabase(
            engine, tenant_a, tenant_b, human_a, human_b, order_id
        )

        @sa.event.listens_for(engine, "begin")
        def trusted_fixture_context(connection: sa.Connection) -> None:
            connection.exec_driver_sql(f"SET LOCAL ROLE {APP_ROLE}")
            for name, value in database.context.items():
                connection.execute(
                    sa.text("SELECT set_config(:name,:value,true)"),
                    {"name": name, "value": value},
                )
            database.backend_pids.append(
                connection.execute(sa.text("SELECT pg_backend_pid()")).scalar_one()
            )

        try:
            yield database
        finally:
            engine.dispose()
    finally:
        admin.dispose()
    # The runner removes the entire unique database/container; immutable fixture
    # rows and their login are deliberately not deleted or mutated here.


def test_source_reads_latest_real_snapshot_through_restricted_role(
    source_db: SourceDatabase,
) -> None:
    source_db.authorize(source_db.tenant_a, source_db.human_a)
    snapshot = source_db.load(source_db.tenant_a)
    assert snapshot.order_id == source_db.order_id
    assert snapshot.tenant_id == source_db.tenant_a
    assert snapshot.order_version == 7
    assert snapshot.source_watermark == "orders:7"
    assert snapshot.captured_at == CAPTURED
    assert dict(snapshot.attributes) == {
        "source_system": "sap",
        "source_order_id": "a",
        "source_reference_digest": "a" * 64,
        "source_authorization_digest": "a" * 64,
        "order_fact_digest": "a" * 64,
        "source_snapshot_digest": "7" * 64,
        "data_product_digest": "7" * 64,
        "schema_digest": "7" * 64,
        "logical_query_digest": "7" * 64,
        "physical_query_digest": "7" * 64,
        "snapshot_fact_digest": "7" * 64,
    }
    with source_db.engine.connect() as connection:
        assert (
            connection.execute(sa.text("SELECT current_user")).scalar_one() == APP_ROLE
        )
        assert (
            connection.execute(
                sa.text(
                    "SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname=current_user"
                )
            ).scalar_one()
            is False
        )
        assert (
            connection.execute(
                sa.text("SELECT has_table_privilege(current_user,'orders','INSERT')")
            ).scalar_one()
            is False
        )


@pytest.mark.parametrize(
    ("version", "watermark"),
    [
        ("6", "orders:6"),
        ("6", "orders:7"),
        ("7", "orders:6"),
    ],
)
def test_stale_binding_cannot_select_an_older_snapshot(
    source_db: SourceDatabase,
    version: str,
    watermark: str,
) -> None:
    source_db.authorize(source_db.tenant_a, source_db.human_a)
    with pytest.raises(StaleOrderSource):
        source_db.load(source_db.tenant_a, version, watermark)


@pytest.mark.parametrize("source_db", [True], indirect=True)
@pytest.mark.parametrize("version", ["6", "7"])
def test_equal_latest_timestamps_fail_closed_for_either_version(
    source_db: SourceDatabase, version: str
) -> None:
    source_db.authorize(source_db.tenant_a, source_db.human_a)
    with pytest.raises(ValueError, match="ambiguous"):
        source_db.load(source_db.tenant_a, version, f"orders:{version}")


@pytest.mark.parametrize(
    "context_kind", ["missing", "foreign_subject", "foreign_tenant"]
)
def test_rls_hides_existing_source_without_matching_context(
    source_db: SourceDatabase,
    context_kind: str,
) -> None:
    if context_kind == "foreign_subject":
        source_db.authorize(source_db.tenant_a, source_db.human_b)
    elif context_kind == "foreign_tenant":
        source_db.authorize(source_db.tenant_b, source_db.human_b)
    with pytest.raises(SourceNotFound):
        source_db.load(source_db.tenant_a)


def test_reused_connection_clears_context_and_switches_tenants(
    source_db: SourceDatabase,
) -> None:
    source_db.authorize(source_db.tenant_a, source_db.human_a)
    assert source_db.load(source_db.tenant_a).attributes["source_order_id"] == "a"
    source_db.context.clear()
    with source_db.engine.connect() as connection:
        for name in ("app.tenant_id", "app.principal_id", "app.correlation_id"):
            assert connection.execute(
                sa.text("SELECT current_setting(:name,true)"), {"name": name}
            ).scalar_one() in (None, "")
    with pytest.raises(SourceNotFound):
        source_db.load(source_db.tenant_a)
    source_db.authorize(source_db.tenant_b, source_db.human_b)
    assert source_db.load(source_db.tenant_b).attributes["source_order_id"] == "b"
    with pytest.raises(SourceNotFound):
        source_db.load(source_db.tenant_a)
    assert len(set(source_db.backend_pids)) == 1
