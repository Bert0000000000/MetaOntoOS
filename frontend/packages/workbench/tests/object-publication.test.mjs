import test from 'node:test';
import assert from 'node:assert/strict';
import {createOntologySeed,validateOntologyModel,checkTransition} from '../src/services/ontology-service.ts';
import {DRAFT_SEMANTIC_VERSION,formalObjectReleases,objectDraftSnapshot,objectSnapshotValidationModel,objectPublicationState,resolveSemanticDefinition,semanticReferenceLabel,semanticPinsOf} from '../src/services/object-publication.ts';
import {definitionDependencies} from '../src/services/modeling-helpers.ts';
const object=(id)=>({id,name:id,key:id,parentId:'',description:'draft '+id,identifier:'id',lifecycle:[],semanticRefs:[],properties:[]});
function model(){const m=createOntologySeed();m.working={objects:[object('a'),{...object('b'),description:'B_PRIVATE_DRAFT'}],relations:[{id:'ab',name:'A to B',from:'a',to:'b'},{id:'ba',name:'B to A',from:'b',to:'a'}],actions:[{id:'a-action',name:'A action',objectId:'a',parameters:[]},{id:'b-action',name:'B action',objectId:'b',parameters:[]}],flows:[],bindings:[],rules:[],identityRules:[],valueRules:[],measures:[]};m.releases=[];m.semantics={items:[]};return m;}
const publish=(m,id,version='1.0')=>m.releases.push({objectId:id,objectName:id,version,publication:'formal',snapshot:objectDraftSnapshot(m,id)});
test('owned publication contains one object and its outgoing definitions, with metadata-only external references',()=>{
  const m=model(),snapshot=objectDraftSnapshot(m,'a');assert.deepEqual(snapshot.objects.map(o=>o.id),['a']);assert.deepEqual(snapshot.actions.map(o=>o.id),['a-action']);assert.deepEqual(snapshot.relations.map(r=>r.id),['ab']);assert.deepEqual(snapshot.references,[{id:'b',name:'b',key:'b'}]);assert.equal(JSON.stringify(snapshot).includes('B_PRIVATE_DRAFT'),false);assert.equal(objectDraftSnapshot(m,'absent'),null);
});
test('release versions belong to an object and imported or legacy model history is never its formal version',()=>{
  const m=model();publish(m,'a');publish(m,'b');m.releases.push({version:'9',publication:'formal',snapshot:structuredClone(m.working)},{objectId:'a',version:'10',publication:'formal',snapshot:objectDraftSnapshot(m,'a'),importProvenance:{kind:'browser-import'}});
  assert.deepEqual(formalObjectReleases(m,'a').map(r=>r.version),['1.0']);assert.deepEqual(formalObjectReleases(m,'b').map(r=>r.version),['1.0']);assert.deepEqual(validateOntologyModel(m),[]);
});
test('draft state and pending deletion stay local to their owner',()=>{
  const m=model();assert.equal(objectPublicationState(m,'a').status,'draft');publish(m,'a');assert.equal(objectPublicationState(m,'a').status,'published');m.working.objects[1].description='B changed';assert.equal(objectPublicationState(m,'a').status,'published');m.working.objects[0].description='A changed';assert.equal(objectPublicationState(m,'a').status,'modified');m.working.objects.shift();assert.equal(objectPublicationState(m,'a').status,'pending-deletion');m.releases.push({objectId:'a',version:'2.0',publication:'formal',deleted:true,snapshot:{objects:[],relations:[],actions:[],flows:[],bindings:[],rules:[],identityRules:[],valueRules:[],references:[],semantics:{items:[]}}});assert.equal(objectPublicationState(m,'a').status,'deleted');
});
test('draft semantics are referenceable before publication and frozen records show their owning ontology version',()=>{
  const m=model(),draft={name:'meaning',key:'meaning',kind:'concept',definition:'draft meaning',scope:'scope',changeNote:'new',settings:{}};m.semantics.items=[{id:'s',draft,versions:[{version:'ontology:a:1.0',snapshot:{...draft,definition:'frozen'},objectId:'a',objectVersion:'1.0'}]}];m.working.objects[0].semanticRefs=[{semanticId:'s',version:DRAFT_SEMANTIC_VERSION}];
  assert.equal(resolveSemanticDefinition(m,'s',DRAFT_SEMANTIC_VERSION).definition,'draft meaning');assert.equal(resolveSemanticDefinition(m,'s','ontology:a:1.0').definition,'frozen');assert.match(semanticReferenceLabel(m,'s',DRAFT_SEMANTIC_VERSION),/草稿/);assert.match(semanticReferenceLabel(m,'s','ontology:a:1.0'),/a.*1\.0/);assert.deepEqual(validateOntologyModel(m),[]);
});
test('an unrelated semantic draft does not mark a fixed object release modified',()=>{
  const m=model();m.semantics.items=[{id:'s',draft:{name:'new'},versions:[{version:'old',snapshot:{name:'fixed',kind:'concept'}}]}];m.working.objects[0].semanticRefs=[{semanticId:'s',version:'old'}];publish(m,'a');m.semantics.items[0].draft={name:'changed again'};assert.equal(objectPublicationState(m,'a').status,'published');
});
test('historical references validate from captured metadata after the external draft is removed',()=>{
  const m=model();m.working.relations=m.working.relations.filter(r=>r.from==='a');publish(m,'a');m.working.relations=[];m.working.objects=m.working.objects.filter(o=>o.id==='a');m.working.actions=m.working.actions.filter(a=>a.objectId==='a');assert.deepEqual(validateOntologyModel(m),[]);
});
test('published history retains removed draft properties while live dependencies still block invalid edits',()=>{
  const m=model();m.working.relations=[];m.working.objects[0].properties=[{id:'p',name:'p',key:'p',type:'string',origin:'source',required:false,description:''}];publish(m,'a');const next=structuredClone(m);next.working.objects[0].properties=[];assert.doesNotThrow(()=>checkTransition(m,next));const dependent=structuredClone(m);dependent.working.actions[0].parameters=[{name:'p',type:'string',required:false,propertyId:'p'}];const invalid=structuredClone(dependent);invalid.working.objects[0].properties=[];assert.throws(()=>checkTransition(dependent,invalid),/依赖/);
});
test('trusted owned validation includes external object labels while ordinary drafts cannot forge references',()=>{
  const m=model(),snapshot=objectDraftSnapshot(m,'a'),projected=objectSnapshotValidationModel(m,snapshot);
  assert.deepEqual(validateOntologyModel(projected),[]);assert.equal(JSON.stringify(projected).includes('B_PRIVATE_DRAFT'),false);
  m.working.objects=m.working.objects.filter(o=>o.id==='a');m.working.actions=m.working.actions.filter(a=>a.objectId==='a');m.working.relations=m.working.relations.filter(r=>r.from==='a');m.working.references=snapshot.references;
  assert.match(validateOntologyModel(m).join('\n'),/objects 定义不存在/);
});
test('scoped histories reject duplicate owner versions, foreign definitions and embedded external drafts',()=>{
  const base=model();publish(base,'a');
  const duplicate=structuredClone(base);duplicate.releases.push(structuredClone(duplicate.releases[0]));assert.match(validateOntologyModel(duplicate).join('\n'),/版本号重复/);
  const foreign=structuredClone(base);foreign.releases[0].snapshot.objects.push(object('b'));assert.match(validateOntologyModel(foreign).join('\n'),/只能包含/);
  const foreignAction=structuredClone(base);foreignAction.releases[0].snapshot.actions.push({id:'bad',name:'foreign action',objectId:'b',parameters:[]});assert.match(validateOntologyModel(foreignAction).join('\n'),/其他本体对象/);
  const metadata=structuredClone(base);metadata.releases[0].snapshot.references[0].properties=[{id:'private'}];assert.match(validateOntologyModel(metadata).join('\n'),/只能包含有效/);
});
test('a deletion release is empty and historical semantic pins must be frozen',()=>{
  const m=model();m.releases.push({objectId:'a',version:'2.0',publication:'formal',deleted:true,snapshot:{objects:[],relations:[],actions:[],flows:[],bindings:[],rules:[],identityRules:[],valueRules:[],references:[],semantics:{items:[]}}});assert.deepEqual(validateOntologyModel(m),[]);
  const invalid=structuredClone(m);invalid.releases[0].snapshot.objects=[object('a')];assert.match(validateOntologyModel(invalid).join('\n'),/删除发布必须/);
  const draft=model();draft.semantics.items=[{id:'s',draft:{name:'draft',kind:'concept'},versions:[]}];draft.working.objects[0].semanticRefs=[{semanticId:'s',version:DRAFT_SEMANTIC_VERSION}];publish(draft,'a');assert.match(validateOntologyModel(draft).join('\n'),/不能包含语义草稿/);assert.match(validateOntologyModel(draft).join('\n'),/必须引用固定版本/);
});
test('dual semantic version fields cannot hide an unfrozen transitive metric input',()=>{
  const pin={semanticId:'c',version:DRAFT_SEMANTIC_VERSION,semanticIdVersion:'old'};assert.equal(semanticPinsOf(pin).length,2);
  const m=model();m.semantics.items=[{id:'c',draft:{kind:'concept',name:'concept draft'},versions:[{version:'old',snapshot:{kind:'concept',name:'old concept'}}]},{id:'metric',versions:[{version:'fixed',snapshot:{kind:'metric',name:'metric',settings:{inputConcepts:[pin]}}}]}];m.working.objects[0].semanticRefs=[{semanticId:'metric',version:'fixed'}];publish(m,'a');
  const errors=validateOntologyModel(m).join('\n');assert.match(errors,/必须引用固定版本/);assert.match(errors,/版本字段不一致/);
});
test('legacy model missing a definition collection keeps snapshot and dependency checks working',()=>{
  const m=model();delete m.working.measures;
  const snapshot=objectDraftSnapshot(m,'a');
  assert.deepEqual(snapshot.measures,[]);
  assert.equal(objectPublicationState(m,'a').status,'draft');
  assert.doesNotThrow(()=>definitionDependencies(m,'objects','a'));
});
