import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {MetricDefinition} from '../../frontend/packages/workbench/src/contracts/data.ts';
import {compileMetricDefinition,compareMetricResults,diffMetricDefinitions,executeMetricQuery,metricDefinitionDigest,parseMetricDefinition,parseMetricQueryInput,resolveMetricQuery,type MetricCompiled} from '../src/data/metric.ts';
import type {ComputeSourceSchema} from '../src/data/compute.ts';

const assetId = 'a'.repeat(64) + '.t.b3JkZXJz';
const schema: ComputeSourceSchema = {
  kind: 'asset', id: assetId, name: '订单',
  columns: [
    {id: 'column-1', name: '客户', type: 'string'},
    {id: 'column-2', name: '金额', type: 'number'},
    {id: 'column-3', name: '日期', type: 'string'},
    {id: 'column-4', name: '数量', type: 'number'},
  ],
  rows: [
    {row: 1, values: ['A', '10', '2026-01-01', '1']},
    {row: 2, values: ['A', '20', '2026-01-15', '2']},
    {row: 3, values: ['B', '5', '2026-02-02', '3']},
    {row: 4, values: ['B', '30', '2026-02-02', '4']},
  ],
};
const base: MetricDefinition = {
  source: {kind: 'asset', id: assetId},
  measures: [{id: 'm1', name: '金额合计', type: 'sum', columnId: 'column-2'}, {id: 'm0', name: '行数', type: 'count'}],
  dimensions: [{id: 'd1', name: '客户', columnId: 'column-1'}],
  filters: [],
};
const compile = (definition: MetricDefinition): MetricCompiled => compileMetricDefinition(parseMetricDefinition(definition), schema);
const run = (definition: MetricDefinition, query: unknown, revision = 1) => {
  const compiled = compile(definition);
  return executeMetricQuery(compiled, resolveMetricQuery(compiled, parseMetricQueryInput(query)), revision);
};

test('metric definitions reject unknown keys, bad measures and reserved time ids', () => {
  assert.throws(() => parseMetricDefinition({...base, extra: true}), {status: 422, code: 'INVALID_METRIC_DEFINITION'});
  assert.throws(() => parseMetricDefinition({...base, measures: []}), {status: 422, code: 'INVALID_METRIC_DEFINITION'});
  assert.throws(() => parseMetricDefinition({...base, measures: Array.from({length: 11}, (_, index) => ({id: 'm' + index, name: 'm', type: 'count'}))}), {status: 422, code: 'INVALID_METRIC_DEFINITION'});
  assert.throws(() => parseMetricDefinition({...base, measures: [{id: 'm1', name: '金额', type: 'sum'}]}), {status: 422, code: 'INVALID_METRIC_DEFINITION'});
  assert.throws(() => parseMetricDefinition({...base, measures: [{id: 'm1', name: '行数', type: 'count', columnId: 'column-2'}]}), {status: 422, code: 'INVALID_METRIC_DEFINITION'});
  assert.throws(() => parseMetricDefinition({...base, measures: [{id: '1bad', name: '行数', type: 'count'}]}), {status: 422, code: 'INVALID_METRIC_DEFINITION'});
  assert.throws(() => parseMetricDefinition({...base, dimensions: [{id: 'time', name: '时间', columnId: 'column-3'}]}), {status: 422, code: 'INVALID_METRIC_DEFINITION'});
  assert.throws(() => parseMetricDefinition({...base, grain: {columnId: 'column-3', unit: 'hour'}}), {status: 422, code: 'INVALID_METRIC_DEFINITION'});
  assert.throws(() => parseMetricDefinition({...base, source: {kind: 'asset', id: 'not-an-asset'}}), {status: 422, code: 'INVALID_METRIC_DEFINITION'});
  assert.throws(() => parseMetricDefinition({...base, filters: [{columnId: 'column-1', op: 'in', value: []}]}), {status: 422, code: 'INVALID_METRIC_DEFINITION'});
});

