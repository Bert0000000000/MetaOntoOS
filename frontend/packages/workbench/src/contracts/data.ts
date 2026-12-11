import type {DataImpactAnalysis,DataImpactQuery,DataModelImpact,DataModelImpactRequest} from './data-impact.ts';
import type {DataIntegrationAssetInfo} from './data-integration.ts';
export type DataAssetKind='table'|'document';
export type DataAssetStatus='active'|'disabled';
export interface DataAsset {
  id:string;datasetId:string;kind:DataAssetKind;sheet:string;name:string;description:string;
  sourceName:string;rowCount:number;columnCount:number;status:DataAssetStatus;revision:number;
  createdAt:string;updatedAt:string|null;scope:'original'|'saved-sample';category:string;owner:string;favorite:boolean;
}
export interface DataColumn {id:string;column:number;name:string;types:Record<string,number>}
export interface DataPagination {page:number;pageSize:number;total:number;totalPages:number}
export interface DataCatalogQuery {page?:number;pageSize?:number;search?:string;kind?:DataAssetKind;status?:DataAssetStatus;category?:string;favorite?:boolean;history?:'current'|'all';recent?:boolean;mine?:boolean}
export interface DataCatalog {items:DataAsset[];pagination:DataPagination;summary:{datasets:number;assets:number;storedRows:number};categories:string[]}
export interface DataSourceReference {taskId:string;fileId:string;name:string;entry:'upload'|'conversation'|'data-import';taskStatus:string;fileStatus:string;createdAt:string;originalAvailable:boolean}
export interface DataConsumer {objectId:string;name:string;version:string|null;bindingCount:number}
export interface DataAssetDetail {
  asset:DataAsset;columns:DataColumn[];hiddenColumnCount:number;canEdit:boolean;
  sources:DataSourceReference[];omittedSources:number;consumers:DataConsumer[];consumersRestricted:boolean;omittedConsumers:number;
  indexBuilds:{status:string;count:number}[];
  integration?:DataIntegrationAssetInfo;
}
export interface DataRowsQuery {page?:number;pageSize?:number;search?:string}
export interface DataRowPage {assetId:string;columns:DataColumn[];rows:{row:number;values:string[]}[];pagination:DataPagination;scope:'original'|'saved-sample'}
export type DataQueryOperator='eq'|'contains'|'gt'|'gte'|'lt'|'lte'|'notEmpty';
export interface DataQueryFilter {columnId:string;op:DataQueryOperator;value?:string}
export interface DataQueryInput {filters?:DataQueryFilter[];sort?:{columnId:string;direction:'asc'|'desc'};aggregate?:{kind:'count'|'sum'|'avg'|'min'|'max';columnId?:string};page?:number;pageSize?:number}
export interface DataQueryResult {assetId:string;columns:DataColumn[];rows:{row:number;values:string[]}[];pagination:DataPagination;aggregate:{kind:string;columnId:string|null;value:number|null;invalidRows:number}|null;scope:'original'|'saved-sample';complete:boolean}
export interface DataAssetUpdate {revision:number;name:string;description:string;status:DataAssetStatus;category:string}
/**
 * Only task selections are caller supplied; dataset identity and coordinates are server resolved.
 *
 * `modelRevision` is the reviewed head revision of the channel in use: the kernel model revision on
 * the kernel-first channel (`modelDigest` is required there) and the PostgreSQL workspace revision
 * on legacy inputs. New clients send `workspaceRevision` explicitly so a legacy server still has the
 * PostgreSQL counter even though `modelRevision` now carries the kernel head revision.
 */
