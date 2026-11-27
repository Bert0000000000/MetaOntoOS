# Acceptance addendum 2026-11-26T03:55+08:00

STATUS: EVIDENCE ONLY — official verdict remains **not passed** until the independent
product-acceptance agent reclassifies and signs.

## What changed

- Mapping run `669e7554-b7be-4644-b129-4701c18c5714` applied against the active
  `local-ontology@23.1` model. Receipt: `{kind:"materializeObjects", revision:1}`.
- A semantic-object read now returns materialized facts:
  `GET /metaontoos-platform/semantic-data-api/objects?modelId=local-ontology&version=23.1`
  → 200, `pagination.total=135`, all `object-poc-material`.
- First record carries complete source evidence:
  `kind=file-asset`, `assetId=eab6c3...54mp5paZ`, `row=58`,
  `inputDigest=e85635...`, `mappingRunId=669e7554...`, `planDigest=771616...`.
- Relations are still 0, and only one object type has facts.
- Bound-object query `mode=draft` now exposes the underlying file rows too
  (e.g. inventory total=633 with `provenance.bindingIds`, `sourceId`, `sheet`,
  `originalRow`), while the same read with `mode=published` fails
  `BOUND_SOURCE_UNAVAILABLE` because the legacy object-release snapshots do not
  carry the current binding.

## Reclassification proposed for independent review

| Criterion | Before | Proposed | Why |
| --- | --- | --- | --- |
| ACC-003 / F2 | BLOCKED | PARTIAL | 135 material facts exist and are readable by the published model reference; only one type is populated and relations are empty, so it is not "all facts" yet. |
| A9 provenance | BLOCKED | PARTIAL | One material type has full row-level source evidence; other types were not materialized. |
| F3 data service over facts | BLOCKED | BLOCKED | The demo service still reads a raw asset, not the semantic object set; a `semantic` source kind does not exist. |
| ACC-002 application execution | BLOCKED | BLOCKED | Active model still has an action without `execution`, a condition step in the only flow, and identity rules without `runtime: exact-tuple@1`; no partner object release exists. |
| ACC-004 full backend DB suite | BLOCKED | BLOCKED | 17 tests require a dedicated acceptance DB plus `METAONTOOS_ACCEPTANCE_MUTATIONS=true`; running them against the fixed local workspace would mutate it. |

## Evidence

- `acceptance/addendum-03-55/object-facts.json` — counts, model ref, first record source.
- `fixes/mapping/v231-materialize.json` — check/apply receipt.
- `tools/materialize-v231.mjs` — plan copy and apply command.
