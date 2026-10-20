import type { RecognitionService, RecognitionTask, RecognitionAdoptionResult, RecognitionAdoptionInput } from '../contracts/recognition.ts';
import type { OntologyModel } from '../contracts/ontology.ts';
import { validateOntologyModel } from './ontology-service.ts';
import {validRecognitionReviewDraft,validRecognitionDraftRanges,validRecognitionDefinition,validRecognitionDecision} from '../contracts/recognition-draft.ts';

const record = (value: unknown): value is Record<string, any> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const text = (value: unknown): value is string => typeof value === 'string';
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(text);
const integer = (value: unknown, minimum = 0): value is number => Number.isSafeInteger(value) && Number(value) >= minimum;
const date = (value: unknown) => text(value) && Number.isFinite(Date.parse(value));
const optional = (value: unknown, valid: (value: any) => boolean) => value === undefined || valid(value);
const issue = (value: unknown) => record(value) && text(value.code) && text(value.message);
const unique = (values: unknown[]) => new Set(values).size === values.length;
const sourceId = (value: unknown): value is string => text(value) && /^[-\w]{1,100}$/.test(value);
const fail = (label: string): never => { throw Object.assign(Error(`识别服务返回的${label}无效，请重新读取。`),{retryable:false}); };

function includesDefinition(actual: unknown, expected: unknown): boolean {
  if (Array.isArray(expected)) return Array.isArray(actual) && expected.length === actual.length && expected.every((value, index) => includesDefinition(actual[index], value));
  if (record(expected)) return record(actual) && Object.entries(expected).filter(([, value]) => value !== undefined).every(([key, value]) => includesDefinition(actual[key], value));
  return actual === expected;
}

function validFile(value: unknown): boolean {
  if (!record(value) || !['id', 'name', 'sha256', 'format', 'parser'].every(key => text(value[key]))
    || !/^[a-f0-9]{64}$/.test(value.sha256) || !integer(value.size) || !['parsed', 'unsupported', 'parse-failed'].includes(value.status)
    || !optional(value.error, issue) || !strings(value.warnings) || !['availableSheets', 'tables', 'blocks'].every(key => Array.isArray(value[key]))) return false;
  if (!value.availableSheets.every((sheet: any) => record(sheet) && text(sheet.sheet) && integer(sheet.firstRow, 1) && integer(sheet.lastRow, sheet.firstRow) && integer(sheet.columns, 1))
    || !unique(value.availableSheets.map((sheet: any) => sheet.sheet))) return false;
  if (!value.blocks.every((block: any) => record(block) && ['id', 'label', 'text'].every(key => text(block[key]))) || !unique(value.blocks.map((block: any) => block.id))) return false;
  if (!unique(value.tables.map((table: any) => record(table) ? table.sheet : undefined))) return false;
  return value.tables.every((table: any) => {
    if (!record(table) || !text(table.sheet)) return false;
    const sheet = value.availableSheets.find((source: any) => source.sheet === table.sheet);
    if (!sheet || !integer(table.headerRow, sheet.firstRow) || table.headerRow > sheet.lastRow || !integer(table.columnStart, 1)
      || !integer(table.columnCount, 1) || table.columnStart + table.columnCount - 1 > sheet.columns
      || !integer(table.rowCount, 1) || table.rowCount > sheet.lastRow - sheet.firstRow + 1 || !integer(table.sampleLimit, 1)
      || !integer(table.sampledRows) || !Array.isArray(table.rows) || table.sampledRows !== table.rows.length
      || table.sampledRows > table.rowCount || table.sampledRows > table.sampleLimit || !Array.isArray(table.columns) || table.columns.length !== table.columnCount) return false;
    if (!table.rows.every((row: any, index: number) => record(row) && integer(row.row, sheet.firstRow) && row.row <= sheet.lastRow
      && (!index || row.row > table.rows[index - 1].row) && strings(row.values) && row.values.length <= sheet.columns)) return false;
    return unique(table.columns.map((column: any) => record(column) ? column.column : undefined)) && table.columns.every((column: any) => record(column)
      && integer(column.column, table.columnStart) && column.column < table.columnStart + table.columnCount && text(column.name)
      && integer(column.nonEmpty) && column.nonEmpty <= table.rowCount && integer(column.distinct) && column.distinct <= column.nonEmpty
      && record(column.types) && Object.values(column.types).every(count => integer(count))
      && Object.values(column.types).reduce((sum: number, count: any) => sum + count, 0) === column.nonEmpty);
  });
}

