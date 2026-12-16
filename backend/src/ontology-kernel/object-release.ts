import {KernelError, type KernelTransaction, type ModelDefinition, type ModelRecord, type ObjectRelease, type ObjectType, type PublishObjectReleasePayload, type RelationType} from './contracts.ts';
import {canonicalDigest, validateModel} from './validation.ts';

type JsonRecord = Record<string, unknown>;

const COLLECTIONS = ['objects','relations','actions','flows','bindings','rules','identityRules','valueRules','measures'] as const;
const isRecord = (value: unknown): value is JsonRecord => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const clone = <T>(value: T): T => structuredClone(value);
const sortById = (items: JsonRecord[]): JsonRecord[] => [...items].sort((left, right) => String(left.id ?? '').localeCompare(String(right.id ?? '')));

/** The owner of a relation is its source object; legacy relations only carry role order. */
export function relationOwner(relation: JsonRecord): string | undefined {
  if (typeof relation.from === 'string' && relation.from) return relation.from;
  const roles = relation.roles;
  if (!Array.isArray(roles) || !isRecord(roles[0]) || !Array.isArray(roles[0].objectTypeIds)) return undefined;
  const first = roles[0].objectTypeIds[0];
  return typeof first === 'string' && first ? first : undefined;
}

function normalizedWorking(working: unknown): JsonRecord {
  const result = isRecord(working) ? clone(working) : {};
  for (const key of COLLECTIONS) if (!Array.isArray(result[key])) result[key] = [];
  return result;
}

function outsideWorking(working: unknown, objectId: string): JsonRecord {
  const result = normalizedWorking(working);
  result.objects = (result.objects as JsonRecord[]).filter(item => item.id !== objectId);
  result.relations = (result.relations as JsonRecord[]).filter(item => relationOwner(item) !== objectId);
  for (const key of COLLECTIONS) {
    if (key === 'objects' || key === 'relations') continue;
    result[key] = (result[key] as JsonRecord[]).filter(item => item.objectId !== objectId);
  }
  return result;
}

/**
 * Everything the release must leave byte-identical. The target object's own definition, its
 * outgoing relations and its entries in the workbench collections are excluded; model identity,
 * snapshot metadata and release logs are excluded because a publication necessarily changes them.
 */
export function definitionOutsideObject(definition: ModelDefinition, objectId: string): unknown {
  const objectTypes = sortById((definition.objectTypes ?? []).filter(item => item.id !== objectId).map(item => clone(item) as unknown as JsonRecord));
  const relationTypes = sortById((definition.relationTypes ?? []).filter(item => relationOwner(item as unknown as JsonRecord) !== objectId).map(item => clone(item) as unknown as JsonRecord));
  const sections = isRecord(definition.sections) ? clone(definition.sections) : {};
  delete sections.snapshot;
  delete sections.releases;
  if (isRecord(sections.source)) {
    const source = clone(sections.source);
    delete source.releases;
    delete source.snapshot;
    source.working = outsideWorking(source.working, objectId);
    if (!isRecord(source.semantics)) source.semantics = {items:[]};
    sections.source = source;
  }
  return {objectTypes,relationTypes,sections};
}

/** The exact part of the authority a single object release may change. */
export function ownedObjectProjection(definition: ModelDefinition, objectId: string): unknown {
  const working = normalizedWorking(isRecord(definition.sections) && isRecord(definition.sections.source) ? definition.sections.source.working : {});
  const ownedCollections: JsonRecord = {};
  for (const key of COLLECTIONS) {
    if (key === 'objects') ownedCollections[key] = (working.objects as JsonRecord[]).filter(item => item.id === objectId);
    else if (key === 'relations') ownedCollections[key] = (working.relations as JsonRecord[]).filter(item => relationOwner(item) === objectId);
    else ownedCollections[key] = (working[key] as JsonRecord[]).filter(item => item.objectId === objectId);
  }
  return {
    objectType: clone((definition.objectTypes ?? []).find(item => item.id === objectId) ?? null),
    relationTypes: sortById((definition.relationTypes ?? []).filter(item => relationOwner(item as unknown as JsonRecord) === objectId).map(item => clone(item) as unknown as JsonRecord)),
    working: ownedCollections,
  };
}

/**
 * Re-insert the entries a single object owns where the active snapshot kept them. Everything the
 * object does not own stays in its active position, so a release over a small part of a big draft
 * cannot reorder or rewrite the rest of the published model. Entries that are new to the active
 * snapshot (a first publication) are appended in source order.
 */
