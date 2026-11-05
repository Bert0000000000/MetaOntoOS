/**
 * Saved compute definitions: a declarative, bounded query/join over existing table assets or
 * integration datasets.
 *
 * There is deliberately no expression language and no caller SQL. A definition only names sources,
 * columns, filters, sort keys, an optional aggregation and a row limit. Every column reference is
 * resolved against the current source structure at save and execution time; unknown, hidden or
 * ambiguous columns are refused. Joins are equality joins folded left-to-right in memory, so a
 * single run can never issue a caller-shaped database query.
 */
import {createHash} from 'node:crypto';
import {DomainError} from '../ontology/domain.ts';
import type {ComputeAggregation,ComputeDefinition,ComputeFilter,ComputeFilterOp,ComputeJoin,ComputeScalar,ComputeSort,ComputeSource,DataColumnarColumn} from '../../../frontend/packages/workbench/src/contracts/data.ts';

export const COMPUTE_LIMITS = Object.freeze({
  definitions: 100,
  runs: 50,
  sourceRows: 20_000,
  resultRows: 50_000,
  fields: 50,
  filters: 20,
  sorts: 5,
  groupBy: 10,
  joins: 3,
  inValues: 100,
  nameLength: 120,
  refLength: 220,
  valueLength: 200,
});

const FILTER_OPS: readonly ComputeFilterOp[] = ['eq','ne','gt','gte','lt','lte','contains','in'];
const AGGREGATES: readonly ComputeAggregation['type'][] = ['count','sum','avg','min','max'];
const numericLiteral = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;
const control = /[\u0000-\u001f\u007f]/;
const datasetId = /^[a-f0-9]{64}$/;
const assetId = /^[a-f0-9]{64}\.(?:d|t\.[A-Za-z0-9_-]+)$/;
const qualifiedRef = /^s([0-3])\.(.+)$/;

function invalid(message: string, code = 'INVALID_COMPUTE_DEFINITION'): never { throw new DomainError(message, 422, code); }

export interface ComputeSourceSchema {
  kind: ComputeSource['kind'];
  id: string;
  name: string;
  columns: DataColumnarColumn[];
  rows: {row: number; values: string[]}[];
}

export interface ResolvedColumn {source: number; column: number; id: string; name: string; type: DataColumnarColumn['type']}
export interface ResolvedFilter {column: ResolvedColumn; op: ComputeFilterOp; values: string[]}
export interface ResolvedSort {column: ResolvedColumn; direction: 'asc' | 'desc'; outputIndex?: number}

export interface CompiledCompute {
  definition: ComputeDefinition;
  schemas: ComputeSourceSchema[];
  outputColumns: DataColumnarColumn[];
  fields: ResolvedColumn[];
  filters: ResolvedFilter[];
  sort: ResolvedSort[];
  aggregation?: {type: ComputeAggregation['type']; column: ResolvedColumn | null; groupBy: ResolvedColumn[]; outputIndex: number};
  joins: {left: ResolvedColumn; right: ResolvedColumn}[];
}

