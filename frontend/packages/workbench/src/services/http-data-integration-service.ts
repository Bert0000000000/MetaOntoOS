import type {DataColumn, DataRowPage} from '../contracts/data.ts';
import type {DataBackfill, DataBackfillList, DataBackfillPartition, DataConnectorCapability, DataConnectorOperation, DataContractChange, DataContractColumn, DataContractComparison, DataDataset, DataDatasetContract, DataDatasetDetail, DataDatasetInput, DataDatasetPartition, DataDatasetPartitionList, DataDatasetPartitioning, DataEventAggregate, DataEventDetail, DataEventExport, DataEventList, DataEventListItem, DataEventQuery, DataEventStatus, DataEventType, DataFileImportResult, DataMetadataApplyResult, DataMetadataChange, DataMetadataLogItem, DataMetadataLogList, DataMetadataProjectionItem, DataMetadataProjectionList, DataMetadataProposalDetail, DataMetadataProposalList, DataMetadataRebuildResult, DataMetadataReplayResult, DataMetadataSummary, DataHttpConfig, DataHttpField, DataHttpSource, DataHttpSourceInput, DataIncrementalConfig, DataIntegrationRun, DataIntegrationRunListItem, DataIntegrationService, DataPostgresCheck, DataPostgresColumn, DataPostgresConfig, DataPostgresDiscovery, DataPostgresSelection, DataPostgresSource, DataPostgresSourceInput, DataPostgresSourceList, DataPostgresTable, DataQualityCheck, DataQualityCheckResult, DataQualityCheckSummary, DataQualityComparison, DataQualityIssue, DataQualityRule, DataQualityRuleResult, DataSchedule, DataScheduleCancelResult, DataScheduleDispatch, DataScheduleDispatchList, DataScheduleDispatchState, DataScheduleList, DataSloCheck, DataSloComparison, DataSloConfig, DataSloEvaluation, DataSloEvaluationList, DataSloEvaluationResult, DataSloEvaluationSummary, DataSourceCheck, DataSourceInspection, DataSourceList, DataSourceOperation, DataSourceOperationInputField, DataSourceOperationInvokeResult, DataSourceOperationReceipt, DataSourceOperationReceiptList, DataSourceOperationReconcileResult, DataSourceOperationSummary, DataSourceOperationValue, DataRunEvidence} from '../contracts/data-integration.ts';