function replaceOwnedEntries<T>(active: T[], owned: T[], isOwned: (item: T) => boolean): T[] {
  const first = active.findIndex(isOwned);
  const remaining = active.filter(item => !isOwned(item));
  if (first < 0) return [...remaining, ...owned];
  const before = active.slice(0, first).filter(item => !isOwned(item)).length;
  return [...remaining.slice(0, before), ...owned, ...remaining.slice(before)];
}

/**
 * Compose the next published whole-model snapshot: start from the active publication and replace
 * only the projection the target object owns with the source draft's projection.
 *
 * A normal edit leaves the workspace head far ahead of the active snapshot (it may add or change
 * many objects). Requiring the draft to differ only in the target object made "publish object"
 * unusable in exactly that state, so the merge is scoped by ownership instead: object type,
 * outgoing relations, every workbench collection entry whose `objectId` is the target, and the
 * model metadata (modelId, version, snapshot, release log, sources, semantics) stay those of the
 * active publication. Other unpublished head edits never reach the published model; if the merged
 * target refers to something the active publication does not have, `validateModel` refuses the
 * release after the merge instead of silently dropping the reference.
 */
export function mergeOwnedObjectProjection(activeDefinition: ModelDefinition, sourceDefinition: ModelDefinition, objectId: string): ModelDefinition {
  const projection = ownedObjectProjection(sourceDefinition, objectId) as {objectType: JsonRecord | null; relationTypes: JsonRecord[]; working: JsonRecord};
  if (!projection.objectType) throw new KernelError('OBJECT_NOT_FOUND', 'The source draft has no such object type');
  const activeSections = isRecord(activeDefinition.sections) ? activeDefinition.sections : {};
  if (!isRecord(activeSections.source)) throw new KernelError('SECTIONS_MISSING', 'The active publication has no workbench sections');
  const definition = clone(activeDefinition);
  definition.objectTypes = replaceOwnedEntries(clone(definition.objectTypes ?? []), [clone(projection.objectType) as unknown as ObjectType], item => item.id === objectId);
  definition.relationTypes = replaceOwnedEntries(clone(definition.relationTypes ?? []), clone(projection.relationTypes) as unknown as RelationType[], item => relationOwner(item as unknown as JsonRecord) === objectId);
  const sections = definition.sections as JsonRecord;
  const source = sections.source as JsonRecord;
  const working = normalizedWorking(source.working);
  for (const key of COLLECTIONS) {
    const isOwned = key === 'objects' ? (item: JsonRecord) => item.id === objectId
      : key === 'relations' ? (item: JsonRecord) => relationOwner(item) === objectId
        : (item: JsonRecord) => item.objectId === objectId;
    working[key] = replaceOwnedEntries(working[key] as JsonRecord[], (projection.working[key] as JsonRecord[] | undefined) ?? [], isOwned);
  }
  source.working = working;
  sections.source = source;
  definition.sections = sections;
  return definition;
}

/** The active publication log, with the legacy source-mirrored location as fallback. */
export function activeReleaseLog(definition: ModelDefinition): JsonRecord[] {
  const sections = isRecord(definition.sections) ? definition.sections : {};
  const own = Array.isArray(sections.releases) ? sections.releases.filter(isRecord) : [];
  if (own.length) return clone(own);
  const source = isRecord(sections.source) ? sections.source : {};
  return Array.isArray(source.releases) ? clone(source.releases.filter(isRecord)) : [];
}

export const normalizeObjectVersion = (version: string): string => version.replace(/^v/, '');

/** Snapshot numbers are numeric continuations; source drafts and unknown occupied numbers are skipped. */
export async function nextSnapshotVersion(tx: KernelTransaction, modelId: string, activeVersion: string, sourceVersion: string, releaseCount: number): Promise<string> {
  const occupied = async (version: string): Promise<boolean> =>
    version === sourceVersion || (await tx.getModel({modelId,version})) !== null;
  const numeric = /^[0-9]+$/.test(activeVersion) && Number.isSafeInteger(Number(activeVersion));
  let value = numeric ? Number(activeVersion) + 1 : releaseCount + 1;
  for (let attempt = 0; attempt < 100; attempt++, value++) {
    const candidate = numeric ? String(value) : `snapshot-${value}`;
    if (!(await occupied(candidate))) return candidate;
  }
  throw new KernelError('SNAPSHOT_VERSION_UNAVAILABLE','No unused snapshot version is available');
}

