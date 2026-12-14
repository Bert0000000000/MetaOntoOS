import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {InternalModelWriter,INTERNAL_MODEL_WRITER_PRINCIPAL,type InternalDraftInput} from '../src/ontology-kernel/internal-model-writer.ts';
import {KernelError,type AuthorizationRequest,type Authorizer,type KernelStore,type KernelTransaction,type ModelDefinition,type ModelRecord,type ModelRef,type OperationRecord} from '../src/ontology-kernel/contracts.ts';
import {canonicalDigest} from '../src/ontology-kernel/validation.ts';

/**
 * Slice 2A isolation evidence: the kernel-first writer unit-tested against a fake KernelStore.
 * No PostgreSQL, no Neo4j and no fixed workspace are touched. The fake honors transaction rollback
 * (state is replaced only on write) so a rejected command leaves no revision or operation marker.
 */
type MemoryStore=KernelStore&{
  seed(workspaceId:string,record:ModelRecord,active?:ModelRef):void;
  revisions(workspaceId:string,modelId:string,version:string):ModelRecord[];
  operations(workspaceId:string):OperationRecord[];
};

function memoryStore():MemoryStore{
  let state=new Map<string,unknown>();
  const key=(workspaceId:string,kind:string,id:string)=>JSON.stringify([workspaceId,kind,id]);
  const modelIndex=(modelId:string,version:string)=>JSON.stringify([modelId,version]);
  const values=<T>(map:Map<string,unknown>,entry:string):T[]=>(map.get(entry) as T[]|undefined)??[];
  return {
    seed(workspaceId,record,active){
      const entry=key(workspaceId,'model',modelIndex(record.definition.modelId,record.definition.version));
      state.set(entry,[...values<ModelRecord>(state,entry),structuredClone(record)]);
      if(active)state.set(key(workspaceId,'active',active.modelId),structuredClone(active));
    },
    revisions(workspaceId,modelId,version){
      return structuredClone(values<ModelRecord>(state,key(workspaceId,'model',modelIndex(modelId,version))));
    },
    operations(workspaceId){
      return [...state.entries()]
        .filter(([entry])=>{const [workspace,kind]=JSON.parse(entry);return workspace===workspaceId&&kind==='operation';})
        .map(([,value])=>structuredClone(value as OperationRecord));
    },
    async transaction(workspaceId,write,run){
      const pending=new Map(state);
      const tx:KernelTransaction={
        getModel:async(model,revision)=>{
          const revisions=values<ModelRecord>(pending,key(workspaceId,'model',modelIndex(model.modelId,model.version)));
          const record=revision===undefined?revisions.at(-1):revisions.find(item=>item.revision===revision);
          return record?structuredClone(record):null;
        },
        saveModel:async record=>{
          const entry=key(workspaceId,'model',modelIndex(record.definition.modelId,record.definition.version));
          pending.set(entry,[...values<ModelRecord>(pending,entry),structuredClone(record)]);
        },
        getActiveModel:async modelId=>{
          const active=pending.get(key(workspaceId,'active',modelId));
          return active?structuredClone(active as ModelRef):null;
        },
        setActiveModel:async ref=>{pending.set(key(workspaceId,'active',ref.modelId),structuredClone(ref));},
        getObject:async()=>null,
        appendObject:async()=>{},
        getRelation:async()=>null,
        appendRelation:async()=>{},
        listRelations:async()=>[],
        getOperation:async operationId=>{
          const record=pending.get(key(workspaceId,'operation',operationId));
          return record?structuredClone(record as OperationRecord):null;
        },
        saveOperation:async record=>{pending.set(key(workspaceId,'operation',record.operationId),structuredClone(record));},
        listModels:async({offset,limit})=>{
          const models=[...pending.entries()]
            .filter(([entry])=>{const [workspace,kind]=JSON.parse(entry);return workspace===workspaceId&&kind==='model';})
            .map(([,revisions])=>(revisions as ModelRecord[]).at(-1)!)
            .sort((left,right)=>left.definition.modelId.localeCompare(right.definition.modelId)||left.definition.version.localeCompare(right.definition.version));
          return {items:structuredClone(models.slice(offset,offset+limit)),total:models.length};
        },
      };
      const result=await run(tx);
      if(write)state=pending;
      return result;
    },
  };
}

