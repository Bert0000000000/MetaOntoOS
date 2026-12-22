import type {
  ActionParameter,
  OntologyActionDefinition,
  OntologyInterfaceDefinition,
  OntologyInterfacePropertyDefinition,
  OntologyModel,
  OntologyObject,
  OntologyProperty,
  OntologyRelationPropertyDefinition,
  OntologyRoleContract,
  OntologyRoleDefinition,
  WorkbenchTypedProperty,
} from '../contracts/ontology.ts';
import type {ModelDefinition, ModelKey, ObjectType, PropertyDefinition, PropertyKind, RelationType, RoleDefinition} from '../contracts/ontology-kernel.ts';
import {normalizeOntologyModel} from './modeling-helpers.ts';

/**
 * Workbench model -> kernel definition.
 *
 * The kernel's typed core (object types, relation types with roles) is what the graph can answer
 * questions about; everything else travels in `sections` so the round trip is lossless. This module
 * is the single implementation shared by the backend mirror (`backend/src/ontology-kernel/
 * model-projection.ts`) and the browser workbench, so a model opened in the UI and a model mirrored
 * into the kernel cannot drift apart.
 *
 * Property types are mapped explicitly and an unknown one fails loudly rather than being dropped.
 * A silently narrowed model is worse than a refused write: the caller would believe the authority
 * holds something it does not.
 */

/** Projection failures carry the kernel error code the backend re-throws as a KernelError. */
export class ProjectionError extends Error {
  readonly code: string;
  constructor(code: string) {
    super('Ontology projection failed: ' + code);
    this.name = 'ProjectionError';
    this.code = code;
  }
}

const fail = (code: string): never => { throw new ProjectionError(code); };

const KINDS: Record<string, PropertyKind> = {
  string: 'string', number: 'number', boolean: 'boolean', date: 'date', enum: 'enum', reference: 'reference',
};

/** `n` in a cardinality pair; the kernel models unbounded as the largest safe integer. */
const UNBOUNDED = Number.MAX_SAFE_INTEGER;

const bounds = (cardinality: string): { from: number; to: number } => {
  switch (cardinality) {
    case '1:1': return { from: 1, to: 1 };
    case '1:n': return { from: 1, to: UNBOUNDED };
    case 'n:1': return { from: UNBOUNDED, to: 1 };
    case 'n:n': return { from: UNBOUNDED, to: UNBOUNDED };
    default: return fail('UNSUPPORTED_CARDINALITY');
  }
};

const text = (value: unknown) => (typeof value === 'string' ? value : undefined);

type JsonRecord = Record<string, unknown>;

const recordList = (value: unknown): JsonRecord[] =>
  Array.isArray(value) ? value.filter((item): item is JsonRecord => !!item && typeof item === 'object' && !Array.isArray(item)) : [];

const stringList = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

const safeInt = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isSafeInteger(value) ? value : fallback;

const cloneJson = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const kindOf = (value: unknown): PropertyKind => KINDS[String(value)] ?? 'string';

/** Object and relation properties share one definition shape; both sides of an association use it. */
function propertyDefinition(property: Record<string, unknown>): WorkbenchTypedProperty {
  const enumValues = stringList(property.enumValues).filter(value => value.length > 0);
  const targetObjectId = text(property.targetObjectId);
  return {
    id: String(property.id),
    kind: KINDS[String(property.type)] ?? fail('UNSUPPORTED_PROPERTY_TYPE'),
    required: property.required === true,
    ...(property.primaryKey === true ? { primaryKey: true } : {}),
    ...(enumValues.length ? { enumValues } : {}),
    ...(targetObjectId ? { targetObjectId } : {}),
    ...(text(property.name) === undefined ? {} : { name: property.name as string }),
    ...(text(property.key) === undefined ? {} : { key: property.key as string }),
    ...(text(property.origin) === undefined ? {} : { origin: property.origin as string }),
    ...(text(property.description) === undefined ? {} : { description: property.description as string }),
  };
}

