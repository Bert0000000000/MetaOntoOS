/**
 * Versioned metric definitions: named measures, dimensions, base filters and an optional time grain
 * over one existing asset or integration dataset.
 *
 * As with saved compute definitions there is no expression language and no caller SQL. A definition
 * only names source columns; the server resolves every reference against the current (already
 * field-masked) source structure, compiles a bounded aggregation and returns rows with evidence.
 * Callers may add filters only on declared columns, group only by declared dimension ids and cap
 * the row count.
 */
import {createHash} from 'node:crypto';
import {DomainError} from '../ontology/domain.ts';
import {canonicalComputeJson,type ComputeSourceSchema} from './compute.ts';
import type {DataColumnarColumn} from '../../../frontend/packages/workbench/src/contracts/data.ts';
import type {
  MetricConsistencyResult,MetricDefinition,MetricDefinitionCreateInput,MetricDefinitionUpdateInput,MetricDimension,
  MetricFilter,MetricFilterOp,MetricGrain,MetricGrainUnit,MetricMeasure,MetricMeasureValues,MetricMeasureType,
  MetricQueryEvidence,MetricQueryInput,MetricQueryResult,MetricQueryRow,MetricScalar,MetricSource,MetricVersionChange,
} from '../../../frontend/packages/workbench/src/contracts/data.ts';

export const METRIC_LIMITS = Object.freeze({
  definitions: 100,
  versions: 50,
  measures: 10,
  dimensions: 20,
  filters: 20,
  groupBy: 20,
  inValues: 100,
  queryRows: 1000,
  sourceRows: 20_000,
  nameLength: 120,
  idLength: 64,
  refLength: 220,
  valueLength: 200,
});

const MEASURE_TYPES: readonly MetricMeasureType[] = ['count','sum','avg','min','max'];
const FILTER_OPS: readonly MetricFilterOp[] = ['eq','ne','gt','gte','lt','lte','contains','in'];
const GRAIN_UNITS: readonly MetricGrainUnit[] = ['day','week','month'];
const TIME_DIMENSION = 'time';
const numericLiteral = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;
const control = /[\u0000-\u001f\u007f]/;
const datasetId = /^[a-f0-9]{64}$/;
const assetId = /^[a-f0-9]{64}\.(?:d|t\.[A-Za-z0-9_-]+)$/;
const definitionId = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const datePrefix = /^(\d{4})-(\d{2})-(\d{2})/;

function invalid(message: string, code = 'INVALID_METRIC_DEFINITION'): never { throw new DomainError(message, 422, code); }

function record(value: unknown, message: string, code = 'INVALID_METRIC_DEFINITION'): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid(message, code);
  return value as Record<string, unknown>;
}
function exactKeys(input: Record<string, unknown>, allowed: string[], message: string, code = 'INVALID_METRIC_DEFINITION'): void {
  if (Object.keys(input).some(key => !allowed.includes(key))) invalid(message, code);
}
function text(value: unknown, message: string, max: number = METRIC_LIMITS.valueLength): string {
  if (typeof value !== 'string' || !value.length || value.length > max || control.test(value)) invalid(message);
  return value;
}
function columnRef(value: unknown): string { return text(value, '指标定义的列引用无效。', METRIC_LIMITS.refLength); }
function definitionKey(value: unknown, message: string): string {
  if (typeof value !== 'string' || !definitionId.test(value)) invalid(message);
  return value;
}
function scalar(value: unknown, columnType?: DataColumnarColumn['type']): string {
  if (typeof value === 'string') {
    if (!value.length || value.length > METRIC_LIMITS.valueLength || control.test(value)) invalid('指标过滤值无效。');
    if (columnType === 'number' && !numericLiteral.test(value)) invalid('数值列的过滤值必须是数字。', 'METRIC_TYPE_MISMATCH');
    if (columnType === 'boolean' && value !== 'true' && value !== 'false') invalid('布尔列的过滤值必须是 true 或 false。', 'METRIC_TYPE_MISMATCH');
    return value;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) invalid('指标过滤值无效。');
    if (columnType === 'boolean') invalid('布尔列的过滤值必须是 true 或 false。', 'METRIC_TYPE_MISMATCH');
    return String(value);
  }
  if (typeof value === 'boolean') {
    if (columnType === 'number') invalid('数值列的过滤值必须是数字。', 'METRIC_TYPE_MISMATCH');
    return String(value);
  }
  return invalid('指标过滤值无效。');
}

