import type {DataColumn,DataRowPage} from './data.ts';

export type DataJson = null|boolean|number|string|DataJson[]|{[key:string]:DataJson};
export type DataConnectorType = 'file'|'http-json'|'postgresql';
export type DataConnectorOperation = 'spec'|'check'|'discover'|'read'|'incremental'|'delete'|'upsert'|'write';
/** A connector operation is supported only when its declaration says true. */
export interface DataConnectorCapability {
  type:DataConnectorType;version:number;
  operations:Record<DataConnectorOperation,boolean>;
  pagination:'none'|'configurable'|'keyset';
  limits:Record<string,number>;
  /** Present only when `incremental` is true: reads start strictly after a monotonic watermark. */
  incrementalMode?:'watermark';
  /** Present only when `incremental` is true: source-side deletes are never detected or applied. */
  deleteDetection?:'none';
}
export interface DataConnectorRef {type:'http-json'|'postgresql';version:number}
export type DataHttpAuth = {kind:'none'}|{kind:'bearer';credentialRef:string}|{kind:'header';credentialRef:string;headerName:string};
export type DataHttpPagination = {kind:'none'}
  |{kind:'page'|'offset';parameter:string;sizeParameter:string;size:number;start:number}
  |{kind:'cursor';parameter:string;sizeParameter:string;size:number;nextCursorPath:string};
/** Paths use JSON Pointer, with an empty path selecting the response root. */
export interface DataHttpConfig {
  url:string;method:'GET'|'POST';query:Record<string,string>;body:DataJson;
  auth:DataHttpAuth;recordsPath:string;keyPath:string;
  pagination:DataHttpPagination;
}
export interface DataHttpField {name:string;path:string}
/**
 * A declared source operation is a fixed-origin, fixed-path HTTP call. Callers may only supply
 * values for the declared flat input keys; they can never choose a URL, method, header or body
 * shape. `idempotency=requestId` sends a fixed `Idempotency-Key` header; `none` keeps the request
 * id local to receipt readback. Receipts live in the source payload (bounded, newest first).
 */
export type DataSourceOperationInputType='string'|'number'|'boolean';
export type DataSourceOperationValue=string|number|boolean;
export interface DataSourceOperationInputField {
  type:DataSourceOperationInputType;
  /** Defaults to true: callers must supply every declared required key. */
  required?:boolean;
  /** Optional closed value set; each entry must match `type`. */
  enum?:DataSourceOperationValue[];
  /** Strings only, 1–1024 characters. */
  maxLength?:number;
  description?:string;
}
export interface DataSourceOperation {
  id:string;name:string;method:'GET'|'POST';path:string;
  /** At most 20 flat keys; no nested objects or arrays. */
  input?:Record<string,DataSourceOperationInputField>;
  idempotency:'requestId'|'none';
  /** Response preview/digest bound, 1024–262144 bytes; defaults to 262144 (256 KiB). */
  maxResponseBytes?:number;
  description?:string;
}
export type DataSourceOperationReceiptStatus='succeeded'|'failed'|'unknown';
export interface DataSourceOperationReceipt {
  operationId:string;requestId:string;inputDigest:string;
  status:DataSourceOperationReceiptStatus;
  /** Stable server code, e.g. `DATA_OPERATION_SUCCEEDED` or `DATA_OPERATION_UNKNOWN_TIMEOUT`. */
  code:string;message:string;
  statusCode:number|null;
  responseBytes:number;responseDigest:string;responseTruncated:boolean;
  previewType:'json'|'text'|'empty';
  /** Bounded preview (never the credential); the digest covers the full received body. */
  preview:string;
  idempotencyHeader:boolean;
  startedAt:string;finishedAt:string;sourceRevision:number;
  reconciledAt?:string;
}
export interface DataSourceOperationSummary {
  operations:number;receipts:number;unknownReceipts:number;
  lastReceiptAt:string|null;receiptsEvicted:number;
}
export interface DataHttpSourceInput {name:string;description:string;status:'active'|'disabled';config:DataHttpConfig;operations?:DataSourceOperation[]}
export interface DataSourceCheck {
  revision:number;credentialVersion:number|null;checkedAt:string;
  fields:DataHttpField[];sampleCount:number;
}
export interface DataHttpSource extends DataHttpSourceInput {
  id:string;revision:number;createdAt:string;updatedAt:string;check:DataSourceCheck|null;
  connector:DataConnectorRef;capabilities:DataConnectorCapability;
  /** Bounded operation/receipt counts; receipt bodies are read from the dedicated endpoints. */
  operationSummary?:DataSourceOperationSummary;
}
export interface DataSourceOperationInvokeInput {revision:number;requestId:string;input?:Record<string,DataSourceOperationValue>}
export interface DataSourceOperationInvokeResult {
  receipt:DataSourceOperationReceipt;
  /** True when the request id already owned a receipt, so no second external call was made. */
  replayed:boolean;
  /** The source revision after the receipt write; use it for the next invocation. */
  sourceRevision:number;
  /** True when this receipt write evicted the oldest stored receipt. */
  evicted:boolean;
}
export interface DataSourceOperationReceiptList {
  operationId:string;items:DataSourceOperationReceipt[];
  page:number;pageSize:number;total:number;evicted:number;
}
export interface DataSourceOperationReconcileResult {
  receipt:DataSourceOperationReceipt;
  reconciled:boolean;
  reason:'ALREADY_FINAL'|'UPSTREAM_RECONCILE_UNAVAILABLE';
  message:string;
}
export interface DataSourceList {
  items:DataHttpSource[];canManage:boolean;
  credentials:{id:string;name:string;version:number}[];
  allowedOrigins:string[];
  connectors:DataConnectorCapability[];
  allowedPostgresTargets:string[];
}
export interface DataSourceInspection extends DataSourceCheck {
  sourceId:string;columns:DataColumn[];rows:{row:number;values:string[]}[];
  connector?:'http-json'|'postgresql';tables?:DataPostgresTable[];
  serverVersion?:string;readOnly?:boolean;canRead?:boolean;
  capabilities?:DataConnectorCapability;
}

