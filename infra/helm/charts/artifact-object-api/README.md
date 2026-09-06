# Artifact Object API configuration admission

This chart produces an immutable desired-profile ConfigMap only. It does not
deploy an API, create a credential or apply a storage policy. See the sibling
[SeaweedFS profile README](../seaweedfs/README.md) for usage, authority boundaries,
local tests, remaining prerequisites and rollback limits. Both chart profiles
are owned by STORY-6.2-01 and remain NOT_IN_RUNTIME.
