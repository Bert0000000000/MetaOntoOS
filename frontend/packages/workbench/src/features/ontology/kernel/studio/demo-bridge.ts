import type {
 ModelCommand, ModelCommandResult, ModelDefinition, ModelDirectory, ModelRecord, ObjectType, OntologyKernelService, PropertyDefinition, RelationType,
} from '../../../../contracts/ontology-kernel.ts';
import {workbenchModelFromStudioOntology} from '../../../../services/ontology-workbench-projection';
import type {WorkbenchTypedProperty} from '../../../../contracts/ontology.ts';
import {DEMO_STORAGE_KEY} from './demo-document';
import {DEMO_STUDIO_SEED} from './demo-seed.ts';

/** The demo studio state is intentionally open: the page owns its presentation shape, the kernel owns versions. */
export type DemoAny = Record<string, any>;
export type DemoOntology = DemoAny & {
 id: string;
 domainId?: string;
 displayName: string;
 objectTypes: DemoAny[];
 relations?: DemoAny[];
 versionState: DemoAny & {active: string; draft: string};
};
export type DemoState = DemoAny & {
 schemaVersion: number;
 view: string;
 activeOntologyId: string | null;
 activeTab: string;
 activeObjectId: string | null;
 activeObjectTab: string;
 expandedDomains: string[];
 expandedOntologies: string[];
 previewQuery: string;
 ontologies: DemoOntology[];
};

export type StudioOntologyMeta = {
 modelId: string;
 /** Kernel version that currently holds the active pointer. It may end with `-draft` after a studio publication. */
 activeVersion: string;
 activeRevision: number;
 draftVersion: string;
 draftRevision: number;
 /** The version label people see in the studio (the kernel version without the `-draft` suffix). */
 displayActive: string;
 displayDraft: string;
};
export type StudioSession = {state: DemoState; meta: Record<string, StudioOntologyMeta>};

export class StudioKernelError extends Error {
 readonly code: string;
 constructor(message: string, code = 'STUDIO_KERNEL_ERROR') {
  super(message);
  this.name = 'StudioKernelError';
  this.code = code;
 }
}

const PROPERTY_KINDS = new Set(['string', 'number', 'boolean', 'date', 'enum', 'reference']);
const MANY = 1_000_000;
const DEMO_WORD_CARDINALITY: Record<string, string> = {
 'n:1': 'many-to-one', '1:n': 'one-to-many', 'n:n': 'many-to-many', '1:1': 'one-to-one',
};
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const text = (value: unknown): string => typeof value === 'string' ? value : '';
export const stripDraft = (version: string): string => version.replace(/-draft$/, '');
export function nextDraftVersion(version: string): string {
 const match = /^v(\d+)\.(\d+)\.(\d+)/.exec(String(version || 'v1.0.0'));
 return match ? `v${match[1]}.${Number(match[2]) + 1}.0-draft` : 'v1.1.0-draft';
}

let operationSeq = 0;
function newOperationId(): string {
 const uuid = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : '';
 return uuid || `studio-op-${Date.now()}-${++operationSeq}`;
}

async function runCommand(
 service: OntologyKernelService,
 command: Omit<ModelCommand, 'operationId'>,
 signal?: AbortSignal,
): Promise<Extract<ModelCommandResult, {state: 'committed'}>> {
 const operationId = newOperationId();
 const result = await service.command({...command, operationId} as ModelCommand, signal);
 if (result.state === 'committed') return result;
 if (result.state === 'rejected') throw new StudioKernelError(`内核拒绝该操作（${result.code}）`, result.code);
 if (result.state === 'conflict') throw new StudioKernelError(`版本冲突（${result.code}），草稿可能已被其他会话更新`, result.code);
 const operation = await service.operation(operationId, signal);
 if (operation?.result.state === 'committed') return operation.result;
 throw new StudioKernelError('内核未确认本次操作，请重新加载后重试', 'OUTCOME_UNKNOWN');
}

function toProperty(property: DemoAny, index: number): PropertyDefinition {
 const kind = PROPERTY_KINDS.has(property?.dataType) ? property.dataType : 'string';
  const result: WorkbenchTypedProperty = {
  id: text(property?.id) || text(property?.apiName) || `prop-${index + 1}`,
  kind: kind as PropertyDefinition['kind'],
  required: !!property?.required,
  origin: 'demo-studio',
  };
  if (text(property?.displayName)) result.name = text(property.displayName);
  if (text(property?.apiName)) result.key = text(property.apiName);
  if (text(property?.description)) result.description = text(property.description);
  if (property?.key === true) result.primaryKey = true;
  const enumValues = Array.isArray(property?.enumValues) ? property.enumValues.filter((value: unknown): value is string => typeof value === 'string' && value.length > 0) : [];
  if (enumValues.length) result.enumValues = enumValues;
  if (text(property?.targetObjectId)) result.targetObjectId = text(property.targetObjectId);
  return result;
}

