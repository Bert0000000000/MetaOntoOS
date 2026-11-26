import type {
  DataAsset, DataAssetDetail, DataAssetUpdate, DataCatalog, DataCatalogQuery, DataColumn,
  DataPagination, DataQueryInput, DataQueryResult, DataRowPage, DataRowsQuery, DataService,
  RegisterParsedFilesInput,ParsedFilesRegistration,DataOperationList,DataGovernanceReport,DataServiceCallList,DataColumnarList,DataColumnarQueryResult,DataColumnarSnapshot,DataColumnarColumn,
  DataColumnarCreateInput,DataColumnarDeleteReceipt,DataColumnarVerification,DataColumnarSourceKind,
  ComputeDefinition,ComputeDefinitionCreateInput,ComputeDefinitionDeleteReceipt,ComputeDefinitionList,
  ComputeDefinitionUpdateInput,ComputeDefinitionView,ComputeEvidence,ComputeRun,ComputeRunInput,ComputeRunList,ComputeRunQuery,ComputeScalar,
  MetricConsistencyResult,MetricDefinition,MetricDefinitionCreateInput,MetricDefinitionDetail,MetricDefinitionList,
  MetricDefinitionUpdateInput,MetricDefinitionView,MetricFilter,MetricQueryInput,MetricQueryResult,
  MetricVersion,MetricVersionChange,MetricVersionDiff,MetricVersionSummary,
  DataServiceConsumer,DataServiceConsumerList,DataServiceConsumerRegisterInput,DataServiceCreateInput,
  DataServiceDefinition,DataServiceDetail,DataServiceFilter,DataServiceInvocation,DataServiceInvocationList,
  DataServiceInvocationQuery,DataServiceInvocationStatus,DataServiceInvokeInput,DataServiceInvokeResult,
  DataServiceList,DataServiceSourceKind,DataServiceStatus,DataServiceUpdateInput,DataServiceVersionSummary,
  DataServiceView,
  DataNotification,DataNotificationKind,DataNotificationList,DataNotificationQuery,DataNotificationReadAll,DataNotificationStatus,
} from '../contracts/data.ts';
import type {DataImpactAnalysis,DataImpactQuery,DataModelImpact,DataModelImpactRequest} from '../contracts/data-impact.ts';

const RESPONSE_LIMIT = 2 * 1024 * 1024;
const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const count = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const text = (value: unknown): value is string => typeof value === 'string';
const nonempty = (value: unknown): value is string => text(value) && value.trim().length > 0;
const timestamp = (value: unknown): value is string => text(value) && Number.isFinite(Date.parse(value));
const scope = (value: unknown) => value === 'original' || value === 'saved-sample';
const status = (value: unknown) => value === 'active' || value === 'disabled';
const kind = (value: unknown) => value === 'table' || value === 'document';
const integrationUuid=(value:unknown)=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);
const semanticId=(value:unknown)=>typeof value==='string'&&value.length>0&&value.length<=128&&value.trim()===value&&value!=='.'&&value!=='..'&&!/[\p{Cc}\p{Cs}%\\]/u.test(value);
const impactStatuses=['blocked','ready','committed','rejected','conflict','unknown','not_committed'];
const impactConsumerKinds=['application-action','application-flow','semantic-query','mapping','data-service'];
const notificationKinds:DataNotificationKind[]=['run-failed','dataset-stale','quality-failed'];
const notificationStatuses:DataNotificationStatus[]=['unread','read','dismissed'];
function validNotification(value:unknown):value is DataNotification {
  return record(value)&&Object.keys(value).every(key=>['id','kind','severity','title','detail','datasetId','runId','status','createdAt','readAt'].includes(key))
    &&integrationUuid(value.id)&&notificationKinds.includes(value.kind as DataNotificationKind)
    &&(value.severity==='warning'||value.severity==='critical')
    &&text(value.title)&&value.title.length>=1&&value.title.length<=200&&record(value.detail)
    &&(value.datasetId===null||text(value.datasetId)&&/^[a-f0-9]{64}$/.test(value.datasetId))
    &&(value.runId===null||integrationUuid(value.runId))&&notificationStatuses.includes(value.status as DataNotificationStatus)
    &&timestamp(value.createdAt)&&(value.readAt===null||timestamp(value.readAt));
}
function validNotificationList(value:unknown):value is DataNotificationList {
  return record(value)&&Object.keys(value).every(key=>['items','nextCursor','unreadCount','staleCheck'].includes(key))
    &&Array.isArray(value.items)&&value.items.every(validNotification)&&count(value.unreadCount)
    &&(value.nextCursor===null||text(value.nextCursor)&&/^[A-Za-z0-9_-]{1,200}$/.test(value.nextCursor))
    &&record(value.staleCheck)&&Object.keys(value.staleCheck).every(key=>['enabled','intervalMs'].includes(key))
    &&typeof value.staleCheck.enabled==='boolean'&&count(value.staleCheck.intervalMs);
}
function notificationParams(query:DataNotificationQuery|undefined):string {
  if(query===undefined)return '';
  if(!record(query)||!Object.keys(query).every(key=>['limit','status','kind','cursor'].includes(key)))throw new Error('通知查询参数无效。');
  const params=new URLSearchParams();
  if(query.limit!==undefined){if(!count(query.limit)||query.limit<1||query.limit>100)throw new Error('通知查询参数无效。');params.set('limit',String(query.limit));}
  if(query.status!==undefined){if(!notificationStatuses.includes(query.status as DataNotificationStatus))throw new Error('通知查询参数无效。');params.set('status',String(query.status));}
  if(query.kind!==undefined){if(!notificationKinds.includes(query.kind as DataNotificationKind))throw new Error('通知查询参数无效。');params.set('kind',String(query.kind));}
  if(query.cursor!==undefined){if(!text(query.cursor)||!/^[A-Za-z0-9_-]{1,200}$/.test(query.cursor))throw new Error('通知查询参数无效。');params.set('cursor',query.cursor);}
  return params.size?'?'+params.toString():'';
}

function validAsset(value: unknown): value is DataAsset {
  return record(value) && ['id', 'datasetId', 'name', 'sourceName'].every(key => nonempty(value[key]))
    && text(value.sheet) && text(value.description) && kind(value.kind) && status(value.status) && scope(value.scope)
    && count(value.rowCount) && count(value.columnCount) && count(value.revision)
    && timestamp(value.createdAt) && (value.updatedAt === null || timestamp(value.updatedAt))
    && text(value.category) && text(value.owner) && typeof value.favorite === 'boolean';
}

function validColumns(value: unknown): value is DataColumn[] {
  if (!Array.isArray(value)) return false;
  const ids = new Set<string>();
  let previous = 0;
  return value.every(column => {
    if (!record(column) || !nonempty(column.id) || ids.has(column.id) || !count(column.column) || column.column <= previous
      || !text(column.name) || !record(column.types) || !Object.values(column.types).every(count)) return false;
    ids.add(column.id); previous = column.column;
    return true;
  });
}

function validPagination(value: unknown, length: number, maxSize: number, query?: DataRowsQuery): value is DataPagination {
  if (!record(value) || !count(value.page) || value.page < 1 || value.page > 1_000_000
    || !count(value.pageSize) || value.pageSize < 1 || value.pageSize > maxSize
    || !count(value.total) || !count(value.totalPages)) return false;
  const pages = Math.max(1, Math.ceil(value.total / value.pageSize));
  return value.totalPages === pages && value.page <= pages && value.page === (query?.page ?? 1)
    && (query?.pageSize === undefined || value.pageSize === query.pageSize)
    && length === Math.min(value.pageSize, Math.max(0, value.total - (value.page - 1) * value.pageSize));
}

function validServiceCalls(value: unknown, limit: number): value is DataServiceCallList {
  if (!record(value) || !count(value.limit) || value.limit !== limit || !Array.isArray(value.items) || value.items.length > limit) return false;
  return value.items.every(item => record(item) && nonempty(item.id) && timestamp(item.at) && nonempty(item.principalId)
    && (item.surface === 'semantic' || item.surface === 'kernel') && ['GET', 'POST', 'PUT', 'DELETE'].includes(String(item.method))
    && nonempty(item.path) && count(item.status) && item.status >= 100 && item.status <= 599
    && count(item.durationMs) && (item.operationId === null || nonempty(item.operationId)));
}
function validColumnarColumn(value: unknown): value is DataColumnarColumn {
  return record(value) && nonempty(value.id) && text(value.name) && ['string', 'number', 'boolean'].includes(String(value.type));
}
const validColumnarKind = (value: unknown): value is DataColumnarSourceKind =>
  value === 'asset' || value === 'dataset' || value === 'mapping-result' || value === 'compute-result';