test('compilation resolves columns and refuses aggregate/type mismatches', () => {
  const compiled = compile(base);
  assert.deepEqual(compiled.measures.map(measure => [measure.id, measure.type, measure.column?.id ?? null]), [['m1', 'sum', 'column-2'], ['m0', 'count', null]]);
  assert.equal(compiled.dimensions[0]!.column.id, 'column-1');
  assert.throws(() => compile({...base, measures: [{id: 'm1', name: '客户', type: 'sum', columnId: 'column-1'}]}), {status: 422, code: 'METRIC_TYPE_MISMATCH'});
  assert.throws(() => compile({...base, measures: [{id: 'm1', name: '缺失', type: 'sum', columnId: 'column-9'}]}), {status: 422, code: 'METRIC_UNKNOWN_COLUMN'});
  assert.throws(() => compile({...base, filters: [{columnId: 'column-2', op: 'contains', value: 'A'}]}), {status: 422, code: 'METRIC_TYPE_MISMATCH'});
  assert.throws(() => compile({...base, filters: [{columnId: 'column-2', op: 'gt', value: 'x'}]}), {status: 422, code: 'METRIC_TYPE_MISMATCH'});
  assert.throws(() => compile({...base, grain: {columnId: 'column-2', unit: 'day'}}), {status: 422, code: 'METRIC_TYPE_MISMATCH'});
});

test('query execution applies base filters, grouping, grain, time range and limits', () => {
  const filtered: MetricDefinition = {...base, filters: [{columnId: 'column-2', op: 'gt', value: 5}]};
  const grouped = run(filtered, {groupBy: ['d1']});
  assert.deepEqual(grouped.rows, [
    {dimensions: {d1: 'A'}, measures: {m1: '30', m0: '2'}},
    {dimensions: {d1: 'B'}, measures: {m1: '30', m0: '1'}},
  ]);
  assert.equal(grouped.totals.rowCount, 3);
  assert.equal(grouped.totals.measures.m1, '60');
  assert.equal(grouped.evidence.groupCount, 2);
  assert.equal(grouped.evidence.matchedRowCount, 3);
  assert.equal(grouped.evidence.truncated, false);

  const ungrouped = run(filtered, {});
  assert.deepEqual(ungrouped.rows, [{dimensions: {}, measures: {m1: '60', m0: '3'}}]);
  assert.equal(ungrouped.totals.measures.m0, '3');

  const limited = run(filtered, {groupBy: ['d1'], limit: 1});
  assert.equal(limited.rows.length, 1);
  assert.equal(limited.evidence.groupCount, 2);
  assert.equal(limited.evidence.truncated, true);

  const grained: MetricDefinition = {...base, grain: {columnId: 'column-3', unit: 'day'}};
  const daily = run(grained, {groupBy: ['time']});
  assert.deepEqual(daily.rows.map(row => row.dimensions.time), ['2026-01-01', '2026-01-15', '2026-02-02']);
  const monthly = run({...base, grain: {columnId: 'column-3', unit: 'month'}}, {groupBy: ['time']});
  assert.deepEqual(monthly.rows.map(row => [row.dimensions.time, row.measures.m1]), [['2026-01', '30'], ['2026-02', '35']]);
  const weekly = run({...base, grain: {columnId: 'column-3', unit: 'week'}}, {groupBy: ['time']});
  assert.deepEqual(weekly.rows.map(row => row.dimensions.time), ['2026-W01', '2026-W03', '2026-W06']);

  const ranged = run(grained, {groupBy: ['time'], timeRange: {from: '2026-02-01', to: '2026-03-01'}});
  assert.deepEqual(ranged.rows.map(row => [row.dimensions.time, row.measures.m0]), [['2026-02-02', '2']]);
  assert.equal(ranged.totals.rowCount, 2);
});

