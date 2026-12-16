import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  applyTypeKeyMigration,planTypeKeyMigration,rollbackTypeKeyMigration,
  type KeyMigrationChange,type KeyMigrationInput,
} from '../src/ontology-kernel/neo4j/type-key-migration.ts';

const ns='testns',ws='ws';
const definition=JSON.stringify({modelId:'m',version:'1',relationTypes:[{id:'link',roles:[{id:'source',objectTypeIds:['kindA'],min:1,max:1}]}]});
function legacyInput():KeyMigrationInput{
  return {
    namespace:ns,
    objects:[
      {key:JSON.stringify([ns,ws,'object','o1']),workspaceId:ws,objectId:'o1',currentRevision:2},
      {key:JSON.stringify([ns,ws,'object','o2']),workspaceId:ws,objectId:'o2',typeId:'kindB',currentRevision:1},
    ],
    objectRevisions:[
      {key:JSON.stringify([ns,ws,'objectRevision','o1',1]),workspaceId:ws,objectId:'o1',typeId:'kindA',revision:1},
      {key:JSON.stringify([ns,ws,'objectRevision','o1',2]),workspaceId:ws,objectId:'o1',typeId:'kindA',revision:2},
      {key:JSON.stringify([ns,ws,'objectRevision','o2',1]),workspaceId:ws,objectId:'o2',typeId:'kindB',revision:1},
    ],
    relations:[{key:JSON.stringify([ns,ws,'relation','r1']),workspaceId:ws,relationId:'r1',currentRevision:1}],
    relationRevisions:[{key:JSON.stringify([ns,ws,'relationRevision','r1',1]),workspaceId:ws,relationId:'r1',typeId:'link',revision:1,modelId:'m',modelVersion:'1',modelDigest:'digest'}],
    models:[{namespace:ns,workspaceId:ws,modelId:'m',version:'1',digest:'digest',definition}],
    existingEntityKeys:[],
  };
}
const parse=(key:string)=>JSON.parse(key) as unknown[];
function migratedInput(input=legacyInput(),plan=planTypeKeyMigration(input)):KeyMigrationInput{
  const keys=new Map(plan.changes.map(change=>[change.label+'\0'+change.oldKey,change]));
  const update=(label:KeyMigrationChange['label'],row:{key:string},extra?:Record<string,unknown>)=>{
    const change=keys.get(label+'\0'+row.key),result:Record<string,unknown>={...row,...extra};
    if(change)result.key=change.newKey;
    return result;
  };
  const objects=input.objects.map(row=>update('OntoKernelObject',row,{typeId:row.typeId??'kindA',...(row.objectId==='o2'?{typeId:'kindB'}:{})}));
  const objectRevisions=input.objectRevisions.map(row=>update('OntoKernelObjectRevision',row));
  const relations=input.relations.map(row=>update('OntoKernelRelation',row,{ownerTypeId:'kindA'}));
  const relationRevisions=input.relationRevisions.map(row=>update('OntoKernelRelationRevision',row,{ownerTypeId:'kindA'}));
  return {...input,objects:objects as KeyMigrationInput['objects'],objectRevisions:objectRevisions as KeyMigrationInput['objectRevisions'],relations:relations as KeyMigrationInput['relations'],relationRevisions:relationRevisions as KeyMigrationInput['relationRevisions'],existingEntityKeys:[...input.existingEntityKeys,...plan.changes.map(change=>change.newKey)]};
}

test('type-key planner migrates containers and numeric-tail revisions to typed keys with explicit owners',()=>{
  const plan=planTypeKeyMigration(legacyInput());
  assert.deepEqual(plan.issues,[]);
  assert.equal(plan.changes.length,7);
  assert.deepEqual(plan.summary,{objects:{containers:2,legacyContainers:2,revisions:3,legacyRevisions:3},relations:{containers:1,legacyContainers:1,revisions:1,legacyRevisions:1}});
  assert.deepEqual(parse(plan.changes.find(change=>change.label==='OntoKernelObject'&&change.oldKey.includes('"o1"'))!.newKey),[ns,ws,'object','kindA','o1']);
  assert.deepEqual(parse(plan.changes.find(change=>change.label==='OntoKernelObjectRevision'&&change.oldKey.includes('"o1"')&&change.oldKey.endsWith(',1]'))!.newKey),[ns,ws,'objectRevision','kindA','o1',1]);
  assert.deepEqual(parse(plan.changes.find(change=>change.label==='OntoKernelRelation')!.newKey),[ns,ws,'relation','kindA','r1']);
  assert.deepEqual(parse(plan.changes.find(change=>change.label==='OntoKernelRelationRevision')!.newKey),[ns,ws,'relationRevision','kindA','r1',1]);
  assert.equal(plan.changes.find(change=>change.label==='OntoKernelRelation')!.ownerTypeId,'kindA');
});

test('type-key planner is idempotent after a complete migration',()=>{
  const first=legacyInput(),plan=planTypeKeyMigration(first);
  const second=planTypeKeyMigration(migratedInput(first,plan));
  assert.deepEqual(second.issues,[]);
  assert.equal(second.changes.length,0);
  assert.equal(second.summary.objects.legacyContainers,0);
  assert.equal(second.summary.objects.legacyRevisions,0);
  assert.equal(second.summary.relations.legacyContainers,0);
  assert.equal(second.summary.relations.legacyRevisions,0);
});