/** PostgreSQL connector: password material is always a shared credential reference, never inline. */
export type DataPostgresTls = {mode:'disable'|'require'|'verify-full'};
export interface DataPostgresConfig {
  host:string;port:number;database:string;schema:string;user:string;
  auth:{kind:'password';credentialRef:string};tls:DataPostgresTls;
}
export interface DataPostgresSourceInput {
  name:string;description:string;status:'active'|'disabled';
  connector:DataConnectorRef;config:DataPostgresConfig;
}
export interface DataPostgresColumn {
  name:string;dataType:string;udtName:string;nullable:boolean;ordinal:number;primaryKey:boolean;comparable:boolean;
}
export interface DataPostgresTable {schema:string;name:string;columns:DataPostgresColumn[];primaryKey:string[]}
export interface DataPostgresCheck extends DataSourceCheck {
  connector:'postgresql';serverVersion:string;readOnly:boolean;canRead:boolean;tables:DataPostgresTable[];
  capabilities:DataConnectorCapability;
}
export interface DataPostgresSource extends DataPostgresSourceInput {
  id:string;revision:number;createdAt:string;updatedAt:string;
  check:DataPostgresCheck|null;capabilities:DataConnectorCapability;
}
export interface DataPostgresSourceList {
  items:DataPostgresSource[];canManage:boolean;
  credentials:{id:string;name:string;version:number}[];
  allowedTargets:{host:string;port:number}[];
}
/** A dataset can only select a table that the checked source discovered. */
export interface DataPostgresSelection {schema:string;table:string;keyColumns:string[];pageSize:number}
export type DataIncrementalKind='number'|'date'|'string';
/**
 * Watermark configuration for a PostgreSQL copy dataset.
 * The read starts at `initialValue` and then strictly after the last committed checkpoint.
 * `tieBreaker` must be a primary-key column; remaining key columns keep the order unique.
 */
export interface DataIncrementalConfig {
  column:string;kind:DataIncrementalKind;initialValue:string|number;tieBreaker:string;
}
export type DataIncrementalKey=string|number|boolean;
/** `lastKey` is the ordered remaining primary-key tuple, or null when no row has been committed. */
export interface DataIncrementalCheckpoint {lastValue:string|number;lastKey:DataIncrementalKey[]|null}
export interface DataIncrementalEvidence {
  from:DataIncrementalCheckpoint;to:DataIncrementalCheckpoint|null;
  rows:number;checkpoint:DataIncrementalCheckpoint|null;
}
/** Structure captured when a dataset was created or last saved; drift is compared against it. */
export interface DataDatasetSchema {
  schema:string;table:string;columns:DataPostgresColumn[];primaryKey:string[];capturedAt:string;
}
export interface DataSchemaTypeChange {column:string;from:string;to:string}
export interface DataSchemaDriftReport {
  added:string[];removed:string[];typeChanged:DataSchemaTypeChange[];
  keyChanged:{from:string[];to:string[]}|null;
  blocking:boolean;reasons:string[];checkedAt:string;acknowledged:boolean;
  observed:DataDatasetSchema|null;deleteDetection:'none';
}
export interface DataPostgresDiscovery {
  sourceId:string;revision:number;credentialVersion:number|null;checkedAt:string;
  serverVersion:string;readOnly:boolean;canRead:boolean;tables:DataPostgresTable[];
  capabilities:DataConnectorCapability;
}
export interface DataSchedule {intervalMinutes:number;enabled:boolean}

/**
 * Dataset contract: an explicitly approved structural baseline for one dataset.
 * `strict` records added columns as a reminder; `additive` accepts added columns as part of
 * the policy. Neither policy makes an added nullable column block a run; removals, type
 * changes, nullable narrowing, primary-key changes, renames and required additions always do.
 */
