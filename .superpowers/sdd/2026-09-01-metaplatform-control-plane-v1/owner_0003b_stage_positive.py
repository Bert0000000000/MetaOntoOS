"""Disposable PostgreSQL positive slice for the 0003b storage-job owner path.

This deliberately proves only stage -> claim.  Completion remains refused
until a verified SeaweedFS transport is wired; it does not claim
SeaweedFS, sealing, policy Evidence, publication or Receipt acceptance.
"""

from __future__ import annotations

import json
import os
import re
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta

import pytest
import sqlalchemy as sa
from sqlalchemy import Engine
from sqlalchemy.engine import make_url


@pytest.fixture(scope="module")
def admin() -> Iterator[Engine]:
    suffix = os.environ["METAPLATFORM_0003B_RED_SUFFIX"]
    assert re.fullmatch(r"[a-f0-9]{32}", suffix)
    url = make_url(os.environ["METAPLATFORM_0003B_RED_DATABASE_URL"])
    engine = sa.create_engine(url, pool_size=1, max_overflow=0)
    writer = "content_writer_" + suffix
    worker = "storage_worker_" + suffix
    with engine.begin() as con:
        for role in (writer, worker):
            con.exec_driver_sql(
                f"CREATE ROLE {role} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE "
                "NOINHERIT NOREPLICATION NOBYPASSRLS"
            )
        con.exec_driver_sql(f"GRANT metaplatform_artifact_content_writer TO {writer}")
        con.exec_driver_sql(f"GRANT metaplatform_artifact_storage_worker TO {worker}")
    try:
        yield engine
    finally:
        engine.dispose()


def _login(admin: Engine, role: str) -> Engine:
    return sa.create_engine(admin.url.set(username=role), pool_size=1, max_overflow=0)


def test_stage_claim_and_provider_gate_use_authoritative_job_row(admin: Engine) -> None:
    suffix = os.environ["METAPLATFORM_0003B_RED_SUFFIX"]
    writer = _login(admin, "content_writer_" + suffix)
    worker = _login(admin, "storage_worker_" + suffix)
    tenant = "00000000-0000-0000-0000-000000000001"
    payload = {
        "tenant_id": tenant,
        "blob_locator": "tenant/0003b/stage/one",
        "content_bytes_digest": "a" * 64,
        "content_length": 7,
        "expires_at": (datetime.now(UTC) + timedelta(minutes=5)).isoformat(),
        "run_id": str(uuid.uuid4()),
        "lease_id": str(uuid.uuid4()),
        "lease_epoch": 0,
        "human_subject_id": str(uuid.uuid4()),
        "employee_subject_id": str(uuid.uuid4()),
        "authenticated_context_digest": "b" * 64,
        "command_digest": "c" * 64,
        "idempotency_key": "stage-one",
    }
    with writer.begin() as con:
        con.exec_driver_sql(f"SET LOCAL metaplatform.tenant_id = '{tenant}'")
        con.exec_driver_sql("SET LOCAL ROLE metaplatform_artifact_content_writer")
        staged = con.execute(
            sa.text("SELECT public.runtime_stage_policy_content(CAST(:payload AS jsonb))"),
            {"payload": json.dumps(payload)},
        ).scalar_one()
        staged_again = con.execute(
            sa.text("SELECT public.runtime_stage_policy_content(CAST(:payload AS jsonb))"),
            {"payload": json.dumps(payload)},
        ).scalar_one()
    assert staged["state"] == "PENDING"
    assert staged["job_id"] == staged_again["job_id"]
    assert staged["command_digest"] == payload["command_digest"]

    job_id = staged["job_id"]
    with worker.begin() as con:
        con.exec_driver_sql(f"SET LOCAL metaplatform.tenant_id = '{tenant}'")
        con.exec_driver_sql("SET LOCAL ROLE metaplatform_artifact_storage_worker")
        claimed = con.execute(
            sa.text("SELECT public.runtime_claim_artifact_storage_job(CAST(:job_id AS uuid), 0)"),
            {"job_id": job_id},
        ).scalar_one()
    with worker.begin() as con:
        con.exec_driver_sql(f"SET LOCAL metaplatform.tenant_id = '{tenant}'")
        con.exec_driver_sql("SET LOCAL ROLE metaplatform_artifact_storage_worker")
        with pytest.raises(sa.exc.DBAPIError, match="STORAGE_PROVIDER_NOT_WIRED"):
            con.execute(
                sa.text("SELECT public.runtime_complete_artifact_storage_job(CAST(:job_id AS uuid), 1, CAST(:observation AS jsonb))"),
                {
                    "job_id": job_id,
                    "observation": json.dumps({
                        "storage_generation": "generation-1",
                        "storage_etag": "etag-1",
                        "content_bytes_digest": payload["content_bytes_digest"],
                        "content_length": payload["content_length"],
                    }),
                },
            ).scalar_one()
    assert claimed["state"] == "CLAIMED"
    assert claimed["version"] == 1
    with admin.connect() as con:
        row = con.execute(
            sa.text("SELECT state, version, storage_generation FROM public.artifact_content_storage_jobs WHERE job_id=:job_id"),
            {"job_id": job_id},
        ).one()
    assert tuple(row) == ("CLAIMED", 1, None)