function sourceEntry(value: unknown): MetricSource {
  const input = record(value, '指标来源无效。');
  exactKeys(input, ['kind','id'], '指标来源包含不支持的参数。');
  if (input.kind !== 'asset' && input.kind !== 'dataset') invalid('指标来源类型无效（asset 或 dataset）。');
  const id = text(input.id, '指标来源标识无效。', 1500);
  if (input.kind === 'asset' && !assetId.test(id)) invalid('指标来源资产标识无效。');
  if (input.kind === 'dataset' && !datasetId.test(id)) invalid('指标来源数据集标识无效。');
  return {kind: input.kind, id};
}
function measureEntry(value: unknown, index: number): MetricMeasure {
  const input = record(value, `第 ${index + 1} 个指标度量无效。`);
  exactKeys(input, ['id','name','type','columnId'], `第 ${index + 1} 个指标度量包含不支持的参数。`);
  const id = definitionKey(input.id, `第 ${index + 1} 个指标度量标识无效（需以字母开头，最多 64 位）。`);
  const name = text(input.name, `第 ${index + 1} 个指标度量名称无效。`, METRIC_LIMITS.nameLength);
  const type = String(input.type) as MetricMeasureType;
  if (!MEASURE_TYPES.includes(type)) invalid('指标度量类型无效（count/sum/avg/min/max）。');
  if (type === 'count') {
    if (input.columnId !== undefined) invalid('计数度量不需要指定列。');
    return {id,name,type};
  }
  if (input.columnId === undefined) invalid('该度量需要指定列。');
  return {id,name,type,columnId: columnRef(input.columnId)};
}
function dimensionEntry(value: unknown, index: number): MetricDimension {
  const input = record(value, `第 ${index + 1} 个指标维度无效。`);
  exactKeys(input, ['id','name','columnId'], `第 ${index + 1} 个指标维度包含不支持的参数。`);
  const id = definitionKey(input.id, `第 ${index + 1} 个指标维度标识无效（需以字母开头，最多 64 位）。`);
  if (id === TIME_DIMENSION) invalid('time 是保留的时间维度标识，请使用其他维度标识。');
  return {
    id,
    name: text(input.name, `第 ${index + 1} 个指标维度名称无效。`, METRIC_LIMITS.nameLength),
    columnId: columnRef(input.columnId),
  };
}
function filterEntry(value: unknown, index: number): MetricFilter {
  const input = record(value, `第 ${index + 1} 个指标过滤条件无效。`);
  exactKeys(input, ['columnId','op','value'], `第 ${index + 1} 个指标过滤条件包含不支持的参数。`);
  const op = String(input.op) as MetricFilterOp;
  if (!FILTER_OPS.includes(op)) invalid('指标过滤方式无效。');
  const columnId = columnRef(input.columnId);
  if (op === 'in') {
    if (!Array.isArray(input.value) || !input.value.length || input.value.length > METRIC_LIMITS.inValues) invalid('in 过滤需要 1–100 个取值。');
    return {columnId, op, value: input.value.map(item => scalar(item))};
  }
  return {columnId, op, value: scalar(input.value)};
}
function grainEntry(value: unknown): MetricGrain {
  const input = record(value, '指标时间粒度无效。');
  exactKeys(input, ['columnId','unit'], '指标时间粒度包含不支持的参数。');
  const unit = String(input.unit) as MetricGrainUnit;
  if (!GRAIN_UNITS.includes(unit)) invalid('指标时间粒度单位无效（day/week/month）。');
  return {columnId: columnRef(input.columnId), unit};
}