const model=(version:string,objectId='thing',modelId='w'):ModelDefinition=>({
  modelId,
  version,
  objectTypes:[{id:objectId,properties:[{id:'name',kind:'string',required:true}]}],
  relationTypes:[],
  sections:{source:{working:{objects:[{id:objectId,name:objectId}]}}},
});
const record=(definition:ModelDefinition,revision:number,status:'draft'|'published'):ModelRecord=>({definition,revision,status,digest:canonicalDigest(definition)});
const requests:AuthorizationRequest[]=[];
const allow:Authorizer=async request=>{requests.push(request);return {revision:'1'};};
const input=(override:Partial<InternalDraftInput>={}):InternalDraftInput=>({workspaceId:'w',modelId:'w',operationId:'op-1',expectedRevision:0,definition:model('auto-1'),...override});

test('commits one internal draft through the kernel saveModel command',async()=>{
  const memory=memoryStore(),writer=new InternalModelWriter(memory,allow),definition=model('auto-1');
  const result=await writer.saveInternalDraft(input({definition}));
  assert.deepEqual(result,{
    state:'committed',operationId:'op-1',modelId:'w',version:'auto-1',revision:1,digest:canonicalDigest(definition),expectedRevision:0,
    receipt:{kind:'saveModel',entityId:'w',revision:1},
  });
  assert.equal(memory.revisions('w','w','auto-1').length,1);
  assert.equal(memory.operations('w').length,1);
  assert.equal(memory.operations('w')[0]!.operationId,'op-1');
  assert.equal(memory.operations('w')[0]!.principalId,INTERNAL_MODEL_WRITER_PRINCIPAL);
  assert.ok(requests.some(request=>request.action==='model:write'&&request.resourceId==='w'),'the kernel command checks model:write');
});

test('reads the published active pointer without writing',async()=>{
  const memory=memoryStore(),writer=new InternalModelWriter(memory,allow),definition=model('22'),published=record(definition,22,'published');
  memory.seed('w',published,{modelId:'w',version:'22',digest:published.digest});
  assert.deepEqual(await writer.active({workspaceId:'w',modelId:'w'}),{modelId:'w',version:'22',revision:22,digest:published.digest});
  assert.equal(memory.operations('w').length,0,'active is a read');
  const empty=memoryStore(),none=new InternalModelWriter(empty,allow);
  assert.equal(await none.active({workspaceId:'w',modelId:'w'}),null);
});

test('reads back a committed saveModel operation for PostgreSQL recovery',async()=>{
  const memory=memoryStore(),writer=new InternalModelWriter(memory,allow),definition=model('auto-1');
  assert.equal((await writer.saveInternalDraft(input({definition}))).state,'committed');
  const committed=await writer.committedOperation({workspaceId:'w',operationId:'op-1',modelId:'w',principalId:INTERNAL_MODEL_WRITER_PRINCIPAL});
  assert.ok(committed);
  assert.equal(committed!.version,'auto-1');
  assert.equal(committed!.revision,1);
  assert.equal(committed!.digest,canonicalDigest(definition));
  assert.deepEqual(committed!.definition,definition);
  assert.deepEqual(committed!.receipt,{kind:'saveModel',entityId:'w',revision:1});
  assert.equal(await writer.committedOperation({workspaceId:'w',operationId:'absent',modelId:'w',principalId:INTERNAL_MODEL_WRITER_PRINCIPAL}),null);
  await assert.rejects(writer.committedOperation({workspaceId:'w',operationId:'op-1',modelId:'w',principalId:'alice'}),{code:'FORBIDDEN'});
});

test('replays the same operationId without a second revision and refuses a different payload',async()=>{
  const memory=memoryStore(),writer=new InternalModelWriter(memory,allow),definition=model('auto-1');
  const first=await writer.saveInternalDraft(input({definition}));
  assert.equal(first.state,'committed');
  const replay=await writer.saveInternalDraft(input({definition}));
  assert.deepEqual(replay,first);
  assert.equal(memory.revisions('w','w','auto-1').length,1,'replay does not append a kernel revision');
  assert.equal(memory.operations('w').length,1,'replay keeps one operation marker');
  const conflict=await writer.saveInternalDraft(input({definition:{...definition,objectTypes:[{id:'other',properties:[]}]}}));
  assert.equal(conflict.state,'conflict');
  if(conflict.state==='conflict')assert.equal(conflict.code,'OPERATION_CONFLICT');
  assert.equal(memory.revisions('w','w','auto-1').length,1,'a different payload under the same key writes nothing');
});