export type DataContractCompatPolicy='strict'|'additive';
export interface DataContractColumn {id:string;name:string;type:string;nullable:boolean;unique:boolean}
export interface DataDatasetContract {
  version:number;createdAt:string;compatPolicy:DataContractCompatPolicy;
  columns:DataContractColumn[];primaryKey:string[];
  approvedAt?:string;approvalReason?:string;
}
/** Request-only shape: the client may choose the policy, never the structural baseline. */
export interface DataDatasetContractRequest {compatPolicy?:DataContractCompatPolicy}
export type DataContractChangeKind='column-added'|'column-removed'|'column-renamed'|'type-changed'|'nullable-narrowed'|'nullable-widened'|'primary-key-changed'|'unique-added'|'unique-removed'|'policy-changed';
export interface DataContractChange {
  kind:DataContractChangeKind;severity:'COMPATIBLE'|'BREAKING';column:string|null;
  from?:string;to?:string;message:string;noted:boolean;
}
export interface DataContractComparison {
  result:'UNCHANGED'|'COMPATIBLE'|'BREAKING';
  changes:DataContractChange[];checkedAt:string;contractVersion:number;
  policy:DataContractCompatPolicy;source:'create'|'save'|'sync';
}

/**
 * Data quality rules are stored with the dataset (payload version, no migration).
 *
 * `missing`   selected columns must not be empty;
 * `unique`    every non-empty combination must occur once; every row in a duplicate group is reported;
 * `duplicate` the same comparison, but only the extra occurrences after the first are reported;
 * `format`    date / number / a server-whitelisted regular expression;
 * `range`     inclusive numeric min/max or date from/to;
 * `reference` values must exist in another readable dataset's paired columns.
 *
 * Empty cells are ignored by uniqueness and referential checks; use a `missing` rule for those.
 */
export type DataQualityRuleType='missing'|'duplicate'|'format'|'range'|'unique'|'reference';
export type DataQualitySeverity='error'|'warning';
export type DataQualityPolicy='off'|'warn'|'block';
/**
 * The shape is type-dependent and strictly validated by the server:
 * - missing / duplicate / unique: {}
 * - format: {kind:'date'} | {kind:'number'} | {kind:'regex',pattern}
 * - range: {kind:'number',min?,max?} | {kind:'date',from?,to?}
 * - reference: {datasetId,columnIds} (paired one-to-one with the rule columnIds)
 */
export interface DataQualityRuleParams {
  kind?:'date'|'number'|'regex';
  pattern?:string;
  min?:number;
  max?:number;
  from?:string;
  to?:string;
  datasetId?:string;
  columnIds?:string[];
}
export interface DataQualityRule {
  id:string;name:string;type:DataQualityRuleType;columnIds:string[];
  severity:DataQualitySeverity;enabled:boolean;params:DataQualityRuleParams;
}
export interface DataQualityIssue {row:number;columnIds:string[];message:string}
export interface DataQualityRuleResult {
  ruleId:string;status:'passed'|'failed'|'warning';checked:number;issueCount:number;issues:DataQualityIssue[];
}
/** Counts compared with the previous evaluation of the same rule version; partial when either was truncated. */
export interface DataQualityComparison {resolved:number;remains:number;new:number;partial:boolean}
/** The full stored evaluation returned by the quality-check endpoints. */
export interface DataQualityCheck {
  status:'passed'|'failed';evaluatedAt:string;runId:string;
  /** The server always evaluates every committed row of the current successful run (bounded by run limits). */
  scope:'all-committed-rows';rowCount:number;
  structureVersion:number;ruleVersion:string;ruleCount:number;
  issueCount:number;truncated:boolean;
  rules:DataQualityRuleResult[];
  comparison?:DataQualityComparison;
}
/** Dataset list/detail expose only this bounded summary; issues come from the quality-check endpoint. */
export interface DataQualityCheckSummary {
  status:'passed'|'failed';evaluatedAt:string;runId:string;
  structureVersion:number;ruleVersion:string;ruleCount:number;
  issueCount:number;truncated:boolean;failedRules:number;
  /** The rules or the declared structure changed after this evaluation. */
  stale:boolean;
}
export interface DataQualityCheckResult extends DataQualityCheck {datasetRevision:number}

/**
 * Asset-level SLO thresholds stored with the dataset (payload version, no migration).
 * At least one metric must be configured. Every threshold is an inclusive limit:
 * age ≤ maxAgeMinutes, rows ≥ minRowsPerRun, drop ≤ maxDropPercent,
 * breaking changes ≤ maxBreakingChanges, issues ≤ maxIssueCount.
 */
