"""Exercise policy decoding from built wheels without repository resources."""

from __future__ import annotations

import shutil
import subprocess
import sys
import tarfile
import tomllib
from pathlib import Path
from zipfile import ZipFile

import pytest

SCHEMA = "2026-09-07-control-policy-content.schema.json"


def _build(project: Path, output: Path, kind: str) -> Path:
    result = subprocess.run(
        ["uv", "build", str(project), f"--{kind}", "--out-dir", str(output)],
        capture_output=True,
        text=True,
        check=False,
        timeout=120,
    )
    assert result.returncode == 0, result.stdout + result.stderr
    return next(output.glob("*.whl" if kind == "wheel" else "*.tar.gz"))


@pytest.fixture(params=["wheel", "sdist"])
def policy_wheel(tmp_path: Path, request: pytest.FixtureRequest) -> Path:
    backend = Path(__file__).resolve().parents[2]
    project = tmp_path / "checkout" / "backend"
    project.mkdir(parents=True)
    config = tomllib.loads((backend / "pyproject.toml").read_text(encoding="utf-8"))
    shutil.copy2(backend / "pyproject.toml", project)
    for name in ("build_support.py",):
        if (backend / name).exists():
            shutil.copy2(backend / name, project)
    for relative in set(config["tool"]["setuptools"]["package-dir"].values()):
        shutil.copytree(
            backend / relative,
            project / relative,
            ignore=shutil.ignore_patterns("__pycache__", "*.egg-info"),
        )
    contract_dir = project.parent / "docs" / "superpowers" / "specs"
    contract_dir.mkdir(parents=True)
    shutil.copy2(
        backend.parent / "docs" / "superpowers" / "specs" / SCHEMA, contract_dir
    )
    if request.param == "sdist":
        archive = _build(project, tmp_path / "sdist", "sdist")
        extracted = tmp_path / "extracted"
        with tarfile.open(archive) as source:
            source.extractall(extracted, filter="data")
        project = next(extracted.iterdir())
    return _build(project, tmp_path / "wheel", "wheel")


def _probe(
    wheel: Path, directory: Path, *, shallow: bool = False
) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [
            sys.executable,
            "-I",
            "-c",
            """
import sys
from pathlib import Path
repository = Path(sys.argv[2]).resolve()
environment = Path(sys.prefix).resolve()
sys.meta_path[:] = [f for f in sys.meta_path if not getattr(f, '__module__', '').startswith('__editable__')]
sys.path_hooks[:] = [f for f in sys.path_hooks if not getattr(f, '__module__', '').startswith('__editable__')]
sys.path[:] = [p for p in sys.path if not Path(p).resolve().is_relative_to(repository) or Path(p).resolve().is_relative_to(environment)]
sys.path_importer_cache.clear()
sys.path.insert(0, sys.argv[1])
from mate_kernel.artifact.policy_content import decode_policy_content, PolicyContentError
if sys.argv[3] == 'shallow':
    import mate_kernel.artifact.policy_content as codec
    codec.__file__ = str(Path(Path.cwd().anchor) / 'policy_content.py')
try:
    result = decode_policy_content(b'{"schema_version":"1.0","kind":"POLICY_CASE_EXPECTED","tenant_id":"00000000-0000-0000-0000-000000000001","output_document":null}')
except PolicyContentError as error:
    raise AssertionError(error.code) from error
assert result.document['output_document'] is None
for name, module in tuple(sys.modules.items()):
    if name.startswith('mate_'):
        assert Path(module.__file__).is_relative_to(Path(sys.argv[1])), name
""",
            str(wheel),
            str(Path(__file__).resolve().parents[3]),
            "shallow" if shallow else "normal",
        ],
        cwd=directory,
        capture_output=True,
        text=True,
        check=False,
        timeout=30,
    )


def test_distributed_policy_decoder_uses_shipped_schema(
    policy_wheel: Path, tmp_path: Path
) -> None:
    result = _probe(policy_wheel, tmp_path)
    assert result.returncode == 0, result.stdout + result.stderr
    authority = (
        Path(__file__).resolve().parents[3] / "docs" / "superpowers" / "specs" / SCHEMA
    )
    with ZipFile(policy_wheel) as archive:
        assert archive.read("mate_kernel/artifact/" + SCHEMA) == authority.read_bytes()


def test_distributed_policy_decoder_rejects_tampered_schema(
    policy_wheel: Path, tmp_path: Path
) -> None:
    modified = tmp_path / "tampered.whl"
    with ZipFile(policy_wheel) as source, ZipFile(modified, "w") as target:
        for member in source.infolist():
            data = source.read(member)
            if member.filename.endswith(SCHEMA):
                data += b" "
            target.writestr(member, data)
    result = _probe(modified, tmp_path)
    assert result.returncode != 0
    assert "SCHEMA_PIN_MISMATCH" in result.stderr


def test_distributed_policy_decoder_rejects_missing_schema(
    policy_wheel: Path, tmp_path: Path
) -> None:
    modified = tmp_path / "missing.whl"
    with ZipFile(policy_wheel) as source, ZipFile(modified, "w") as target:
        for member in source.infolist():
            if not member.filename.endswith(SCHEMA):
                target.writestr(member, source.read(member))
    result = _probe(modified, tmp_path, shallow=True)
    assert result.returncode != 0
    assert "SCHEMA_UNAVAILABLE" in result.stderr