function toRelationProperty(property: DemoAny, index: number): PropertyDefinition {
 const kind = PROPERTY_KINDS.has(property?.dataType) ? property.dataType : 'string';
  const id = text(property?.id) || text(property?.apiName) || `rel-prop-${index + 1}`;
  const result: WorkbenchTypedProperty = {id, kind: kind as PropertyDefinition['kind'], required: false, origin: 'demo-studio'};
  if (text(property?.displayName)) result.name = text(property.displayName);
  if (text(property?.apiName)) result.key = text(property.apiName);
  if (text(property?.description)) result.description = text(property.description);
  if (property?.required === true) result.required = true;
  const enumValues = Array.isArray(property?.enumValues) ? property.enumValues.filter((value: unknown): value is string => typeof value === 'string' && value.length > 0) : [];
  if (enumValues.length) result.enumValues = enumValues;
  if (text(property?.targetObjectId)) result.targetObjectId = text(property.targetObjectId);
  return result;
}

function roleBounds(cardinality: unknown): [number, number] {
 switch (text(cardinality)) {
  case 'one-to-many': return [1, MANY];
  case 'many-to-one': return [MANY, 1];
  case 'many-to-many': return [MANY, MANY];
  default: return [1, 1];
 }
}

/** Demo relations created in the studio carry only endpoints + cardinality; the kernel wants explicit roles. */
function toRelationType(relation: DemoAny): RelationType {
 const existingRoles = Array.isArray(relation?.roles) ? relation.roles : [];
 let roles: RelationType['roles'];
 if (existingRoles.length) {
  roles = existingRoles.map((role: DemoAny, index: number) => ({
   id: text(role?.id) || `role-${index + 1}`,
   objectTypeIds: Array.isArray(role?.allowedObjectIds) ? role.allowedObjectIds.map(String) : [],
   min: Number.isInteger(role?.min) ? role.min : 0,
   max: Number.isInteger(role?.max) ? role.max : 1,
  }));
 } else {
  const [fromMax, toMax] = roleBounds(relation?.cardinality);
  roles = [
   {id: 'from', objectTypeIds: text(relation?.sourceObjectId) ? [text(relation.sourceObjectId)] : [], min: 0, max: fromMax},
   {id: 'to', objectTypeIds: text(relation?.targetObjectId) ? [text(relation.targetObjectId)] : [], min: 0, max: toMax},
  ];
 }
 const result: RelationType = {id: text(relation?.id), roles, direction: 'forward'};
 if (text(relation?.displayName)) result.name = text(relation.displayName);
 if (text(relation?.sourceObjectId)) result.from = text(relation.sourceObjectId);
 if (text(relation?.targetObjectId)) result.to = text(relation.targetObjectId);
 if (text(relation?.cardinality)) result.cardinality = text(relation.cardinality);
 if (text(relation?.description)) result.description = text(relation.description);
 if (Array.isArray(relation?.properties) && relation.properties.length) result.properties = relation.properties.map(toRelationProperty);
 return result;
}

/** Project one studio ontology onto the kernel's typed object/relation contract. */
export function kernelCoreFromOntology(ontology: DemoOntology): Pick<ModelDefinition, 'objectTypes' | 'relationTypes'> {
 const objectTypes: ObjectType[] = (Array.isArray(ontology.objectTypes) ? ontology.objectTypes : []).map((type: DemoAny) => {
  const result: ObjectType = {
   id: text(type?.id),
   properties: (Array.isArray(type?.properties) ? type.properties : []).map(toProperty),
  };
  if (text(type?.displayName)) result.name = text(type.displayName);
  if (text(type?.apiName)) result.key = text(type.apiName);
  if (text(type?.description)) result.description = text(type.description);
  return result;
 });
 const relationTypes: RelationType[] = (Array.isArray(ontology.relations) ? ontology.relations : []).map(toRelationType);
 return {objectTypes, relationTypes};
}

/**
 * A draft definition keeps the complete studio ontology in `sections.demoOntology` (sections are the
 * kernel's lossless extension point) and the typed objects/relations in the authoritative core.
 */