export interface DataSloConfig {
  freshness?:{maxAgeMinutes:number};
  volume?:{minRowsPerRun:number;maxDropPercent:number};
  schema?:{maxBreakingChanges:number};
  quality?:{maxIssueCount:number};
}
export type DataSloKind='freshness'|'volume'|'schema'|'quality';
/** `unknown` is never a pass: the evidence needed for the check does not exist yet. */
export type DataSloStatus='pass'|'fail'|'unknown';
export interface DataSloCheck {
  kind:DataSloKind;status:DataSloStatus;
  /** Stable evidence code, e.g. `NO_SUCCESSFUL_RUN` or `AGE_EXCEEDED`. */
  code:string;
  /** Bounded human-readable evidence; never contains cell values. */
  reason:string;
  /** Source run when the evidence came from a run. */
  runId?:string;
  /** Observed value and configured threshold when both are numeric. */
  observed?:number;threshold?:number;
}
export interface DataSloComparison {newFailures:DataSloKind[];resolved:DataSloKind[]}
/** One stored evaluation; `history` keeps at most 20 of these, newest last. */
export interface DataSloEvaluation {
  evaluatedAt:string;overall:DataSloStatus;checks:DataSloCheck[];
  /** sha256 of the canonical configured thresholds at evaluation time. */
  configVersion:string;
  /** Compared with the previous evaluation of the same dataset. */
  comparison?:DataSloComparison;
}
/** Dataset list/detail expose only the latest status; checks and history are detail-only. */
export interface DataSloEvaluationSummary {overall:DataSloStatus;evaluatedAt:string;stale:boolean}
export interface DataSloEvaluationResult extends DataSloEvaluation {datasetRevision:number}
export interface DataSloEvaluationList {latest:DataSloEvaluationResult|null;history:DataSloEvaluation[]}

