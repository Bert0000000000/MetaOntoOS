import type {OntologyModel} from '../../../frontend/packages/workbench/src/contracts/ontology.ts';
import type {ModelDefinition,ObjectType,PropertyDefinition,PropertyKind,RelationType,RoleDefinition} from './contracts.ts';
import {fail} from './validation.ts';

/**
 * Workbench model -> kernel definition.
 *
 * The kernel's typed core (object types, relation types with roles) is what the graph can answer
 * questions about; everything else travels in `sections` so the round trip is lossless. Before
 * 2026-10-30 the kernel dropped every date/enum/reference property and every action, flow, binding
 * and rule partition — 16% of the live model's properties — which made it unusable as an authority.
 *
 * Property types are mapped explicitly and an unknown one fails loudly rather than being dropped.
 * A silently narrowed model is worse than a refused write: the caller would believe the authority
 * holds something it does not.
 */

const KINDS: Record<string, PropertyKind> = {
  string: 'string', number: 'number', boolean: 'boolean', date: 'date', enum: 'enum', reference: 'reference',
};

/** `n` in a cardinality pair; the kernel models unbounded as the largest safe integer. */
const UNBOUNDED = Number.MAX_SAFE_INTEGER;

const bounds = (cardinality: string): {from: number; to: number} => {
  switch (cardinality) {
    case '1:1': return {from: 1, to: 1};
    case '1:n': return {from: 1, to: UNBOUNDED};
    case 'n:1': return {from: UNBOUNDED, to: 1};
    case 'n:n': return {from: UNBOUNDED, to: UNBOUNDED};
    default: return fail('UNSUPPORTED_CARDINALITY');
  }
};

const text = (value: unknown) => (typeof value === 'string' ? value : undefined);

/** Object and relation properties share one definition shape; both sides of an association use it. */
function propertyDefinition(property: any): PropertyDefinition {
  return {
    id: property.id,
    kind: KINDS[property.type] ?? fail('UNSUPPORTED_PROPERTY_TYPE'),
    required: property.required === true,
    ...(text(property.name) === undefined ? {} : {name: property.name}),
    ...(text(property.key) === undefined ? {} : {key: property.key}),
    ...(text(property.origin) === undefined ? {} : {origin: property.origin}),
    ...(text(property.description) === undefined ? {} : {description: property.description}),
  };
}

function objectType(object: Record<string, any>): ObjectType {
  const properties: PropertyDefinition[] = (Array.isArray(object.properties) ? object.properties : []).map(propertyDefinition);
  return {
    id: object.id,
    properties,
    ...(text(object.name) === undefined ? {} : {name: object.name}),
    ...(text(object.key) === undefined ? {} : {key: object.key}),
    ...(text(object.parentId) === undefined ? {} : {parentId: object.parentId}),
    ...(text(object.description) === undefined ? {} : {description: object.description}),
  };
}

function relationType(relation: Record<string, any>): RelationType {
  if (typeof relation.from !== 'string' || typeof relation.to !== 'string') fail('INVALID_RELATION');
  const cardinality = text(relation.cardinality) || 'n:n';
  const {from, to} = bounds(cardinality);
  const roles: RoleDefinition[] = [
    {id: 'from', objectTypeIds: [relation.from], min: 1, max: from},
    {id: 'to', objectTypeIds: [relation.to], min: 0, max: to},
  ];
  const properties: PropertyDefinition[] = (Array.isArray(relation.properties) ? relation.properties : []).map(propertyDefinition);
  return {
    id: relation.id,
    roles,
    ...(properties.length ? {properties} : {}),
    ...(text(relation.name) === undefined ? {} : {name: relation.name}),
    from: relation.from,
    to: relation.to,
    cardinality,
    ...(text(relation.direction) === undefined ? {} : {direction: relation.direction}),
    ...(text(relation.condition) === undefined ? {} : {condition: relation.condition}),
    ...(text(relation.description) === undefined ? {} : {description: relation.description}),
  };
}

export function projectOntologyModel(model: OntologyModel, key: {modelId: string; version: string}, meta?: {revision: number; updatedAt: string}): ModelDefinition {
  const working: Record<string, any> = model.working ?? {};
  return {
    modelId: key.modelId,
    version: key.version,
    objectTypes: (working.objects ?? []).map(objectType),
    relationTypes: (working.relations ?? []).map(relationType),
    sections: {
      // The whole workbench model, verbatim. The live model carries partitions beyond the eight
      // `working` arrays — logs, meta, review, sources, candidates, exceptions, exampleData,
      // archivedSemantics — and enumerating them here would silently drop the next one added.
      // The typed core above is a derived view for graph queries; this is the fidelity anchor.
      source: model,
      // Snapshot fields the model itself does not carry, so a kernel-served read can rebuild the
      // whole OntologySnapshot without asking PostgreSQL for anything but the lock.
      ...(meta === undefined ? {} : {snapshot: meta}),
    },
  };
}

/** Inverse of {@link projectOntologyModel}; used to prove the projection lost nothing. */
export function restoreOntologyModel(definition: ModelDefinition): OntologyModel {
  const sections = (definition.sections ?? {}) as Record<string, any>;
  const source = sections.source;
  if (!source || typeof source !== 'object') fail('SECTIONS_MISSING');
  return source as OntologyModel;
}
