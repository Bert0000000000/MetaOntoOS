/**
 * Explicit connector capability declarations.
 *
 * A capability is only available when this registry declares it. Source records persist the
 * connector version and a snapshot of the declaration so a later registry change cannot
 * retroactively imply new operations for an existing source.
 */
export type DataConnectorType = 'file' | 'http-json' | 'postgresql';
export type DataConnectorOperation = 'spec' | 'check' | 'discover' | 'read' | 'incremental' | 'delete' | 'upsert' | 'write';

export interface DataConnectorCapability {
  type: DataConnectorType;
  version: number;
  operations: Record<DataConnectorOperation, boolean>;
  pagination: 'none' | 'configurable' | 'keyset';
  limits: Record<string, number>;
  /** Declared only with `incremental: true`; reads advance strictly after a monotonic watermark. */
  incrementalMode?: 'watermark';
  /** Declared only with `incremental: true`; source-side deletes are not detected. */
  deleteDetection?: 'none';
}

export interface DataConnectorRef {
  type: 'http-json' | 'postgresql';
  version: number;
}

const operations = (value: Partial<Record<DataConnectorOperation, boolean>>): Record<DataConnectorOperation, boolean> => Object.freeze({
  spec: false, check: false, discover: false, read: false,
  incremental: false, delete: false, upsert: false, write: false,
  ...value,
});

const definitions: Record<DataConnectorType, DataConnectorCapability> = {
  file: Object.freeze({
    type: 'file',
    version: 1,
    operations: operations({spec: true, discover: true, read: true}),
    pagination: 'none',
    limits: Object.freeze({maxFiles: 4, maxFileBytes: 8 * 1024 * 1024, maxTotalBytes: 16 * 1024 * 1024, maxFields: 50}),
  }),
  'http-json': Object.freeze({
    type: 'http-json',
    version: 1,
    operations: operations({spec: true, check: true, discover: true, read: true}),
    pagination: 'configurable',
    limits: Object.freeze({maxPages: 20, maxRows: 2000, maxBytes: 8 * 1024 * 1024, runMs: 60000, pageSizeMax: 100, responseBytes: 2 * 1024 * 1024, requestTimeoutMs: 10000, maxFields: 50}),
  }),
  postgresql: Object.freeze({
    type: 'postgresql',
    version: 1,
    // Incremental reads require a monotonic watermark column and a stable key tuple.
    // Source-side deletes are not detected: a removed source row stays in the materialized version.
    operations: operations({spec: true, check: true, discover: true, read: true, incremental: true}),
    pagination: 'keyset',
    incrementalMode: 'watermark',
    deleteDetection: 'none',
    limits: Object.freeze({maxPages: 20, maxRows: 2000, maxBytes: 8 * 1024 * 1024, runMs: 60000, pageSizeMax: 500, responseBytes: 2 * 1024 * 1024, connectTimeoutSeconds: 5, statementTimeoutMs: 5000, lockTimeoutMs: 1000, maxTables: 200, maxColumns: 2000, maxFields: 50, maxKeyColumns: 8}),
  }),
};

const detached = (value: DataConnectorCapability): DataConnectorCapability => JSON.parse(JSON.stringify(value)) as DataConnectorCapability;

/** The declaration is immutable in this process; callers receive a detached JSON copy. */
export function connectorCapability(type: DataConnectorType): DataConnectorCapability {
  return detached(definitions[type]);
}

export function connectorCatalog(): {items: DataConnectorCapability[]} {
  return {items: (['file', 'http-json', 'postgresql'] as DataConnectorType[]).map(connectorCapability)};
}

/** Legacy sources created before connector types existed are HTTP JSON sources. */
export function sourceConnectorType(payload: unknown): 'http-json' | 'postgresql' {
  const value = payload && typeof payload === 'object' ? (payload as {connector?: {type?: unknown}}).connector : undefined;
  return value?.type === 'postgresql' ? 'postgresql' : 'http-json';
}

export function connectorRef(payload: unknown): DataConnectorRef {
  const type = sourceConnectorType(payload);
  const stored = payload && typeof payload === 'object' ? (payload as {connector?: {version?: unknown}}).connector?.version : undefined;
  return {type, version: typeof stored === 'number' && Number.isSafeInteger(stored) && stored > 0 ? stored : connectorCapability(type).version};
}

/** A persisted capability snapshot is authoritative; only a missing legacy snapshot is derived. */
export function sourceCapability(payload: unknown): DataConnectorCapability {
  const value = payload && typeof payload === 'object' ? (payload as {capabilities?: unknown}).capabilities : undefined;
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const candidate = value as DataConnectorCapability;
    if (candidate.type === sourceConnectorType(payload) && candidate.operations && typeof candidate.operations === 'object') {
      return detached(candidate);
    }
  }
  return connectorCapability(sourceConnectorType(payload));
}