/** Optional calendar-day partition on one date/time column of a PostgreSQL dataset. */
export interface DataDatasetPartitioning {columnId:string;unit:'day'}
export interface DataDatasetInput {
  name:string;description:string;sourceId:string;sourceRevision:number;
  mode:'copy'|'live';fields:DataHttpField[];status:'active'|'disabled';schedule?:DataSchedule;
  /** Optional calendar-day partitioning; only a declared date/timestamp column is accepted. */
  partitioning?:DataDatasetPartitioning;
  postgres?:DataPostgresSelection;
  /** Optional watermark sync; only valid for a PostgreSQL copy dataset. */
  incremental?:DataIncrementalConfig;
  /** Optional quality rule configuration (0–50 rules) saved with the dataset. */
  qualityRules?:DataQualityRule[];
  /** Optional sync gate: `block` refuses a sync unless the current rules have a passing evaluation. */
  qualityPolicy?:DataQualityPolicy;
  /** Optional asset-level SLO thresholds; at least one metric when present. */
  slo?:DataSloConfig;
  /** Request-only: choose the policy used when this save creates or advances a contract. */
  contract?:DataDatasetContractRequest;
  /** Request-only: explicitly accept a breaking structural change. */
  acknowledgeBreakingContract?:boolean;
  /** Request-only: reason recorded with an approved breaking change (1–240 characters). */
  contractApprovalReason?:string;
}
export interface DataDatasetSchedule {
  datasetId:string;name:string;intervalMinutes:number;lastSuccessAt:string|null;nextDueAt:string|null;due:boolean;
  /** The current due slot; stays fixed while the schedule waits for a successful run. */
  slot:string;
  /** Equal to `slot` only when the schedule is due; null otherwise. */
  dueAt:string|null;
  /** Deterministic UUID derived from (datasetId, slot): repeated triggers of one slot are idempotent. */
  requestId:string;
}
export interface DataScheduleList {now:string;items:DataDatasetSchedule[]}
export interface DataScheduleRunInput {datasetId:string;expectedDueAt?:string}
/** Built-in worker state for one due slot; the row is evidence, not a second data store. */
export type DataScheduleDispatchState='pending'|'leased'|'running'|'succeeded'|'failed'|'cancelled';
export interface DataScheduleDispatch {
  datasetId:string;datasetName:string;slot:string;requestId:string;state:DataScheduleDispatchState;
  attempt:number;maxAttempts:number;runId:string|null;errorCode:string|null;
  nextAttemptAt:string;createdAt:string;updatedAt:string;
}
export interface DataScheduleDispatchWorker {enabled:boolean;intervalMs:number;concurrency:number;maxAttempts:number}
export interface DataScheduleDispatchList {
  items:DataScheduleDispatch[];page:number;pageSize:number;total:number;worker:DataScheduleDispatchWorker;
}
export interface DataScheduleDispatchQuery {page?:number;pageSize?:number;datasetId?:string;state?:DataScheduleDispatchState}
export interface DataScheduleCancelInput {slot?:string;requestId?:string}
export interface DataScheduleCancelResult {cancelled:number;skipped:number;items:DataScheduleDispatch[]}
export interface DataScheduleRetryInput {datasetId:string;slot:string}
export interface DataDataset extends Omit<DataDatasetInput,'contract'|'acknowledgeBreakingContract'|'contractApprovalReason'> {
  id:string;revision:number;createdAt:string;updatedAt:string;
  currentRunId:string|null;lastQueryRunId:string|null;sourceName:string;
  /** Server-owned: structure baseline used by drift detection (PostgreSQL datasets). */
  schema?:DataDatasetSchema;
  /** Server-owned: last committed incremental position; only advanced by a successful sync. */
  checkpoint?:DataIncrementalCheckpoint;
  /** Server-owned: current approved contract version, if one has been established. */
  contract?:DataDatasetContract;
  /** Server-owned: latest save-time comparison of the structure against the contract. */
  contractCheck?:DataContractComparison;
  /** Server-owned: bounded summary of the last quality evaluation; null means never evaluated. */
  qualityCheck?:DataQualityCheckSummary|null;
  /** Server-owned: latest asset-level SLO status; null means configured but never evaluated. */
  sloEvaluation?:DataSloEvaluationSummary|null;
}
export type DataRunStatus='pending'|'running'|'succeeded'|'failed'|'cancelled'|'interrupted';
export interface DataIntegrationRun {
  id:string;datasetId:string;requestId:string;revision:number;
  kind:'sync'|'query';status:DataRunStatus;attempt:number;
  /** Idempotency batch this run belongs to; repeated requests reuse it. */
  batchId:string;
  sourceRevision:number;datasetRevision:number;credentialVersion:number|null;
  startedAt:string;finishedAt:string|null;pageCount:number;rowCount:number;
  /** Server-measured execution time from the run record. */
  durationMs:number;
  /** Bounded fingerprint of the source/dataset snapshot this run read; secrets never enter it. */
  sourceSnapshot:{sourceId:string;sourceRevision:number;datasetRevision:number;mode:'copy'|'live';digest:string;fieldCount:number;columnCount:number};
  complete:boolean;error:{code:string;message:string}|null;canResume:boolean;
  /** Present when this run read exactly one `YYYY-MM-DD` partition. */
  partitionKey?:string;
  /** Present for an incremental sync: committed watermark evidence for this run. */
  incremental?:DataIncrementalEvidence;
  /** Present for a PostgreSQL sync: structure comparison against the dataset baseline. */
  drift?:DataSchemaDriftReport|null;
  /** Present for a dataset with a contract: structure comparison against the pinned contract. */
  contract?:DataContractComparison;
}
export interface DataIntegrationRunListItem extends DataIntegrationRun {datasetName:string}
/** Read-only aggregate for the run-center detail: no new business facts, only existing evidence. */
export interface DataRunEvidence {
  run:DataIntegrationRunListItem;
  dataset:{id:string;name:string;revision:number;status:'active'|'disabled';mode:'copy'|'live';currentRunId:string|null;lastQueryRunId:string|null;rowCount:number;updatedAt:string};
  checkpoint:{index:number;pageCount:number;rowCount:number;partitionKey:string|null;incrementalRows:number|null;contractResult:string|null;driftBlocking:boolean|null};
  quality:DataQualityCheckSummary|null;
  slo:DataSloEvaluationSummary|null;
  /** Related OpenLineage outbox ids for this run (oldest first, bounded). */
  events:{id:string;eventType:DataEventType;occurredAt:string;status:DataEventStatus}[];
  backfillId:string|null;
}
/** One partition's latest successful run plus the state of its newest attempt. */
export interface DataDatasetPartition {
  key:string;
  /** Latest successful complete run for this partition; null when no attempt succeeded yet. */
  runId:string|null;
  rowCount:number|null;
  completedAt:string|null;
  /** Newest run status, including a pending/running revision. */
  status:DataRunStatus;
  latestRunId:string;
  /** A successful partition with zero rows is still a success, never a failure. */
  emptyPartition:boolean;
  updatedAt:string;
}
export interface DataDatasetPartitionList {
  items:DataDatasetPartition[];page:number;pageSize:number;total:number;
  partitioning:DataDatasetPartitioning|null;
}
export type DataBackfillState='queued'|'running'|'succeeded'|'failed'|'cancelled';
export type DataBackfillPartitionState='queued'|'running'|'succeeded'|'failed'|'cancelled';
export interface DataBackfillPartition {
  key:string;status:DataBackfillPartitionState;attempt:number;
  runId:string|null;rowCount:number|null;errorCode:string|null;
}
export interface DataBackfill {
  id:string;datasetId:string;requestId:string;unit:'day';
  startDate:string;endDate:string;state:DataBackfillState;
  plan:string[];summary:DataBackfillPartition[];
  createdBy:string;createdAt:string;updatedAt:string;
  counts:{queued:number;running:number;succeeded:number;failed:number;cancelled:number};
}
export interface DataBackfillList {items:DataBackfill[];page:number;pageSize:number;total:number}
export interface DataBackfillCreateInput {requestId:string;revision:number;startDate:string;endDate:string;unit?:'day'}
export interface DataDatasetDetail {
  dataset:DataDataset;source:DataHttpSource|DataPostgresSource;columns:DataColumn[];
  runs:DataIntegrationRun[];canManage:boolean;
  /** Bounded, newest-last history of superseded contract versions (read-only). */
  contractHistory?:DataDatasetContract[];
}
export interface DataFileImportInput {requestId:string;files:{name:string;base64:string}[]}
export interface DataFileImportResult {requestId:string;assetIds:string[];reusedAssets:number}
/** OpenLineage-compatible outbox events. The payload itself is only returned by detail/export. */
export type DataEventType='START'|'RUNNING'|'COMPLETE'|'FAIL'|'ABORT'|'DATASET';
export type DataEventStatus='pending'|'delivered'|'failed';
export type DataEventAggregate='run'|'dataset'|'backfill';
export interface DataEventListItem {
  id:string;eventType:DataEventType;occurredAt:string;
  aggregateKind:DataEventAggregate;aggregateId:string;
  status:DataEventStatus;attempts:number;replays:number;
}
export interface DataEventQuery {limit?:number;type?:DataEventType;aggregateKind?:DataEventAggregate;status?:DataEventStatus;cursor?:string}
export interface DataEventRelayState {enabled:boolean;intervalMs:number;maxAttempts:number;sinkConfigured:boolean}
export interface DataEventList {items:DataEventListItem[];nextCursor:string|null;relay:DataEventRelayState}
export interface DataEventDetail extends DataEventListItem {
  lastError:string|null;availableAt:string;deliveredAt:string|null;lastReplayedAt:string|null;createdAt:string;
  /** The full OpenLineage JSON event (bounded to 64 KiB by the server). */
  payload:Record<string,unknown>;
}
export interface DataEventExport {events:Record<string,unknown>[];nextCursor:string|null}

