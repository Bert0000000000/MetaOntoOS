"""Keep the real SeaweedFS compatibility probe on one immutable candidate."""

from __future__ import annotations

import re
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[3]
PROBE = PROJECT_ROOT / "mate-platform-backend/tests/compatibility/seaweedfs_live_probe.py"
RUNNER = PROJECT_ROOT / "scripts/test-seaweedfs-provider.ps1"

# 4.45 contains the upstream fix for named-version conditional GET/HEAD.
EXPECTED_IMAGE = (
    "chrislusf/seaweedfs@sha256:"
    "fc9f76fa993ad69966ffeb2f65d0318fcae39c6f8e20cf68ef7b3a5cb97769e5"
)


def _image_literals(source: str) -> list[str]:
    return re.findall(r"chrislusf/seaweedfs@sha256:[0-9a-f]{64}", source)


def test_probe_and_runner_use_the_same_immutable_seaweedfs_candidate() -> None:
    probe_images = _image_literals(PROBE.read_text(encoding="utf-8"))
    runner_images = _image_literals(RUNNER.read_text(encoding="utf-8"))

    assert probe_images == [EXPECTED_IMAGE]
    assert runner_images == [EXPECTED_IMAGE]