function record(value: unknown, message: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid(message);
  return value as Record<string, unknown>;
}
function exactKeys(input: Record<string, unknown>, allowed: string[], message: string): void {
  if (Object.keys(input).some(key => !allowed.includes(key))) invalid(message);
}
function text(value: unknown, message: string, max: number = COMPUTE_LIMITS.valueLength): string {
  if (typeof value !== 'string' || !value.length || value.length > max || control.test(value)) invalid(message);
  return value;
}
function columnRef(value: unknown): string {
  const ref = text(value, '计算定义的列引用无效。', COMPUTE_LIMITS.refLength);
  const match = qualifiedRef.exec(ref);
  if (match) {
    const column = match[2]!;
    if (!column || column.length > COMPUTE_LIMITS.refLength) invalid('计算定义的列引用无效。');
  }
  return ref;
}
function scalar(value: unknown, columnType?: DataColumnarColumn['type']): string {
  if (typeof value === 'string') {
    if (!value.length || value.length > COMPUTE_LIMITS.valueLength || control.test(value)) invalid('计算定义的过滤值无效。');
    if (columnType === 'number' && !numericLiteral.test(value)) invalid('数值列的过滤值必须是数字。', 'COMPUTE_TYPE_MISMATCH');
    if (columnType === 'boolean' && value !== 'true' && value !== 'false') invalid('布尔列的过滤值必须是 true 或 false。', 'COMPUTE_TYPE_MISMATCH');
    return value;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) invalid('计算定义的过滤值无效。');
    if (columnType === 'boolean') invalid('布尔列的过滤值必须是 true 或 false。', 'COMPUTE_TYPE_MISMATCH');
    return String(value);
  }
  if (typeof value === 'boolean') {
    if (columnType === 'number') invalid('数值列的过滤值必须是数字。', 'COMPUTE_TYPE_MISMATCH');
    return String(value);
  }
  return invalid('计算定义的过滤值无效。');
}
function sourceEntry(value: unknown, index: number): ComputeSource {
  const input = record(value, `第 ${index + 1} 个计算来源无效。`);
  exactKeys(input, ['kind','id'], `第 ${index + 1} 个计算来源包含不支持的参数。`);
  if (input.kind !== 'asset' && input.kind !== 'dataset') invalid(`第 ${index + 1} 个计算来源类型无效。`);
  const id = text(input.id, `第 ${index + 1} 个计算来源标识无效。`, 1500);
  if (input.kind === 'asset' && !assetId.test(id)) invalid('计算来源资产标识无效。');
  if (input.kind === 'dataset' && !datasetId.test(id)) invalid('计算来源数据集标识无效。');
  return {kind: input.kind, id};
}
function filterEntry(value: unknown, index: number): ComputeFilter {
  const input = record(value, `第 ${index + 1} 个过滤条件无效。`);
  exactKeys(input, ['columnId','op','value'], `第 ${index + 1} 个过滤条件包含不支持的参数。`);
  const op = String(input.op);
  if (!FILTER_OPS.includes(op as ComputeFilterOp)) invalid('计算定义的过滤方式无效。');
  const columnId = columnRef(input.columnId);
  if (op === 'in') {
    if (!Array.isArray(input.value) || !input.value.length || input.value.length > COMPUTE_LIMITS.inValues) invalid('in 过滤需要 1–100 个取值。');
    return {columnId, op: op as ComputeFilterOp, value: input.value.map(item => scalar(item))};
  }
  return {columnId, op: op as ComputeFilterOp, value: scalar(input.value)};
}
function sortEntry(value: unknown, index: number): ComputeSort {
  const input = record(value, `第 ${index + 1} 个排序条件无效。`);
  exactKeys(input, ['columnId','direction'], `第 ${index + 1} 个排序条件包含不支持的参数。`);
  if (input.direction !== 'asc' && input.direction !== 'desc') invalid('计算定义的排序方向无效。');
  return {columnId: columnRef(input.columnId), direction: input.direction};
}
function aggregationEntry(value: unknown): ComputeAggregation {
  const input = record(value, '计算定义的聚合配置无效。');
  exactKeys(input, ['type','columnId','groupBy'], '计算定义的聚合配置包含不支持的参数。');
  const type = String(input.type) as ComputeAggregation['type'];
  if (!AGGREGATES.includes(type)) invalid('计算定义的聚合方式无效。');
  if (type === 'count' && input.columnId !== undefined) invalid('计数聚合不需要指定列。');
  const columnId = type === 'count' ? undefined : columnRef(input.columnId);
  let groupBy: string[] = [];
  if (input.groupBy !== undefined) {
    if (!Array.isArray(input.groupBy) || input.groupBy.length > COMPUTE_LIMITS.groupBy) invalid('分组列最多 10 个。');
    groupBy = input.groupBy.map(item => columnRef(item));
    if (new Set(groupBy).size !== groupBy.length) invalid('分组列不能重复。');
  }
  return {type, ...(columnId ? {columnId} : {}), ...(groupBy.length ? {groupBy} : {})};
}
function joinEntry(value: unknown, index: number): ComputeJoin {
  const input = record(value, `第 ${index + 1} 个连接声明无效。`);
  exactKeys(input, ['left','right'], `第 ${index + 1} 个连接声明包含不支持的参数。`);
  const left = columnRef(input.left), right = columnRef(input.right);
  if (!qualifiedRef.test(left) || !qualifiedRef.test(right)) invalid('连接列必须使用来源限定写法（如 s0.column-1）。');
  return {left, right};
}
function splitRef(ref: string): {source: number; columnId: string} | null {
  const match = qualifiedRef.exec(ref);
  return match ? {source: Number(match[1]), columnId: match[2]!} : null;
}

