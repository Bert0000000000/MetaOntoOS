import type { OntologyModel, OntologySnapshot } from '../contracts/ontology.ts';
import type { ObjectCreationDraft } from '../contracts/object-drafts.ts';
import { validateOntologyModel } from './ontology-service.ts';
import { normalizeOntologyModel } from './modeling-helpers.ts';

export interface HttpOntologyOptions {
  fetch?: typeof globalThis.fetch; baseUrl?: string;
  onSnapshot?: (snapshot: OntologySnapshot) => void;
}

/** Read-only frozen snapshot, used only by the explicit legacy archive. */
export interface LegacyArchiveOntologyService {
  load(signal?: AbortSignal): Promise<OntologySnapshot>;
}
/** The archive only lists creation drafts; no draft write path survives the legacy page. */
export interface LegacyArchiveDraftService {
  list(signal?: AbortSignal): Promise<ObjectCreationDraft[]>;
}

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
function snapshot(value: unknown): OntologySnapshot {
  const candidate = isRecord(value) && isRecord(value.model) ? {...value, model: normalizeOntologyModel(value.model as OntologyModel)} : value;
  if (!isRecord(candidate) || candidate.schemaVersion !== 1 || !Number.isSafeInteger(candidate.revision) || Number(candidate.revision) < 0 || candidate.source !== 'database' || typeof candidate.updatedAt !== 'string' || !Number.isFinite(Date.parse(candidate.updatedAt)) || validateOntologyModel(candidate.model as OntologyModel).length) throw new Error('业务服务返回的模型快照无效，无法确认持久化结果。');
  return candidate as unknown as OntologySnapshot;
}
function draft(value: unknown): ObjectCreationDraft {
  if (!isRecord(value) || typeof value.id !== 'string' || !Number.isSafeInteger(value.revision) || Number(value.revision) < 0 || !['draft','removed','completed'].includes(String(value.status)) || !Number.isInteger(value.step) || Number(value.step) < 1 || Number(value.step) > 4 || !Number.isInteger(value.maxStep) || Number(value.maxStep) < Number(value.step) || Number(value.maxStep) > 4 || typeof value.createdAt !== 'string' || typeof value.updatedAt !== 'string' || !isRecord(value.data) || typeof value.data.id !== 'string' || !Array.isArray(value.data.lifecycle) || !Array.isArray(value.data.semanticRefs) || !Array.isArray(value.data.properties)) throw new Error('业务服务返回的创建草稿无效，请重新读取。');
  return value as unknown as ObjectCreationDraft;
}

/**
 * Read-only legacy readers kept after the legacy modeling page was deleted.
 *
 * Only the explicit archive consumes the frozen PostgreSQL snapshot, and it reads it from the
 * dedicated archive endpoint — never from the retired ordinary `/model` read. The data/application
 * centers use the semantic kernel or their own contracts. No legacy write, mirror, publication or
 * preview method is constructed here.
 */
export function createHttpLegacyArchiveServices(options: HttpOntologyOptions = {}): { ontology: LegacyArchiveOntologyService; drafts: LegacyArchiveDraftService } {
  const fetcher = options.fetch ?? globalThis.fetch;
  const base = options.baseUrl ?? '/metaontoos-platform/ontology-api';
  async function request(path: string, signal?: AbortSignal): Promise<unknown> {
    signal?.throwIfAborted();
    const response = await fetcher(base + path, { method: 'GET', credentials: 'same-origin', cache: 'no-store', signal, headers: { Accept: 'application/json' } });
    let value: unknown;
    try { value = await response.json(); } catch { value = null; }
    signal?.throwIfAborted();
    if (!response.ok) throw Object.assign(new Error(isRecord(value) && typeof value.message === 'string' ? value.message : `业务服务请求失败（${response.status}），请重试；当前输入仍保留。`), { status: response.status, code: isRecord(value) && typeof value.code === 'string' ? value.code : 'API_UNAVAILABLE' });
    return value;
  }
  return {
    ontology: {
      async load(signal) {
        const result = snapshot(await request('/archive/model', signal));
        options.onSnapshot?.(result);
        return result;
      },
    },
    drafts: {
      async list(signal) {
        const value = await request('/drafts', signal);
        if (!Array.isArray(value)) throw new Error('业务服务返回的草稿箱无效。');
        return value.map(draft);
      },
    },
  };
}
