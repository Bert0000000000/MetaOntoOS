import {test} from 'node:test';
import assert from 'node:assert/strict';
import {encodeColumnar,decodeColumnar,queryColumnar,inferColumnarType,columnarDigest,columnarSourceInput,columnarListQuery,assertColumnarRowLimit,columnarCell} from '../src/data/columnar.ts';
import type {DataColumnarColumn} from '../../frontend/packages/workbench/src/contracts/data.ts';

const columns:DataColumnarColumn[]=[
  {id:'id',name:'编号',type:'string'},
  {id:'amount',name:'金额',type:'number'},
  {id:'paid',name:'已付',type:'boolean'},
];
const rows=[
  {row:1,values:['A','10','true']},
  {row:2,values:['B','20.5','false']},
  {row:3,values:['C','30','true']},
  {row:4,values:['D','','true']},
];

test('typed columns round-trip through Parquet with nulls preserved',async()=>{
  const bytes=encodeColumnar(columns,rows);
  assert.ok(bytes.byteLength>0);assert.equal(columnarDigest(bytes).length,64);
  const decoded=await decodeColumnar(bytes);
  assert.deepEqual(decoded.columns,['c0','c1','c2']);
  assert.deepEqual(decoded.rows,[['A','10','true'],['B','20.5','false'],['C','30','true'],['D','','true']]);
});

test('column types are inferred only when every present value fits',()=>{
  assert.equal(inferColumnarType(['1','2.5','-3']),'number');
  assert.equal(inferColumnarType(['1','x']),'string');
  assert.equal(inferColumnarType(['true','false']),'boolean');
  assert.equal(inferColumnarType(['','']),'string');
});

test('snapshot sources accept exactly one explicit kind and validate their identifiers',()=>{
  assert.deepEqual(columnarSourceInput({sourceKind:'asset',assetId:'a'.repeat(64)+'.t.'+Buffer.from('Sheet 1').toString('base64url')}),{sourceKind:'asset',assetId:'a'.repeat(64)+'.t.'+Buffer.from('Sheet 1').toString('base64url')});
  assert.deepEqual(columnarSourceInput({sourceKind:'dataset',datasetId:'b'.repeat(64)}),{sourceKind:'dataset',datasetId:'b'.repeat(64)});
  const mappingRunId='11111111-1111-4111-8111-111111111111';
  assert.deepEqual(columnarSourceInput({sourceKind:'mapping-result',mappingRunId}),{sourceKind:'mapping-result',mappingRunId});
  for(const bad of [undefined,null,{},[],{sourceKind:'asset'},{sourceKind:'asset',assetId:'not-an-asset'},{sourceKind:'asset',assetId:'a'.repeat(64)+'.t.'+Buffer.from('x').toString('base64url'),datasetId:'b'.repeat(64)},{sourceKind:'dataset',datasetId:'short'},{sourceKind:'dataset',datasetId:'b'.repeat(64),assetId:'x'},{sourceKind:'mapping-result',mappingRunId:'not-a-uuid'},{sourceKind:'other',assetId:'x'}])assert.throws(()=>columnarSourceInput(bad),{status:422,code:'INVALID_DATA_REQUEST'});
  assert.deepEqual(columnarListQuery(undefined),{});
  assert.deepEqual(columnarListQuery({}),{});
  assert.deepEqual(columnarListQuery({sourceKind:'dataset'}),{sourceKind:'dataset'});
  assert.throws(()=>columnarListQuery({sourceKind:'other'}),{status:422});
  assert.throws(()=>columnarListQuery({x:'1'}),{status:422});
});

test('the 100k ceiling and scalar cells are enforced before encoding',()=>{
  assert.doesNotThrow(()=>assertColumnarRowLimit(100_000));
  assert.throws(()=>assertColumnarRowLimit(100_001),{status:422,code:'COLUMNAR_TOO_LARGE'});
  assert.throws(()=>assertColumnarRowLimit(-1),{status:422,code:'COLUMNAR_SOURCE_UNAVAILABLE'});
  assert.equal(columnarCell(null),'');assert.equal(columnarCell(undefined),'');assert.equal(columnarCell('x'),'x');
  assert.equal(columnarCell(12),'12');assert.equal(columnarCell(false),'false');assert.equal(columnarCell({}),'');
});

test('columnar queries filter, sort and aggregate with exact invalid-cell accounting',()=>{
  const paid=queryColumnar(columns,rows.map(row=>row.values),{filters:[{columnId:'paid',op:'eq',value:'true'}],page:1,pageSize:10});
  assert.equal(paid.pagination.total,3);
  assert.deepEqual(paid.rows.map(row=>row.values[0]),['A','C','D']);
  const sum=queryColumnar(columns,rows.map(row=>row.values),{filters:[{columnId:'paid',op:'eq',value:'true'}],aggregate:{kind:'sum',columnId:'amount'},page:1,pageSize:10});
  assert.equal(sum.aggregate!.value,40);
  assert.equal(sum.aggregate!.invalidRows,0,'empty cells are skipped like the row query, never counted as zero');
  const descending=queryColumnar(columns,rows.map(row=>row.values),{sort:{columnId:'amount',direction:'desc'},page:1,pageSize:10});
  assert.deepEqual(descending.rows.map(row=>row.values[0]),['C','B','A','D']);
  const contains=queryColumnar(columns,rows.map(row=>row.values),{filters:[{columnId:'id',op:'contains',value:'B'}],page:1,pageSize:10});
  assert.equal(contains.pagination.total,1);
  assert.throws(()=>queryColumnar(columns,rows.map(row=>row.values),{filters:[{columnId:'missing',op:'eq',value:'x'}]}),{status:422});
  assert.throws(()=>queryColumnar(columns,rows.map(row=>row.values),{page:9,pageSize:10}),{status:422});
});
