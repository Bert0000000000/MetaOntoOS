/**
 * Data service publishing surface: a read-only contract over an existing asset/dataset, a metric
 * definition or a saved compute definition.
 *
 * A contract only names its source, the columns that may be returned, optional base filters and a
 * row cap. There is no SQL and no expression language; every column is resolved against the current
 * (already field-masked) source structure by the server. Consumers are registered separately and
 * must be approved by the contract owner before they can invoke it.
 */
import {createHash} from 'node:crypto';
import {DomainError} from '../ontology/domain.ts';
import {canonicalComputeJson} from './compute.ts';
import type {
  DataColumnarColumn,DataServiceConsumerRegisterInput,DataServiceCreateInput,DataServiceDefinition,
  DataServiceFilter,DataServiceFilterOp,DataServiceInvocationQuery,DataServiceInvocationStatus,
  DataServiceInvokeInput,DataServiceScalar,DataServiceSource,DataServiceUpdateInput,
} from '../../../frontend/packages/workbench/src/contracts/data.ts';

/** Quota counts successful invocations in the trailing window (minutes). `0` means unlimited. */
export const SERVICE_QUOTA_WINDOW_MINUTES = 60;
export const SERVICE_LIMITS = Object.freeze({
  services: 100,
  versions: 50,
  columns: 50,
  filters: 20,
  maxRows: 1000,
  inValues: 100,
  nameLength: 120,
  descriptionLength: 500,
  refLength: 220,
  valueLength: 200,
  consumerLength: 200,
  requestLength: 200,
  labelLength: 120,
  quotaMax: 1_000_000,
  queryPageSize: 100,
});

const FILTER_OPS: readonly DataServiceFilterOp[] = ['eq','ne','gt','gte','lt','lte','contains','in'];
const SOURCE_KINDS: readonly DataServiceSource['kind'][] = ['asset','dataset','metric','compute','semantic'];
const INVOCATION_STATUSES: readonly DataServiceInvocationStatus[] = ['succeeded','failed','denied','quota_exceeded'];
const numericLiteral = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;
const control = /[\u0000-\u001f\u007f]/;
const datasetId = /^[a-f0-9]{64}$/;
const assetId = /^[a-f0-9]{64}\.(?:d|t\.[A-Za-z0-9_-]+)$/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const consumerIdPattern = /^[A-Za-z0-9][A-Za-z0-9._@-]{0,199}$/;

function invalid(message: string, code = 'INVALID_DATA_SERVICE'): never { throw new DomainError(message, 422, code); }
function record(value: unknown, message: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid(message);
  return value as Record<string, unknown>;
}
function exactKeys(input: Record<string, unknown>, allowed: string[], message: string): void {
  if (Object.keys(input).some(key => !allowed.includes(key))) invalid(message);
}
function text(value: unknown, message: string, max: number): string {
  if (typeof value !== 'string' || !value.length || value.length > max || control.test(value)) invalid(message);
  return value;
}
function scalar(value: unknown): string {
  if (typeof value === 'string') return text(value, '数据服务过滤值无效。', SERVICE_LIMITS.valueLength);
  if (typeof value === 'number') { if (!Number.isFinite(value)) invalid('数据服务过滤值无效。'); return String(value); }
  if (typeof value === 'boolean') return String(value);
  return invalid('数据服务过滤值无效。');
}

export function dataServiceId(value: string): void {
  if (typeof value !== 'string' || !uuid.test(value)) throw new DomainError('数据服务标识无效。', 422, 'INVALID_DATA_REQUEST');
}
export function dataServiceConsumerId(value: unknown, message = '消费方标识无效（需以字母或数字开头，最多 200 位）。'): string {
  if (typeof value !== 'string' || !consumerIdPattern.test(value)) invalid(message);
  return value;
}
export function dataServiceRevision(value: string | number): number {
  const revision = typeof value === 'number' ? value : /^[1-9][0-9]{0,5}$/.test(value) ? Number(value) : Number.NaN;
  if (!Number.isSafeInteger(revision) || revision < 1) throw new DomainError('数据服务版本号无效。', 422, 'INVALID_DATA_REQUEST');
  return revision;
}