/** Parse and normalize a definition; no source is read here, so this is safe to call anywhere. */
export function parseComputeDefinition(value: unknown): ComputeDefinition {
  const input = record(value, '计算定义格式无效。');
  exactKeys(input, ['kind','sources','fields','filters','sort','aggregation','joins','limit'], '计算定义包含不支持的参数。');
  if (input.kind !== 'query' && input.kind !== 'join') invalid('计算定义类型无效（query 或 join）。');

  if (!Array.isArray(input.sources) || !input.sources.length) invalid('计算定义至少需要一个来源。');
  const sources = input.sources.map(sourceEntry);
  if (new Set(sources.map(source => source.kind + ':' + source.id)).size !== sources.length) invalid('计算来源不能重复。');
  const maxSources = input.kind === 'query' ? 1 : 4;
  if (sources.length > maxSources) invalid(input.kind === 'query' ? '查询定义只能有一个来源。' : '连接定义最多支持 4 个来源。');
  if (input.kind === 'join' && sources.length < 2) invalid('连接定义至少需要 2 个来源。');

  if (!Array.isArray(input.fields) || !input.fields.length || input.fields.length > COMPUTE_LIMITS.fields) invalid(`计算定义需要 1–${COMPUTE_LIMITS.fields} 个输出字段。`);
  const fields = input.fields.map(item => columnRef(item));
  if (new Set(fields).size !== fields.length) invalid('输出字段不能重复。');

  if (!Array.isArray(input.filters) || input.filters.length > COMPUTE_LIMITS.filters) invalid('过滤条件最多 20 个。');
  const filters = input.filters.map(filterEntry);

  if (!Array.isArray(input.sort) || input.sort.length > COMPUTE_LIMITS.sorts) invalid('排序条件最多 5 个。');
  const sort = input.sort.map(sortEntry);
  if (new Set(sort.map(item => item.columnId)).size !== sort.length) invalid('排序列不能重复。');

  const aggregation = input.aggregation === undefined ? undefined : aggregationEntry(input.aggregation);

  if (!Number.isSafeInteger(input.limit) || Number(input.limit) < 1 || Number(input.limit) > COMPUTE_LIMITS.resultRows) invalid(`结果行数上限必须是 1–${COMPUTE_LIMITS.resultRows} 的整数。`);

  let joins: ComputeJoin[] | undefined;
  if (input.kind === 'query') {
    if (input.joins !== undefined) invalid('查询定义不接受连接声明。');
  } else {
    if (!Array.isArray(input.joins) || input.joins.length !== sources.length - 1) invalid('连接定义需要为每个新增来源声明一个连接（来源数 − 1）。');
    joins = input.joins.map(joinEntry);
    const joined = new Set([0]);
    for (const join of joins) {
      const left = splitRef(join.left)!, right = splitRef(join.right)!;
      if (!joined.has(left.source)) invalid('连接左侧必须是已加入的来源。');
      if (joined.has(right.source)) invalid('连接右侧必须是尚未加入的来源。');
      if (left.source === right.source) invalid('连接两侧不能来自同一个来源。');
      joined.add(right.source);
    }
    if (joined.size !== sources.length) invalid('连接声明必须覆盖所有来源。');
  }

  return {
    kind: input.kind, sources, fields, filters, sort,
    ...(aggregation ? {aggregation} : {}),
    ...(joins ? {joins} : {}),
    limit: Number(input.limit),
  };
}

/** Definition names are display text only; column identifiers remain the only executable input. */
export function computeDefinitionName(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > COMPUTE_LIMITS.nameLength || control.test(value)) invalid('计算定义名称需要填写，最多 120 字。');
  return value.trim();
}

export function computeDefinitionCreateInput(value: unknown): {name: string; definition: ComputeDefinition} {
  const input = record(value, '计算定义请求格式无效。');
  exactKeys(input, ['name','definition'], '计算定义请求包含不支持的参数。');
  return {name: computeDefinitionName(input.name), definition: parseComputeDefinition(input.definition)};
}