test('queries may filter only declared columns and group only declared dimensions', () => {
  const compiled = compile(base);
  assert.throws(() => resolveMetricQuery(compiled, parseMetricQueryInput({filters: [{columnId: 'column-3', op: 'eq', value: '2026-01-01'}]})), {status: 422, code: 'METRIC_UNDECLARED_COLUMN'});
  assert.throws(() => resolveMetricQuery(compiled, parseMetricQueryInput({groupBy: ['d9']})), {status: 422, code: 'METRIC_UNKNOWN_DIMENSION'});
  assert.throws(() => resolveMetricQuery(compiled, parseMetricQueryInput({groupBy: ['time']})), {status: 422, code: 'METRIC_UNKNOWN_DIMENSION'});
  assert.throws(() => resolveMetricQuery(compiled, parseMetricQueryInput({timeRange: {from: '2026-01-01'}})), {status: 422, code: 'INVALID_METRIC_QUERY'});
  assert.throws(() => parseMetricQueryInput({limit: 1001}), {status: 422, code: 'INVALID_METRIC_QUERY'});
  assert.throws(() => parseMetricQueryInput({sql: 'select 1'}), {status: 422, code: 'INVALID_METRIC_QUERY'});
  const declared = resolveMetricQuery(compiled, parseMetricQueryInput({filters: [{columnId: 'column-2', op: 'gte', value: '10'}]}));
  assert.equal(declared.filters[0]!.values[0], '10');
});

test('metric digest is order independent and diff classifies population changes as breaking', () => {
  const reordered = {filters: base.filters, dimensions: base.dimensions, measures: base.measures, source: base.source} as MetricDefinition;
  assert.equal(metricDefinitionDigest(base), metricDefinitionDigest(reordered));

  const addedMeasure = diffMetricDefinitions(1, 2, base, {...base, measures: [...base.measures, {id: 'm2', name: '数量', type: 'sum', columnId: 'column-4'}]});
  assert.deepEqual(addedMeasure.summary, {breaking: 0, compatible: 1});
  assert.equal(addedMeasure.changes[0]!.classification, 'COMPATIBLE');

  const renamed = diffMetricDefinitions(1, 2, base, {...base, measures: [{...base.measures[0]!, name: '金额总计'}, base.measures[1]!]});
  assert.deepEqual(renamed.summary, {breaking: 0, compatible: 1});
  assert.equal(renamed.changes[0]!.classification, 'COMPATIBLE');

  const retyped = diffMetricDefinitions(1, 2, base, {...base, measures: [{...base.measures[0]!, type: 'avg'}, base.measures[1]!]});
  assert.equal(retyped.changes[0]!.classification, 'BREAKING');

  const removedDimension = diffMetricDefinitions(1, 2, base, {...base, dimensions: []});
  assert.equal(removedDimension.changes[0]!.classification, 'BREAKING');

  const filtered = diffMetricDefinitions(1, 2, base, {...base, filters: [{columnId: 'column-2', op: 'gt', value: 5}]});
  assert.equal(filtered.summary.breaking, 1);
  assert.equal(filtered.changes[0]!.kind, 'filter');

  const grained = diffMetricDefinitions(1, 2, base, {...base, grain: {columnId: 'column-3', unit: 'day'}});
  assert.equal(grained.changes[0]!.kind, 'grain');
  assert.equal(grained.changes[0]!.classification, 'BREAKING');
  assert.deepEqual(diffMetricDefinitions(1, 2, base, base).changes, []);
});

test('consistency reports identical and divergent revisions without hiding differences', () => {
  const left = run(base, {groupBy: ['d1']}, 1);
  const same = run(base, {groupBy: ['d1']}, 1);
  assert.equal(compareMetricResults(left, same).consistent, true);

  const right = run({...base, measures: [{id: 'm1', name: '金额合计', type: 'avg', columnId: 'column-2'}, base.measures[1]!]}, {groupBy: ['d1']}, 2);
  const comparison = compareMetricResults(left, right);
  assert.equal(comparison.consistent, false);
  assert.deepEqual(comparison.differences.rows.map(row => row.group), ['d1=A', 'd1=B']);
  assert.deepEqual(comparison.differences.rows[0]!.measures.m1, {a: '30', b: '15'});
  assert.deepEqual(comparison.differences.totals.m1, {a: '65', b: '16.25'});
  assert.deepEqual([comparison.a.revision, comparison.b.revision], [1, 2]);
  assert.equal(comparison.a.rowCount, 4);
});
