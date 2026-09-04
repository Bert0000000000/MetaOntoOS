"""Use-case facade over the single PostgreSQL Runtime ledger."""

from __future__ import annotations

from .repository import RuntimeRepository


class RuntimeService:
    def __init__(self, repository: RuntimeRepository) -> None:
        if not isinstance(repository, RuntimeRepository):
            raise TypeError("RuntimeService requires the PostgreSQL Runtime repository")
        self._repository = repository

    def create_business_session(self, **values: object) -> object:
        return self._repository.create_business_session(**values)  # type: ignore[arg-type]

    def create_work_item(self, **values: object) -> object:
        return self._repository.create_work_item(**values)  # type: ignore[arg-type]

    def create_run(self, **values: object) -> object:
        return self._repository.create_run(**values)  # type: ignore[arg-type]

    def open_host_session(self, **values: object) -> object:
        return self._repository.open_host_session(**values)  # type: ignore[arg-type]

    def acquire_lease(self, **values: object) -> object:
        return self._repository.acquire_lease(**values)  # type: ignore[arg-type]