export function computeDefinitionUpdateInput(value: unknown): {revision: number; name?: string; definition?: ComputeDefinition; status?: 'active' | 'disabled'} {
  const input = record(value, '计算定义更新请求格式无效。');
  exactKeys(input, ['revision','name','definition','status'], '计算定义更新请求包含不支持的参数。');
  if (!Number.isSafeInteger(input.revision) || Number(input.revision) < 1) invalid('计算定义修订号无效。');
  if (input.status !== undefined && input.status !== 'active' && input.status !== 'disabled') invalid('计算定义状态无效。');
  const result: {revision: number; name?: string; definition?: ComputeDefinition; status?: 'active' | 'disabled'} = {revision: Number(input.revision)};
  if (input.name !== undefined) result.name = computeDefinitionName(input.name);
  if (input.definition !== undefined) result.definition = parseComputeDefinition(input.definition);
  if (input.status !== undefined) result.status = input.status;
  if (result.name === undefined && result.definition === undefined && result.status === undefined) invalid('计算定义更新至少需要名称、定义或状态之一。');
  return result;
}

export function computeRunInput(value: unknown): {requestId: string} {
  const input = record(value, '执行请求格式无效。');
  exactKeys(input, ['requestId'], '执行请求包含不支持的参数。');
  if (typeof input.requestId !== 'string' || !input.requestId.length || input.requestId.length > 200 || control.test(input.requestId)) invalid('执行请求需要有效的 requestId（最多 200 字）。');
  return {requestId: input.requestId};
}

export function computeRunQuery(value: unknown): {definitionId?: string; limit: number} {
  const input = value === undefined ? {} : record(value, '运行记录筛选格式无效。');
  exactKeys(input, ['definitionId','limit'], '运行记录筛选包含不支持的参数。');
  if (input.definitionId !== undefined && (typeof input.definitionId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(input.definitionId))) invalid('运行记录的计算定义标识无效。');
  const limit = input.limit === undefined ? COMPUTE_LIMITS.runs : Number(input.limit);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > COMPUTE_LIMITS.runs) invalid('运行记录数量必须是 1–50 的整数。');
  return {...(input.definitionId ? {definitionId: input.definitionId} : {}), limit};
}

export function canonicalComputeJson(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonicalComputeJson).join(',') + ']';
  if (value && typeof value === 'object') {
    const input = value as Record<string, unknown>;
    return '{' + Object.keys(input).sort().map(key => JSON.stringify(key) + ':' + canonicalComputeJson(input[key])).join(',') + '}';
  }
  return JSON.stringify(value);
}

export function computeDefinitionDigest(definition: ComputeDefinition): string {
  return createHash('sha256').update(canonicalComputeJson(definition)).digest('hex');
}

export function computeRequestDigest(requestId: string): string {
  return createHash('sha256').update('compute-run:' + requestId).digest('hex');
}

function resolveColumn(ref: string, kinds: ComputeDefinition['kind'], schemas: ComputeSourceSchema[]): ResolvedColumn {
  const split = splitRef(ref);
  let sourceIndex: number, columnId: string;
  if (split) {
    sourceIndex = split.source;
    columnId = split.columnId;
    if (sourceIndex >= schemas.length) invalid('列引用指向不存在的来源。', 'UNKNOWN_COMPUTE_COLUMN');
  } else {
    const matches: number[] = [];
    schemas.forEach((schema, index) => {
      if (schema.columns.some(column => column.id === ref)) matches.push(index);
    });
    if (!matches.length) invalid('列不属于任何计算来源。', 'UNKNOWN_COMPUTE_COLUMN');
    if (matches.length > 1) invalid('列名在多个来源中重复，请使用 s0.column-1 形式限定来源。', 'COMPUTE_AMBIGUOUS_COLUMN');
    if (kinds === 'join' && matches.length > 1) invalid('列名在多个来源中重复。', 'COMPUTE_AMBIGUOUS_COLUMN');
    sourceIndex = matches[0]!;
    columnId = ref;
  }
  const columnIndex = schemas[sourceIndex]!.columns.findIndex(column => column.id === columnId);
  if (columnIndex < 0) invalid('列不属于指定的计算来源。', 'UNKNOWN_COMPUTE_COLUMN');
  const column = schemas[sourceIndex]!.columns[columnIndex]!;
  return {source: sourceIndex, column: columnIndex, id: column.id, name: column.name, type: column.type};
}

