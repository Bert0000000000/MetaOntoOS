"""Run the repository Alembic chain for the disposable Runtime profile."""

from __future__ import annotations

import os
from pathlib import Path

from alembic import command
from alembic.config import Config


def main() -> None:
    database_url = os.environ.get("METAPLATFORM_RUNTIME_DATABASE_URL", "").strip()
    if not database_url:
        raise RuntimeError("METAPLATFORM_RUNTIME_DATABASE_URL is required")
    backend_root = Path(__file__).resolve().parents[2]
    config = Config(str(backend_root / "alembic.ini"))
    config.set_main_option("script_location", str(backend_root / "alembic"))
    config.set_main_option("sqlalchemy.url", database_url.replace("%", "%%"))
    command.upgrade(config, "head")


if __name__ == "__main__":
    main()