const columnarId = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
function validColumnarSnapshot(value: unknown): value is DataColumnarSnapshot {
  return record(value) && columnarId(value.id)
    && validColumnarKind(value.sourceKind) && nonempty(value.sourceId) && nonempty(value.sourceName)
    && typeof value.sha256 === 'string' && /^[a-f0-9]{64}$/.test(value.sha256)
    && nonempty(value.storageKey) && count(value.rowCount) && Array.isArray(value.columns) && value.columns.every(validColumnarColumn) && timestamp(value.createdAt)
    && (value.verifiedAt === null || timestamp(value.verifiedAt))
    && (value.verifiedSha256 === null || typeof value.verifiedSha256 === 'string' && /^[a-f0-9]{64}$/.test(value.verifiedSha256));
}
function validatedColumnarCreate(value: unknown): DataColumnarCreateInput {
  if (!record(value)) throw Object.assign(new Error('列式快照来源无效。'), {code: 'INVALID_DATA_REQUEST'});
  if (value.sourceKind === 'asset' && Object.keys(value).length === 2 && nonempty(value.assetId) && value.assetId.length <= 1500) return {sourceKind: 'asset', assetId: value.assetId};
  if (value.sourceKind === 'dataset' && Object.keys(value).length === 2 && typeof value.datasetId === 'string' && /^[a-f0-9]{64}$/.test(value.datasetId)) return {sourceKind: 'dataset', datasetId: value.datasetId};
  if (value.sourceKind === 'mapping-result' && Object.keys(value).length === 2 && columnarId(value.mappingRunId)) return {sourceKind: 'mapping-result', mappingRunId: value.mappingRunId};
  throw Object.assign(new Error('列式快照来源无效。'), {code: 'INVALID_DATA_REQUEST'});
}
function validColumnarVerification(value: unknown): value is DataColumnarVerification {
  return record(value) && typeof value.match === 'boolean'
    && typeof value.storedSha === 'string' && /^[a-f0-9]{64}$/.test(value.storedSha)
    && typeof value.recomputedSha === 'string' && /^[a-f0-9]{64}$/.test(value.recomputedSha)
    && count(value.rowCount) && timestamp(value.checkedAt);
}
function validColumnarDelete(value: unknown, id: string): value is DataColumnarDeleteReceipt {
  return record(value) && value.id === id && value.deleted === true && value.objectRetained === true;
}
function validColumnarList(value: unknown): value is DataColumnarList {
  return record(value) && Array.isArray(value.items) && value.items.length <= 100 && value.items.every(validColumnarSnapshot);
}
function validColumnarQueryResult(value: unknown, id: string, query: DataQueryInput): value is DataColumnarQueryResult {
  if (!record(value) || value.snapshotId !== id || !Array.isArray(value.columns) || !value.columns.every(validColumnarColumn)
    || !Array.isArray(value.rows) || !record(value.pagination) || value.complete !== true) return false;
  const columns = value.columns as DataColumnarColumn[];
  if (!value.rows.every(row => record(row) && count(row.row) && row.row >= 1 && Array.isArray(row.values)
    && row.values.length === columns.length && row.values.every(text))) return false;
  const pagination = value.pagination as Record<string, unknown>;
  if (!count(pagination.page) || !count(pagination.pageSize) || !count(pagination.total) || !count(pagination.totalPages)) return false;
  if (pagination.page !== (query.page ?? 1) || pagination.pageSize !== (query.pageSize ?? 20)) return false;
  if (pagination.totalPages !== Math.max(1, Math.ceil(Number(pagination.total) / Number(pagination.pageSize)))) return false;
  if (value.aggregate !== null) {
    if (!record(value.aggregate) || !nonempty(value.aggregate.kind) || (value.aggregate.columnId !== null && !nonempty(value.aggregate.columnId))
      || (value.aggregate.value !== null && typeof value.aggregate.value !== 'number') || !count(value.aggregate.invalidRows)) return false;
  }
  return true;
}
const computeOperators=['eq','ne','gt','gte','lt','lte','contains','in'];
const computeRef=(value:unknown):value is string=>nonempty(value)&&value.length<=220&&!/[\u0000-\u001f\u007f]/.test(value);
const computeScalarValue=(value:unknown):value is ComputeScalar=>typeof value==='string'?value.length>0&&value.length<=200:typeof value==='number'?Number.isFinite(value):typeof value==='boolean';
function validComputeDefinition(value:unknown):value is ComputeDefinition{
 if(!record(value)||Object.keys(value).some(key=>!['kind','sources','fields','filters','sort','aggregation','joins','limit'].includes(key)))return false;
 if(value.kind!=='query'&&value.kind!=='join')return false;
 if(!Array.isArray(value.sources)||!value.sources.length||value.sources.length>(value.kind==='query'?1:4))return false;
 if(value.kind==='join'&&value.sources.length<2)return false;
 if(!value.sources.every(source=>record(source)&&Object.keys(source).length===2&&(source.kind==='asset'||source.kind==='dataset')
  &&nonempty(source.id)&&(source.kind==='asset'?source.id.length<=1500:/^[a-f0-9]{64}$/.test(source.id))))return false;
 if(!Array.isArray(value.fields)||!value.fields.length||value.fields.length>50||!value.fields.every(computeRef))return false;
 if(!Array.isArray(value.filters)||value.filters.length>20||!value.filters.every(filter=>record(filter)
  &&Object.keys(filter).every(key=>['columnId','op','value'].includes(key))&&computeRef(filter.columnId)&&computeOperators.includes(String(filter.op))
  &&(filter.op==='in'?Array.isArray(filter.value)&&filter.value.length>=1&&filter.value.length<=100&&filter.value.every(computeScalarValue):computeScalarValue(filter.value))))return false;
 if(!Array.isArray(value.sort)||value.sort.length>5||!value.sort.every(sort=>record(sort)
  &&Object.keys(sort).every(key=>['columnId','direction'].includes(key))&&computeRef(sort.columnId)&&(sort.direction==='asc'||sort.direction==='desc')))return false;
 if(value.aggregation!==undefined){
  const aggregation=value.aggregation;
  if(!record(aggregation)||Object.keys(aggregation).some(key=>!['type','columnId','groupBy'].includes(key))
   ||!['count','sum','avg','min','max'].includes(String(aggregation.type))
   ||(aggregation.type!=='count'&&!computeRef(aggregation.columnId))
   ||(aggregation.groupBy!==undefined&&(!Array.isArray(aggregation.groupBy)||aggregation.groupBy.length>10||!aggregation.groupBy.every(computeRef))))return false;
 }
 if(!count(value.limit)||value.limit<1||value.limit>50_000)return false;
 if(value.kind==='query')return value.joins===undefined;
 return Array.isArray(value.joins)&&value.joins.length===value.sources.length-1&&value.joins.length<=3
  &&value.joins.every(join=>record(join)&&Object.keys(join).length===2&&Object.keys(join).every(key=>['left','right'].includes(key))
   &&typeof join.left==='string'&&/^s[0-3]\./.test(join.left)&&typeof join.right==='string'&&/^s[0-3]\./.test(join.right));
}
function validComputeEvidence(value:unknown):value is ComputeEvidence{
 if(!record(value)||!nonempty(value.requestId)||!record(value.definition)||!columnarId(value.definition.id)
  ||!count(value.definition.revision)||value.definition.revision<1||typeof value.definition.digest!=='string'||!/^[a-f0-9]{64}$/.test(value.definition.digest)
  ||!Array.isArray(value.sources)||!value.sources.every(source=>record(source)&&(source.kind==='asset'||source.kind==='dataset')
   &&nonempty(source.id)&&text(source.name)&&count(source.rowCount)&&count(source.columnCount))
  ||!record(value.compiled)||!['query','join'].includes(String(value.compiled.kind))||!count(value.compiled.limit)
  ||!count(value.compiled.fieldCount)||!count(value.compiled.filterCount)||!count(value.compiled.sortCount)||!count(value.compiled.joinCount)
  ||typeof value.compiled.aggregation!=='boolean'||!count(value.durationMs))return false;
 if(value.output!==undefined){
  if(!record(value.output)||!Array.isArray(value.output.columns)||!value.output.columns.every(validColumnarColumn)
   ||!count(value.output.rowCount)||typeof value.output.sha256!=='string'||!/^[a-f0-9]{64}$/.test(value.output.sha256)||!nonempty(value.output.storageKey))return false;
 }
 return value.error===undefined||record(value.error)&&nonempty(value.error.code)&&text(value.error.message);
}
function validComputeDefinitionView(value:unknown):value is ComputeDefinitionView{
 return record(value)&&columnarId(value.id)&&nonempty(value.name)&&value.name.length<=120
  &&count(value.revision)&&value.revision>=1&&validComputeDefinition(value.definition)
  &&typeof value.digest==='string'&&/^[a-f0-9]{64}$/.test(value.digest)&&(value.status==='active'||value.status==='disabled')
  &&nonempty(value.createdBy)&&timestamp(value.createdAt)&&timestamp(value.updatedAt);
}
function validComputeDefinitionList(value:unknown):value is ComputeDefinitionList{
 return record(value)&&Array.isArray(value.items)&&value.items.length<=100&&value.items.every(validComputeDefinitionView);
}
function validComputeRun(value:unknown):value is ComputeRun{
 return record(value)&&columnarId(value.id)&&columnarId(value.definitionId)&&count(value.definitionRevision)&&value.definitionRevision>=1
  &&typeof value.definitionDigest==='string'&&/^[a-f0-9]{64}$/.test(value.definitionDigest)
  &&['pending','running','succeeded','failed'].includes(String(value.status))
  &&typeof value.requestDigest==='string'&&/^[a-f0-9]{64}$/.test(value.requestDigest)
  &&(value.resultSnapshotId===null||columnarId(value.resultSnapshotId))&&(value.resultRowCount===null||count(value.resultRowCount))
  &&(value.errorCode===null||nonempty(value.errorCode))&&validComputeEvidence(value.evidence)
  &&timestamp(value.createdAt)&&(value.finishedAt===null||timestamp(value.finishedAt));
}
function validComputeRunList(value:unknown):value is ComputeRunList{
 return record(value)&&Array.isArray(value.items)&&value.items.length<=50&&value.items.every(validComputeRun);
}
function validComputeDefinitionDelete(value:unknown,id:string):value is ComputeDefinitionDeleteReceipt{
 return record(value)&&value.id===id&&value.deleted===true;
}
const metricId=(value:unknown):value is string=>columnarId(value);
const metricKey=(value:unknown):value is string=>typeof value==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(value);
const metricMeasures=['count','sum','avg','min','max'];
const metricGrainUnits=['day','week','month'];
function validMetricFilter(value:unknown):value is MetricFilter{
 return record(value)&&Object.keys(value).every(key=>['columnId','op','value'].includes(key))
  &&computeRef(value.columnId)&&computeOperators.includes(String(value.op))
  &&(value.op==='in'?Array.isArray(value.value)&&value.value.length>=1&&value.value.length<=100&&value.value.every(computeScalarValue):computeScalarValue(value.value));
}
function validMetricDefinition(value:unknown):value is MetricDefinition{
 if(!record(value)||Object.keys(value).some(key=>!['source','measures','dimensions','filters','grain'].includes(key)))return false;
 if(!record(value.source)||Object.keys(value.source).length!==2||(value.source.kind!=='asset'&&value.source.kind!=='dataset')
  ||!nonempty(value.source.id)||(value.source.kind==='asset'?value.source.id.length>1500:!/^[a-f0-9]{64}$/.test(value.source.id)))return false;
 if(!Array.isArray(value.measures)||value.measures.length<1||value.measures.length>10)return false;
 const measureIds=new Set<string>();
 if(!value.measures.every(measure=>{
  if(!record(measure)||Object.keys(measure).some(key=>!['id','name','type','columnId'].includes(key))||!metricKey(measure.id)||measureIds.has(measure.id)
   ||!nonempty(measure.name)||measure.name.length>120||!metricMeasures.includes(String(measure.type)))return false;
  measureIds.add(measure.id);
  return measure.type==='count'?measure.columnId===undefined:computeRef(measure.columnId);
 }))return false;
 if(!Array.isArray(value.dimensions)||value.dimensions.length>20)return false;
 const dimensionIds=new Set<string>();
 if(!value.dimensions.every(dimension=>record(dimension)&&Object.keys(dimension).every(key=>['id','name','columnId'].includes(key))
  &&metricKey(dimension.id)&&!dimensionIds.has(dimension.id)&&(dimension.id!=='time')&&nonempty(dimension.name)&&dimension.name.length<=120
  &&computeRef(dimension.columnId)&&(dimensionIds.add(dimension.id),true)))return false;
 if(!Array.isArray(value.filters)||value.filters.length>20||!value.filters.every(validMetricFilter))return false;
 if(value.grain!==undefined&&(!record(value.grain)||Object.keys(value.grain).some(key=>!['columnId','unit'].includes(key))
  ||!computeRef(value.grain.columnId)||!metricGrainUnits.includes(String(value.grain.unit))))return false;
 return true;
}
function validMetricDefinitionView(value:unknown):value is MetricDefinitionView{
 return record(value)&&metricId(value.id)&&nonempty(value.name)&&value.name.length<=120
  &&count(value.revision)&&value.revision>=1&&validMetricDefinition(value.definition)
  &&typeof value.digest==='string'&&/^[a-f0-9]{64}$/.test(value.digest)&&(value.status==='active'||value.status==='disabled')
  &&nonempty(value.createdBy)&&timestamp(value.createdAt)&&timestamp(value.updatedAt);
}
function validMetricVersionSummary(value:unknown):value is MetricVersionSummary{
 return record(value)&&count(value.revision)&&value.revision>=1&&typeof value.digest==='string'&&/^[a-f0-9]{64}$/.test(value.digest)
  &&nonempty(value.createdBy)&&timestamp(value.createdAt);
}
function validMetricDefinitionList(value:unknown):value is MetricDefinitionList{
 return record(value)&&Array.isArray(value.items)&&value.items.length<=100&&value.items.every(validMetricDefinitionView);
}
function validMetricDefinitionDetail(value:unknown,id:string):value is MetricDefinitionDetail{
 if(!validMetricDefinitionView(value)||value.id!==id)return false;
 const recent=(value as MetricDefinitionView&{recentVersions?:unknown}).recentVersions;
 return Array.isArray(recent)&&recent.length<=50&&recent.every(validMetricVersionSummary);
}
function validMetricVersion(value:unknown,revision:number):value is MetricVersion{
 return record(value)&&count(value.revision)&&value.revision===revision&&validMetricDefinition(value.definition)
  &&typeof value.digest==='string'&&/^[a-f0-9]{64}$/.test(value.digest)&&nonempty(value.createdBy)&&timestamp(value.createdAt);
}
function validMetricTimeRange(value:unknown):value is {from?:string;to?:string}{
 return record(value)&&Object.keys(value).every(key=>['from','to'].includes(key))
  &&(value.from===undefined||typeof value.from==='string'&&/^\d{4}-\d{2}-\d{2}/.test(value.from))
  &&(value.to===undefined||typeof value.to==='string'&&/^\d{4}-\d{2}-\d{2}/.test(value.to));
}
function validatedMetricQuery(input:unknown):MetricQueryInput{
 if(input===undefined)return {};
 if(!record(input)||Object.keys(input).some(key=>!['revision','filters','groupBy','limit','timeRange'].includes(key)))
  throw Object.assign(new Error('指标查询参数无效。'),{code:'INVALID_DATA_REQUEST'});
 if(input.revision!==undefined&&(!count(input.revision)||input.revision<1)
  ||input.filters!==undefined&&(!Array.isArray(input.filters)||input.filters.length>20||!input.filters.every(validMetricFilter))
  ||input.groupBy!==undefined&&(!Array.isArray(input.groupBy)||input.groupBy.length>20||!input.groupBy.every(computeRef)||new Set(input.groupBy).size!==input.groupBy.length)
  ||input.limit!==undefined&&(!count(input.limit)||input.limit<1||input.limit>1000)
  ||input.timeRange!==undefined&&!validMetricTimeRange(input.timeRange))
  throw Object.assign(new Error('指标查询参数无效。'),{code:'INVALID_DATA_REQUEST'});
 return input as MetricQueryInput;
}
function validMetricQueryResult(value:unknown):value is MetricQueryResult{
 const measures=(input:unknown)=>{if(!record(input))return false;return Object.values(input).every(item=>item===null||typeof item==='string');};
 if(!record(value)||!Array.isArray(value.rows)||value.rows.length>1000
  ||!value.rows.every(row=>record(row)&&record(row.dimensions)&&Object.values(row.dimensions).every(text)&&measures(row.measures)))return false;
 if(!record(value.totals)||!measures(value.totals.measures)||!count(value.totals.rowCount))return false;
 const evidence=value.evidence;
 return record(evidence)&&count(evidence.definitionRevision)&&evidence.definitionRevision>=1
  &&typeof evidence.digest==='string'&&/^[a-f0-9]{64}$/.test(evidence.digest)
  &&typeof evidence.sourceDigest==='string'&&/^[a-f0-9]{64}$/.test(evidence.sourceDigest)
  &&count(evidence.rowCount)&&count(evidence.matchedRowCount)&&count(evidence.groupCount)
  &&typeof evidence.truncated==='boolean'&&timestamp(evidence.generatedAt);
}
function validMetricVersionChange(value:unknown):value is MetricVersionChange{
 return record(value)&&['source','measure','dimension','filter','grain'].includes(String(value.kind))
  &&['added','removed','modified'].includes(String(value.change))
  &&(value.id===undefined||metricKey(value.id))
  &&(value.classification==='BREAKING'||value.classification==='COMPATIBLE')&&text(value.details);
}
function validMetricVersionDiff(value:unknown,from:number,to:number):value is MetricVersionDiff{
 return record(value)&&value.from===from&&value.to===to&&Array.isArray(value.changes)&&value.changes.every(validMetricVersionChange)
  &&record(value.summary)&&count(value.summary.breaking)&&count(value.summary.compatible)
  &&value.summary.breaking+value.summary.compatible===value.changes.length;
}
function validMetricConsistency(value:unknown):value is MetricConsistencyResult{
 const side=(input:unknown)=>record(input)&&count(input.revision)&&input.revision>=1
  &&typeof input.digest==='string'&&/^[a-f0-9]{64}$/.test(input.digest)&&count(input.rowCount)&&count(input.groupCount);
 const differences=(input:unknown)=>record(input)&&Array.isArray(input.onlyInA)&&input.onlyInA.every(text)
  &&Array.isArray(input.onlyInB)&&input.onlyInB.every(text)&&Array.isArray(input.rows)
  &&input.rows.every(row=>record(row)&&text(row.group)&&record(row.measures)
   &&Object.values(row.measures).every(item=>record(item)&&(item.a===null||text(item.a))&&(item.b===null||text(item.b))))
  &&record(input.totals)&&Object.values(input.totals).every(item=>record(item)&&(item.a===null||text(item.a))&&(item.b===null||text(item.b)));
 return record(value)&&typeof value.consistent==='boolean'&&side(value.a)&&side(value.b)&&differences(value.differences);
}
function validatedMetricDefinitionCreate(input:MetricDefinitionCreateInput):MetricDefinitionCreateInput{
 if(!record(input)||Object.keys(input).some(key=>!['name','definition'].includes(key))||!nonempty(input.name)||input.name.trim().length>120
  ||!validMetricDefinition(input.definition))throw Object.assign(new Error('指标定义参数无效，请核对名称、度量和维度。'),{code:'INVALID_DATA_REQUEST'});
 return {name:input.name.trim(),definition:input.definition};
}
function validatedMetricDefinitionUpdate(input:MetricDefinitionUpdateInput):MetricDefinitionUpdateInput{
 if(!record(input)||Object.keys(input).some(key=>!['revision','name','definition','status'].includes(key))
  ||!count(input.revision)||input.revision<1||input.name===undefined&&input.definition===undefined&&input.status===undefined
  ||input.name!==undefined&&(!nonempty(input.name)||input.name.trim().length>120)
  ||input.definition!==undefined&&!validMetricDefinition(input.definition)
  ||input.status!==undefined&&!['active','disabled'].includes(input.status))throw Object.assign(new Error('指标定义更新参数无效。'),{code:'INVALID_DATA_REQUEST'});
 return {...input,...(input.name===undefined?{}:{name:input.name.trim()})};
}
function validatedComputeDefinitionCreate(input:ComputeDefinitionCreateInput):ComputeDefinitionCreateInput{
 if(!record(input)||Object.keys(input).some(key=>!['name','definition'].includes(key))||!nonempty(input.name)||input.name.trim().length>120
  ||!validComputeDefinition(input.definition))throw Object.assign(new Error('计算定义参数无效，请核对名称、来源和字段。'),{code:'INVALID_DATA_REQUEST'});
 return {name:input.name.trim(),definition:input.definition};
}
function validatedComputeDefinitionUpdate(input:ComputeDefinitionUpdateInput):ComputeDefinitionUpdateInput{
 if(!record(input)||Object.keys(input).some(key=>!['revision','name','definition','status'].includes(key))
  ||!count(input.revision)||input.revision<1||input.name===undefined&&input.definition===undefined&&input.status===undefined
  ||input.name!==undefined&&(!nonempty(input.name)||input.name.trim().length>120)
  ||input.definition!==undefined&&!validComputeDefinition(input.definition)
  ||input.status!==undefined&&!['active','disabled'].includes(input.status))throw Object.assign(new Error('计算定义更新参数无效。'),{code:'INVALID_DATA_REQUEST'});
 return {...input,...(input.name===undefined?{}:{name:input.name.trim()})};
}
function validatedComputeRunInput(input:ComputeRunInput):ComputeRunInput{
 if(!record(input)||Object.keys(input).length!==1||!nonempty(input.requestId)||input.requestId.length>200||/[\u0000-\u001f\u007f]/.test(input.requestId))
  throw Object.assign(new Error('执行请求需要有效的 requestId。'),{code:'INVALID_DATA_REQUEST'});
 return {requestId:input.requestId};
}
const serviceSourceKinds=['asset','dataset','metric','compute','semantic'];
const serviceStatuses=['draft','published','retired'];
const consumerStatuses=['pending','active','revoked'];
const invocationStatuses=['succeeded','failed','denied','quota_exceeded'];
const serviceUuid=(value:unknown):value is string=>columnarId(value);
const serviceConsumerKey=(value:unknown):value is string=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9._@-]{0,199}$/.test(value);
function validServiceFilter(value:unknown):value is DataServiceFilter{
 return record(value)&&Object.keys(value).every(key=>['columnId','op','value'].includes(key))
  &&computeRef(value.columnId)&&computeOperators.includes(String(value.op))
  &&(value.op==='in'?Array.isArray(value.value)&&value.value.length>=1&&value.value.length<=100&&value.value.every(computeScalarValue):computeScalarValue(value.value));
}
function validServiceDefinition(value:unknown):value is DataServiceDefinition{
 if(!record(value)||Object.keys(value).some(key=>!['source','columns','filters','maxRows','description'].includes(key)))return false;
 const source=value.source;
 if(!record(source)||Object.keys(source).some(key=>!['kind','id','version','modelVersion','typeId'].includes(key))
  ||!serviceSourceKinds.includes(String(source.kind))||typeof source.id!=='string'||!source.id)return false;
 const sourceKind=String(source.kind),sourceId=source.id;
 if(sourceKind==='semantic'){
  if(sourceId.length>1500||typeof source.modelVersion!=='string'||!source.modelVersion||source.modelVersion.length>200
   ||typeof source.typeId!=='string'||!source.typeId||source.typeId.length>200||source.version!==undefined)return false;
 }else{
  if(source.modelVersion!==undefined||source.typeId!==undefined)return false;
  if(sourceKind==='asset'?sourceId.length>1500:sourceKind==='dataset'?!/^[a-f0-9]{64}$/.test(sourceId):!serviceUuid(sourceId))return false;
  if(source.version!==undefined&&(!count(source.version)||source.version<1||!['metric','compute'].includes(sourceKind)))return false;
 }
 if(!Array.isArray(value.columns)||value.columns.length<1||value.columns.length>50||!value.columns.every(computeRef)||new Set(value.columns).size!==value.columns.length)return false;
 if(!Array.isArray(value.filters)||value.filters.length>20||!value.filters.every(validServiceFilter))return false;
 if(!count(value.maxRows)||value.maxRows<1||value.maxRows>1000)return false;
 return value.description===undefined||text(value.description)&&value.description.length<=500;
}
function validServiceView(value:unknown):value is DataServiceView{
 return record(value)&&serviceUuid(value.id)&&nonempty(value.name)&&value.name.length<=120
  &&count(value.revision)&&value.revision>=1&&validServiceDefinition(value.definition)
  &&typeof value.digest==='string'&&/^[a-f0-9]{64}$/.test(value.digest)&&serviceStatuses.includes(String(value.status))
  &&nonempty(value.createdBy)&&timestamp(value.createdAt)&&timestamp(value.updatedAt)
  &&(value.publishedAt===null||timestamp(value.publishedAt))&&count(value.invocationCount);
}
function validServiceVersionSummary(value:unknown):value is DataServiceVersionSummary{
 return record(value)&&count(value.revision)&&value.revision>=1&&typeof value.digest==='string'&&/^[a-f0-9]{64}$/.test(value.digest)
  &&nonempty(value.createdBy)&&timestamp(value.createdAt);
}
function validServiceList(value:unknown):value is DataServiceList{
 return record(value)&&Array.isArray(value.items)&&value.items.length<=100&&value.items.every(validServiceView);
}
function validServiceDetail(value:unknown,id:string):value is DataServiceDetail{
 if(!validServiceView(value)||value.id!==id)return false;
 const recent=(value as DataServiceView&{recentVersions?:unknown}).recentVersions;
 return Array.isArray(recent)&&recent.length<=50&&recent.every(validServiceVersionSummary);
}
function validServiceConsumer(value:unknown):value is DataServiceConsumer{
 return record(value)&&serviceUuid(value.serviceId)&&serviceConsumerKey(value.consumerId)&&text(value.label)&&value.label.length<=120
  &&consumerStatuses.includes(String(value.status))&&count(value.quotaPerHour)&&value.quotaPerHour<=1_000_000
  &&count(value.usedLastHour)&&nonempty(value.createdBy)&&timestamp(value.createdAt)
  &&(value.approvedBy===null||nonempty(value.approvedBy))&&(value.approvedAt===null||timestamp(value.approvedAt));
}
function validServiceConsumerList(value:unknown):value is DataServiceConsumerList{
 return record(value)&&Array.isArray(value.items)&&value.items.length<=100&&value.items.every(validServiceConsumer);
}
function validServiceInvocation(value:unknown):value is DataServiceInvocation{
 if(!record(value)||!serviceUuid(value.id)||!serviceUuid(value.serviceId)||!count(value.serviceRevision)||value.serviceRevision<1
  ||!serviceConsumerKey(value.consumerId)||!nonempty(value.requestId)||!timestamp(value.at)
  ||!invocationStatuses.includes(String(value.status))||(value.rowCount!==null&&!count(value.rowCount))
  ||!count(value.durationMs)||(value.errorCode!==null&&!nonempty(value.errorCode))||!record(value.evidence))return false;
 const evidence=value.evidence;
 if(!nonempty(evidence.requestId)||!record(evidence.service)||!serviceUuid(evidence.service.id)||!count(evidence.service.revision)
  ||typeof evidence.service.digest!=='string'||!/^[a-f0-9]{64}$/.test(evidence.service.digest)
  ||!record(evidence.source)||!serviceSourceKinds.includes(String(evidence.source.kind))||!nonempty(evidence.source.id)
  ||(evidence.source.kind==='semantic'?(typeof evidence.source.modelVersion!=='string'||!evidence.source.modelVersion||typeof evidence.source.typeId!=='string'||!evidence.source.typeId||evidence.source.version!==null):(evidence.source.modelVersion!==undefined||evidence.source.typeId!==undefined))
  ||(evidence.source.version!==null&&!count(evidence.source.version))||typeof evidence.source.digest!=='string'
  ||!count(evidence.rowCount)||!Array.isArray(evidence.columns)||!evidence.columns.every(computeRef)
  ||!Array.isArray(evidence.maskedColumns)||!evidence.maskedColumns.every(text)||!count(evidence.durationMs))return false;
 const result=evidence.result;
 if(result!==undefined){
  if(!record(result)||!Array.isArray(result.columns)||!result.columns.every(validColumnarColumn)
   ||!Array.isArray(result.rows))return false;
  const width=result.columns.length;
  if(!result.rows.every(row=>record(row)&&count(row.row)&&row.row>=1
   &&Array.isArray(row.values)&&row.values.length===width&&row.values.every(text)))return false;
 }
 const error=evidence.error;
 if(error!==undefined&&(!record(error)||!nonempty(error.code)||!text(error.message)
  ||(error.status!==undefined&&!count(error.status))))return false;
 return true;
}
function validServiceInvocationList(value:unknown):value is DataServiceInvocationList{
 if(!record(value)||!Array.isArray(value.items)||!record(value.pagination))return false;
 const page=value.pagination;
 const pageNumber=page.page,pageSize=page.pageSize,total=page.total,totalPages=page.totalPages;
 return value.items.length<=(count(pageSize)?pageSize:0)
  &&count(pageNumber)&&count(pageSize)&&count(total)&&count(totalPages)
  &&pageSize>=1&&pageSize<=100
  &&totalPages===Math.max(1,Math.ceil(total/pageSize));
}
function validServiceInvokeResult(value:unknown):value is DataServiceInvokeResult{
 if(!record(value)||!validServiceInvocation(value.invocation)||typeof value.replayed!=='boolean'
  ||!Array.isArray(value.columns)||!value.columns.every(validColumnarColumn)||!Array.isArray(value.rows))return false;
 const width=value.columns.length;
 if(!value.rows.every(row=>record(row)&&count(row.row)&&row.row>=1&&Array.isArray(row.values)
  &&row.values.length===width&&row.values.every(text)))return false;
 if(value.pagination===undefined)return true;
 const pagination=value.pagination;
 return record(pagination)&&count(pagination.page)&&pagination.page>=1
  &&count(pagination.pageSize)&&pagination.pageSize>=1&&pagination.pageSize<=1000
  &&count(pagination.total)&&count(pagination.totalPages)
  &&pagination.totalPages===(pagination.total===0?0:Math.ceil(pagination.total/pagination.pageSize))
  &&value.rows.length<=pagination.pageSize;
}
function validatedServiceCreate(input:DataServiceCreateInput):DataServiceCreateInput{
 if(!record(input)||Object.keys(input).some(key=>!['name','definition'].includes(key))||!nonempty(input.name)||input.name.trim().length>120
  ||!validServiceDefinition(input.definition))throw Object.assign(new Error('数据服务参数无效，请核对名称、来源和输出列。'),{code:'INVALID_DATA_REQUEST'});
 return {name:input.name.trim(),definition:input.definition};
}
function validatedServiceUpdate(input:DataServiceUpdateInput):DataServiceUpdateInput{
 if(!record(input)||Object.keys(input).some(key=>!['revision','name','definition'].includes(key))
  ||!count(input.revision)||input.revision<1||input.name===undefined&&input.definition===undefined
  ||input.name!==undefined&&(!nonempty(input.name)||input.name.trim().length>120)
  ||input.definition!==undefined&&!validServiceDefinition(input.definition))throw Object.assign(new Error('数据服务更新参数无效。'),{code:'INVALID_DATA_REQUEST'});
 return {...input,...(input.name===undefined?{}:{name:input.name.trim()})};
}
function validatedServiceConsumerRegister(input:DataServiceConsumerRegisterInput):DataServiceConsumerRegisterInput{
 if(!record(input)||Object.keys(input).some(key=>!['consumerId','label','quotaPerHour'].includes(key))
  ||(input.consumerId!==undefined&&!serviceConsumerKey(input.consumerId))
  ||(input.label!==undefined&&(!text(input.label)||input.label.length>120))
  ||(input.quotaPerHour!==undefined&&(!count(input.quotaPerHour)||input.quotaPerHour>1_000_000)))
  throw Object.assign(new Error('消费方注册参数无效。'),{code:'INVALID_DATA_REQUEST'});
 return input;
}
function validatedServiceInvoke(input:DataServiceInvokeInput):DataServiceInvokeInput{
 if(!record(input)||Object.keys(input).some(key=>!['requestId','consumerId','filters','limit','page','pageSize'].includes(key))
  ||!nonempty(input.requestId)||input.requestId.length>200||/[\u0000-\u001f\u007f]/.test(input.requestId)
  ||(input.consumerId!==undefined&&!serviceConsumerKey(input.consumerId))
  ||(input.filters!==undefined&&(!Array.isArray(input.filters)||input.filters.length>20||!input.filters.every(validServiceFilter)))
  ||(input.limit!==undefined&&(!count(input.limit)||input.limit<1||input.limit>1000))
  ||(input.page!==undefined&&(!count(input.page)||input.page<1||input.page>1_000_000))
  ||(input.pageSize!==undefined&&(!count(input.pageSize)||input.pageSize<1||input.pageSize>1000))
  ||(input.limit!==undefined&&input.pageSize!==undefined))
  throw Object.assign(new Error('数据服务调用参数无效。'),{code:'INVALID_DATA_REQUEST'});
 return input;
}
function validatedServiceInvocationQuery(query:DataServiceInvocationQuery):DataServiceInvocationQuery{
 if(!record(query)||Object.keys(query).some(key=>!['page','pageSize','from','to','consumerId','status'].includes(key))
  ||(query.page!==undefined&&(!count(query.page)||query.page<1))
  ||(query.pageSize!==undefined&&(!count(query.pageSize)||query.pageSize<1||query.pageSize>100))
  ||(query.from!==undefined&&!timestamp(query.from))||(query.to!==undefined&&!timestamp(query.to))
  ||(query.from!==undefined&&query.to!==undefined&&query.from>=query.to)
  ||(query.consumerId!==undefined&&!serviceConsumerKey(query.consumerId))
  ||(query.status!==undefined&&!invocationStatuses.includes(String(query.status))))
  throw Object.assign(new Error('调用记录筛选参数无效。'),{code:'INVALID_DATA_REQUEST'});
 return query;
}
function validGovernance(value: unknown): value is DataGovernanceReport {
  if (!record(value) || !timestamp(value.generatedAt) || (value.modelSource !== 'pg-snapshot' && value.modelSource !== 'kernel')
    || (value.modelRevision !== null && !count(value.modelRevision)) || !(value.coverageReason === null || text(value.coverageReason))) return false;
  if (value.coverage !== null) {
    if (!record(value.coverage) || !Array.isArray(value.coverage.items) || !record(value.coverage.summary)) return false;
    const summary = value.coverage.summary;
    if (!count(summary.objects) || !count(summary.externalProperties) || !count(summary.covered) || !count(summary.uncovered)
      || summary.covered + summary.uncovered !== summary.externalProperties || value.coverage.items.length !== summary.uncovered) return false;
    if (!value.coverage.items.every(item => record(item) && nonempty(item.objectId) && nonempty(item.objectName)
      && nonempty(item.propertyId) && nonempty(item.propertyName) && typeof item.required === 'boolean' && item.coveredBy === null)) return false;
  }
  if (!record(value.freshness) || !Array.isArray(value.freshness.items) || !count(value.freshness.stale) || !count(value.freshness.staleAfterHours)) return false;
  return value.freshness.items.every(item => record(item) && nonempty(item.id) && text(item.name)
    && (item.lastSuccessAt === null || timestamp(item.lastSuccessAt)) && (item.ageHours === null || typeof item.ageHours === 'number')
    && typeof item.stale === 'boolean') && value.freshness.items.filter(item => record(item) && item.stale === true).length === value.freshness.stale;
}
function validOperationList(value: unknown, limit: number): value is DataOperationList {
  if (!record(value) || !count(value.limit) || value.limit !== limit || !Array.isArray(value.items) || value.items.length > limit) return false;
  return value.items.every(item => record(item) && (item.source === 'mapping' || item.source === 'integration')
    && nonempty(item.id) && nonempty(item.kind) && nonempty(item.status) && text(item.label)
    && count(item.attempt) && item.attempt >= 1 && (item.operationId === null || nonempty(item.operationId))
    && timestamp(item.at) && (item.rowCount === null || count(item.rowCount)) && (item.problem === null || text(item.problem)));
}
function validModelImpact(value: unknown, modelId: string, version: string): value is DataModelImpact {
 const consumer = (item: unknown, kind: string) => record(item) && item.kind === kind && nonempty(item.id) && text(item.name) && text(item.evidence);
 const breaking = (item: unknown) => record(item) && (item.assetId === null || typeof item.assetId === 'string') && typeof item.assetName === 'string' && typeof item.datasetId === 'string'
  && typeof item.typeId === 'string' && typeof item.runId === 'string' && ['object','property','relation'].includes(String(item.collection))
  && typeof item.item === 'string' && typeof item.kind === 'string' && text(item.reason);
 const additive = (item: unknown) => record(item) && ['object','property','relation'].includes(String(item.collection)) && typeof item.item === 'string' && typeof item.kind === 'string' && text(item.reason);
 if (!record(value) || !record(value.model) || value.model.modelId !== modelId || value.model.version !== version
  || !(value.model.fromDigest === null || typeof value.model.fromDigest === 'string' && /^[a-f0-9]{64}$/.test(value.model.fromDigest))
  || typeof value.model.candidateDigest !== 'string' || !/^[a-f0-9]{64}$/.test(value.model.candidateDigest)
  || !record(value.scope) || !Number.isSafeInteger(value.scope.assets) || Number(value.scope.assets) < 0
  || !Number.isSafeInteger(value.scope.runs) || Number(value.scope.runs) < 0 || typeof value.scope.truncated !== 'boolean'
  || !Array.isArray(value.breaking) || !value.breaking.every(breaking) || !Array.isArray(value.additive) || !value.additive.every(additive)
  || !record(value.consumers) || !record(value.incomplete) || !Array.isArray(value.incomplete.warnings) || !value.incomplete.warnings.every(text)
  || !text(value.generatedAt) || !timestamp(value.generatedAt)) return false;
 const consumers = value.consumers;
 if (!Array.isArray(consumers.applicationActions) || !consumers.applicationActions.every(item => consumer(item, 'application-action'))
  || !Array.isArray(consumers.applicationFlows) || !consumers.applicationFlows.every(item => consumer(item, 'application-flow'))
  || !Array.isArray(consumers.semanticQueries) || !consumers.semanticQueries.every(item => consumer(item, 'semantic-query'))
  || !Array.isArray(consumers.mappings) || !consumers.mappings.every(item => consumer(item, 'mapping'))
  || !Array.isArray(consumers.dataServices) || !consumers.dataServices.every(item => consumer(item, 'data-service'))) return false;
 return true;
}
function validImpact(value: unknown, id: string): value is DataImpactAnalysis {
 if (!record(value) || !record(value.asset) || !record(value.dataset) || value.asset.id !== id && value.asset.datasetId !== id || !text(value.generatedAt) || !timestamp(value.generatedAt)
  || !Array.isArray(value.mappings) || !Array.isArray(value.objects) || !Array.isArray(value.relations) || !Array.isArray(value.models)
  || !Array.isArray(value.consumers) || !Array.isArray(value.warnings) || !value.warnings.every(text)) return false;
 const asset = value.asset, dataset = value.dataset;
 if (!nonempty(asset.id) || typeof asset.datasetId !== 'string' || !/^[a-f0-9]{64}$/.test(asset.datasetId)
  || !kind(asset.kind) || !text(asset.sheet) || !text(asset.name) || !text(asset.sourceName)) return false;
 if (!nonempty(dataset.id) || !/^[a-f0-9]{64}$/.test(dataset.id) || !text(dataset.name)
  || !['copy', 'live'].includes(String(dataset.mode)) || !['file', 'http-json', 'postgresql'].includes(String(dataset.sourceKind))) return false;
 const runIds = new Set<string>();
 if (!value.mappings.every(mapping => record(mapping) && nonempty(mapping.runId) && !runIds.has(mapping.runId) && (runIds.add(mapping.runId), true)
  && record(mapping.model) && semanticId(mapping.model.modelId) && semanticId(mapping.model.version) && text(mapping.model.digest) && /^[a-f0-9]{64}$/.test(mapping.model.digest)
  && nonempty(mapping.typeId) && impactStatuses.includes(String(mapping.status)) && timestamp(mapping.completedAt)
  && Array.isArray(mapping.columns) && mapping.columns.every(column => record(column) && nonempty(column.columnId) && text(column.columnName)
   && nonempty(column.propertyId) && text(column.propertyName)))) return false;
 if (!value.objects.every(object => record(object) && nonempty(object.typeId) && text(object.objectTypeName)
  && Array.isArray(object.properties) && object.properties.every(property => record(property) && nonempty(property.propertyId)
   && text(property.propertyName) && nonempty(property.kind)))) return false;
 if (!value.relations.every(relation => record(relation) && nonempty(relation.typeId) && text(relation.name)
  && ['mapping', 'model'].includes(String(relation.source)) && Array.isArray(relation.roles)
  && relation.roles.every(role => record(role) && nonempty(role.roleId) && Array.isArray(role.objectTypeIds)
   && role.objectTypeIds.every(typeId => nonempty(typeId))))) return false;
 const modelKeys = new Set<string>();
 if (!value.models.every(model => record(model) && semanticId(model.modelId) && semanticId(model.version) && typeof model.published === 'boolean'
  && !modelKeys.has(model.modelId + '@' + model.version) && (modelKeys.add(model.modelId + '@' + model.version), true))) return false;
 const consumerKeys = new Set<string>();
 return value.consumers.every(consumer => record(consumer) && impactConsumerKinds.includes(String(consumer.kind))
  && nonempty(consumer.id) && text(consumer.name) && text(consumer.evidence)
  && !consumerKeys.has(consumer.kind + ':' + consumer.id) && (consumerKeys.add(consumer.kind + ':' + consumer.id), true));
}
function validDetail(value: unknown, id: string): value is DataAssetDetail {
  if (!record(value) || !validAsset(value.asset) || value.asset.id !== id || !validColumns(value.columns)
    || !count(value.hiddenColumnCount) || value.columns.length + value.hiddenColumnCount !== value.asset.columnCount
    || typeof value.canEdit !== 'boolean' || value.canEdit && value.hiddenColumnCount > 0
    || !count(value.omittedSources) || !count(value.omittedConsumers) || typeof value.consumersRestricted !== 'boolean') return false;
  if (!Array.isArray(value.sources) || !value.sources.every(source => record(source)
    && ['taskId', 'fileId', 'name', 'taskStatus', 'fileStatus'].every(key => text(source[key]))
    && (source.entry === 'upload' || source.entry === 'conversation' || source.entry==='data-import') && timestamp(source.createdAt) && typeof source.originalAvailable === 'boolean')) return false;
  if(value.integration!==undefined){const integration=value.integration;if(!record(integration)||!text(integration.datasetId)||!/^[a-f0-9]{64}$/.test(integration.datasetId)||integration.datasetId!==value.asset.datasetId
    ||!integrationUuid(integration.sourceId)||!nonempty(integration.sourceName)||!['copy','live'].includes(String(integration.mode))||!count(integration.sourceRevision)
    ||integration.currentRunId!==null&&!integrationUuid(integration.currentRunId)||integration.lastQueryRunId!==null&&!integrationUuid(integration.lastQueryRunId))return false;}
  if (!Array.isArray(value.consumers) || !value.consumers.every(consumer => record(consumer)
    && nonempty(consumer.objectId) && text(consumer.name) && (consumer.version === null || text(consumer.version)) && count(consumer.bindingCount))) return false;
  if (value.consumersRestricted && value.consumers.length > 0) return false;
  return Array.isArray(value.indexBuilds) && value.indexBuilds.every(build => record(build) && text(build.status) && count(build.count));
}

