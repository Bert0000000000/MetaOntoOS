"""Application service for the single digital-employee lifecycle authority."""

from __future__ import annotations

from .repository import EmployeeControlRepository


class EmployeeControlService:
    """Expose validated lifecycle operations without storing a second state copy."""

    def __init__(self, repository: EmployeeControlRepository) -> None:
        if not isinstance(repository, EmployeeControlRepository):
            raise TypeError("EmployeeControlService requires the PostgreSQL repository")
        self._repository = repository

    def create_definition(self, **values: object) -> object:
        return self._repository.create_definition(**values)  # type: ignore[arg-type]

    def register_package(self, **values: object) -> object:
        return self._repository.register_package(**values)  # type: ignore[arg-type]

    def create_version(self, **values: object) -> object:
        return self._repository.create_version(**values)  # type: ignore[arg-type]

    def publish(self, **values: object) -> object:
        return self._repository.publish(**values)  # type: ignore[arg-type]

    def update_version(self, **values: object) -> object:
        return self._repository.update_version(**values)  # type: ignore[arg-type]

    def revise_policy(self, **values: object) -> object:
        return self._repository.revise_policy(**values)  # type: ignore[arg-type]

    def get_version(self, version_id: object, principal: object) -> object:
        return self._repository.get_version(version_id, principal)  # type: ignore[arg-type]

    def create_instance(self, **values: object) -> object:
        return self._repository.create_instance(**values)  # type: ignore[arg-type]

    def assign(self, **values: object) -> object:
        return self._repository.assign(**values)  # type: ignore[arg-type]

    def get_assignment(self, assignment_id: object, principal: object) -> object:
        return self._repository.get_assignment(assignment_id, principal)  # type: ignore[arg-type]

    def bind_policy(self, **values: object) -> object:
        return self._repository.bind_policy(**values)  # type: ignore[arg-type]