export function definitionFromOntology(ontology: DemoOntology, kernelVersion: string, displayActive: string, displayDraft: string): ModelDefinition {
 const core = kernelCoreFromOntology(ontology);
 const normalized = clone(ontology);
 normalized.versionState = {...normalized.versionState, active: displayActive, draft: displayDraft};
 const typedCore: ModelDefinition = {modelId: ontology.id, version: kernelVersion, ...core};
 return {
  ...typedCore,
  sections: {
   // The rich adapter keeps Demo parity in the workbench shape: interfaces, rules, semantics,
   // bindings, functions, actions, instances and rich property metadata are no longer narrowed to
   // the sparse typed-core reconstruction.
   source: workbenchModelFromStudioOntology(normalized) as unknown as Record<string, unknown>,
   demoOntology: normalized,
   demoStudio: {schema: 1, displayActiveVersion: displayActive, displayDraftVersion: displayDraft},
  },
 };
}

function ontologyFromRecord(record: ModelRecord, seedOntology: DemoOntology): DemoOntology {
 const stored = record.definition.sections?.demoOntology;
 if (stored && typeof stored === 'object' && !Array.isArray(stored)) return clone(stored as DemoOntology);
 // Legacy / hand-made records without the studio snapshot still open: rebuild the typed core over the seed shell.
 const base = clone(seedOntology);
 base.objectTypes = record.definition.objectTypes.map(type => ({
  ...(base.objectTypes.find(item => item.id === type.id) ?? {}),
  id: type.id,
  apiName: type.key ?? type.id,
  displayName: type.name ?? type.id,
  description: type.description ?? '',
  properties: type.properties.map(property => {
   const rich = property as WorkbenchTypedProperty;
   return {
    id: property.id,
    apiName: property.key ?? property.id,
    displayName: property.name ?? property.id,
    dataType: property.kind,
    required: property.required,
    key: rich.primaryKey === true,
    description: property.description ?? '',
    enumValues: Array.isArray(rich.enumValues) ? [...rich.enumValues] : [],
    targetObjectId: rich.targetObjectId ?? null,
   };
  }),
  instances: base.objectTypes.find(item => item.id === type.id)?.instances ?? [],
 }));
 base.relations = record.definition.relationTypes.map(type => ({
  id: type.id,
  apiName: type.id,
  displayName: type.name ?? type.id,
  description: type.description ?? '',
  sourceObjectId: type.roles[0]?.objectTypeIds[0] ?? '',
  targetObjectId: type.roles[1]?.objectTypeIds[0] ?? type.roles[0]?.objectTypeIds[0] ?? '',
  cardinality: DEMO_WORD_CARDINALITY[type.cardinality ?? ''] ?? type.cardinality ?? 'one-to-one',
  roles: type.roles.map(role => ({id: role.id, name: role.id, min: role.min, max: role.max, allowedObjectIds: [...role.objectTypeIds]})),
  properties: (type.properties ?? []).map(property => {
   const rich = property as WorkbenchTypedProperty;
   return {
    apiName: property.key ?? property.id,
    displayName: property.name ?? property.id,
    dataType: property.kind,
    required: property.required,
    description: property.description ?? '',
    enumValues: Array.isArray(rich.enumValues) ? [...rich.enumValues] : [],
    targetObjectId: rich.targetObjectId ?? null,
   };
  }),
 }));
 return base;
}

export function seedState(): DemoState {
 const seed = DEMO_STUDIO_SEED as unknown as {schemaVersion: number; ontologies: DemoOntology[]};
 return {
  schemaVersion: seed.schemaVersion,
  view: 'catalog',
  activeOntologyId: null,
  activeTab: 'overview',
  activeObjectId: null,
  activeObjectTab: 'properties',
  expandedDomains: Array.from(new Set(seed.ontologies.map(ontology => ontology.domainId).filter((id): id is string => typeof id === 'string' && id.length > 0))),
  expandedOntologies: ['ontology-equipment-ops'],
  previewQuery: '',
  ontologies: clone(seed.ontologies),
 };
}