function validCatalog(value: unknown, query: DataCatalogQuery): value is DataCatalog {
  if (!record(value) || !record(value.summary)) return false;
  const summary = value.summary;
  return Array.isArray(value.items) && value.items.every(validAsset)
    && new Set(value.items.map(item => item.id)).size === value.items.length
    && validPagination(value.pagination, value.items.length, 50, query) && record(value.summary)
    && ['datasets', 'assets', 'storedRows'].every(key => count(summary[key]))
    && Array.isArray(value.categories) && value.categories.every(category => text(category) && category.length > 0 && category.length <= 60)
    && new Set(value.categories).size === value.categories.length;
}

function validRows(value: unknown, id: string, query: DataRowsQuery): value is DataRowPage {
  if (!record(value) || value.assetId !== id || !scope(value.scope) || !validColumns(value.columns) || !Array.isArray(value.rows)
    || !validPagination(value.pagination, value.rows.length, 100, query)) return false;
  const columns = value.columns;
  let previous = 0;
  return value.rows.every(row => {
    if (!record(row) || !count(row.row) || row.row <= previous || !Array.isArray(row.values)
      || row.values.length !== columns.length || !row.values.every(text)) return false;
    previous = row.row;
    return true;
  });
}

function validatedQuery<T extends DataRowsQuery>(input: T | undefined, maxSize: number, catalog = false): T {
  const query = input ?? {} as T;
  if (!record(query) || Object.keys(query).some(key => !(catalog ? ['page', 'pageSize', 'search', 'kind', 'status', 'category', 'favorite', 'history', 'recent', 'mine'] : ['page', 'pageSize']).includes(key))) throw new Error('数据请求参数无效。');
  if (query.page !== undefined && (!count(query.page) || query.page < 1 || query.page > 1_000_000)
    || query.pageSize !== undefined && (!count(query.pageSize) || query.pageSize < 1 || query.pageSize > maxSize)) throw new Error('分页参数无效，请选择有效页码和每页数量。');
  const values = query as DataCatalogQuery;
  if (catalog && (values.search !== undefined && (!text(values.search) || values.search.trim().length > 200)
    || values.kind !== undefined && !kind(values.kind) || values.status !== undefined && !status(values.status)
    || values.category !== undefined && (!text(values.category) || values.category.length > 60)
    || values.favorite !== undefined && typeof values.favorite !== 'boolean'
    || values.history !== undefined && !['current', 'all'].includes(values.history)
    || values.recent !== undefined && typeof values.recent !== 'boolean'
    || values.mine !== undefined && typeof values.mine !== 'boolean')) throw new Error('搜索或筛选参数无效。');
  return {...query, ...(catalog && values.search !== undefined ? {search: values.search.trim()} : {})};
}