/** Compose the immutable whole-model snapshot that a single object release produces. */
export function applyObjectRelease(input: {
  source: ModelDefinition; releases: JsonRecord[]; release: ObjectRelease; nextVersion: string; nextRevision: number;
}): ModelDefinition {
  const definition = clone(input.source);
  definition.version = input.nextVersion;
  const sections = isRecord(definition.sections) ? definition.sections : {};
  if (!isRecord(sections.source)) throw new KernelError('SOURCE_SECTIONS_MISSING','The source draft has no workbench sections');
  sections.releases = [...input.releases, clone(input.release) as unknown as JsonRecord];
  sections.source.releases = clone(sections.releases);
  delete sections.source.snapshot;
  sections.snapshot = {revision:input.nextRevision,updatedAt:input.release.publishedAt};
  definition.sections = sections;
  return definition;
}

export function objectReleaseDigest(definition: ModelDefinition): string {
  return canonicalDigest(definition);
}

/**
 * Compose the immutable published snapshot for one object release without writing it. The kernel
 * uses this to commit; the platform uses the same function read-only as the candidate whose effect
 * on published applications must be checked before the commit. Both must stay byte-for-byte the
 * same composition, including the object-release validation and its stable error codes.
 */
export async function composeObjectRelease(
  tx: KernelTransaction,
  payload: PublishObjectReleasePayload,
  activeRecord: ModelRecord,
  principalId: string,
  publishedAt = new Date().toISOString(),
): Promise<ModelRecord> {
  const sourceRecord = await tx.getModel({modelId: payload.modelId, version: payload.source.version});
  if (!sourceRecord) throw new KernelError('SOURCE_NOT_FOUND', 'The source draft does not exist');
  if (sourceRecord.status !== 'draft') throw new KernelError('SOURCE_NOT_DRAFT', 'The source model is not a draft');
  if (sourceRecord.definition.modelId !== payload.modelId || sourceRecord.revision !== payload.source.revision)
    throw new KernelError('SOURCE_OUTDATED', 'The source draft revision is stale');
  const sourceSections = sourceRecord.definition.sections;
  if (!sourceSections || typeof sourceSections !== 'object' || Array.isArray(sourceSections) || !sourceSections.source || typeof sourceSections.source !== 'object' || Array.isArray(sourceSections.source))
    throw new KernelError('SOURCE_SECTIONS_MISSING', 'The source draft has no workbench sections');
  if (!sourceRecord.definition.objectTypes.some(object => object.id === payload.objectId))
    throw new KernelError('OBJECT_NOT_FOUND', 'The source draft has no such object');
  if (canonicalDigest(ownedObjectProjection(sourceRecord.definition, payload.objectId)) === canonicalDigest(ownedObjectProjection(activeRecord.definition, payload.objectId)))
    throw new KernelError('NO_OBJECT_CHANGES', 'The object has no changes to publish');
  const releases = activeReleaseLog(activeRecord.definition);
  if (releases.some(release => typeof release.objectId === 'string' && release.objectId === payload.objectId && typeof release.version === 'string' && normalizeObjectVersion(release.version) === normalizeObjectVersion(payload.version)))
    throw new KernelError('OBJECT_VERSION_EXISTS', 'This object version has already been published');
  const nextVersion = await nextSnapshotVersion(tx, payload.modelId, activeRecord.definition.version, payload.source.version, releases.length);
  const nextRevision = activeRecord.revision + 1;
  const release: ObjectRelease = {
    objectId: payload.objectId, version: payload.version, ...(payload.release.objectName === undefined ? {} : {objectName: payload.release.objectName}),
    ...(payload.release.objectKey === undefined ? {} : {objectKey: payload.release.objectKey}), ...(payload.release.note === undefined ? {} : {note: payload.release.note}),
    ...(payload.release.scope === undefined ? {} : {scope: payload.release.scope}), publication: 'formal', simulated: false, publishedAt,
    publishedBy: principalId, snapshotVersion: nextVersion, snapshotRevision: nextRevision,
    snapshotDigest: canonicalDigest(payload.release.snapshot), snapshot: payload.release.snapshot,
  };
  const merged = mergeOwnedObjectProjection(activeRecord.definition, sourceRecord.definition, payload.objectId);
  const definition = applyObjectRelease({source: merged, releases, release, nextVersion, nextRevision});
  validateModel(definition, true);
  return {definition, revision: nextRevision, status: 'published', digest: objectReleaseDigest(definition)};
}