function objectType(object: Record<string, unknown>): ObjectType {
  const properties: PropertyDefinition[] = (Array.isArray(object.properties) ? object.properties as Record<string, unknown>[] : []).map(propertyDefinition);
  return {
    id: String(object.id),
    properties,
    ...(text(object.name) === undefined ? {} : { name: object.name as string }),
    ...(text(object.key) === undefined ? {} : { key: object.key as string }),
    ...(text(object.parentId) === undefined ? {} : { parentId: object.parentId as string }),
    ...(text(object.description) === undefined ? {} : { description: object.description as string }),
  };
}

function roleDefinitions(value: unknown): RoleDefinition[] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  const roles: RoleDefinition[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return undefined;
    const role = item as Record<string, unknown>;
    if (typeof role.id !== 'string' || !role.id || seen.has(role.id)) return undefined;
    if (!Array.isArray(role.objectTypeIds) || role.objectTypeIds.length === 0 || !role.objectTypeIds.every(id => typeof id === 'string' && id.length > 0) || new Set(role.objectTypeIds).size !== role.objectTypeIds.length) return undefined;
    if (!Number.isSafeInteger(role.min) || !Number.isSafeInteger(role.max) || (role.min as number) < 0 || (role.min as number) > (role.max as number)) return undefined;
    if (role.maxRelationsPerObject !== undefined && (!Number.isSafeInteger(role.maxRelationsPerObject) || (role.maxRelationsPerObject as number) < 1)) return undefined;
    seen.add(role.id);
    roles.push({ id: role.id, objectTypeIds: [...role.objectTypeIds as string[]], min: role.min as number, max: role.max as number, ...(role.maxRelationsPerObject === undefined ? {} : { maxRelationsPerObject: role.maxRelationsPerObject as number }) });
  }
  return roles;
}

function preservedRelationRoles(relation: Record<string, unknown>, from: string, to: string, cardinality: string): RoleDefinition[] | undefined {
  const contract = relation.roleContract;
  if (!contract || typeof contract !== 'object' || Array.isArray(contract)) return undefined;
  const candidate = contract as Record<string, unknown>;
  if (candidate.from !== from || candidate.to !== to || candidate.cardinality !== cardinality) return undefined;
  return roleDefinitions(candidate.roles);
}

function relationType(relation: Record<string, unknown>): RelationType {
  const from = relation.from, to = relation.to;
  if (typeof from !== 'string' || typeof to !== 'string') fail('INVALID_RELATION');
  const cardinality = text(relation.cardinality) || 'n:n';
  const { from: fromBound, to: toBound } = bounds(cardinality);
  const roles: RoleDefinition[] = preservedRelationRoles(relation, from as string, to as string, cardinality) ?? [
    { id: 'from', objectTypeIds: [from as string], min: 1, max: fromBound },
    { id: 'to', objectTypeIds: [to as string], min: 0, max: toBound },
  ];
  const properties: PropertyDefinition[] = (Array.isArray(relation.properties) ? relation.properties as Record<string, unknown>[] : []).map(propertyDefinition);
  return {
    id: String(relation.id),
    roles,
    ...(properties.length ? { properties } : {}),
    ...(text(relation.name) === undefined ? {} : { name: relation.name as string }),
    from: from as string,
    to: to as string,
    cardinality,
    ...(text(relation.direction) === undefined ? {} : { direction: relation.direction as string }),
    ...(text(relation.condition) === undefined ? {} : { condition: relation.condition as string }),
    ...(text(relation.description) === undefined ? {} : { description: relation.description as string }),
  };
}

export function projectWorkbenchModel(model: OntologyModel, key: ModelKey, meta?: { revision: number; updatedAt: string }): ModelDefinition {
  const working: Record<string, unknown> = model.working ?? {};
  const objects = Array.isArray(working.objects) ? working.objects as Record<string, unknown>[] : [];
  const relations = Array.isArray(working.relations) ? working.relations as Record<string, unknown>[] : [];
  return {
    modelId: key.modelId,
    version: key.version,
    objectTypes: objects.map(objectType),
    relationTypes: relations.map(relationType),
    sections: {
      // The whole workbench model, verbatim. The live model carries partitions beyond the eight
      // `working` arrays — logs, meta, review, sources, candidates, exceptions, exampleData,
      // archivedSemantics — and enumerating them here would silently drop the next one added.
      // The typed core above is a derived view for graph queries; this is the fidelity anchor.
      source: model,
      // Snapshot fields the model itself does not carry, so a kernel-served read can rebuild the
      // whole OntologySnapshot without asking PostgreSQL for anything but the lock.
      ...(meta === undefined ? {} : { snapshot: meta }),
    },
  };
}

