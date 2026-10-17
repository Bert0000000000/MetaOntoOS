import test from 'node:test';
import assert from 'node:assert/strict';
import {ontologyPath,pathsFromToolData,validateAgentPath} from '../../../frontend/packages/workbench/src/contracts/agent-path.mjs';

const readAt='2026-10-17T12:00:00.000Z';
const snapshot=()=>({schemaVersion:1,revision:9,updatedAt:readAt,source:'database',model:{working:{
 objects:[
  {id:'orders',name:'订单',key:'order'},
  {id:'work-order',name:'工单',key:'workOrder'},
  {id:'equipment',name:'设备',key:'equipment'},
  {id:'anomaly',name:'异常',key:'anomaly'},
  {id:'material',name:'物料',key:'material'},
  {id:'supplier',name:'供应商',key:'supplier'},
 ],
 relations:[
  {id:'rel-work-order',name:'has_work_order',from:'orders',to:'work-order',cardinality:'0..n'},
  {id:'rel-equipment',name:'uses_equipment',from:'work-order',to:'equipment',cardinality:'1'},
  {id:'rel-anomaly',name:'has_anomaly',from:'equipment',to:'anomaly',cardinality:'0..n'},
  {id:'rel-material',name:'caused_by',from:'anomaly',to:'material',cardinality:'0..1'},
  {id:'rel-supplier',name:'supplied_by',from:'material',to:'supplier',cardinality:'0..1'},
 ],
}}});

test('ontology path returns the shortest relation chain with explicit traversal direction',()=>{
 const path=ontologyPath(snapshot(),{from:'订单',to:'供应商'},readAt);
 assert.equal(path.status,'complete');
 assert.deepEqual(path.nodes.map(node=>node.label),['订单','工单','设备','异常','物料','供应商']);
 assert.deepEqual(path.edges.map(edge=>edge.label),['has_work_order','uses_equipment','has_anomaly','caused_by','supplied_by']);
 assert.ok(path.edges.every(edge=>edge.traversal==='forward'));
 assert.equal(path.source.revision,9);
 const reverse=ontologyPath(snapshot(),{from:'supplier',to:'order'},readAt);
 assert.deepEqual(reverse.nodes.map(node=>node.label),['供应商','物料','异常','设备','工单','订单']);
 assert.ok(reverse.edges.every(edge=>edge.traversal==='reverse'));
});

test('ontology path reports no-path at the depth limit and supports exact key resolution',()=>{
 const path=ontologyPath(snapshot(),{from:'order',to:'supplier',maxDepth:2},readAt);
 assert.equal(path.status,'no-path');
 assert.equal(path.edges.length,0);
 assert.equal(path.nodes.length,2);
 assert.ok(path.message.includes('未找到'));
 const ambiguous=snapshot();ambiguous.model.working.objects.push({id:'orders-2',name:'订单',key:'order-copy'});
 assert.throws(()=>ontologyPath(ambiguous,{from:'订单',to:'工单'},readAt),/名称不唯一/);
 assert.throws(()=>ontologyPath(snapshot(),{from:'missing',to:'工单'},readAt),/未找到/);
});

test('path validation rejects disconnected edges, hidden fields and excessive nodes',()=>{
 const valid=ontologyPath(snapshot(),{from:'订单',to:'工单'},readAt);
 assert.deepEqual(validateAgentPath(valid),valid);
 assert.throws(()=>validateAgentPath({...valid,edges:[{...valid.edges[0],to:'equipment'}]}));
 assert.throws(()=>validateAgentPath({...valid,url:'https://evil.invalid'}));
 assert.throws(()=>validateAgentPath({...valid,nodes:Array.from({length:9},(_,index)=>({objectId:`object-${index}`,label:'x',key:''})),edges:[]}));
});

test('path replay extracts only completed registered path tool records',()=>{
 const path=ontologyPath(snapshot(),{from:'订单',to:'工单'},readAt);
 const root={kind:'tool-result',callId:'p1',name:'metaontoos_ontology_path',isError:false,meta:{metaontoosPath:path},subCalls:[]};
 assert.deepEqual(pathsFromToolData([{root}]),[{callId:'p1',path}]);
 assert.deepEqual(pathsFromToolData([{root:{...root,name:'metaontoos_show_chart'}}]),[]);
 assert.deepEqual(pathsFromToolData([{root:{...root,meta:{metaontoosPath:{...path,script:'alert(1)'}}}}]),[]);
});
