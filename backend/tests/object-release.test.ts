import {test} from 'node:test';
import assert from 'node:assert/strict';
import {activeReleaseLog,applyObjectRelease,mergeOwnedObjectProjection,ownedObjectProjection} from '../src/ontology-kernel/object-release.ts';
import {KernelError,type ModelDefinition,type ObjectType,type RelationType} from '../src/ontology-kernel/contracts.ts';
import {validateModel} from '../src/ontology-kernel/validation.ts';

const objectType=(id:string,property:string):ObjectType=>({id,properties:[{id:property,kind:'string',required:true}]});
const relationType=(id:string,from:string,to:string):RelationType=>({id,name:id,from,to,roles:[
  {id:from,objectTypeIds:[from],min:0,max:1},{id:to,objectTypeIds:[to],min:0,max:1},
]});
/**
 * The published authority: three object types, one relation, one binding per published object.
 * It is deliberately smaller than the draft below, which is what a normal editing session looks
 * like — the head carries unpublished edits for several objects plus a brand-new one.
 */
function authority():ModelDefinition{
  return {modelId:'m',version:'1',
    objectTypes:[objectType('alpha','alpha-name'),objectType('beta','beta-name'),objectType('gamma','gamma-name')],
    relationTypes:[relationType('beta-gamma','beta','gamma')],
    sections:{source:{schemaVersion:2,
      sources:[{id:'src-a',mode:'sync',name:'Source A',entities:[
        {id:'ent-alpha',fields:['a_code','a_name']},{id:'ent-beta',fields:['b_code','b_name']},{id:'ent-delta',fields:['d_code','d_name']},
      ]}],
      working:{
        objects:[
          {id:'alpha',key:'alpha',name:'Alpha',properties:[{id:'alpha-name',kind:'string',required:true}]},
          {id:'beta',key:'beta',name:'Beta',properties:[{id:'beta-name',kind:'string',required:true}]},
          {id:'gamma',key:'gamma',name:'Gamma',properties:[{id:'gamma-name',kind:'string',required:true}]},
        ],
        relations:[{id:'beta-gamma',from:'beta',to:'gamma',name:'Beta involves gamma'}],
        actions:[{id:'maintain-alpha',objectId:'alpha',name:'Maintain alpha',parameters:[{name:'name',type:'string',required:true,propertyId:'alpha-name'}]}],
        flows:[],
        bindings:[
          {id:'binding-alpha',objectId:'alpha',name:'Alpha binding',sourceId:'src-a',sourceEntity:'ent-alpha',sourceKey:'a_code',mappings:[{propertyId:'alpha-name',sourceField:'a_name'}]},
          {id:'binding-beta',objectId:'beta',name:'Beta binding',sourceId:'src-a',sourceEntity:'ent-beta',sourceKey:'b_code',mappings:[{propertyId:'beta-name',sourceField:'b_name'}]},
        ],
        rules:[{id:'rule-alpha',objectId:'alpha',kind:'constraint',name:'Alpha rule',propertyIds:['alpha-name']}],
        identityRules:[{id:'identity-alpha',objectId:'alpha',name:'Alpha identity',keys:['alpha-name']}],
        valueRules:[{id:'value-alpha',objectId:'alpha',name:'Alpha value',propertyId:'alpha-name',condition:'available'}],
        measures:[],
      },
      releases:[]},
    releases:[{objectId:'alpha',version:'1.0',publication:'formal',publishedAt:'2026-11-01T00:00:00.000Z',publishedBy:'seed',snapshotVersion:'0.9',snapshotRevision:1,snapshotDigest:'seed',snapshot:{objectId:'alpha'}}],
    snapshot:{revision:2,updatedAt:'2026-11-20T00:00:00.000Z'}}};
}
/** The draft head: alpha and beta changed, delta added, gamma untouched. */
function head():ModelDefinition{
  const definition=structuredClone(authority());
  definition.version='2';
  const types=definition.objectTypes as any[];
  types.find(type=>type.id==='alpha').properties.push({id:'alpha-code',kind:'string',required:false});
  types.find(type=>type.id==='beta').properties.push({id:'beta-code',kind:'string',required:false});
  types.push(objectType('delta','delta-name'));
  (definition.relationTypes as any[]).push(relationType('alpha-gamma','alpha','gamma'));
  const sections=definition.sections as any,working=sections.source.working;
  working.objects.find((item:any)=>item.id==='alpha').properties.push({id:'alpha-code',kind:'string',required:false});
  working.objects.find((item:any)=>item.id==='beta').properties.push({id:'beta-code',kind:'string',required:false});
  working.objects.push({id:'delta',key:'delta',name:'Delta',properties:[{id:'delta-name',kind:'string',required:true}]});
  working.relations.push({id:'alpha-gamma',from:'alpha',to:'gamma',name:'Alpha involves gamma'});
  working.bindings.find((item:any)=>item.id==='binding-alpha').mappings.push({propertyId:'alpha-code',sourceField:'a_code'});
  working.bindings.find((item:any)=>item.id==='binding-beta').name='Beta binding (head)';
  working.bindings.push({id:'binding-delta',objectId:'delta',name:'Delta binding',sourceId:'src-a',sourceEntity:'ent-delta',sourceKey:'d_code',mappings:[{propertyId:'delta-name',sourceField:'d_name'}]});
  working.actions.find((item:any)=>item.id==='maintain-alpha').parameters.push({name:'code',type:'string',required:false,propertyId:'alpha-code'});
  working.rules.find((item:any)=>item.id==='rule-alpha').name='Alpha rule v2';
  working.identityRules.find((item:any)=>item.id==='identity-alpha').keys=['alpha-name','alpha-code'];
  working.valueRules.find((item:any)=>item.id==='value-alpha').condition='code available';
  return definition;
}
const kernel=(code:string)=>(error:unknown)=>error instanceof KernelError&&error.code===code;
const release:any={objectId:'alpha',version:'1.1',publication:'formal',simulated:false,publishedAt:'2026-11-27T00:00:00.000Z',
  publishedBy:'alice',snapshotVersion:'2',snapshotRevision:3,snapshotDigest:'d'.repeat(64),snapshot:{objectId:'alpha'}};

