import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {readConfig,legacyModelingMode,LEGACY_MODELING_RETIRED_MESSAGE} from '../src/config.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {emptyModel,type OntologyObject} from '../src/ontology/domain.ts';

// Phase 1 Task 1.7: the read-only switch is configuration plus a service-layer gate, so a second
// controller (or a future route) cannot re-open the retired browser write paths by accident.

const baseConfig={databaseUrl:'postgres://metaontoos_ontology_app:fixture@127.0.0.1:56422/postgres',apiToken:'fixture'.repeat(8),port:3104,workspaceId:'legacy-mode',operatorId:'fixture-operator'};
const object:OntologyObject={id:'object-local-mode',name:'设备',key:'equipment',parentId:'',description:'',identifier:'统一对象标识',lifecycle:['有效'],semanticRefs:[],properties:[]};

async function withConfig<T>(value:unknown,run:(config:Record<string,unknown>)=>Promise<T>):Promise<T>{
  const directory=await mkdtemp(join(tmpdir(),'legacy-modeling-config-')),file=join(directory,'runtime.json');
  try{await writeFile(file,JSON.stringify(value));return await run(await readConfig(file) as unknown as Record<string,unknown>);}
  finally{await rm(directory,{recursive:true,force:true});}
}

test('legacyModeling accepts exactly the three documented modes and defaults to writable',async()=>{
  assert.equal(legacyModelingMode({}),'writable');
  assert.equal(legacyModelingMode({legacyModeling:{mode:'readonly'}}),'readonly');
  assert.equal(legacyModelingMode({legacyModeling:{mode:'retired'}}),'retired');
  for(const mode of ['writable','readonly','retired'] as const)
    await withConfig({...baseConfig,legacyModeling:{mode}},async config=>{
      assert.deepEqual(config.legacyModeling,{mode});
      assert.equal(legacyModelingMode(config as never),mode);
    });
  // The bare base configuration (no key) stays valid and therefore writable, so deploys do not change.
  await withConfig(baseConfig,async config=>assert.equal(legacyModelingMode(config as never),'writable'));
});

test('invalid legacyModeling configurations are rejected like every other private config block',async()=>{
  for(const legacyModeling of [{mode:'frozen'},{mode:''},{mode:null},{},{mode:'readonly',apply:true},{mode:1},{mode:true},[],'readonly',null])
    await assert.rejects(withConfig({...baseConfig,legacyModeling},async()=>'accepted'),/legacy modeling configuration invalid/,JSON.stringify(legacyModeling));
});

test('readonly and retired modes deny every legacy model write at the service layer without touching storage',async()=>{
  for(const mode of ['readonly','retired'] as const){
    const repo=new OntologyRepository({...baseConfig,databaseUrl:'postgresql://user:pass@127.0.0.1:56422/unused',legacyModeling:{mode}} as never);
    try{
      // The gate throws before any storage call is attempted; invoke each method lazily so the
      // synchronous rejection is what the assertion observes.
      const attempts:Array<[string,()=>Promise<unknown>]>= [
        ['saveModel',()=>repo.saveModel(emptyModel(),0)],
        ['importModel',()=>repo.importModel(emptyModel(),0)],
        ['command',()=>repo.command({} as never,0)],
        ['createDraft',()=>repo.createDraft()],
        ['copyDraft',()=>repo.copyDraft(object)],
        ['saveDraft',()=>repo.saveDraft('draft-id',{data:object,revision:0})],
        ['removeDraft',()=>repo.removeDraft('draft-id',0)],
        ['restoreDraft',()=>repo.restoreDraft('draft-id',0)],
        ['completeDraft',()=>repo.completeDraft('draft-id',0)],
      ];
      for(const [name,attempt] of attempts)await assert.rejects(async()=>attempt(),error=>{
        const failure=error as {status?:number;code?:string;message?:string};
        assert.equal(failure.status,410,`${name} must be retired`);
        assert.equal(failure.code,'LEGACY_MODELING_RETIRED',`${name} code`);
        assert.equal(failure.message,LEGACY_MODELING_RETIRED_MESSAGE);
        return true;
      },name);
    }finally{await repo.close();}
  }
});

test('the internal model-change channel is not frozen by the legacy modeling mode',async t=>{
  // persistRecognitionModel is the internal outbox entry point; it must keep working in readonly
  // mode so recognition adoption/data registration are not blocked by the UI freeze (plan §2.5).
  const repo=new OntologyRepository({...baseConfig,databaseUrl:'postgresql://user:pass@127.0.0.1:56422/unused',legacyModeling:{mode:'readonly'}} as never);
  try{
    const model=emptyModel(),snapshot={schemaVersion:1 as const,revision:0,source:'database' as const,updatedAt:new Date().toISOString(),model:emptyModel()};
    let reachedStorage=false;
    await assert.rejects(repo.persistRecognitionModel({} as never,model,snapshot),()=>{reachedStorage=true;return true;});
    assert.equal(reachedStorage,true,'the internal channel must reach the write path instead of the retirement gate');
  }finally{await repo.close();}
  t.diagnostic('internal channel bypasses the 410 gate by design');
});
