import {KernelError, type KernelTransaction, type ModelDefinition, type ObjectRelease} from './contracts.ts';
import {canonicalDigest} from './validation.ts';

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
