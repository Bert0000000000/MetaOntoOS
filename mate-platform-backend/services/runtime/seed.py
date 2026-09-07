"""Seed only disposable dual-subject facts used by HTTP boundary probes."""

from __future__ import annotations

import os
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy import create_engine

TENANT = UUID("10000000-0000-0000-0000-000000000001")
HUMAN = UUID("10000000-0000-0000-0000-000000000002")
EMPLOYEE = UUID("10000000-0000-0000-0000-000000000003")


def main() -> None:
    database_url = os.environ.get("METAPLATFORM_RUNTIME_DATABASE_URL", "").strip()
    if not database_url:
        raise RuntimeError("METAPLATFORM_RUNTIME_DATABASE_URL is required")
    engine = create_engine(database_url)
    with engine.begin() as connection:
        connection.execute(
            sa.text(
                """
                INSERT INTO platform_tenants (tenant_id, tenant_code, tenant_name)
                VALUES (:tenant_id, 'sprint12-runtime-disposable', 'Sprint 1.2 Runtime Disposable')
                ON CONFLICT (tenant_id) DO NOTHING
                """
            ),
            {"tenant_id": TENANT},
        )
        connection.execute(
            sa.text(
                """
                INSERT INTO platform_subjects
                  (subject_id, tenant_id, subject_type, subject_locator, is_enabled)
                VALUES
                  (:human_id, :tenant_id, 'human', 'sprint12-disposable-human', true),
                  (:employee_id, :tenant_id, 'employee', 'sprint12-disposable-employee', true)
                ON CONFLICT (subject_id) DO UPDATE SET is_enabled = EXCLUDED.is_enabled
                """
            ),
            {"tenant_id": TENANT, "human_id": HUMAN, "employee_id": EMPLOYEE},
        )
        for policy_key, watermark in (
            ("runtime.authorization", 11),
            ("runtime.relationship", 12),
            ("runtime.revocation", 13),
        ):
            connection.execute(
                sa.text(
                    """
                    INSERT INTO policy_watermarks (tenant_id, policy_key, watermark_value)
                    VALUES (:tenant_id, :policy_key, :watermark)
                    ON CONFLICT (tenant_id, policy_key)
                    DO UPDATE SET watermark_value = EXCLUDED.watermark_value
                    """
                ),
                {"tenant_id": TENANT, "policy_key": policy_key, "watermark": watermark},
            )
    engine.dispose()


if __name__ == "__main__":
    main()