async function provisionOntology(
 service: OntologyKernelService,
 seedOntology: DemoOntology,
 signal?: AbortSignal,
): Promise<{ontology: DemoOntology; meta: StudioOntologyMeta}> {
 const id = seedOntology.id;
 const displayActive = seedOntology.versionState.active;
 const draftVersion = seedOntology.versionState.draft;
 let directory: ModelDirectory = await service.models({modelId: id, page: 1, pageSize: 50}, signal);
 let activeItem = directory.items.find(item => item.status === 'published' && (item.activeInModel ?? item.active));
  if (!activeItem) {
  const activeDefinition = definitionFromOntology(seedOntology, displayActive, displayActive, draftVersion);
  try {
   const activeSave = await runCommand(service, {kind: 'saveModel', payload: activeDefinition, expectedRevision: 0}, signal);
   await runCommand(service, {kind: 'publishModel', payload: {modelId: id, version: displayActive}, expectedRevision: activeSave.receipt.revision}, signal);
  } catch (error) {
   // Another tab/session (or a second load during sign-in) may be provisioning the same container.
   // Re-read the kernel before surfacing a failure; only a missing published baseline is an error.
   if (!(error instanceof StudioKernelError) || error.code !== 'REVISION_CONFLICT') throw error;
  }
  directory = await service.models({modelId: id, page: 1, pageSize: 50}, signal);
  activeItem = directory.items.find(item => item.status === 'published' && (item.activeInModel ?? item.active));
  if (!activeItem) throw new StudioKernelError(`未能创建本体「${seedOntology.displayName}」的生效版本`, 'MODEL_NOT_FOUND');
 }
 const activeRecord = await service.model(id, activeItem.version, activeItem.revision, signal);
 if (!activeRecord) throw new StudioKernelError(`未能读取本体「${seedOntology.displayName}」的生效版本`, 'MODEL_NOT_FOUND');
 const activeDisplay = stripDraft(activeItem.version);
 const nextDraft = nextDraftVersion(activeDisplay);
 const draftItem = directory.items.find(item => item.status === 'draft' && item.version === nextDraft);
 let draftRecord: ModelRecord | null = draftItem ? await service.model(id, draftItem.version, draftItem.revision, signal) : null;
 const baseOntology = ontologyFromRecord(activeRecord, seedOntology);
 baseOntology.versionState = {...baseOntology.versionState, active: activeDisplay, draft: nextDraft};
 if (!draftRecord) {
  const definition = definitionFromOntology(baseOntology, nextDraft, activeDisplay, nextDraft);
  let savedRevision = 0;
  try {
   const saved = await runCommand(service, {kind: 'saveModel', payload: definition, expectedRevision: 0}, signal);
   savedRevision = saved.receipt.revision;
  } catch (error) {
   if (!(error instanceof StudioKernelError) || error.code !== 'REVISION_CONFLICT') throw error;
   const refreshed = await service.models({modelId: id, page: 1, pageSize: 50}, signal);
   const existingDraft = refreshed.items.find(item => item.status === 'draft' && item.version === nextDraft);
   if (!existingDraft) throw error;
   savedRevision = existingDraft.revision;
  }
  draftRecord = await service.model(id, nextDraft, savedRevision, signal);
  if (!draftRecord) throw new StudioKernelError(`未能创建本体「${seedOntology.displayName}」的新草稿`, 'MODEL_NOT_FOUND');
 }
 const ontology = ontologyFromRecord(draftRecord, seedOntology);
 ontology.versionState = {...ontology.versionState, active: activeDisplay, draft: nextDraft};
 return {
  ontology,
  meta: {
   modelId: id,
   activeVersion: activeItem.version,
   activeRevision: activeRecord.revision,
   draftVersion: nextDraft,
   draftRevision: draftRecord.revision,
   displayActive: activeDisplay,
   displayDraft: nextDraft,
  },
 };
}