test('projects the exact entries one object owns',()=>{
  const projection=ownedObjectProjection(head(),'alpha') as any;
  assert.deepEqual(projection.objectType.properties.map((property:any)=>property.id),['alpha-name','alpha-code']);
  assert.deepEqual(projection.relationTypes.map((type:any)=>type.id),['alpha-gamma']);
  assert.deepEqual(projection.working.objects.map((item:any)=>item.id),['alpha']);
  assert.deepEqual(projection.working.relations.map((item:any)=>item.id),['alpha-gamma']);
  assert.deepEqual(projection.working.bindings.map((item:any)=>item.id),['binding-alpha']);
  assert.deepEqual(projection.working.actions.map((item:any)=>item.id),['maintain-alpha']);
  assert.deepEqual(projection.working.rules.map((item:any)=>item.id),['rule-alpha']);
  assert.deepEqual(projection.working.identityRules.map((item:any)=>item.id),['identity-alpha']);
  assert.deepEqual(projection.working.valueRules.map((item:any)=>item.id),['value-alpha']);
});

test('merges only the target object projection into the active snapshot',()=>{
  const active=authority(),source=head();
  const merged=mergeOwnedObjectProjection(active,source,'alpha');
  const sections=merged.sections as any,activeSections=active.sections as any;
  assert.equal(merged.modelId,'m');assert.equal(merged.version,'1');
  assert.deepEqual(sections.snapshot,activeSections.snapshot);
  assert.deepEqual(sections.releases,activeSections.releases);
  assert.deepEqual(sections.source.sources,activeSections.source.sources);
  // Target object comes from the draft; every other object keeps its published definition and order.
  assert.deepEqual(merged.objectTypes.map(type=>type.id),['alpha','beta','gamma']);
  assert.deepEqual(merged.objectTypes.find(type=>type.id==='alpha'),source.objectTypes.find(type=>type.id==='alpha'));
  assert.deepEqual(merged.objectTypes.find(type=>type.id==='beta'),active.objectTypes.find(type=>type.id==='beta'));
  assert.equal(merged.objectTypes.some(type=>type.id==='delta'),false);
  // Outgoing relations and owned workbench entries follow the object; the rest stays published.
  assert.deepEqual(merged.relationTypes.map(type=>type.id),['beta-gamma','alpha-gamma']);
  const working=sections.source.working,activeWorking=activeSections.source.working;
  assert.deepEqual(working.objects.map((item:any)=>item.id),['alpha','beta','gamma']);
  assert.deepEqual(working.relations.map((item:any)=>item.id),['beta-gamma','alpha-gamma']);
  assert.deepEqual(working.bindings.map((item:any)=>item.id),['binding-alpha','binding-beta']);
  assert.deepEqual(working.bindings.find((item:any)=>item.id==='binding-alpha').mappings.map((mapping:any)=>mapping.propertyId),['alpha-name','alpha-code']);
  assert.equal(working.bindings.find((item:any)=>item.id==='binding-beta').name,activeWorking.bindings.find((item:any)=>item.id==='binding-beta').name);
  assert.equal(working.actions.find((item:any)=>item.id==='maintain-alpha').parameters.length,2);
  assert.equal(working.rules.find((item:any)=>item.id==='rule-alpha').name,'Alpha rule v2');
  assert.deepEqual(working.identityRules.find((item:any)=>item.id==='identity-alpha').keys,['alpha-name','alpha-code']);
  assert.equal(working.valueRules.find((item:any)=>item.id==='value-alpha').condition,'code available');
  assert.deepEqual(working.objects.find((item:any)=>item.id==='beta').properties,activeWorking.objects.find((item:any)=>item.id==='beta').properties);
  assert.equal(working.objects.some((item:any)=>item.id==='delta'),false);
  assert.doesNotThrow(()=>validateModel(merged,true));
  // The merge never mutates its inputs.
  assert.deepEqual(active.objectTypes.find(type=>type.id==='alpha')!.properties.length,1);
  assert.deepEqual(activeWorking.bindings.find((item:any)=>item.id==='binding-alpha').mappings.length,1);
});

