"""Canonical constants shared by migration validation consumers."""

from __future__ import annotations


FOUNDATION_REVISION = "0001_platform_foundation"
FOUNDATION_DOWN_REVISION = "base"
FOUNDATION_OBJECTS = (
    "platform_tenants",
    "platform_subjects",
    "policy_watermarks",
    "audit_events",
    "outbox_events",
    "migration_receipts",
)