/** Parse and normalize a metric definition. No source is read here. */
export function parseMetricDefinition(value: unknown): MetricDefinition {
  const input = record(value, '指标定义格式无效。');
  exactKeys(input, ['source','measures','dimensions','filters','grain'], '指标定义包含不支持的参数。');
  const source = sourceEntry(input.source);

  if (!Array.isArray(input.measures) || !input.measures.length || input.measures.length > METRIC_LIMITS.measures) invalid(`指标定义需要 1–${METRIC_LIMITS.measures} 个度量。`);
  const measures = input.measures.map(measureEntry);
  if (new Set(measures.map(measure => measure.id)).size !== measures.length) invalid('指标度量标识不能重复。');

  if (!Array.isArray(input.dimensions) || input.dimensions.length > METRIC_LIMITS.dimensions) invalid(`指标维度最多 ${METRIC_LIMITS.dimensions} 个。`);
  const dimensions = input.dimensions.map(dimensionEntry);
  if (new Set(dimensions.map(dimension => dimension.id)).size !== dimensions.length) invalid('指标维度标识不能重复。');

  if (!Array.isArray(input.filters) || input.filters.length > METRIC_LIMITS.filters) invalid(`指标过滤条件最多 ${METRIC_LIMITS.filters} 个。`);
  const filters = input.filters.map(filterEntry);

  const grain = input.grain === undefined ? undefined : grainEntry(input.grain);
  return {source, measures, dimensions, filters, ...(grain ? {grain} : {})};
}

export function metricDefinitionName(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > METRIC_LIMITS.nameLength || control.test(value)) invalid('指标定义名称需要填写，最多 120 字。');
  return value.trim();
}
export function metricDefinitionCreateInput(value: unknown): MetricDefinitionCreateInput {
  const input = record(value, '指标定义请求格式无效。');
  exactKeys(input, ['name','definition'], '指标定义请求包含不支持的参数。');
  return {name: metricDefinitionName(input.name), definition: parseMetricDefinition(input.definition)};
}
export function metricDefinitionUpdateInput(value: unknown): MetricDefinitionUpdateInput {
  const input = record(value, '指标定义更新请求格式无效。');
  exactKeys(input, ['revision','name','definition','status'], '指标定义更新请求包含不支持的参数。');
  if (!Number.isSafeInteger(input.revision) || Number(input.revision) < 1) invalid('指标定义修订号无效。');
  if (input.status !== undefined && input.status !== 'active' && input.status !== 'disabled') invalid('指标定义状态无效。');
  const result: MetricDefinitionUpdateInput = {revision: Number(input.revision)};
  if (input.name !== undefined) result.name = metricDefinitionName(input.name);
  if (input.definition !== undefined) result.definition = parseMetricDefinition(input.definition);
  if (input.status !== undefined) result.status = input.status;
  if (result.name === undefined && result.definition === undefined && result.status === undefined) invalid('指标定义更新至少需要名称、定义或状态之一。');
  return result;
}

export function metricDefinitionDigest(definition: MetricDefinition): string {
  return createHash('sha256').update(canonicalComputeJson(definition)).digest('hex');
}

// ---- Compilation against the current source structure ------------------------------------------

export interface MetricResolvedColumn {index: number; id: string; name: string; type: DataColumnarColumn['type']}
export interface MetricCompiledMeasure {id: string; name: string; type: MetricMeasureType; column: MetricResolvedColumn | null}
export interface MetricCompiledDimension {id: string; name: string; column: MetricResolvedColumn}
export interface MetricResolvedFilter {column: MetricResolvedColumn; op: MetricFilterOp; values: string[]}
export interface MetricCompiled {
  definition: MetricDefinition;
  schema: ComputeSourceSchema;
  measures: MetricCompiledMeasure[];
  dimensions: MetricCompiledDimension[];
  filters: MetricResolvedFilter[];
  grain?: {column: MetricResolvedColumn; unit: MetricGrainUnit};
}

function resolveColumn(ref: string, schema: ComputeSourceSchema): MetricResolvedColumn {
  const index = schema.columns.findIndex(column => column.id === ref);
  if (index < 0) invalid('指标定义引用的列不在当前可读来源中。', 'METRIC_UNKNOWN_COLUMN');
  const column = schema.columns[index]!;
  return {index, id: column.id, name: column.name, type: column.type};
}
function assertFilterValue(filter: MetricResolvedFilter): void {
  if (['gt','gte','lt','lte'].includes(filter.op) && filter.column.type !== 'number') invalid('大小比较只支持数值列。', 'METRIC_TYPE_MISMATCH');
  if (filter.op === 'contains' && filter.column.type !== 'string') invalid('包含过滤只支持文本列。', 'METRIC_TYPE_MISMATCH');
  for (const value of filter.values) {
    if (filter.column.type === 'number' && !numericLiteral.test(value)) invalid('数值列的过滤值必须是数字。', 'METRIC_TYPE_MISMATCH');
    if (filter.column.type === 'boolean' && value !== 'true' && value !== 'false') invalid('布尔列的过滤值必须是 true 或 false。', 'METRIC_TYPE_MISMATCH');
  }
}
function resolveFilter(filter: MetricFilter, schema: ComputeSourceSchema): MetricResolvedFilter {
  const column = resolveColumn(filter.columnId, schema);
  const values = Array.isArray(filter.value) ? filter.value.map(item => scalar(item)) : [scalar(filter.value)];
  const resolved: MetricResolvedFilter = {column, op: filter.op, values};
  assertFilterValue(resolved);
  return resolved;
}