test('a stale expectedRevision conflicts and appends no revision',async()=>{
  const memory=memoryStore(),writer=new InternalModelWriter(memory,allow),definition=model('auto-1');
  assert.equal((await writer.saveInternalDraft(input({definition}))).state,'committed');
  const stale=await writer.saveInternalDraft(input({operationId:'op-stale',definition}));
  assert.equal(stale.state,'conflict');
  if(stale.state==='conflict'){assert.equal(stale.code,'REVISION_CONFLICT');assert.equal(stale.actualRevision,1);}
  assert.equal(memory.revisions('w','w','auto-1').length,1);
  assert.equal(memory.operations('w').length,1,'the conflicting operation leaves no marker');
});

test('rejects malformed envelopes and non-internal targets before the kernel write',async()=>{
  const memory=memoryStore(),writer=new InternalModelWriter(memory,allow);
  const cases:[unknown,string][]=[
    [input({definition:model('v1')}),'INTERNAL_DRAFT_REQUIRED'],
    [input({modelId:''}),'INVALID_IDENTIFIER'],
    [input({definition:{...model('auto-1'),modelId:'other'}}),'INVALID_DEFINITION'],
    [input({extra:true} as never),'UNKNOWN_FIELD'],
  ];
  for(const [value,code] of cases){
    const result=await writer.saveInternalDraft(value as InternalDraftInput);
    assert.equal(result.state,'rejected',JSON.stringify(value).slice(0,120));
    assert.equal(result.code,code);
  }
  assert.equal(memory.operations('w').length,0,'invalid inputs never reach the kernel command');
});

test('resolves the active published model when no internal draft exists',async()=>{
  const memory=memoryStore(),writer=new InternalModelWriter(memory,allow),definition=model('22'),active=record(definition,22,'published');
  memory.seed('w',active,{modelId:'w',version:'22',digest:active.digest});
  const head=await writer.head({workspaceId:'w',modelId:'w'});
  assert.equal(head.source,'active-published');
  assert.equal(head.version,'22');
  assert.equal(head.revision,22);
  assert.equal(head.digest,active.digest);
  assert.deepEqual(head.definition,definition);
});

test('prefers the unique internal draft head over the active published pointer',async()=>{
  const memory=memoryStore(),writer=new InternalModelWriter(memory,allow);
  const activeDefinition=model('22'),active=record(activeDefinition,22,'published');
  const draftDefinition=model('auto-1'),draft=record(draftDefinition,1,'draft');
  memory.seed('w',active,{modelId:'w',version:'22',digest:active.digest});
  memory.seed('w',draft);
  const head=await writer.head({workspaceId:'w',modelId:'w'});
  assert.equal(head.source,'internal-draft');
  assert.equal(head.version,'auto-1');
  assert.equal(head.revision,1);
  assert.equal(head.digest,draft.digest);
});

test('a promoted internal draft stays in history but no longer shadows the published head',async()=>{
  const memory=memoryStore(),writer=new InternalModelWriter(memory,allow);
  const activeDefinition=model('1.1'),active=record(activeDefinition,22,'published');
  const raw=model('auto-1');
  const promoted={...raw,sections:{...raw.sections,internalDraft:{status:'promoted',promotedVersion:'1.1'}}};
  memory.seed('w',active,{modelId:'w',version:'1.1',digest:active.digest});
  memory.seed('w',record(promoted,2,'draft'));
  const head=await writer.head({workspaceId:'w',modelId:'w'});
  assert.equal(head.source,'active-published');
  assert.equal(head.version,'1.1');
  assert.equal(head.revision,22);
  assert.equal(memory.revisions('w','w','auto-1').length,1,'the consumed draft is retained for audit');
});

