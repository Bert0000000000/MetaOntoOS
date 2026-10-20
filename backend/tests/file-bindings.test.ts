import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyModel,validateModel,type OntologyModel} from '../src/ontology/domain.ts';
import {ensureFileBindings} from '../src/ontology/file-bindings.ts';
import type {CapturedLocalSource} from '../../frontend/packages/workbench/src/contracts/ontology-local-sources.ts';

function model():OntologyModel{
 const value=emptyModel();
 value.working.objects.push({
  id:'orders',name:'订单',key:'order',parentId:'',description:'源自订单表；保留原表全部列，不导入业务实例。',identifier:'order_id',lifecycle:['active'],semanticRefs:[],
  properties:[
   {id:'p1',name:'订单号',key:'order_id',type:'string',origin:'source',required:true,description:''},
   {id:'p2',name:'数量',key:'qty',type:'number',origin:'source',required:false,description:''},
  ],
 });
 return value;
}

function captured():CapturedLocalSource[]{
 return [{
  objectId:'orders',
  files:[{
   taskId:'task-1',fileId:'file-1',name:'orders.xlsx',sha256:'a'.repeat(64),size:100,format:'xlsx',entry:'upload',adoptedAt:'2026-10-18T01:00:00.000Z',available:true,previewStatus:'saved',
   tableSheets:['订单'],textBlockIds:[],excerpts:[],
   tables:[{sheet:'订单',headerRow:1,columnStart:1,rowCount:3,dataRowCount:2,columnCount:2,sampledRows:3,sampleLimit:20,columns:[
    {column:1,name:'订单号',nonEmpty:2,distinct:2,types:{}},{column:2,name:'数量',nonEmpty:2,distinct:2,types:{}},
   ],rows:[{row:1,values:['订单号','数量']},{row:2,values:['A-1','2']}]}],
  }],
 }];
}

test('file adoption creates a file source and object binding in one model',()=>{
 const next=ensureFileBindings(model(),captured());
 validateModel(next);
 const sources=next.sources as unknown as Record<string,unknown>[];
 assert.equal(sources.length,1);
 const source=sources[0];
 assert.equal(source.mode,'file');
 assert.equal((source.assetRef as Record<string,unknown>).provider,'local-file');
 assert.equal(next.working.bindings.length,1);
 const binding=next.working.bindings[0] as Record<string,unknown>;
 assert.equal(binding.objectId,'orders');
 assert.equal(binding.sourceEntity,'订单');
 assert.equal(binding.sourceKey,'订单号');
 assert.deepEqual(binding.mappings,[{propertyId:'p1',sourceField:'订单号'},{propertyId:'p2',sourceField:'数量'}]);
 assert.equal((binding.assetRef as Record<string,unknown>).provider,'local-file');
 assert.equal(next.working.objects[0].description,'源自订单表；保留原表全部列，不导入业务实例。','file adoption must not rewrite the reviewed business description');
 assert.deepEqual(ensureFileBindings(next,captured()),next);
});

test('file source never guesses property mappings from column order',()=>{
 const value=model();
 value.working.objects[0].properties[0]={...value.working.objects[0].properties[0],name:'业务主键',key:'business_id'};
 value.working.objects[0].properties[1]={...value.working.objects[0].properties[1],name:'业务数量',key:'business_qty'};
 const next=ensureFileBindings(value,captured());
 const binding=next.working.bindings[0] as Record<string,unknown>;
 assert.deepEqual(binding.mappings,[]);
 assert.equal(binding.mappingStatus,'unmapped');
 assert.equal(binding.sourceKey,'订单号');
});

test('file source availability follows the stored original, not the bounded preview receipt',()=>{
 const value=captured(),file=value[0]!.files[0]!;
 value[0]!.files[0]={...file,previewStatus:'unavailable'};
 const next=ensureFileBindings(model(),value);
 const sources=next.sources as unknown as Record<string,unknown>[];
 assert.equal(sources[0]!.status,'available','a legacy preview receipt must not make stored file data unavailable');
});

test('file source status refreshes when the original becomes available or unavailable',()=>{
 const value=captured(),file=value[0]!.files[0]!;
 value[0]!.files[0]={...file,available:false};
 const unavailable=ensureFileBindings(model(),value);
 assert.equal((unavailable.sources as unknown as Record<string,unknown>[])[0]!.status,'unavailable');
 const available=ensureFileBindings(unavailable,captured());
 assert.equal((available.sources as unknown as Record<string,unknown>[])[0]!.status,'available');
 assert.notDeepEqual(available,unavailable);
});

test('automatic binding repair preserves existing manual source keys and reviewed mappings',()=>{
 const existing=ensureFileBindings(model(),captured());
 existing.working.bindings[0].sourceKey='数量';
 existing.working.bindings[0].mappings=[{propertyId:'p1',sourceField:'数量'}];
 delete existing.working.bindings[0].assetRef;
 const next=ensureFileBindings(existing,captured());
 assert.deepEqual(next.working.bindings,existing.working.bindings);
});