/** Resolve every measure/dimension/filter/grain reference against the current source columns. */
export function compileMetricDefinition(definition: MetricDefinition, schema: ComputeSourceSchema): MetricCompiled {
  const measures = definition.measures.map(measure => {
    const column = measure.type === 'count' ? null : resolveColumn(measure.columnId!, schema);
    if ((measure.type === 'sum' || measure.type === 'avg') && column?.type !== 'number') invalid('求和与平均度量只支持数值列。', 'METRIC_TYPE_MISMATCH');
    if ((measure.type === 'min' || measure.type === 'max') && (!column || column.type === 'boolean')) invalid('最小/最大度量只支持文本或数值列。', 'METRIC_TYPE_MISMATCH');
    return {id: measure.id, name: measure.name, type: measure.type, column};
  });
  const dimensions = definition.dimensions.map(dimension => ({
    id: dimension.id, name: dimension.name, column: resolveColumn(dimension.columnId, schema),
  }));
  const filters = definition.filters.map(filter => resolveFilter(filter, schema));
  let grain: MetricCompiled['grain'];
  if (definition.grain) {
    const column = resolveColumn(definition.grain.columnId, schema);
    if (column.type !== 'string') invalid('时间粒度列必须是文本日期列。', 'METRIC_TYPE_MISMATCH');
    grain = {column, unit: definition.grain.unit};
  }
  return {definition, schema, measures, dimensions, filters, ...(grain ? {grain} : {})};
}

// ---- Query input (declared columns only) ------------------------------------------------------

function queryRevision(value: unknown): number | undefined {
  if (value === undefined) return undefined;
  if (!Number.isSafeInteger(value) || Number(value) < 1) invalid('指标定义修订号无效。', 'INVALID_METRIC_QUERY');
  return Number(value);
}
/** Parse the caller-supplied query shape; declared-column checks happen in `resolveMetricQuery`. */
export function parseMetricQueryInput(value: unknown): MetricQueryInput {
  const input = value === undefined ? {} : record(value, '指标查询格式无效。', 'INVALID_METRIC_QUERY');
  exactKeys(input, ['revision','filters','groupBy','limit','timeRange'], '指标查询包含不支持的参数。', 'INVALID_METRIC_QUERY');
  const revision = queryRevision(input.revision);

  let filters: MetricFilter[] | undefined;
  if (input.filters !== undefined) {
    if (!Array.isArray(input.filters) || input.filters.length > METRIC_LIMITS.filters) invalid(`指标查询过滤条件最多 ${METRIC_LIMITS.filters} 个。`, 'INVALID_METRIC_QUERY');
    filters = input.filters.map(filterEntry);
  }
  let groupBy: string[] | undefined;
  if (input.groupBy !== undefined) {
    if (!Array.isArray(input.groupBy) || input.groupBy.length > METRIC_LIMITS.groupBy) invalid(`指标查询分组最多 ${METRIC_LIMITS.groupBy} 个。`, 'INVALID_METRIC_QUERY');
    groupBy = input.groupBy.map(item => columnRef(item));
    if (new Set(groupBy).size !== groupBy.length) invalid('指标查询分组不能重复。', 'INVALID_METRIC_QUERY');
  }
  const limit = input.limit === undefined ? METRIC_LIMITS.queryRows : Number(input.limit);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > METRIC_LIMITS.queryRows) invalid(`指标查询行数上限必须是 1–${METRIC_LIMITS.queryRows} 的整数。`, 'INVALID_METRIC_QUERY');

  let timeRange: MetricQueryInput['timeRange'];
  if (input.timeRange !== undefined) {
    const range = record(input.timeRange, '指标查询时间范围无效。', 'INVALID_METRIC_QUERY');
    exactKeys(range, ['from','to'], '指标查询时间范围包含不支持的参数。', 'INVALID_METRIC_QUERY');
    const from = range.from === undefined ? undefined : text(range.from, '时间范围起点无效。', 40);
    const to = range.to === undefined ? undefined : text(range.to, '时间范围终点无效。', 40);
    if (from && to && from >= to) invalid('时间范围起点必须早于终点。', 'INVALID_METRIC_QUERY');
    timeRange = {...(from ? {from} : {}), ...(to ? {to} : {})};
  }
  return {...(revision ? {revision} : {}), ...(filters ? {filters} : {}), ...(groupBy ? {groupBy} : {}), limit, ...(timeRange ? {timeRange} : {})};
}

