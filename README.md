# MetaPlatform-Ontology

MetaPlatform-Ontology is the greenfield implementation repository for MetaPlatform: a governed digital-employee and ontology platform whose external AI hosts consume platform-managed identity, employee, capability, service, memory and Artifact projections.

## Start here

1. All Agent workers read [`AGENTS.md`](AGENTS.md).
2. Architecture, product and delivery authority is indexed in [`docs/README.md`](docs/README.md).
3. The repository migration design is [`docs/superpowers/specs/2026-09-01-metaplatform-ontology-greenfield-repository-design.md`](docs/superpowers/specs/2026-09-01-metaplatform-ontology-greenfield-repository-design.md).
4. The complete delivery sequence is [`docs/superpowers/plans/2026-09-01-metaplatform-agile-program-delivery.md`](docs/superpowers/plans/2026-09-01-metaplatform-agile-program-delivery.md).

## Current status

The initial repository baseline contains approved specifications, ADRs, implementation plans and governance only. Product code and production readiness must be delivered through PI-0 to PI-6. The only production launch decision is current target-environment `platform-ga=PASSED`.

## Baseline verification

```powershell
pwsh -File scripts/verify-repository-baseline.ps1
```