function validEvidence(value: unknown, files: RecognitionTask['files']): boolean {
  if (!record(value) || !['fileId', 'sha256', 'quote', 'explanation'].every(key => text(value[key]))
    || !['direct', 'statistic', 'inference'].includes(value.kind) || !record(value.location)) return false;
  const file = files.find(file => file.id === value.fileId && file.sha256 === value.sha256), location = value.location;
  if (!file || file.status !== 'parsed') return false;
  if (location.kind === 'table') {
    const sheet = file.availableSheets.find(sheet => sheet.sheet === location.sheet);
    return Boolean(sheet && text(location.sheet) && integer(location.rowStart, sheet.firstRow) && integer(location.rowEnd, location.rowStart)
      && location.rowEnd <= sheet.lastRow && integer(location.columnStart, 1) && integer(location.columnEnd, location.columnStart) && location.columnEnd <= sheet.columns);
  }
  if (location.kind === 'text') {
    const block = file.blocks.find(block => block.id === location.blockId);
    return Boolean(block && text(location.blockId) && integer(location.start) && integer(location.end, location.start + 1) && location.end <= block.text.length);
  }
  return false;
}

function validCandidate(value: unknown, files: RecognitionTask['files']): boolean {
  if (!record(value) || !text(value.id) || !text(value.rationale) || !strings(value.questions) || !optional(value.existingMatchId, text)
    || !record(value.definition) || !['id', 'name', 'key'].every(key => text(value.definition[key]))
    || !Array.isArray(value.evidence) || !value.evidence.every(evidence => validEvidence(evidence, files))) return false;
  const definition = value.definition;
  if (value.kind === 'object') return ['parentId', 'description', 'identifier'].every(key => text(definition[key]))
    && strings(definition.lifecycle) && Array.isArray(definition.semanticRefs)
    && definition.semanticRefs.every((pin: any) => record(pin) && text(pin.semanticId) && text(pin.version))
    && Array.isArray(definition.properties) && definition.properties.every((property: any) => record(property)
      && ['id', 'name', 'key', 'type', 'origin', 'description'].every(key => text(property[key])) && typeof property.required === 'boolean'
      && ['example', 'expression', 'semanticId', 'semanticIdVersion', 'unitSemanticId', 'unitSemanticIdVersion', 'enumSemanticId', 'enumSemanticIdVersion'].every(key => optional(property[key], text)));
  if (value.kind === 'relation') return text(definition.from) && text(definition.to)
    && ['description', 'direction', 'cardinality', 'condition'].every(key => optional(definition[key], text));
  if (value.kind === 'semantic') return ['concept', 'term', 'unit', 'enum', 'time', 'metric'].includes(definition.kind)
    && ['definition', 'scope', 'changeNote'].every(key => text(definition[key])) && record(definition.settings)
    && optional(definition.synonyms, strings) && ['description', 'examples', 'positiveExamples', 'negativeExamples'].every(key => optional(definition[key], text));
  return false;
}

function validResult(value: unknown, files: RecognitionTask['files']): boolean {
  if (!record(value) || !Array.isArray(value.candidates) || !value.candidates.every(candidate => validCandidate(candidate, files))
    || !unique(value.candidates.map(candidate => candidate.id)) || !strings(value.questions) || !record(value.execution)) return false;
  return ['provider', 'model', 'runId'].every(key => text(value.execution[key]))
    && ['agentId', 'configVersion', 'skillVersion'].every(key => optional(value.execution[key], text)) && optional(value.execution.tools, strings);
}

function validIndexBuild(value: unknown): boolean {
  if (!record(value) || !['id', 'relationId', 'relationName', 'createdAt'].every(key => text(value[key])) || !date(value.createdAt)
    || !['ready', 'partial', 'failed'].includes(value.status) || !integer(value.generation)
    || !record(value.binding) || !record(value.counts) || !optional(value.error, issue)) return false;
  const binding = value.binding;
  if (!['fromBindingId', 'toBindingId', 'fromObjectId', 'toObjectId', 'fromSheet', 'toSheet', 'fromField', 'toField'].every(key => text(binding[key]))
    || !['trim', 'trim-casefold'].includes(binding.normalize)) return false;
  return ['fromRows', 'toRows', 'fromKeys', 'toKeys', 'matched', 'orphansFrom', 'orphansTo', 'duplicateToKeys', 'ambiguous', 'nullKeys'].every(key => integer(value.counts[key]))
    && typeof value.counts.coverage === 'number' && Number.isFinite(value.counts.coverage) && value.counts.coverage >= 0 && value.counts.coverage <= 1;
}

