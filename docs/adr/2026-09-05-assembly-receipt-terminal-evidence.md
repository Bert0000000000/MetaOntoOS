# ADR: AssemblyReceipt terminal evidence

- **Status:** Accepted for implementation; verification remains pending
- **Date:** 2026-09-05
- **Decision authority:** Existing product scope and the user's delegated iteration implementation mandate; recorded by the executing agent, not a release approval
- **Scope:** Runtime plan Tasks 1 and 2; `REQ-M05-ASSEMBLYRECEIPT-CREATE`, `REQ-M05-ASSEMBLYRECEIPT-READ`, `REQ-M05-EPHEMERALEMPLOYEEINSTANCE-RETIRE`

## Conflict and authority

The [product specification](../superpowers/specs/2026-09-01-metaplatform-product-modules-design.md), section 6.5, requires an immutable AssemblyReceipt to bind its recovery result. The current kernel contract omits the persisted `receipt_kind` from its Digest payload and requires every receipt's `expires_at` to follow `created_at`. A cleanup receipt recorded after its instance expires cannot satisfy that constraint. Hashing a separate database-only payload would create incompatible evidence authorities.

This decision repairs the shared implementation contract to satisfy that existing product requirement. It does not expand the product scope or attest that any feature or release has passed acceptance.

## Decision

1. The shared AssemblyReceipt contract must include the persisted lifecycle result `receipt_kind` in its canonical Digest payload. Its fixed object discriminator remains `ASSEMBLY_RECEIPT`; the lifecycle result is a distinct field. Use the existing owned lifecycle vocabulary consistently across the kernel, database, generated schemas and consumers.
2. `created_at` is the time the receipt fact is recorded. `expires_at` is the referenced ephemeral authority's expiry, not an expiry of the immutable evidence. Assembly creation still requires an unexpired authority. Terminal receipts may be recorded at or after authority expiry and must preserve that original expiry. Do not extend authority to make a receipt validate.
3. Capture one database timestamp per terminal transition, use it for the transition and the receipt, and derive the canonical Digest from the exact persisted domain facts. Digest validation must include `receipt_kind`; changing the result must invalidate the Digest. Storage audit metadata is not an additional competing domain payload.
4. Synchronize Python contracts, generated JSON/OpenAPI schemas, assembly producers, persistence DTOs, database canonicalization and all affected consumer tests before closing Task 2. Record any schema/version/Digest change explicitly in the existing Interface Registry and evidence; never silently reinterpret an old Digest as a new one.
5. Existing immutable receipts remain immutable. This source correction does not authorize rewriting receipts or deploying into an existing database. Any applied environment or externally consumed old contract requires a separately reviewed compatibility/migration path with original evidence retained.

## Required evidence

- A failing regression for the omitted lifecycle result and a post-expiry cleanup receipt, followed by passing kernel and real PostgreSQL tests.
- Recompute both assembled and terminal receipt Digests from persisted domain fields and compare the result with both stored Digest columns; tampering with `receipt_kind` must fail.
- Normal and maintenance cleanup use the same shared contract and timestamp semantics; replay returns the existing immutable receipt.
- Generated schema/consumer validation and an independent review of this decision plus its implementation.

## Consequences and rollback

Old pre-correction payloads cannot prove the lifecycle result. Their evidence must not be promoted as corrected evidence. If this decision is wrong, affected consumers and canonical vectors need coordinated revision; retaining immutable original receipts makes that discrepancy auditable. Roll back source and its dependent consumers together before deployment, never edit recorded facts in place.
