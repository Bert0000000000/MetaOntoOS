"""Local Helm admission checks, never live storage or production Gate evidence.

Requires the locally installed Helm CLI, or METAPLATFORM_HELM_IMAGE set to an
immutable local Docker image ID. No pull, cluster access or Gate writes occur.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
from pathlib import Path
from uuid import uuid4

import pytest

ROOT = Path(__file__).resolve().parents[3]
CHARTS = ROOT / "infra/helm/charts"


def profile(component: str) -> dict:
    return {
        "image": {
            "repository": "example.invalid/" + component,
            "digest": "sha256:" + "a" * 64,
        },
        "provider": "SeaweedFS",
        "metadataAuthority": "PostgreSQL",
        "topology": "cloud",
        "tenantId": "11111111-1111-4111-8111-111111111111",
        "classification": "internal",
        "bucket": "tenant-11111111-internal",
        "prefix": "artifact/",
        "identities": {
            "reader": "artifact-reader",
            "writer": "artifact-writer",
            "maintenance": "artifact-maintenance",
        },
        "retention": {
            "auditMode": "COMPLIANCE",
            "artifactMode": "GOVERNANCE",
            "adminBypass": False,
        },
        "supabaseStorageEnabled": False,
        "content": {
            "maxJsonBytes": 8388608,
            "maxArchiveBytes": 67108864,
            "maxDepth": 64,
        },
    }


def render(
    component: str, tmp_path: Path, values: dict | None
) -> subprocess.CompletedProcess[str]:
    chart = CHARTS / component
    assert chart.is_dir(), f"missing admission chart: {component}"
    args: list[str]
    container_name = "mp-object-profile-" + uuid4().hex
    helm = shutil.which("helm")
    if helm:
        args = [helm, "template", "object-profile", str(chart)]
    else:
        image = os.environ.get("METAPLATFORM_HELM_IMAGE", "")
        assert re.fullmatch(r"sha256:[0-9a-f]{64}", image), (
            "set METAPLATFORM_HELM_IMAGE to an installed immutable Helm image ID"
        )
        args = [
            "docker",
            "run",
            "--rm",
            "--name",
            container_name,
            "--label",
            "metaplatform.profile-test=" + container_name,
            "--pull=never",
            "--network=none",
            "--read-only",
            "--cap-drop=ALL",
            "--security-opt=no-new-privileges",
            "--mount",
            f"type=bind,source={CHARTS},target=/charts,readonly",
            "--mount",
            f"type=bind,source={tmp_path},target=/inputs,readonly",
            image,
            "template",
            "object-profile",
            f"/charts/{component}",
        ]
    if values is not None:
        source = tmp_path / "values.json"
        source.write_text(json.dumps(values), encoding="utf-8")
        args.extend(["-f", str(source) if helm else "/inputs/values.json"])
    try:
        # Docker Desktop cold starts can exceed 30 seconds under concurrent CI.
        # A timeout remains a hard test failure; it is never retried as success.
        return subprocess.run(
            args, text=True, capture_output=True, timeout=60, check=False
        )
    except subprocess.TimeoutExpired:
        if not helm:
            owned = subprocess.run(
                [
                    "docker",
                    "inspect",
                    "--format",
                    '{{index .Config.Labels "metaplatform.profile-test"}}',
                    container_name,
                ],
                text=True,
                capture_output=True,
                timeout=15,
                check=False,
            )
            if owned.returncode == 0 and owned.stdout.strip() == container_name:
                subprocess.run(
                    ["docker", "rm", "--force", container_name],
                    text=True,
                    capture_output=True,
                    timeout=15,
                    check=False,
                )
        raise


@pytest.mark.parametrize("component", ["seaweedfs", "artifact-object-api"])
def test_unpinned_default_profile_cannot_render(component: str, tmp_path: Path) -> None:
    result = render(component, tmp_path, None)
    assert result.returncode != 0
    assert "digest" in result.stderr


@pytest.mark.parametrize("component", ["seaweedfs", "artifact-object-api"])
@pytest.mark.parametrize("topology", ["cloud", "connected-private"])
def test_profile_renders_only_immutable_configuration(
    component: str, topology: str, tmp_path: Path
) -> None:
    values = profile(component)
    values["topology"] = topology
    result = render(component, tmp_path, values)
    assert result.returncode == 0, result.stderr
    # The template deliberately emits a Kubernetes JSON document so the actual
    # rendered structure can be inspected without a second YAML dependency.
    rendered = json.loads(result.stdout[result.stdout.index("{") :])
    assert rendered["kind"] == "ConfigMap"
    assert rendered["immutable"] is True
    assert (
        rendered["metadata"]["annotations"]["metaplatform.io/capability-status"]
        == "NOT_IN_RUNTIME"
    )
    policy = json.loads(rendered["data"]["object-profile.json"])
    assert policy["topology"] == topology
    assert policy["binaryAuthority"] == "SeaweedFS"
    assert policy["metadataAuthority"] == "PostgreSQL"
    assert policy["retention"] == {
        "auditMode": "COMPLIANCE",
        "artifactMode": "GOVERNANCE",
        "adminBypass": False,
    }
    assert policy["image"] == "example.invalid/" + component + "@sha256:" + "a" * 64
    assert policy["identities"] == values["identities"]
    assert policy["tenantId"] == values["tenantId"]


@pytest.mark.parametrize("component", ["seaweedfs", "artifact-object-api"])
@pytest.mark.parametrize(
    ("field", "replacement"),
    [
        (
            "image",
            {
                "repository": "example.invalid/image:latest",
                "digest": "sha256:" + "a" * 64,
            },
        ),
        ("image", {"repository": "example.invalid/image", "digest": "latest"}),
        ("provider", "MinIO"),
        ("metadataAuthority", "SupabaseStorage"),
        ("topology", "unverified"),
        ("tenantId", "../another-tenant"),
        ("prefix", "../another-tenant/"),
        ("bucket", "tenant/another"),
        ("supabaseStorageEnabled", True),
        (
            "retention",
            {
                "auditMode": "GOVERNANCE",
                "artifactMode": "GOVERNANCE",
                "adminBypass": False,
            },
        ),
        (
            "retention",
            {
                "auditMode": "COMPLIANCE",
                "artifactMode": "GOVERNANCE",
                "adminBypass": True,
            },
        ),
        (
            "content",
            {"maxJsonBytes": 8388609, "maxArchiveBytes": 67108864, "maxDepth": 64},
        ),
        (
            "identities",
            {"reader": "shared", "writer": "shared", "maintenance": "maintenance"},
        ),
        (
            "identities",
            {"reader": "reader", "writer": "shared", "maintenance": "shared"},
        ),
        (
            "identities",
            {"reader": "shared", "writer": "writer", "maintenance": "shared"},
        ),
    ],
)
def test_unsafe_profile_is_rejected_before_manifest_emission(
    component: str, field: str, replacement: object, tmp_path: Path
) -> None:
    values = profile(component)
    values[field] = replacement
    result = render(component, tmp_path, values)
    assert result.returncode != 0, result.stdout
    assert not result.stdout.strip()