function task(value: unknown): RecognitionTask {
  if (!record(value)) return fail('任务');
  if (!sourceId(value.id) || !integer(value.revision) || !integer(value.targetModelRevision)
    || !['upload', 'conversation'].includes(value.entry) || !['parsed', 'parse-failed', 'running', 'ready', 'failed', 'cancelled', 'interrupted'].includes(value.status)
    || !date(value.createdAt) || !date(value.updatedAt) || !optional(value.error, issue) || !optional(value.activeRunId, text)
    || !['files', 'selections', 'candidates', 'runs'].every(key => Array.isArray(value[key])) || !strings(value.questions)) fail('任务');
  if (!value.files.every(validFile) || !unique(value.files.map((file: any) => file.id))) fail('文件预览');
  if (!value.selections.every((selection: any) => {
    if (!record(selection) || !text(selection.fileId) || !text(selection.sheet)) return false;
    const sheet = value.files.find((file: any) => file.id === selection.fileId)?.availableSheets.find((sheet: any) => sheet.sheet === selection.sheet);
    return sheet && integer(selection.headerRow, sheet.firstRow) && selection.headerRow <= sheet.lastRow
      && integer(selection.rowStart, selection.headerRow + 1) && integer(selection.rowEnd, selection.rowStart) && selection.rowEnd <= sheet.lastRow
      && optional(selection.columnStart, number => integer(number, 1) && number <= sheet.columns)
      && optional(selection.columnEnd, number => integer(number, selection.columnStart ?? 1) && number <= sheet.columns);
  }) || !unique(value.selections.map((selection: any) => `${selection.fileId}\0${selection.sheet}`))) fail('文件选择范围');
  if (!value.candidates.every((candidate: unknown) => validCandidate(candidate, value.files)) || !unique(value.candidates.map((candidate: any) => candidate.id))) fail('候选与来源依据');
  if (!value.runs.every((run: any) => record(run) && text(run.id) && date(run.startedAt) && optional(run.finishedAt, date)
    && integer(run.targetModelRevision) && ['server-analyzer', 'caller-reported'].includes(run.provenance)
    && ['running', 'succeeded', 'failed', 'cancelled', 'interrupted'].includes(run.status) && optional(run.error, issue)
    && optional(run.result, result => validResult(result, value.files))) || !unique(value.runs.map((run: any) => run.id))) fail('识别执行记录');
  if (value.indexes !== undefined && (!Array.isArray(value.indexes) || value.indexes.length > 20 || !value.indexes.every(validIndexBuild))) fail('索引关联');
  if(value.workflow!==undefined){
    const w=value.workflow;
    if(!record(w)||!['draft','completed'].includes(w.status)||![1,2,3,4].includes(w.step)||!text(w.instructions)||!strings(w.adoptedCandidateIds)||!unique(w.adoptedCandidateIds)||!optional(w.completedAt,date)||!optional(w.ranges,validRecognitionDraftRanges)||!optional(w.review,r=>validRecognitionReviewDraft(r,value.candidates)))fail('识别草稿');
    if(w.confirmation!==undefined){const c=w.confirmation;
      if(!record(c)||!sourceId(c.requestId)||!integer(c.revision)||!integer(c.modelRevision)||!optional(c.acknowledgeModelChange,v=>typeof v==='boolean')||!Array.isArray(c.selections)||!c.selections.length||!unique(c.selections.map((s:any)=>s?.candidateId))||!c.selections.every((s:any)=>{const candidate=value.candidates.find((candidate:any)=>candidate.id===s?.candidateId);if(!record(s)||!candidate)return false;if(s.mode==='link-existing'){const {candidateId,...decision}=s;return candidate.kind==='object'&&validRecognitionDecision(decision);}return (s.mode===undefined||s.mode==='create')&&validRecognitionDefinition(candidate.kind,s.definition)&&s.definition.id===candidate.definition.id;}))fail('人工确认记录');
    }
  }
  return value as RecognitionTask;
}