/** Strict inverse of {@link projectWorkbenchModel}; used by the backend to prove nothing was lost. */
export function restoreWorkbenchModel(definition: ModelDefinition): OntologyModel {
  const sections = (definition.sections ?? {}) as Record<string, unknown>;
  const source = sections.source;
  if (!source || typeof source !== 'object' || Array.isArray(source)) return fail('SECTIONS_MISSING');
  return source as OntologyModel;
}

/**
 * Model opened by the single workbench: prefer the lossless `sections.source`; for a kernel-origin
 * model that has no sections snapshot, synthesize the workbench shape from the typed core instead of
 * refusing to open it. Editing then re-projects the typed core from that shape on save.
 */
export function workbenchModelFromDefinition(definition: ModelDefinition): OntologyModel {
  const sections = (definition.sections ?? {}) as Record<string, unknown>;
  const source = sections.source;
  const demo = sections.demoOntology;
  const demoAdapted = demo && typeof demo === 'object' && !Array.isArray(demo)
    ? normalizeOntologyModel(workbenchModelFromStudioOntology(demo as Record<string, unknown>))
    : undefined;
  let model: OntologyModel;
  if (source && typeof source === 'object' && !Array.isArray(source)) {
    model = normalizeOntologyModel(source as OntologyModel);
    // Older demo saves stored a projection synthesized from the sparse typed core, while the
    // untouched Demo ontology still travelled in demoOntology. That legacy source loses rules,
    // semantics, bindings and rich property metadata, so read the rich Demo section instead.
    // A current source always carries the rich collection keys (even when empty), which keeps an
    // intentionally emptied formal model authoritative over stale demo content.
    if (demoAdapted && isLegacyDemoSource(model, demoAdapted)) model = demoAdapted;
  } else if (demoAdapted) {
    model = demoAdapted;
  } else {
    model = normalizeOntologyModel(synthesizeWorkbenchModel(definition));
  }
  return {...model,releases:Array.isArray(model.releases)?model.releases:[]};
}

/** The inverse direction only used as a fallback for kernel-origin models without sections. */
export function synthesizeWorkbenchModel(definition: ModelDefinition): OntologyModel {
  const objects: OntologyObject[] = definition.objectTypes.map(type => ({
    id: type.id,
    key: type.key ?? type.id,
    name: type.name ?? type.id,
    parentId: type.parentId ?? '',
    description: type.description ?? '',
    identifier: '',
    lifecycle: ['active', 'inactive'],
    semanticRefs: [],
    properties: type.properties.map(property => workbenchProperty(property)),
  }));
  const relations: Record<string, unknown>[] = definition.relationTypes.map(type => {
    const roles = (type.roles ?? []).map(role => ({ ...role, objectTypeIds: [...role.objectTypeIds] }));
    const from = roles[0]?.objectTypeIds[0] ?? '';
    const to = roles[1]?.objectTypeIds[0] ?? from;
    const fromMax = roles[0]?.max === 1 ? 1 : UNBOUNDED, toMax = roles[1]?.max === 1 ? 1 : UNBOUNDED;
    const cardinality = fromMax === 1 && toMax === 1 ? '1:1' : toMax === 1 ? 'n:1' : fromMax === 1 ? '1:n' : 'n:n';
    return {
      id: type.id,
      key: type.id,
      name: type.name ?? type.id,
      from,
      to,
      direction: type.direction ?? 'forward',
      cardinality,
      ...(roles.length ? { roleContract: { from, to, cardinality, roles } } : {}),
      condition: type.condition ?? '',
      description: type.description ?? '',
      ...(type.properties?.length ? { properties: type.properties.map(property => workbenchProperty(property)) } : {}),
    };
  });
  return {
    schemaVersion: 2,
    working: {
      objects,
      relations,
      actions: [], flows: [], bindings: [], rules: [], identityRules: [], valueRules: [], measures: [],
    },
    semantics: { items: [] },
    releases: [],
  };
}