function sourceEntry(value: unknown): DataServiceSource {
  const input = record(value, '数据服务来源无效。');
  exactKeys(input, ['kind','id','version','modelVersion','typeId'], '数据服务来源包含不支持的参数。');
  const kind = input.kind as DataServiceSource['kind'];
  if (!SOURCE_KINDS.includes(kind)) invalid('数据服务来源类型无效（asset/dataset/metric/compute/semantic）。');
  const id = text(input.id, '数据服务来源标识无效。', 1500);
  if (kind === 'asset' && !assetId.test(id)) invalid('数据服务资产来源标识无效。');
  if (kind === 'dataset' && !datasetId.test(id)) invalid('数据服务数据集来源标识无效。');
  if ((kind === 'metric' || kind === 'compute') && !uuid.test(id)) invalid('数据服务指标/计算来源标识无效。');
  if (kind === 'semantic') {
    if (Object.hasOwn(input, 'version')) invalid('语义来源不接受数字版本号；请固定模型版本。');
    const modelVersion = text(input.modelVersion, '数据服务语义模型版本无效。', 200);
    const typeId = text(input.typeId, '数据服务语义对象类型无效。', 200);
    return {kind, id, modelVersion, typeId};
  }
  if (Object.hasOwn(input, 'modelVersion') || Object.hasOwn(input, 'typeId')) invalid('只有语义来源可以指定模型版本与对象类型。');
  let version: number | undefined;
  if (input.version !== undefined) {
    if (kind === 'asset' || kind === 'dataset') invalid('资产/数据集来源不接受版本号；指标与计算定义可固定版本。');
    if (!Number.isSafeInteger(input.version) || Number(input.version) < 1 || Number(input.version) > 1_000_000) invalid('数据服务来源版本号无效。');
    version = Number(input.version);
  }
  return {kind, id, ...(version ? {version} : {})};
}
function filterEntry(value: unknown, index: number): DataServiceFilter {
  const input = record(value, `第 ${index + 1} 个数据服务过滤条件无效。`);
  exactKeys(input, ['columnId','op','value'], `第 ${index + 1} 个数据服务过滤条件包含不支持的参数。`);
  const op = String(input.op) as DataServiceFilterOp;
  if (!FILTER_OPS.includes(op)) invalid('数据服务过滤方式无效。');
  const columnId = text(input.columnId, '数据服务过滤列引用无效。', SERVICE_LIMITS.refLength);
  if (op === 'in') {
    if (!Array.isArray(input.value) || !input.value.length || input.value.length > SERVICE_LIMITS.inValues) invalid('in 过滤需要 1–100 个取值。');
    return {columnId, op, value: input.value.map(scalar)};
  }
  return {columnId, op, value: scalar(input.value)};
}

/** Parse and normalize a service definition. No source is read here. */
export function parseDataServiceDefinition(value: unknown): DataServiceDefinition {
  const input = record(value, '数据服务定义格式无效。');
  exactKeys(input, ['source','columns','filters','maxRows','description'], '数据服务定义包含不支持的参数。');
  const source = sourceEntry(input.source);
  if (!Array.isArray(input.columns) || !input.columns.length || input.columns.length > SERVICE_LIMITS.columns) invalid(`数据服务需要 1–${SERVICE_LIMITS.columns} 个输出列。`);
  const columns = input.columns.map(item => text(item, '数据服务输出列引用无效。', SERVICE_LIMITS.refLength));
  if (new Set(columns).size !== columns.length) invalid('数据服务输出列不能重复。');
  if (input.filters !== undefined && (!Array.isArray(input.filters) || input.filters.length > SERVICE_LIMITS.filters)) invalid(`数据服务基础过滤最多 ${SERVICE_LIMITS.filters} 个。`);
  const filters = input.filters === undefined ? [] : input.filters.map(filterEntry);
  if (!Number.isSafeInteger(input.maxRows) || Number(input.maxRows) < 1 || Number(input.maxRows) > SERVICE_LIMITS.maxRows) invalid(`数据服务行数上限必须是 1–${SERVICE_LIMITS.maxRows} 的整数。`);
  let description: string | undefined;
  if (input.description !== undefined) description = text(input.description, '数据服务说明无效。', SERVICE_LIMITS.descriptionLength);
  return {source, columns, filters, maxRows: Number(input.maxRows), ...(description ? {description} : {})};
}

