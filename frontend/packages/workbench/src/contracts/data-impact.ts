/**
 * Read-only impact analysis for one data asset.
 *
 * Scope (R3b): the current workspace, published model versions, mapping runs and published data
 * services that already exist. It walks asset -> mapping -> object/relation -> consumer and never
 * writes anything. AI employees and other runtime consumers remain out of scope.
 */
import type {ModelDefinition} from './ontology-kernel.ts';

export type DataImpactConsumerKind = 'application-action' | 'application-flow' | 'semantic-query' | 'data-service' | 'mapping';

export interface DataImpactAsset {
  id: string; datasetId: string; kind: 'table' | 'document'; sheet: string;
  name: string; sourceName: string;
}

/** `sourceKind` identifies the stored source; file assets are stored copies. */
export interface DataImpactDataset {
  id: string; name: string; mode: 'copy' | 'live'; sourceKind: 'file' | 'http-json' | 'postgresql';
}

export interface DataImpactModelRef {modelId: string; version: string; digest: string}

/** One plan field resolved to its source column and target property. */
export interface DataImpactColumn {
  columnId: string;
  /** Empty when the column name cannot be recovered (see warnings) or is hidden by permissions. */
  columnName: string;
  propertyId: string;
  propertyName: string;
}

export interface DataImpactMapping {
  runId: string; model: DataImpactModelRef; typeId: string; status: string;
  /** Mapping-run confirmation time (the run's last update); not the source sync time. */
  completedAt: string;
  columns: DataImpactColumn[];
}

export interface DataImpactProperty {propertyId: string; propertyName: string; kind: string}

export interface DataImpactObjectType {
  typeId: string; objectTypeName: string; properties: DataImpactProperty[];
}

export interface DataImpactRole {roleId: string; objectTypeIds: string[]}

export interface DataImpactRelationType {
  typeId: string; name: string; roles: DataImpactRole[];
  /** `mapping` when a run binds this relation; `model` when only the model definition references an affected type. */
  source: 'mapping' | 'model';
}

export interface DataImpactModel {modelId: string; version: string; published: boolean}

export interface DataImpactConsumer {
  kind: DataImpactConsumerKind; id: string; name: string; evidence: string;
}

export interface DataImpactAnalysis {
  asset: DataImpactAsset;
  dataset: DataImpactDataset;
  mappings: DataImpactMapping[];
  /** Affected object types; each property is one the mapping actually writes. */
  objects: DataImpactObjectType[];
  relations: DataImpactRelationType[];
  models: DataImpactModel[];
  consumers: DataImpactConsumer[];
  /** Explicit gaps, e.g. an unrecoverable column name or an unavailable kernel read. */
  warnings: string[];
  generatedAt: string;
}

export interface DataImpactQuery {modelId?: string; version?: string}

/** Model-level (publish check) read-only summary: which existing mapping runs a candidate would break. */
export type DataModelImpactCollection = 'object' | 'property' | 'relation';
export interface DataModelImpactBreaking {
  assetId: string | null;
  assetName: string;
  datasetId: string;
  typeId: string;
  runId: string;
  collection: DataModelImpactCollection;
  item: string;
  kind: string;
  reason: string;
}
export interface DataModelImpactAdditive {
  collection: DataModelImpactCollection;
  item: string;
  kind: string;
  reason: string;
}
export interface DataModelImpactConsumers {
  applicationActions: DataImpactConsumer[];
  applicationFlows: DataImpactConsumer[];
  semanticQueries: DataImpactConsumer[];
  dataServices: DataImpactConsumer[];
  mappings: DataImpactConsumer[];
}
export interface DataModelImpact {
  model: {modelId: string; version: string; fromDigest: string | null; candidateDigest: string};
  scope: {assets: number; runs: number; truncated: boolean};
  breaking: DataModelImpactBreaking[];
  additive: DataModelImpactAdditive[];
  consumers: DataModelImpactConsumers;
  incomplete: {warnings: string[]};
  generatedAt: string;
}
export interface DataModelImpactRequest {
  modelId: string;
  version: string;
  /** The unsaved workbench candidate; the analysis never persists it. */
  candidateDefinition: ModelDefinition;
}
