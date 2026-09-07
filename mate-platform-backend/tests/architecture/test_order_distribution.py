"""Build the shipped wheel and import order modules without source-tree paths."""

from __future__ import annotations

import shutil
import subprocess
import tomllib
from pathlib import Path
from zipfile import ZipFile

import pytest


@pytest.fixture
def order_wheel(tmp_path: Path) -> Path:
    backend = Path(__file__).resolve().parents[2]
    project = tmp_path / "project"
    project.mkdir()
    config_path = backend / "pyproject.toml"
    config = tomllib.loads(config_path.read_text(encoding="utf-8"))
    shutil.copy2(config_path, project / "pyproject.toml")
    shutil.copy2(backend / "build_support.py", project / "build_support.py")
    schema = Path(
        "docs/superpowers/specs/2026-09-07-control-policy-content.schema.json"
    )
    (project.parent / schema).parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(backend.parent / schema, project.parent / schema)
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
    return wheels[0]


def _probe(wheel: Path, working_directory: Path) -> subprocess.CompletedProcess[str]:
    backend = Path(__file__).resolve().parents[2]
    config = tomllib.loads((backend / "pyproject.toml").read_text(encoding="utf-8"))
    # The invoking pytest may use an unsupported system interpreter. Build a
    # dependency-only environment using the package's declared Python contract.
    command = [
        "uv",
        "run",
        "--isolated",
        "--no-project",
        "--python",
        config["project"]["requires-python"],
    ]
    for dependency in config["project"]["dependencies"]:
        command.extend(["--with", dependency])
    return subprocess.run(
        [
            *command,
            "python",
            "-I",
            "-c",
            """
import importlib, sys
from pathlib import Path
repository = Path(sys.argv[2]).resolve()
environment = Path(sys.prefix).resolve()
sys.meta_path[:] = [
    finder for finder in sys.meta_path
    if not getattr(finder, '__module__', '').startswith('__editable__')
]
sys.path_hooks[:] = [
    hook for hook in sys.path_hooks
    if not getattr(hook, '__module__', '').startswith('__editable__')
]
sys.path[:] = [
    path for path in sys.path
    if not Path(path).resolve().is_relative_to(repository)
    or Path(path).resolve().is_relative_to(environment)
]
sys.path_importer_cache.clear()
sys.path.insert(0, sys.argv[1])
for name in ('source', 'repository', 'runtime_adapter', 'evidence'):
    importlib.import_module('mate_order_insight.' + name)
for name, module in tuple(sys.modules.items()):
    if name.startswith('mate_'):
        origin = getattr(module, '__file__', None)
        assert origin and Path(origin).is_relative_to(Path(sys.argv[1])), (name, origin)
""",
            str(wheel),
            str(Path(__file__).resolve().parents[3]),
        ],
        cwd=working_directory,
        capture_output=True,
        text=True,
        check=False,
        timeout=120,
    )


def test_wheel_contains_importable_order_service(
    order_wheel: Path, tmp_path: Path
) -> None:
    probe = _probe(order_wheel, tmp_path)
    assert probe.returncode == 0, probe.stdout + probe.stderr


def test_wheel_probe_rejects_missing_internal_dependency(
    order_wheel: Path, tmp_path: Path
) -> None:
    incomplete = tmp_path / "missing_kernel.whl"
    with ZipFile(order_wheel) as original, ZipFile(incomplete, "w") as stripped:
        for member in original.infolist():
            if not member.filename.startswith("mate_kernel/"):
                stripped.writestr(member, original.read(member))
    probe = _probe(incomplete, tmp_path)
    assert probe.returncode != 0, (
        "wheel probe borrowed mate_kernel from outside the wheel"
    )
    assert "mate_kernel" in probe.stderr