/** Consistency input carries two revisions plus the exact same query for both. */
export function parseMetricConsistencyInput(value: unknown): {a?: number; b?: number; query: MetricQueryInput} {
  const input = value === undefined ? {} : record(value, '一致性对比请求格式无效。', 'INVALID_METRIC_QUERY');
  exactKeys(input, ['a','b','filters','groupBy','limit','timeRange'], '一致性对比请求包含不支持的参数。', 'INVALID_METRIC_QUERY');
  const a = queryRevision(input.a), b = queryRevision(input.b);
  const query = parseMetricQueryInput({
    ...(input.filters === undefined ? {} : {filters: input.filters}),
    ...(input.groupBy === undefined ? {} : {groupBy: input.groupBy}),
    ...(input.limit === undefined ? {} : {limit: input.limit}),
    ...(input.timeRange === undefined ? {} : {timeRange: input.timeRange}),
  });
  return {...(a ? {a} : {}), ...(b ? {b} : {}), query};
}

export interface MetricResolvedQuery {
  filters: MetricResolvedFilter[];
  groupBy: {id: string; column: MetricResolvedColumn | null; time?: boolean}[];
  limit: number;
  timeRange?: {from: string | null; to: string | null};
}

/** A caller may filter only columns that the definition declares. */
export function resolveMetricQuery(compiled: MetricCompiled, query: MetricQueryInput): MetricResolvedQuery {
  const allowed = new Set<string>();
  for (const dimension of compiled.dimensions) allowed.add(dimension.column.id);
  for (const measure of compiled.measures) if (measure.column) allowed.add(measure.column.id);
  if (compiled.grain) allowed.add(compiled.grain.column.id);
  const filters = (query.filters ?? []).map(filter => {
    if (!allowed.has(filter.columnId)) invalid('指标查询只能过滤已声明的维度或度量列。', 'METRIC_UNDECLARED_COLUMN');
    return resolveFilter(filter, compiled.schema);
  });
  const dimensions = new Map(compiled.dimensions.map(dimension => [dimension.id, dimension]));
  const groupBy = (query.groupBy ?? []).map(id => {
    const dimension = dimensions.get(id);
    if (dimension) return {id, column: dimension.column};
    if (id === TIME_DIMENSION && compiled.grain) return {id, column: compiled.grain.column, time: true};
    return invalid('指标查询分组必须是已声明的维度标识（或 time）。', 'METRIC_UNKNOWN_DIMENSION');
  });
  if (query.timeRange && !compiled.grain) invalid('指标定义没有时间粒度，不能按时间范围查询。', 'INVALID_METRIC_QUERY');
  if (query.timeRange && query.timeRange.from && !datePrefix.test(query.timeRange.from) || query.timeRange?.to && !datePrefix.test(query.timeRange.to!)) invalid('时间范围必须使用 YYYY-MM-DD 日期。', 'INVALID_METRIC_QUERY');
  return {
    filters, groupBy, limit: query.limit ?? METRIC_LIMITS.queryRows,
    ...(query.timeRange ? {timeRange: {from: query.timeRange.from ?? null, to: query.timeRange.to ?? null}} : {}),
  };
}

// ---- Execution --------------------------------------------------------------------------------

function numeric(value: string): number | null {
  if (value === '' || !numericLiteral.test(value)) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}
