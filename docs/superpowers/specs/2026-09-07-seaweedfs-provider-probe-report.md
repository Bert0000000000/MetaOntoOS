# Disposable SeaweedFS provider compatibility probe

Date: 2026-09-08 follow-up (historical baseline 2026-09-07). Status: **4.45
provider compatibility PASSED; 4.34 historical candidate FAILED**. This is
reproducible local provider evidence, not Artifact owner implementation,
production component admission, an `object-storage` Gate, or Feature Done.

## Reproduction and provenance

Run `pwsh -NoProfile -File scripts/test-seaweedfs-provider.ps1` from this repository.
It pulls the current exact image pin below and uses `uv run --isolated --no-project` with
Python 3.12, pytest 8.4.2, httpx 0.28.1 and botocore 1.40.18. Project dependency
resolution and the user's `uv.lock` are not used. The explicit test path is
`mate-platform-backend/tests/compatibility/seaweedfs_live_probe.py`; its filename
does not trigger ordinary suite collection or implicit Docker startup.

- Current candidate: `chrislusf/seaweedfs:4.45`; see the follow-up result below.
- Historical candidate: `chrislusf/seaweedfs:4.34`.
- Registry index pinned by `docker buildx imagetools inspect`:
  `sha256:6620371e8af8282056685c652d4637265698c9e2c2d59f9594e6ac333ad6c634`.
- Registry-reported linux/amd64 manifest:
  `sha256:d86664d0cbf98e06dbec8e089e365353517547087fb01b3173234c82a62d0bd3`.
- [Official security advisory](https://github.com/seaweedfs/seaweedfs/security/advisories/GHSA-56wq-x3wv-3ff4)
  names 4.34 as the cross-bucket copy-source traversal fix. This establishes the
  selected fix floor, not comprehensive vulnerability/signature/SBOM admission.

Each invocation creates a new UUID-named and UUID-labeled container. Its only
published port is S3 on `127.0.0.1` with a Docker-assigned port. `/data` is a
128 MiB tmpfs; a temporary read-only config supplies randomly generated,
invocation-only S3 credentials. No credential is printed or stored in this report.
The fixture uses actual botocore S3 SigV4 signing; anonymous requests are tested
and denied. These provider-admin test credentials do not stand in for human,
employee, Artifact owner or tenant authorization.

Server flags are `server -dir=/data -s3 -s3.config=/probe-config/s3.json
-ip=127.0.0.1 -s3.ip.bind=0.0.0.0 -volume.max=64
-master.volumeSizeLimitMB=32`. Separate random buckets use real bucket-versioning
configuration, except the deliberate unversioned negative. The client under
test is the existing `mate_clients.seaweedfs.S3ObjectTransport` without modification.

## Observed results

The complete enhanced run returned **6 passed, 2 failed, 0 skipped in 46.20 s**.
Diagnostic-only additions to the two failures were then rerun separately:
**2 failed, 6 deselected in 10.85 s**. Ruff passes for the final probe source.
The root agent independently reran the final complete source and reported
**6 passed, 2 failed, 0 skipped in 19.55 s**, with the same conditional-version
diagnostics (execution session 69017, exit 1).

| Case | Observed result |
| --- | --- |
| Versioned conditional PUT, exact HEAD and GET | PASS; non-null provider generation/ETag and original bytes verified |
| Duplicate conditional create | PASS; conflict, original exact version and latest bytes unchanged |
| Unsigned request | PASS; HTTP 403 |
| Unversioned upload | PASS; adapter rejects missing/null generation |
| Old generation after a newer version is written | FAIL; exact GET with original If-Match returns HTTP 412 / PreconditionFailed |
| Wrong ETag conditional delete | PASS; conflict and original generation remains |
| Delete old generation and verify absence | FAIL; exact HEAD with original If-Match returns HTTP 412, not absence |
| Eight concurrent creates at one key | PASS; one successful version, seven conflicts in this run |

Sanitized diagnostic output from the final focused run:

```text
test_exact_version_survives_latest_replacement
old version without If-Match: HTTP 200, original bytes verified
AssertionError: provider HTTP 412, code=PreconditionFailed

test_exact_version_delete_leaves_no_generation
deleted old version without If-Match: HTTP 404
new version exact/latest: HTTP 200, new bytes verified
AssertionError: provider HTTP 412, code=None

2 failed, 6 deselected in 10.85s
```

These observations isolate a conditional-version compatibility problem at the
provider boundary: the old generation exists and reads correctly without the
condition, but fails with its original ETag; deletion removes the old generation
and retains the newer version, yet the conditional absence probe returns 412.
Whether the provider evaluates the conditional header against latest metadata
requires source-level investigation; that root-cause interpretation is not
claimed as proven here. HTTP 412 must not be translated into absence, and the
adapter must not drop its required generation/ETag contract to make this pass.
The original transport also returned `ObjectNotAvailable` for these two cases
before raw signed diagnostic calls were added.

## Cleanup and limitations

The final fixture resolves only its exact UUID name and verifies the UUID label
before `docker rm -f -v` against the resolved container ID, including after a
timed-out `docker run`. `/data` tmpfs avoids new anonymous data volumes. Final
`docker ps -a --filter label=metaplatform.disposable-seaweedfs-probe` returned no
containers. The shared downloaded candidate image remains cached for reproduction.

Early troubleshooting runs used the image's implicit `/data` volume and
`docker rm -f` before cleanup review identified the anonymous-volume issue.
Those removed containers' volume IDs were not retained, so possible early
anonymous-volume remnants cannot now be safely attributed and were not deleted.
No existing application service or unidentified Docker volume was modified.
The first setup was corrected for S3 listen address; a second setup's two-volume
limit exhausted bucket collections and was corrected before the reported full
run. Neither setup failure is counted as a provider semantic result.

The historical 4.34 probe did not validate production trust roots, signatures/SBOM, separate
reader/writer/maintenance identities, tenant or copy-source isolation, encryption,
multipart/range/presigning, legal hold, COMPLIANCE/GOVERNANCE retention, recovery,
rollback, cloud/private topology, Artifact owner, or Object API. The image cannot
be admitted under the current object transport contract on those historical
results. The 4.45 follow-up below resolves the two conditional-version failures;
the remaining owner, lifecycle and Gate requirements are unchanged.

## Follow-up candidate: SeaweedFS 4.45 (2026-09-08)

The upstream fix for named-version conditional reads is included in 4.45
([commit `d8a189f`](https://github.com/seaweedfs/seaweedfs/commit/d8a189f07f9d6c11fef5f12131355d6cff740806)). The immutable registry index is
`sha256:fc9f76fa993ad69966ffeb2f65d0318fcae39c6f8e20cf68ef7b3a5cb97769e5`;
the linux/amd64 manifest is
`sha256:0a94aac557ead0a6b3350df86b2d4fea0a5793590e1fbf5f35d41cac0dc22b40`.

The same isolated probe and dependency set was rerun through the repository
runner with the 4.45 index pin. It returned **8 passed in 56.58 s**. Both
previously failing cases now pass: exact old-generation GET with its ETag after
a newer write, and exact deleted-generation HEAD with its ETag. The runner and
probe are now pinned to this candidate and a static consistency test guards the
two pins.

This is provider compatibility evidence only. It does not create an Artifact
owner, seal/lifecycle provider, policy producer, Evidence/attestation link,
Approval/Receipt, target-environment recovery evidence or a production Gate
pass; those requirements remain open.
