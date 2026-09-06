# Object authority configuration admission

This is the pulled-forward **configuration-only** part of STORY-6.2-01,
production convergence Task 4. The sibling `artifact-object-api` chart has the
same profile contract. Neither chart deploys a server, applies a bucket policy,
creates credentials, enforces retention, nor authenticates an Artifact reader.
The rendered immutable ConfigMap is desired configuration for future owners.
Its `NOT_IN_RUNTIME` capability annotation is not a production Gate status.

Ownership and requirements remain unchanged: STORY-6.2-01 owns the storage
profile; STORY-3.3-02 owns the SeaweedFS client; the Artifact owner consumes it
under REQ-M03-ARTIFACTENVELOPE-CREATE/READ/UPDATE/RETIRE and
IF-REST-M03-LIFECYCLE. This profile adds no public interface or metadata store.
See the production convergence plan and Artifact content owner contract in
`docs/superpowers/` for the authoritative lifecycle and security requirements.

Both charts intentionally reject default values. Supply a complete values file
with a digest-only image reference, exact tenant/classification bucket and prefix,
distinct reader/writer/maintenance identities and either `cloud` or
`connected-private` topology. Values Schema rejects unsafe overrides before any
manifest is emitted; a template guard also rejects shared identities.
PostgreSQL owns metadata and SeaweedFS owns bytes. Supabase Storage remains
disabled. Audit retention requests COMPLIANCE, ordinary Artifact retention
requests GOVERNANCE, and administrative bypass is forbidden. Content limits
may only be tightened. Do not put credentials or service assertions in values.

```powershell
helm template object-profile infra/helm/charts/seaweedfs -f approved-values.json
helm template object-profile infra/helm/charts/artifact-object-api -f approved-api-values.json
```

Rendering checks structure and selected constraints only. It does **not** verify
the image exists, that it contains the cross-bucket security fix, signatures,
SBOM/license, secret provisioning, authorization, generation/ETag semantics,
object-lock enforcement or independent deployment domains. A syntactically
valid supplied Digest is not trusted or approved by rendering.

## Local tests

Use the local Helm CLI, or set `METAPLATFORM_HELM_IMAGE` to the inspected image ID
of an already installed Helm image. The test path never pulls an image and uses
read-only mounts, disabled networking and no Docker socket inside the container.

```powershell
mate-platform-backend/.venv/Scripts/python.exe -m pytest mate-platform-backend/tests/compatibility/test_seaweedfs_object_authority.py -q
```

Tests exercise actual Helm schema validation and output for both topology labels,
immutable configuration and unsafe override rejection. Both labels in a render
are **not** tests against actual cloud/private environments. Missing Helm is an
explicit failure, not a skip or success. No Gate evidence is written.

## Remaining implementation and rollback

Live SeaweedFS/Object API workloads, a security-fixed pinned provider image,
authenticated owner pools/roles, service policies and bucket initialization,
generation/conditional compatibility, tenant denial, restore, hold/delete races
and rollback remain NOT_EXERCISED. Applying the ConfigMap alone does not close
any of those prerequisites or unblock the content owner.

Task 1's production runner, locked toolchain and production component registry
are still absent. The existing Gate schema and component matrix only implement
GATE-0 ENABLER; this increment deliberately adds no unregistered production
evidence or alternate runner. Their compatible extension must precede the live
`object-storage` Gate.

No cluster, database or bucket is changed by the local tests. A configuration
revision can be rendered separately and reviewed by Digest; the immutable
ConfigMap is not an in-place mutable authorization source. Operational rollback
of a future owner must preserve retained objects and database guards and use
its tested prior image/configuration. Deleting or replacing this configuration
alone must never be treated as storage rollback or permission revocation.