function adoption(value: unknown, taskId: string, input: RecognitionAdoptionInput): RecognitionAdoptionResult {
  const selected = input.selections.map(selection => selection.candidateId);
  if (!record(value) || value.requestId !== input.requestId || value.taskId !== taskId || !unique(selected)
    || !strings(value.candidateIds) || !unique(value.candidateIds) || value.candidateIds.length !== selected.length
    || !value.candidateIds.every(id => selected.includes(id)) || !Array.isArray(value.adopted) || value.adopted.length !== selected.length
    || !value.adopted.every(entry => record(entry) && text(entry.candidateId) && selected.includes(entry.candidateId)
      && ['object', 'relation', 'semantic'].includes(entry.kind) && text(entry.id))
    || !unique(value.adopted.map(entry => entry.candidateId))) throw Error('采纳结果无效或不一致，请保留输入后重试核对。');
  const snapshot = value.snapshot;
  if (!record(snapshot) || snapshot.schemaVersion !== 1 || snapshot.source !== 'database' || !integer(snapshot.revision)
    || !date(snapshot.updatedAt) || validateOntologyModel(snapshot.model as OntologyModel).length) throw Error('采纳模型快照无效。');
  for (const selection of input.selections) {
    const receipt = value.adopted.find(entry => entry.candidateId === selection.candidateId), definition = selection.mode==='link-existing'?undefined:selection.definition;
    if(selection.mode==='link-existing'){
      if(receipt.mode!=='link-existing'||receipt.kind!=='object'||receipt.id!==selection.targetObjectId||!strings(receipt.bindingIds)||!receipt.bindingIds.length||!unique(receipt.bindingIds))throw Error('关联目标读回不一致。');
      const bindings=receipt.bindingIds.map((id:string)=>snapshot.model.working.bindings.find((b:any)=>b.id===id));
      if(receipt.sourceBindings!==undefined&&(!Array.isArray(receipt.sourceBindings)||receipt.sourceBindings.length!==selection.sources.length||!unique(receipt.sourceBindings.map((s:any)=>JSON.stringify([s?.fileId,s?.sheet])))||!receipt.sourceBindings.every((s:any)=>record(s)&&selection.sources.some(source=>source.fileId===s.fileId&&source.sheet===s.sheet)&&text(s.dataSetId)&&/^[a-f0-9]{64}$/.test(s.dataSetId)&&text(s.sha256)&&/^[a-f0-9]{64}$/.test(s.sha256)&&record(s.range)&&s.range.sheet===s.sheet&&validRecognitionDraftRanges([{...s.range,fileId:s.fileId}])&&Array.isArray(s.bindings)&&s.bindings.length&&unique(s.bindings.map((b:any)=>b?.id))&&s.bindings.every((b:any)=>record(b)&&receipt.bindingIds.includes(b.id)&&text(b.sourceId)&&b.sourceEntity===s.sheet&&text(b.sourceKey)&&Array.isArray(b.mappings)&&b.mappings.every((m:any)=>record(m)&&text(m.propertyId)&&text(m.sourceField))))))throw Error('关联规范来源读回不一致。');
      const matches=(b:any,source:typeof selection.sources[number])=>{
        const registered=snapshot.model.sources?.find((s:any)=>s.id===b?.sourceId);
        const resolved=receipt.sourceBindings?.find((s:any)=>s.fileId===source.fileId&&s.sheet===source.sheet);
        const frozen=resolved?.bindings.find((v:any)=>v.id===b?.id);
        const canonical=resolved&&snapshot.model.sources?.find((s:any)=>s.assetRef?.dataSetId===resolved.dataSetId&&s.assetRef?.sha256===resolved.sha256&&s.provenance?.some((p:any)=>p.taskId===taskId&&p.fileId===source.fileId)&&s.entities?.some((e:any)=>e.id===source.sheet&&includesDefinition(e.assetRef?.range,resolved.range)));
        const belongs=resolved?Boolean(canonical&&frozen&&includesDefinition(b,frozen)):registered?.provenance?.some((p:any)=>p.taskId===taskId&&p.fileId===source.fileId)||b?.assetRef?.taskId===taskId&&b?.assetRef?.fileId===source.fileId;
        return b&&belongs&&b.objectId===selection.targetObjectId&&b.sourceEntity===source.sheet&&b.sourceKey===source.sourceKey&&b.mappings.length===source.mappings.length&&source.mappings.every(m=>b.mappings.some((v:any)=>v.propertyId===m.targetPropertyId&&v.sourceField===m.sourceField));
      };
      if(!bindings.every((b:any)=>selection.sources.some(source=>matches(b,source)))||!selection.sources.every(source=>bindings.some((b:any)=>matches(b,source))))throw Error('关联字段绑定读回不一致。');
    }else if(receipt.mode==='link-existing')throw Error('采纳模式读回不一致。');
    const expectedKind = definition ? Array.isArray(definition.properties) ? 'object' : text(definition.from) && text(definition.to) ? 'relation' : 'semantic' : undefined;
    if (definition && (receipt.kind !== expectedKind || receipt.id !== definition.id)) throw Error('采纳定义对应关系读回不一致。');
    const entries = receipt.kind === 'object' ? snapshot.model.working.objects : receipt.kind === 'relation' ? snapshot.model.working.relations : snapshot.model.semantics.items;
    const saved = entries.find((entry: { id: string }) => entry.id === receipt.id);
    if (!saved || definition && !includesDefinition(receipt.kind === 'semantic' ? saved.draft : saved, definition)) throw Error('采纳内容读回不一致。');
  }
  return value as RecognitionAdoptionResult;
}

