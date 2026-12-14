import type {ModelDefinition,ModelRecord} from '../ontology-kernel/contracts.ts';

/**
 * Pure rules for the internal model-change channel (D7, plan §2.3).
 *
 * Recognition adoption and data registration never write Neo4j directly: they extend the workbench
 * model and the outbox mirrors the resulting PostgreSQL revision into the kernel. Since Phase 1 the
 * kernel holds user model versions (`saveModel`/`publishModel` commands) as well, so the internal
 * channel may no longer name its target after the PostgreSQL revision alone: it appends every
 * internal revision to one reserved draft version. The browser never sees or addresses this version.
 *
 * The version is part of `canonicalDigest(definition)`, so retargeting a queued definition at the
 * resolved version must be followed by a digest recomputation; keeping these two steps in one pure
 * module makes that coupling testable without a database or a graph.
 */

/** Reserved prefix for internal drafts; user-visible versions from the workbench never start with it. */
export const INTERNAL_DRAFT_PREFIX='auto-';

/** Page size for the kernel directory scan; the kernel store caps `listModels` at 50 per page. */
export const INTERNAL_DRAFT_SCAN_PAGE_SIZE=50;

/**
 * Upper bound for the kernel directory scan that rediscovers the internal draft after a restart.
 *
 * ADR 0024 turns the directory from a couple of library models into one model version per object
 * type, so the old 200-version ceiling refused ordinary deployments and broke recognition/index
 * reads. The scan therefore pages to `pagination.total` instead of rejecting that size. The
 * remaining bound is deliberately high but finite: a workspace above it still needs an audit
 * before the channel can choose a target deterministically, so the caller fails loudly instead of
 * silently truncating the directory.
 */
export const INTERNAL_DRAFT_SCAN_LIMIT=20000;

/**
 * A promoted internal draft is retained as immutable kernel history, but it is no longer the head
 * for future registration/adoption. Promotion marks the draft through the ordinary `saveModel`
 * path after the user version is published; ignoring the marker made later adoptions branch from
 * an old copy and silently drop changes published after the first promotion.
 */
export function isPromotedInternalDraft(definition:ModelDefinition|null|undefined):boolean{
 const marker=(definition?.sections as Record<string,unknown>|undefined)?.internalDraft;
 return Boolean(marker&&typeof marker==='object'&&!Array.isArray(marker)&&(marker as Record<string,unknown>).status==='promoted');
}

/** Name for a newly created internal draft: `auto-<PostgreSQL revision>` (plan §2.3 suggestion). */
export function internalDraftVersionName(revision:number):string{
  if(!Number.isSafeInteger(revision)||revision<0)throw new Error('internal draft revision invalid');
  return INTERNAL_DRAFT_PREFIX+String(revision);
}

/**
 * The queued definition keeps the content projected at write time and only takes its final
 * `(modelId, version)` here, because the reusable draft version is resolved at flush time.
 */
export function retargetInternalDefinition(definition:ModelDefinition,modelId:string,version:string):ModelDefinition{
  return {...definition,modelId,version};
}

/**
 * Deterministic choice of the draft the outbox appends to. Only the internal channel creates
 * `auto-*` versions; if a crash ever left two drafts behind, the newest revision wins and the
 * tie is broken by version name so repeated flushes resolve to the same target.
 */
export function selectInternalDraft(records:ModelRecord[],modelId:string):{version:string;record:ModelRecord}|null{
 const drafts=records.filter(record=>record.definition?.modelId===modelId&&record.definition.version?.startsWith(INTERNAL_DRAFT_PREFIX)&&record.status==='draft'&&!isPromotedInternalDraft(record.definition));
  if(!drafts.length)return null;
  drafts.sort((left,right)=>right.revision-left.revision||left.definition.version.localeCompare(right.definition.version));
  const record=drafts[0]!;
  return {version:record.definition.version,record};
}