export interface RegisterParsedFilesInput {
  requestId:string;taskId:string;taskRevision:number;modelRevision:number;
  /** Kernel head digest; mandatory on the kernel-first channel, ignored by legacy inputs. */
  modelDigest?:string;
  /** ADR 0024: target object type whose version receives the registered file sources. */
  typeId?:string;
  /** PostgreSQL workspace revision (business metadata), explicit for cross-channel compatibility. */
  workspaceRevision?:number;
  files:{fileId:string;sheets:string[];includeDocument:boolean}[];previousAssetId?:string;
}
export interface ParsedFilesRegistration {
  requestId:string;taskId:string;taskRevision:number;modelRevision:number;
  /** PostgreSQL workspace revision at applied time; legacy receipts alias `modelRevision`. */
  workspaceRevision?:number;
  /** Which server-side channel produced this receipt. Absent on old backends (treat as legacy). */
  channel?:'legacy'|'kernel-first';
  /** Kernel head version/digest this receipt points at (kernel-first; also set for no-op writes). */
  modelVersion?:string;modelDigest?:string;
  /** Present when the registration appended a kernel draft; absent for a document-only no-op. */
  kernel?:{version:string;revision:number;digest:string;receipt:{kind:string;entityId:string;revision:number}};
  registered:{fileId:string;sourceId:string|null;dataSetId:string;assetIds:string[];entities:{id:string;sheet:string;fields:string[]}[]}[];
}
export interface AssetVersion {assetId:string;name:string;rowCount:number;createdAt:string;current:boolean}
export interface DataCoverageItem {objectId:string;objectName:string;propertyId:string;propertyName:string;required:boolean;coveredBy:'binding'|'value-rule'|null}
export interface DataCoverageReport {items:DataCoverageItem[];summary:{objects:number;externalProperties:number;covered:number;uncovered:number}}
export interface DataFreshnessItem {id:string;name:string;lastSuccessAt:string|null;ageHours:number|null;stale:boolean}
export interface DataFreshnessReport {items:DataFreshnessItem[];stale:number;staleAfterHours:number}
export interface DataGovernanceReport {
  generatedAt:string;modelSource:'pg-snapshot'|'kernel';modelRevision:number|null;
  coverage:DataCoverageReport|null;coverageReason:string|null;
  freshness:DataFreshnessReport;
}
export type DataOperationSource='mapping'|'integration';
/** One row in the unified run centre: definition, run, attempt and receipt in a single shape. */
export interface DataOperation {
  source:DataOperationSource;id:string;kind:string;status:string;label:string;attempt:number;
  operationId:string|null;at:string;rowCount:number|null;problem:string|null;
}
export interface DataOperationList {items:DataOperation[];limit:number}
export interface DataServiceCall {id:string;at:string;principalId:string;surface:'semantic'|'kernel';method:string;path:string;status:number;durationMs:number;operationId:string|null}
export interface DataServiceCallList {items:DataServiceCall[];limit:number}
/** In-app inbox for run failures, stale datasets and failed quality evaluations (T6.4). */
export type DataNotificationKind='run-failed'|'dataset-stale'|'quality-failed';
export type DataNotificationSeverity='warning'|'critical';
export type DataNotificationStatus='unread'|'read'|'dismissed';
export interface DataNotification {
  id:string;kind:DataNotificationKind;severity:DataNotificationSeverity;title:string;
  /** Bounded identifiers/counts only; never credentials or source row values. */
  detail:Record<string,unknown>;datasetId:string|null;runId:string|null;
  status:DataNotificationStatus;createdAt:string;readAt:string|null;
}
export interface DataNotificationQuery {limit?:number;status?:DataNotificationStatus;kind?:DataNotificationKind;cursor?:string}
export interface DataNotificationList {
  items:DataNotification[];nextCursor:string|null;unreadCount:number;
  /** The stale scan worker is disabled by default; the UI states this explicitly. */
  staleCheck:{enabled:boolean;intervalMs:number};
}
export interface DataNotificationReadAll {read:number}
export interface DataColumnarColumn {id:string;name:string;type:'string'|'number'|'boolean'}
export type DataColumnarSourceKind='asset'|'dataset'|'mapping-result'|'compute-result';
/** Snapshot creation sources: a table asset, an integration dataset's committed rows, or a committed mapping run. */
export type DataColumnarCreateInput=
  |{sourceKind:'asset';assetId:string}
  |{sourceKind:'dataset';datasetId:string}
  |{sourceKind:'mapping-result';mappingRunId:string};
