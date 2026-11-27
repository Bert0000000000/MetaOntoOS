import type {KnowledgeDataSource} from '../../contracts/knowledge.ts';

/** A Data Center source offered to the knowledge ingest form. */
export interface DataCenterSourceOption extends KnowledgeDataSource {
  label: string;
  detail: string;
}

const datasetId = /^[a-f0-9]{64}$/, assetId = /^[a-f0-9]{64}\.(?:d|t\.[A-Za-z0-9_-]+)$/;

function object(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/** Catalogue rows are the Data Center's read-only projection; asset ids are its encoded identity. */
export function parseAssetSources(value: unknown): DataCenterSourceOption[] {
  const page = object(value), items = page?.items;
  if (!Array.isArray(items)) return [];
  const sources: DataCenterSourceOption[] = [];
  for (const raw of items) {
    const item = object(raw); if (!item) continue;
    const id = text(item.id), name = text(item.name) ?? id;
    if (!id || !assetId.test(id) || item.status === 'disabled') continue;
    const kind = item.kind === 'document' ? '正文资料' : text(item.sheet) ?? '数据表';
    sources.push({kind: 'asset', id, label: name ?? id, detail: `资产 · ${kind}`});
  }
  return sources;
}

export function parseDatasetSources(value: unknown): DataCenterSourceOption[] {
  const page = object(value), items = page?.items;
  if (!Array.isArray(items)) return [];
  const sources: DataCenterSourceOption[] = [];
  for (const raw of items) {
    const item = object(raw); if (!item) continue;
    const id = text(item.id), name = text(item.name) ?? id;
    if (!id || !datasetId.test(id) || item.status === 'disabled') continue;
    sources.push({kind: 'dataset', id, label: name ?? id, detail: `数据集${Number.isSafeInteger(item.revision) ? ` · 修订 ${item.revision}` : ''}`});
  }
  return sources;
}

export async function loadDataCenterSources(fetcher: typeof fetch = globalThis.fetch, signal?: AbortSignal, baseUrl = '/metaontoos-platform/data-api'): Promise<DataCenterSourceOption[]> {
  const base = baseUrl.replace(/\/$/, '');
  const read = async (path: string) => {
    const response = await fetcher(`${base}${path}`, {headers: {Accept: 'application/json'}, signal, credentials: 'same-origin'});
    if (!response.ok) throw new Error(`数据中心来源读取失败（HTTP ${response.status}）。`);
    return response.json();
  };
  const [assets, datasets] = await Promise.all([read('/assets?page=1&pageSize=100'), read('/integration/datasets')]);
  const merged = [...parseAssetSources(assets), ...parseDatasetSources(datasets)], seen = new Set<string>();
  return merged.filter(source => {
    const key = `${source.kind}:${source.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function sourceKey(source: KnowledgeDataSource): string {
  return `${source.kind}:${source.id}`;
}

export function sourceKindLabel(kind: KnowledgeDataSource['kind']): string {
  return kind === 'dataset' ? '数据集' : '资产';
}
