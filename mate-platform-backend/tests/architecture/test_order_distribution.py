"""Build the shipped wheel and import order modules without source-tree paths."""

from __future__ import annotations

import shutil
import subprocess
import sys
import tomllib
from pathlib import Path


def test_wheel_contains_importable_order_service(tmp_path: Path) -> None:
    backend = Path(__file__).resolve().parents[2]
    project = tmp_path / "project"
    project.mkdir()
    config_path = backend / "pyproject.toml"
    config = tomllib.loads(config_path.read_text(encoding="utf-8"))
    shutil.copy2(config_path, project / "pyproject.toml")
    source_paths = set(config["tool"]["setuptools"]["package-dir"].values())
    # Include the actual order source even before it is registered for packaging.
    source_paths.add("services/order-insight/src/mate_order_insight")
    for relative in source_paths:
        shutil.copytree(
            backend / relative,
            project / relative,
            ignore=shutil.ignore_patterns("__pycache__", "*.egg-info"),
        )
    output = tmp_path / "dist"
    build = subprocess.run(
        ["uv", "build", str(project), "--wheel", "--out-dir", str(output)],
        capture_output=True,
        text=True,
        check=False,
        timeout=120,
    )
    assert build.returncode == 0, build.stdout + build.stderr
    wheels = list(output.glob("*.whl"))
    assert len(wheels) == 1
    probe = subprocess.run(
        [
            sys.executable,
            "-I",
            "-c",
            """
import importlib, sys
sys.path.insert(0, sys.argv[1])
for name in ('source', 'repository', 'runtime_adapter', 'evidence'):
    module = importlib.import_module('mate_order_insight.' + name)
    assert module.__file__.startswith(sys.argv[1]), module.__file__
""",
            str(wheels[0]),
        ],
        cwd=tmp_path,
        capture_output=True,
        text=True,
        check=False,
        timeout=30,
    )
    assert probe.returncode == 0, probe.stdout + probe.stderr