function queryString(query: DataCatalogQuery | DataRowsQuery): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) if (value !== undefined) params.set(key, String(value));
  const result = params.toString();
  return result ? '?' + result : '';
}

function validatedUpdate(value: DataAssetUpdate): DataAssetUpdate {
  if (!record(value) || Object.keys(value).some(key => !['revision', 'name', 'description', 'status', 'category'].includes(key))
    || !count(value.revision) || !status(value.status)) throw new Error('资产配置参数无效，请重新核对。');
  if (!text(value.name) || !value.name.trim() || value.name.trim().length > 120) throw new Error('资产名称需要填写，最多 120 字。');
  if (!text(value.description) || value.description.length > 2000) throw new Error('资产说明最多 2000 字。');
  if (!text(value.category) || value.category.length > 60) throw new Error('资产分组最多 60 字。');
  return {...value, name: value.name.trim(), category: value.category.trim()};
}

function validatedRegistration(value:RegisterParsedFilesInput):RegisterParsedFilesInput {
  if(!record(value)||![5,6].includes(Object.keys(value).length)||Object.keys(value).some(key=>!['requestId','taskId','taskRevision','modelRevision','files','previousAssetId'].includes(key))
    ||value.previousAssetId!==undefined&&(!nonempty(value.previousAssetId)||value.previousAssetId.length>1500)
    ||![value.requestId,value.taskId].every(v=>nonempty(v)&&v.length<=100)||!count(value.taskRevision)||!count(value.modelRevision)||!Array.isArray(value.files)||!value.files.length||value.files.length>4
    ||new Set(value.files.map(f=>f?.fileId)).size!==value.files.length||value.files.some(f=>!record(f)||Object.keys(f).length!==3||Object.keys(f).some(k=>!['fileId','sheets','includeDocument'].includes(k))||!nonempty(f.fileId)||f.fileId.length>100||typeof f.includeDocument!=='boolean'||!Array.isArray(f.sheets)||f.sheets.length>100||new Set(f.sheets).size!==f.sheets.length||f.sheets.some(s=>!text(s)||!s.length||s.length>200||s.includes('\0'))||!f.sheets.length&&!f.includeDocument))throw Error('文件登记参数无效，请核对任务和工作表。');
  return structuredClone(value);
}
function validRegistration(value:unknown,input:RegisterParsedFilesInput):value is ParsedFilesRegistration {
 if(!record(value)||value.requestId!==input.requestId||value.taskId!==input.taskId||value.taskRevision!==input.taskRevision+1||!count(value.modelRevision)||![input.modelRevision,input.modelRevision+1].includes(value.modelRevision)||!Array.isArray(value.registered)||value.registered.length!==input.files.length)return false;
 const seen=new Set<string>();
 return value.registered.every(r=>{
  if(!record(r)||!nonempty(r.fileId)||seen.has(r.fileId)||!text(r.dataSetId)||!/^[a-f0-9]{64}$/.test(r.dataSetId))return false;seen.add(r.fileId);
  const selected=input.files.find(f=>f.fileId===r.fileId);if(!selected||r.sourceId!==(selected.sheets.length?'file-'+r.dataSetId.slice(0,24):null)||!Array.isArray(r.assetIds)||r.assetIds.length!==selected.sheets.length+Number(selected.includeDocument)||!r.assetIds.every(nonempty)||new Set(r.assetIds).size!==r.assetIds.length||!Array.isArray(r.entities)||r.entities.length!==selected.sheets.length)return false;
  const expected=selected.sheets.map(sheet=>r.dataSetId+'.t.'+btoa(String.fromCharCode(...new TextEncoder().encode(sheet))).replaceAll('+','-').replaceAll('/','_').replaceAll('=',''));if(selected.includeDocument)expected.push(r.dataSetId+'.d');
  if(expected.some(id=>!(r.assetIds as string[]).includes(id)))return false;
  const sheets=new Set<string>();return r.entities.every(e=>{if(!record(e)||!text(e.sheet)||e.id!==e.sheet||!selected.sheets.includes(e.sheet)||sheets.has(e.sheet)||!Array.isArray(e.fields)||!e.fields.length||!e.fields.every(nonempty)||new Set(e.fields).size!==e.fields.length)return false;sheets.add(e.sheet);return true;});
 });
}
function assetPath(id: string): string {
  if (!nonempty(id)) throw new Error('资产标识无效，请重新选择。');
  return '/assets/' + encodeURIComponent(id);
}

