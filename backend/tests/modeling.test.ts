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
test('semantic draft, publication and independent upgrade retain fixed refs and extension fields',()=>{
  let s=snapshot();s.model.working.objects.push(structuredClone(object));s.model.custom={keep:true};
  s.model=apply(s,{type:'save-semantic',id:'s',draft:{...semantic,custom:{keep:42}}});
  const review=check(s,{kind:'semantic',id:'s'});assert.equal(review.errors.length,0);
  s.model=apply(s,{type:'publish-semantic',id:'s',version:'1.0',scope:'企业',changeNote:'首次',reviewToken:review.reviewToken});
  s.model.working.objects[0]!.semanticRefs=[{semanticId:'s',version:'1.0'}];
  const previousRef=s.model.working.objects[0]!.semanticRefs[0]!;
  const first=structuredClone(s.model.semantics.items[0]!.versions[0]);
  s.model=apply(s,{type:'save-semantic',id:'s',draft:{...semantic,definition:'扩展含义'}});
  const second=check(s,{kind:'semantic',id:'s'});assert.equal(second.breaking,true);assert.ok(second.impacts.length);
  assert.throws(()=>apply(s,{type:'publish-semantic',id:'s',version:'2.0',scope:'企业',changeNote:'扩展',reviewToken:second.reviewToken}),/确认/);
  s.model=apply(s,{type:'publish-semantic',id:'s',version:'2.0',scope:'企业',changeNote:'扩展',reviewToken:second.reviewToken,acknowledgeBreaking:true});
  assert.equal(previousRef.version,'1.0');assert.equal(s.model.working.objects[0]!.semanticRefs[0]!.version,'1.0');
  assert.deepEqual(s.model.semantics.items[0]!.versions[0],first);assert.deepEqual(s.model.custom,{keep:true});
  assert.deepEqual(s.model.semantics.items[0]!.versions[1]!.snapshot.custom,{keep:42});
  assert.throws(()=>validateTransition(snapshot().model,s.model),/发布历史/);
});
test('review token binds revision, scope, target and entire current content; duplicate versions reject',()=>{
  const s=snapshot();s.model=apply(s,{type:'save-semantic',id:'s',draft:semantic});const r=check(s,{kind:'semantic',id:'s'});
  const publish={type:'publish-semantic',id:'s',version:'1.0',scope:'企业',changeNote:'首次',reviewToken:r.reviewToken} as const;
  assert.throws(()=>apply({...s,revision:6},publish),/核对/);
  assert.throws(()=>apply(s,{...publish,reviewToken:'核'.repeat(64)}),/核对/);
  assert.throws(()=>module.applyModelingCommand(s,publish,{...context,workspaceId:'other'}),/核对/);
  const edited=structuredClone(s);edited.model.semantics.items[0]!.draft={...semantic,name:'changed'};assert.throws(()=>apply(edited,publish),/核对/);
  s.model=apply(s,publish);s.model=apply(s,{type:'save-semantic',id:'s',draft:semantic});
  assert.throws(()=>apply(s,{...publish,reviewToken:check(s,{kind:'semantic',id:'s'}).reviewToken}),/版本.*存在|唯一/);
});
test('published semantic cannot be physically deleted; deprecation retains pins and rejects new consumers',()=>{
  const s=snapshot();s.model=apply(s,{type:'save-semantic',id:'s',draft:semantic});s.model=apply(s,{type:'publish-semantic',id:'s',version:'1.0',scope:'企业',changeNote:'首次',reviewToken:check(s,{kind:'semantic',id:'s'}).reviewToken});
  s.model.working.objects.push({...structuredClone(object),semanticRefs:[{semanticId:'s',version:'1.0'}]});
  s.model=apply(s,{type:'set-semantic-deprecated',id:'s',deprecated:true});
  assert.throws(()=>apply(s,{type:'save-definition',collection:'objects',definition:{...object,id:'other',key:'other',semanticRefs:[{semanticId:'s',version:'1.0'}]}}),/停用/);
  s.model=apply(s,{type:'delete-semantic',id:'s'});assert.equal(s.model.semantics.items[0]!.versions.length,1);assert.equal(s.model.semantics.items[0]!.draft,null);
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
test('formal model publication appends server snapshot; restore returns draft and protects published definitions',()=>{
  const s=snapshot();s.model.working.objects.push(structuredClone(object));const review=check(s,{kind:'model'});
  s.model=apply(s,{type:'publish-model',version:'1.0',scope:'企业',changeNote:'首次',reviewToken:review.reviewToken});
  assert.equal(s.model.releases[0]!.publication,'formal');assert.equal(s.model.releases[0]!.publishedAt,context.now);
  const release=structuredClone(s.model.releases);s.model.working.objects[0]!.description='changed';
  s.model=apply(s,{type:'restore-release',version:'1.0',reviewToken:check(s,{kind:'restore',version:'1.0'}).reviewToken});
  assert.equal(s.model.working.objects[0]!.description,'定义');assert.deepEqual(s.model.releases,release);
  assert.throws(()=>apply(s,{type:'delete-definition',collection:'objects',id:'o'}),/历史|依赖/);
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
  const checked=check(s,{kind:'model'});s.model=apply(s,{type:'publish-model',version:'v1',scope:'企业',changeNote:'首次',reviewToken:checked.reviewToken,publishedAt:'1900-01-01',snapshot:{}});
  assert.equal(s.model.releases[0]!.publishedAt,context.now);assert.equal((s.model.releases[0]!.snapshot.objects as any[]).length,2);
});
test('all semantic kinds check their required meaning and dependency settings and expose overlap warnings',()=>{
  const s=snapshot();
  for(const kind of ['unit','enum','time','metric']) {s.model=apply(s,{type:'save-semantic',id:kind,draft:{...semantic,kind}});assert.ok(check(s,{kind:'semantic',id:kind}).errors.length);}
  s.model=apply(s,{type:'save-semantic',id:'unit',draft:{...semantic,kind:'unit',settings:{symbol:'kg',meaning:'质量单位'}}});assert.equal(check(s,{kind:'semantic',id:'unit'}).errors.length,0);
  s.model=apply(s,{type:'save-semantic',id:'metric',draft:{...semantic,kind:'metric',settings:{formula:'数量',inputConcepts:[{semanticId:'missing',version:'1'}],unit:'kg',grain:'设备',time:'日',inclusion:'有效',exclusion:'无效'}}});assert.ok(check(s,{kind:'semantic',id:'metric'}).errors.some((e:any)=>/概念/.test(e.message)));
  s.model.working.objects.push(structuredClone(object));s.model.working.rules=[{id:'r1',name:'规则1',objectId:'o',propertyIds:['p'],priority:1},{id:'r2',name:'规则2',objectId:'o',propertyIds:['p'],priority:1}];
  assert.ok(check(s,{kind:'model'}).warnings.some((w:any)=>w.code==='RULE_OVERLAP'));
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