const record = (v: unknown): v is Record<string, unknown> => Boolean(v && typeof v === 'object' && !Array.isArray(v));
const text = (v: unknown): v is string => typeof v === 'string';
const count = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const uuid = (v: unknown): v is string => text(v) && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const datasetId = (v: unknown): v is string => text(v) && /^[0-9a-f]{64}$/.test(v);
const date = (v: unknown) => text(v) && Number.isFinite(Date.parse(v));
const status = (v: unknown) => v === 'active' || v === 'disabled';
const mode = (v: unknown) => v === 'copy' || v === 'live';
const pointer = (v: unknown) => text(v) && v.length <= 1024 && !/[\u0000-\u001f\u007f]/.test(v) && (v === '' || v.startsWith('/')) && !/~(?![01])/.test(v);
const invalid = () => Object.assign(new Error('数据集成服务返回的内容无效或与请求不一致，请重新读取。'), {code:'INVALID_DATA_INTEGRATION_RESPONSE'});
const badInput = () => new Error('数据集成请求参数无效，请核对配置、字段与修订。');
const keys = (v: Record<string, unknown>, allowed: string[]) => Object.keys(v).every(key => allowed.includes(key));
function fields(v: unknown): v is DataHttpField[] {
  return Array.isArray(v) && v.length <= 50 && new Set(v.map(f => record(f) ? f.name : null)).size === v.length
    && v.every(f => record(f) && keys(f,['name','path']) && text(f.name) && Boolean(f.name.trim()) && f.name.length <= 120 && pointer(f.path));
}
function config(v: unknown): v is DataHttpConfig {
  if (!record(v) || !keys(v,['url','method','query','body','auth','recordsPath','keyPath','pagination']) || !text(v.url) || !['GET','POST'].includes(String(v.method))
    || !Object.hasOwn(v,'body') || v.method==='GET'&&v.body!==null || !record(v.query) || !Object.values(v.query).every(text) || !pointer(v.recordsPath) || !pointer(v.keyPath) || !record(v.auth) || !record(v.pagination)) return false;
  try { const url = new URL(v.url); if (!['http:','https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) return false; JSON.stringify(v.body); } catch { return false; }
  const a=v.auth,p=v.pagination;
  if (!(a.kind === 'none' && keys(a,['kind']) || ['bearer','header'].includes(String(a.kind)) && text(a.credentialRef) && Boolean(a.credentialRef) && keys(a,a.kind === 'header' ? ['kind','credentialRef','headerName'] : ['kind','credentialRef']) && (a.kind !== 'header' || text(a.headerName) && /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(a.headerName)))) return false;
  return p.kind === 'none' && keys(p,['kind']) || ['page','offset','cursor'].includes(String(p.kind)) && text(p.parameter) && Boolean(p.parameter) && text(p.sizeParameter) && Boolean(p.sizeParameter)
    && p.parameter !== p.sizeParameter && count(p.size) && p.size >= 1 && p.size <= 100
    && (p.kind === 'cursor' ? pointer(p.nextCursorPath) && keys(p,['kind','parameter','sizeParameter','size','nextCursorPath']) : count(p.start) && (p.kind !== 'offset' || p.start === 0) && (p.kind !== 'page' || p.start <= 1) && keys(p,['kind','parameter','sizeParameter','size','start']));
}
function sourceInput(v: unknown): v is DataHttpSourceInput {
  return record(v) && text(v.name) && Boolean(v.name.trim()) && v.name.trim().length <= 120 && text(v.description) && v.description.length <= 2000 && status(v.status) && config(v.config)
    && (v.operations === undefined || sourceOperations(v.operations));
}
function check(v: unknown): v is DataSourceCheck {
  return record(v) && count(v.revision) && (v.credentialVersion === null || count(v.credentialVersion)) && date(v.checkedAt) && fields(v.fields) && count(v.sampleCount) && v.sampleCount <= 20;
}
const operationIdPattern=/^op_[a-z0-9]{4,32}$/,operationInputKey=/^[A-Za-z][A-Za-z0-9_]{0,63}$/;
function operationPath(v:unknown):v is string {
  if(!text(v)||v.length<1||v.length>512||!v.startsWith('/')||/[\u0000-\u001f\u007f\\?#\s%]/.test(v))return false;
  const segments=v.split('/').slice(1);
  return segments.every((segment,index)=>segment===''?index===segments.length-1:/^[A-Za-z0-9\-._~]+$/.test(segment)&&segment!=='.'&&segment!=='..');
}
function operationField(v:unknown):v is DataSourceOperationInputField {
  if(!record(v)||!keys(v,['type','required','enum','maxLength','description'])||!['string','number','boolean'].includes(String(v.type)))return false;
  if(v.required!==undefined&&typeof v.required!=='boolean')return false;
  if(v.maxLength!==undefined&&(v.type!=='string'||!count(v.maxLength)||v.maxLength<1||v.maxLength>1024))return false;
  if(v.description!==undefined&&(!text(v.description)||v.description.length>200))return false;
  if(v.enum!==undefined){
    if(!Array.isArray(v.enum)||v.enum.length<1||v.enum.length>20)return false;
    const seen=new Set<string>();
    for(const item of v.enum){if(typeof item!==String(v.type)||typeof item==='number'&&!Number.isFinite(item)||seen.has(String(item)))return false;seen.add(String(item));}
  }
  return true;
}
function operationInputSchema(v:unknown):boolean {
  return record(v)&&Object.keys(v).length<=20&&Object.keys(v).every(key=>operationInputKey.test(key)&&operationField(v[key]));
}
function sourceOperation(v:unknown):v is DataSourceOperation {
  return record(v)&&keys(v,['id','name','method','path','input','idempotency','maxResponseBytes','description'])
    &&text(v.id)&&operationIdPattern.test(v.id)&&text(v.name)&&Boolean(v.name.trim())&&v.name.trim().length<=120
    &&['GET','POST'].includes(String(v.method))&&operationPath(v.path)&&['requestId','none'].includes(String(v.idempotency))
    &&(v.input===undefined||operationInputSchema(v.input))
    &&(v.maxResponseBytes===undefined||count(v.maxResponseBytes)&&v.maxResponseBytes>=1024&&v.maxResponseBytes<=262144)
    &&(v.description===undefined||text(v.description)&&v.description.length<=500);
}
function sourceOperations(v:unknown):v is DataSourceOperation[] {
  return Array.isArray(v)&&v.length<=20&&v.every(sourceOperation)&&new Set(v.map(item=>item.id)).size===v.length;
}
function operationSummary(v:unknown):v is DataSourceOperationSummary {
  return record(v)&&keys(v,['operations','receipts','unknownReceipts','lastReceiptAt','receiptsEvicted'])
    &&count(v.operations)&&v.operations<=20&&count(v.receipts)&&v.receipts<=20&&count(v.unknownReceipts)&&v.unknownReceipts<=v.receipts
    &&(v.lastReceiptAt===null||date(v.lastReceiptAt))&&count(v.receiptsEvicted);
}
const operationStatuses=['succeeded','failed','unknown'],operationPreviews=['json','text','empty'],operationCodes=/^[A-Z][A-Z0-9_]{0,79}$/;
function operationReceipt(v:unknown):v is DataSourceOperationReceipt {
  return record(v)&&keys(v,['operationId','requestId','inputDigest','status','code','message','statusCode','responseBytes','responseDigest','responseTruncated','previewType','preview','idempotencyHeader','startedAt','finishedAt','sourceRevision','reconciledAt'])
    &&text(v.operationId)&&operationIdPattern.test(v.operationId)&&uuid(v.requestId)&&text(v.inputDigest)&&/^[a-f0-9]{64}$/.test(v.inputDigest)
    &&operationStatuses.includes(String(v.status))&&text(v.code)&&operationCodes.test(v.code)&&text(v.message)&&v.message.length<=500
    &&(v.statusCode===null||count(v.statusCode)&&v.statusCode<=999)&&count(v.responseBytes)
    &&text(v.responseDigest)&&/^[a-f0-9]{64}$/.test(v.responseDigest)&&typeof v.responseTruncated==='boolean'
    &&operationPreviews.includes(String(v.previewType))&&text(v.preview)&&v.preview.length<=32768
    &&typeof v.idempotencyHeader==='boolean'&&date(v.startedAt)&&date(v.finishedAt)&&count(v.sourceRevision)
    &&(v.reconciledAt===undefined||date(v.reconciledAt));
}
function operationReceiptList(v:unknown):v is DataSourceOperationReceiptList {
  return record(v)&&text(v.operationId)&&operationIdPattern.test(v.operationId)&&Array.isArray(v.items)&&v.items.every(item=>operationReceipt(item)&&item.operationId===v.operationId)
    &&new Set(v.items.map(item=>(item as DataSourceOperationReceipt).requestId)).size===v.items.length
    &&count(v.page)&&v.page>=1&&count(v.pageSize)&&v.pageSize>=1&&v.pageSize<=20&&count(v.total)&&v.total<=20&&count(v.evicted)&&v.items.length<=v.pageSize;
}
function operationInvokeResult(v:unknown):v is DataSourceOperationInvokeResult {
  return record(v)&&keys(v,['receipt','replayed','sourceRevision','evicted'])&&operationReceipt(v.receipt)&&typeof v.replayed==='boolean'&&count(v.sourceRevision)&&typeof v.evicted==='boolean';
}
function operationReconcileResult(v:unknown):v is DataSourceOperationReconcileResult {
  return record(v)&&keys(v,['receipt','reconciled','reason','message'])&&operationReceipt(v.receipt)&&typeof v.reconciled==='boolean'
    &&['ALREADY_FINAL','UPSTREAM_RECONCILE_UNAVAILABLE'].includes(String(v.reason))&&text(v.message)&&v.message.length<=500;
}
function operationInputValues(v:unknown):boolean {
  return record(v)&&Object.keys(v).length<=20&&Object.keys(v).every(key=>operationInputKey.test(key)&&(typeof v[key]==='string'||typeof v[key]==='boolean'||typeof v[key]==='number'&&Number.isFinite(v[key])));
}
function source(v: unknown): v is DataHttpSource {
  return sourceInput(v) && record(v) && uuid(v.id) && count(v.revision) && date(v.createdAt) && date(v.updatedAt) && (v.check === null || check(v.check) && v.check.revision === v.revision)
    && (v.operationSummary === undefined || operationSummary(v.operationSummary));
}

const connectorTypes = ['file','http-json','postgresql'];
const connectorOperations: DataConnectorOperation[] = ['spec','check','discover','read','incremental','delete','upsert','write'];
function capability(v: unknown): v is DataConnectorCapability {
  if (!record(v) || !connectorTypes.includes(String(v.type)) || !count(v.version) || v.version < 1 || !['none','configurable','keyset'].includes(String(v.pagination))) return false;
  const operations = v.operations, limits = v.limits;
  return record(operations) && keys(operations,connectorOperations) && connectorOperations.every(operation => typeof operations[operation] === 'boolean')
    && record(limits) && Object.values(limits).every(limit => typeof limit === 'number' && Number.isFinite(limit) && limit >= 0);
}

function postgresConfig(v: unknown): v is DataPostgresConfig {
  return record(v) && keys(v,['host','port','database','schema','user','auth','tls'])
    && text(v.host) && Boolean(v.host) && v.host.length <= 253 && !/[\u0000-\u001f\u007f]/.test(v.host)
    && count(v.port) && v.port >= 1 && v.port <= 65535
    && text(v.database) && Boolean(v.database) && v.database.length <= 63 && text(v.schema) && Boolean(v.schema) && v.schema.length <= 63
    && text(v.user) && Boolean(v.user) && v.user.length <= 63
    && record(v.auth) && keys(v.auth,['kind','credentialRef']) && v.auth.kind === 'password' && text(v.auth.credentialRef) && Boolean(v.auth.credentialRef) && v.auth.credentialRef.length <= 100
    && record(v.tls) && keys(v.tls,['mode']) && ['disable','require','verify-full'].includes(String(v.tls.mode));
}
function postgresSourceInput(v: unknown): v is DataPostgresSourceInput {
  return record(v) && text(v.name) && Boolean(v.name.trim()) && v.name.trim().length <= 120 && text(v.description) && v.description.length <= 2000 && status(v.status)
    && record(v.connector) && keys(v.connector,['type','version']) && v.connector.type === 'postgresql' && v.connector.version === 1 && postgresConfig(v.config);
}
function postgresColumn(v: unknown): v is DataPostgresColumn {
  return record(v) && keys(v,['name','dataType','udtName','nullable','ordinal','primaryKey','comparable'])
    && text(v.name) && Boolean(v.name) && text(v.dataType) && text(v.udtName) && typeof v.nullable === 'boolean'
    && count(v.ordinal) && typeof v.primaryKey === 'boolean' && typeof v.comparable === 'boolean';
}
function postgresTable(v: unknown): v is DataPostgresTable {
  return record(v) && keys(v,['schema','name','columns','primaryKey']) && text(v.schema) && Boolean(v.schema) && text(v.name) && Boolean(v.name)
    && Array.isArray(v.columns) && v.columns.every(postgresColumn)
    && Array.isArray(v.primaryKey) && v.primaryKey.every(key => text(key) && Boolean(key)) && new Set(v.primaryKey).size === v.primaryKey.length;
}
function postgresCheck(v: unknown): v is DataPostgresCheck {
  return record(v) && check(v) && v.connector === 'postgresql' && text(v.serverVersion) && typeof v.readOnly === 'boolean' && typeof v.canRead === 'boolean'
    && Array.isArray(v.tables) && v.tables.every(postgresTable) && capability(v.capabilities);
}
function postgresSource(v: unknown): v is DataPostgresSource {
  return postgresSourceInput(v) && record(v) && uuid(v.id) && count(v.revision) && date(v.createdAt) && date(v.updatedAt)
    && (v.check === null || postgresCheck(v.check) && v.check.revision === v.revision) && capability(v.capabilities);
}
function anySource(v: unknown): v is DataHttpSource | DataPostgresSource { return source(v) || postgresSource(v); }
function postgresSourceList(v: unknown): v is DataPostgresSourceList {
  return record(v) && Array.isArray(v.items) && v.items.every(postgresSource) && new Set(v.items.map(item => item.id)).size === v.items.length
    && typeof v.canManage === 'boolean'
    && Array.isArray(v.credentials) && v.credentials.every(c => record(c) && text(c.id) && Boolean(c.id) && text(c.name) && count(c.version))
    && Array.isArray(v.allowedTargets) && v.allowedTargets.every(t => record(t) && keys(t,['host','port']) && text(t.host) && Boolean(t.host) && count(t.port) && t.port >= 1 && t.port <= 65535);
}
function postgresDiscovery(v: unknown): v is DataPostgresDiscovery {
  return record(v) && uuid(v.sourceId) && count(v.revision) && (v.credentialVersion === null || count(v.credentialVersion)) && date(v.checkedAt)
    && text(v.serverVersion) && typeof v.readOnly === 'boolean' && typeof v.canRead === 'boolean'
    && Array.isArray(v.tables) && v.tables.every(postgresTable) && capability(v.capabilities);
}
function postgresInspection(v: unknown, id: string, revision: number): v is DataSourceInspection {
  return record(v) && check(v) && v.sourceId === id && v.revision === revision && v.connector === 'postgresql'
    && text(v.serverVersion) && typeof v.readOnly === 'boolean' && typeof v.canRead === 'boolean'
    && Array.isArray(v.tables) && v.tables.every(postgresTable)
    && Array.isArray(v.columns) && v.columns.length === 0 && Array.isArray(v.rows) && v.rows.length === 0 && v.sampleCount === 0
    && capability(v.capabilities);
}
function postgresSelection(v: unknown): v is DataPostgresSelection {
  return record(v) && keys(v,['schema','table','keyColumns','pageSize']) && text(v.schema) && Boolean(v.schema) && text(v.table) && Boolean(v.table)
    && Array.isArray(v.keyColumns) && v.keyColumns.length >= 1 && v.keyColumns.length <= 8
    && v.keyColumns.every(key => text(key) && Boolean(key)) && new Set(v.keyColumns).size === v.keyColumns.length
    && count(v.pageSize) && v.pageSize >= 1 && v.pageSize <= 500;
}
function incremental(v: unknown): v is DataIncrementalConfig {
  return record(v) && keys(v,['column','kind','initialValue','tieBreaker']) && text(v.column) && Boolean(v.column) && v.column.length <= 63
    && text(v.tieBreaker) && Boolean(v.tieBreaker) && v.tieBreaker.length <= 63
    && ['number','date','string'].includes(String(v.kind))
    && (v.kind === 'number' ? typeof v.initialValue === 'number' && Number.isFinite(v.initialValue) : text(v.initialValue) && Boolean(v.initialValue) && v.initialValue.length <= 1024)
    && (v.kind !== 'date' || (text(v.initialValue) && Number.isFinite(Date.parse(v.initialValue))));
}
const contractPolicies = ['strict','additive'];
const contractKinds = ['column-added','column-removed','column-renamed','type-changed','nullable-narrowed','nullable-widened','primary-key-changed','unique-added','unique-removed','policy-changed'];
function contractColumn(v: unknown): v is DataContractColumn {
  return record(v) && keys(v,['id','name','type','nullable','unique']) && text(v.id) && Boolean(v.id) && v.id.length <= 1024
    && text(v.name) && Boolean(v.name) && v.name.length <= 120 && text(v.type) && Boolean(v.type) && v.type.length <= 120
    && typeof v.nullable === 'boolean' && typeof v.unique === 'boolean';
}
function datasetContract(v: unknown): v is DataDatasetContract {
  return record(v) && keys(v,['version','createdAt','compatPolicy','columns','primaryKey','approvedAt','approvalReason'])
    && count(v.version) && v.version >= 1 && date(v.createdAt) && contractPolicies.includes(String(v.compatPolicy))
    && Array.isArray(v.columns) && v.columns.length <= 1000 && v.columns.every(contractColumn) && new Set(v.columns.map(column => column.id)).size === v.columns.length
    && Array.isArray(v.primaryKey) && v.primaryKey.every(key => text(key) && Boolean(key)) && new Set(v.primaryKey).size === v.primaryKey.length
    && (v.approvedAt === undefined || date(v.approvedAt))
    && (v.approvalReason === undefined || text(v.approvalReason) && v.approvalReason.length >= 1 && v.approvalReason.length <= 240 && v.approvalReason.trim() === v.approvalReason);
}
function contractChange(v: unknown): v is DataContractChange {
  return record(v) && keys(v,['kind','severity','column','from','to','message','noted'])
    && contractKinds.includes(String(v.kind)) && ['COMPATIBLE','BREAKING'].includes(String(v.severity))
    && (v.column === null || text(v.column) && Boolean(v.column)) && (v.from === undefined || text(v.from)) && (v.to === undefined || text(v.to))
    && text(v.message) && Boolean(v.message) && v.message.length <= 2000 && typeof v.noted === 'boolean';
}
function contractComparison(v: unknown): v is DataContractComparison {
  return record(v) && keys(v,['result','changes','checkedAt','contractVersion','policy','source'])
    && ['UNCHANGED','COMPATIBLE','BREAKING'].includes(String(v.result))
    && Array.isArray(v.changes) && v.changes.length <= 1000 && v.changes.every(contractChange)
    && date(v.checkedAt) && count(v.contractVersion) && v.contractVersion >= 1
    && contractPolicies.includes(String(v.policy)) && ['create','save','sync'].includes(String(v.source));
}
function contractRequest(v: unknown): boolean {
  return record(v) && keys(v,['compatPolicy']) && (v.compatPolicy === undefined || contractPolicies.includes(String(v.compatPolicy)));
}
/** Request-only control keys; the structural baseline is always derived by the server. */
function contractControl(v: Record<string, unknown>): boolean {
  if (v.contract !== undefined && !contractRequest(v.contract)) return false;
  if (v.acknowledgeBreakingContract !== undefined && typeof v.acknowledgeBreakingContract !== 'boolean') return false;
  if (v.contractApprovalReason !== undefined && (!text(v.contractApprovalReason) || !v.contractApprovalReason.trim() || v.contractApprovalReason.trim() !== v.contractApprovalReason || v.contractApprovalReason.length > 240)) return false;
  if (v.acknowledgeBreakingContract === true && v.contractApprovalReason === undefined) return false;
  if (v.contractApprovalReason !== undefined && v.acknowledgeBreakingContract !== true) return false;
  return true;
}
const qualityRuleTypes=['missing','duplicate','format','range','unique','reference'];
const qualitySeverities=['error','warning'];
const qualityPolicies=['off','warn','block'];
const qualityRuleId=/^rule_[a-z0-9]{4,32}$/;
const sha256=/^[a-f0-9]{64}$/;
function qualityColumnIds(v: unknown): v is string[] {
  return Array.isArray(v)&&v.length>=1&&v.length<=8&&v.every(id=>text(id)&&Boolean(id)&&id.length<=1024)&&new Set(v).size===v.length;
}
function qualityRuleParams(v: unknown,type: string,columnCount: number): boolean {
  if(!record(v))return false;
  if(type==='missing'||type==='duplicate'||type==='unique')return keys(v,[]);
  if(type==='reference')return keys(v,['datasetId','columnIds'])&&datasetId(v.datasetId)&&qualityColumnIds(v.columnIds)&&v.columnIds.length===columnCount;
  if(type==='format'){
    if(!keys(v,['kind','pattern']))return false;
    if(v.kind==='regex')return text(v.pattern)&&v.pattern.length>=1&&v.pattern.length<=200&&!/[\u0000-\u001f\u007f]/.test(v.pattern);
    return (v.kind==='date'||v.kind==='number')&&v.pattern===undefined;
  }
  if(!keys(v,['kind','min','max','from','to']))return false;
  if(v.kind==='number')return (typeof v.min==='number'&&Number.isFinite(v.min)||typeof v.max==='number'&&Number.isFinite(v.max))&&(v.min===undefined||typeof v.min==='number'&&Number.isFinite(v.min))&&(v.max===undefined||typeof v.max==='number'&&Number.isFinite(v.max))&&v.from===undefined&&v.to===undefined&&(typeof v.min!=='number'||typeof v.max!=='number'||v.min<=v.max);
  if(v.kind==='date'){
    const fromOk=v.from===undefined||date(v.from),toOk=v.to===undefined||date(v.to);
    return (v.from!==undefined||v.to!==undefined)&&fromOk&&toOk&&v.min===undefined&&v.max===undefined
      &&(typeof v.from!=='string'||typeof v.to!=='string'||Date.parse(v.from)<=Date.parse(v.to));
  }
  return false;
}
function qualityRule(v: unknown): v is DataQualityRule {
  return record(v)&&keys(v,['id','name','type','columnIds','severity','enabled','params'])
    &&text(v.id)&&qualityRuleId.test(v.id)&&text(v.name)&&Boolean(v.name.trim())&&v.name.length<=120&&v.name===v.name.trim()
    &&qualityRuleTypes.includes(String(v.type))&&qualitySeverities.includes(String(v.severity))&&typeof v.enabled==='boolean'
    &&qualityColumnIds(v.columnIds)&&qualityRuleParams(v.params,String(v.type),v.columnIds.length);
}
function qualityRules(v: unknown): v is DataQualityRule[] {
  return Array.isArray(v)&&v.length<=50&&v.every(qualityRule)&&new Set(v.map(rule=>rule.id)).size===v.length;
}
function qualityIssue(v: unknown): v is DataQualityIssue {
  return record(v)&&keys(v,['row','columnIds','message'])&&count(v.row)&&v.row>=1
    &&qualityColumnIds(v.columnIds)&&text(v.message)&&Boolean(v.message)&&v.message.length<=160;
}
function qualityRuleResult(v: unknown): v is DataQualityRuleResult {
  return record(v)&&keys(v,['ruleId','status','checked','issueCount','issues'])
    &&text(v.ruleId)&&qualityRuleId.test(v.ruleId)&&['passed','failed','warning'].includes(String(v.status))
    &&count(v.checked)&&count(v.issueCount)&&Array.isArray(v.issues)&&v.issues.length<=100&&v.issues.length<=v.issueCount&&v.issues.every(qualityIssue);
}
function qualityComparison(v: unknown): v is DataQualityComparison {
  return record(v)&&keys(v,['resolved','remains','new','partial'])&&count(v.resolved)&&count(v.remains)&&count(v.new)&&typeof v.partial==='boolean';
}
function qualityCheck(v: unknown): v is DataQualityCheck {
  if(!record(v)||!keys(v,['status','evaluatedAt','runId','scope','rowCount','structureVersion','ruleVersion','ruleCount','issueCount','truncated','rules','comparison']))return false;
  if(!['passed','failed'].includes(String(v.status))||!date(v.evaluatedAt)||!uuid(v.runId)||v.scope!=='all-committed-rows')return false;
  if(!count(v.rowCount)||!count(v.structureVersion)||!text(v.ruleVersion)||!sha256.test(v.ruleVersion)||!count(v.ruleCount)||v.ruleCount>50||!count(v.issueCount)||typeof v.truncated!=='boolean')return false;
  if(!Array.isArray(v.rules)||v.rules.length>50||!v.rules.every(qualityRuleResult))return false;
  const issues=v.rules.reduce((total,rule)=>total+rule.issueCount,0),stored=v.rules.reduce((total,rule)=>total+rule.issues.length,0);
  if(issues!==v.issueCount||stored>v.issueCount||v.truncated!==(v.issueCount>stored))return false;
  return v.comparison===undefined||qualityComparison(v.comparison);
}
function qualitySummary(v: unknown): v is DataQualityCheckSummary {
  return record(v)&&keys(v,['status','evaluatedAt','runId','structureVersion','ruleVersion','ruleCount','issueCount','truncated','failedRules','stale'])
    &&['passed','failed'].includes(String(v.status))&&date(v.evaluatedAt)&&uuid(v.runId)
    &&count(v.structureVersion)&&text(v.ruleVersion)&&sha256.test(v.ruleVersion)&&count(v.ruleCount)&&v.ruleCount<=50
    &&count(v.issueCount)&&typeof v.truncated==='boolean'&&count(v.failedRules)&&v.failedRules<=v.ruleCount&&typeof v.stale==='boolean';
}
function qualityCheckResult(v: unknown): v is DataQualityCheckResult {
  if(!record(v)||!keys(v,['status','evaluatedAt','runId','scope','rowCount','structureVersion','ruleVersion','ruleCount','issueCount','truncated','rules','comparison','datasetRevision'])||!count(v.datasetRevision))return false;
  const {datasetRevision,...check}=v;
  return count(datasetRevision)&&qualityCheck(check);
}
const sloKinds=['freshness','volume','schema','quality'];
const sloStatuses=['pass','fail','unknown'];
const sloCode=/^[A-Z][A-Z0-9_]{0,79}$/;
const sloThreshold=(v:unknown,min:number,max:number):v is number=>count(v)&&v>=min&&v<=max;
function sloConfig(v: unknown): v is DataSloConfig {
  if(!record(v)||!keys(v,['freshness','volume','schema','quality'])||Object.keys(v).length===0)return false;
  if(v.freshness!==undefined&&(!record(v.freshness)||!keys(v.freshness,['maxAgeMinutes'])||!sloThreshold(v.freshness.maxAgeMinutes,1,525600)))return false;
  if(v.volume!==undefined&&(!record(v.volume)||!keys(v.volume,['minRowsPerRun','maxDropPercent'])
    ||!sloThreshold(v.volume.minRowsPerRun,0,1_000_000_000)||!sloThreshold(v.volume.maxDropPercent,0,100)))return false;
  if(v.schema!==undefined&&(!record(v.schema)||!keys(v.schema,['maxBreakingChanges'])||!sloThreshold(v.schema.maxBreakingChanges,0,1000)))return false;
  if(v.quality!==undefined&&(!record(v.quality)||!keys(v.quality,['maxIssueCount'])||!sloThreshold(v.quality.maxIssueCount,0,1_000_000_000)))return false;
  return true;
}
function sloCheck(v: unknown): v is DataSloCheck {
  return record(v)&&keys(v,['kind','status','code','reason','runId','observed','threshold'])
    &&sloKinds.includes(String(v.kind))&&sloStatuses.includes(String(v.status))
    &&text(v.code)&&sloCode.test(v.code)&&text(v.reason)&&Boolean(v.reason)&&v.reason.length<=240
    &&(v.runId===undefined||uuid(v.runId))
    &&(v.observed===undefined||typeof v.observed==='number'&&Number.isFinite(v.observed))
    &&(v.threshold===undefined||typeof v.threshold==='number'&&Number.isFinite(v.threshold));
}
function sloComparison(v: unknown): v is DataSloComparison {
  const kinds=(value:unknown): value is string[]=>Array.isArray(value)&&value.every(kind=>sloKinds.includes(String(kind)))&&new Set(value).size===value.length;
  return record(v)&&keys(v,['newFailures','resolved'])&&kinds(v.newFailures)&&kinds(v.resolved);
}
function sloEvaluation(v: unknown): v is DataSloEvaluation {
  if(!record(v)||!keys(v,['evaluatedAt','overall','checks','configVersion','comparison']))return false;
  if(!date(v.evaluatedAt)||!sloStatuses.includes(String(v.overall))||!text(v.configVersion)||!sha256.test(v.configVersion))return false;
  if(!Array.isArray(v.checks)||v.checks.length<1||v.checks.length>4||!v.checks.every(sloCheck)||new Set(v.checks.map(item=>item.kind)).size!==v.checks.length)return false;
  const statuses=v.checks.map(item=>item.status);
  const overall=statuses.includes('fail')?'fail':statuses.every(status=>status==='pass')?'pass':'unknown';
  return v.overall===overall&&(v.comparison===undefined||sloComparison(v.comparison));
}
function sloEvaluationResult(v: unknown): v is DataSloEvaluationResult {
  if(!record(v)||!keys(v,['evaluatedAt','overall','checks','configVersion','comparison','datasetRevision'])||!count(v.datasetRevision))return false;
  const {datasetRevision,...evaluation}=v;
  return sloEvaluation(evaluation);
}
function sloEvaluationList(v: unknown): v is DataSloEvaluationList {
  if(!record(v)||!keys(v,['latest','history'])||!Array.isArray(v.history)||v.history.length>20||!v.history.every(sloEvaluation))return false;
  if(v.latest===null)return v.history.length===0;
  return sloEvaluationResult(v.latest)&&v.history.length>0&&v.history.at(-1)!.evaluatedAt===v.latest.evaluatedAt;
}
function sloSummary(v: unknown): v is DataSloEvaluationSummary {
  return record(v)&&keys(v,['overall','evaluatedAt','stale'])&&sloStatuses.includes(String(v.overall))&&date(v.evaluatedAt)&&typeof v.stale==='boolean';
}
const partitionDay=/^\d{4}-\d{2}-\d{2}$/;
function partitioningConfig(v: unknown): v is DataDatasetPartitioning {
  return record(v) && keys(v,['columnId','unit']) && text(v.columnId) && /^column-[1-9]\d{0,2}$/.test(v.columnId) && v.unit === 'day';
}
function datasetInput(v: unknown): v is DataDatasetInput {
  return record(v) && text(v.name) && Boolean(v.name.trim()) && v.name.trim().length <= 120 && text(v.description) && v.description.length <= 2000
    && uuid(v.sourceId) && count(v.sourceRevision) && mode(v.mode) && fields(v.fields) && v.fields.length > 0 && status(v.status)
    && (v.partitioning===undefined || partitioningConfig(v.partitioning))
    && (v.schedule===undefined || schedule(v.schedule))
    && (v.postgres === undefined || postgresSelection(v.postgres)) && (v.postgres === undefined || v.mode === 'copy')
    && (v.incremental === undefined || incremental(v.incremental) && v.postgres !== undefined && v.mode === 'copy')
    && (v.qualityRules === undefined || qualityRules(v.qualityRules))
    && (v.qualityPolicy === undefined || qualityPolicies.includes(String(v.qualityPolicy)))
    && (v.slo === undefined || sloConfig(v.slo));
}
function schedule(v: unknown): v is DataSchedule {
  return record(v) && keys(v,['intervalMinutes','enabled']) && count(v.intervalMinutes) && v.intervalMinutes>=5 && v.intervalMinutes<=10080 && typeof v.enabled==='boolean';
}
function scheduleList(v: unknown): v is DataScheduleList {
  if(!record(v) || !date(v.now) || !Array.isArray(v.items))return false;
  return v.items.every(item=>record(item) && datasetId(item.datasetId) && text(item.name) && count(item.intervalMinutes)
    && item.intervalMinutes>=5 && item.intervalMinutes<=10080 && (item.lastSuccessAt===null||date(item.lastSuccessAt))
    && (item.nextDueAt===null||date(item.nextDueAt)) && typeof item.due==='boolean'
    && date(item.slot) && (item.dueAt===null||date(item.dueAt)) && uuid(item.requestId));
}
const dispatchStates:DataScheduleDispatchState[]=['pending','leased','running','succeeded','failed','cancelled'];
function scheduleDispatch(v:unknown):v is DataScheduleDispatch {
  return record(v)&&keys(v,['datasetId','datasetName','slot','requestId','state','attempt','maxAttempts','runId','errorCode','nextAttemptAt','createdAt','updatedAt'])
    &&datasetId(v.datasetId)&&text(v.datasetName)&&date(v.slot)&&uuid(v.requestId)&&dispatchStates.includes(v.state as DataScheduleDispatchState)
    &&count(v.attempt)&&count(v.maxAttempts)&&v.maxAttempts>=1&&v.maxAttempts<=10&&v.attempt<=v.maxAttempts
    &&(v.runId===null||uuid(v.runId))&&(v.errorCode===null||text(v.errorCode)&&v.errorCode.length<=80)
    &&date(v.nextAttemptAt)&&date(v.createdAt)&&date(v.updatedAt);
}
function scheduleDispatchList(v:unknown):v is DataScheduleDispatchList {
  if(!record(v)||!keys(v,['items','page','pageSize','total','worker'])||!Array.isArray(v.items)||!record(v.worker))return false;
  const worker=v.worker;
  return keys(worker,['enabled','intervalMs','concurrency','maxAttempts'])&&typeof worker.enabled==='boolean'
    &&count(worker.intervalMs)&&worker.intervalMs>=1000&&count(worker.concurrency)&&worker.concurrency>=1&&worker.concurrency<=8
    &&count(worker.maxAttempts)&&worker.maxAttempts>=1&&worker.maxAttempts<=10
    &&count(v.page)&&v.page>=1&&count(v.pageSize)&&v.pageSize>=1&&v.pageSize<=50&&count(v.total)&&v.items.length<=v.pageSize
    &&v.items.every(scheduleDispatch)&&new Set(v.items.map(item=>item.datasetId+':'+item.slot)).size===v.items.length;
}
function scheduleCancelResult(v:unknown):v is DataScheduleCancelResult {
  return record(v)&&keys(v,['cancelled','skipped','items'])&&count(v.cancelled)&&count(v.skipped)&&Array.isArray(v.items)
    &&v.items.every(scheduleDispatch)&&v.items.length===v.cancelled;
}
function dataset(v: unknown): v is DataDataset {
  if (!datasetInput(v) || !record(v)) return false;
  const value = v as Record<string, unknown>;
  const contract = value.contract, check = value.contractCheck, quality = value.qualityCheck, slo = value.slo, sloEvaluation = value.sloEvaluation;
  return datasetId(v.id) && count(v.revision) && date(v.createdAt) && date(v.updatedAt) && text(v.sourceName)
    && (v.currentRunId === null || uuid(v.currentRunId)) && (v.lastQueryRunId === null || uuid(v.lastQueryRunId))
    && (contract === undefined ? check === undefined : datasetContract(contract) && contractComparison(check) && check.contractVersion === contract.version)
    && (quality === undefined || quality === null || qualitySummary(quality))
    && (slo === undefined || sloConfig(slo))
    && (sloEvaluation === undefined || sloEvaluation === null || sloSummary(sloEvaluation))
    && (sloEvaluation === undefined || slo !== undefined);
}
function columns(v: unknown): v is DataColumn[] {
  let previous = 0; const ids = new Set();
  return Array.isArray(v) && v.every(c => {
    if (!record(c) || !text(c.id) || !c.id || ids.has(c.id) || !count(c.column) || c.column <= previous || !text(c.name) || !record(c.types) || !Object.values(c.types).every(count)) return false;
    previous=c.column;ids.add(c.id);return true;
  });
}
function rows(v: unknown, cs: DataColumn[]): boolean {
  let previous=0;
  return Array.isArray(v) && v.every(r => {
    if (!record(r) || !count(r.row) || r.row <= previous || !Array.isArray(r.values) || r.values.length !== cs.length || !r.values.every(text)) return false;
    previous=r.row;return true;
  });
}
function run(v: unknown): v is DataIntegrationRun {
  return record(v) && uuid(v.id) && datasetId(v.datasetId) && uuid(v.requestId) && count(v.revision) && ['sync','query'].includes(String(v.kind))
    && ['pending','running','succeeded','failed','cancelled','interrupted'].includes(String(v.status)) && count(v.attempt) && v.attempt >= 1 && v.attempt <= 3
    && count(v.sourceRevision) && count(v.datasetRevision) && (v.credentialVersion === null || count(v.credentialVersion)) && date(v.startedAt) && (v.finishedAt === null || date(v.finishedAt))
    && count(v.pageCount) && count(v.rowCount) && typeof v.complete === 'boolean' && (v.status !== 'succeeded' || v.complete)
    && (v.error === null || record(v.error) && text(v.error.code) && text(v.error.message)) && typeof v.canResume === 'boolean'
    && (v.incremental === undefined || record(v.incremental) && record(v.incremental.from) && (v.incremental.to === null || record(v.incremental.to))
      && count(v.incremental.rows) && (v.incremental.checkpoint === null || record(v.incremental.checkpoint)))
    && (v.drift === undefined || v.drift === null || record(v.drift) && Array.isArray(v.drift.added) && Array.isArray(v.drift.removed) && Array.isArray(v.drift.typeChanged) && typeof v.drift.blocking === 'boolean')
    && (v.contract === undefined || contractComparison(v.contract))
    && (v.partitionKey === undefined || text(v.partitionKey) && partitionDay.test(v.partitionKey));
}
const runStatuses=['pending','running','succeeded','failed','cancelled','interrupted'];
const lineageEventTypes=['START','RUNNING','COMPLETE','FAIL','ABORT','DATASET'];
function runEvidence(v:unknown):v is DataRunEvidence {
  if(!record(v)||!keys(v,['run','dataset','checkpoint','quality','slo','events','backfillId'])||!record(v.run)||!run(v.run)||!text(v.run.datasetName))return false;
  const dataset=v.dataset;
  if(!record(dataset)||!keys(dataset,['id','name','revision','status','mode','currentRunId','lastQueryRunId','rowCount','updatedAt'])
    ||!datasetId(dataset.id)||!text(dataset.name)||!count(dataset.revision)||!['active','disabled'].includes(String(dataset.status))
    ||!['copy','live'].includes(String(dataset.mode))||!(dataset.currentRunId===null||uuid(dataset.currentRunId))
    ||!(dataset.lastQueryRunId===null||uuid(dataset.lastQueryRunId))||!count(dataset.rowCount)||!date(dataset.updatedAt))return false;
  const checkpoint=v.checkpoint;
  if(!record(checkpoint)||!keys(checkpoint,['index','pageCount','rowCount','partitionKey','incrementalRows','contractResult','driftBlocking'])
    ||!count(checkpoint.index)||!count(checkpoint.pageCount)||!count(checkpoint.rowCount)
    ||!(checkpoint.partitionKey===null||text(checkpoint.partitionKey)&&partitionDay.test(checkpoint.partitionKey))
    ||!(checkpoint.incrementalRows===null||count(checkpoint.incrementalRows))
    ||!(checkpoint.contractResult===null||text(checkpoint.contractResult))
    ||!(checkpoint.driftBlocking===null||typeof checkpoint.driftBlocking==='boolean'))return false;
  if(v.quality!==null){
    const quality=v.quality;
    if(!record(quality)||!['passed','failed'].includes(String(quality.status))||!date(quality.evaluatedAt)||!uuid(quality.runId)
      ||!count(quality.structureVersion)||!text(quality.ruleVersion)||!count(quality.ruleCount)||!count(quality.issueCount)
      ||typeof quality.truncated!=='boolean'||!count(quality.failedRules)||typeof quality.stale!=='boolean')return false;
  }
  if(v.slo!==null){
    const slo=v.slo;
    if(!record(slo)||!['pass','fail','unknown'].includes(String(slo.overall))||!date(slo.evaluatedAt)||typeof slo.stale!=='boolean')return false;
  }
  if(!Array.isArray(v.events)||v.events.length>50||!v.events.every(event=>record(event)&&keys(event,['id','eventType','occurredAt','status'])
    &&uuid(event.id)&&lineageEventTypes.includes(String(event.eventType))&&date(event.occurredAt)&&['pending','delivered','failed'].includes(String(event.status))))return false;
  return v.backfillId===null||uuid(v.backfillId);
}
function partition(v: unknown): v is DataDatasetPartition {
  return record(v) && keys(v,['key','runId','rowCount','completedAt','status','latestRunId','emptyPartition','updatedAt'])
    && text(v.key) && partitionDay.test(v.key) && (v.runId===null||uuid(v.runId)) && (v.rowCount===null||count(v.rowCount))
    && (v.completedAt===null||date(v.completedAt)) && runStatuses.includes(String(v.status))
    && uuid(v.latestRunId) && typeof v.emptyPartition==='boolean' && date(v.updatedAt);
}
function partitionList(v: unknown): v is DataDatasetPartitionList {
  return record(v) && keys(v,['items','page','pageSize','total','partitioning']) && Array.isArray(v.items) && v.items.every(partition)
    && count(v.page) && v.page>=1 && count(v.pageSize) && v.pageSize>=1 && v.pageSize<=100 && count(v.total) && v.items.length<=v.pageSize
    && (v.partitioning===null||partitioningConfig(v.partitioning)) && new Set(v.items.map(item=>(item as DataDatasetPartition).key)).size===v.items.length;
}
const backfillStates=['queued','running','succeeded','failed','cancelled'];
function backfillPartition(v: unknown): v is DataBackfillPartition {
  return record(v) && keys(v,['key','status','attempt','runId','rowCount','errorCode']) && text(v.key) && partitionDay.test(v.key)
    && ['queued','running','succeeded','failed','cancelled'].includes(String(v.status)) && count(v.attempt)
    && (v.runId===null||uuid(v.runId)) && (v.rowCount===null||count(v.rowCount)) && (v.errorCode===null||text(v.errorCode)&&v.errorCode.length<=80);
}
function backfill(v: unknown): v is DataBackfill {
  if(!record(v)||!keys(v,['id','datasetId','requestId','unit','startDate','endDate','state','plan','summary','createdBy','createdAt','updatedAt','counts']))return false;
  if(!uuid(v.id)||!datasetId(v.datasetId)||!uuid(v.requestId)||v.unit!=='day'||!text(v.startDate)||!partitionDay.test(v.startDate)
    ||!text(v.endDate)||!partitionDay.test(v.endDate)||!backfillStates.includes(String(v.state))||!text(v.createdBy)||!date(v.createdAt)||!date(v.updatedAt))return false;
  if(!Array.isArray(v.plan)||v.plan.length<1||v.plan.length>31||!v.plan.every(key=>text(key)&&partitionDay.test(key))||new Set(v.plan).size!==v.plan.length)return false;
  if(!Array.isArray(v.summary)||v.summary.length!==v.plan.length||!v.summary.every(backfillPartition))return false;
  if(!record(v.counts)||!keys(v.counts,['queued','running','succeeded','failed','cancelled'])||!Object.values(v.counts).every(count))return false;
  const counted={queued:0,running:0,succeeded:0,failed:0,cancelled:0} as Record<string,number>;
  for(const item of v.summary as DataBackfillPartition[])counted[item.status]+=1;
  return Object.entries(counted).every(([key,value])=>(v.counts as Record<string,unknown>)[key]===value);
}
function backfillList(v: unknown): v is DataBackfillList {
  return record(v) && keys(v,['items','page','pageSize','total']) && Array.isArray(v.items) && v.items.every(backfill)
    && count(v.page) && v.page>=1 && count(v.pageSize) && v.pageSize>=1 && v.pageSize<=50 && count(v.total) && v.items.length<=v.pageSize
    && new Set(v.items.map(item=>(item as DataBackfill).id)).size===v.items.length;
}
function detail(v: unknown, id?: string): v is DataDatasetDetail {
  if (!record(v) || !dataset(v.dataset) || (id && v.dataset.id !== id) || !anySource(v.source) || v.dataset.sourceId !== v.source.id || !columns(v.columns)
    || !Array.isArray(v.runs) || !v.runs.every(r => run(r) && r.datasetId === (v.dataset as DataDataset).id) || new Set(v.runs.map(r=>r.id)).size !== v.runs.length || typeof v.canManage !== 'boolean') return false;
  if (v.contractHistory === undefined) return true;
  if (!Array.isArray(v.contractHistory) || v.contractHistory.length > 10 || !v.contractHistory.every(datasetContract)) return false;
  let previous = 0;
  for (const item of v.contractHistory) {
    if (item.version <= previous || item.version >= v.dataset.contract!.version) return false;
    previous = item.version;
  }
  return v.dataset.contract !== undefined;
}
function sourceList(v: unknown): v is DataSourceList {
  return record(v) && Array.isArray(v.items) && v.items.every(source) && new Set(v.items.map(i=>i.id)).size === v.items.length && typeof v.canManage === 'boolean'
    && Array.isArray(v.credentials) && v.credentials.every(c=>record(c) && text(c.id) && Boolean(c.id) && text(c.name) && count(c.version))
    && Array.isArray(v.allowedOrigins) && v.allowedOrigins.every(text);
}
const sourceKeys=['name','description','status','config','operations'];
const postgresSourceKeys=['name','description','status','config','connector'];
const datasetKeys=['name','description','sourceId','sourceRevision','mode','fields','status','schedule','postgres','incremental','partitioning','qualityRules','qualityPolicy','slo'];
const datasetControlKeys=['contract','acknowledgeBreakingContract','contractApprovalReason'];
function same(a:unknown,b:unknown):boolean {
  if(a===b)return true;
  if(Array.isArray(a)&&Array.isArray(b))return a.length===b.length&&a.every((v,i)=>same(v,b[i]));
  if(record(a)&&record(b))return Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&same(a[k],b[k]));
  return false;
}
function matches(value: Record<string, unknown>, input: Record<string, unknown>, names: string[]) { return names.every(k=>same(value[k],input[k])); }
function identity(id: string, type:'source'|'dataset'|'run') { if (!(type === 'dataset' ? datasetId(id) : uuid(id))) throw badInput(); return '/'+(type === 'source' ? 'sources' : type === 'dataset' ? 'datasets' : 'runs')+'/'+id; }
function revisionInput(v: unknown, allowed=['revision']): asserts v is {revision:number} { if (!record(v) || !keys(v,allowed) || !count(v.revision)) throw badInput(); }

async function boundedJson(response: Response, signal?: AbortSignal): Promise<unknown> {
  const tooLarge=()=>Object.assign(new Error('数据集成响应过大，请缩小读取范围。'),{code:'DATA_RESPONSE_TOO_LARGE'});
  if (Number(response.headers.get('Content-Length')) > 2*1024*1024) { await response.body?.cancel(); throw tooLarge(); }
  if (!response.body) return null;
  const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true}); let length=0,body='';
  const cancel=()=>{void reader.cancel().catch(()=>{});};signal?.addEventListener('abort',cancel,{once:true});
  try { while(true) { signal?.throwIfAborted();const result=await reader.read();signal?.throwIfAborted();if(result.done)break;length+=result.value.byteLength;if(length>2*1024*1024){await reader.cancel();throw tooLarge();}body+=decoder.decode(result.value,{stream:true}); }body+=decoder.decode();try{return JSON.parse(body);}catch{return null;} }
  finally {signal?.removeEventListener('abort',cancel);reader.releaseLock();}
}

const eventTypes=['START','RUNNING','COMPLETE','FAIL','ABORT','DATASET'],eventStatuses=['pending','delivered','failed'],eventAggregates=['run','dataset','backfill'];
const eventCursor=(v:unknown)=>v===null||text(v)&&/^[A-Za-z0-9_-]{1,200}$/.test(v);
function eventFields(v:Record<string,unknown>):boolean {
  return uuid(v.id)&&eventTypes.includes(String(v.eventType))&&date(v.occurredAt)&&eventAggregates.includes(String(v.aggregateKind))
    &&text(v.aggregateId)&&v.aggregateId.length>=1&&v.aggregateId.length<=200&&eventStatuses.includes(String(v.status))
    &&count(v.attempts)&&count(v.replays)&&v.replays<=3;
}
function eventListItem(v:unknown):v is DataEventListItem {
  return record(v)&&keys(v,['id','eventType','occurredAt','aggregateKind','aggregateId','status','attempts','replays'])&&eventFields(v);
}
function eventList(v:unknown):v is DataEventList {
  return record(v)&&keys(v,['items','nextCursor','relay'])&&Array.isArray(v.items)&&v.items.every(eventListItem)&&eventCursor(v.nextCursor)
    &&record(v.relay)&&keys(v.relay,['enabled','intervalMs','maxAttempts','sinkConfigured'])
    &&typeof v.relay.enabled==='boolean'&&count(v.relay.intervalMs)&&count(v.relay.maxAttempts)&&typeof v.relay.sinkConfigured==='boolean';
}
function eventDetail(v:unknown):v is DataEventDetail {
  if(!record(v)||!keys(v,['id','eventType','occurredAt','aggregateKind','aggregateId','status','attempts','replays','lastError','availableAt','deliveredAt','lastReplayedAt','createdAt','payload'])||!eventFields(v))return false;
  return (v.lastError===null||text(v.lastError)&&v.lastError.length<=240)&&date(v.availableAt)&&date(v.createdAt)
    &&(v.deliveredAt===null||date(v.deliveredAt))&&(v.lastReplayedAt===null||date(v.lastReplayedAt))&&record(v.payload);
}
function eventExport(v:unknown):v is DataEventExport {
  return record(v)&&keys(v,['events','nextCursor'])&&Array.isArray(v.events)&&v.events.every(record)&&eventCursor(v.nextCursor);
}
const digestPattern=/^[a-f0-9]{64}$/,metadataStatuses=['draft','submitted','approved','rejected','applied'] as const,metadataKinds=['dataset'] as const;
function metadataSummary(v:unknown):v is DataMetadataSummary {
  return record(v)&&keys(v,['name','description','contractVersion','contractPolicy','partitioning','qualityRuleCount','qualityPolicy','slo','schemaColumns'])
    &&text(v.name)&&text(v.description)&&(v.contractVersion===null||count(v.contractVersion))
    &&(v.contractPolicy===null||['strict','additive'].includes(String(v.contractPolicy)))
    &&(v.partitioning===null||text(v.partitioning))&&count(v.qualityRuleCount)
    &&['off','warn','block'].includes(String(v.qualityPolicy))&&typeof v.slo==='boolean'&&(v.schemaColumns===null||count(v.schemaColumns));
}
function metadataChangeShape(v:unknown):v is DataMetadataChange {
  return record(v)&&Object.keys(v).length>0&&keys(v,['name','description','contract','partitioning','qualityRules','qualityPolicy','slo'])
    &&(v.name===undefined||text(v.name)&&v.name.trim().length>0&&v.name.length<=120)
    &&(v.description===undefined||text(v.description)&&v.description.length<=2000)
    &&(v.contract===undefined||record(v.contract)&&keys(v.contract,['compatPolicy'])&&(v.contract.compatPolicy===undefined||['strict','additive'].includes(String(v.contract.compatPolicy))))
    &&(v.partitioning===undefined||record(v.partitioning)&&keys(v.partitioning,['columnId','unit'])&&text(v.partitioning.columnId)&&v.partitioning.unit==='day')
    &&(v.qualityRules===undefined||Array.isArray(v.qualityRules)&&v.qualityRules.length<=50&&v.qualityRules.every(record))
    &&(v.qualityPolicy===undefined||['off','warn','block'].includes(String(v.qualityPolicy)))
    &&(v.slo===undefined||record(v.slo));
}
function metadataProposal(v:unknown):boolean {
  return record(v)&&keys(v,['id','targetKind','targetId','baseRevision','digest','status','proposedBy','proposedAt','reviewedBy','reviewedAt','rejectionReason','appliedRevision','createdAt','updatedAt'])
    &&uuid(v.id)&&metadataKinds.includes(v.targetKind as never)&&datasetId(v.targetId)&&count(v.baseRevision)
    &&text(v.digest)&&digestPattern.test(v.digest)&&metadataStatuses.includes(v.status as never)
    &&text(v.proposedBy)&&date(v.proposedAt)&&(v.reviewedBy===null||text(v.reviewedBy))&&(v.reviewedAt===null||date(v.reviewedAt))
    &&(v.rejectionReason===null||text(v.rejectionReason))&&(v.appliedRevision===null||count(v.appliedRevision))&&date(v.createdAt)&&date(v.updatedAt);
}
function metadataProposalDetail(v:unknown):v is DataMetadataProposalDetail {return metadataProposal(v)&&record(v)&&(v as Record<string,unknown>).change!==undefined&&metadataChangeShape((v as Record<string,unknown>).change);}
function metadataProposalList(v:unknown):v is DataMetadataProposalList {
  return record(v)&&keys(v,['items','nextCursor'])&&Array.isArray(v.items)&&v.items.every(metadataProposal)&&(v.nextCursor===null||text(v.nextCursor)&&/^[A-Za-z0-9_-]{1,200}$/.test(v.nextCursor));
}
function metadataLogItem(v:unknown):v is DataMetadataLogItem {
  return record(v)&&keys(v,['id','proposalId','targetKind','targetId','version','changeKind','beforeDigest','afterDigest','actorId','at'])
    &&uuid(v.id)&&(v.proposalId===null||uuid(v.proposalId))&&metadataKinds.includes(v.targetKind as never)&&datasetId(v.targetId)
    &&count(v.version)&&v.version>=1&&['direct-save','proposal-apply'].includes(String(v.changeKind))
    &&text(v.beforeDigest)&&digestPattern.test(v.beforeDigest)&&text(v.afterDigest)&&digestPattern.test(v.afterDigest)&&text(v.actorId)&&date(v.at);
}
function metadataLogList(v:unknown):v is DataMetadataLogList {
  return record(v)&&keys(v,['items','nextCursor'])&&Array.isArray(v.items)&&v.items.every(metadataLogItem)&&(v.nextCursor===null||text(v.nextCursor)&&/^[A-Za-z0-9_-]{1,200}$/.test(v.nextCursor));
}
function metadataProjectionItem(v:unknown):v is DataMetadataProjectionItem {
  return record(v)&&keys(v,['targetKind','targetId','version','digest','summary','updatedAt'])&&metadataKinds.includes(v.targetKind as never)&&datasetId(v.targetId)
    &&count(v.version)&&text(v.digest)&&digestPattern.test(v.digest)&&metadataSummary(v.summary)&&date(v.updatedAt);
}
function metadataProjectionList(v:unknown):v is DataMetadataProjectionList {
  return record(v)&&keys(v,['items','nextCursor','total'])&&Array.isArray(v.items)&&v.items.every(metadataProjectionItem)&&v.nextCursor===null&&count(v.total);
}
function metadataRebuild(v:unknown):v is DataMetadataRebuildResult {
  return record(v)&&keys(v,['targets','checksum','dryRun','rebuilt','consistent'])&&count(v.targets)&&text(v.checksum)&&digestPattern.test(v.checksum)&&typeof v.dryRun==='boolean'&&count(v.rebuilt)&&typeof v.consistent==='boolean';
}
function metadataReplay(v:unknown):v is DataMetadataReplayResult {
  return record(v)&&keys(v,['logId','replay','eventId'])&&uuid(v.logId)&&count(v.replay)&&v.replay>=1&&v.replay<=3&&uuid(v.eventId);
}
function metadataQuery(query:unknown,kind:'proposals'|'log'|'projects',max:number):string {
  if(query===undefined)return '';
  if(!record(query))throw badInput();
  const allowed=kind==='proposals'?['limit','cursor','targetKind','targetId','status']:kind==='log'?['limit','cursor','targetKind','targetId']:['limit','targetKind','targetId'];
  if(!keys(query,allowed))throw badInput();
  const params=new URLSearchParams();
  for(const [key,value]of Object.entries(query)){
    if(value===undefined)continue;
    if(key==='limit'&&(!count(value)||Number(value)<1||Number(value)>max))throw badInput();
    if(key==='cursor'&&(!text(value)||!/^[A-Za-z0-9_-]{1,200}$/.test(value)))throw badInput();
    if(key==='targetKind'&&value!=='dataset')throw badInput();
    if(key==='targetId'&&!datasetId(value))throw badInput();
    if(key==='status'&&!metadataStatuses.includes(value as never))throw badInput();
    params.set(key,String(value));
  }
  if(params.has('targetKind')!==params.has('targetId'))throw badInput();
  return params.size?'?'+params.toString():'';
}

function eventQuery(query:DataEventQuery|undefined,max:number):string {
  if(query===undefined)return '';
  if(!record(query)||!keys(query as Record<string,unknown>,['limit','type','aggregateKind','status','cursor']))throw badInput();
  const {limit,type,aggregateKind,status:eventStatus,cursor}=query as DataEventQuery,params=new URLSearchParams();
  if(limit!==undefined){if(!count(limit)||limit<1||limit>max)throw badInput();params.set('limit',String(limit));}
  if(type!==undefined){if(!eventTypes.includes(type as DataEventType))throw badInput();params.set('type',type);}
  if(aggregateKind!==undefined){if(!eventAggregates.includes(aggregateKind as DataEventAggregate))throw badInput();params.set('aggregateKind',aggregateKind);}
  if(eventStatus!==undefined){if(!eventStatuses.includes(eventStatus as DataEventStatus))throw badInput();params.set('status',eventStatus);}
  if(cursor!==undefined){if(!text(cursor)||!/^[A-Za-z0-9_-]{1,200}$/.test(cursor))throw badInput();params.set('cursor',cursor);}
  return params.size?'?'+params.toString():'';
}

/** No browser cache or mock fallback: every accepted result is read from the scoped host API. */
export function createHttpDataIntegrationService(options: {fetch?: typeof globalThis.fetch; baseUrl?: string} = {}): DataIntegrationService {
  const fetcher=options.fetch ?? globalThis.fetch,base=(options.baseUrl ?? '/metaontoos-platform/data-api/integration').replace(/\/$/,'');
  if (!/^\/(?!\/)[^?#]*$/.test(base) || base.includes('\\')) throw new Error('数据集成服务必须使用同源路径。');
  async function request(path:string,method:'GET'|'POST'|'PUT',body?:unknown,signal?:AbortSignal):Promise<unknown> {
    signal?.throwIfAborted();const encoded=body === undefined ? undefined : JSON.stringify(body);
    const limit=path==='/imports'?24*1024*1024:/\/operations\/op_[a-z0-9]{4,32}\/invoke$/.test(path)?64*1024:16*1024;
    if (encoded && new TextEncoder().encode(encoded).length > limit) throw new Error('请求配置或文件过大，请缩小后再提交。');
    const response=await fetcher(base+path,{method,credentials:'same-origin',cache:'no-store',signal,headers:{Accept:'application/json',...(encoded ? {'Content-Type':'application/json'} : {})},...(encoded ? {body:encoded} : {})});
    const value=await boundedJson(response,signal);signal?.throwIfAborted();
    if (!response.ok) throw Object.assign(new Error(record(value) && text(value.message) && value.message.length <= 1000 ? value.message : `数据集成请求失败（${response.status}），当前输入仍保留。`),{status:response.status,code:record(value)&&text(value.code)?value.code:'DATA_INTEGRATION_UNAVAILABLE'});
    return value;
  }
  // Metadata change governance lives at /data-api/metadata-changes, not under /integration.
  const root=base.endsWith('/integration')?base.slice(0,-'/integration'.length):base;
  async function metaRequest(path:string,method:'GET'|'POST',body?:unknown,signal?:AbortSignal):Promise<unknown> {
    signal?.throwIfAborted();const encoded=body===undefined?undefined:JSON.stringify(body);
    const limit=path==='/metadata-changes/proposals'?24*1024:16*1024;
    if(encoded&&new TextEncoder().encode(encoded).length>limit)throw new Error('元数据变更请求过大，请缩小后再提交。');
    const response=await fetcher(root+path,{method,credentials:'same-origin',cache:'no-store',signal,headers:{Accept:'application/json',...(encoded?{'Content-Type':'application/json'}:{})},...(encoded?{body:encoded}:{})});
    const value=await boundedJson(response,signal);signal?.throwIfAborted();
    if(!response.ok)throw Object.assign(new Error(record(value)&&text(value.message)&&value.message.length<=1000?value.message:`元数据变更请求失败（${response.status}），当前输入仍保留。`),{status:response.status,code:record(value)&&text(value.code)?value.code:'METADATA_CHANGE_UNAVAILABLE'});
    return value;
  }
  function proposalBody(input:unknown):void {
    if(!record(input)||!keys(input,['targetKind','targetId','baseRevision','change','status'])||input.targetKind!=='dataset'||!datasetId(input.targetId)||!count(input.baseRevision))throw badInput();
    if(input.status!==undefined&&!['draft','submitted'].includes(String(input.status)))throw badInput();
    if(!metadataChangeShape(input.change))throw badInput();
  }
  const readback=()=>Object.assign(new Error('配置保存读回不一致，无法确认结果；当前输入仍保留。'),{code:'DATA_SAVE_READBACK_MISMATCH'});
  return {
    async sources(signal) { const v=await request('/sources','GET',undefined,signal);if(!sourceList(v))throw invalid();return v; },
    async createSource(input,signal) {
      if(!sourceInput(input)||!keys(input as unknown as Record<string,unknown>,[...sourceKeys,'requestId'])||!uuid(input.requestId))throw badInput();
      const body={...input,name:input.name.trim(),config:{...input.config,url:new URL(input.config.url).href}},v=await request('/sources','POST',body,signal);if(!source(v)||!matches(v as unknown as Record<string,unknown>,body,sourceKeys))throw invalid();return v;
    },
    async saveSource(id,input,signal) {
      const path=identity(id,'source');revisionInput(input,[...sourceKeys,'revision']);if(!sourceInput(input))throw badInput();
      const body={...input,name:input.name.trim(),config:{...input.config,url:new URL(input.config.url).href}},v=await request(path,'PUT',body,signal);if(!source(v)||v.id!==id)throw invalid();if(v.revision!==input.revision+1||!matches(v as unknown as Record<string,unknown>,body,sourceKeys))throw readback();return v;
    },
    async inspectSource(id,input,signal) {
      const path=identity(id,'source');revisionInput(input);const v=await request(path+'/inspect','POST',input,signal);
      if(!record(v)||!check(v)||v.sourceId!==id||v.revision!==input.revision||!columns(v.columns)||!rows(v.rows,v.columns)||!Array.isArray(v.rows)||v.rows.length!==v.sampleCount)throw invalid();return v as unknown as DataSourceInspection;
    },
    async invokeSourceOperation(id,operationId,input,signal) {
      if(!uuid(id)||!operationIdPattern.test(operationId))throw badInput();
      if(!record(input)||!keys(input,['revision','requestId','input'])||!count(input.revision)||!uuid(input.requestId)||(input.input!==undefined&&!operationInputValues(input.input)))throw badInput();
      const v=await request('/sources/'+id+'/operations/'+operationId+'/invoke','POST',input,signal);
      if(!operationInvokeResult(v)||v.receipt.operationId!==operationId||v.receipt.requestId!==input.requestId)throw invalid();return v;
    },
    async sourceOperationReceipts(id,operationId,query={},signal) {
      if(!uuid(id)||!operationIdPattern.test(operationId))throw badInput();
      if(!record(query)||Object.keys(query).some(key=>!['page','pageSize'].includes(key)))throw badInput();
      const page=query.page??1,pageSize=query.pageSize??20;
      if(!count(page)||page<1||page>1000000||!count(pageSize)||pageSize<1||pageSize>20)throw badInput();
      const v=await request('/sources/'+id+'/operations/'+operationId+'/receipts?page='+page+'&pageSize='+pageSize,'GET',undefined,signal);
      if(!operationReceiptList(v)||v.operationId!==operationId||v.page!==page||v.pageSize!==pageSize)throw invalid();return v;
    },
    async sourceOperationReceipt(id,operationId,requestId,signal) {
      if(!uuid(id)||!operationIdPattern.test(operationId)||!uuid(requestId))throw badInput();
      const v=await request('/sources/'+id+'/operations/'+operationId+'/receipts/'+requestId,'GET',undefined,signal);
      if(!operationReceipt(v)||v.operationId!==operationId||v.requestId!==requestId)throw invalid();return v;
    },
    async reconcileSourceOperation(id,operationId,input,signal) {
      if(!uuid(id)||!operationIdPattern.test(operationId)||!record(input)||!keys(input,['requestId'])||!uuid(input.requestId))throw badInput();
      const v=await request('/sources/'+id+'/operations/'+operationId+'/reconcile','POST',{requestId:input.requestId},signal);
      if(!operationReconcileResult(v)||v.receipt.operationId!==operationId||v.receipt.requestId!==input.requestId)throw invalid();return v;
    },
    async connectors(signal) {
      const v=await request('/connectors','GET',undefined,signal);
      if(!record(v)||!Array.isArray(v.items)||!v.items.every(capability)||new Set(v.items.map(item=>item.type)).size!==v.items.length)throw invalid();return {items:v.items};
    },
    async postgresSources(signal) {
      const v=await request('/connectors/postgresql/sources','GET',undefined,signal);if(!postgresSourceList(v))throw invalid();return v;
    },
    async specPostgresConfig(input,signal) {
      if(!record(input)||!keys(input,['config'])||!record(input.config))throw badInput();
      const v=await request('/connectors/postgresql/spec','POST',{config:input.config},signal);
      if(!record(v)||!record(v.connector)||!keys(v.connector,['type','version'])||v.connector.type!=='postgresql'||v.connector.version!==1||!postgresConfig(v.config)||!capability(v.capabilities))throw invalid();
      return {connector:{type:'postgresql',version:1},config:v.config,capabilities:v.capabilities};
    },
    async createPostgresSource(input,signal) {
      if(!postgresSourceInput(input)||!keys(input as unknown as Record<string,unknown>,[...postgresSourceKeys,'requestId'])||!uuid(input.requestId))throw badInput();
      const body={...input,name:input.name.trim(),config:{...input.config,host:input.config.host.trim()}},v=await request('/connectors/postgresql/sources','POST',body,signal);
      if(!postgresSource(v)||!matches(v as unknown as Record<string,unknown>,body,postgresSourceKeys))throw invalid();return v;
    },
    async savePostgresSource(id,input,signal) {
      if(!uuid(id))throw badInput();revisionInput(input,[...postgresSourceKeys,'revision']);if(!postgresSourceInput(input))throw badInput();
      const body={...input,name:input.name.trim(),config:{...input.config,host:input.config.host.trim()}},v=await request('/connectors/postgresql/sources/'+id,'PUT',body,signal);
      if(!postgresSource(v)||v.id!==id)throw invalid();
      if(v.revision!==input.revision+1||!matches(v as unknown as Record<string,unknown>,body,postgresSourceKeys))throw readback();return v;
    },
    async checkPostgresSource(id,input,signal) {
      if(!uuid(id))throw badInput();revisionInput(input);
      const v=await request('/connectors/postgresql/sources/'+id+'/check','POST',input,signal);
      if(!postgresInspection(v,id,input.revision))throw invalid();return v;
    },
    async discoverPostgresSource(id,input,signal) {
      if(!uuid(id))throw badInput();revisionInput(input);
      const v=await request('/connectors/postgresql/sources/'+id+'/discover','POST',input,signal);
      if(!postgresDiscovery(v)||v.sourceId!==id||v.revision!==input.revision)throw invalid();return v;
    },
    async schedules(signal) {const v=await request('/schedules','GET',undefined,signal);if(!scheduleList(v))throw invalid();return v;},
    async runSchedule(input,signal) {
      if(!record(input)||!keys(input,['datasetId','expectedDueAt'])||!datasetId(input.datasetId)||input.expectedDueAt!==undefined&&(!text(input.expectedDueAt)||!date(input.expectedDueAt)))throw badInput();
      const v=await request('/schedules/run','POST',input,signal);
      if(!run(v)||v.datasetId!==input.datasetId||v.kind!=='sync')throw invalid();return v;
    },
    async scheduleDispatches(query={},signal) {
      if(!record(query)||!keys(query,['page','pageSize','datasetId','state']))throw badInput();
      const page=query.page??1,pageSize=query.pageSize??20;
      if(!count(page)||page<1||page>1000000||!count(pageSize)||pageSize<1||pageSize>50)throw badInput();
      const scope=query.datasetId===undefined?undefined:String(query.datasetId);if(scope!==undefined&&!datasetId(scope))throw badInput();
      const state=query.state===undefined?undefined:String(query.state);if(state!==undefined&&!dispatchStates.includes(state as DataScheduleDispatchState))throw badInput();
      const v=await request('/schedules/dispatches?page='+page+'&pageSize='+pageSize+(scope?'&datasetId='+encodeURIComponent(scope):'')+(state?'&state='+encodeURIComponent(state):''),'GET',undefined,signal);
      if(!scheduleDispatchList(v)||v.page!==page||v.pageSize!==pageSize||v.items.length!==Math.min(pageSize,Math.max(0,v.total-(page-1)*pageSize)))throw invalid();
      if(scope!==undefined&&v.items.some(item=>item.datasetId!==scope))throw invalid();
      if(state!==undefined&&v.items.some(item=>item.state!==state))throw invalid();
      return v;
    },
    async cancelScheduleDispatch(datasetIdValue,input={},signal) {
      if(!datasetId(datasetIdValue)||!record(input)||!keys(input,['slot','requestId']))throw badInput();
      if(input.slot!==undefined&&(!text(input.slot)||!date(input.slot)))throw badInput();
      if(input.requestId!==undefined&&!uuid(input.requestId))throw badInput();
      const v=await request('/schedules/'+datasetIdValue+'/cancel','POST',input,signal);
      if(!scheduleCancelResult(v)||v.items.some(item=>item.datasetId!==datasetIdValue))throw invalid();return v;
    },
    async retryScheduleDispatch(input,signal) {
      if(!record(input)||!keys(input,['datasetId','slot'])||!datasetId(input.datasetId)||!text(input.slot)||!date(input.slot))throw badInput();
      const v=await request('/schedules/dispatches/retry','POST',input,signal);
      if(!scheduleDispatch(v)||v.datasetId!==input.datasetId||Date.parse(v.slot)!==Date.parse(input.slot))throw invalid();return v;
    },
    async datasets(signal) {const v=await request('/datasets','GET',undefined,signal);if(!record(v)||!Array.isArray(v.items)||!v.items.every(dataset)||typeof v.canManage!=='boolean'||new Set(v.items.map(d=>d.id)).size!==v.items.length)throw invalid();return v as unknown as {items:DataDataset[];canManage:boolean};},
    async runs(query={},signal) {
      if(!record(query)||Object.keys(query).some(k=>!['page','pageSize','datasetId','status'].includes(k)))throw badInput();
      const page=query.page??1,pageSize=query.pageSize??20;if(!count(page)||page<1||page>1000000||!count(pageSize)||pageSize<1||pageSize>50)throw badInput();
      const scope=query.datasetId===undefined?undefined:String(query.datasetId);if(scope!==undefined&&!datasetId(scope))throw badInput();
      const status=query.status===undefined?undefined:String(query.status);if(status!==undefined&&!['pending','running','succeeded','failed','cancelled','interrupted'].includes(status))throw badInput();
      const v=await request('/runs?page='+page+'&pageSize='+pageSize+(scope?'&datasetId='+encodeURIComponent(scope):'')+(status?'&status='+encodeURIComponent(status):''),'GET',undefined,signal);
      if(!record(v)||!Array.isArray(v.items)||v.page!==page||v.pageSize!==pageSize||!count(v.total)||!v.items.every(r=>run(r)&&text((r as unknown as {datasetName?:unknown}).datasetName))||new Set(v.items.map((r:any)=>r.id)).size!==v.items.length||v.items.length!==Math.min(pageSize,Math.max(0,v.total-(page-1)*pageSize)))throw invalid();
      return v as unknown as {items:DataIntegrationRunListItem[];page:number;pageSize:number;total:number};
    },
    async createDataset(input,signal) {
      if(!datasetInput(input)||!contractControl(input as unknown as Record<string,unknown>)||!keys(input as unknown as Record<string,unknown>,[...datasetKeys,...datasetControlKeys,'requestId'])||!uuid(input.requestId))throw badInput();
      const body={...input,name:input.name.trim()},v=await request('/datasets','POST',body,signal);if(!detail(v)||!matches(v.dataset as unknown as Record<string,unknown>,body,datasetKeys))throw invalid();return v;
    },
    async saveDataset(id,input,signal) {
      const path=identity(id,'dataset');revisionInput(input,[...datasetKeys,...datasetControlKeys,'revision']);if(!datasetInput(input)||!contractControl(input as unknown as Record<string,unknown>))throw badInput();const body={...input,name:input.name.trim()},v=await request(path,'PUT',body,signal);
      if(!detail(v,id))throw invalid();if(v.dataset.revision!==input.revision+1||!matches(v.dataset as unknown as Record<string,unknown>,body,datasetKeys))throw readback();return v;
    },
    async getDataset(id,signal) {const v=await request(identity(id,'dataset'),'GET',undefined,signal);if(!detail(v,id))throw invalid();return v;},
    async startRun(id,input,signal) {
      const path=identity(id,'dataset');revisionInput(input,['requestId','revision','kind','acknowledgeDrift','partitionKey']);
      if(!uuid(input.requestId)||!['sync','query'].includes(input.kind)||input.acknowledgeDrift!==undefined&&typeof input.acknowledgeDrift!=='boolean'||input.partitionKey!==undefined&&(!text(input.partitionKey)||!partitionDay.test(input.partitionKey)))throw badInput();
      const v=await request(path+'/runs','POST',input,signal);if(!run(v)||v.datasetId!==id||v.requestId!==input.requestId||v.datasetRevision!==input.revision||v.kind!==input.kind||input.partitionKey!==undefined&&v.partitionKey!==input.partitionKey)throw invalid();return v;
    },
    async getRun(id,signal) {const v=await request(identity(id,'run'),'GET',undefined,signal);if(!run(v)||v.id!==id)throw invalid();return v;},
    async runEvidence(id,signal) {
      if(!uuid(id))throw badInput();const v=await request('/runs/'+id+'/evidence','GET',undefined,signal);
      if(!runEvidence(v)||v.run.id!==id)throw invalid();return v;
    },
    async cancelRun(id,input,signal) {revisionInput(input);const v=await request(identity(id,'run')+'/cancel','POST',input,signal);if(!run(v)||v.id!==id||v.revision<input.revision)throw invalid();return v;},
    async resumeRun(id,input,signal) {revisionInput(input);const v=await request(identity(id,'run')+'/resume','POST',input,signal);if(!run(v)||v.id!==id||v.revision<input.revision)throw invalid();return v;},
    async rows(id,input={},signal) {
      const path=identity(id,'dataset');if(!record(input)||!keys(input,['runId','partition','page','pageSize'])||input.runId!==undefined&&!uuid(input.runId)
        ||input.partition!==undefined&&(!text(input.partition)||!partitionDay.test(input.partition))||input.runId!==undefined&&input.partition!==undefined
        ||input.page!==undefined&&(!count(input.page)||input.page<1||input.page>1000000)||input.pageSize!==undefined&&(!count(input.pageSize)||input.pageSize<1||input.pageSize>100))throw badInput();
      const query=new URLSearchParams();for(const [k,v] of Object.entries(input))if(v!==undefined)query.set(k,String(v));const v=await request(path+'/rows'+(query.size?'?'+query:''),'GET',undefined,signal);
      if(!record(v)||v.assetId!==id+'.t.5o6l5Y-j6K6w5b2V'||!columns(v.columns)||!rows(v.rows,v.columns)||!Array.isArray(v.rows)||!record(v.pagination)||!['original','saved-sample'].includes(String(v.scope)))throw invalid();
      const p=v.pagination;if(!count(p.page)||p.page!==(input.page??1)||!count(p.pageSize)||p.pageSize<1||p.pageSize>100||input.pageSize!==undefined&&p.pageSize!==input.pageSize||!count(p.total)||!count(p.totalPages)||p.totalPages!==Math.max(1,Math.ceil(p.total/p.pageSize))||p.page>p.totalPages||v.rows.length!==Math.min(p.pageSize,Math.max(0,p.total-(p.page-1)*p.pageSize)))throw invalid();return v as unknown as DataRowPage;
    },
    async partitions(id,query={},signal) {
      if(!datasetId(id)||!record(query)||!keys(query,['page','pageSize']))throw badInput();
      const page=query.page??1,pageSize=query.pageSize??20;
      if(!count(page)||page<1||page>1000000||!count(pageSize)||pageSize<1||pageSize>100)throw badInput();
      const v=await request('/datasets/'+id+'/partitions?page='+page+'&pageSize='+pageSize,'GET',undefined,signal);
      if(!partitionList(v)||v.page!==page||v.pageSize!==pageSize||v.items.length!==Math.min(pageSize,Math.max(0,v.total-(page-1)*pageSize)))throw invalid();return v;
    },
    async createBackfill(id,input,signal) {
      if(!datasetId(id)||!record(input)||!keys(input,['requestId','revision','startDate','endDate','unit'])||!uuid(input.requestId)||!count(input.revision)
        ||!text(input.startDate)||!partitionDay.test(input.startDate)||!text(input.endDate)||!partitionDay.test(input.endDate)||input.unit!==undefined&&input.unit!=='day')throw badInput();
      const v=await request('/datasets/'+id+'/backfills','POST',input,signal);
      if(!backfill(v)||v.datasetId!==id||v.requestId!==input.requestId||v.startDate!==input.startDate||v.endDate!==input.endDate)throw invalid();return v;
    },
    async getBackfill(id,signal) {
      if(!uuid(id))throw badInput();const v=await request('/backfills/'+id,'GET',undefined,signal);
      if(!backfill(v)||v.id!==id)throw invalid();return v;
    },
    async allBackfills(query={},signal) {
      if(!record(query)||!keys(query,['page','pageSize']))throw badInput();
      const page=query.page??1,pageSize=query.pageSize??20;
      if(!count(page)||page<1||page>1000000||!count(pageSize)||pageSize<1||pageSize>50)throw badInput();
      const v=await request('/backfills?page='+page+'&pageSize='+pageSize,'GET',undefined,signal);
      if(!backfillList(v)||v.page!==page||v.pageSize!==pageSize||v.items.length!==Math.min(pageSize,Math.max(0,v.total-(page-1)*pageSize)))throw invalid();return v;
    },
    async backfills(id,query={},signal) {
      if(!datasetId(id)||!record(query)||!keys(query,['page','pageSize']))throw badInput();
      const page=query.page??1,pageSize=query.pageSize??20;
      if(!count(page)||page<1||page>1000000||!count(pageSize)||pageSize<1||pageSize>50)throw badInput();
      const v=await request('/datasets/'+id+'/backfills?page='+page+'&pageSize='+pageSize,'GET',undefined,signal);
      if(!backfillList(v)||v.page!==page||v.pageSize!==pageSize||v.items.some(item=>item.datasetId!==id)
        ||v.items.length!==Math.min(pageSize,Math.max(0,v.total-(page-1)*pageSize)))throw invalid();return v;
    },
    async retryBackfill(id,input={},signal) {
      if(!uuid(id)||!record(input)||Object.keys(input).length)throw badInput();
      const v=await request('/backfills/'+id+'/retry','POST',{},signal);if(!backfill(v)||v.id!==id)throw invalid();return v;
    },
    async cancelBackfill(id,input={},signal) {
      if(!uuid(id)||!record(input)||Object.keys(input).length)throw badInput();
      const v=await request('/backfills/'+id+'/cancel','POST',{},signal);if(!backfill(v)||v.id!==id)throw invalid();return v;
    },
    async events(query={},signal) {
      const v=await request('/events'+eventQuery(query,100),'GET',undefined,signal);if(!eventList(v))throw invalid();return v;
    },
    async event(id,signal) {
      if(!uuid(id))throw badInput();const v=await request('/events/'+id,'GET',undefined,signal);
      if(!eventDetail(v)||v.id!==id)throw invalid();return v;
    },
    async exportEvents(query={},signal) {
      const v=await request('/events/export'+eventQuery(query,500),'GET',undefined,signal);if(!eventExport(v))throw invalid();return v;
    },
    async replayEvent(id,signal) {
      if(!uuid(id))throw badInput();const v=await request('/events/'+id+'/replay','POST',{},signal);
      if(!eventDetail(v)||v.id!==id||v.status!=='pending'||v.replays<1)throw invalid();return v;
    },
    async metadataProposals(query={},signal) {
      const v=await metaRequest('/metadata-changes/proposals'+metadataQuery(query,'proposals',100),'GET',undefined,signal);
      if(!metadataProposalList(v))throw invalid();return v;
    },
    async metadataProposal(id,signal) {
      if(!uuid(id))throw badInput();const v=await metaRequest('/metadata-changes/proposals/'+id,'GET',undefined,signal);
      if(!metadataProposalDetail(v)||v.id!==id)throw invalid();return v;
    },
    async createMetadataProposal(input,signal) {
      proposalBody(input);
      const v=await metaRequest('/metadata-changes/proposals','POST',input,signal);
      if(!metadataProposalDetail(v)||v.targetKind!==input.targetKind||v.targetId!==input.targetId||v.baseRevision!==input.baseRevision)throw invalid();return v;
    },
    async approveMetadataProposal(id,signal) {
      if(!uuid(id))throw badInput();const v=await metaRequest('/metadata-changes/proposals/'+id+'/approve','POST',{},signal);
      if(!metadataProposalDetail(v)||v.id!==id||!['approved','applied'].includes(v.status))throw invalid();return v;
    },
    async rejectMetadataProposal(id,input,signal) {
      if(!uuid(id)||!record(input)||!keys(input,['reason'])||!text(input.reason)||input.reason.trim().length<1||input.reason.trim().length>500)throw badInput();
      const v=await metaRequest('/metadata-changes/proposals/'+id+'/reject','POST',{reason:input.reason.trim()},signal);
      if(!metadataProposalDetail(v)||v.id!==id||v.status!=='rejected'||v.rejectionReason!==input.reason.trim())throw invalid();return v;
    },
    async applyMetadataProposal(id,input={},signal) {
      if(!uuid(id)||!record(input)||!keys(input,['operationId'])||(input.operationId!==undefined&&!uuid(input.operationId)))throw badInput();
      const v=await metaRequest('/metadata-changes/proposals/'+id+'/apply','POST',input,signal);
      if(!record(v)||!keys(v,['proposal','datasetRevision'])||!metadataProposalDetail(v.proposal)||v.proposal.id!==id||v.proposal.status!=='applied'||!count(v.datasetRevision)||v.proposal.appliedRevision!==v.datasetRevision)throw invalid();
      return v as unknown as DataMetadataApplyResult;
    },
    async metadataChangesLog(query={},signal) {
      const v=await metaRequest('/metadata-changes/log'+metadataQuery(query,'log',100),'GET',undefined,signal);
      if(!metadataLogList(v))throw invalid();return v;
    },
    async metadataChangesProjection(query={},signal) {
      const v=await metaRequest('/metadata-changes/projects'+metadataQuery(query,'projects',1000),'GET',undefined,signal);
      if(!metadataProjectionList(v)||v.items.length>Number((query as {limit?:number}).limit??1000))throw invalid();return v;
    },
    async rebuildMetadataChanges(input={},signal) {
      if(!record(input)||!keys(input,['dryRun'])||(input.dryRun!==undefined&&typeof input.dryRun!=='boolean'))throw badInput();
      const v=await metaRequest('/metadata-changes/rebuild','POST',input,signal);
      if(!metadataRebuild(v)||v.dryRun!==(input.dryRun===true))throw invalid();return v;
    },
    async replayMetadataChange(logId,signal) {
      if(!uuid(logId))throw badInput();const v=await metaRequest('/metadata-changes/log/'+logId+'/replay','POST',{},signal);
      if(!metadataReplay(v)||v.logId!==logId)throw invalid();return v;
    },
    async runQualityCheck(id,input,signal) {
      const path=identity(id,'dataset');revisionInput(input);
      const v=await request(path+'/quality-checks','POST',{revision:input.revision},signal);
      if(!qualityCheckResult(v)||v.datasetRevision!==input.revision+1)throw invalid();return v;
    },
    async qualityCheck(id,signal) {
      const v=await request(identity(id,'dataset')+'/quality-checks','GET',undefined,signal);
      if(!qualityCheckResult(v))throw invalid();return v;
    },
    async runSloEvaluation(id,input,signal) {
      const path=identity(id,'dataset');revisionInput(input);
      const v=await request(path+'/slo-evaluations','POST',{revision:input.revision},signal);
      if(!sloEvaluationResult(v)||v.datasetRevision!==input.revision+1)throw invalid();return v;
    },
    async sloEvaluations(id,signal) {
      const v=await request(identity(id,'dataset')+'/slo-evaluations','GET',undefined,signal);
      if(!sloEvaluationList(v))throw invalid();return v;
    },
    async importFiles(input,signal) {
      if(!record(input)||!keys(input,['requestId','files'])||!uuid(input.requestId)||!Array.isArray(input.files)||input.files.length<1||input.files.length>4)throw new Error('请选择 1–4 个数据文件。');
      let total=0;for(const f of input.files){if(!record(f)||!keys(f,['name','base64'])||!text(f.name)||!f.name||f.name.length>255||!/\.(xlsx|csv|docx|pdf)$/i.test(f.name)||!text(f.base64)||!f.base64||f.base64.length%4!==0||!/^[A-Za-z0-9+/]*={0,2}$/.test(f.base64))throw new Error('文件格式无效，支持 XLSX、CSV、DOCX、PDF。');const size=f.base64.length/4*3-(f.base64.endsWith('==')?2:f.base64.endsWith('=')?1:0);if(size>8*1024*1024)throw new Error('单个文件不能超过 8 MiB。');total+=size;}if(total>16*1024*1024)throw new Error('文件合计不能超过 16 MiB。');
      const v=await request('/imports','POST',input,signal);if(!record(v)||v.requestId!==input.requestId||!Array.isArray(v.assetIds)||!v.assetIds.length||!v.assetIds.every(a=>text(a)&&a.length>0)||new Set(v.assetIds).size!==v.assetIds.length||!count(v.reusedAssets))throw invalid();return v as unknown as DataFileImportResult;
    },
  };
}