const invalidResponse = () => Object.assign(new Error('数据服务返回的内容无效或与请求不一致，请重新读取。'), {code: 'INVALID_DATA_RESPONSE'});
const queryOperators=['eq','contains','gt','gte','lt','lte','notEmpty'] as const;
function validatedDataQuery(input:unknown):DataQueryInput{
 if(input===undefined)return {};
 if(!record(input)||Object.keys(input).some(key=>!['filters','sort','aggregate','page','pageSize'].includes(key)))throw new Error('查询参数无效。');
 if(input.filters!==undefined&&(!Array.isArray(input.filters)||input.filters.length>20||input.filters.some(filter=>!record(filter)||Object.keys(filter).some(key=>!['columnId','op','value'].includes(key))||!nonempty(filter.columnId)||!queryOperators.includes(filter.op as never)||(filter.op==='notEmpty'?filter.value!==undefined:!text(filter.value)||filter.value.length>200))))throw new Error('过滤条件无效。');
 if(input.sort!==undefined&&(!record(input.sort)||Object.keys(input.sort).some(key=>!['columnId','direction'].includes(key))||!nonempty(input.sort.columnId)||!['asc','desc'].includes(String(input.sort.direction))))throw new Error('排序条件无效。');
 if(input.aggregate!==undefined&&(!record(input.aggregate)||Object.keys(input.aggregate).some(key=>!['kind','columnId'].includes(key))||!['count','sum','avg','min','max'].includes(String(input.aggregate.kind))||(input.aggregate.kind!=='count'&&!nonempty(input.aggregate.columnId))))throw new Error('聚合条件无效。');
 if(input.page!==undefined&&(!count(input.page)||input.page<1||input.page>1_000_000)||input.pageSize!==undefined&&(!count(input.pageSize)||input.pageSize<1||input.pageSize>100))throw new Error('分页参数无效。');
 return input as DataQueryInput;
}
function validQueryResult(value:unknown,id:string,query:DataQueryInput):value is DataQueryResult{
 if(!record(value)||value.assetId!==id||!scope(value.scope)||typeof value.complete!=='boolean'||!validColumns(value.columns)||!Array.isArray(value.rows)||!validPagination(value.pagination,value.rows.length,100,{page:query.page??1,pageSize:query.pageSize??20}))return false;
 const columns=value.columns;let previous=0;
 if(!value.rows.every(row=>{if(!record(row)||!count(row.row)||row.row<=previous||!Array.isArray(row.values)||row.values.length!==columns.length||!row.values.every(text))return false;previous=row.row;return true;}))return false;
 if(value.aggregate!==null){const aggregate=value.aggregate;if(!record(aggregate)||!['count','sum','avg','min','max'].includes(String(aggregate.kind))||aggregate.columnId!==null&&!nonempty(aggregate.columnId)||aggregate.value!==null&&(typeof aggregate.value!=='number'||!Number.isFinite(aggregate.value))||!count(aggregate.invalidRows))return false;}
 return true;
}
const tooLarge = () => Object.assign(new Error('本页数据过大，请缩小每页数量后重新读取。'), {code: 'DATA_RESPONSE_TOO_LARGE'});

