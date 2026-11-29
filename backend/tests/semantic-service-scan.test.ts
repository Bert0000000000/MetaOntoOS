import {test} from 'node:test';
import assert from 'node:assert/strict';
import {SEMANTIC_SCAN_LIMIT,resolveServiceFilters,scanFilteredSemanticPage,type SemanticScanPage} from '../src/data/service.ts';
import type {DataColumnarColumn} from '../../frontend/packages/workbench/src/contracts/data.ts';

const columns:DataColumnarColumn[]=[
  {id:'objectId',name:'编号',type:'string'},
  {id:'name',name:'名称',type:'string'},
  {id:'amount',name:'金额',type:'number'},
];
const allRows=(count:number):string[][]=>Array.from({length:count},(_value,index)=>[`obj-${index+1}`,'同名',String(index+1)]);
const page=(rows:string[][],total:number,dataRevision='rev-1'):SemanticScanPage=>({columns,rows,total,dataRevision});
const eq=(columnId:string,value:string)=>resolveServiceFilters([{columnId,op:'eq',value}],columns)[0]!;

function pagedLoader(rows:string[][],revision='rev-1') {
  const calls:number[]=[];
  return {
    calls,
    load:async(offset:number,limit:number)=>{
      calls.push(offset);
      return page(rows.slice(offset,offset+limit),rows.length,revision);
    },
  };
}

test('a filter that only matches after the first kernel page is still found',async()=>{
  const rows=allRows(2500);
  const loader=pagedLoader(rows);
  const result=await scanFilteredSemanticPage({
    first:page(rows.slice(0,SEMANTIC_SCAN_LIMIT),rows.length),
    load:loader.load,
    filters:[eq('amount','2400')],
    selected:['objectId','name','amount'],
    limit:10,
    offset:0,
  });
  assert.equal(result.total,1);
  assert.equal(result.scanned,2500);
  assert.equal(result.complete,true);
  assert.deepEqual(result.rows,[{row:1,values:['obj-2400','同名','2400']}]);
  assert.deepEqual(loader.calls,[1000,2000]);
});

test('a filtered page offsets into the complete match set and numbers rows from that offset',async()=>{
  const rows=allRows(2500);
  const loader=pagedLoader(rows);
  const result=await scanFilteredSemanticPage({
    first:page(rows.slice(0,SEMANTIC_SCAN_LIMIT),rows.length),
    load:loader.load,
    filters:[eq('name','同名')],
    selected:['objectId','amount'],
    limit:10,
    offset:1990,
  });
  assert.equal(result.total,2500);
  assert.equal(result.rowCount,10);
  assert.deepEqual(result.rows[0],{row:1991,values:['obj-1991','1991']});
  assert.deepEqual(result.rows[9],{row:2000,values:['obj-2000','2000']});
});

test('an empty match set is exact and does not invent a page',async()=>{
  const rows=allRows(1500);
  const loader=pagedLoader(rows);
  const result=await scanFilteredSemanticPage({
    first:page(rows.slice(0,SEMANTIC_SCAN_LIMIT),rows.length),
    load:loader.load,
    filters:[eq('amount','9999')],
    selected:['objectId'],
    limit:100,
    offset:0,
  });
  assert.equal(result.total,0);
  assert.equal(result.rowCount,0);
  assert.equal(result.complete,true);
  assert.equal(result.scanned,1500);
});

test('a data revision change between pages is refused instead of mixing snapshots',async()=>{
  const rows=allRows(1500);
  await assert.rejects(
    scanFilteredSemanticPage({
      first:page(rows.slice(0,SEMANTIC_SCAN_LIMIT),rows.length),
      load:async(offset,limit)=>page(rows.slice(offset,offset+limit),rows.length,'rev-2'),
      filters:[eq('name','同名')],
      selected:['objectId'],
      limit:10,
      offset:0,
    }),
    (error:unknown)=>error instanceof Error&&(error as {code?:string}).code==='SEMANTIC_REVISION_CHANGED',
  );
});

test('a schema change between pages is refused instead of projecting misaligned values',async()=>{
  const rows=allRows(1500);
  await assert.rejects(
    scanFilteredSemanticPage({
      first:page(rows.slice(0,SEMANTIC_SCAN_LIMIT),rows.length),
      load:async(offset,limit)=>({
        columns:[...columns.slice(0,2),{id:'other',name:'其他',type:'string'}],
        rows:rows.slice(offset,offset+limit).map(row=>row.slice(0,3)),
        total:rows.length,
        dataRevision:'rev-1',
      }),
      filters:[eq('name','同名')],
      selected:['objectId'],
      limit:10,
      offset:0,
    }),
    (error:unknown)=>error instanceof Error&&(error as {code?:string}).code==='SEMANTIC_REVISION_CHANGED',
  );
});
