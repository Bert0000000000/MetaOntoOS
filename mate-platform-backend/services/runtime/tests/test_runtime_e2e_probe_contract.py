from __future__ import annotations

from pathlib import Path

RUNTIME_SOURCE = Path(__file__).resolve().parents[1]


def test_seed_record_exposes_work_item_identity_without_removing_existing_ids() -> None:
    source = (RUNTIME_SOURCE / "seed.py").read_text(encoding="utf-8")

    assert '"run_id": str(run_id)' in source
    assert '"host_session_id": str(host_session_id)' in source
    assert '"work_item_id": str(work_item_id)' in source


def test_http_probe_checks_work_item_read_and_cross_tenant_fail_closed() -> None:
    source = (RUNTIME_SOURCE / "e2e_http.py").read_text(encoding="utf-8")

    assert "SPRINT12_RUNTIME_WORK_ITEM_ID" in source
    assert "/api/v1/runtime/work-items/" in source
    assert "work_item.status_code == 200" in source
    assert "type(work_item_body[\"state_version\"]) is int" in source
    assert "work_item_body[\"state_version\"] >= 0" in source
    assert "isinstance(work_item_body[\"dependencies\"], list)" in source
    assert "unknown_work_item.status_code == 404" in source
    assert "cross_tenant.status_code in {401, 403, 404}" in source
