import test from 'node:test';
import assert from 'node:assert/strict';
import { createOntologySeed, ONTOLOGY_STORAGE_KEY } from '../../../frontend/packages/workbench/src/services/ontology-service.ts';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
const ontology=require('../../../docs/prototypes/assets/ontology-state.js');
const implementation=await import('../src/framework/ontology-orbit-model.ts').catch(()=>({}));
const read=implementation.readOntologyOrbit ?? (()=>undefined);
const serialize=implementation.serializeOrbitValue ?? (()=>undefined);
const saved=state=>({getItem:key=>key==='metaontoos-ontology-workbench-v2'?JSON.stringify(state):null});

test('home reads all current ontology objects and their own attributes, not the fixed effect examples',()=>{
  const state=ontology.createDemo();
  state.working.objects.push({id:'order',key:'order',name:'订单',parentId:state.working.objects[1].id,description:'测试下级',lifecycle:[],properties:[{id:'amount',key:'amount',name:'金额',type:'decimal',required:true}]});
  const graph=read(saved(state),()=>{throw Error('saved model must take precedence');});
  assert.equal(graph?.status,'ready');
  assert.equal(graph.objects.length,4);
  assert.equal(graph.relations.length,2);
  assert.equal(graph.objects.find(item=>item.id==='order').properties[0].type,'数值');
  assert.equal(graph.objects.find(item=>item.id==='order').parentId,state.working.objects[1].id);
  assert.equal(graph.objects.reduce((sum,item)=>sum+item.properties.length,0),10);
});
test('a fresh browser uses the same center seed without writing it',()=>{
  const graph=read({getItem:()=>null},ontology.createDemo);
  assert.equal(graph?.status,'ready');assert.equal(graph.objects.length,3);assert.equal(graph.source,'seed');
});
test('an empty saved model stays empty instead of falling back to sample objects',()=>{
  const state=ontology.createDemo();state.working.objects=[];state.working.relations=[];
  const graph=read(saved(state),ontology.createDemo);
  assert.equal(graph?.status,'ready');assert.equal(graph.objects.length,0);assert.equal(graph.relations.length,0);assert.equal(graph.source,'saved');
});
test('broken saved data and denied storage remain unavailable',()=>{
  for(const storage of [{getItem:()=>'{broken'},{getItem(){throw Error('denied');}},{getItem:()=>JSON.stringify({schemaVersion:1})}])assert.equal(read(storage,ontology.createDemo)?.status,'unavailable');
});
test('cyclic or missing parent references cannot create an infinite hierarchy',()=>{
  const state=ontology.createDemo(),[a,b]=state.working.objects;
  a.parentId=b.id;b.parentId=a.id;assert.equal(read(saved(state),ontology.createDemo)?.status,'unavailable');
  b.parentId='missing';assert.equal(read(saved(state),ontology.createDemo)?.status,'unavailable');
});
test('duplicate ids and broken relationship endpoints are unavailable',()=>{
  const state=ontology.createDemo();state.working.objects[1].id=state.working.objects[0].id;
  assert.equal(read(saved(state),ontology.createDemo)?.status,'unavailable');
  const other=ontology.createDemo();other.working.relations[0].to='missing';assert.equal(read(saved(other),ontology.createDemo)?.status,'unavailable');
});
test('working copy is used rather than a previous release',()=>{
  const state=ontology.createDemo();state.working.objects[0].name='当前名称';
  const graph=read(saved(state),ontology.createDemo);assert.equal(graph?.objects[0].name,'当前名称');
});
test('serialization retains names while preventing closing script markup',()=>{
  const input={name:'</script><img src=x onerror=alert(1)>',value:'\u2028\u2029 & < >'};
  const result=serialize(input);assert.equal(typeof result,'string');assert.ok(!result.includes('</script'));assert.deepEqual(JSON.parse(result),input);
});
test('home prefers the formal frontend working model and a corrupt formal save cannot fall back',()=>{
  const model=createOntologySeed();
  model.working.objects.push({id:'device',key:'device',name:'设备',parentId:'',identifier:'设备编号',description:'示例',lifecycle:['active'],semanticRefs:[],properties:[]});
  const envelope=JSON.stringify({schemaVersion:1,revision:1,source:'local',updatedAt:'2026-10-15T00:00:00.000Z',model});
  const storage={getItem:key=>key===ONTOLOGY_STORAGE_KEY?envelope:JSON.stringify(ontology.createDemo())};
  assert.equal(read(storage,ontology.createDemo).objects.length,4);
  assert.equal(read({getItem:key=>key===ONTOLOGY_STORAGE_KEY?'{corrupt':JSON.stringify(ontology.createDemo())},ontology.createDemo).status,'unavailable');
});
test('active-library overview aggregates every active type, its properties and declared relations',()=>{
 const build=implementation.orbitModelFromActiveOverview??(()=>undefined);
 const overview={engine:'neo4j',dataRevision:'17',models:[
  {model:{modelId:'equipment',version:'1.1',digest:'a'.repeat(64)},revision:2,definition:{modelId:'equipment',version:'1.1',relationTypes:[{id:'rel-owned-by',name:'归属',roles:[{id:'member',objectTypeIds:['equipment']},{id:'owner',objectTypeIds:['plant']}]}],objectTypes:[{id:'equipment',name:'设备',description:'生产设备',properties:[{id:'code',name:'编码',key:'code',type:'string',required:true,identifier:true},{id:'power',name:'功率',type:'number'}]}]}},
  {model:{modelId:'plant',version:'2.0',digest:'b'.repeat(64)},revision:3,definition:{modelId:'plant',version:'2.0',relationTypes:[],objectTypes:[{id:'plant',name:'工厂',properties:[{id:'name',name:'名称',type:'string',required:true},{id:'area',name:'面积',type:'number'}]}]}},
 ]};
 const graph=build(overview);
 assert.equal(graph?.status,'ready');
 assert.equal(graph.source,'live');
 assert.equal(graph.objects.length,2);
 assert.equal(graph.relations.length,1);
 assert.equal(graph.objects.reduce((sum,item)=>sum+item.properties.length,0),4);
 assert.equal(graph.objects.find(item=>item.id==='equipment').properties[0].type,'文本');
 assert.deepEqual({a:graph.relations[0].a,b:graph.relations[0].b,name:graph.relations[0].name},{a:'equipment',b:'plant',name:'归属'});
});
test('overview skips relations with absent endpoints, neutralizes stale parents, and rejects malformed payloads',()=>{
 const build=implementation.orbitModelFromActiveOverview??(()=>undefined);
 const overview={models:[
  {definition:{modelId:'a',version:'1',objectTypes:[{id:'a',name:'A',parentId:'missing',properties:[]}],relationTypes:[{id:'r1',name:'悬空关系',roles:[{id:'l',objectTypeIds:['a']},{id:'r',objectTypeIds:['not-active']}]}]}},
  {definition:{modelId:'b',version:'1',objectTypes:[{id:'b',name:'B',parentId:'a',properties:[]}],relationTypes:[]}},
 ]};
 const graph=build(overview);
 assert.equal(graph.status,'ready');
 assert.equal(graph.objects.length,2);
 assert.equal(graph.relations.length,0);
 assert.equal(graph.objects.find(item=>item.id==='a').parentId,'');
 assert.equal(graph.objects.find(item=>item.id==='b').parentId,'a');
 for(const bad of [null,{}, {models:[{definition:{objectTypes:'nope'}}]},{models:[{definition:{objectTypes:[{id:'x',name:'X',properties:'nope'}],relationTypes:[]}}]}])assert.equal(build(bad).status,'unavailable');
 assert.equal(build({models:[]}).status,'ready');
});
test('active overview tolerates the same object type id published by two active models and keeps the first definition',()=>{
 const build=implementation.orbitModelFromActiveOverview??(()=>undefined);
 const definition=(modelId,version,name,withRelation=false)=>({modelId,version,relationTypes:withRelation?[{id:'rel-self',name:'自关联',roles:[{id:'left',objectTypeIds:['mapped-order']},{id:'right',objectTypeIds:['mapped-order']}]}]:[],objectTypes:[{id:'mapped-order',name,properties:[{id:'id',name:'编号',type:'string'}]}]});
 const overview={models:[
  {model:{modelId:'ot-probe-a',version:'1.0'},revision:2,definition:definition('ot-probe-a','1.0','映射订单')},
  {model:{modelId:'ot-probe-b',version:'1.1'},revision:2,definition:definition('ot-probe-b','1.1','映射订单（展示文案调整）',true)},
 ]};
 const graph=build(overview);
 assert.equal(graph?.status,'ready');
 assert.equal(graph.objects.length,1);
 assert.equal(graph.objects[0].name,'映射订单');
 assert.equal(graph.relations.length,1);
 assert.deepEqual({a:graph.relations[0].a,b:graph.relations[0].b,name:graph.relations[0].name},{a:'mapped-order',b:'mapped-order',name:'自关联'});
 assert.equal(build({models:[{definition:{objectTypes:[{id:'dup',name:'一',properties:[]},{id:'dup',name:'二',properties:[]}],relationTypes:[]}}]}).status,'unavailable');
});