async function loadExistingOntology(
 service: OntologyKernelService,
 seedOntology: DemoOntology,
 directory: ModelDirectory,
 signal?: AbortSignal,
): Promise<{ontology: DemoOntology; meta: StudioOntologyMeta} | null> {
 const activeItem = directory.items.find(item => item.status === 'published' && (item.activeInModel ?? item.active));
 if (!activeItem) return null;
 const id = seedOntology.id;
 const activeRecord = await service.model(id, activeItem.version, activeItem.revision, signal);
 if (!activeRecord) throw new StudioKernelError(`未能读取本体「${seedOntology.displayName}」的生效版本`, 'MODEL_NOT_FOUND');
 const displayActive = stripDraft(activeItem.version);
 const draftVersion = nextDraftVersion(displayActive);
 const draftItem = directory.items.find(item => item.status === 'draft' && item.version === draftVersion);
 let draftRecord: ModelRecord | null = draftItem ? await service.model(id, draftItem.version, draftItem.revision, signal) : null;
 if (!draftRecord) {
  const baseOntology = ontologyFromRecord(activeRecord, seedOntology);
  baseOntology.versionState = {...baseOntology.versionState, active: displayActive, draft: draftVersion, validation: 'stale', checkedAt: null, issues: []};
  const definition = definitionFromOntology(baseOntology, draftVersion, displayActive, draftVersion);
  let savedRevision = 0;
  try {
   const saved = await runCommand(service, {kind: 'saveModel', payload: definition, expectedRevision: 0}, signal);
   savedRevision = saved.receipt.revision;
  } catch (error) {
   if (!(error instanceof StudioKernelError) || error.code !== 'REVISION_CONFLICT') throw error;
   const refreshed = await service.models({modelId: id, page: 1, pageSize: 50}, signal);
   const existingDraft = refreshed.items.find(item => item.status === 'draft' && item.version === draftVersion);
   if (!existingDraft) throw error;
   savedRevision = existingDraft.revision;
  }
  draftRecord = await service.model(id, draftVersion, savedRevision, signal);
  if (!draftRecord) throw new StudioKernelError(`未能创建本体「${seedOntology.displayName}」的新草稿`, 'MODEL_NOT_FOUND');
 }
 const ontology = ontologyFromRecord(draftRecord, seedOntology);
 ontology.versionState = {...ontology.versionState, active: displayActive, draft: draftVersion};
 return {
  ontology,
  meta: {
   modelId: id,
   activeVersion: activeItem.version,
   activeRevision: activeRecord.revision,
   draftVersion,
   draftRevision: draftRecord.revision,
   displayActive,
   displayDraft: draftVersion,
  },
 };
}

/**
 * Read the four studio ontologies from the kernel. A fresh environment is provisioned once:
 * each seed ontology gets a published baseline and an editable draft; later loads only read.
 */
export async function loadStudioSession(service: OntologyKernelService, signal?: AbortSignal): Promise<StudioSession> {
 const seed = DEMO_STUDIO_SEED as unknown as {ontologies: DemoOntology[]};
 const results = await Promise.all(seed.ontologies.map(async seedOntology => {
  const directory = await service.models({modelId: seedOntology.id, page: 1, pageSize: 50}, signal);
  const existing = await loadExistingOntology(service, seedOntology, directory, signal);
  return existing ?? provisionOntology(service, seedOntology, signal);
 }));
 const byId = new Map(results.map(result => [result.meta.modelId, result.ontology]));
 const state = seedState();
 state.ontologies = state.ontologies.map(ontology => {
  const loaded = byId.get(ontology.id);
  if (loaded) return loaded;
  // The seed is the canonical set; keep its order and drop nothing when the kernel is missing an id.
  return ontology;
 });
 const meta: Record<string, StudioOntologyMeta> = {};
 for (const result of results) meta[result.meta.modelId] = result.meta;
 return {state, meta};
}

export function serializeBoot(savedRaw: string | null, readOnly = false): string {
 return JSON.stringify({storageKey: DEMO_STORAGE_KEY, savedRaw, readOnly}).replace(/</g, '\\u003c');
}

const inFlightLoads = new WeakMap<object, Map<string, Promise<StudioSession>>>();
let studioLoadQueue: Promise<unknown> = Promise.resolve();
/**
 * Deduplicate React StrictMode / quick remount loads and serialize loads across identity switches.
 * Serialization matters on a fresh environment: the first load provisions baselines and drafts, so a
 * second load started during sign-in must wait and then read them instead of racing expectedRevision 0.
 */
export function loadStudioSessionOnce(service: OntologyKernelService, cacheKey: string): Promise<StudioSession> {
 let perService = inFlightLoads.get(service);
 if (!perService) { perService = new Map(); inFlightLoads.set(service, perService); }
 const existing = perService.get(cacheKey);
 if (existing) return existing;
 const promise = studioLoadQueue.catch(() => undefined).then(() => loadStudioSession(service)).finally(() => { perService?.delete(cacheKey); });
 studioLoadQueue = promise.catch(() => undefined);
 perService.set(cacheKey, promise);
 return promise;
}

/** Mutable coordinator behind one studio iframe. Calls are serialized by the React page. */
export class StudioKernelStore {
 private session: StudioSession;
 constructor(session: StudioSession) { this.session = session; }
 get current(): StudioSession { return this.session; }
 raw(): string { return JSON.stringify(this.session.state); }

