import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  COMPUTE_LIMITS,compileComputeDefinition,computeDefinitionDigest,computeDefinitionName,
  computeRunInput,computeRunQuery,executeComputeDefinition,parseComputeDefinition,type ComputeSourceSchema,
} from '../src/data/compute.ts';

const orders:ComputeSourceSchema={
  kind:'asset',id:'a'.repeat(64)+'.t.T1JD',name:'订单',
  columns:[{id:'column-1',name:'编号',type:'string'},{id:'column-2',name:'金额',type:'number'},{id:'column-3',name:'状态',type:'string'}],
  rows:[
    {row:1,values:['A','10','open']},
    {row:2,values:['B','20.5','closed']},
    {row:3,values:['C','30','open']},
    {row:4,values:['A','40','open']},
  ],
};
const customers:ComputeSourceSchema={
  kind:'asset',id:'b'.repeat(64)+'.t.T1JD',name:'客户',
  columns:[{id:'column-1',name:'编号',type:'string'},{id:'column-2',name:'名称',type:'string'},{id:'column-3',name:'等级',type:'number'}],
  rows:[
    {row:1,values:['A','甲','1']},
    {row:2,values:['B','乙','2']},
    {row:3,values:['A','甲二','3']},
  ],
};

const base=(overrides:Record<string,unknown>={})=>({
  kind:'query',sources:[{kind:'asset',id:orders.id}],fields:['column-1','column-2'],
  filters:[],sort:[],limit:100,...overrides,
});

test('definition parsing rejects unknown keys, wrong source shapes and unbounded values',()=>{
  assert.throws(()=>parseComputeDefinition({...base(),extra:true}),{code:'INVALID_COMPUTE_DEFINITION'});
  assert.throws(()=>parseComputeDefinition({...base(),kind:'sql'}),{code:'INVALID_COMPUTE_DEFINITION'});
  assert.throws(()=>parseComputeDefinition(base({sources:[]})),{code:'INVALID_COMPUTE_DEFINITION'});
  assert.throws(()=>parseComputeDefinition(base({sources:[{kind:'asset',id:orders.id},{kind:'asset',id:customers.id}]})),{code:'INVALID_COMPUTE_DEFINITION'});
  assert.throws(()=>parseComputeDefinition(base({fields:[]})),{code:'INVALID_COMPUTE_DEFINITION'});
  assert.throws(()=>parseComputeDefinition(base({fields:['column-1','column-1']})),{code:'INVALID_COMPUTE_DEFINITION'});
  assert.throws(()=>parseComputeDefinition(base({filters:[{columnId:'column-1',op:'regex',value:'x'}]})),{code:'INVALID_COMPUTE_DEFINITION'});
  assert.throws(()=>parseComputeDefinition(base({filters:[{columnId:'column-1',op:'in',value:['a','a'],extra:1}]})),{code:'INVALID_COMPUTE_DEFINITION'});
  assert.throws(()=>parseComputeDefinition(base({limit:0})),{code:'INVALID_COMPUTE_DEFINITION'});
  assert.throws(()=>parseComputeDefinition(base({limit:COMPUTE_LIMITS.resultRows+1})),{code:'INVALID_COMPUTE_DEFINITION'});
  assert.throws(()=>parseComputeDefinition(base({kind:'join',sources:[{kind:'asset',id:orders.id}],joins:[]})),{code:'INVALID_COMPUTE_DEFINITION'});
  assert.throws(()=>parseComputeDefinition(base({kind:'join',sources:[{kind:'asset',id:orders.id},{kind:'asset',id:customers.id}],joins:[{left:'column-1',right:'s1.column-1'}]})),{code:'INVALID_COMPUTE_DEFINITION'});
  assert.throws(()=>parseComputeDefinition(base({kind:'join',sources:[{kind:'asset',id:orders.id},{kind:'asset',id:customers.id}],joins:[{left:'s0.column-1',right:'s0.column-2'}]})),{code:'INVALID_COMPUTE_DEFINITION'});
  assert.throws(()=>computeDefinitionName('   '),{code:'INVALID_COMPUTE_DEFINITION'});
  assert.throws(()=>computeRunInput({requestId:''}),{code:'INVALID_COMPUTE_DEFINITION'});
  assert.throws(()=>computeRunQuery({limit:51}),{code:'INVALID_COMPUTE_DEFINITION'});
});

test('definition digests are stable across key order and change with the definition',()=>{
  const first=parseComputeDefinition(base({filters:[{columnId:'column-1',op:'eq',value:'A'}]}));
  const second=parseComputeDefinition({
    limit:100,sort:[],filters:[{value:'A',op:'eq',columnId:'column-1'}],fields:['column-1','column-2'],
    sources:[{id:orders.id,kind:'asset'}],kind:'query',
  });
  assert.equal(computeDefinitionDigest(first),computeDefinitionDigest(second));
  assert.notEqual(computeDefinitionDigest(first),computeDefinitionDigest(parseComputeDefinition(base())));
});