function assertFilterValue(filter: ResolvedFilter): void {
  if (['gt','gte','lt','lte'].includes(filter.op) && filter.column.type !== 'number') invalid('大小比较只支持数值列。', 'COMPUTE_TYPE_MISMATCH');
  if (filter.op === 'contains' && filter.column.type !== 'string') invalid('包含过滤只支持文本列。', 'COMPUTE_TYPE_MISMATCH');
  for (const value of filter.values) {
    if (filter.column.type === 'number' && !numericLiteral.test(value)) invalid('数值列的过滤值必须是数字。', 'COMPUTE_TYPE_MISMATCH');
    if (filter.column.type === 'boolean' && value !== 'true' && value !== 'false') invalid('布尔列的过滤值必须是 true 或 false。', 'COMPUTE_TYPE_MISMATCH');
  }
}

function outputColumnsFor(definition: ComputeDefinition, fields: ResolvedColumn[]): DataColumnarColumn[] {
  const names = fields.map(column => column.name);
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  return fields.map(column => {
    const id = definition.kind === 'join' ? `s${column.source}.${column.id}` : column.id;
    const suffix = (counts.get(column.name) ?? 0) > 1 ? `（来源 ${column.source + 1}）` : '';
    return {id, name: column.name + suffix, type: column.type};
  });
}

/**
 * Resolve a parsed definition against loaded source structures. Source rows are bounded by the
 * caller; this function only validates references and derives the output layout.
 */
export function compileComputeDefinition(definition: ComputeDefinition, schemas: ComputeSourceSchema[]): CompiledCompute {
  if (schemas.length !== definition.sources.length) invalid('计算来源结构不完整。');
  const fields = definition.fields.map(ref => resolveColumn(ref, definition.kind, schemas));
  const filters = definition.filters.map(filter => {
    const column = resolveColumn(filter.columnId, definition.kind, schemas);
    const values = Array.isArray(filter.value) ? filter.value.map(item => scalar(item)) : [scalar(filter.value)];
    const resolved: ResolvedFilter = {column, op: filter.op, values};
    assertFilterValue(resolved);
    return resolved;
  });

  let aggregation: CompiledCompute['aggregation'];
  if (definition.aggregation) {
    const column = definition.aggregation.columnId ? resolveColumn(definition.aggregation.columnId, definition.kind, schemas) : null;
    if (definition.aggregation.type !== 'count' && !column) invalid('聚合需要指定列。');
    if ((definition.aggregation.type === 'sum' || definition.aggregation.type === 'avg') && column?.type !== 'number') invalid('求和与平均聚合只支持数值列。', 'COMPUTE_TYPE_MISMATCH');
    if (definition.aggregation.type === 'min' || definition.aggregation.type === 'max') {
      if (!column || column.type === 'boolean') invalid('最小/最大聚合只支持文本或数值列。', 'COMPUTE_TYPE_MISMATCH');
    }
    const groupBy = (definition.aggregation.groupBy ?? []).map(ref => resolveColumn(ref, definition.kind, schemas));
    const groupColumns = groupBy.map(column => definition.kind === 'join'
      ? {id: `s${column.source}.${column.id}`, name: column.name, type: column.type}
      : {id: column.id, name: column.name, type: column.type});
    const aggregateName = column ? column.name : '*';
    const aggregateType: DataColumnarColumn['type'] = definition.aggregation.type === 'min' || definition.aggregation.type === 'max' ? column!.type : 'number';
    const aggregateColumn: DataColumnarColumn = {id: 'aggregate', name: `${definition.aggregation.type}(${aggregateName})`, type: aggregateType};
    if (groupColumns.some(column => column.id === 'aggregate')) invalid('分组列不能使用 aggregate 标识。');
    if (new Set(groupColumns.map(column => column.id)).size !== groupColumns.length) invalid('分组列标识重复，请使用来源限定写法。');
    aggregation = {type: definition.aggregation.type, column, groupBy, outputIndex: groupColumns.length};
    const outputColumns = [...groupColumns, aggregateColumn];
    const sort = definition.sort.map(item => {
      const column = resolveColumn(item.columnId, definition.kind, schemas);
      const groupIndex = groupBy.findIndex(group => group.source === column.source && group.column === column.column);
      if (groupIndex >= 0) return {column, direction: item.direction, outputIndex: groupIndex};
      if (column && aggregation!.column && column.source === aggregation!.column.source && column.column === aggregation!.column.column) return {column, direction: item.direction, outputIndex: aggregation!.outputIndex};
      return invalid('聚合结果的排序必须引用分组列或聚合列。', 'COMPUTE_SORT_NOT_SELECTED');
    });
    return {definition, schemas, outputColumns, fields, filters, sort, aggregation, joins: []};
  }

  const outputColumns = outputColumnsFor(definition, fields);
  if (new Set(outputColumns.map(column => column.id)).size !== outputColumns.length) invalid('输出字段标识重复，请使用来源限定写法。');
  const joins = (definition.joins ?? []).map(join => ({
    left: resolveColumn(join.left, definition.kind, schemas),
    right: resolveColumn(join.right, definition.kind, schemas),
  }));
  for (const join of joins) {
    if (join.left.source === join.right.source) invalid('连接两侧不能来自同一个来源。');
    if (join.left.type !== join.right.type) invalid('连接两侧的列类型必须一致。', 'COMPUTE_TYPE_MISMATCH');
  }
  const acceptable = new Set(fields.map(column => column.source + ':' + column.column));
  const sort = definition.sort.map(item => {
    const column = resolveColumn(item.columnId, definition.kind, schemas);
    if (!acceptable.has(column.source + ':' + column.column)) invalid('排序必须引用已选择的输出字段。', 'COMPUTE_SORT_NOT_SELECTED');
    return {column, direction: item.direction};
  });
  return {definition, schemas, outputColumns, fields, filters, sort, joins};
}

