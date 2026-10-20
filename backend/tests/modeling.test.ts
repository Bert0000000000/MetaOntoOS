import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyModel, validateTransition } from '../src/ontology/domain.ts';
import type { OntologySnapshot } from '../../frontend/packages/workbench/src/contracts/ontology.ts';
import type { SemanticDefinition } from '../../frontend/packages/workbench/src/contracts/ontology-modeling.ts';
import * as module from '../src/ontology/modeling.ts';
test('modeling exposes authoritative commands, review and persisted-copy preview',()=>{
  assert.equal(typeof module.applyModelingCommand,'function');
  assert.equal(typeof module.checkPublication,'function');
  assert.equal(typeof module.previewData,'function');
});
const snapshot=():OntologySnapshot=>({schemaVersion:1,source:'database',revision:5,updatedAt:'2026-10-15T00:00:00Z',model:emptyModel()});
const object={id:'o',name:'设备',key:'equipment',parentId:'',description:'定义',identifier:'统一标识',lifecycle:['active'],semanticRefs:[],properties:[{id:'p',name:'名称',key:'name',type:'string',origin:'source',required:true,description:''}]};
const semantic={name:'设备',key:'equipment',kind:'concept',definition:'设备业务含义',scope:'企业',synonyms:[],description:'说明',examples:'设备；反例：人员',source:{title:'规范',version:'1',location:'1节',excerpt:'设备定义',available:true},mappings:[],settings:{},changeNote:'初始'} satisfies SemanticDefinition;
const context={secret:'test-private-key',workspaceId:'test',now:'2026-10-15T01:00:00Z'};
const apply=(s:OntologySnapshot,c:any)=>module.applyModelingCommand(s,c,context);
const check=(s:OntologySnapshot,t:any)=>module.checkPublication(s,t,context);
const publishObject=(s:OntologySnapshot,objectId='o',version='1.0',extra:Record<string,unknown>={})=>apply(s,{type:'publish-object',objectId,version,scope:'企业',changeNote:'对象发布',reviewToken:check(s,{kind:'object',objectId}).reviewToken,acknowledgeBreaking:true,...extra});

test('published inline source rows are frozen independently from current source edits',()=>{
 const s=snapshot();s.model.working.objects.push(structuredClone(object));
 s.model.sources=[{id:'source',name:'inline',status:'available',entities:[{id:'rows',fields:['id','value'],records:[{id:'001',value:0},{id:'002',value:false},{id:'003',value:null}]}]}];
 s.model.working.bindings=[{id:'binding',name:'映射',objectId:'o',sourceId:'source',sourceEntity:'rows',sourceKey:'id',mappings:[{propertyId:'p',sourceField:'value'}]}];
 s.model=publishObject(s);
 (s.model.sources as any[])[0].entities[0].records=[{id:'today',value:'changed'}];
 assert.deepEqual(module.previewData(s,{objectId:'o'}).sources[0].rows.map(row=>row.values.p),[0,false,null]);
 assert.equal(module.previewData(s,{objectId:'o',mode:'draft'}).sources[0].rows[0].recordId,'today');
});

