import test from 'node:test';
import assert from 'node:assert/strict';
import {AiServiceError} from '../src/services/http-ai-service.ts';
import {newMethodEdit,methodEditFromResource,methodEditInput} from '../src/features/ai/editor-model.ts';
import {newModelEdit,modelEditFromResource,modelEditInput} from '../src/features/ai/model-editor-model.ts';
import {methodEditStore} from '../src/features/ai/edit-session.ts';
const definitions={
 method:{empty:newMethodEdit,fromResource:methodEditFromResource,input:methodEditInput,acceptEdit:edit=>'goal' in edit,acceptResource:record=>record.kind==='method'},
 model:{empty:newModelEdit,fromResource:modelEditFromResource,input:modelEditInput,acceptEdit:edit=>'modelId' in edit,acceptResource:record=>record.kind==='model'}
};
function setup(kind){
 const definition=definitions[kind],edit=kind==='model'?{...definition.empty(),key:'model',name:'原输入',credentialRef:'provider'}:{...definition.empty(),key:'method',name:'原输入',goal:'保留目标',situations:['核对'],assumptions:['来源']};
 const records=new Map();let writes=0,failRead=false,gate=null;
 const service={async get(id){if(failRead)throw Error('readback unavailable');const record=records.get(id);if(!record)throw Error('missing');return structuredClone(record);},async create(input){writes++;if(gate)await gate;const record={id:'78c6791a-8436-45ca-8043-3f177a34af20',key:input.key,kind:input.kind,name:input.name,revision:0,draft:structuredClone(input.config),status:'active',publishedVersion:null};records.set(record.id,record);return structuredClone(record);},async save(id,input){writes++;if(gate)await gate;const before=records.get(id);if(before.revision!==input.revision)throw new AiServiceError('revision conflict',409);const record={...before,name:input.name,draft:structuredClone(input.config),revision:before.revision+1};records.set(id,record);return structuredClone(record);}};
 return {kind,...definition,edit,service,records,get writes(){return writes;},set failRead(value){failRead=value;},set gate(value){gate=value;}};
}
async function controller(fixture,options={}){
 const {createEditorPersistence}=await import('../src/features/ai/editor-persistence.ts');
 return createEditorPersistence({...fixture,resource:null,retained:null,onSaved:()=>{},...options});
}
for(const kind of ['method','model']){
 test(`${kind} shared persistence retains a committed create after readback failure and joins the receipt on remount`,async()=>{
  const f=setup(kind),first=await controller(f);first.setEdit(f.edit);f.failRead=true;await first.submit();assert.equal(first.snapshot().committed.kind,kind);assert.match(first.snapshot().error,/readback/);assert.equal(f.records.size,1);assert.equal(f.writes,1);first.deactivate();
  let saved;const resumed=await controller(f,{retained:methodEditStore.get(f.service),onSaved:value=>saved=value});f.failRead=false;await resumed.submit();assert.equal(f.writes,1);assert.equal(saved.kind,kind);assert.equal(saved.name,'原输入');assert.equal(resumed.snapshot().edit.name,'原输入');
 });
 test(`${kind} shared persistence keeps original CAS through 409, compares latest and adopts revision only explicitly`,async()=>{
  const f=setup(kind),record=await f.service.create(f.input(f.edit));f.records.set(record.id,{...record,name:'其他人更新',revision:1});const edit=await controller(f,{resource:record});edit.setEdit(old=>({...old,name:'保留我的输入'}));await edit.submit();assert.equal(edit.snapshot().conflicted,true);assert.equal(edit.snapshot().edit.revision,0);assert.equal(f.records.get(record.id).name,'其他人更新');
  await edit.compare();assert.equal(edit.snapshot().latest.revision,1);assert.equal(edit.snapshot().edit.name,'保留我的输入');assert.equal(edit.snapshot().edit.revision,0);edit.adoptLatest();assert.equal(edit.snapshot().edit.revision,1);assert.equal(edit.snapshot().edit.name,'保留我的输入');await edit.submit();assert.equal(f.records.get(record.id).revision,2);assert.equal(f.records.get(record.id).name,'保留我的输入');
 });
 test(`${kind} shared persistence ignores late abandoned mounts while a new mount joins the same pending create`,async()=>{
  const f=setup(kind);let release,oldReadback=false,saved;f.gate=new Promise(resolve=>release=resolve);const old=await controller(f,{onSaved:()=>oldReadback=true});old.setEdit(f.edit);const pending=old.submit();await Promise.resolve();old.deactivate();const next=await controller(f,{retained:methodEditStore.get(f.service),onSaved:value=>saved=value}),resumed=next.submit();await Promise.resolve();release();await Promise.all([pending,resumed]);assert.equal(f.writes,1);assert.equal(oldReadback,false);assert.equal(saved.kind,kind);assert.equal(next.snapshot().committed.id,saved.id);assert.equal(next.snapshot().edit.key,kind);
 });
 test(`${kind} persistence fixes the submitted input before its scheduled write and keeps later edits separate`,async()=>{
  const f=setup(kind),editor=await controller(f);editor.setEdit(f.edit);const pending=editor.submit();editor.setEdit(old=>({...old,name:'提交之后的输入'}));await pending;assert.equal([...f.records.values()][0].name,'原输入');assert.equal(editor.snapshot().edit.name,'提交之后的输入');
 });
}
test('a failed kind transition retries an empty model query without carrying the successful method search',async()=>{
 const catalogue=await import('../src/features/ai/catalog-model.ts');assert.equal(typeof catalogue.catalogSearchForKind,'function');
 let applied={kind:'method',search:'method-only'},fail=true;const queries=[],service={list:async(_signal,query)=>{queries.push(query);if(fail)throw Error('offline');return {resources:[],nextCursor:null};}},commit=(_page,search)=>{applied={kind:'model',search};};
 await assert.rejects(catalogue.refreshCatalogSearch(service,'',commit,undefined,'model'),/offline/);fail=false;await catalogue.refreshCatalogSearch(service,catalogue.catalogSearchForKind(applied,'model'),commit,undefined,'model');assert.deepEqual(queries,[{search:'',kind:'model'},{search:'',kind:'model'}]);assert.deepEqual(applied,{kind:'model',search:''});
});