/** Metadata change governance (R3e): proposals, append-only log and rebuildable projection. */
export type DataMetadataTargetKind='dataset';
export type DataMetadataChangeStatus='draft'|'submitted'|'approved'|'rejected'|'applied';
export type DataMetadataChangeKind='direct-save'|'proposal-apply';
/**
 * A closed-key partial declaration. Present keys replace the dataset metadata value; there is no
 * arbitrary JSON/SQL field and no business-row write.
 */
export interface DataMetadataChange {
  name?:string;
  description?:string;
  contract?:DataDatasetContractRequest;
  partitioning?:DataDatasetPartitioning;
  qualityRules?:DataQualityRule[];
  qualityPolicy?:DataQualityPolicy;
  slo?:DataSloConfig;
}
export interface DataMetadataProposal {
  id:string;targetKind:DataMetadataTargetKind;targetId:string;baseRevision:number;
  digest:string;status:DataMetadataChangeStatus;proposedBy:string;proposedAt:string;
  reviewedBy:string|null;reviewedAt:string|null;rejectionReason:string|null;
  appliedRevision:number|null;createdAt:string;updatedAt:string;
}
export interface DataMetadataProposalDetail extends DataMetadataProposal {change:DataMetadataChange}
export interface DataMetadataProposalQuery {
  limit?:number;cursor?:string;targetKind?:DataMetadataTargetKind;targetId?:string;status?:DataMetadataChangeStatus;
}
export interface DataMetadataProposalList {items:DataMetadataProposal[];nextCursor:string|null}
export interface DataMetadataProposalCreateInput {
  targetKind:DataMetadataTargetKind;targetId:string;baseRevision:number;change:DataMetadataChange;status?:'draft'|'submitted';
}
export interface DataMetadataApplyResult {proposal:DataMetadataProposalDetail;datasetRevision:number}
export interface DataMetadataLogItem {
  id:string;proposalId:string|null;targetKind:DataMetadataTargetKind;targetId:string;
  version:number;changeKind:DataMetadataChangeKind;beforeDigest:string;afterDigest:string;
  actorId:string;at:string;
}
export interface DataMetadataLogQuery {limit?:number;cursor?:string;targetKind?:DataMetadataTargetKind;targetId?:string}
export interface DataMetadataLogList {items:DataMetadataLogItem[];nextCursor:string|null}
/** Bounded projection summary; history lives only in the append-only log. */
export interface DataMetadataSummary {
  name:string;description:string;contractVersion:number|null;
  contractPolicy:DataContractCompatPolicy|null;partitioning:string|null;
  qualityRuleCount:number;qualityPolicy:DataQualityPolicy;slo:boolean;schemaColumns:number|null;
}
export interface DataMetadataProjectionItem {
  targetKind:DataMetadataTargetKind;targetId:string;version:number;digest:string;
  summary:DataMetadataSummary;updatedAt:string;
}
export interface DataMetadataProjectionQuery {limit?:number;targetKind?:DataMetadataTargetKind;targetId?:string}
export interface DataMetadataProjectionList {items:DataMetadataProjectionItem[];nextCursor:string|null;total:number}
export interface DataMetadataRebuildResult {targets:number;checksum:string;dryRun:boolean;rebuilt:number;consistent:boolean}
export interface DataMetadataReplayResult {logId:string;replay:number;eventId:string}
export interface DataIntegrationService {
  schedules(signal?:AbortSignal):Promise<DataScheduleList>;
  /** Trigger the current due slot with its deterministic requestId; retries are safe. */
  runSchedule(input:DataScheduleRunInput,signal?:AbortSignal):Promise<DataIntegrationRun>;
  /** Built-in worker evidence; `worker.enabled` says whether due slots run without an external cron. */
  scheduleDispatches(query?:DataScheduleDispatchQuery,signal?:AbortSignal):Promise<DataScheduleDispatchList>;
  /** Cancel pending/retryable dispatches; a running dispatch cannot be aborted here. */
  cancelScheduleDispatch(datasetId:string,input?:DataScheduleCancelInput,signal?:AbortSignal):Promise<DataScheduleCancelResult>;
  /** Explicitly requeue a failed dispatch with a fresh attempt budget. */
  retryScheduleDispatch(input:DataScheduleRetryInput,signal?:AbortSignal):Promise<DataScheduleDispatch>;
  sources(signal?:AbortSignal):Promise<DataSourceList>;
  createSource(input:DataHttpSourceInput&{requestId:string},signal?:AbortSignal):Promise<DataHttpSource>;
  saveSource(id:string,input:DataHttpSourceInput&{revision:number},signal?:AbortSignal):Promise<DataHttpSource>;
  inspectSource(id:string,input:{revision:number},signal?:AbortSignal):Promise<DataSourceInspection>;
  /** Invoke a declared operation with a caller request id; duplicate request ids replay the receipt. */
  invokeSourceOperation(id:string,operationId:string,input:DataSourceOperationInvokeInput,signal?:AbortSignal):Promise<DataSourceOperationInvokeResult>;
  sourceOperationReceipts(id:string,operationId:string,query?:{page?:number;pageSize?:number},signal?:AbortSignal):Promise<DataSourceOperationReceiptList>;
  sourceOperationReceipt(id:string,operationId:string,requestId:string,signal?:AbortSignal):Promise<DataSourceOperationReceipt>;
  /** Only available when the receipt is still unknown; never re-sends the write. */
  reconcileSourceOperation(id:string,operationId:string,input:{requestId:string},signal?:AbortSignal):Promise<DataSourceOperationReconcileResult>;
  datasets(signal?:AbortSignal):Promise<{items:DataDataset[];canManage:boolean}>;
  runs(query?:{page?:number;pageSize?:number;datasetId?:string;status?:DataRunStatus},signal?:AbortSignal):Promise<{items:DataIntegrationRunListItem[];page:number;pageSize:number;total:number}>;
  createDataset(input:DataDatasetInput&{requestId:string},signal?:AbortSignal):Promise<DataDatasetDetail>;
  saveDataset(id:string,input:DataDatasetInput&{revision:number},signal?:AbortSignal):Promise<DataDatasetDetail>;
  getDataset(id:string,signal?:AbortSignal):Promise<DataDatasetDetail>;
  startRun(id:string,input:{requestId:string;revision:number;kind:'sync'|'query';acknowledgeDrift?:boolean;partitionKey?:string},signal?:AbortSignal):Promise<DataIntegrationRun>;
  getRun(id:string,signal?:AbortSignal):Promise<DataIntegrationRun>;
  /** Read-only aggregation of existing run/dataset/quality/event evidence for the run center. */
  runEvidence?(id:string,signal?:AbortSignal):Promise<DataRunEvidence>;
  /** Backfill requests across all datasets, newest first (run center). */
  allBackfills?(query?:{page?:number;pageSize?:number},signal?:AbortSignal):Promise<DataBackfillList>;
  cancelRun(id:string,input:{revision:number},signal?:AbortSignal):Promise<DataIntegrationRun>;
  resumeRun(id:string,input:{revision:number},signal?:AbortSignal):Promise<DataIntegrationRun>;
  rows(id:string,input?:{runId?:string;partition?:string;page?:number;pageSize?:number},signal?:AbortSignal):Promise<DataRowPage>;
  /** Latest successful run per partition plus any partition currently updating. */
  partitions(id:string,query?:{page?:number;pageSize?:number},signal?:AbortSignal):Promise<DataDatasetPartitionList>;
  /** Create a bounded day backfill; a repeated requestId returns the same backfill. */
  createBackfill(id:string,input:DataBackfillCreateInput,signal?:AbortSignal):Promise<DataBackfill>;
  getBackfill(id:string,signal?:AbortSignal):Promise<DataBackfill>;
  backfills(id:string,query?:{page?:number;pageSize?:number},signal?:AbortSignal):Promise<DataBackfillList>;
  /** Re-run only failed partitions with a new deterministic attempt request id. */
  retryBackfill(id:string,input?:Record<string,never>,signal?:AbortSignal):Promise<DataBackfill>;
  /** Cancel queued partitions and the currently running partition through the run path. */
  cancelBackfill(id:string,input?:Record<string,never>,signal?:AbortSignal):Promise<DataBackfill>;
  /** Evaluate every enabled rule against the current committed rows and replace `qualityCheck`. */
  runQualityCheck(id:string,input:{revision:number},signal?:AbortSignal):Promise<DataQualityCheckResult>;
  /** Read the stored full evaluation (including bounded issues) without re-evaluating. */
  qualityCheck(id:string,signal?:AbortSignal):Promise<DataQualityCheckResult>;
  /** Evaluate the configured SLO thresholds against the current state and append bounded history. */
  runSloEvaluation(id:string,input:{revision:number},signal?:AbortSignal):Promise<DataSloEvaluationResult>;
  /** Read the latest evaluation and up to 20 stored history entries without re-evaluating. */
  sloEvaluations(id:string,signal?:AbortSignal):Promise<DataSloEvaluationList>;
  /** OpenLineage-compatible outbox events, newest first. Payloads are omitted from this list. */
  events(query?:DataEventQuery,signal?:AbortSignal):Promise<DataEventList>;
  /** Full OpenLineage JSON for one event. */
  event(id:string,signal?:AbortSignal):Promise<DataEventDetail>;
  /** Bounded OpenLineage JSON array (at most 500 events per page) for external consumers. */
  exportEvents(query?:DataEventQuery,signal?:AbortSignal):Promise<DataEventExport>;
  /** Requeue a delivered/failed event; attempts are preserved and at most 3 replays are allowed. */
  replayEvent(id:string,signal?:AbortSignal):Promise<DataEventDetail>;
  /** Metadata change proposals for one target (newest first); the declaration is omitted from the list. */
  metadataProposals?(query?:DataMetadataProposalQuery,signal?:AbortSignal):Promise<DataMetadataProposalList>;
  metadataProposal?(id:string,signal?:AbortSignal):Promise<DataMetadataProposalDetail>;
  createMetadataProposal?(input:DataMetadataProposalCreateInput,signal?:AbortSignal):Promise<DataMetadataProposalDetail>;
  approveMetadataProposal?(id:string,signal?:AbortSignal):Promise<DataMetadataProposalDetail>;
  rejectMetadataProposal?(id:string,input:{reason:string},signal?:AbortSignal):Promise<DataMetadataProposalDetail>;
  /** Apply an approved proposal with a compare-and-swap against `baseRevision`; keyed by proposal id. */
  applyMetadataProposal?(id:string,input?:{operationId?:string},signal?:AbortSignal):Promise<DataMetadataApplyResult>;
  /** Append-only log, newest first; bounded list without the event payload. */
  metadataChangesLog?(query?:DataMetadataLogQuery,signal?:AbortSignal):Promise<DataMetadataLogList>;
  /** Current projection index (latest version per target). */
  metadataChangesProjection?(query?:DataMetadataProjectionQuery,signal?:AbortSignal):Promise<DataMetadataProjectionList>;
  /** Rebuild the projection from the log; `dryRun` only computes the checksum. */
  rebuildMetadataChanges?(input?:{dryRun?:boolean},signal?:AbortSignal):Promise<DataMetadataRebuildResult>;
  /** Re-deliver one log entry to the outbox (at most 3 times); the log is never modified. */
  replayMetadataChange?(logId:string,signal?:AbortSignal):Promise<DataMetadataReplayResult>;
  importFiles(input:DataFileImportInput,signal?:AbortSignal):Promise<DataFileImportResult>;
  /** PostgreSQL connector operations are optional for the HTTP-oriented workbench. */
  connectors?(signal?:AbortSignal):Promise<{items:DataConnectorCapability[]}>;
  postgresSources?(signal?:AbortSignal):Promise<DataPostgresSourceList>;
  specPostgresConfig?(input:{config:unknown},signal?:AbortSignal):Promise<{connector:DataConnectorRef;config:DataPostgresConfig;capabilities:DataConnectorCapability}>;
  createPostgresSource?(input:DataPostgresSourceInput&{requestId:string},signal?:AbortSignal):Promise<DataPostgresSource>;
  savePostgresSource?(id:string,input:DataPostgresSourceInput&{revision:number},signal?:AbortSignal):Promise<DataPostgresSource>;
  checkPostgresSource?(id:string,input:{revision:number},signal?:AbortSignal):Promise<DataSourceInspection>;
  discoverPostgresSource?(id:string,input:{revision:number},signal?:AbortSignal):Promise<DataPostgresDiscovery>;
}

/** Stable integration metadata attached to an asset, separate from file recognition evidence. */
export interface DataIntegrationAssetInfo {
  datasetId:string;sourceId:string;sourceName:string;mode:'copy'|'live';
  sourceRevision:number;currentRunId:string|null;lastQueryRunId:string|null;
}
