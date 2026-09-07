"""Package the single repository-owned policy schema into distributions."""

from pathlib import Path
from shutil import copy2

from setuptools.command.build_py import build_py  # type: ignore[import-untyped]
from setuptools.command.sdist import sdist  # type: ignore[import-untyped]

SCHEMA_NAME = "2026-09-07-control-policy-content.schema.json"


def schema_source() -> Path:
    project = Path(__file__).resolve().parent
    # An sdist carries the exact build input, never a separately maintained copy.
    source = project / "_build_contracts" / SCHEMA_NAME
    if source.is_file():
        return source
    return project.parent / "docs" / "superpowers" / "specs" / SCHEMA_NAME


# Setuptools ships no typing metadata; keep overrides explicitly typed.
class BuildPy(build_py):  # type: ignore[misc]
    def run(self) -> None:
        super().run()
        target = Path(self.build_lib) / "mate_kernel" / "artifact" / SCHEMA_NAME
        target.parent.mkdir(parents=True, exist_ok=True)
        copy2(schema_source(), target)


class Sdist(sdist):  # type: ignore[misc]
    def make_release_tree(self, base_dir: str, files: list[str]) -> None:
        super().make_release_tree(base_dir, files)
        release = Path(base_dir)
        copy2(Path(__file__), release / "build_support.py")
        target = release / "_build_contracts" / SCHEMA_NAME
        target.parent.mkdir(parents=True, exist_ok=True)
        copy2(schema_source(), target)
