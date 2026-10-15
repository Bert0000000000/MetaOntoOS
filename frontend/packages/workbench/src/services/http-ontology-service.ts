import type { OntologyModel, OntologyService, OntologySnapshot } from '../contracts/ontology.ts';
import type { DraftCompletion, ObjectCreationDraft, ObjectDraftService } from '../contracts/object-drafts.ts';
import { validateOntologyModel, ONTOLOGY_STORAGE_KEY } from './ontology-service.ts';

export interface HttpOntologyOptions {
  fetch?: typeof globalThis.fetch; baseUrl?: string;
  storage?: Pick<Storage, 'getItem'>; onSnapshot?: (snapshot: OntologySnapshot) => void;
}
const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
function snapshot(value: unknown): OntologySnapshot {
  if (!isRecord(value) || value.schemaVersion !== 1 || !Number.isSafeInteger(value.revision) || Number(value.revision) < 0 || value.source !== 'database' || typeof value.updatedAt !== 'string' || !Number.isFinite(Date.parse(value.updatedAt)) || validateOntologyModel(value.model as OntologyModel).length) throw new Error('业务服务返回的模型快照无效，无法确认持久化结果。');
  return value as unknown as OntologySnapshot;
}
function draft(value: unknown): ObjectCreationDraft {
  if (!isRecord(value) || typeof value.id !== 'string' || !Number.isSafeInteger(value.revision) || Number(value.revision) < 0 || !['draft','removed','completed'].includes(String(value.status)) || !Number.isInteger(value.step) || Number(value.step) < 1 || Number(value.step) > 4 || !Number.isInteger(value.maxStep) || Number(value.maxStep) < Number(value.step) || Number(value.maxStep) > 4 || typeof value.createdAt !== 'string' || typeof value.updatedAt !== 'string' || !isRecord(value.data) || typeof value.data.id !== 'string' || !Array.isArray(value.data.lifecycle) || !Array.isArray(value.data.semanticRefs) || !Array.isArray(value.data.properties)) throw new Error('业务服务返回的创建草稿无效，请重新读取。');
  return value as unknown as ObjectCreationDraft;
}

/** All authoritative state comes from the API; browser storage is read only for explicit migration. */
export function createHttpOntologyServices(options: HttpOntologyOptions = {}): { ontology: OntologyService; drafts: ObjectDraftService } {
  const fetcher = options.fetch ?? globalThis.fetch;
  const base = options.baseUrl ?? '/metaontoos-platform/ontology-api';
  async function request(path: string, method: string, body?: unknown, signal?: AbortSignal): Promise<unknown> {
    signal?.throwIfAborted();
    const response = await fetcher(base + path, { method, credentials: 'same-origin', cache: 'no-store', signal,
      headers: { Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    let value: unknown;
    try { value = await response.json(); } catch { value = null; }
    signal?.throwIfAborted();
    if (!response.ok) throw Object.assign(new Error(isRecord(value) && typeof value.message === 'string' ? value.message : `业务服务请求失败（${response.status}），请重试；当前输入仍保留。`), { status: response.status, code: isRecord(value) && typeof value.code === 'string' ? value.code : 'API_UNAVAILABLE' });
    return value;
  }
  const publish = (value: unknown): OntologySnapshot => { const result = snapshot(value); options.onSnapshot?.(result); return result; };
  const revisionBody = (revision: number) => { if (!Number.isSafeInteger(revision) || revision < 0) throw new Error('修订号无效，请重新读取。'); return {revision}; };
  return {
    ontology: {
      async load(signal) { return publish(await request('/model', 'GET', undefined, signal)); },
      async save(model, revision, signal) { return publish(await request('/model', 'PUT', {...revisionBody(revision), model}, signal)); },
      async importPrototype(revision, signal) {
        const storage = options.storage ?? (typeof window === 'undefined' ? undefined : window.localStorage);
        if (!storage) throw new Error('无法读取已有本地模型，请导出并保留原副本。');
        const saved = storage.getItem(ONTOLOGY_STORAGE_KEY), legacy = saved === null ? storage.getItem('metaontoos-ontology-workbench-v2') : null;
        if (saved === null && legacy === null) throw new Error('没有可导入的本地模型；可以直接创建本体对象。');
        let model: OntologyModel;
        try { const parsed = JSON.parse(saved ?? legacy!); model = saved === null ? parsed : parsed.model; } catch { throw new Error('已有本地模型格式损坏，请保留原副本后核对。'); }
        if (validateOntologyModel(model).length) throw new Error('已有本地模型无效，请保留原副本后核对。');
        return publish(await request('/import','POST',{...revisionBody(revision), model},signal));
      },
    },
    drafts: {
      async list(signal) { const value = await request('/drafts','GET',undefined,signal); if (!Array.isArray(value)) throw new Error('业务服务返回的草稿箱无效。'); return value.map(draft); },
      async create(parentId = '', signal) { return draft(await request('/drafts','POST',{parentId},signal)); },
      async save(id, input, signal) { return draft(await request(`/drafts/${encodeURIComponent(id)}`,'PUT',input,signal)); },
      async remove(id, revision, signal) { return draft(await request(`/drafts/${encodeURIComponent(id)}/remove`,'POST',revisionBody(revision),signal)); },
      async restore(id, revision, signal) { return draft(await request(`/drafts/${encodeURIComponent(id)}/restore`,'POST',revisionBody(revision),signal)); },
      async copy(data, signal) { return draft(await request('/drafts/copy','POST',{data},signal)); },
      async complete(id, revision, signal) {
        const value = await request(`/drafts/${encodeURIComponent(id)}/complete`,'POST',revisionBody(revision),signal);
        if (!isRecord(value) || typeof value.objectId !== 'string') throw new Error('创建结果无效，请核对草稿箱。');
        const completed = draft(value.draft), committed = snapshot(value.snapshot);
        if (completed.status !== 'completed' || completed.data.id !== value.objectId || !committed.model.working.objects.some(item => item.id === value.objectId)) throw new Error('创建结果与数据库模型不一致，请重新读取核对。');
        options.onSnapshot?.(committed);
        return {draft:completed, snapshot:committed, objectId:value.objectId} as DraftCompletion;
      },
    },
  };
}