 /**
  * Accept one state snapshot emitted by the studio. Pure view/tab changes stay in memory; modeling or
  * validation changes save the draft; a studio publish publishes the current kernel draft and then
  * opens the next draft version.
  */
 async accept(raw: string, service: OntologyKernelService, signal?: AbortSignal): Promise<{changed: boolean; published: boolean}> {
  let payload: DemoState;
  try { payload = JSON.parse(raw) as DemoState; } catch { throw new StudioKernelError('工作室状态无法解析', 'INVALID_STATE'); }
  if (!payload || typeof payload !== 'object' || payload.schemaVersion !== 4 || !Array.isArray(payload.ontologies)) throw new StudioKernelError('工作室状态格式不正确', 'INVALID_STATE');
  const previous = this.session.state;
  const prevById = new Map(previous.ontologies.map(ontology => [ontology.id, ontology]));
  const expectedIds = Object.keys(this.session.meta);
  const seenIds = new Set<string>();
  for (const incoming of payload.ontologies) {
   if (!incoming || typeof incoming !== 'object' || typeof incoming.id !== 'string' || !incoming.id) throw new StudioKernelError('工作室状态格式不正确', 'INVALID_STATE');
   if (seenIds.has(incoming.id)) throw new StudioKernelError(`本体「${incoming.id}」在状态中重复出现`, 'INVALID_STATE');
   if (!this.session.meta[incoming.id]) throw new StudioKernelError(`未知本体「${text(incoming.displayName) || incoming.id}」`, 'UNKNOWN_ONTOLOGY');
   if (!prevById.has(incoming.id)) throw new StudioKernelError(`内核会话缺少本体「${incoming.id}」的基线`, 'INVALID_STATE');
   if (!incoming.versionState || typeof incoming.versionState !== 'object' || !text(incoming.versionState.active) || !text(incoming.versionState.draft)) throw new StudioKernelError('工作室版本状态不完整', 'INVALID_VERSION');
   seenIds.add(incoming.id);
  }
  const missingIds = expectedIds.filter(id => !seenIds.has(id));
  if (missingIds.length) throw new StudioKernelError(`工作室状态缺少本体「${missingIds.join('、')}」`, 'INVALID_STATE');
  let changed = false;
  let published = false;
  for (const incoming of payload.ontologies) {
   const prev = prevById.get(incoming.id)!;
   if (JSON.stringify(prev) === JSON.stringify(incoming)) continue;
   const meta = this.session.meta[incoming.id];
   const nextActive = text(incoming.versionState?.active);
   const nextDraft = text(incoming.versionState?.draft);
   const isPublish = nextActive !== meta.displayActive && stripDraft(meta.draftVersion) === nextActive;
   if (isPublish) {
    if (nextDraft !== nextDraftVersion(nextActive)) throw new StudioKernelError('发布后的草稿版本号不连续，请重新加载', 'INVALID_VERSION');
    const publishResult = await runCommand(service, {kind: 'publishModel', payload: {modelId: meta.modelId, version: meta.draftVersion}, expectedRevision: meta.draftRevision}, signal);
    const newDisplayActive = stripDraft(meta.draftVersion);
    const newDraftVersion = nextDraftVersion(newDisplayActive);
    const definition = definitionFromOntology(incoming, newDraftVersion, newDisplayActive, newDraftVersion);
    const draftSave = await runCommand(service, {kind: 'saveModel', payload: definition, expectedRevision: 0}, signal);
    meta.activeVersion = meta.draftVersion;
    meta.activeRevision = publishResult.receipt.revision;
    meta.displayActive = newDisplayActive;
    meta.draftVersion = newDraftVersion;
    meta.draftRevision = draftSave.receipt.revision;
    meta.displayDraft = newDraftVersion;
    published = true;
   } else {
    const definition = definitionFromOntology(incoming, meta.draftVersion, meta.displayActive, meta.draftVersion);
    const saved = await runCommand(service, {kind: 'saveModel', payload: definition, expectedRevision: meta.draftRevision}, signal);
    meta.draftRevision = saved.receipt.revision;
   }
   changed = true;
  }
  // Keep the latest snapshot (including view/tab choices) so a remount restores where the user was.
  const nextState = clone(payload);
  for (const ontology of nextState.ontologies) {
   const meta = this.session.meta[ontology.id];
   if (!meta) continue;
   ontology.versionState = {...ontology.versionState, active: meta.displayActive, draft: meta.draftVersion};
  }
  this.session = {...this.session, state: nextState};
  return {changed, published};
 }
}
