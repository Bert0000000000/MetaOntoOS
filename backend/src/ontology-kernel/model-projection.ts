import type { OntologyModel } from '../../../frontend/packages/workbench/src/contracts/ontology.ts';
import {
  ProjectionError,
  projectWorkbenchModel,
  restoreWorkbenchModel,
  synthesizeWorkbenchModel,
} from '../../../frontend/packages/workbench/src/services/ontology-workbench-projection.ts';
import { KernelError, type ModelDefinition, type ModelKey } from './contracts.ts';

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

export function projectOntologyModel(model: OntologyModel, key: ModelKey, meta?: { revision: number; updatedAt: string }): ModelDefinition {
  return translated(() => projectWorkbenchModel(model, key, meta));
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
