# MetaPlatform-Ontology Source Migration Manifest

## Snapshot

- Target repository: `D:\Hermes\Workspace\10_Projects\MetaPlatform-Ontology`
- Source repository: `D:\Hermes\Workspace\10_Projects\2026-07-02-MetaPlatform`
- Source commit: `58650fdb` (`docs(delivery): complete full agile release plan`)
- Migration date: 2026-09-01
- Migration mode: clean greenfield repository; documentation and governance only
- Authority after migration: target repository files, not the source checkout

The SHA-256 values below were calculated from the source files before target normalization. Target files intentionally differ where the old repository path, superseded roadmap, identity transition assumptions or historical Alembic chain were replaced by the approved greenfield design.

## Imported authority set

| # | Target file | Source SHA-256 | Target treatment |
|---:|---|---|---|
| 1 | `docs/superpowers/specs/2026-08-31-federated-digital-employee-platform-design.md` | `93D3CCA05DFE5549F07CE96BD9C6A089C241396BF38CFAFEF856060F00A10C0B` | Imported; canonical architecture |
| 2 | `docs/superpowers/specs/2026-09-01-metaplatform-product-modules-design.md` | `CEC62D73336174DC3D276CDFE5DEE8230236BC1F49CD03B3701261CD97E5F5DB` | Imported; canonical product scope |
| 3 | `docs/superpowers/specs/2026-09-01-metaplatform-agile-delivery-operating-model.md` | `CC23AAED4A275DFCE634B518F9DB75D5B02A0901356C5159D6D1F5FCC1E4B0C5` | Imported; identity and final-candidate wording normalized |
| 4 | `docs/adr/2026-09-01-intelligent-orchestration-engine.md` | `81E06AE2BC95726D02475B27690F5EF7AB24EA2C6BD3382B1BDC8544549C58D5` | Imported; accepted ADR |
| 5 | `docs/superpowers/plans/2026-09-01-metaplatform-agile-program-delivery.md` | `32F1DA3F90EC4BA99D293D1E2F83B52EB23389BDC4052F53B99E65157244588B` | Imported; canonical `0001–0014` chain and greenfield identity normalized |
| 6 | `docs/superpowers/plans/2026-09-01-metaplatform-first-release-closure.md` | `A64239EFE806C805E73EC05A140195807665987B1BED62CFEB17243D7339F5D9` | Imported; PI migration waves and identity authority normalized |
| 7 | `docs/superpowers/plans/2026-09-01-platform-production-convergence-gates.md` | `2240B32A2DDC6D40E09F40E9E30B511DC0F3B8B370521CF6082C6B41306621A0` | Imported; production Gate authority |
| 8 | `docs/superpowers/plans/2026-09-01-metaplatform-control-plane-v1.md` | `436EB4075F55B7770BAB840E51C3EA1962E9196BCD73693E97C092B7E7068F9B` | Imported; greenfield `0002` and control-plane paths normalized |
| 9 | `docs/superpowers/plans/2026-09-01-metaplatform-runtime-employee-host-v1.md` | `03BF095725FFE55CF52CBE496406907055EB0F65CC8651D6363EF3D9D0D73EB4` | Imported; `0003` owns Employee/Runtime/Artifact core |
| 10 | `docs/superpowers/plans/2026-09-01-metaplatform-artifact-application-output-v1.md` | `6D314EEDFF8D4E1432C57809F8B4ED6536A62C187353B8249FA5647A4A27B19B` | Imported; `0005` dependency normalized |
| 11 | `docs/superpowers/plans/2026-09-01-metaplatform-ontology-skill-mcp-v1.md` | `0E2F48AB0F4D4FADD976FF34BB84D7523723E76DC313E274130939B0D7FC19E6` | Imported; split into `0006` Skill/MCP and `0010` ontology quality/evolution |
| 12 | `docs/superpowers/plans/2026-09-01-metaplatform-action-data-knowledge-memory-v1.md` | `457B4438BBFCFA2A5DB06E39BC7ED99BDF10511F40995406C4C77C676DD3933A` | Imported; split into `0008` Action/Data/Knowledge and `0013` Memory |
| 13 | `docs/superpowers/plans/2026-09-01-metaplatform-tenant-deployment-operations-v1.md` | `546AC0612C8E9404BF815718A4BD1758DDCB9D0971A3D6A62386CE4FC83A73FE` | Imported; `0014` dependency normalized |
| 14 | `docs/superpowers/plans/2026-09-01-metaplatform-database-release-and-upgrade-safety.md` | `4E22BB1B1446E0DE9F4E53B0EAA5E0B494D63AF50E53638E8253B90DE90804C7` | Reauthored for greenfield `0001–0014`, per-PI dual-topology release and single identity authority |
| 15 | `docs/superpowers/plans/2026-09-01-metaplatform-ga-release-and-cutover.md` | `E0BE87A8C6BB821AC69E8285166188DB04E29035708228446BE5671E1EA51491` | Imported; GA now requires every greenfield PI migration receipt pair |
| 16 | `docs/superpowers/plans/2026-09-01-mvp-01-order-insight-action.md` | `76F6B5BE759CEF6F0E5478DC91493B5E63E77A13325303C83E174767ADB79B1E` | Imported; greenfield `0004`, Runtime/Artifact dependency and canonical evidence normalized |
| 17 | `docs/superpowers/plans/2026-09-01-mvp-02-contract-review.md` | `94CD68DDD150404798E59F3A5AD8390BD4BFF8BE555570E784BF6070548393A2` | Imported; greenfield `0007` dependency normalized |
| 18 | `docs/superpowers/plans/2026-09-01-mvp-03-ontology-factory.md` | `D6C1068CE09F309D029A23E15DE027CA91FC0749A132204214CB60AE2E92B906` | Imported; greenfield `0009` dependency normalized |
| 19 | `docs/superpowers/plans/2026-09-01-mvp-04-ontology-operations.md` | `0E34CDFC0187BD250E37B369A76E3B8833C7D8F9081A006CB24CF480FDF172D1` | Imported; greenfield `0011–0012`, external-integration and Memory ownership normalized |

## Deliberate exclusions

- `docs/superpowers/plans/2026-09-01-digital-employee-platform-mvp-roadmap.md`: superseded by the complete agile program and four business MVP plans; its old code inventory is not valid in the greenfield repository.
- Source `.git`, application code, infrastructure code, generated assets, databases, build output, temporary directories, untracked work and running-service state.
- Source `agent.md` and `CLAUDE.md`: replaced by target `AGENTS.md` plus compatibility pointers to prevent duplicated governance.
- Historical database revisions and identity-retirement work: replaced by the canonical greenfield chain and Supabase Auth → Keycloak authority from `0001`.

## Greenfield normalization record

- The repository starts with documentation/governance only; no feature is represented as implemented.
- The canonical database chain begins at `0001_platform_foundation` and has exactly one planned head, `0014_deployment_operations_v1`.
- `0003` owns Employee/Runtime/Artifact core; business MVP plans consume those contracts rather than recreate them.
- `0006` and `0010`, and `0008` and `0013`, are intentionally separated to preserve PI order and unique migration ownership.
- Supabase Auth is the only Human identity authority; Keycloak is the identity broker and Token Exchange/Service/Runtime issuer.
- Old business data remains external and is accessed through governed connectors, federation or explicit audited import jobs.
- Completion and production status require current executable evidence and `platform-ga=PASSED`; migrated documents alone are not delivery evidence.