export function createHttpRecognitionService(options: { fetch?: typeof globalThis.fetch; baseUrl?: string } = {}): RecognitionService {
  const fetcher = options.fetch ?? globalThis.fetch, base = options.baseUrl ?? '/metaontoos-platform/ontology-api/recognition/tasks';
  const path = (id: string) => { if (!sourceId(id)) throw Error('识别任务标识无效。'); return '/' + encodeURIComponent(id); };
  async function request(url: string, method: string, body?: unknown, signal?: AbortSignal): Promise<any> {
    signal?.throwIfAborted();
    const response = await fetcher(base + url, { method, credentials: 'same-origin', cache: 'no-store', signal,
      headers: { Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    let value;
    try { value = await response.json(); } catch { value = null; }
    signal?.throwIfAborted();
    if (!response.ok) throw Object.assign(Error(record(value) && text(value.message) ? value.message : `识别服务暂不可用（${response.status}），请重试。输入仍保留。`), { status: response.status, code: value?.code });
    return value;
  }
  return {
    async list(signal) { const value = await request('', 'GET', undefined, signal); if (!Array.isArray(value)) fail('任务列表'); return value.map(task); },
    async create(input, signal) { return task(await request('', 'POST', input, signal)); },
    async removeFile(id, fileId, revision, signal) { if (!sourceId(fileId)) throw Error('识别文件标识无效。'); return task(await request(path(id) + '/files/' + encodeURIComponent(fileId) + '/remove', 'POST', { revision }, signal)); },
    async buildIndex(id, input, signal) { return task(await request(path(id) + '/indexes', 'POST', input, signal)); },
    async suggestIndex(id, input, signal) {
      const value = await request(path(id) + '/index-suggestions', 'POST', input, signal);
      if (!Array.isArray(value) || value.length > 8 || !value.every(item => record(item) && text(item.fromField) && text(item.toField)
        && integer(item.matched) && typeof item.coverage === 'number' && item.coverage >= 0 && item.coverage <= 1
        && integer(item.duplicateToKeys) && typeof item.score === 'number' && Number.isFinite(item.score))) fail('索引字段建议');
      return value;
    },
    async get(id, signal) { const value = task(await request(path(id), 'GET', undefined, signal)); if (value.id !== id) throw Object.assign(Error('识别任务读回不一致。'),{retryable:false}); return value; },
    async saveDraft(id,input,signal) { return task(await request(path(id)+'/draft','POST',input,signal)); },
    async prepare(id, input, signal) { return task(await request(path(id) + '/prepare', 'POST', input, signal)); },
    async analyze(id, input, signal) { return task(await request(path(id) + '/start', 'POST', input, signal)); },
    async submitCandidates(id, input, signal) { return task(await request(path(id) + '/candidates', 'POST', input, signal)); },
    async cancel(id, revision, signal) { return task(await request(path(id) + '/cancel', 'POST', { revision }, signal)); },
    async adopt(id, input, signal) { return adoption(await request(path(id) + '/adopt', 'POST', input, signal), id, input); },
  };
}