function compare(left: string, right: string, type: DataColumnarColumn['type']): number {
  if (type === 'number') {
    const a = left === '' ? -Infinity : Number(left), b = right === '' ? -Infinity : Number(right);
    const av = Number.isFinite(a) ? a : -Infinity, bv = Number.isFinite(b) ? b : -Infinity;
    return av === bv ? 0 : av < bv ? -1 : 1;
  }
  return left < right ? -1 : left > right ? 1 : 0;
}

function numeric(value: string): number | null {
  if (value === '' || !numericLiteral.test(value)) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function matches(filter: ResolvedFilter, row: string[]): boolean {
  const value = row[filter.column.column] ?? '';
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

/** Fold the declared equality joins left-to-right; no cross join and no SQL is ever produced. */
function mergeSources(compiled: CompiledCompute): {rows: string[][]; positions: Map<string, number>} {
  const positions = new Map<string, number>();
  const first = compiled.schemas[0]!;
  first.columns.forEach((column, index) => positions.set('0:' + index, index));
  let rows = compiled.schemas[0]!.rows.map(row => [...row.values]);
  let width = first.columns.length;
  for (const join of compiled.joins) {
    const rightSource = join.right.source;
    const rightSchema = compiled.schemas[rightSource]!;
    rightSchema.columns.forEach((column, columnIndex) => positions.set(rightSource + ':' + columnIndex, width + columnIndex));
    const leftIndex = positions.get(join.left.source + ':' + join.left.column);
    if (leftIndex === undefined) invalid('连接左侧指向尚未加入的来源。');
    const groups = new Map<string, string[][]>();
    for (const row of rightSchema.rows) {
      const key = row.values[join.right.column] ?? '';
      const group = groups.get(key);
      if (group) group.push(row.values);
      else groups.set(key, [row.values]);
    }
    const merged: string[][] = [];
    for (const row of rows) {
      const matchesRight = groups.get(row[leftIndex] ?? '');
      if (!matchesRight) continue;
      for (const right of matchesRight) {
        merged.push([...row, ...right]);
        if (merged.length > COMPUTE_LIMITS.resultRows) invalid('连接结果超过 5 万行上限，请缩小来源或过滤范围。', 'COMPUTE_RESULT_TOO_LARGE');
      }
    }
    rows = merged;
    width += rightSchema.columns.length;
  }
  return {rows, positions};
}

export interface ComputeExecution {
  columns: DataColumnarColumn[];
  rows: {row: number; values: string[]}[];
  rowCount: number;
  invalidRows: number;
}

/** Execute a compiled definition over already-loaded (and already bounded) source rows. */
export function executeComputeDefinition(compiled: CompiledCompute): ComputeExecution {
  const {rows: merged, positions} = mergeSources(compiled);
  let rows = merged;
  for (const filter of compiled.filters) {
    const index = positions.get(filter.column.source + ':' + filter.column.column);
    if (index === undefined) invalid('过滤列不属于合并后的结果。');
    rows = rows.filter(row => matches(filter, row));
    if (rows.length > COMPUTE_LIMITS.resultRows) invalid('过滤结果超过 5 万行上限。', 'COMPUTE_RESULT_TOO_LARGE');
  }

  let invalidRows = 0;
  const project = (values: string[]) => compiled.fields.map(field => {
    const index = positions.get(field.source + ':' + field.column);
    return index === undefined ? '' : values[index] ?? '';
  });

  if (!compiled.aggregation) {
    rows.sort((left, right) => {
      for (const sort of compiled.sort) {
        const index = positions.get(sort.column.source + ':' + sort.column.column)!;
        const compared = compare(left[index] ?? '', right[index] ?? '', sort.column.type);
        if (compared) return compared * (sort.direction === 'desc' ? -1 : 1);
      }
      return 0;
    });
    const limited = rows.slice(0, compiled.definition.limit).map((row, index) => ({row: index + 1, values: project(row)}));
    return {columns: compiled.outputColumns, rows: limited, rowCount: limited.length, invalidRows};
  }

  const groupBy = compiled.aggregation.groupBy.map(column => positions.get(column.source + ':' + column.column)!);
  const groups = new Map<string, string[][]>();
  if (!groupBy.length) groups.set('', rows);
  else for (const row of rows) {
    const key = groupBy.map(index => row[index] ?? '').join('\u0000');
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  const aggregateIndex = compiled.aggregation.column ? positions.get(compiled.aggregation.column.source + ':' + compiled.aggregation.column.column)! : undefined;
  const aggregated = Array.from(groups.values()).map(group => {
    const values = groupBy.map(index => group[0]?.[index] ?? '');
    let value = '';
    if (compiled.aggregation!.type === 'count') value = String(group.length);
    else {
      const numbers: number[] = [], texts: string[] = [];
      for (const row of group) {
        const raw = aggregateIndex === undefined ? '' : row[aggregateIndex] ?? '';
        if (raw === '') continue;
        if (compiled.aggregation!.column!.type === 'number') {
          const parsed = numeric(raw);
          if (parsed === null) { invalidRows++; continue; }
          numbers.push(parsed);
        } else texts.push(raw);
      }
      if (compiled.aggregation!.type === 'sum') value = numbers.length ? String(numbers.reduce((total, item) => total + item, 0)) : '';
      else if (compiled.aggregation!.type === 'avg') value = numbers.length ? String(numbers.reduce((total, item) => total + item, 0) / numbers.length) : '';
      else if (compiled.aggregation!.type === 'min') value = numbers.length ? String(Math.min(...numbers)) : texts.length ? texts.reduce((min, item) => item < min ? item : min) : '';
      else value = numbers.length ? String(Math.max(...numbers)) : texts.length ? texts.reduce((max, item) => item > max ? item : max) : '';
    }
    return [...values, value];
  });
  if (aggregated.length > COMPUTE_LIMITS.resultRows) invalid('分组结果超过 5 万行上限。', 'COMPUTE_RESULT_TOO_LARGE');
  aggregated.sort((left, right) => {
    for (const sort of compiled.sort) {
      const index = sort.outputIndex!;
      const compared = compare(left[index] ?? '', right[index] ?? '', compiled.outputColumns[index]?.type ?? 'string');
      if (compared) return compared * (sort.direction === 'desc' ? -1 : 1);
    }
    return 0;
  });
  const limited = aggregated.slice(0, compiled.definition.limit).map((values, index) => ({row: index + 1, values}));
  return {columns: compiled.outputColumns, rows: limited, rowCount: limited.length, invalidRows};
}
