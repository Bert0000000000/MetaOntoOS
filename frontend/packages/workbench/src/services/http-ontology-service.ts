import type { KernelPublication,KernelMirrorStatus,OntologyModel, OntologyService, OntologySnapshot, OntologyLineage } from '../contracts/ontology.ts';
import type { DraftCompletion, ObjectCreationDraft, ObjectDraftService } from '../contracts/object-drafts.ts';
import type { OntologyModelingService,PublicationCheck,DataPreviewResult,ModelingCommand } from '../contracts/ontology-modeling.ts';
import { validateOntologyModel, ONTOLOGY_STORAGE_KEY } from './ontology-service.ts';
import { definitionCollections } from '../contracts/ontology-modeling.ts';
import { DRAFT_SEMANTIC_VERSION,formalObjectReleases } from './object-publication.ts';
import {normalizeOntologyModel} from './modeling-helpers.ts';
import {validLocalSourceResult} from './local-source-response.ts';
import {validLocalPreviewPage} from './local-preview-pagination.ts';

export interface HttpOntologyOptions {
  fetch?: typeof globalThis.fetch; baseUrl?: string;
  storage?: Pick<Storage, 'getItem'>; onSnapshot?: (snapshot: OntologySnapshot) => void;
}
const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
function snapshot(value: unknown): OntologySnapshot {
  const candidate = isRecord(value) && isRecord(value.model) ? {...value, model: normalizeOntologyModel(value.model as OntologyModel)} : value;
  if (!isRecord(candidate) || candidate.schemaVersion !== 1 || !Number.isSafeInteger(candidate.revision) || Number(candidate.revision) < 0 || candidate.source !== 'database' || typeof candidate.updatedAt !== 'string' || !Number.isFinite(Date.parse(candidate.updatedAt)) || validateOntologyModel(candidate.model as OntologyModel).length) throw new Error('业务服务返回的模型快照无效，无法确认持久化结果。');
  return candidate as unknown as OntologySnapshot;
}
function publication(value: unknown): KernelPublication {
  if (!isRecord(value) || value.published !== true || typeof value.already !== 'boolean' || typeof value.modelId !== 'string' || !value.modelId || typeof value.version !== 'string' || !value.version || !Number.isSafeInteger(value.revision) || Number(value.revision) < 0 || typeof value.digest !== 'string' || !/^[a-f0-9]{64}$/.test(value.digest)) throw new Error('业务服务返回的发布结果无效，请重新读取。');
  return value as unknown as KernelPublication;
}
function mirrorStatus(value: unknown): KernelMirrorStatus {
  if (!isRecord(value) || typeof value.configured !== 'boolean' || !['neo4j','pg-bootstrap','none'].includes(String(value.source)) || !Number.isSafeInteger(value.revision) || Number(value.revision) < 0 || !(value.digest === null || typeof value.digest === 'string' && /^[a-f0-9]{64}$/.test(value.digest)) || !Number.isSafeInteger(value.pending) || Number(value.pending) < 0 || typeof value.inSync !== 'boolean' || typeof value.hasRevision !== 'boolean') throw new Error('业务服务返回的语义内核镜像状态无效，请重新读取。');
  return value as unknown as KernelMirrorStatus;
}
function lineageResult(value: unknown): OntologyLineage {
  if (!isRecord(value) || typeof value.objectId !== 'string' || !value.objectId || typeof value.objectName !== 'string' || !['draft','published'].includes(String(value.mode)) || value.modelVersion !== null && typeof value.modelVersion !== 'string' || !Number.isSafeInteger(value.revision) || Number(value.revision) < 0 || !Array.isArray(value.properties)) throw new Error('业务服务返回的血缘结果无效，请重新读取。');
  for (const p of value.properties) if (!isRecord(p) || typeof p.propertyId !== 'string' || typeof p.name !== 'string' || typeof p.type !== 'string' || typeof p.origin !== 'string' || !Array.isArray(p.sources) || p.sources.some((s:unknown) => !isRecord(s) || typeof s.sourceName !== 'string' || typeof s.sourceEntity !== 'string' || typeof s.sourceField !== 'string') || !Array.isArray(p.measures) || p.measures.some((m:unknown) => !isRecord(m) || typeof m.measureId !== 'string' || typeof m.name !== 'string' || typeof m.aggregation !== 'string')) throw new Error('业务服务返回的血缘结果无效，请重新读取。');
  return value as unknown as OntologyLineage;
}
function draft(value: unknown): ObjectCreationDraft {
  if (!isRecord(value) || typeof value.id !== 'string' || !Number.isSafeInteger(value.revision) || Number(value.revision) < 0 || !['draft','removed','completed'].includes(String(value.status)) || !Number.isInteger(value.step) || Number(value.step) < 1 || Number(value.step) > 4 || !Number.isInteger(value.maxStep) || Number(value.maxStep) < Number(value.step) || Number(value.maxStep) > 4 || typeof value.createdAt !== 'string' || typeof value.updatedAt !== 'string' || !isRecord(value.data) || typeof value.data.id !== 'string' || !Array.isArray(value.data.lifecycle) || !Array.isArray(value.data.semanticRefs) || !Array.isArray(value.data.properties)) throw new Error('业务服务返回的创建草稿无效，请重新读取。');
  return value as unknown as ObjectCreationDraft;
}