test('refuses to guess between multiple internal drafts',async()=>{
  const memory=memoryStore(),writer=new InternalModelWriter(memory,allow);
  memory.seed('w',record(model('auto-1'),1,'draft'));
  memory.seed('w',record(model('auto-2'),1,'draft'));
  await assert.rejects(writer.head({workspaceId:'w',modelId:'w'}),{code:'INTERNAL_DRAFT_AMBIGUOUS'});
});

test('reports an explicit absence when there is neither a draft nor an active model',async()=>{
  const memory=memoryStore(),writer=new InternalModelWriter(memory,allow);
  await assert.rejects(writer.head({workspaceId:'w',modelId:'w'}),{code:'MODEL_HEAD_UNAVAILABLE'});
});

test('writes and reads a type draft whose modelId differs from the workspace',async()=>{
  const workspaceId='local-ontology',typeId='ot-x-0001',memory=memoryStore(),writer=new InternalModelWriter(memory,allow),definition=model('auto-kf-1',typeId,typeId);
  const result=await writer.saveInternalDraft({workspaceId,modelId:typeId,operationId:'op-type',expectedRevision:0,definition});
  assert.equal(result.state,'committed');
  assert.equal(result.modelId,typeId);
  assert.equal(memory.revisions(workspaceId,typeId,'auto-kf-1').length,1,'the draft is stored under the workspace, keyed by the type model');

  const head=await writer.head({workspaceId,modelId:typeId});
  assert.equal(head.source,'internal-draft');
  assert.equal(head.modelId,typeId);
  assert.equal(head.version,'auto-kf-1');
  assert.equal(head.revision,1);
  assert.deepEqual(head.definition,definition);

  const committed=await writer.committedOperation({workspaceId,operationId:'op-type',modelId:typeId,principalId:INTERNAL_MODEL_WRITER_PRINCIPAL});
  assert.ok(committed);
  assert.equal(committed!.version,'auto-kf-1');
  assert.equal(committed!.definition.modelId,typeId);
});

test('reads a type model active pointer whose modelId differs from the workspace',async()=>{
  const workspaceId='local-ontology',typeId='ot-x-0002',memory=memoryStore(),writer=new InternalModelWriter(memory,allow);
  const definition=model('1.1',typeId,typeId),published=record(definition,9,'published');
  memory.seed(workspaceId,published,{modelId:typeId,version:'1.1',digest:published.digest});
  assert.deepEqual(await writer.active({workspaceId,modelId:typeId}),{modelId:typeId,version:'1.1',revision:9,digest:published.digest});
  const head=await writer.head({workspaceId,modelId:typeId});
  assert.equal(head.source,'active-published');
  assert.equal(head.modelId,typeId);
  assert.equal(head.version,'1.1');
});

test('pages through a large kernel directory when resolving a type head',async()=>{
  const typeId='ot-x-0009',memory=memoryStore(),writer=new InternalModelWriter(memory,allow);
  const active=record(model('1.0',typeId,typeId),2,'published');
  memory.seed('w',active,{modelId:typeId,version:'1.0',digest:active.digest});
  for(let index=0;index<120;index++){
    const otherId=`ot-other-${String(index).padStart(4,'0')}`,definition=model('1.0',otherId,otherId);
    memory.seed('w',record(definition,1,'published'));
  }
  const head=await writer.head({workspaceId:'w',modelId:typeId});
  assert.equal(head.source,'active-published','the directory is read past the first 50-version page');
  assert.equal(head.modelId,typeId);
  assert.equal(head.version,'1.0');
});

test('the writer module has no PostgreSQL, outbox or publish dependency',async()=>{
  const source=await readFile(new URL('../src/ontology-kernel/internal-model-writer.ts',import.meta.url),'utf8');
  // Comments document the boundary; only executable source is checked for forbidden dependencies.
  const code=source.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/.*$/gm,'');
  for(const forbidden of ['OntologyRepository','model_sync_intents','flushModelSync','postgres','publishModel','activateModel'])
    assert.equal(code.includes(forbidden),false,`${forbidden} must not appear in the writer`);
  for(const required of ['OntologyKernelService','Neo4jKernelStore','operationId','expectedRevision'])
    assert.equal(code.includes(required),true,`${required} must remain part of the writer contract`);
});
