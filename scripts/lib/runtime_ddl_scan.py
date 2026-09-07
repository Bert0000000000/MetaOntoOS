"""Static application DDL check; does not execute inspected Python or SQL.

Recognizes schema calls and SQL literals carried by common expression/assignment
forms. This is a source lint, not proof about arbitrary dynamically generated SQL;
database role grants remain the runtime enforcement boundary.
"""

from __future__ import annotations

import ast
import os
import re
import sys
from pathlib import Path

EXCLUDED = {
    "alembic",
    "tests",
    ".venv",
    ".pytest_cache",
    ".mypy_cache",
    ".ruff_cache",
    ".tox",
    ".nox",
    "venv",
    "site-packages",
    "__pycache__",
    "build",
    "dist",
}
DDL = re.compile(
    r"(?:^|;)\s*(?:create|alter|drop|truncate)\s+"
    r"(?:(?:or\s+replace|unique|temporary|temp|unlogged)\s+)*"
    r"(?:table|schema|index|database|type|view|materialized\s+view|function|procedure|trigger|sequence)\b",
    re.IGNORECASE,
)


def call_name(node: ast.AST) -> str:
    if isinstance(node, ast.Attribute):
        return node.attr
    if isinstance(node, ast.Name):
        return node.id
    return ""


def contains_ddl(source: str) -> bool:
    tree = ast.parse(source)
    assignments: dict[str, list[ast.AST]] = {}
    for node in ast.walk(tree):
        if isinstance(node, ast.Assign):
            for target in node.targets:
                if isinstance(target, ast.Name):
                    assignments.setdefault(target.id, []).append(node.value)
        elif (
            isinstance(node, ast.AnnAssign)
            and isinstance(node.target, ast.Name)
            and node.value
        ):
            assignments.setdefault(node.target.id, []).append(node.value)

    def strings(node: ast.AST, seen: frozenset[str] = frozenset()) -> list[str]:
        if isinstance(node, ast.Constant) and isinstance(node.value, str):
            return [node.value]
        if isinstance(node, ast.Name) and node.id not in seen:
            return [
                value
                for item in assignments.get(node.id, [])
                for value in strings(item, seen | {node.id})
            ]
        if isinstance(node, ast.JoinedStr):
            return [
                "".join(
                    item.value
                    if isinstance(item, ast.Constant) and isinstance(item.value, str)
                    else " dynamic "
                    for item in node.values
                )
            ]
        if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Add):
            return [
                left + right
                for left in strings(node.left, seen) or [" dynamic "]
                for right in strings(node.right, seen) or [" dynamic "]
            ]
        if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Mod):
            return strings(node.left, seen)
        if isinstance(node, ast.Call):
            if call_name(node.func) in {"text", "DDL"} and node.args:
                return strings(node.args[0], seen)
            if isinstance(node.func, ast.Attribute) and node.func.attr == "format":
                return strings(node.func.value, seen)
        return []

    for node in ast.walk(tree):
        if not isinstance(node, ast.Call):
            continue
        name = call_name(node.func)
        if name in {"create_all", "drop_all"}:
            return True
        if name in {"execute", "exec_driver_sql", "text", "DDL"} and node.args:
            for sql in strings(node.args[0]):
                # Comments can prefix SQL or separate its keywords.
                sql = re.sub(r"/\*.*?\*/|--[^\n]*", " ", sql, flags=re.DOTALL)
                if DDL.search(sql):
                    return True
    return False


def scan(root: Path) -> bool:
    if not root.is_dir():
        return False
    for directory, dirs, files in os.walk(root, followlinks=False):
        dirs[:] = [
            name
            for name in dirs
            if name not in EXCLUDED and not name.endswith(".egg-info")
        ]
        for name in files:
            if name.endswith(".py") and contains_ddl(
                (Path(directory) / name).read_text(encoding="utf-8-sig")
            ):
                return True
    return False


if __name__ == "__main__":
    try:
        sys.exit(1 if scan(Path(sys.argv[1])) else 0)
    except (OSError, SyntaxError, UnicodeError, RecursionError):
        # Never print inspected source; an unreadable scan is not success.
        sys.exit(2)