export function dataServiceName(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > SERVICE_LIMITS.nameLength || control.test(value)) invalid('数据服务名称需要填写，最多 120 字。');
  return value.trim();
}
export function dataServiceCreateInput(value: unknown): DataServiceCreateInput {
  const input = record(value, '创建数据服务请求格式无效。');
  exactKeys(input, ['name','definition'], '创建数据服务请求包含不支持的参数。');
  return {name: dataServiceName(input.name), definition: parseDataServiceDefinition(input.definition)};
}
export function dataServiceUpdateInput(value: unknown): DataServiceUpdateInput {
  const input = record(value, '更新数据服务请求格式无效。');
  exactKeys(input, ['revision','name','definition'], '更新数据服务请求包含不支持的参数。');
  if (!Number.isSafeInteger(input.revision) || Number(input.revision) < 1) invalid('数据服务修订号无效。');
  const result: DataServiceUpdateInput = {revision: Number(input.revision)};
  if (input.name !== undefined) result.name = dataServiceName(input.name);
  if (input.definition !== undefined) result.definition = parseDataServiceDefinition(input.definition);
  if (result.name === undefined && result.definition === undefined) invalid('数据服务更新至少需要名称或定义之一。');
  return result;
}

export function dataServiceDefinitionDigest(definition: DataServiceDefinition): string {
  return createHash('sha256').update(canonicalComputeJson(definition)).digest('hex');
}

/** Start of the sliding quota window; invocations strictly after this instant count. */
export function quotaWindowStart(now: Date = new Date()): Date {
  return new Date(now.getTime() - SERVICE_QUOTA_WINDOW_MINUTES * 60_000);
}

/** A positive hourly quota is an inclusive cap; `0` disables the quota entirely. */
export function quotaAvailable(quotaPerHour: number, usedLastHour: number): boolean {
  if (!Number.isSafeInteger(quotaPerHour) || quotaPerHour < 0) return false;
  if (!Number.isSafeInteger(usedLastHour) || usedLastHour < 0) return false;
  return quotaPerHour === 0 || usedLastHour < quotaPerHour;
}

/** Canonical idempotency key: one request id per (service, consumer) is the same invocation. */
export function dataServiceInvocationKey(serviceId: string, consumerId: string, requestId: string): string {
  dataServiceId(serviceId);
  dataServiceConsumerId(consumerId);
  if (typeof requestId !== 'string' || !requestId.length || requestId.length > SERVICE_LIMITS.requestLength || control.test(requestId)) invalid('数据服务调用需要有效的 requestId（最多 200 字）。');
  return serviceId + '\u0000' + consumerId + '\u0000' + requestId;
}

export function dataServiceConsumerRegisterInput(value: unknown): DataServiceConsumerRegisterInput {
  const input = value === undefined ? {} : record(value, '消费方注册请求格式无效。');
  exactKeys(input, ['consumerId','label','quotaPerHour'], '消费方注册请求包含不支持的参数。');
  const result: DataServiceConsumerRegisterInput = {};
  if (input.consumerId !== undefined) result.consumerId = dataServiceConsumerId(input.consumerId);
  if (input.label !== undefined) {
    if (typeof input.label !== 'string' || input.label.length > SERVICE_LIMITS.labelLength || control.test(input.label)) invalid('消费方名称无效，最多 120 字。');
    result.label = input.label.trim();
  }
  if (input.quotaPerHour !== undefined) {
    if (!Number.isSafeInteger(input.quotaPerHour) || Number(input.quotaPerHour) < 0 || Number(input.quotaPerHour) > SERVICE_LIMITS.quotaMax) invalid(`消费方每小时配额必须是 0–${SERVICE_LIMITS.quotaMax} 的整数（0 表示不限）。`);
    result.quotaPerHour = Number(input.quotaPerHour);
  }
  return result;
}

