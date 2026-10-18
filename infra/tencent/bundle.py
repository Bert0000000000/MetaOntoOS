"""Bundle exactly one committed Git tree, without working-tree files or gzip timestamps."""
from __future__ import annotations

import argparse
import gzip
import hashlib
from pathlib import Path
import re
import shutil
import subprocess
import tempfile


def create(repository, revision, output):
    if not re.fullmatch(r"[0-9a-f]{40}", revision):
        raise ValueError("A full lowercase commit SHA is required")
    resolved = subprocess.check_output(
        ["git", "-C", str(repository), "rev-parse", "--verify", revision + "^{commit}"], text=True).strip()
    if resolved != revision:
        raise ValueError("Commit identity mismatch")
    output = Path(output)
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryFile() as raw:
        subprocess.run(["git", "-C", str(repository), "-c", "core.autocrlf=false", "-c", "core.eol=lf",
                        "archive", "--format=tar", revision],
                       stdout=raw, check=True)
        raw.seek(0)
        with output.open("wb") as destination:
            with gzip.GzipFile(filename="", mode="wb", fileobj=destination, mtime=0) as compressed:
                shutil.copyfileobj(raw, compressed)
    with output.open("rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sha", required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--repository", type=Path, default=Path.cwd())
    args = parser.parse_args()
    digest = create(args.repository, args.sha, args.output)
    args.output.with_suffix(args.output.suffix + ".sha256").write_text(digest + "\n", encoding="ascii")
    print(digest)


if __name__ == "__main__":
    main()