test('appends a first publication and keeps every active entry in place',()=>{
  const active=authority(),source=head();
  const merged=mergeOwnedObjectProjection(active,source,'delta');
  const working=(merged.sections as any).source.working;
  assert.deepEqual(merged.objectTypes.map(type=>type.id),['alpha','beta','gamma','delta']);
  assert.deepEqual(merged.relationTypes.map(type=>type.id),['beta-gamma']);
  assert.deepEqual(working.objects.map((item:any)=>item.id),['alpha','beta','gamma','delta']);
  assert.deepEqual(working.bindings.map((item:any)=>item.id),['binding-alpha','binding-beta','binding-delta']);
  // alpha and beta keep their published definitions even though the draft changed them.
  assert.deepEqual(merged.objectTypes.find(type=>type.id==='alpha'),active.objectTypes.find(type=>type.id==='alpha'));
  assert.equal(working.actions.some((item:any)=>item.id==='maintain-alpha'),true);
  assert.doesNotThrow(()=>validateModel(merged,true));
  assert.equal(active.objectTypes.length,3);
});

test('refuses a source without the object or an active publication without workbench sections',()=>{
  const active=authority(),source=head();
  assert.throws(()=>mergeOwnedObjectProjection(active,source,'missing'),kernel('OBJECT_NOT_FOUND'));
  const bare=structuredClone(active) as any;delete bare.sections;
  assert.throws(()=>mergeOwnedObjectProjection(bare,source,'alpha'),kernel('SECTIONS_MISSING'));
});

test('refuses a merged target that refers to an object the active publication does not have',()=>{
  const active=authority(),source=head();
  (source.relationTypes as any[]).push(relationType('alpha-delta','alpha','delta'));
  const merged=mergeOwnedObjectProjection(active,source,'alpha');
  assert.throws(()=>validateModel(merged,true),kernel('UNKNOWN_OBJECT_TYPE'));
});

test('appends the release to the active log and keeps the snapshot metadata consistent',()=>{
  const active=authority();
  const releases=activeReleaseLog(active);
  assert.deepEqual(releases.map(entry=>entry.version),['1.0']);
  const definition=applyObjectRelease({source:mergeOwnedObjectProjection(active,head(),'alpha'),releases,release,nextVersion:'2',nextRevision:3});
  const sections=definition.sections as any;
  assert.equal(definition.version,'2');assert.equal((definition as any).revision,undefined);
  assert.deepEqual(sections.releases.map((entry:any)=>entry.version),['1.0','1.1']);
  assert.equal(sections.releases[0].objectId,'alpha');
  assert.deepEqual(sections.source.releases,sections.releases);
  assert.equal(sections.source.snapshot,undefined);
  assert.equal(sections.snapshot.revision,3);
  assert.equal(sections.snapshot.updatedAt,release.publishedAt);
  assert.equal(sections.releases.at(-1).snapshotDigest,release.snapshotDigest);
  assert.doesNotThrow(()=>validateModel(definition,true));
});

test('reads the release log from the active publication and falls back to the legacy mirror',()=>{
  const active=authority();
  assert.deepEqual(activeReleaseLog(active).map(entry=>entry.version),['1.0']);
  const legacy=structuredClone(active) as any;delete legacy.sections.releases;legacy.sections.source.releases=[{objectId:'beta',version:'2.0'}];
  assert.deepEqual(activeReleaseLog(legacy).map(entry=>entry.version),['2.0']);
  const empty=structuredClone(active) as any;empty.sections.releases=[];empty.sections.source.releases=[{objectId:'beta',version:'2.0'}];
  assert.deepEqual(activeReleaseLog(empty).map(entry=>entry.version),['2.0']);
});