/** All authoritative state comes from the API; browser storage is read only for explicit migration. */
export function createHttpOntologyServices(options: HttpOntologyOptions = {}): { ontology: OntologyService; drafts: ObjectDraftService; modeling:OntologyModelingService } {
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
    modeling: {
      async localSources(objectId,signal) {
        const value=await request('/modeling/local-sources'+(objectId===undefined?'':'?objectId='+encodeURIComponent(objectId)),'GET',undefined,signal);
        if(!validLocalSourceResult(value,objectId))throw new Error('业务服务返回的本地来源信息无效。');
        return value;
      },
      async command(command,revision,signal) {
        const result=snapshot(await request('/modeling/command','POST',{...revisionBody(revision),command},signal));
        if(result.revision!==revision+1) throw new Error('建模保存修订读回不一致，无法确认持久化结果。');
        if(!commandReadback(command,result.model)) throw new Error('建模保存内容读回不一致，无法确认持久化结果。');
        options.onSnapshot?.(result);return result;
      },
      async check(target,signal) {
        const value=await request('/modeling/check','POST',{target},signal);
        if(!validCheck(value)||!contains(value.target,target)||!contains(target,value.target)) throw new Error('业务服务返回的核对结果无效。');
        return value;
      },
      async preview(input,signal) {
        const value=await request('/modeling/preview','POST',{request:input},signal);
        if(!validPreview(value)||value.objectId!==input.objectId||value.mode!==(input.mode??'published')||input.version!==undefined&&value.modelVersion!==input.version&&value.status!=='unpublished'||input.pagination&&(value.localData||value.mode==='local'||input.pagination.target&&!['unpublished','object-missing'].includes(value.status))&&!validLocalPreviewPage(value,input.pagination)) throw new Error('业务服务返回的预览结果无效。');
        return value;
      },
    },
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
      async publishToKernel(revision, signal) { return publication(await request('/model/publish','POST',revisionBody(revision),signal)); },
      async mirrorStatus(signal) { return mirrorStatus(await request('/mirror','GET',undefined,signal)); },
      async lineage(input, signal) {
        if (!isRecord(input) || typeof input.objectId !== 'string' || !input.objectId.trim() || input.mode !== undefined && !['draft','published'].includes(input.mode) || input.version !== undefined && typeof input.version !== 'string') throw new Error('血缘查询参数无效。');
        const value = lineageResult(await request('/lineage','POST',{request:input},signal));
        if (value.objectId !== input.objectId || value.mode !== (input.mode ?? 'draft')) throw new Error('业务服务返回的血缘结果与请求不一致。');
        return value;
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

const strings=(value:unknown):value is string[]=>Array.isArray(value)&&value.every(v=>typeof v==='string');
function contains(actual:unknown,expected:unknown):boolean {
  if(Array.isArray(expected)) return Array.isArray(actual)&&actual.length===expected.length&&expected.every((v,i)=>contains(actual[i],v));
  if(isRecord(expected)) return isRecord(actual)&&Object.entries(expected).filter(([,v])=>v!==undefined).every(([k,v])=>contains(actual[k],v));
  return actual===expected;
}
function commandReadback(command:ModelingCommand,model:OntologyModel):boolean {
  switch(command.type){
    case 'save-definition':return contains((model.working[command.collection]??[]).find(d=>d.id===command.definition.id),command.definition);
    case 'delete-definition':return !(model.working[command.collection]??[]).some(d=>d.id===command.id);
    case 'save-semantic':return contains(model.semantics.items.find(i=>i.id===command.id)?.draft,command.draft)&&(!command.objectId||model.working.objects.find(object=>object.id===command.objectId)?.semanticRefs.some(pin=>pin.semanticId===command.id&&pin.version===DRAFT_SEMANTIC_VERSION)===true);
    case 'delete-semantic':return !model.semantics.items.find(i=>i.id===command.id)?.draft;
    case 'set-semantic-deprecated':return model.semantics.items.find(i=>i.id===command.id)?.deprecated===command.deprecated;
    case 'publish-object':return formalObjectReleases(model,command.objectId).some(r=>r.version===command.version&&r.scope===command.scope&&r.note===command.changeNote);
    case 'restore-object-release':{
      const release=formalObjectReleases(model,command.objectId).find(r=>r.version===command.version);
      return Boolean(release&&!release.deleted&&definitionCollections.every(collection=>contains((model.working[collection]??[]).filter(item=>collection==='objects'?item.id===command.objectId:collection==='relations'?item.from===command.objectId:item.objectId===command.objectId),release.snapshot[collection])));
    }
    case 'publish-semantic':case 'publish-model':case 'restore-release':return false;
    default:return false;
  }
}
function validCheck(value:unknown):value is PublicationCheck {
  if(!isRecord(value)||!validTarget(value.target)||!Number.isSafeInteger(value.revision)||Number(value.revision)<0||typeof value.reviewToken!=='string'||!/^[a-f0-9]{64}$/.test(value.reviewToken)||typeof value.breaking!=='boolean'||typeof value.canPublish!=='boolean') return false;
  for(const key of ['errors','warnings']) if(!Array.isArray(value[key])||value[key].some(v=>!isRecord(v)||['code','path','message'].some(k=>typeof v[k]!=='string'))) return false;
  if(!Array.isArray(value.impacts)||value.impacts.some(v=>!isRecord(v)||['collection','id','name','message'].some(k=>typeof v[k]!=='string'))||!Array.isArray(value.diff)||value.diff.some(v=>!isRecord(v)||typeof v.path!=='string')) return false;
  return value.canPublish===((value.errors as unknown[]).length===0);
}
function validTarget(value:unknown):boolean {
  if(!isRecord(value))return false;
  const nonempty=(key:string)=>typeof value[key]==='string'&&Boolean(String(value[key]).trim());
  return value.kind==='object'?nonempty('objectId'):value.kind==='restore-object'?nonempty('objectId')&&nonempty('version'):value.kind==='semantic'?nonempty('id'):value.kind==='restore'?nonempty('version'):value.kind==='model';
}
function validPreview(value:unknown):value is DataPreviewResult {
  const statuses=['available','empty','unavailable','missing-field'];
  if(isRecord(value)&&(value.mode==='local'||value.mode==='published'&&value.localData!==undefined)){
    if(!Number.isSafeInteger(value.revision)||Number(value.revision)<0||typeof value.objectId!=='string'||(value.mode==='local'?value.modelVersion!==null:typeof value.modelVersion!=='string'||!value.modelVersion)||typeof value.message!=='string'||!['available','empty','unavailable'].includes(String(value.status))||!Array.isArray(value.sources)||value.sources.length||!isRecord(value.localData))return false;
    const data=value.localData;
    return Number.isSafeInteger(data.omittedFiles)&&Number(data.omittedFiles)>=0&&validLocalSourceResult({revision:value.revision,objectId:value.objectId,objects:[data]},value.objectId)&&Array.isArray(data.files)&&data.files.length<=4&&data.files.every(file=>isRecord(file)&&['database','adoption-snapshot','original-attachment','unavailable'].includes(String(file.retrieval))&&typeof file.message==='string'&&(file.available&&file.previewStatus==='saved'?file.retrieval!=='unavailable':Array.isArray(file.tables)&&!file.tables.length&&Array.isArray(file.excerpts)&&!file.excerpts.length));
  }
  if(!isRecord(value)||!Number.isSafeInteger(value.revision)||Number(value.revision)<0||!['draft','published'].includes(String(value.mode))||value.modelVersion!==null&&typeof value.modelVersion!=='string'||typeof value.objectId!=='string'||typeof value.message!=='string'||![...statuses,'unpublished','unbound','object-missing'].includes(String(value.status))||!Array.isArray(value.sources)) return false;
  return value.sources.every(s=>isRecord(s)&&['bindingId','sourceId','sourceName','sourceEntity','message'].every(k=>typeof s[k]==='string')&&typeof s.example==='boolean'&&s.adapter==='persisted-registered-source-copy'&&statuses.includes(String(s.status))&&strings(s.missingFields)&&Array.isArray(s.rows)&&s.rows.every(r=>isRecord(r)&&typeof r.recordId==='string'&&isRecord(r.values)&&strings(r.missingFields)));
}