export function dataServiceInvokeInput(value: unknown): DataServiceInvokeInput {
  const input = record(value, '数据服务调用请求格式无效。');
  exactKeys(input, ['requestId','consumerId','filters','limit','page','pageSize'], '数据服务调用请求包含不支持的参数。');
  const requestId = text(input.requestId, '数据服务调用需要有效的 requestId（最多 200 字）。', SERVICE_LIMITS.requestLength);
  let filters: DataServiceFilter[] | undefined;
  if (input.filters !== undefined) {
    if (!Array.isArray(input.filters) || input.filters.length > SERVICE_LIMITS.filters) invalid(`调用过滤条件最多 ${SERVICE_LIMITS.filters} 个。`);
    filters = input.filters.map(filterEntry);
  }
  const limit = input.limit === undefined ? undefined : Number(input.limit);
  if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1 || limit > SERVICE_LIMITS.maxRows)) invalid(`调用行数上限必须是 1–${SERVICE_LIMITS.maxRows} 的整数。`);
  const page = input.page === undefined ? undefined : Number(input.page);
  if (page !== undefined && (!Number.isSafeInteger(page) || page < 1 || page > 1_000_000)) invalid('调用页码必须是 1–1000000 的整数。');
  const pageSize = input.pageSize === undefined ? undefined : Number(input.pageSize);
  if (pageSize !== undefined && (!Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > SERVICE_LIMITS.maxRows)) invalid(`每页行数必须是 1–${SERVICE_LIMITS.maxRows} 的整数。`);
  if (limit !== undefined && (page !== undefined || pageSize !== undefined)) invalid('limit 与 page/pageSize 不能同时提交。');
  return {
    requestId,
    ...(input.consumerId === undefined ? {} : {consumerId: dataServiceConsumerId(input.consumerId)}),
    ...(filters ? {filters} : {}),
    ...(limit ? {limit} : {}),
    ...(page ? {page} : {}),
    ...(pageSize ? {pageSize} : {}),
  };
}

function timestamp(value: unknown, message: string): string {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) invalid(message);
  return value;
}
export function dataServiceInvocationQuery(value: unknown): Required<Pick<DataServiceInvocationQuery,'page'|'pageSize'>> & Omit<DataServiceInvocationQuery,'page'|'pageSize'> {
  const input = value === undefined ? {} : record(value, '调用记录筛选格式无效。');
  exactKeys(input, ['page','pageSize','from','to','consumerId','status'], '调用记录筛选包含不支持的参数。');
  const page = input.page === undefined ? 1 : typeof input.page === 'string' ? (/^[1-9][0-9]*$/.test(input.page) ? Number(input.page) : Number.NaN) : Number(input.page);
  const pageSize = input.pageSize === undefined ? 20 : typeof input.pageSize === 'string' ? (/^[1-9][0-9]*$/.test(input.pageSize) ? Number(input.pageSize) : Number.NaN) : Number(input.pageSize);
  if (!Number.isSafeInteger(page) || page < 1 || page > 1_000_000) invalid('调用记录页码无效。');
  if (!Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > SERVICE_LIMITS.queryPageSize) invalid(`调用记录每页条数必须是 1–${SERVICE_LIMITS.queryPageSize} 的整数。`);
  const from = input.from === undefined ? undefined : timestamp(input.from, '调用记录起始时间无效。');
  const to = input.to === undefined ? undefined : timestamp(input.to, '调用记录结束时间无效。');
  if (from && to && from >= to) invalid('调用记录起始时间必须早于结束时间。');
  const status = input.status === undefined ? undefined : String(input.status) as DataServiceInvocationStatus;
  if (status !== undefined && !INVOCATION_STATUSES.includes(status)) invalid('调用记录状态无效。');
  return {
    page, pageSize,
    ...(from ? {from} : {}), ...(to ? {to} : {}),
    ...(input.consumerId === undefined ? {} : {consumerId: dataServiceConsumerId(input.consumerId)}),
    ...(status ? {status} : {}),
  };
}