function workbenchProperty(property: WorkbenchTypedProperty): OntologyProperty {
  return {
    id: property.id,
    name: property.name ?? property.id,
    key: property.key ?? property.id,
    type: property.kind,
    origin: property.origin ?? 'source',
    required: property.required,
    description: property.description ?? '',
    ...(property.primaryKey === true ? { primaryKey: true } : {}),
    ...(property.enumValues?.length ? { enumValues: [...property.enumValues] } : {}),
    ...(property.targetObjectId ? { targetObjectId: property.targetObjectId } : {}),
  } as OntologyProperty;
}

const RICH_WORKING_KEYS = ['interfaces', 'actions', 'flows', 'bindings', 'rules', 'identityRules', 'valueRules', 'functions', 'measures'] as const;

function richContentCount(model: OntologyModel): number {
  const working = (model.working ?? {}) as Record<string, unknown>;
  let count = 0;
  for (const key of RICH_WORKING_KEYS) {
    const value = working[key];
    if (Array.isArray(value)) count += value.length;
    else if (value && typeof value === 'object') count += Object.keys(value).length;
  }
  const semantics = model.semantics as Record<string, unknown> | undefined;
  if (Array.isArray(semantics?.items)) count += semantics.items.length;
  return count;
}

function isLegacyDemoSource(source: OntologyModel, adapted: OntologyModel): boolean {
  const working = (source.working ?? {}) as Record<string, unknown>;
  // synthesizeWorkbenchModel (the old bridge) emits neither interfaces nor functions. Any source
  // produced by the rich adapter has both keys, so presence marks a source written after this fix.
  const has = (key: string) => Object.prototype.hasOwnProperty.call(working, key);
  const legacyShape = !has('interfaces') && !has('functions') && !has('meta');
  const adaptedHasContent = richContentCount(adapted) > 0 || (adapted.meta !== undefined && adapted.meta !== null);
  return legacyShape && richContentCount(source) === 0 && adaptedHasContent;
}

const DEMO_DOMAINS: Record<string, string> = {
  'domain-equipment': '设备运维',
  'domain-rd': '研发项目',
  'domain-finance': '财务与核算',
  'domain-hr': '人力',
};

const DEMO_CARDINALITY: Record<string, string> = {
  'many-to-one': 'n:1',
  'one-to-many': '1:n',
  'many-to-many': 'n:n',
  'one-to-one': '1:1',
};

function formalCardinality(value: unknown): string {
  const raw = text(value);
  return raw ? DEMO_CARDINALITY[raw] ?? raw : 'n:n';
}

/**
 * Adapt the browser Demo ontology shape (apiName/displayName/dataType + rules/semantics/bindings...)
 * into the formal workbench model, preserving every collection the formal studio edits.
 */
