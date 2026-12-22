import type { OntologyModel } from '../../../frontend/packages/workbench/src/contracts/ontology.ts';
import {
  ProjectionError,
  projectWorkbenchModel,
  restoreWorkbenchModel,
  synthesizeWorkbenchModel,
} from '../../../frontend/packages/workbench/src/services/ontology-workbench-projection.ts';
import { KernelError, type ModelDefinition, type ModelKey, type PropertyDefinition } from './contracts.ts';

/**
 * Backend adapter for the shared workbench <-> kernel projection.
 *
 * The single implementation lives in `frontend/packages/workbench/src/services/
 * ontology-workbench-projection.ts` so the browser workbench and the kernel mirror cannot drift.
 * This adapter only translates the projection's own failure codes into the kernel error contract
 * the semantic service and its tests already rely on.
 */
function translated<T>(run: () => T): T {
  try {
    return run();
  } catch (error) {
    if (error instanceof ProjectionError) throw new KernelError(error.code, 'Semantic request rejected');
    throw error;
  }
}

type SourceProperty = { id?: unknown; primaryKey?: unknown; enumValues?: unknown; targetObjectId?: unknown };

/**
 * Carry the workbench modeling constraints (primary-key flag, enum members, reference target)
 * from the source object/relation properties into the typed core. Values already written by the
 * shared projection are kept as-is; only well-typed source values fill a missing typed field, so
 * malformed legacy input is left for validation to judge instead of being rewritten here.
 */
function carryPropertyConstraints<T extends { properties?: PropertyDefinition[] }>(type: T, source: unknown): T {
  const properties = Array.isArray(source) ? source as SourceProperty[] : [];
  if (!properties.length || !Array.isArray(type.properties)) return type;
  return {
    ...type,
    properties: type.properties.map(property => {
      const origin = properties.find(candidate => candidate && typeof candidate === 'object' && candidate.id === property.id);
      if (!origin) return property;
      const next: PropertyDefinition = { ...property };
      if (next.primaryKey === undefined && typeof origin.primaryKey === 'boolean') next.primaryKey = origin.primaryKey;
      if (next.enumValues === undefined && Array.isArray(origin.enumValues) && origin.enumValues.every(value => typeof value === 'string')) next.enumValues = [...origin.enumValues as string[]];
      if (next.targetObjectId === undefined && typeof origin.targetObjectId === 'string') next.targetObjectId = origin.targetObjectId;
      return next;
    }),
  } as T;
}

export function projectOntologyModel(model: OntologyModel, key: ModelKey, meta?: { revision: number; updatedAt: string }): ModelDefinition {
  return translated(() => {
    const definition = projectWorkbenchModel(model, key, meta);
    const working = (model?.working ?? {}) as { objects?: unknown; relations?: unknown };
    const objects = (Array.isArray(working.objects) ? working.objects : []) as { id?: unknown; properties?: unknown }[];
    const relations = (Array.isArray(working.relations) ? working.relations : []) as { id?: unknown; properties?: unknown }[];
    const objectTypes: ModelDefinition['objectTypes'] = (definition.objectTypes ?? []).map(type => carryPropertyConstraints(type, objects.find(item => item && item.id === type.id)?.properties));
    const relationTypes: ModelDefinition['relationTypes'] = (definition.relationTypes ?? []).map(type => carryPropertyConstraints(type, relations.find(item => item && item.id === type.id)?.properties));
    return {
      ...definition,
      objectTypes,
      relationTypes,
    };
  });
}

export function restoreOntologyModel(definition: ModelDefinition): OntologyModel {
  return translated(() => restoreWorkbenchModel(definition));
}

/**
 * ADR 0024 type models created by migration carry only the typed core. Opening one for a
 * registration/adoption plan must not fail with SECTIONS_MISSING; synthesize the checked-in
 * workbench shape instead. A model whose sections exist but are corrupt still fails closed.
 */
export function restoreWorkbenchModelOrSynthesize(definition: ModelDefinition): OntologyModel {
  try {
    return restoreOntologyModel(definition);
  } catch (error) {
    if (error instanceof KernelError && error.code === 'SECTIONS_MISSING') return synthesizeWorkbenchModel(definition);
    throw error;
  }
}