test('query compilation resolves columns and executes filters, sorting and limits',()=>{
  const definition=parseComputeDefinition(base({filters:[{columnId:'column-2',op:'gt',value:'10'}],sort:[{columnId:'column-2',direction:'desc'}],limit:2}));
  const compiled=compileComputeDefinition(definition,[orders]);
  assert.deepEqual(compiled.outputColumns.map(column=>[column.id,column.name,column.type]),[['column-1','编号','string'],['column-2','金额','number']]);
  const result=executeComputeDefinition(compiled);
  assert.deepEqual(result.rows.map(row=>row.values),[['A','40'],['C','30']]);
  assert.equal(result.rowCount,2);
});

test('query operations validate column existence, ambiguity and value types',()=>{
  const missing=parseComputeDefinition(base({fields:['column-9']}));
  assert.throws(()=>compileComputeDefinition(missing,[orders]),{code:'UNKNOWN_COMPUTE_COLUMN'});
  const ambiguous=parseComputeDefinition({
    kind:'join',sources:[{kind:'asset',id:orders.id},{kind:'asset',id:customers.id}],fields:['column-2'],
    filters:[],sort:[],joins:[{left:'s0.column-1',right:'s1.column-1'}],limit:10,
  });
  assert.throws(()=>compileComputeDefinition(ambiguous,[orders,customers]),{code:'COMPUTE_AMBIGUOUS_COLUMN'});
  const wrong=parseComputeDefinition(base({filters:[{columnId:'column-1',op:'gt',value:'10'}]}));
  assert.throws(()=>compileComputeDefinition(wrong,[orders]),{code:'COMPUTE_TYPE_MISMATCH'});
  const numeric=parseComputeDefinition(base({filters:[{columnId:'column-2',op:'eq',value:'abc'}]}));
  assert.throws(()=>compileComputeDefinition(numeric,[orders]),{code:'COMPUTE_TYPE_MISMATCH'});
  const sortMissing=parseComputeDefinition(base({fields:['column-1'],sort:[{columnId:'column-2',direction:'asc'}]}));
  assert.throws(()=>compileComputeDefinition(sortMissing,[orders]),{code:'COMPUTE_SORT_NOT_SELECTED'});
});

test('two-source equality joins merge matching rows without a cross join',()=>{
  const definition=parseComputeDefinition({
    kind:'join',sources:[{kind:'asset',id:orders.id},{kind:'asset',id:customers.id}],
    fields:['s0.column-1','s0.column-2','s1.column-2'],filters:[],sort:[{columnId:'s0.column-2',direction:'asc'}],
    joins:[{left:'s0.column-1',right:'s1.column-1'}],limit:100,
  });
  const compiled=compileComputeDefinition(definition,[orders,customers]);
  assert.deepEqual(compiled.outputColumns.map(column=>column.id),['s0.column-1','s0.column-2','s1.column-2']);
  const result=executeComputeDefinition(compiled);
  assert.deepEqual(result.rows.map(row=>row.values),[['A','10','甲'],['A','10','甲二'],['B','20.5','乙'],['A','40','甲'],['A','40','甲二']]);
});

test('aggregation groups and sorts without counting non-numeric cells as zero',()=>{
  const definition=parseComputeDefinition(base({fields:['column-1','column-2'],aggregation:{type:'sum',columnId:'column-2',groupBy:['column-1']},sort:[{columnId:'column-1',direction:'asc'}],limit:10}));
  const compiled=compileComputeDefinition(definition,[orders]);
  assert.deepEqual(compiled.outputColumns.map(column=>column.id),['column-1','aggregate']);
  const result=executeComputeDefinition(compiled);
  assert.deepEqual(result.rows.map(row=>row.values),[['A','50'],['B','20.5'],['C','30']]);
  const count=executeComputeDefinition(compileComputeDefinition(parseComputeDefinition(base({fields:['column-1'],aggregation:{type:'count'},limit:10})),[orders]));
  assert.deepEqual(count.rows.map(row=>row.values),[['4']]);
  const mixed=executeComputeDefinition(compileComputeDefinition(parseComputeDefinition(base({fields:['column-1'],aggregation:{type:'sum',columnId:'column-2'},limit:10})),[{...orders,rows:[{row:1,values:['A','10','x']},{row:2,values:['B','oops','x']}]}]));
  assert.deepEqual(mixed.rows.map(row=>row.values),[['10']]);
  assert.equal(mixed.invalidRows,1);
});

test('join output above the 50,000-row ceiling is refused before it is materialized',()=>{
  const left:ComputeSourceSchema={kind:'asset',id:'c'.repeat(64)+'.t.T1JD',name:'左',columns:[{id:'column-1',name:'键',type:'string'}],rows:Array.from({length:260},(_,index)=>({row:index+1,values:['K']}))};
  const right:ComputeSourceSchema={kind:'asset',id:'d'.repeat(64)+'.t.T1JD',name:'右',columns:[{id:'column-1',name:'键',type:'string'}],rows:Array.from({length:260},(_,index)=>({row:index+1,values:['K']}))};
  const definition=parseComputeDefinition({kind:'join',sources:[{kind:'asset',id:left.id},{kind:'asset',id:right.id}],fields:['s0.column-1'],filters:[],sort:[],joins:[{left:'s0.column-1',right:'s1.column-1'}],limit:50000});
  const compiled=compileComputeDefinition(definition,[left,right]);
  assert.throws(()=>executeComputeDefinition(compiled),{code:'COMPUTE_RESULT_TOO_LARGE'});
});