export function workbenchModelFromStudioOntology(ontology: Record<string, unknown>): OntologyModel {
  const objects = recordList(ontology.objectTypes);
  const objectsById = new Map<string, JsonRecord>();
  for (const object of objects) objectsById.set(text(object.id) ?? '', object);

  const propertyId = (ownerId: string, apiName: unknown): string => {
    const name = text(apiName) ?? '';
    const owner = objectsById.get(ownerId);
    const property = recordList(owner?.properties).find(item => text(item.apiName) === name || text(item.id) === name);
    return text(property?.id) ?? name;
  };

  const interfacesRaw = recordList(ontology.interfaces);
  const interfaces: OntologyInterfaceDefinition[] = interfacesRaw.map(iface => {
    const id = text(iface.id) ?? '';
    const implementers = stringList(iface.implementedBy);
    const requiredProperties = stringList(iface.requiredProperties);
    const properties: OntologyInterfacePropertyDefinition[] = [];
    const seen = new Set<string>();
    for (const apiName of requiredProperties) {
      if (seen.has(apiName)) continue;
      seen.add(apiName);
      let source: JsonRecord | undefined;
      for (const objectId of implementers) {
        const found = recordList(objectsById.get(objectId)?.properties).find(item => text(item.apiName) === apiName);
        if (found) { source = found; break; }
      }
      properties.push({
        id: `${id}-${apiName}`,
        name: text(source?.displayName) ?? apiName,
        key: apiName,
        type: kindOf(source?.dataType ?? 'string'),
        required: true,
        description: text(source?.description) ?? '',
      });
    }
    const apiName = text(iface.apiName) ?? id;
    return {
      id,
      key: apiName,
      apiName,
      name: text(iface.displayName) ?? id,
      displayName: text(iface.displayName) ?? id,
      description: text(iface.description) ?? '',
      properties,
    };
  });

  const mappedObjects: OntologyObject[] = objects.map(object => {
    const id = text(object.id) ?? '';
    const properties: OntologyProperty[] = recordList(object.properties).map((property, index) => {
      const apiName = text(property.apiName) ?? text(property.id) ?? `property-${index + 1}`;
      const enumValues = stringList(property.enumValues).filter(value => value.length > 0);
      return {
        id: text(property.id) ?? apiName,
        name: text(property.displayName) ?? apiName,
        key: apiName,
        type: kindOf(property.dataType),
        origin: 'demo-studio',
        required: property.required === true,
        description: text(property.description) ?? '',
        ...(property.key === true ? { primaryKey: true } : {}),
        ...(enumValues.length ? { enumValues } : {}),
        ...(text(property.targetObjectId) ? { targetObjectId: property.targetObjectId as string } : {}),
      };
    });
    const implementedInterfaces = interfacesRaw
      .filter(iface => stringList(iface.implementedBy).includes(id))
      .map(iface => text(iface.id) ?? '');
    return {
      id,
      name: text(object.displayName) ?? id,
      key: text(object.apiName) ?? id,
      parentId: '',
      description: text(object.description) ?? '',
      identifier: '',
      lifecycle: ['active', 'inactive'],
      semanticRefs: [],
      properties,
      implements: implementedInterfaces,
      ...(Array.isArray(object.instances) ? { instances: cloneJson(object.instances) } : {}),
      ...(text(object.icon) ? { icon: object.icon as string } : {}),
      ...(text(object.tile) ? { tile: object.tile as string } : {}),
    };
  });

  const relations: Record<string, unknown>[] = recordList(ontology.relations).map(relation => {
    const id = text(relation.id) ?? '';
    const from = text(relation.sourceObjectId) ?? '';
    const to = text(relation.targetObjectId) ?? '';
    const cardinality = formalCardinality(relation.cardinality);
    const roles: OntologyRoleDefinition[] = recordList(relation.roles).map((role, index) => ({
      id: text(role.id) ?? `role-${index + 1}`,
      name: text(role.name) ?? text(role.id) ?? `role-${index + 1}`,
      min: safeInt(role.min, 0),
      max: safeInt(role.max, 1),
      objectTypeIds: stringList(role.allowedObjectIds).length ? stringList(role.allowedObjectIds) : stringList(role.objectTypeIds),
    }));
    const roleContract: OntologyRoleContract = { from, to, cardinality, roles };
    const properties: OntologyRelationPropertyDefinition[] = recordList(relation.properties).map((property, index) => {
      const apiName = text(property.apiName) ?? text(property.id) ?? `property-${index + 1}`;
      return {
        id: `${id}-${apiName}`,
        name: text(property.displayName) ?? apiName,
        key: apiName,
        type: kindOf(property.dataType),
        required: property.required === true,
        description: text(property.description) ?? '',
        origin: 'demo-studio',
      };
    });
    const apiName = text(relation.apiName) ?? id;
    const displayName = text(relation.displayName) ?? apiName;
    return {
      id,
      key: apiName,
      apiName,
      name: displayName,
      displayName,
      description: text(relation.description) ?? '',
      from,
      to,
      direction: text(relation.direction) ?? 'forward',
      cardinality,
      roleContract,
      ...(properties.length ? { properties } : {}),
      condition: text(relation.condition) ?? '',
      ...(text(relation.status) ? { status: relation.status } : {}),
    };
  });

  const actions: OntologyActionDefinition[] = recordList(ontology.actions).map(action => {
    const id = text(action.id) ?? '';
    const apiName = text(action.apiName) ?? id;
    const displayName = text(action.displayName) ?? apiName;
    const targetObjectId = text(action.targetObjectId) ?? text(action.objectId) ?? '';
    const parameters: ActionParameter[] = recordList(action.parameters).map((parameter, index) => {
      const name = text(parameter.name) ?? text(parameter.key) ?? `parameter-${index + 1}`;
      return {
        id: text(parameter.id) ?? `parameter-${index + 1}`,
        name,
        key: text(parameter.key) ?? name,
        type: kindOf(parameter.dataType ?? parameter.type),
        required: parameter.required === true,
        description: text(parameter.description) ?? '',
        ...(text(parameter.propertyId) ? { propertyId: parameter.propertyId as string } : {}),
      };
    });
    // `provider` is an execution-capability identifier (e.g. platform-property-update@1), not a data
    // source reference: copy each field only from its own Demo field and never alias one to the other.
    const provider = text(action.provider);
    const providerId = text(action.providerId);
    return {
      id,
      key: apiName,
      apiName,
      name: displayName,
      displayName,
      objectId: targetObjectId,
      targetObjectId,
      description: text(action.description) ?? '',
      goal: text(action.goal) ?? '',
      precondition: text(action.precondition) ?? '',
      expectedResult: text(action.expectedResult) ?? '',
      failureMeaning: text(action.failureMeaning) ?? '',
      confirmation: text(action.confirmation) ?? '',
      compensation: text(action.compensation) ?? '',
      ...(provider ? { provider } : {}),
      ...(providerId ? { providerId } : {}),
      parameters,
      ...(text(action.status) ? { status: action.status } : {}),
    };
  });

  const rules = (ontology.rules && typeof ontology.rules === 'object' && !Array.isArray(ontology.rules) ? ontology.rules : {}) as JsonRecord;
  const bindingsRaw = recordList(ontology.bindings);

  const businessRules = recordList(rules.business).map(rule => {
    const id = text(rule.id) ?? '';
    const apiName = text(rule.apiName) ?? id;
    const displayName = text(rule.displayName) ?? apiName;
    const ownerObjectId = text(rule.ownerObjectId) ?? '';
    const refs = stringList(rule.refs);
    return {
      id,
      key: apiName,
      apiName,
      name: displayName,
      displayName,
      objectId: ownerObjectId,
      ownerObjectId,
      description: text(rule.description) ?? '',
      kind: 'business',
      expression: text(rule.expression) ?? '',
      refs,
      propertyIds: refs.map(ref => propertyId(ownerObjectId, ref)),
      priority: safeInt(rule.priority, 0),
      exceptionHandling: text(rule.exceptionHandling) ?? '',
      semanticRefs: [],
    };
  });

  const identityRules = recordList(rules.identity).map(rule => {
    const id = text(rule.id) ?? '';
    const apiName = text(rule.apiName) ?? id;
    const displayName = text(rule.displayName) ?? apiName;
    const ownerObjectId = text(rule.ownerObjectId) ?? '';
    const keyProperties = stringList(rule.keyProperties);
    return {
      id,
      key: apiName,
      apiName,
      name: displayName,
      displayName,
      objectId: ownerObjectId,
      ownerObjectId,
      description: text(rule.description) ?? '',
      kind: 'identity',
      keys: keyProperties.map(keyProperty => propertyId(ownerObjectId, keyProperty)),
      keyProperties,
      matchPolicy: text(rule.matchPolicy) ?? '',
      runtime: { kind: 'exact-tuple', version: 1 },
      priority: safeInt(rule.priority, 0),
      exceptionHandling: text(rule.exceptionHandling) ?? '',
      semanticRefs: [],
    };
  });

  const resolveSourceId = (ownerObjectId: string, sourceName: string | undefined): string => {
    if (!sourceName) return '';
    const exact = bindingsRaw.find(binding => text(binding.sourceName) === sourceName);
    if (exact) return text(exact.sourceId) ?? '';
    const sourceIds = [...new Set(
      bindingsRaw
        .filter(binding => text(binding.objectTypeId) === ownerObjectId)
        .map(binding => text(binding.sourceId))
        .filter((sourceId): sourceId is string => !!sourceId),
    )];
    return sourceIds.length === 1 ? sourceIds[0] : '';
  };

  const valueRules = recordList(rules.value).map(rule => {
    const id = text(rule.id) ?? '';
    const apiName = text(rule.apiName) ?? id;
    const displayName = text(rule.displayName) ?? apiName;
    const ownerObjectId = text(rule.ownerObjectId) ?? '';
    const propertyName = text(rule.property) ?? '';
    return {
      id,
      key: apiName,
      apiName,
      name: displayName,
      displayName,
      objectId: ownerObjectId,
      ownerObjectId,
      description: text(rule.description) ?? '',
      kind: 'value',
      property: propertyName,
      propertyId: propertyId(ownerObjectId, propertyName),
      authoritativeSource: text(rule.authoritativeSource) ?? '',
      authoritativeSourceId: resolveSourceId(ownerObjectId, text(rule.authoritativeSource)),
      fallback: text(rule.fallback) ?? '',
      priority: safeInt(rule.priority, 0),
      exceptionHandling: text(rule.exceptionHandling) ?? '',
      semanticRefs: [],
    };
  });

  const semanticItems = recordList(ontology.semantics).map(semantic => {
    const id = text(semantic.id) ?? '';
    const key = text(semantic.key) ?? id;
    const name = text(semantic.name) ?? key;
    const ownerObjectId = text(semantic.ownerObjectId) ?? '';
    const raw = cloneJson(semantic);
    const snapshot = {
      ...raw,
      id,
      key,
      apiName: key,
      name,
      displayName: name,
      linkedProperties: stringList(semantic.linkedProperties).map(linked => propertyId(ownerObjectId, linked)),
      ownerObjectId,
      status: text(semantic.status) ?? '草稿',
      version: text(semantic.version) ?? '',
    };
    const isDraft = snapshot.status === '草稿' || snapshot.version.endsWith('-draft');
    return isDraft
      ? { id, versions: [], draft: snapshot }
      : { id, versions: [{ version: snapshot.version, snapshot }] };
  });

  const bindings = bindingsRaw.map(binding => {
    const id = text(binding.id) ?? '';
    const apiName = text(binding.apiName) ?? id;
    const displayName = text(binding.displayName) ?? apiName;
    const objectTypeId = text(binding.objectTypeId) ?? '';
    return {
      id,
      key: apiName,
      apiName,
      name: displayName,
      displayName,
      description: text(binding.description) ?? '',
      objectId: objectTypeId,
      objectTypeId,
      sourceId: text(binding.sourceId) ?? '',
      sourceName: text(binding.sourceName) ?? '',
      sourceType: text(binding.sourceType) ?? '',
      entity: text(binding.entity) ?? '',
      sourceEntity: text(binding.sourceEntity) ?? text(binding.entity) ?? '',
      sourceKey: text(binding.sourceKey) ?? '',
      revision: text(binding.revision) ?? '',
      mappings: recordList(binding.mappings).map(mapping => {
        const property = text(mapping.property) ?? '';
        return {
          property,
          propertyId: propertyId(objectTypeId, property),
          sourceField: text(mapping.sourceField) ?? '',
          transform: text(mapping.transform) ?? '',
        };
      }),
    };
  });

  const functions = recordList(ontology.functions).map(fn => {
    const id = text(fn.id) ?? '';
    const apiName = text(fn.apiName) ?? id;
    const displayName = text(fn.displayName) ?? apiName;
    const ownerObjectId = text(fn.ownerObjectId) ?? '';
    const returns = text(fn.returns) ?? text(fn.returnType) ?? '';
    return {
      id,
      key: apiName,
      apiName,
      name: displayName,
      displayName,
      objectId: ownerObjectId,
      ownerObjectId,
      description: text(fn.description) ?? '',
      returns,
      returnType: returns,
      expression: text(fn.expression) ?? '',
      status: text(fn.status) ?? '定义',
      executable: false,
    };
  });

  const displayName = text(ontology.displayName) ?? text(ontology.name) ?? '';
  const domainId = text(ontology.domainId) ?? '';
  const domain = DEMO_DOMAINS[domainId] ?? text(ontology.shortName) ?? '';
  const versionState = ontology.versionState && typeof ontology.versionState === 'object' && !Array.isArray(ontology.versionState)
    ? cloneJson(ontology.versionState)
    : undefined;

  return {
    schemaVersion: 2,
    meta: {
      name: displayName,
      domain,
      description: text(ontology.description) ?? '',
    },
    ...(versionState === undefined ? {} : { versionState }),
    working: {
      objects: mappedObjects,
      relations,
      interfaces,
      actions,
      flows: [],
      bindings,
      rules: businessRules,
      identityRules,
      valueRules,
      functions,
      measures: [],
    },
    semantics: { items: semanticItems },
    releases: [],
  } as OntologyModel;
}