function matchesFilter(filter: MetricResolvedFilter, row: string[]): boolean {
  const value = row[filter.column.index] ?? '';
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

function utcDay(value: string): Date | null {
  const match = datePrefix.exec(value);
  if (!match) return null;
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date;
}
function isoWeek(date: Date): string {
  const cursor = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNumber = cursor.getUTCDay() || 7;
  cursor.setUTCDate(cursor.getUTCDate() + 4 - dayNumber);
  const yearStart = new Date(Date.UTC(cursor.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((cursor.getTime() - yearStart.getTime()) / 86_400_000) + 1) / 7);
  return `${cursor.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}
function bucketTime(value: string, unit: MetricGrainUnit): string {
  const date = utcDay(value);
  if (!date) return '';
  if (unit === 'day') return value.slice(0, 10);
  if (unit === 'month') return value.slice(0, 7);
  return isoWeek(date);
}

function measureValues(compiled: MetricCompiled, rows: string[][]): {measures: MetricMeasureValues; invalidRows: number} {
  const measures: MetricMeasureValues = {};
  let invalidRows = 0;
  for (const measure of compiled.measures) {
    if (measure.type === 'count') { measures[measure.id] = String(rows.length); continue; }
    const index = measure.column!.index;
    const numbers: number[] = [], texts: string[] = [];
    for (const row of rows) {
      const raw = row[index] ?? '';
      if (raw === '') continue;
      if (measure.column!.type === 'number') {
        const parsed = numeric(raw);
        if (parsed === null) { invalidRows++; continue; }
        numbers.push(parsed);
      } else texts.push(raw);
    }
    if (measure.type === 'sum') measures[measure.id] = numbers.length ? String(numbers.reduce((total, item) => total + item, 0)) : null;
    else if (measure.type === 'avg') measures[measure.id] = numbers.length ? String(numbers.reduce((total, item) => total + item, 0) / numbers.length) : null;
    else if (measure.type === 'min') measures[measure.id] = numbers.length ? String(Math.min(...numbers)) : texts.length ? texts.reduce((min, item) => item < min ? item : min) : null;
    else measures[measure.id] = numbers.length ? String(Math.max(...numbers)) : texts.length ? texts.reduce((max, item) => item > max ? item : max) : null;
  }
  return {measures, invalidRows};
}
function groupKey(values: string[]): string { return values.join('\u0000'); }

export function metricSourceDigest(schema: ComputeSourceSchema): string {
  return createHash('sha256').update(canonicalComputeJson({
    kind: schema.kind, id: schema.id, name: schema.name, rowCount: schema.rows.length, columns: schema.columns,
  })).digest('hex');
}

/** Execute a compiled metric over already-loaded (and already bounded) source rows. */
export function executeMetricQuery(compiled: MetricCompiled, query: MetricResolvedQuery, revision: number): MetricQueryResult {
  const from = query.timeRange?.from ? utcDay(query.timeRange.from) : null;
  const to = query.timeRange?.to ? utcDay(query.timeRange.to) : null;
  if (query.timeRange?.from && !from) invalid('时间范围起点无效。', 'INVALID_METRIC_QUERY');
  if (query.timeRange?.to && !to) invalid('时间范围终点无效。', 'INVALID_METRIC_QUERY');

  let rows = compiled.schema.rows.map(item => item.values);
  for (const filter of compiled.filters) rows = rows.filter(row => matchesFilter(filter, row));
  for (const filter of query.filters) rows = rows.filter(row => matchesFilter(filter, row));
  if (from || to) {
    const grainIndex = compiled.grain!.column.index;
    rows = rows.filter(row => {
      const date = utcDay(row[grainIndex] ?? '');
      if (!date) return false;
      return (!from || date.getTime() >= from.getTime()) && (!to || date.getTime() < to.getTime());
    });
  }

  const grouped = new Map<string, {values: string[]; rows: string[][]}>();
  if (!query.groupBy.length) grouped.set('', {values: [], rows});
  else for (const row of rows) {
    const values = query.groupBy.map(group => group.time ? bucketTime(row[group.column!.index] ?? '', compiled.grain!.unit) : row[group.column!.index] ?? '');
    const key = groupKey(values);
    const existing = grouped.get(key);
    if (existing) existing.rows.push(row);
    else grouped.set(key, {values, rows: [row]});
  }

  const groupCount = grouped.size;
  const ordered = Array.from(grouped.entries()).sort((left, right) => left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0);
  const rowsOut: MetricQueryRow[] = ordered.slice(0, query.limit).map(([, group]) => ({
    dimensions: Object.fromEntries(query.groupBy.map((entry, index) => [entry.id, group.values[index] ?? ''])),
    measures: measureValues(compiled, group.rows).measures,
  }));
  const totals = measureValues(compiled, rows);
  const evidence: MetricQueryEvidence = {
    definitionRevision: revision,
    digest: metricDefinitionDigest(compiled.definition),
    sourceDigest: metricSourceDigest(compiled.schema),
    rowCount: compiled.schema.rows.length,
    matchedRowCount: rows.length,
    groupCount,
    truncated: groupCount > query.limit,
    generatedAt: new Date().toISOString(),
  };
  return {rows: rowsOut, totals: {measures: totals.measures, rowCount: rows.length}, evidence};
}

// ---- Version diff -----------------------------------------------------------------------------

const filterKey = (filter: MetricFilter): string => canonicalComputeJson(filter);
function measureEqual(left: MetricMeasure, right: MetricMeasure): boolean {
  return left.name === right.name && left.type === right.type && (left.columnId ?? '') === (right.columnId ?? '');
}
function dimensionEqual(left: MetricDimension, right: MetricDimension): boolean {
  return left.name === right.name && left.columnId === right.columnId;
}
function measureDetails(measure: MetricMeasure): string {
  return `${measure.name}（${measure.type}${measure.columnId ? ' · ' + measure.columnId : ''}）`;
}
function dimensionDetails(dimension: MetricDimension): string {
  return `${dimension.name}（${dimension.columnId}）`;
}
function grainKey(grain?: MetricGrain): string { return grain ? grain.columnId + ':' + grain.unit : ''; }

/**
 * Compare two definition revisions. Adding a measure/dimension or renaming a display name is
 * compatible; removing or re-defining anything that changes the population, grouping or a
 * measure's numeric meaning is breaking.
 */
export function diffMetricDefinitions(from: number, to: number, left: MetricDefinition, right: MetricDefinition): {
  from: number; to: number; changes: MetricVersionChange[]; summary: {breaking: number; compatible: number};
} {
  const changes: MetricVersionChange[] = [];
  if (left.source.kind !== right.source.kind || left.source.id !== right.source.id) {
    changes.push({kind: 'source', change: 'modified', classification: 'BREAKING', details: `${left.source.kind}:${left.source.id} → ${right.source.kind}:${right.source.id}`});
  }
  const leftMeasures = new Map(left.measures.map(measure => [measure.id, measure]));
  const rightMeasures = new Map(right.measures.map(measure => [measure.id, measure]));
  for (const [id, measure] of leftMeasures) {
    const next = rightMeasures.get(id);
    if (!next) changes.push({kind: 'measure', change: 'removed', id, classification: 'BREAKING', details: measureDetails(measure)});
    else if (!measureEqual(measure, next)) {
      const breaking = measure.type !== next.type || (measure.columnId ?? '') !== (next.columnId ?? '');
      changes.push({kind: 'measure', change: 'modified', id, classification: breaking ? 'BREAKING' : 'COMPATIBLE',
        details: `${measureDetails(measure)} → ${measureDetails(next)}`});
    }
  }
  for (const [id, measure] of rightMeasures) if (!leftMeasures.has(id)) changes.push({kind: 'measure', change: 'added', id, classification: 'COMPATIBLE', details: measureDetails(measure)});

  const leftDimensions = new Map(left.dimensions.map(dimension => [dimension.id, dimension]));
  const rightDimensions = new Map(right.dimensions.map(dimension => [dimension.id, dimension]));
  for (const [id, dimension] of leftDimensions) {
    const next = rightDimensions.get(id);
    if (!next) changes.push({kind: 'dimension', change: 'removed', id, classification: 'BREAKING', details: dimensionDetails(dimension)});
    else if (!dimensionEqual(dimension, next)) changes.push({kind: 'dimension', change: 'modified', id,
      classification: dimension.columnId !== next.columnId ? 'BREAKING' : 'COMPATIBLE', details: `${dimensionDetails(dimension)} → ${dimensionDetails(next)}`});
  }
  for (const [id, dimension] of rightDimensions) if (!leftDimensions.has(id)) changes.push({kind: 'dimension', change: 'added', id, classification: 'COMPATIBLE', details: dimensionDetails(dimension)});

  const leftFilters = new Map<string, number>(), rightFilters = new Map<string, number>();
  for (const filter of left.filters) leftFilters.set(filterKey(filter), (leftFilters.get(filterKey(filter)) ?? 0) + 1);
  for (const filter of right.filters) rightFilters.set(filterKey(filter), (rightFilters.get(filterKey(filter)) ?? 0) + 1);
  for (const [key, count] of leftFilters) {
    const remaining = count - (rightFilters.get(key) ?? 0);
    for (let index = 0; index < remaining; index++) changes.push({kind: 'filter', change: 'removed', classification: 'BREAKING', details: key});
  }
  for (const [key, count] of rightFilters) {
    const remaining = count - (leftFilters.get(key) ?? 0);
    for (let index = 0; index < remaining; index++) changes.push({kind: 'filter', change: 'added', classification: 'BREAKING', details: key});
  }

  if (grainKey(left.grain) !== grainKey(right.grain)) {
    changes.push({kind: 'grain', change: left.grain ? right.grain ? 'modified' : 'removed' : 'added', classification: 'BREAKING',
      details: `${grainKey(left.grain) || '无'} → ${grainKey(right.grain) || '无'}`});
  }
  const breaking = changes.filter(change => change.classification === 'BREAKING').length;
  return {from, to, changes, summary: {breaking, compatible: changes.length - breaking}};
}

// ---- Consistency ------------------------------------------------------------------------------

const groupLabel = (dimensions: Record<string, string>): string =>
  Object.keys(dimensions).sort().map(key => `${key}=${dimensions[key]}`).join(' · ') || '合计';

/** Compare two executions for the same query input without ever pretending they agree. */
export function compareMetricResults(a: MetricQueryResult, b: MetricQueryResult): MetricConsistencyResult {
  const index = (result: MetricQueryResult) => {
    const map = new Map<string, MetricQueryRow>();
    for (const row of result.rows) map.set(canonicalComputeJson(row.dimensions), row);
    return map;
  };
  const left = index(a), right = index(b);
  const onlyInA = Array.from(left.keys()).filter(key => !right.has(key)).map(key => groupLabel(left.get(key)!.dimensions));
  const onlyInB = Array.from(right.keys()).filter(key => !left.has(key)).map(key => groupLabel(right.get(key)!.dimensions));
  const rows: MetricConsistencyResult['differences']['rows'] = [];
  for (const [key, row] of left) {
    const other = right.get(key);
    if (!other) continue;
    const measures: Record<string, {a: string | null; b: string | null}> = {};
    for (const id of new Set([...Object.keys(row.measures), ...Object.keys(other.measures)])) {
      const av = row.measures[id] ?? null, bv = other.measures[id] ?? null;
      if (av !== bv) measures[id] = {a: av, b: bv};
    }
    if (Object.keys(measures).length) rows.push({group: groupLabel(row.dimensions), measures});
  }
  const totals: Record<string, {a: string | null; b: string | null}> = {};
  for (const id of new Set([...Object.keys(a.totals.measures), ...Object.keys(b.totals.measures)])) {
    const av = a.totals.measures[id] ?? null, bv = b.totals.measures[id] ?? null;
    if (av !== bv) totals[id] = {a: av, b: bv};
  }
  const consistent = !onlyInA.length && !onlyInB.length && !rows.length && !Object.keys(totals).length
    && a.totals.rowCount === b.totals.rowCount && a.evidence.groupCount === b.evidence.groupCount
    && a.rows.length === b.rows.length;
  return {
    consistent,
    a: {revision: a.evidence.definitionRevision, digest: a.evidence.digest, rowCount: a.totals.rowCount, groupCount: a.evidence.groupCount},
    b: {revision: b.evidence.definitionRevision, digest: b.evidence.digest, rowCount: b.totals.rowCount, groupCount: b.evidence.groupCount},
    differences: {onlyInA, onlyInB, rows, totals},
  };
}

export function metricQueryId(value: string): void {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)) {
    throw new DomainError('指标定义标识无效。', 422, 'INVALID_DATA_REQUEST');
  }
}
export function metricRevision(value: string | number): number {
  const revision = typeof value === 'number' ? value : /^[1-9][0-9]{0,5}$/.test(value) ? Number(value) : Number.NaN;
  if (!Number.isSafeInteger(revision) || revision < 1) throw new DomainError('指标版本号无效。', 422, 'INVALID_DATA_REQUEST');
  return revision;
}
