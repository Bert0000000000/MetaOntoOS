import type { OntologyModel } from '../../../frontend/packages/workbench/src/contracts/ontology.ts';
import {
  ProjectionError,
  projectWorkbenchModel,
  restoreWorkbenchModel,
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
