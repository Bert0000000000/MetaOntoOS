"""Pure policy-attestation value contracts.

This module defines deployment-owned runner configuration only.  It does not
load capabilities, execute a policy, read artifacts, or issue evidence.
"""

from __future__ import annotations

from typing import Annotated, Literal

from mate_control_plane.domain.payloads import Digest
from pydantic import BaseModel, ConfigDict, Field

_MAX_SAFE_INTEGER = 9_007_199_254_740_991
_NonEmptyText = Annotated[str, Field(min_length=1)]
_PositiveBoundedInt = Annotated[int, Field(gt=0, le=_MAX_SAFE_INTEGER)]


class PolicyRunnerProfile1(BaseModel):
    """Closed, immutable runner limits pinned by a deployment configuration."""

    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)

    engine_image_digest: Digest
    engine_version: _NonEmptyText
    runner_implementation_digest: Digest
    validator_implementation_digest: Digest
    capabilities_digest: Digest
    entrypoint: _NonEmptyText
    max_cases: _PositiveBoundedInt
    max_input_bytes: _PositiveBoundedInt
    max_bundle_bytes: _PositiveBoundedInt
    cpu_millis_per_case: _PositiveBoundedInt
    memory_bytes: _PositiveBoundedInt
    wall_millis_total: _PositiveBoundedInt
    network: Literal["DENY"] = "DENY"
    filesystem: Literal["READ_ONLY"] = "READ_ONLY"
    digest: Digest
