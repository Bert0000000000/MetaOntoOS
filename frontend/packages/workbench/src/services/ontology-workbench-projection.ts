import type {OntologyModel, OntologyObject, OntologyProperty} from '../contracts/ontology.ts';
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

/** Object and relation properties share one definition shape; both sides of an association use it. */
function propertyDefinition(property: Record<string, unknown>): PropertyDefinition {
  return {
    id: String(property.id),
    kind: KINDS[String(property.type)] ?? fail('UNSUPPORTED_PROPERTY_TYPE'),
    required: property.required === true,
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
  const model = source && typeof source === 'object' && !Array.isArray(source)
    ? normalizeOntologyModel(source as OntologyModel)
    : normalizeOntologyModel(synthesizeWorkbenchModel(definition));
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

function workbenchProperty(property: PropertyDefinition): OntologyProperty {
  return {
    id: property.id,
    name: property.name ?? property.id,
    key: property.key ?? property.id,
    type: property.kind,
    origin: property.origin ?? 'source',
    required: property.required,
    description: property.description ?? '',
  } as OntologyProperty;
}
