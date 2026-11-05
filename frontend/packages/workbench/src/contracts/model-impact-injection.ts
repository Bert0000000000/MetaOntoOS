import type React from 'react';
import type {ModelDefinition} from './ontology-kernel.ts';

/**
 * Injection point for the model-level consumer impact summary shown by the workbench publish check.
 * The data center supplies the render function; the ontology workbench never computes or invents
 * consumer numbers itself.
 */
export interface ModelImpactInput {
  modelId: string;
  version: string;
  candidateDefinition: ModelDefinition;
}
export type ModelImpactRender = (input: ModelImpactInput) => React.ReactNode;
