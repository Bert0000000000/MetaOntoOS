/**
 * Columnar fact snapshots: immutable rows exported to Parquet and stored as objects.
 *
 * The database keeps only the manifest (source, digest, storage key, layout). Rows are read back
 * from Parquet for filtering, sorting and aggregation, so a large fact set does not need a row table
 * or a second copy in PostgreSQL. Values stay strings at the boundary; numeric aggregation parses
 * them and reports cells it could not count instead of treating them as zero.
 */
import {createHash} from 'node:crypto';
import {parquetWriteBuffer} from 'hyparquet-writer';
import {parquetReadObjects} from 'hyparquet';
import type {DataColumnarColumn,DataColumnarQueryResult,DataQueryInput} from '../../../frontend/packages/workbench/src/contracts/data.ts';
import {DomainError} from '../ontology/domain.ts';
import {dataQuery} from './domain.ts';

export const COLUMNAR_LIMITS = {rows: 100_000, responseBytes: 2 * 1024 * 1024} as const;

export function columnarDigest(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** A column is numeric only when every present value is a plain finite decimal. */
export function inferColumnarType(values: (string | null)[]): DataColumnarColumn['type'] {
  const present = values.filter(value => value !== null && value !== '');
  if (!present.length) return 'string';
  if (present.every(value => value === 'true' || value === 'false')) return 'boolean';
  if (present.every(value => /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(value!))) return 'number';
  return 'string';
}

/** Internal Parquet fields are positional, so duplicate display names cannot collide. */
const field = (index: number) => 'c' + index;

export function encodeColumnar(columns: DataColumnarColumn[], rows: {row: number; values: string[]}[]): Uint8Array {
  const columnData = columns.map((column, index) => {
    const raw = rows.map(row => {
      const value = row.values[index];
      return value === undefined || value === '' ? null : value;
    });
    if (column.type === 'number') return {name: field(index), data: raw.map(value => value === null ? null : Number(value)), type: 'DOUBLE' as const};
    if (column.type === 'boolean') return {name: field(index), data: raw.map(value => value === null ? null : value === 'true'), type: 'BOOLEAN' as const};
    return {name: field(index), data: raw, type: 'STRING' as const};
  });
  return new Uint8Array(parquetWriteBuffer({columnData}));
}

export async function decodeColumnar(bytes: Uint8Array): Promise<{columns: string[]; rows: string[][]}> {
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const file = {byteLength: buffer.byteLength, slice: (start: number, end: number) => buffer.slice(start, end)};
  const rows = await parquetReadObjects({file}) as Array<Record<string, unknown>>;
  if (!rows.length) return {columns: [], rows: []};
  const keys = Object.keys(rows[0]).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
  return {
    columns: keys,
    rows: rows.map(row => keys.map(key => {
      const value = row[key];
      return value === null || value === undefined ? '' : String(value);
    })),
  };
}

function numeric(value: string): number | null {
  const parsed = Number(value);
  return value !== '' && Number.isFinite(parsed) ? parsed : null;
}

export function queryColumnar(columns: DataColumnarColumn[], encoded: string[][], input: DataQueryInput): DataColumnarQueryResult {
  const query = dataQuery(input);
  const indexById = new Map(columns.map((column, index) => [column.id, index]));
  const resolve = (columnId: string) => {
    const index = indexById.get(columnId);
    if (index === undefined) throw new DomainError('列不属于此列式快照。', 422, 'COLUMNAR_COLUMN_INVALID');
    return index;
  };
  const filters = query.filters.map(filter => ({...filter, index: resolve(filter.columnId), numeric: ['gt', 'gte', 'lt', 'lte'].includes(filter.op)}));
  const sort = query.sort === undefined ? undefined : {index: resolve(query.sort.columnId), direction: query.sort.direction};
  const aggregate = query.aggregate === undefined ? undefined : {kind: query.aggregate.kind, index: query.aggregate.columnId === undefined ? undefined : resolve(query.aggregate.columnId)};

  const matched: string[][] = [];
  for (const row of encoded) {
    let ok = true;
    for (const filter of filters) {
      const value = row[filter.index] ?? '';
      if (filter.op === 'notEmpty') { if (!value) ok = false; }
      else if (filter.numeric) {
        const left = numeric(value), right = numeric(filter.value!);
        if (left === null || right === null) ok = false;
        else ok = filter.op === 'gt' ? left > right : filter.op === 'gte' ? left >= right : filter.op === 'lt' ? left < right : left <= right;
      } else if (filter.op === 'eq') ok = value === filter.value;
      else if (filter.op === 'contains') ok = value.includes(filter.value!);
      if (!ok) break;
    }
    if (ok) matched.push(row);
  }

  let aggregateValue: number | null = null, invalidRows = 0;
  if (aggregate) {
    if (aggregate.kind === 'count') aggregateValue = matched.length;
    else if (aggregate.index === undefined) throw new DomainError('统计需要指定列。', 422, 'COLUMNAR_COLUMN_INVALID');
    else {
      let sum = 0, count = 0, min = Infinity, max = -Infinity;
      for (const row of matched) {
        const raw = row[aggregate.index] ?? '';
        if (raw === '') continue;
        const value = numeric(raw);
        if (value === null) { invalidRows++; continue; }
        sum += value; count++; min = Math.min(min, value); max = Math.max(max, value);
      }
      aggregateValue = count === 0 ? null : aggregate.kind === 'sum' ? sum : aggregate.kind === 'avg' ? sum / count : aggregate.kind === 'min' ? min : max;
    }
  }

  if (sort) {
    const sign = sort.direction === 'desc' ? -1 : 1, type = columns[sort.index].type;
    matched.sort((a, b) => {
      const left = a[sort.index] ?? '', right = b[sort.index] ?? '';
      const compared = type === 'number'
        ? (numeric(left) ?? Number.NEGATIVE_INFINITY) - (numeric(right) ?? Number.NEGATIVE_INFINITY)
        : left < right ? -1 : left > right ? 1 : 0;
      return compared * sign;
    });
  }

  const total = matched.length, totalPages = Math.max(1, Math.ceil(total / query.pageSize));
  if (query.page > totalPages) throw new DomainError('页码超出此列式快照的范围。', 422, 'DATA_PAGE_RANGE');
  const offset = (query.page - 1) * query.pageSize;
  const rows = matched.slice(offset, offset + query.pageSize).map((values, index) => ({row: offset + index + 1, values: [...values]}));
  const result: DataColumnarQueryResult = {
    snapshotId: '', columns, rows,
    pagination: {page: query.page, pageSize: query.pageSize, total, totalPages},
    aggregate: aggregate ? {kind: aggregate.kind, columnId: aggregate.index === undefined ? null : columns[aggregate.index].id, value: aggregateValue, invalidRows} : null,
    complete: true,
  };
  if (Buffer.byteLength(JSON.stringify(result), 'utf8') > COLUMNAR_LIMITS.responseBytes) {
    throw new DomainError('列式查询结果超过响应上限，请缩小页面。', 413, 'COLUMNAR_RESPONSE_TOO_LARGE');
  }
  return result;
}
