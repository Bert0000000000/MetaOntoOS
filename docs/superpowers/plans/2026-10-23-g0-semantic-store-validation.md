# G0 Semantic Store Validation Implementation Plan

> **For agentic workers:** Use subagent-driven-development or executing-plans. Execute the approved 0.2 target design; G0 must produce actual engine evidence, not a simulated winner.

**Goal:** Build and run a reproducible, isolated comparison of TypeDB 3.14.1 and Neo4j CE 2026.10.0 against the same logical ontology and V1–V12 requirements.

**Architecture:** A dependency-free Node probe package provides deterministic fixtures, independent expected results, strict evidence classification and separate HTTP adapters. Docker containers are dedicated to this worktree, loopback-only, equally limited; existing services and databases are not modified.

**Tech Stack:** Node built-ins, TypeDB HTTP API, Neo4j Query API, Docker CE images.

**Spec:** ../specs/2026-10-21-ontology-first-database-design.md and ../../discussions/2026-10-21-platform-data-redesign-roadmap.md.

**2026-10-23 status:** This plan's probe tooling and first evidence batch are delivered, including independent review corrections. User subsequently selected Neo4j (../../adr/0017-neo4j-ontology-authority.md). Original evidence remains TypeDB 3 pass/9 partial, Neo4j 1 pass/11 partial; production readiness is not granted. Future implementation focuses on Neo4j plus the platform semantic kernel. See ../../verification/2026-10-23-g0/README.md and ../specs/2026-10-23-semantic-store-contract.md.

## Global Constraints

- User approved implementation on 2026-10-23. Compatibility with current Supabase is not a selection score.
- All test data are synthetic; no real credentials, models, raw rows or configuration enter probes.
- Every result distinguishes native capability, adapter/platform enforcement, partial, unsupported and not-run. HTTP success alone is not proof.
- Existing Supabase containers, volumes, databases and running 3103/3104 services remain intact.
- Dedicated containers: metaontoos-g0-typedb-20261023 and metaontoos-g0-neo4j-20261023; loopback HTTP ports 56641 and 56642 respectively (56509–56608 are excluded by this Windows host); fixed 1.5 CPU and 1536 MiB memory each.
- Persist results and sanitized evidence under .local/g0; track concise verification reports in docs/verification/2026-10-23-g0. Do not claim production readiness from a probe.

## Task 1 Fixture and evidence contract

- [x] Create tools/ontology-g0/fixture.mjs and fixture.test.mjs. Use node:test red/green.
- [x] Export createFixture({size=100}), expectedDescendants(fixture,start,{workspace,version,maxDepth,publicOnly}), and summarizeEvidence(report).
- [x] Fixture shape: entities [{workspace,version,kind,id,key,name,visibility,value}], relations [{workspace,version,kind,id,from,to,quantity,authority}], supplies [{workspace,version,id,supplier,material,product}], models [{workspace,version,state}]. workspace g0_a/g0_b, version 1/2; kinds product/material/supplier. Keys include scope/version/kind/id. Relations are composition; include a hidden intermediate branch and platform-owned plus source-derived relations.
- [x] Evidence includes engine, version, checks [{id:V1..V12,status:pass/fail/partial/unsupported/not-run,layer:native/adapter/platform/mixed,summary,evidence}], metrics, timestamps and resource/image metadata. Missing or partial cases block an overall passing verdict.
- [x] Independently verify fixture oracles, tenant/version isolation and evidence status handling.

## Task 2 TypeDB native probe

- [x] Create tools/ontology-g0/typedb.mjs, consuming the shared fixture, exporting probe(options) with origin, username, password, runId, outputDir and fixture.
- [x] Use real schema/data transactions. Verify actual failures, commit/readback and transaction cleanup. Include type/role/cardinality, unique identity, multi-role relation, model versions, object queries, relationship queries, writer conflicts, idempotent operation markers, source authority, restart/export/import and scoped workload where feasible.
- [x] Record schema-lock behavior and exact engine vs platform gaps. Any unimplemented scenario remains partial or not-run, never passing by a documentation claim.
- [x] Use only the assigned container/database namespace and sanitized evidence.

## Task 3 Neo4j probe

- [x] Create tools/ontology-g0/neo4j.mjs with the same probe interface and fixtures.
- [x] Check Query API body errors as well as status. Use real graph nodes, relations and constraints, not only one JSON blob.
- [x] Run corresponding scenarios; document native gaps and implement prototype semantic validation only with explicit attribution and actual negative/concurrency tests.
- [x] Validate transaction readback, rollback, idempotence, cross-scope/hidden-path behavior and actual export/restart evidence. Unsupported cases cannot pass.

## Task 4 Runtime, integrated run and decision

- [x] Create guarded runtime/runner and README; validate loopback URLs, assigned resources and unique scope before writes. Refuse existing resources with mismatched ownership labels.
- [x] Run both probes with the same fixture and quotas; save raw sanitized results and image digests. Restart only owned probe containers if needed.
- [x] Run unit tests and fresh actual probes, independently review the combined diff/evidence, correct findings, then record a bounded selection decision and remaining gates.
- [x] Update design/roadmap authorization status and G0 progress accurately. Preserve successful test data/results until reviewed; no broad cleanup or production migration.