test('type-key planner blocks an existing target key without planning an overwrite',()=>{
  const input=legacyInput();input.existingEntityKeys=[JSON.stringify([ns,ws,'object','kindA','o1'])];
  const plan=planTypeKeyMigration(input);
  assert.ok(plan.issues.some(issue=>issue.code==='KEY_COLLISION'));
  assert.ok(!plan.changes.some(change=>change.label==='OntoKernelObject'&&change.oldKey.includes('"o1"')));
});

test('type-key planner refuses an object whose historical revisions changed type',()=>{
  const input=legacyInput();input.objectRevisions[1]!.typeId='other';
  const plan=planTypeKeyMigration(input);
  assert.ok(plan.issues.some(issue=>issue.code==='OBJECT_TYPE_HISTORY_CONFLICT'));
  assert.ok(!plan.changes.some(change=>change.label==='OntoKernelObject'&&change.oldKey.includes('"o1"')));
});

test('type-key planner refuses a relation whose historical revisions belong to different owners',()=>{
  const input=legacyInput();
  input.models=[{namespace:ns,workspaceId:ws,modelId:'m',version:'1',digest:'digest',definition:JSON.stringify({modelId:'m',version:'1',relationTypes:[{id:'link',roles:[{id:'source',objectTypeIds:['kindA'],min:1,max:1}]},{id:'otherlink',from:'kindB',roles:[{id:'source',objectTypeIds:['kindA'],min:1,max:1}]}]})}];
  input.relationRevisions=[{...input.relationRevisions[0]!,revision:1,typeId:'link'},{...input.relationRevisions[0]!,key:JSON.stringify([ns,ws,'relationRevision','r1',2]),revision:2,typeId:'otherlink'}];
  input.relations[0]!.currentRevision=2;
  const plan=planTypeKeyMigration(input);
  assert.ok(plan.issues.some(issue=>issue.code==='RELATION_OWNER_HISTORY_CONFLICT'));
  assert.ok(!plan.changes.some(change=>change.label==='OntoKernelRelation'));
});

test('type-key planner supports typed-node model fallback and rejects unresolved relation owners',()=>{
  const fallback=legacyInput();
  fallback.models=[{namespace:ns,workspaceId:ws,modelId:'m',version:'1',digest:'digest',definition:null,legacyRelationTypes:[{id:'link',roles:[{position:1,objectTypeIds:['ignored']},{position:0,objectTypeIds:['kindB']}]}]}];
  const resolved=planTypeKeyMigration(fallback);
  assert.deepEqual(resolved.issues,[]);
  assert.equal(resolved.changes.find(change=>change.label==='OntoKernelRelation')!.ownerTypeId,'kindB');
  const missing=legacyInput();missing.models=[];
  const unresolved=planTypeKeyMigration(missing);
  assert.ok(unresolved.issues.some(issue=>issue.code==='RELATION_MODEL_REVISION_MISSING'));
  assert.ok(!unresolved.changes.some(change=>change.label==='OntoKernelRelationRevision'));
});

test('type-key apply and rollback update every planned row and reject incomplete writes',async()=>{
  const plan=planTypeKeyMigration(legacyInput());
  const executed:Array<{statement:string;parameters:Record<string,unknown>}>=[];
  const tx={query:async(statement:string,parameters:Record<string,unknown>={})=>{executed.push({statement,parameters});return [{updated:(parameters.rows as unknown[]).length}];}};
  assert.deepEqual(await applyTypeKeyMigration(tx,plan),{updated:7});
  assert.equal(executed.length,4);
  assert.ok(executed.every(call=>/SET n\.key=row\.newKey/.test(call.statement)));
  assert.ok(executed.find(call=>call.statement.includes('OntoKernelRelationRevision '))!.statement.includes('n.ownerTypeId=row.ownerTypeId'));
  executed.length=0;
  assert.deepEqual(await rollbackTypeKeyMigration(tx,ns,plan.changes),{updated:7});
  assert.equal(executed.length,4);
  assert.ok(executed.find(call=>call.statement.includes('OntoKernelObject '))!.statement.includes('n.typeId=NULL'));
  assert.ok(executed.find(call=>call.statement.includes('OntoKernelRelation '))!.statement.includes('n.ownerTypeId=NULL'));
  assert.ok(executed.find(call=>call.statement.includes('OntoKernelRelationRevision '))!.statement.includes('n.ownerTypeId=NULL'));
  const incomplete={query:async(_statement:string,parameters:Record<string,unknown>={})=>[{updated:(parameters.rows as unknown[]).length-1}]};
  await assert.rejects(()=>applyTypeKeyMigration(incomplete,plan),(error:any)=>error.code==='MIGRATION_INCOMPLETE');
  await assert.rejects(()=>applyTypeKeyMigration(tx,{...plan,issues:[{code:'X',target:'t',detail:'d'}]}),(error:any)=>error.code==='MIGRATION_PRECONDITION_FAILED');
});

test('type-key planner rejects malformed keys and misplaced numeric segments',()=>{
  const input=legacyInput();
  input.objects[0]!.key=JSON.stringify([ns,ws,'object',123,'o1']);
  input.objectRevisions[0]!.key='not-json';
  const plan=planTypeKeyMigration(input);
  assert.ok(plan.issues.some(issue=>issue.code==='INVALID_KEY'&&issue.target==='not-json'));
  assert.ok(plan.issues.some(issue=>issue.code==='KEY_SCOPE_MISMATCH'||issue.code==='UNSUPPORTED_KEY_SHAPE'||issue.code==='INVALID_KEY'));
  assert.ok(plan.issues.length>=2);
});
