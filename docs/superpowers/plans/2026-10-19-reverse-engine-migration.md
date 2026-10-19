# Reverse ontology engine migration implementation plan

Goal: run the existing reverse discovery kernel behind MetaOntoOS document recognition without replacing platform ownership.

Architecture: portable Python kernel over JSONL; backend owns full-data preparation and candidate adaptation; authenticated dsh bridge owns staged model execution. No old-platform runtime dependency.

## Global constraints
- Source snapshot: MetaOntoOS 989e643aa33492f61312e6d07127a36a943fc304; source engine: D:/code/MetaPlatform current backend.
- Do not change old platform, existing services, databases, or secrets.
- No autonomous adoption/publication; preserve exact evidence and authorization.
- Claims of quality require evidence; no live model configured means no live-quality claim.

## Tasks
- [x] Portable Python engine under engines/reverse-ontology: vendor core/rules/generation_quality, decouple model transport, JSONL runner and meaningful regression tests. Run unittest and vendored pytest regressions.
- [x] Backend adapter: build bounded full-data input from authorized stored datasets; convert structured draft to existing candidate contract with validated discovery metadata; preserve explicit mappings on adoption. Test aliases, composite keys, unsupported inheritance, references and user edits.
- [x] Integration: bounded cancellable Python runner; recognition transport dispatches table inputs to engine and stage requests to existing bridge. Extend dsh inference to stage JSON results with existing durable proofs. Pure-text path stays supported.
- [x] Verify targeted suites, type/build checks where locked dependencies are available, review diff, record environment gaps and deployment setup. Deliver isolated branch and portable patch without pushing or deploying.

Each implementation task starts with failing behavioral tests, implements the smallest cohesive change, runs regression tests and receives independent review. Completion checklist and evidence are recorded in docs/development/reverse-engine-migration.md.
