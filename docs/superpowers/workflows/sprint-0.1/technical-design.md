# Sprint Technical Design: SPRINT-0.1

- Sprint ID: SPRINT-0.1
- Goal ID: GOAL-SPRINT-0.1
- DRI: cross-functional-delivery-lead
- Story: STORY-0.1-01

## Authority references

The workflow document is an evidence projection. It references, and does not reproduce or supersede, the registered planning authorities.

- [Sprint Board](../../../../acceptance/release/v1/sprint-board.yaml)
- [Requirement Traceability Matrix](../../../../acceptance/release/v1/requirements.yaml)
- [Interface Registry](../../../../acceptance/release/v1/interface-registry.yaml)
- [Ownership Matrix](../../../../acceptance/release/v1/ownership-matrix.yaml)
- [Migration Chain](../../../../acceptance/release/v1/migration-chain.yaml)

## Authoritative objects and lifecycle

`SprintWorkflow` is a workflow evidence projection. The Sprint Board remains authoritative for Sprint assignment, the Goal Board remains authoritative for delivery status, and the Requirement, Interface, ownership, and migration registries remain authoritative for their own records. SPRINT-0.1 introduces no product lifecycle operation.

## Tenant and dual-subject authorization

SPRINT-0.1 creates no service or data access path. The templates require later Sprints to specify tenant binding and dual-subject, OpenFGA, OPA, and server-side reauthorization. A missing or unverifiable authorization design is failure-closed at validation time.

## Contracts and compatibility

The document validator consumes `SprintWorkflow.prd_ref` and `SprintWorkflow.design_ref`, resolves them only inside the repository, and verifies Markdown links to registered authorities. It does not publish a product REST, MCP, A2A, event, UI, or host contract. Compatibility for future product surfaces remains in the [Interface Registry](../../../../acceptance/release/v1/interface-registry.yaml).

## Schema and migration ownership

No schema or migration is created in this Sprint. Any future migration must be owned through the [Ownership Matrix](../../../../acceptance/release/v1/ownership-matrix.yaml) and follow the [Migration Chain](../../../../acceptance/release/v1/migration-chain.yaml); runtime DDL is prohibited.

## Failure behavior

The release-plan validator fails closed when a workflow document reference is absent, outside the repository, missing, mismatched with its Sprint/Goal/DRI, missing a required authority link, missing PRD acceptance criteria, or missing technical-design failure, recovery, or rollback content. It does not infer a status transition from document existence.

## Observability

The validator emits stable failure codes with the Sprint identifier. Focused tests capture the RED/GREEN behavior; release-plan validation provides the current aggregate status. No runtime telemetry or audit record is claimed by this Enabler.

## Recovery

If a workflow document contract change is defective, restore the last compatible reviewed document and validator commit, rerun focused validation, and reconcile the workflow record against the registered authorities. No data recovery is required because this Sprint creates no runtime state.

## Rollback

Rollback reverts the templates, SPRINT-0.1 workflow documents, and validator together to the prior compatible source revision. The Goal Board is not advanced, and no Requirement, Interface, ownership, migration, or evidence receipt is altered by this rollback.