async function boundedJson(response: Response, signal?: AbortSignal): Promise<unknown> {
  const length = response.headers.get('Content-Length');
  if (length !== null && Number(length) > RESPONSE_LIMIT) { await response.body?.cancel(); throw tooLarge(); }
  if (!response.body) return null;
  const reader = response.body.getReader(), decoder = new TextDecoder('utf-8', {fatal: true});
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal?.addEventListener('abort', cancel, {once: true});
  let size = 0, body = '';
  try {
    while (true) {
      signal?.throwIfAborted();
      const {done, value} = await reader.read();
      signal?.throwIfAborted();
      if (done) break;
      size += value.byteLength;
      if (size > RESPONSE_LIMIT) { await reader.cancel(); throw tooLarge(); }
      body += decoder.decode(value, {stream: true});
    }
    body += decoder.decode();
    try { return JSON.parse(body); } catch { return null; }
  } finally {
    signal?.removeEventListener('abort', cancel); reader.releaseLock();
  }
}

/** The API is the only authority for data assets, their rows and saved configuration. */
export function createHttpDataService(options: {fetch?: typeof globalThis.fetch; baseUrl?: string} = {}): DataService {
  const fetcher = options.fetch ?? globalThis.fetch, base = (options.baseUrl ?? '/metaontoos-platform/data-api').replace(/\/$/, '');
  if (!/^\/(?!\/)[^?#]*$/.test(base) || base.includes('\\')) throw new Error('数据服务必须使用同源路径。');
  async function request(path: string, method: 'GET' | 'PUT' | 'POST' | 'DELETE', body?: unknown, signal?: AbortSignal): Promise<unknown> {
    signal?.throwIfAborted();
    const response = await fetcher(base + path, {method, credentials: 'same-origin', cache: 'no-store', signal,
      headers: {Accept: 'application/json', ...(body ? {'Content-Type': 'application/json'} : {})},
      ...(body ? {body: JSON.stringify(body)} : {})});
    const value = await boundedJson(response, signal);
    signal?.throwIfAborted();
    if (!response.ok) throw Object.assign(new Error(record(value) && text(value.message) && value.message.length <= 1000
      ? value.message : `数据服务请求失败（${response.status}），请重试；当前输入仍保留。`), {
      status: response.status, code: record(value) && text(value.code) ? value.code : 'DATA_API_UNAVAILABLE',
    });
    return value;
  }
  return {
    async register(input,signal){
      const captured=validatedRegistration(input),value=await request('/registrations','POST',captured,signal);
      if(!validRegistration(value,captured))throw invalidResponse();return value;
    },
    async operations(input, signal) {
      const limit = input?.limit ?? 20;
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) throw Object.assign(new Error('运行数量无效。'), {code: 'INVALID_DATA_REQUEST'});
      const value = await request('/operations' + (limit === 20 ? '' : '?limit=' + limit), 'GET', undefined, signal);
      if (!validOperationList(value, limit)) throw invalidResponse();
      return value;
    },
    async serviceCalls(input, signal) {
      const limit = input?.limit ?? 50;
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw Object.assign(new Error('调用证据数量无效。'), {code: 'INVALID_DATA_REQUEST'});
      const value = await request('/service-calls' + (limit === 50 ? '' : '?limit=' + limit), 'GET', undefined, signal);
      if (!validServiceCalls(value, limit)) throw invalidResponse();
      return value;
    },
    async exportColumnar(assetId, signal) {
      const value = await request(assetPath(assetId) + '/columnar', 'POST', {}, signal);
      if (!validColumnarSnapshot(value) || value.sourceKind !== 'asset' || value.sourceId !== assetId) throw invalidResponse();
      return value;
    },
    async createColumnar(input, signal) {
      const source = validatedColumnarCreate(input);
      const value = await request('/columnar', 'POST', source, signal);
      const sourceId = source.sourceKind === 'asset' ? source.assetId : source.sourceKind === 'dataset' ? source.datasetId : source.mappingRunId;
      if (!validColumnarSnapshot(value) || value.sourceKind !== source.sourceKind || value.sourceId !== sourceId) throw invalidResponse();
      return value;
    },
    async columnar(query, signal) {
      const sourceKind = query?.sourceKind;
      if (sourceKind !== undefined && !validColumnarKind(sourceKind)) throw Object.assign(new Error('列式快照来源类型无效。'), {code: 'INVALID_DATA_REQUEST'});
      const value = await request('/columnar' + (sourceKind ? '?sourceKind=' + encodeURIComponent(sourceKind) : ''), 'GET', undefined, signal);
      if (!validColumnarList(value)) throw invalidResponse();
      return value;
    },
    async queryColumnar(id, input, signal) {
      if (!columnarId(id)) throw Object.assign(new Error('列式快照标识无效。'), {code: 'INVALID_DATA_REQUEST'});
      const query = validatedDataQuery(input);
      const value = await request('/columnar/' + id + '/query', 'POST', query, signal);
      if (!validColumnarQueryResult(value, id, query)) throw invalidResponse();
      return value;
    },
    async deleteColumnar(id, signal) {
      if (!columnarId(id)) throw Object.assign(new Error('列式快照标识无效。'), {code: 'INVALID_DATA_REQUEST'});
      const value = await request('/columnar/' + id, 'DELETE', undefined, signal);
      if (!validColumnarDelete(value, id)) throw invalidResponse();
      return value;
    },
    async verifyColumnar(id, signal) {
      if (!columnarId(id)) throw Object.assign(new Error('列式快照标识无效。'), {code: 'INVALID_DATA_REQUEST'});
      const value = await request('/columnar/' + id + '/verify', 'POST', {}, signal);
      if (!validColumnarVerification(value)) throw invalidResponse();
      return value;
    },
    async computeDefinitions(signal) {
      const value = await request('/compute/definitions', 'GET', undefined, signal);
      if (!validComputeDefinitionList(value)) throw invalidResponse();
      return value;
    },
    async computeDefinition(id, signal) {
      if (!columnarId(id)) throw Object.assign(new Error('计算定义标识无效。'), {code: 'INVALID_DATA_REQUEST'});
      const value = await request('/compute/definitions/' + id, 'GET', undefined, signal);
      if (!validComputeDefinitionView(value) || value.id !== id) throw invalidResponse();
      return value;
    },
    async createComputeDefinition(input, signal) {
      const body = validatedComputeDefinitionCreate(input);
      const value = await request('/compute/definitions', 'POST', body, signal);
      if (!validComputeDefinitionView(value) || value.name !== body.name || value.revision !== 1 || value.status !== 'active') throw invalidResponse();
      return value;
    },
    async updateComputeDefinition(id, input, signal) {
      if (!columnarId(id)) throw Object.assign(new Error('计算定义标识无效。'), {code: 'INVALID_DATA_REQUEST'});
      const body = validatedComputeDefinitionUpdate(input);
      const value = await request('/compute/definitions/' + id, 'PUT', body, signal);
      if (!validComputeDefinitionView(value) || value.id !== id || value.revision !== body.revision + 1
        || body.name !== undefined && value.name !== body.name || body.status !== undefined && value.status !== body.status) throw invalidResponse();
      return value;
    },
    async deleteComputeDefinition(id, signal) {
      if (!columnarId(id)) throw Object.assign(new Error('计算定义标识无效。'), {code: 'INVALID_DATA_REQUEST'});
      const value = await request('/compute/definitions/' + id, 'DELETE', undefined, signal);
      if (!validComputeDefinitionDelete(value, id)) throw invalidResponse();
      return value;
    },
    async runComputeDefinition(id, input, signal) {
      if (!columnarId(id)) throw Object.assign(new Error('计算定义标识无效。'), {code: 'INVALID_DATA_REQUEST'});
      const body = validatedComputeRunInput(input);
      const value = await request('/compute/definitions/' + id + '/runs', 'POST', body, signal);
      if (!validComputeRun(value) || value.definitionId !== id) throw invalidResponse();
      return value;
    },
    async computeRuns(query, signal) {
      const input = query ?? {};
      if (!record(input) || Object.keys(input).some(key => !['definitionId', 'limit'].includes(key)))
        throw Object.assign(new Error('运行记录筛选参数无效。'), {code: 'INVALID_DATA_REQUEST'});
      const definitionId = input.definitionId, limit = input.limit;
      if (definitionId !== undefined && !columnarId(definitionId)
        || limit !== undefined && (typeof limit !== 'number' || !Number.isSafeInteger(limit) || limit < 1 || limit > 50))
        throw Object.assign(new Error('运行记录筛选参数无效。'), {code: 'INVALID_DATA_REQUEST'});
      const params = new URLSearchParams();
      if (definitionId !== undefined) params.set('definitionId', definitionId);
      if (limit !== undefined && limit !== 50) params.set('limit', String(limit));
      const value = await request('/compute/runs' + (params.size ? '?' + params.toString() : ''), 'GET', undefined, signal);
      if (!validComputeRunList(value)) throw invalidResponse();
      return value;
    },
    async computeRun(id, signal) {
      if (!columnarId(id)) throw Object.assign(new Error('计算运行标识无效。'), {code: 'INVALID_DATA_REQUEST'});
      const value = await request('/compute/runs/' + id, 'GET', undefined, signal);
      if (!validComputeRun(value) || value.id !== id) throw invalidResponse();
      return value;
    },
    async metricDefinitions(signal) {
      const value = await request('/metrics', 'GET', undefined, signal);
      if (!validMetricDefinitionList(value)) throw invalidResponse();
      return value;
    },
    async metricDefinition(id, signal) {
      if (!metricId(id)) throw Object.assign(new Error('指标定义标识无效。'), {code: 'INVALID_DATA_REQUEST'});
      const value = await request('/metrics/' + id, 'GET', undefined, signal);
      if (!validMetricDefinitionDetail(value, id)) throw invalidResponse();
      return value;
    },
    async createMetricDefinition(input, signal) {
      const body = validatedMetricDefinitionCreate(input);
      const value = await request('/metrics', 'POST', body, signal);
      if (!validMetricDefinitionView(value) || value.name !== body.name || value.revision !== 1 || value.status !== 'active') throw invalidResponse();
      return value;
    },
    async updateMetricDefinition(id, input, signal) {
      if (!metricId(id)) throw Object.assign(new Error('指标定义标识无效。'), {code: 'INVALID_DATA_REQUEST'});
      const body = validatedMetricDefinitionUpdate(input);
      const value = await request('/metrics/' + id, 'PUT', body, signal);
      if (!validMetricDefinitionView(value) || value.id !== id || value.revision !== body.revision + 1
        || body.name !== undefined && value.name !== body.name || body.status !== undefined && value.status !== body.status) throw invalidResponse();
      return value;
    },
    async metricVersions(id, signal) {
      if (!metricId(id)) throw Object.assign(new Error('指标定义标识无效。'), {code: 'INVALID_DATA_REQUEST'});
      const value = await request('/metrics/' + id + '/versions', 'GET', undefined, signal);
      if (!record(value) || !Array.isArray(value.items) || value.items.length > 50 || !value.items.every(validMetricVersionSummary)) throw invalidResponse();
      return value as {items: MetricVersionSummary[]};
    },
    async metricVersion(id, revision, signal) {
      if (!metricId(id) || !count(revision) || revision < 1) throw Object.assign(new Error('指标版本参数无效。'), {code: 'INVALID_DATA_REQUEST'});
      const value = await request('/metrics/' + id + '/versions/' + revision, 'GET', undefined, signal);
      if (!validMetricVersion(value, revision)) throw invalidResponse();
      return value;
    },
    async queryMetric(id, input, signal) {
      if (!metricId(id)) throw Object.assign(new Error('指标定义标识无效。'), {code: 'INVALID_DATA_REQUEST'});
      const body = validatedMetricQuery(input);
      const value = await request('/metrics/' + id + '/query', 'POST', body, signal);
      if (!validMetricQueryResult(value)) throw invalidResponse();
      return value;
    },
    async diffMetricVersions(id, from, to, signal) {
      if (!metricId(id) || !count(from) || from < 1 || !count(to) || to < 1) throw Object.assign(new Error('指标版本参数无效。'), {code: 'INVALID_DATA_REQUEST'});
      const value = await request('/metrics/' + id + '/versions/' + from + '/diff/' + to, 'GET', undefined, signal);
      if (!validMetricVersionDiff(value, from, to)) throw invalidResponse();
      return value;
    },
    async checkMetricConsistency(id, input, signal) {
      if (!metricId(id)) throw Object.assign(new Error('指标定义标识无效。'), {code: 'INVALID_DATA_REQUEST'});
      const body = record(input) ? input : {};
      if (Object.keys(body).some(key => !['a', 'b', 'filters', 'groupBy', 'limit', 'timeRange'].includes(key))
        || body.a !== undefined && (!count(body.a) || body.a < 1)
        || body.b !== undefined && (!count(body.b) || body.b < 1)
        || body.filters !== undefined && (!Array.isArray(body.filters) || body.filters.length > 20 || !body.filters.every(validMetricFilter))
        || body.groupBy !== undefined && (!Array.isArray(body.groupBy) || body.groupBy.length > 20 || !body.groupBy.every(computeRef) || new Set(body.groupBy).size !== body.groupBy.length)
        || body.limit !== undefined && (!count(body.limit) || body.limit < 1 || body.limit > 1000)
        || body.timeRange !== undefined && !validMetricTimeRange(body.timeRange))
        throw Object.assign(new Error('指标一致性对比参数无效。'), {code: 'INVALID_DATA_REQUEST'});
      const value = await request('/metrics/' + id + '/consistency', 'POST', body, signal);
      if (!validMetricConsistency(value)) throw invalidResponse();
      return value;
    },
    async dataServices(signal) {
      const value = await request('/services', 'GET', undefined, signal);
      if (!validServiceList(value)) throw invalidResponse();
      return value;
    },
    async dataService(id, signal) {
      if (!serviceUuid(id)) throw Object.assign(new Error('数据服务标识无效。'), {code: 'INVALID_DATA_REQUEST'});
      const value = await request('/services/' + id, 'GET', undefined, signal);
      if (!validServiceDetail(value, id)) throw invalidResponse();
      return value;
    },
    async createDataService(input, signal) {
      const body = validatedServiceCreate(input);
      const value = await request('/services', 'POST', body, signal);
      if (!validServiceView(value) || value.name !== body.name || value.revision !== 1 || value.status !== 'draft') throw invalidResponse();
      return value;
    },
    async updateDataService(id, input, signal) {
      if (!serviceUuid(id)) throw Object.assign(new Error('数据服务标识无效。'), {code: 'INVALID_DATA_REQUEST'});
      const body = validatedServiceUpdate(input);
      const value = await request('/services/' + id, 'PUT', body, signal);
      if (!validServiceView(value) || value.id !== id || value.revision !== body.revision + 1
        || body.name !== undefined && value.name !== body.name) throw invalidResponse();
      return value;
    },
    async publishDataService(id, signal) {
      if (!serviceUuid(id)) throw Object.assign(new Error('数据服务标识无效。'), {code: 'INVALID_DATA_REQUEST'});
      const value = await request('/services/' + id + '/publish', 'POST', {}, signal);
      if (!validServiceDetail(value, id) || value.status !== 'published' || value.publishedAt === null) throw invalidResponse();
      if (!value.recentVersions.some(version => version.revision === value.revision)) throw invalidResponse();
      return value;
    },
    async retireDataService(id, signal) {
      if (!serviceUuid(id)) throw Object.assign(new Error('数据服务标识无效。'), {code: 'INVALID_DATA_REQUEST'});
      const value = await request('/services/' + id + '/retire', 'POST', {}, signal);
      if (!validServiceView(value) || value.id !== id || value.status !== 'retired') throw invalidResponse();
      return value;
    },
    async serviceConsumers(id, signal) {
      if (!serviceUuid(id)) throw Object.assign(new Error('数据服务标识无效。'), {code: 'INVALID_DATA_REQUEST'});
      const value = await request('/services/' + id + '/consumers', 'GET', undefined, signal);
      if (!validServiceConsumerList(value) || !value.items.every(item => item.serviceId === id)) throw invalidResponse();
      return value;
    },
    async registerServiceConsumer(id, input, signal) {
      if (!serviceUuid(id)) throw Object.assign(new Error('数据服务标识无效。'), {code: 'INVALID_DATA_REQUEST'});
      const body = validatedServiceConsumerRegister(input ?? {});
      const value = await request('/services/' + id + '/consumers', 'POST', body, signal);
      if (!validServiceConsumer(value) || value.serviceId !== id || value.status !== 'pending'
        || body.consumerId !== undefined && value.consumerId !== body.consumerId
        || body.quotaPerHour !== undefined && value.quotaPerHour !== body.quotaPerHour) throw invalidResponse();
      return value;
    },
    async approveServiceConsumer(id, consumerId, signal) {
      if (!serviceUuid(id) || !serviceConsumerKey(consumerId)) throw Object.assign(new Error('数据服务或消费方标识无效。'), {code: 'INVALID_DATA_REQUEST'});
      const value = await request('/services/' + id + '/consumers/' + encodeURIComponent(consumerId) + '/approve', 'POST', {}, signal);
      if (!validServiceConsumer(value) || value.serviceId !== id || value.consumerId !== consumerId || value.status !== 'active') throw invalidResponse();
      return value;
    },
    async revokeServiceConsumer(id, consumerId, signal) {
      if (!serviceUuid(id) || !serviceConsumerKey(consumerId)) throw Object.assign(new Error('数据服务或消费方标识无效。'), {code: 'INVALID_DATA_REQUEST'});
      const value = await request('/services/' + id + '/consumers/' + encodeURIComponent(consumerId) + '/revoke', 'POST', {}, signal);
      if (!validServiceConsumer(value) || value.serviceId !== id || value.consumerId !== consumerId || value.status !== 'revoked') throw invalidResponse();
      return value;
    },
    async invokeDataService(id, input, signal) {
      if (!serviceUuid(id)) throw Object.assign(new Error('数据服务标识无效。'), {code: 'INVALID_DATA_REQUEST'});
      const body = validatedServiceInvoke(input);
      const value = await request('/services/' + id + '/invoke', 'POST', body, signal);
      if (!validServiceInvokeResult(value) || value.invocation.serviceId !== id || value.invocation.requestId !== body.requestId) throw invalidResponse();
      return value;
    },
    async serviceInvocations(id, query, signal) {
      if (!serviceUuid(id)) throw Object.assign(new Error('数据服务标识无效。'), {code: 'INVALID_DATA_REQUEST'});
      const input = validatedServiceInvocationQuery(query ?? {});
      const params = new URLSearchParams();
      if (input.page !== undefined && input.page !== 1) params.set('page', String(input.page));
      if (input.pageSize !== undefined && input.pageSize !== 20) params.set('pageSize', String(input.pageSize));
      if (input.from !== undefined) params.set('from', input.from);
      if (input.to !== undefined) params.set('to', input.to);
      if (input.consumerId !== undefined) params.set('consumerId', input.consumerId);
      if (input.status !== undefined) params.set('status', input.status);
      const value = await request('/services/' + id + '/invocations' + (params.size ? '?' + params.toString() : ''), 'GET', undefined, signal);
      if (!validServiceInvocationList(value) || !value.items.every(item => item.serviceId === id)) throw invalidResponse();
      return value;
    },
    async governance(input, signal) {
      const hours = input?.staleAfterHours ?? 24;
      if (!Number.isSafeInteger(hours) || hours < 1 || hours > 720) throw Object.assign(new Error('时效阈值无效。'), {code: 'INVALID_DATA_REQUEST'});
      const value = await request('/governance' + (hours === 24 ? '' : '?staleAfterHours=' + hours), 'GET', undefined, signal);
      if (!validGovernance(value)) throw invalidResponse();
      return value;
    },
    async list(input, signal) {
      const query = validatedQuery(input, 50, true), value = await request('/assets' + queryString(query), 'GET', undefined, signal);
      if (!validCatalog(value, query)) throw invalidResponse();
      return value;
    },
    async get(id, signal) {
      const value = await request(assetPath(id), 'GET', undefined, signal);
      if (!validDetail(value, id)) throw invalidResponse();
      return value;
    },
    async impact(id, query = {}, signal) {
      if (!nonempty(id) || id.length > 1500) throw Object.assign(new Error('资产标识无效，请重新选择。'), {code: 'INVALID_DATA_REQUEST'});
      if (!record(query) || Object.keys(query).some(key => !['modelId', 'version'].includes(key))) throw Object.assign(new Error('影响分析查询参数无效。'), {code: 'INVALID_DATA_REQUEST'});
      const typed = query as DataImpactQuery;
      if (typed.modelId !== undefined && !semanticId(typed.modelId) || typed.version !== undefined && !semanticId(typed.version)
        || typed.version !== undefined && typed.modelId === undefined) throw Object.assign(new Error('模型筛选参数无效。'), {code: 'INVALID_DATA_REQUEST'});
      const params = new URLSearchParams();
      if (typed.modelId !== undefined) params.set('modelId', typed.modelId);
      if (typed.version !== undefined) params.set('version', typed.version);
      const value = await request(assetPath(id) + '/impact' + (params.size ? '?' + params.toString() : ''), 'GET', undefined, signal);
      if (!validImpact(value, id)) throw invalidResponse();
      return value;
    },
    async modelImpact(input, signal) {
      if (!record(input)) throw Object.assign(new Error('模型影响分析请求无效。'), {code: 'INVALID_DATA_REQUEST'});
      const {modelId, version, candidateDefinition} = input as DataModelImpactRequest;
      if (!semanticId(modelId) || !semanticId(version)) throw Object.assign(new Error('模型标识或版本无效，请先保存草稿。'), {code: 'INVALID_DATA_REQUEST'});
      if (!record(candidateDefinition)) throw Object.assign(new Error('候选模型定义无效。'), {code: 'INVALID_MODEL_DEFINITION'});
      if (JSON.stringify(candidateDefinition).length > 512 * 1024) throw Object.assign(new Error('候选模型定义超过 512 KiB。'), {code: 'MODEL_IMPACT_TOO_LARGE'});
      const value = await request('/impact/model', 'POST', {modelId, version, candidateDefinition}, signal);
      if (!validModelImpact(value, modelId, version)) throw invalidResponse();
      return value;
    },
    async rows(id, input, signal) {
      const query = validatedQuery(input, 100), value = await request(assetPath(id) + '/rows' + queryString(query), 'GET', undefined, signal);
      if (!validRows(value, id, query)) throw invalidResponse();
      return value;
    },
    async query(id, input, signal) {
      const query = validatedDataQuery(input), value = await request(assetPath(id) + '/query', 'POST', query, signal);
      if (!validQueryResult(value, id, query)) throw invalidResponse();
      return value;
    },
    async save(id, input, signal) {
      const update = validatedUpdate(input), value = await request(assetPath(id), 'PUT', update, signal);
      if (!validDetail(value, id)) throw invalidResponse();
      if (value.asset.revision !== update.revision + 1 || value.asset.name !== update.name || value.asset.description !== update.description || value.asset.status !== update.status || value.asset.category !== update.category)
        throw Object.assign(new Error('资产配置保存读回不一致，无法确认保存结果；当前输入仍保留。'), {code: 'DATA_SAVE_READBACK_MISMATCH'});
      return value;
    },
    async favorite(id, value, signal) {
      const result = await request(assetPath(id) + '/favorite', 'POST', {favorite: value}, signal);
      if (!record(result) || typeof result.favorite !== 'boolean' || result.favorite !== value) throw invalidResponse();
      return {favorite: result.favorite};
    },
    async versions(id, signal) {
      const value = await request(assetPath(id) + '/versions', 'GET', undefined, signal);
      if (!record(value) || !Array.isArray(value.items)
        || !value.items.every(item => record(item) && nonempty(item.assetId) && text(item.name) && count(item.rowCount)
          && (item.createdAt === '' || timestamp(item.createdAt)) && typeof item.current === 'boolean')
        || value.items.filter(item => item.current).length !== 1) throw invalidResponse();
      return value as {items: {assetId: string; name: string; rowCount: number; createdAt: string; current: boolean}[]};
    },
    async notifications(query={},signal) {
      const value=await request('/notifications'+notificationParams(query),'GET',undefined,signal);
      if(!validNotificationList(value))throw invalidResponse();
      return value;
    },
    async readNotification(id,signal) {
      if(!integrationUuid(id))throw new Error('通知标识无效。');
      const value=await request('/notifications/'+id+'/read','POST',{},signal);
      if(!validNotification(value)||value.id!==id||value.status==='unread')throw invalidResponse();
      return value;
    },
    async readAllNotifications(signal) {
      const value=await request('/notifications/read-all','POST',{},signal);
      if(!record(value)||Object.keys(value).length!==1||!count(value.read))throw invalidResponse();
      return value as unknown as DataNotificationReadAll;
    },
    async dismissNotification(id,signal) {
      if(!integrationUuid(id))throw new Error('通知标识无效。');
      const value=await request('/notifications/'+id+'/dismiss','POST',{},signal);
      if(!validNotification(value)||value.id!==id||value.status!=='dismissed')throw invalidResponse();
      return value;
    },
  };
}