export interface ResolvedServiceFilter {index: number; op: DataServiceFilterOp; values: string[]; type: DataColumnarColumn['type']}
function resolveFilter(filter: DataServiceFilter, columns: DataColumnarColumn[]): ResolvedServiceFilter {
  const index = columns.findIndex(column => column.id === filter.columnId);
  if (index < 0) invalid(`过滤列 ${filter.columnId} 不在当前可读来源或输出列中。`, 'SERVICE_UNKNOWN_COLUMN');
  const column = columns[index]!;
  const values = Array.isArray(filter.value) ? filter.value.map(scalar) : [scalar(filter.value)];
  if (['gt','gte','lt','lte'].includes(filter.op) && column.type !== 'number') invalid('大小比较只支持数值列。', 'SERVICE_TYPE_MISMATCH');
  if (filter.op === 'contains' && column.type !== 'string') invalid('包含过滤只支持文本列。', 'SERVICE_TYPE_MISMATCH');
  for (const value of values) {
    if (column.type === 'number' && !numericLiteral.test(value)) invalid('数值列的过滤值必须是数字。', 'SERVICE_TYPE_MISMATCH');
    if (column.type === 'boolean' && value !== 'true' && value !== 'false') invalid('布尔列的过滤值必须是 true 或 false。', 'SERVICE_TYPE_MISMATCH');
  }
  return {index, op: filter.op, values, type: column.type};
}
/** Resolve filters against the exact columns the caller may read; unknown columns are refused. */
export function resolveServiceFilters(filters: DataServiceFilter[], columns: DataColumnarColumn[]): ResolvedServiceFilter[] {
  return filters.map(filter => resolveFilter(filter, columns));
}
function numeric(value: string): number | null {
  if (value === '' || !numericLiteral.test(value)) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}
export function matchesServiceFilter(filter: ResolvedServiceFilter, row: string[]): boolean {
  const value = row[filter.index] ?? '';
  switch (filter.op) {
    case 'eq': return value === filter.values[0];
    case 'ne': return value !== filter.values[0];
    case 'contains': return value.includes(filter.values[0]!);
    case 'in': return filter.values.includes(value);
    default: {
      const left = numeric(value), right = numeric(filter.values[0]!);
      if (left === null || right === null) return false;
      return filter.op === 'gt' ? left > right : filter.op === 'gte' ? left >= right : filter.op === 'lt' ? left < right : left <= right;
    }
  }
}
/** Apply already-resolved filters to full-width rows. */
export function filterServiceRows(rows: string[][], filters: ResolvedServiceFilter[]): string[][] {
  let output = rows;
  for (const filter of filters) output = output.filter(row => matchesServiceFilter(filter, row));
  return output;
}
/** Select the contract columns in declared order and apply the page window. */
/** Field masks remove columns before projection; a selected hidden column must not fail as if the caller misspelled it. */
export function selectVisibleServiceColumns(columns: DataColumnarColumn[], selected: string[]): string[] {
  const visible = new Set(columns.map(column => column.id));
  return selected.filter(id => visible.has(id));
}
/** Only output columns that remain visible to this caller may participate in filters. */
export function serviceContractColumns(columns: DataColumnarColumn[], selected: string[], masked: string[] = []): DataColumnarColumn[] {
  const output = new Set(selectVisibleServiceColumns(columns, selected).filter(id => !masked.includes(id)));
  return columns.filter(column => output.has(column.id));
}

export function selectServiceColumns(columns: DataColumnarColumn[], rows: string[][], selected: string[], limit: number, offset = 0): {
  columns: DataColumnarColumn[]; rows: {row: number; values: string[]}[]; rowCount: number; total: number;
} {
  const positions = selected.map(id => {
    const index = columns.findIndex(column => column.id === id);
    if (index < 0) invalid(`输出列 ${id} 不在当前可读来源或输出列中。`, 'SERVICE_UNKNOWN_COLUMN');
    return index;
  });
  const outputColumns = positions.map((index, position) => ({...columns[index]!, id: selected[position]!}));
  const output = rows.slice(offset, offset + limit).map((row, index) => ({row: offset + index + 1, values: positions.map(position => row[position] ?? '')}));
  return {columns: outputColumns, rows: output, rowCount: output.length, total: rows.length};
}