test('publication accepts numeric version codes only without changing legacy release identities',()=>{
  const s=snapshot();s.model.working.objects.push(structuredClone(object));
  for(const version of ['1.0','1.2.3','0.1'])assert.equal(publishObject(s,'o',version).releases.at(-1)!.version,version);
  for(const version of ['v1.0','发布一版','hello','1','01.0','1..0','1.0-beta',' 1.0','1.0\n','1.2.3.4'])assert.throws(()=>publishObject(s,'o',version),/版本/);
  const old=publishObject(s);old.releases[0]!.version='v1.0';
  assert.equal(module.previewData({...s,model:old},{objectId:'o',version:'v1.0'}).modelVersion,'v1.0');
});
test('object publication: owners can use the same version and legacy history never supplies a formal preview',()=>{
  const s=snapshot();s.model.working.objects.push(structuredClone(object),{...structuredClone(object),id:'b',key:'b',name:'人员',properties:[]});
  s.model.releases.push({version:'legacy',publication:'formal',snapshot:structuredClone(s.model.working)});
  assert.equal(module.previewData(s,{objectId:'o'}).status,'unpublished');
  s.model=publishObject(s);
  assert.equal(module.previewData(s,{objectId:'b'}).status,'unpublished');
  assert.equal(module.previewData(s,{objectId:'b',version:'1.0'}).status,'unpublished');
  assert.deepEqual((s.model.releases[1]!.snapshot.objects as any[]).map(o=>o.id),['o']);
  s.model=publishObject(s,'b');
  assert.deepEqual(s.model.releases.slice(1).map(r=>[r.objectId,r.version]),[['o','1.0'],['b','1.0']]);
  assert.throws(()=>publishObject(s,'o'),/版本.*存在|唯一/);
});
test('object publication: transitive semantic drafts freeze atomically for one owner and retain shared drafts',()=>{
  const s=snapshot();s.model.working.objects.push(structuredClone(object),{...structuredClone(object),id:'b',key:'b'});
  s.model=apply(s,{type:'save-semantic',id:'concept',draft:{...semantic,custom:{keep:42}}});
  const metric={...semantic,kind:'metric',key:'metric',settings:{formula:'数量',inputConcepts:[{semanticId:'concept',version:'__draft__',customPin:{keep:true}}],unit:'台',grain:'设备',time:'日',inclusion:'有效',exclusion:'无效'}};
  s.model=apply(s,{type:'save-semantic',id:'metric',objectId:'o',draft:metric});
  s.model.working.objects[1]!.semanticRefs=[{semanticId:'metric',version:'__draft__'}];
  s.model.working.objects[0]!.properties[0]!.semanticId='concept';s.model.working.objects[0]!.properties[0]!.semanticIdVersion='__draft__';
  // An unrelated incomplete semantic draft is durable but cannot block A.
  s.model=apply(s,{type:'save-semantic',id:'unrelated',draft:{...semantic,definition:'',source:{...semantic.source,available:false}}});
  assert.equal(check(s,{kind:'object',objectId:'o'}).canPublish,true);
  s.model=publishObject(s);
  const metricItem=s.model.semantics.items.find(i=>i.id==='metric')!,concept=s.model.semantics.items.find(i=>i.id==='concept')!;
  assert.equal(metricItem.versions[0]!.version,'ontology:o:1.0');
  assert.equal(metricItem.versions[0]!.objectId,'o');assert.equal(metricItem.versions[0]!.objectVersion,'1.0');
  assert.equal(((metricItem.versions[0]!.snapshot.settings as any).inputConcepts[0]).version,'ontology:o:1.0');
  assert.deepEqual(((metricItem.versions[0]!.snapshot.settings as any).inputConcepts[0]).customPin,{keep:true});
  assert.deepEqual(concept.versions[0]!.snapshot.custom,{keep:42});
  assert.equal((metricItem.draft!.settings as any).inputConcepts[0].version,'__draft__');
  assert.equal(s.model.working.objects[0]!.semanticRefs[0]!.version,'ontology:o:1.0');
  assert.equal(s.model.working.objects[0]!.properties[0]!.semanticIdVersion,'ontology:o:1.0');
  assert.equal(s.model.working.objects[1]!.semanticRefs[0]!.version,'__draft__');
  const first=structuredClone(s.model.releases[0]);s.model=apply(s,{type:'save-semantic',id:'concept',objectId:'o',draft:{...semantic,definition:'新含义'}});
  assert.equal(s.model.working.objects[0]!.properties[0]!.semanticIdVersion,'__draft__');
  assert.deepEqual(s.model.releases[0],first);
  s.model=publishObject(s,'b');assert.equal(s.model.semantics.items.find(i=>i.id==='metric')!.versions[1]!.version,'ontology:b:1.0');
  assert.deepEqual(s.model.releases[0],first);
});
test('object publication: review binds owner, workspace, revision and current draft content',()=>{
  const s=snapshot();s.model.working.objects.push(structuredClone(object),{...structuredClone(object),id:'b',key:'b'});
  const command={type:'publish-object',objectId:'o',version:'1.0',scope:'企业',changeNote:'首次',reviewToken:check(s,{kind:'object',objectId:'o'}).reviewToken};
  assert.throws(()=>apply(s,{...command,objectId:'b'}),/核对/);
  assert.throws(()=>apply({...s,revision:6},command),/核对/);
  assert.throws(()=>apply(s,{...command,reviewToken:'核'.repeat(64)}),/核对/);
  assert.throws(()=>module.applyModelingCommand(s,command as any,{...context,workspaceId:'other'}),/核对/);
  const edited=structuredClone(s);edited.model.working.objects[0]!.description='变更';assert.throws(()=>apply(edited,command),/核对/);
});
test('object publication: legacy publication and aggregate restore commands fail closed',()=>{
  const s=snapshot();s.model.working.objects.push(structuredClone(object));
  for(const target of [{kind:'model'},{kind:'semantic',id:'s'},{kind:'restore',version:'1.0'}])assert.equal(check(s,target).canPublish,false);
  for(const type of ['publish-model','publish-semantic','restore-release'])assert.throws(()=>apply(s,{type,id:'s',version:'1.0',scope:'企业',changeNote:'首次',reviewToken:check(s,{kind:'model'}).reviewToken}),/对象|本体/);
});
test('object publication: pending deletion keeps formal data, tombstones preserve history, restore changes only its owner',()=>{
  const s=snapshot();s.model.working.objects.push(structuredClone(object),{...structuredClone(object),id:'b',key:'b',name:'其他对象'});
  s.model.sources=[{id:'source',name:'来源',status:'available',entities:[{id:'entity',keyField:'id',fields:['id','name'],records:[{id:'row',name:'正式值'}]}]}];
  s.model.working.bindings.push({id:'binding',name:'绑定',objectId:'o',sourceId:'source',sourceEntity:'entity',sourceKey:'id',mappings:[{propertyId:'p',sourceField:'name'}]});
  s.model.working.actions.push({id:'a',name:'动作',objectId:'o',parameters:[],custom:{keep:true}});
  s.model.working.relations.push({id:'out',name:'关系',from:'o',to:'b'});
  s.model=publishObject(s);const first=structuredClone(s.model.releases[0]),sources=structuredClone(s.model.sources);
  for(const [collection,id] of [['relations','out'],['actions','a'],['bindings','binding'],['objects','o']])s.model=apply(s,{type:'delete-definition',collection,id});
  assert.equal(module.previewData(s,{objectId:'o'}).sources[0]!.rows[0]!.values.p,'正式值');
  s.model=publishObject(s,'o','2.0');assert.equal(s.model.releases[1]!.deleted,true);assert.deepEqual(s.model.releases[1]!.snapshot.objects,[]);
  assert.equal(module.previewData(s,{objectId:'o'}).status,'object-missing');assert.equal(module.previewData(s,{objectId:'o',version:'1.0'}).status,'available');
  assert.equal(check(s,{kind:'restore-object',objectId:'o',version:'2.0'}).canPublish,false);
  s.model.working.objects[0]!.description='保留 B 草稿';const b=structuredClone(s.model.working.objects[0]);
  const restore=()=>apply(s,{type:'restore-object-release',objectId:'o',version:'1.0',reviewToken:check(s,{kind:'restore-object',objectId:'o',version:'1.0'}).reviewToken,acknowledgeBreaking:true});
  s.model=restore();assert.deepEqual(s.model.working.objects.find(o=>o.id==='b'),b);assert.deepEqual(s.model.sources,sources);
  assert.deepEqual(s.model.working.actions[0]!.custom,{keep:true});assert.deepEqual(s.model.releases[0],first);
  const restored=structuredClone(s.model);s.model=restore();assert.deepEqual(s.model,restored);
});
test('object publication: scoped semantic save rebinds only its owner, while global save changes no object pins',()=>{
  const s=snapshot();s.model.semantics.items=[{id:'s',versions:[{version:'old',snapshot:structuredClone(semantic)}]}];
  for(const id of ['o','b'])s.model.working.objects.push({...structuredClone(object),id,key:id,semanticRefs:[{semanticId:'s',version:'old',customPin:{keep:true}}] as any[],properties:[{...object.properties[0]!,semanticId:'s',semanticIdVersion:'old'}]});
  s.model=apply(s,{type:'save-semantic',id:'s',objectId:'o',draft:semantic});
  assert.deepEqual(s.model.working.objects[0]!.semanticRefs,[{semanticId:'s',version:'__draft__',customPin:{keep:true}}]);
  assert.equal(s.model.working.objects[0]!.properties[0]!.semanticIdVersion,'__draft__');assert.equal(s.model.working.objects[1]!.semanticRefs[0]!.version,'old');
  const working=structuredClone(s.model.working);s.model=apply(s,{type:'save-semantic',id:'s',draft:{...semantic,definition:'全局草稿'}});assert.deepEqual(s.model.working,working);
  assert.throws(()=>apply(s,{type:'save-semantic',id:'s',objectId:'missing',draft:semantic}),/对象|本体/);
});
test('object publication: invalid transitive semantic drafts and cycles reject without partial fixed records',()=>{
  const s=snapshot();s.model.working.objects.push(structuredClone(object));
  const metric={...semantic,kind:'metric',settings:{formula:'数量',inputConcepts:[{semanticId:'missing',version:'__draft__'}],unit:'台',grain:'设备',time:'日',inclusion:'有效',exclusion:'无效'}};
  s.model=apply(s,{type:'save-semantic',id:'metric',objectId:'o',draft:metric});
  const before=structuredClone(s);assert.equal(check(s,{kind:'object',objectId:'o'}).canPublish,false);assert.throws(()=>publishObject(s),/语义|概念/);assert.deepEqual(s,before);
  s.model.semantics.items[0]!.draft={...metric,settings:{...metric.settings,inputConcepts:[{semanticId:'metric',version:'__draft__'}]}};
  assert.equal(check(s,{kind:'object',objectId:'o'}).canPublish,false);assert.throws(()=>publishObject(s),/循环|依赖/);assert.equal(s.model.semantics.items[0]!.versions.length,0);
});
test('object publication: metric input saves reject conflicting version fields without losing extensions',()=>{
  const s=snapshot();s.model.working.objects.push(structuredClone(object));s.model.semantics.items=[{id:'c',versions:[{version:'old',snapshot:structuredClone(semantic)}],draft:structuredClone(semantic)}];
  const metric={...semantic,kind:'metric',settings:{formula:'数量',inputConcepts:[{semanticId:'c',version:'__draft__',semanticIdVersion:'old',custom:{keep:true}}],unit:'台',grain:'设备',time:'日',inclusion:'有效',exclusion:'无效'}},before=structuredClone(s);
  assert.throws(()=>apply(s,{type:'save-semantic',id:'m',objectId:'o',draft:metric}),/版本字段|一致/);assert.deepEqual(s,before);
});
test('object publication: metric input ambiguity in an existing draft blocks publication',()=>{
  const s=snapshot();s.model.working.objects.push({...structuredClone(object),semanticRefs:[{semanticId:'m',version:'__draft__'}]});
  const metric={...semantic,kind:'metric',settings:{formula:'数量',inputConcepts:[{semanticId:'c',version:'__draft__',semanticIdVersion:'old',custom:{keep:true}}],unit:'台',grain:'设备',time:'日',inclusion:'有效',exclusion:'无效'}};
  s.model.semantics.items=[{id:'c',versions:[{version:'old',snapshot:structuredClone(semantic)}],draft:structuredClone(semantic)},{id:'m',versions:[],draft:metric}];
  const before=structuredClone(s);assert.equal(check(s,{kind:'object',objectId:'o'}).canPublish,false);assert.throws(()=>publishObject(s),/版本字段|一致/);assert.deepEqual(s,before);
});
test('object publication: metric input equal draft version fields both freeze and retain extension keys',()=>{
  const s=snapshot();s.model.working.objects.push(structuredClone(object));s.model=apply(s,{type:'save-semantic',id:'c',draft:semantic});
  const metric={...semantic,kind:'metric',settings:{formula:'数量',inputConcepts:[{semanticId:'c',version:'__draft__',semanticIdVersion:'__draft__',custom:{keep:true}}],unit:'台',grain:'设备',time:'日',inclusion:'有效',exclusion:'无效'}};
  s.model=apply(s,{type:'save-semantic',id:'m',objectId:'o',draft:metric});s.model=publishObject(s);
  const input=(s.model.semantics.items.find(item=>item.id==='m')!.versions[0]!.snapshot.settings as any).inputConcepts[0];
  assert.deepEqual(input,{semanticId:'c',version:'ontology:o:1.0',semanticIdVersion:'ontology:o:1.0',custom:{keep:true}});
  assert.equal(s.model.semantics.items.find(item=>item.id==='c')!.versions[0]!.version,'ontology:o:1.0');
});
test('object publication: draft binding changes affect formal data only after the next owner release',()=>{
  const s=snapshot();s.model.working.objects.push(structuredClone(object),{...structuredClone(object),id:'b',key:'b'});
  s.model.sources=[{id:'source',name:'来源',status:'available',entities:[{id:'entity',keyField:'id',fields:['id','before','after'],records:[{id:'row',before:'旧绑定值',after:'新绑定值'}]}]}];
  s.model.working.bindings.push({id:'binding',name:'绑定',objectId:'o',sourceId:'source',sourceEntity:'entity',sourceKey:'id',mappings:[{propertyId:'p',sourceField:'before'}]});
  s.model=publishObject(s);
  s.model=apply(s,{type:'save-definition',collection:'bindings',definition:{...s.model.working.bindings[0],mappings:[{propertyId:'p',sourceField:'after'}]}});
  assert.equal(module.previewData(s,{objectId:'o'}).sources[0]!.rows[0]!.values.p,'旧绑定值');
  assert.equal(module.previewData(s,{objectId:'o',mode:'draft'}).sources[0]!.rows[0]!.values.p,'新绑定值');
  s.model=publishObject(s,'o','2.0');s.model=publishObject(s,'b','1.0');
  assert.equal(module.previewData(s,{objectId:'o'}).modelVersion,'2.0');assert.equal(module.previewData(s,{objectId:'o'}).sources[0]!.rows[0]!.values.p,'新绑定值');
  assert.equal(module.previewData(s,{objectId:'o',version:'1.0'}).sources[0]!.rows[0]!.values.p,'旧绑定值');
});
test('object publication: restore removes later owned dependencies together and rejects surviving external dependencies',()=>{
  const s=snapshot();s.model.working.objects.push(structuredClone(object),{...structuredClone(object),id:'b',key:'b'});s.model=publishObject(s);
  s.model=apply(s,{type:'save-definition',collection:'actions',definition:{id:'later',name:'后增动作',objectId:'o',parameters:[]}});
  s.model=apply(s,{type:'save-definition',collection:'flows',definition:{id:'later-flow',name:'后增流程',objectId:'o',steps:[{id:'one',name:'动作',kind:'action',actionId:'later',nextIds:[]}]}});
  s.model=apply(s,{type:'save-definition',collection:'objects',definition:{...s.model.working.objects[1],actionIds:['later']}});
  const target={kind:'restore-object',objectId:'o',version:'1.0'},before=structuredClone(s);
  assert.equal(check(s,target).canPublish,false);
  assert.throws(()=>apply(s,{type:'restore-object-release',objectId:'o',version:'1.0',reviewToken:check(s,target).reviewToken,acknowledgeBreaking:true}),/actions|引用/);assert.deepEqual(s,before);
  s.model=apply(s,{type:'save-definition',collection:'objects',definition:{...s.model.working.objects[1],actionIds:[]}});
  assert.equal(check(s,target).canPublish,true);
  s.model=apply(s,{type:'restore-object-release',objectId:'o',version:'1.0',reviewToken:check(s,target).reviewToken,acknowledgeBreaking:true});
  assert.deepEqual(s.model.working.actions,[]);assert.deepEqual(s.model.working.flows,[]);assert.equal(s.model.working.objects.find(item=>item.id==='b')!.name,'设备');
});
test('object publication: restore rejects property key changes consumed by another owner',()=>{
  const s=snapshot();s.model.working.objects.push(structuredClone(object),{...structuredClone(object),id:'b',key:'b'});s.model=publishObject(s);
  s.model=apply(s,{type:'save-definition',collection:'objects',definition:{...s.model.working.objects[0],identifier:'new_name',properties:[{...object.properties[0],key:'new_name'}]}});
  s.model=apply(s,{type:'save-definition',collection:'actions',definition:{id:'owned-current',name:'随恢复替换的动作',objectId:'o',parameters:[{name:'value',type:'string',required:true,propertyId:'p'}]}});
  s.model=apply(s,{type:'save-definition',collection:'relations',definition:{id:'incoming',name:'其他本体的传入关系',from:'b',to:'o',objectId:'o',propertyIds:['p']}});
  const candidate=structuredClone(s.model);candidate.working.objects[0]!.properties[0]!.key='name';
  assert.throws(()=>validateTransition(s.model,candidate),/依赖/);
  const target={kind:'restore-object',objectId:'o',version:'1.0'},before=structuredClone(s),review=check(s,target);
  assert.equal(review.canPublish,false);
  assert.ok(review.errors.some((error:any)=>/传入关系/.test(error.message)));
  assert.throws(()=>apply(s,{type:'restore-object-release',objectId:'o',version:'1.0',reviewToken:review.reviewToken,acknowledgeBreaking:true}),/依赖/);
  assert.deepEqual(s,before);
  s.model=apply(s,{type:'delete-definition',collection:'relations',id:'incoming'});
  assert.equal(check(s,target).canPublish,true);
  s.model=apply(s,{type:'restore-object-release',objectId:'o',version:'1.0',reviewToken:check(s,target).reviewToken,acknowledgeBreaking:true});
  assert.equal(s.model.working.objects.find(item=>item.id==='o')!.properties[0]!.key,'name');
  assert.equal(s.model.working.objects.find(item=>item.id==='o')!.identifier,'统一标识');assert.deepEqual(s.model.working.actions,[]);
});
test('semantic drafts freeze with object upgrades and retain immutable refs and extension fields',()=>{
  let s=snapshot();s.model.working.objects.push(structuredClone(object));s.model.custom={keep:true};
  s.model=apply(s,{type:'save-semantic',id:'s',objectId:'o',draft:{...semantic,custom:{keep:42}}});
  const review=check(s,{kind:'object',objectId:'o'});assert.equal(review.errors.length,0);
  s.model=publishObject(s);
  const previousRef=s.model.working.objects[0]!.semanticRefs[0]!;
  const first=structuredClone(s.model.semantics.items[0]!.versions[0]);
  s.model=apply(s,{type:'save-semantic',id:'s',objectId:'o',draft:{...semantic,definition:'扩展含义'}});
  const second=check(s,{kind:'object',objectId:'o'});assert.equal(second.breaking,true);assert.ok(second.impacts.length);
  assert.throws(()=>publishObject(s,'o','2.0',{acknowledgeBreaking:false}),/确认/);
  s.model=publishObject(s,'o','2.0');
  assert.equal(previousRef.version,'ontology:o:1.0');assert.equal(s.model.working.objects[0]!.semanticRefs[0]!.version,'ontology:o:2.0');
  assert.deepEqual(s.model.semantics.items[0]!.versions[0],first);assert.deepEqual(s.model.custom,{keep:true});
  assert.deepEqual(s.model.semantics.items[0]!.versions[1]!.snapshot.custom,{keep:42});
  assert.throws(()=>validateTransition(snapshot().model,s.model),/发布历史/);
});
test('review token binds revision, scope, target and entire current content; duplicate versions reject',()=>{
  const s=snapshot();s.model.working.objects.push(structuredClone(object));s.model=apply(s,{type:'save-semantic',id:'s',objectId:'o',draft:semantic});const r=check(s,{kind:'object',objectId:'o'});
  const publish={type:'publish-object',objectId:'o',version:'1.0',scope:'企业',changeNote:'首次',reviewToken:r.reviewToken} as const;
  assert.throws(()=>apply({...s,revision:6},publish),/核对/);
  assert.throws(()=>apply(s,{...publish,reviewToken:'核'.repeat(64)}),/核对/);
  assert.throws(()=>module.applyModelingCommand(s,publish,{...context,workspaceId:'other'}),/核对/);
  const edited=structuredClone(s);edited.model.semantics.items[0]!.draft={...semantic,name:'changed'};assert.throws(()=>apply(edited,publish),/核对/);
  s.model=apply(s,publish);s.model=apply(s,{type:'save-semantic',id:'s',draft:semantic});
  assert.throws(()=>apply(s,{...publish,reviewToken:check(s,{kind:'object',objectId:'o'}).reviewToken}),/版本.*存在|唯一/);
});
test('object publication metadata cannot rewrite the saved semantic meaning or omit required fields',()=>{
  const s=snapshot();s.model.working.objects.push(structuredClone(object));s.model=apply(s,{type:'save-semantic',id:'s',objectId:'o',draft:semantic});
  for(const key of ['version','scope','changeNote'])assert.throws(()=>publishObject(s,'o','1.0',{[key]:''}),/必填/);
  s.model=publishObject(s,'o','1.0',{scope:'另一范围',changeNote:'对象说明'});
  assert.equal(s.model.releases[0]!.scope,'另一范围');assert.equal(s.model.releases[0]!.note,'对象说明');
  assert.equal(s.model.semantics.items[0]!.versions[0]!.snapshot.scope,'企业');
  assert.equal(s.model.semantics.items[0]!.versions[0]!.snapshot.changeNote,'初始');
});
test('published semantic cannot be physically deleted; deprecation retains pins and rejects new consumers',()=>{
  const s=snapshot();s.model.working.objects.push(structuredClone(object));s.model=apply(s,{type:'save-semantic',id:'s',objectId:'o',draft:semantic});s.model=publishObject(s);
  s.model=apply(s,{type:'set-semantic-deprecated',id:'s',deprecated:true});
  assert.throws(()=>apply(s,{type:'save-definition',collection:'objects',definition:{...object,id:'other',key:'other',semanticRefs:[{semanticId:'s',version:'ontology:o:1.0'}]}}),/停用/);
  s.model=apply(s,{type:'delete-semantic',id:'s'});assert.equal(s.model.semantics.items[0]!.versions.length,1);assert.equal(s.model.semantics.items[0]!.draft,null);
});
test('deprecated semantic input pins reject new metric drafts through commands and ordinary PUT while retaining old pins',()=>{
  const s=snapshot();s.model.working.objects.push(structuredClone(object));s.model=apply(s,{type:'save-semantic',id:'s',objectId:'o',draft:semantic});s.model=publishObject(s);
  const metric={...semantic,kind:'metric',settings:{inputConcepts:[{semanticId:'s',version:'ontology:o:1.0'}]}};
  s.model=apply(s,{type:'save-semantic',id:'old',draft:metric});
  s.model.semantics.items.push({id:'published-metric',versions:[{version:'1.0',snapshot:structuredClone(metric)}]});
  s.model=apply(s,{type:'set-semantic-deprecated',id:'s',deprecated:true});
  assert.throws(()=>apply(s,{type:'save-semantic',id:'new',draft:metric}),/停用/);
  const next=structuredClone(s.model);next.semantics.items.push({id:'new',versions:[],draft:metric});assert.throws(()=>validateTransition(s.model,next),/停用/);
  s.model=apply(s,{type:'save-semantic',id:'old',draft:{...metric,description:'编辑说明'}});
  s.model=apply(s,{type:'save-semantic',id:'published-metric',draft:{...metric,description:'保留已有固定输入'}});
  assert.deepEqual((s.model.semantics.items.find(i=>i.id==='old')!.draft!.settings as any).inputConcepts,[{semanticId:'s',version:'ontology:o:1.0'}]);
  const changed=structuredClone(s.model);(changed.semantics.items.find(i=>i.id==='old')!.draft!.settings as any).inputConcepts=[{semanticId:'s',version:'other'}];assert.throws(()=>validateTransition(s.model,changed),/停用/);
});
test('ordinary PUT cannot remove definitions together with their dependencies in any collection',()=>{
  for(const [collection,field] of [['relations','relationIds'],['actions','actionIds'],['flows','flowIds'],['bindings','bindingIds'],['rules','ruleIds'],['identityRules','identityRuleIds'],['valueRules','valueRuleIds']] as const){
    const before=emptyModel();before.working.objects.push(structuredClone(object));before.working[collection].push({id:'target',name:'目标',objectId:'o',from:'o',to:'o',parameters:[],steps:[],mappings:[],keys:['p'],propertyId:'p'});
    before.working.objects[0]![field]=['target'];const after=structuredClone(before);after.working[collection]=[];delete after.working.objects[0]![field];
    assert.throws(()=>validateTransition(before,after),/依赖/);
  }
});
test('invalid binding source keys, flow cycles and cross-object actions reject without mutation',()=>{
  const s=snapshot();s.model.working.objects.push(structuredClone(object));s.model.sources=[{id:'source',name:'持久副本',entities:[{id:'entity',fields:['id','name'],keyField:'id',records:[]}]}];
  assert.throws(()=>apply(s,{type:'save-definition',collection:'bindings',definition:{id:'b',name:'绑定',objectId:'o',sourceId:'source',sourceEntity:'entity',sourceKey:'missing',mappings:[{propertyId:'p',sourceField:'name'}]}}),/源标识/);
  assert.throws(()=>apply(s,{type:'save-definition',collection:'flows',definition:{id:'f',name:'流程',objectId:'o',steps:[{id:'a',name:'循环',kind:'condition',nextIds:['a']}]}}),/拓扑|循环/);
  assert.equal(s.model.working.bindings.length,0);
});
test('value rules require typed authority and priority-source lists before source binding checks and publication',()=>{
  const s=snapshot();s.model.working.objects.push(structuredClone(object));s.model.sources=[{id:'source',name:'来源',status:'available',entities:[{id:'entity',keyField:'id',fields:['id','name'],records:[]}]}];
  s.model.working.bindings.push({id:'b',name:'绑定',objectId:'o',sourceId:'source',sourceEntity:'entity',sourceKey:'id',mappings:[{propertyId:'p',sourceField:'name'}]});
  const valid={id:'v',name:'取值',objectId:'o',propertyId:'p',authoritativeSourceId:'source',prioritySources:[]};
  assert.equal(apply(s,{type:'save-definition',collection:'valueRules',definition:valid}).working.valueRules.length,1);
  for(const bad of [undefined,null,42,'','  ',{},[]]){
    const rule={...valid,authoritativeSourceId:bad};assert.throws(()=>apply(s,{type:'save-definition',collection:'valueRules',definition:rule}),/权威来源/);
    const invalid=structuredClone(s);invalid.model.working.valueRules=[rule];assert.ok(check(invalid,{kind:'object',objectId:'o'}).errors.some((e:any)=>/权威来源/.test(e.message)));
    assert.throws(()=>validateTransition(s.model,invalid.model),/权威来源/);
  }
  for(const bad of [undefined,null,'source',[42],{}]) assert.throws(()=>apply(s,{type:'save-definition',collection:'valueRules',definition:{...valid,prioritySources:bad}}),/列表/);
  assert.throws(()=>apply(s,{type:'save-definition',collection:'valueRules',definition:{...valid,authoritativeSourceId:'unknown'}}),/来源引用/);
  const unbound=structuredClone(s);unbound.model.working.bindings=[];assert.throws(()=>apply(unbound,{type:'save-definition',collection:'valueRules',definition:valid}),/绑定/);
});
test('formal object publication appends server snapshot; restore returns draft and history permits draft deletion',()=>{
  const s=snapshot();s.model.working.objects.push(structuredClone(object));s.model=publishObject(s);
  assert.equal(s.model.releases[0]!.publication,'formal');assert.equal(s.model.releases[0]!.publishedAt,context.now);
  const release=structuredClone(s.model.releases);s.model.working.objects[0]!.description='changed';
  s.model=apply(s,{type:'restore-object-release',objectId:'o',version:'1.0',reviewToken:check(s,{kind:'restore-object',objectId:'o',version:'1.0'}).reviewToken,acknowledgeBreaking:true});
  assert.equal(s.model.working.objects[0]!.description,'定义');assert.deepEqual(s.model.releases,release);
  s.model=apply(s,{type:'delete-definition',collection:'objects',id:'o'});assert.equal(s.model.working.objects.length,0);assert.deepEqual(s.model.releases,release);
});
test('preview distinguishes unpublished, unbound, empty, unavailable, missing field and actual provenance',()=>{
  const s=snapshot();s.model.working.objects.push(structuredClone(object));
  assert.equal(module.previewData(s,{objectId:'o'},context).status,'unpublished');
  assert.equal(module.previewData(s,{objectId:'o',mode:'draft'},context).status,'unbound');
  s.model.sources=[{id:'source',name:'已导入示例副本',status:'available',updatedAt:'2026-10-14T00:00:00Z',example:true,entities:[{id:'entity',keyField:'id',fields:['id','name'],records:[{id:'row-1',name:'已存值'}]}]}];
  s.model.working.bindings.push({id:'b',name:'绑定',objectId:'o',sourceId:'source',sourceEntity:'entity',sourceKey:'id',mappings:[{propertyId:'p',sourceField:'name'}]});
  const preview=()=>module.previewData(s,{objectId:'o',mode:'draft'},context);
  const p=preview();assert.equal(p.status,'available');assert.equal(p.sources[0].rows[0].recordId,'row-1');assert.deepEqual(p.sources[0].rows[0].values,{p:'已存值'});assert.equal(p.sources[0].sourceName,'已导入示例副本');assert.equal(p.sources[0].adapter,'persisted-registered-source-copy');
  const source=(s.model.sources as any[])[0];source.entities[0].records=[{id:'row-1'}];assert.equal(preview().sources[0].status,'missing-field');
  source.entities[0].records=[];assert.equal(preview().sources[0].status,'empty');
  delete source.entities[0].records;assert.equal(preview().sources[0].status,'unavailable');
  source.status='unavailable';assert.equal(preview().sources[0].status,'unavailable');
  s.model.releases.push({version:'fake',simulated:true,snapshot:structuredClone(s.model.working)});assert.equal(module.previewData(s,{objectId:'o'},context).status,'unpublished');
});
test('server refuses cross-object action steps, disconnected topology, malformed definition lists and untrusted publication timestamps',()=>{
  const s=snapshot();s.model.working.objects.push(structuredClone(object),{...structuredClone(object),id:'other',key:'other'});
  s.model.working.actions.push({id:'a',name:'动作',objectId:'other',parameters:[]});
  assert.throws(()=>apply(s,{type:'save-definition',collection:'flows',definition:{id:'f',name:'流程',objectId:'o',steps:[{id:'one',name:'动作',kind:'action',actionId:'a',nextIds:[]}]}}),/作用对象/);
  assert.throws(()=>apply(s,{type:'save-definition',collection:'flows',definition:{id:'f',name:'流程',objectId:'o',steps:[{id:'one',name:'开始',kind:'condition',nextIds:[]},{id:'two',name:'孤立',kind:'condition',nextIds:[]}]}}),/拓扑|入口/);
  assert.throws(()=>apply(s,{type:'save-definition',collection:'rules',definition:{id:'r',name:'规则',objectId:'o',propertyIds:'p'}}),/列表/);
  assert.throws(()=>apply(s,{type:'save-definition',collection:'rules',definition:{id:'r',name:'规则',objectId:'o',propertyIds:['p'],priority:'first'}}),/优先/);
  assert.throws(()=>apply(s,{type:'save-definition',collection:'relations',definition:{id:'r',name:'关系',from:'o',to:'o',direction:{}}}),/direction/);
  s.model=publishObject(s,'o','1.0',{publishedAt:'1900-01-01',snapshot:{}});
  assert.equal(s.model.releases[0]!.publishedAt,context.now);assert.equal((s.model.releases[0]!.snapshot.objects as any[]).length,1);
});
test('all semantic kinds check their required meaning and dependency settings and expose overlap warnings',()=>{
  const s=snapshot();s.model.working.objects.push(structuredClone(object));
  for(const kind of ['unit','enum','time','metric']) {s.model=apply(s,{type:'save-semantic',id:kind,objectId:'o',draft:{...semantic,kind}});s.model.working.objects[0]!.semanticRefs=[{semanticId:kind,version:'__draft__'}];assert.ok(check(s,{kind:'object',objectId:'o'}).errors.length);}
  s.model=apply(s,{type:'save-semantic',id:'unit',draft:{...semantic,kind:'unit',settings:{symbol:'kg',meaning:'质量单位'}}});s.model.working.objects[0]!.semanticRefs=[{semanticId:'unit',version:'__draft__'}];assert.equal(check(s,{kind:'object',objectId:'o'}).errors.length,0);
  s.model=apply(s,{type:'save-semantic',id:'metric',draft:{...semantic,kind:'metric',settings:{formula:'数量',inputConcepts:[{semanticId:'missing',version:'1'}],unit:'kg',grain:'设备',time:'日',inclusion:'有效',exclusion:'无效'}}});s.model.working.objects[0]!.semanticRefs=[{semanticId:'metric',version:'__draft__'}];assert.ok(check(s,{kind:'object',objectId:'o'}).errors.some((e:any)=>/概念/.test(e.message)));
  s.model.working.objects[0]!.semanticRefs=[];s.model.working.rules=[{id:'r1',name:'规则1',objectId:'o',propertyIds:['p'],priority:1},{id:'r2',name:'规则2',objectId:'o',propertyIds:['p'],priority:1}];
  assert.ok(check(s,{kind:'object',objectId:'o'}).warnings.some((w:any)=>w.code==='RULE_OVERLAP'));
});
test('patch commands preserve nested imported extensions, while malformed semantic shape rejects',()=>{
  const s=snapshot();s.model.working.objects.push({...structuredClone(object),properties:[{...object.properties[0]!,customNested:{keep:42}}]});
  s.model=apply(s,{type:'save-definition',collection:'objects',definition:{...object,properties:[{...object.properties[0]!,name:'新名称'}]}});
  assert.deepEqual(s.model.working.objects[0]!.properties[0]!.customNested,{keep:42});
  s.model=apply(s,{type:'save-semantic',id:'s',draft:{...semantic,settings:{custom:{keep:true}},source:{...semantic.source,custom:{keep:true}}}});
  s.model=apply(s,{type:'save-semantic',id:'s',draft:{...semantic,source:{...semantic.source,title:'新依据'}}});
  const d=s.model.semantics.items[0]!.draft as any;assert.deepEqual(d.settings.custom,{keep:true});assert.deepEqual(d.source.custom,{keep:true});
  assert.throws(()=>apply(s,{type:'save-semantic',id:'bad',draft:{...semantic,kind:'unknown'}}),/类型/);
  assert.throws(()=>apply(s,{type:'save-semantic',id:'bad',draft:{...semantic,mappings:'invalid'}}),/映射/);
});
test('semantic pin arrays retain imported extensions by semanticId plus version, never across different versions',()=>{
  const s=snapshot();s.model.semantics.items=[{id:'s',versions:['1.0','2.0','3.0'].map(version=>({version,snapshot:structuredClone(semantic)}))}];
  const pins=[{semanticId:'s',version:'1.0',customExtension:{keep:'one'}},{semanticId:'s',version:'2.0',customExtension:{keep:'two'}}];
  s.model.working.objects.push({...structuredClone(object),semanticRefs:structuredClone(pins)});
  const reversed=[{semanticId:'s',version:'2.0'},{semanticId:'s',version:'1.0'}];
  s.model=apply(s,{type:'save-definition',collection:'objects',definition:{...object,semanticRefs:reversed}});
  assert.deepEqual(s.model.working.objects[0]!.semanticRefs,[pins[1],pins[0]]);
  const metric={...semantic,kind:'metric',settings:{inputConcepts:structuredClone(pins)}};
  s.model=apply(s,{type:'save-semantic',id:'metric',draft:metric});
  s.model=apply(s,{type:'save-semantic',id:'metric',draft:{...metric,settings:{inputConcepts:reversed}}});
  assert.deepEqual((s.model.semantics.items.find(i=>i.id==='metric')!.draft!.settings as any).inputConcepts,[pins[1],pins[0]]);
  s.model=apply(s,{type:'save-semantic',id:'metric',draft:{...metric,settings:{inputConcepts:[{semanticId:'s',version:'3.0'}]}}});
  assert.deepEqual((s.model.semantics.items.find(i=>i.id==='metric')!.draft!.settings as any).inputConcepts,[{semanticId:'s',version:'3.0'}]);
});