export interface DataColumnarSnapshot {
  id:string;sourceKind:DataColumnarSourceKind;sourceId:string;sourceName:string;
  sha256:string;storageKey:string;rowCount:number;columns:DataColumnarColumn[];
  createdAt:string;verifiedAt:string|null;verifiedSha256:string|null;
}
export interface DataColumnarList {items:DataColumnarSnapshot[]}
export interface DataColumnarVerification {match:boolean;storedSha:string;recomputedSha:string;rowCount:number;checkedAt:string}
/** The Parquet object is content-addressed and deliberately retained; only the manifest row is removed. */
export interface DataColumnarDeleteReceipt {id:string;deleted:true;objectRetained:true}
export interface DataColumnarListQuery {sourceKind?:DataColumnarSourceKind}
export interface DataColumnarQueryResult {
  snapshotId:string;columns:DataColumnarColumn[];rows:{row:number;values:string[]}[];
  pagination:DataPagination;aggregate:{kind:string;columnId:string|null;value:number|null;invalidRows:number}|null;complete:boolean;
}
export type ComputeDefinitionKind='query'|'join';
export type ComputeSourceKind='asset'|'dataset';
export interface ComputeSource {kind:ComputeSourceKind;id:string}
export type ComputeFilterOp='eq'|'ne'|'gt'|'gte'|'lt'|'lte'|'contains'|'in';
export type ComputeScalar=string|number|boolean;
export interface ComputeFilter {columnId:string;op:ComputeFilterOp;value:ComputeScalar|ComputeScalar[]}
export interface ComputeSort {columnId:string;direction:'asc'|'desc'}
export interface ComputeAggregation {type:'count'|'sum'|'avg'|'min'|'max';columnId?:string;groupBy?:string[]}
/** An equi-join declaration; refs may need a source qualifier (`s0.column-1`) when ids collide. */
export interface ComputeJoin {left:string;right:string}
export interface ComputeDefinition {
  kind:ComputeDefinitionKind;sources:ComputeSource[];fields:string[];filters:ComputeFilter[];sort:ComputeSort[];
  aggregation?:ComputeAggregation;joins?:ComputeJoin[];limit:number;
}
export interface ComputeDefinitionView {
  id:string;name:string;revision:number;definition:ComputeDefinition;digest:string;
  status:'active'|'disabled';createdBy:string;createdAt:string;updatedAt:string;
}
export interface ComputeDefinitionList {items:ComputeDefinitionView[]}
export interface ComputeDefinitionCreateInput {name:string;definition:ComputeDefinition}
export interface ComputeDefinitionUpdateInput {revision:number;name?:string;definition?:ComputeDefinition;status?:'active'|'disabled'}
export interface ComputeDefinitionDeleteReceipt {id:string;deleted:true}
export interface ComputeEvidenceSource {kind:ComputeSourceKind;id:string;name:string;rowCount:number;columnCount:number}
export interface ComputeEvidence {
  requestId:string;definition:{id:string;revision:number;digest:string};
  /** The exact definition JSON frozen when the run was created (old revisions are not queried later). */
  definitionSnapshot?:ComputeDefinition;
  sources:ComputeEvidenceSource[];
  compiled:{kind:ComputeDefinitionKind;limit:number;fieldCount:number;filterCount:number;sortCount:number;joinCount:number;aggregation:boolean};
  output?:{columns:DataColumnarColumn[];rowCount:number;sha256:string;storageKey:string};
  durationMs:number;error?:{code:string;message:string};
}
export interface ComputeRun {
  id:string;definitionId:string;definitionRevision:number;definitionDigest:string;
  status:'pending'|'running'|'succeeded'|'failed';requestDigest:string;
  resultSnapshotId:string|null;resultRowCount:number|null;errorCode:string|null;
  evidence:ComputeEvidence;createdAt:string;finishedAt:string|null;
}
export interface ComputeRunList {items:ComputeRun[]}
export interface ComputeRunInput {requestId:string}
export interface ComputeRunQuery {definitionId?:string;limit?:number}
export type MetricSourceKind='asset'|'dataset';
export interface MetricSource {kind:MetricSourceKind;id:string}
export type MetricMeasureType='count'|'sum'|'avg'|'min'|'max';
/** A named aggregation. `columnId` is required for every type except `count`. */
export interface MetricMeasure {id:string;name:string;type:MetricMeasureType;columnId?:string}
/** A named grouping column; ids are query selectors, never expressions. */
export interface MetricDimension {id:string;name:string;columnId:string}
export type MetricFilterOp='eq'|'ne'|'gt'|'gte'|'lt'|'lte'|'contains'|'in';
export type MetricScalar=string|number|boolean;
export interface MetricFilter {columnId:string;op:MetricFilterOp;value:MetricScalar|MetricScalar[]}
export type MetricGrainUnit='day'|'week'|'month';
/** Optional time axis; the reserved output dimension id is `time`. */
export interface MetricGrain {columnId:string;unit:MetricGrainUnit}
export interface MetricDefinition {
  source:MetricSource;measures:MetricMeasure[];dimensions:MetricDimension[];filters:MetricFilter[];grain?:MetricGrain;
}
export interface MetricDefinitionView {
  id:string;name:string;revision:number;definition:MetricDefinition;digest:string;
  status:'active'|'disabled';createdBy:string;createdAt:string;updatedAt:string;
}
export interface MetricVersionSummary {revision:number;digest:string;createdBy:string;createdAt:string}
export interface MetricVersion {revision:number;definition:MetricDefinition;digest:string;createdBy:string;createdAt:string}
export interface MetricDefinitionDetail extends MetricDefinitionView {recentVersions:MetricVersionSummary[]}
export interface MetricDefinitionList {items:MetricDefinitionView[]}
export interface MetricDefinitionCreateInput {name:string;definition:MetricDefinition}
export interface MetricDefinitionUpdateInput {revision:number;name?:string;definition?:MetricDefinition;status?:'active'|'disabled'}
export type MetricMeasureValues=Record<string,string|null>;
export interface MetricTimeRange {from?:string;to?:string}
/** Callers may only filter declared columns, group by declared dimensions and cap rows. */
export interface MetricQueryInput {
  revision?:number;filters?:MetricFilter[];groupBy?:string[];limit?:number;timeRange?:MetricTimeRange;
}
export interface MetricQueryRow {dimensions:Record<string,string>;measures:MetricMeasureValues}
export interface MetricQueryEvidence {
  definitionRevision:number;digest:string;sourceDigest:string;rowCount:number;matchedRowCount:number;
  groupCount:number;truncated:boolean;generatedAt:string;
}
export interface MetricQueryResult {
  rows:MetricQueryRow[];totals:{measures:MetricMeasureValues;rowCount:number};evidence:MetricQueryEvidence;
}
export type MetricChangeKind='source'|'measure'|'dimension'|'filter'|'grain';
export interface MetricVersionChange {
  kind:MetricChangeKind;change:'added'|'removed'|'modified';id?:string;
  classification:'BREAKING'|'COMPATIBLE';details:string;
}
export interface MetricVersionDiff {
  from:number;to:number;changes:MetricVersionChange[];summary:{breaking:number;compatible:number};
}
export interface MetricConsistencySide {revision:number;digest:string;rowCount:number;groupCount:number}
export interface MetricConsistencyResult {
  consistent:boolean;a:MetricConsistencySide;b:MetricConsistencySide;
  differences:{
    onlyInA:string[];onlyInB:string[];
    rows:{group:string;measures:Record<string,{a:string|null;b:string|null}>}[];
    totals:Record<string,{a:string|null;b:string|null}>;
  };
}
export type DataServiceSourceKind='asset'|'dataset'|'metric'|'compute'|'semantic';
/**
 * A published service reads one existing source. Metric/compute may pin a numeric definition
 * revision; semantic sources pin a published model version plus one object type. `id` is the
 * source identity (semantic: model id). Keeping the semantic version separate avoids changing the
 * meaning of the existing numeric `version` field.
 */
export interface DataServiceSource {kind:DataServiceSourceKind;id:string;version?:number;modelVersion?:string;typeId?:string}
export type DataServiceFilterOp='eq'|'ne'|'gt'|'gte'|'lt'|'lte'|'contains'|'in';
export type DataServiceScalar=string|number|boolean;
export interface DataServiceFilter {columnId:string;op:DataServiceFilterOp;value:DataServiceScalar|DataServiceScalar[]}
/** Read-only contract: selected columns, optional base filters and a row cap. No SQL/expressions. */
export interface DataServiceDefinition {
  source:DataServiceSource;columns:string[];filters?:DataServiceFilter[];maxRows:number;description?:string;
}
export type DataServiceStatus='draft'|'published'|'retired';
export interface DataServiceView {
  id:string;name:string;revision:number;definition:DataServiceDefinition;digest:string;
  status:DataServiceStatus;createdBy:string;createdAt:string;updatedAt:string;publishedAt:string|null;
  invocationCount:number;
}
export interface DataServiceVersionSummary {revision:number;digest:string;createdBy:string;createdAt:string}
export interface DataServiceDetail extends DataServiceView {recentVersions:DataServiceVersionSummary[]}
export interface DataServiceList {items:DataServiceView[]}
export interface DataServiceCreateInput {name:string;definition:DataServiceDefinition}
export interface DataServiceUpdateInput {revision:number;name?:string;definition?:DataServiceDefinition}
export type DataServiceConsumerStatus='pending'|'active'|'revoked';
export interface DataServiceConsumer {
  serviceId:string;consumerId:string;label:string;status:DataServiceConsumerStatus;
  quotaPerHour:number;usedLastHour:number;createdBy:string;createdAt:string;
  approvedBy:string|null;approvedAt:string|null;
}
export interface DataServiceConsumerList {items:DataServiceConsumer[]}
export interface DataServiceConsumerRegisterInput {consumerId?:string;label?:string;quotaPerHour?:number}
export type DataServiceInvocationStatus='succeeded'|'failed'|'denied'|'quota_exceeded';
export interface DataServiceInvocationEvidence {
  requestId:string;
  service:{id:string;revision:number;digest:string};
  source:{kind:DataServiceSourceKind;id:string;version:number|null;modelVersion?:string;typeId?:string;digest:string};
  rowCount:number;columns:string[];maskedColumns:string[];durationMs:number;
  /** Frozen bounded result so a repeated request id returns exactly the same rows. */
  result?:{columns:DataColumnarColumn[];rows:{row:number;values:string[]}[];pagination?:DataServiceInvokePagination};
  error?:{code:string;message:string;status?:number};
}
export interface DataServiceInvocation {
  id:string;serviceId:string;serviceRevision:number;consumerId:string;requestId:string;at:string;
  status:DataServiceInvocationStatus;rowCount:number|null;durationMs:number;errorCode:string|null;
  evidence:DataServiceInvocationEvidence;
}
export interface DataServiceInvocationList {items:DataServiceInvocation[];pagination:DataPagination}
export interface DataServiceInvokeInput {requestId:string;consumerId?:string;filters?:DataServiceFilter[];limit?:number;page?:number;pageSize?:number}
export interface DataServiceInvokePagination {
  page:number;pageSize:number;total:number;totalPages:number;
  /** False when the source could not be scanned fully, so `total` is a confirmed lower bound. */
  complete:boolean;
  /** Set with `complete:false`; the source stopped at its scan limit before the whole result. */
  truncated?:boolean;
  /** Rows the source scanned before filtering (semantic sources scan a bounded prefix). */
  scanned?:number;
  totalIsLowerBound?:boolean;
}
export interface DataServiceInvokeResult {
  invocation:DataServiceInvocation;columns:DataColumnarColumn[];rows:{row:number;values:string[]}[];replayed:boolean;
  /** False when the source was only partially scanned; `rows` are exact, `total` is not. */
  complete:boolean;truncated?:boolean;pagination?:DataServiceInvokePagination;
}
export interface DataServiceInvocationQuery {
  page?:number;pageSize?:number;from?:string;to?:string;consumerId?:string;status?:DataServiceInvocationStatus;
}
export interface DataService {
  register(input:RegisterParsedFilesInput,signal?:AbortSignal):Promise<ParsedFilesRegistration>;
  list(query?:DataCatalogQuery,signal?:AbortSignal):Promise<DataCatalog>;
  get(id:string,signal?:AbortSignal):Promise<DataAssetDetail>;
  /** Read-only asset -> mapping -> object/relation -> consumer traversal (HTTP data service only). */
  impact?(id:string,query?:DataImpactQuery,signal?:AbortSignal):Promise<DataImpactAnalysis>
  modelImpact?(input:DataModelImpactRequest,signal?:AbortSignal):Promise<DataModelImpact>;
  rows(id:string,query?:DataRowsQuery,signal?:AbortSignal):Promise<DataRowPage>;
  query(id:string,input?:DataQueryInput,signal?:AbortSignal):Promise<DataQueryResult>;
  save(id:string,input:DataAssetUpdate,signal?:AbortSignal):Promise<DataAssetDetail>;
  favorite(id:string,favorite:boolean,signal?:AbortSignal):Promise<{favorite:boolean}>;
  versions(id:string,signal?:AbortSignal):Promise<{items:AssetVersion[]}>;
  operations(query?:{limit?:number},signal?:AbortSignal):Promise<DataOperationList>;
  governance(query?:{staleAfterHours?:number},signal?:AbortSignal):Promise<DataGovernanceReport>;
  serviceCalls(query?:{limit?:number},signal?:AbortSignal):Promise<DataServiceCallList>;
  /** In-app notification inbox; `none` in shared settings means the server never writes rows. */
  notifications?(query?:DataNotificationQuery,signal?:AbortSignal):Promise<DataNotificationList>;
  readNotification?(id:string,signal?:AbortSignal):Promise<DataNotification>;
  readAllNotifications?(signal?:AbortSignal):Promise<DataNotificationReadAll>;
  dismissNotification?(id:string,signal?:AbortSignal):Promise<DataNotification>;
  exportColumnar(assetId:string,signal?:AbortSignal):Promise<DataColumnarSnapshot>;
  /** Create a snapshot from any supported source; `exportColumnar` stays as the asset-only alias. */
  createColumnar?(input:DataColumnarCreateInput,signal?:AbortSignal):Promise<DataColumnarSnapshot>;
  columnar(query?:DataColumnarListQuery,signal?:AbortSignal):Promise<DataColumnarList>;
  queryColumnar(id:string,input?:DataQueryInput,signal?:AbortSignal):Promise<DataColumnarQueryResult>;
  deleteColumnar?(id:string,signal?:AbortSignal):Promise<DataColumnarDeleteReceipt>;
  verifyColumnar?(id:string,signal?:AbortSignal):Promise<DataColumnarVerification>;
  /** Saved query/join definitions; execution writes a columnar result snapshot and a run receipt. */
  computeDefinitions?(signal?:AbortSignal):Promise<ComputeDefinitionList>;
  computeDefinition?(id:string,signal?:AbortSignal):Promise<ComputeDefinitionView>;
  createComputeDefinition?(input:ComputeDefinitionCreateInput,signal?:AbortSignal):Promise<ComputeDefinitionView>;
  updateComputeDefinition?(id:string,input:ComputeDefinitionUpdateInput,signal?:AbortSignal):Promise<ComputeDefinitionView>;
  deleteComputeDefinition?(id:string,signal?:AbortSignal):Promise<ComputeDefinitionDeleteReceipt>;
  runComputeDefinition?(id:string,input:ComputeRunInput,signal?:AbortSignal):Promise<ComputeRun>;
  computeRuns?(query?:ComputeRunQuery,signal?:AbortSignal):Promise<ComputeRunList>;
  computeRun?(id:string,signal?:AbortSignal):Promise<ComputeRun>;
  /** Versioned measure/dimension definitions; queries are compiled server-side from declared columns. */
  metricDefinitions?(signal?:AbortSignal):Promise<MetricDefinitionList>;
  metricDefinition?(id:string,signal?:AbortSignal):Promise<MetricDefinitionDetail>;
  createMetricDefinition?(input:MetricDefinitionCreateInput,signal?:AbortSignal):Promise<MetricDefinitionView>;
  updateMetricDefinition?(id:string,input:MetricDefinitionUpdateInput,signal?:AbortSignal):Promise<MetricDefinitionView>;
  metricVersions?(id:string,signal?:AbortSignal):Promise<{items:MetricVersionSummary[]}>;
  metricVersion?(id:string,revision:number,signal?:AbortSignal):Promise<MetricVersion>;
  queryMetric?(id:string,input?:MetricQueryInput,signal?:AbortSignal):Promise<MetricQueryResult>;
  diffMetricVersions?(id:string,from:number,to:number,signal?:AbortSignal):Promise<MetricVersionDiff>;
  checkMetricConsistency?(id:string,input?:MetricQueryInput&{a?:number;b?:number},signal?:AbortSignal):Promise<MetricConsistencyResult>;
  /** Published read-only service contracts, registered consumers, quotas and invocation evidence. */
  dataServices?(signal?:AbortSignal):Promise<DataServiceList>;
  dataService?(id:string,signal?:AbortSignal):Promise<DataServiceDetail>;
  createDataService?(input:DataServiceCreateInput,signal?:AbortSignal):Promise<DataServiceView>;
  updateDataService?(id:string,input:DataServiceUpdateInput,signal?:AbortSignal):Promise<DataServiceView>;
  publishDataService?(id:string,signal?:AbortSignal):Promise<DataServiceDetail>;
  retireDataService?(id:string,signal?:AbortSignal):Promise<DataServiceView>;
  serviceConsumers?(id:string,signal?:AbortSignal):Promise<DataServiceConsumerList>;
  registerServiceConsumer?(id:string,input:DataServiceConsumerRegisterInput,signal?:AbortSignal):Promise<DataServiceConsumer>;
  approveServiceConsumer?(id:string,consumerId:string,signal?:AbortSignal):Promise<DataServiceConsumer>;
  revokeServiceConsumer?(id:string,consumerId:string,signal?:AbortSignal):Promise<DataServiceConsumer>;
  invokeDataService?(id:string,input:DataServiceInvokeInput,signal?:AbortSignal):Promise<DataServiceInvokeResult>;
  serviceInvocations?(id:string,query?:DataServiceInvocationQuery,signal?:AbortSignal):Promise<DataServiceInvocationList>;
}
