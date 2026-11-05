import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { readConfig } from '../src/config.ts';
import { OntologyRepository } from '../src/ontology/repository.ts';
import { emptyModel, type ObjectCreationDraft } from '../src/ontology/domain.ts';
const config={...await readConfig(),legacyModeling:{mode:'writable' as const}},adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
const admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}});
const counts=async()=> {
  const core=(await admin`SELECT (SELECT count(*) FROM metaontoos_ontology.workspaces) as workspaces,(SELECT count(*) FROM metaontoos_ontology.drafts) as drafts,(SELECT count(*) FROM metaontoos_ontology.objects) as objects`)[0];
  const existing=(await admin`SELECT to_regclass('auth.users') as auth_users,to_regclass('storage.objects') as storage_objects`)[0];
  // Local Supabase checks preserve these inventories; disposable CI PostgreSQL has neither service schema.
  return {...core,
    auth_users:existing.auth_users?(await admin`SELECT count(*) as count FROM auth.users`)[0].count:null,
    storage_objects:existing.storage_objects?(await admin`SELECT count(*) as count FROM storage.objects`)[0].count:null};
};
test('real PostgreSQL persistence, CAS, transactions, immutable history and RLS',async t=>{
  const before=await counts(),scope=`test-ontology-${randomUUID()}`,otherScope=`test-ontology-${randomUUID()}`;
  const repo=new OntologyRepository({...config,workspaceId:scope}),other=new OntologyRepository({...config,workspaceId:otherScope});
  const ready=async(key:string)=>{
    let d: ObjectCreationDraft=await repo.createDraft();
    for(const step of [2,3,4]) d=await repo.saveDraft(d.id,{data:{...d.data,name:'设备',key},revision:d.revision,step});
    return d;
  };
  try {
    await t.test('initial state is empty and partial save reads back after repository restart',async()=>{
      assert.deepEqual((await repo.load()).model,emptyModel());
      const d=await repo.createDraft(); const saved=await repo.saveDraft(d.id,{data:{...d.data,name:'未完成'},revision:0});
      const fresh=new OntologyRepository({...config,workspaceId:scope});
      try{assert.deepEqual((await fresh.listDrafts()).find(x=>x.id===d.id),saved);}finally{await fresh.close();}
      assert.equal((await repo.load()).revision,0);
      await assert.rejects(repo.importModel(emptyModel(),0),/首次|空/);
    });
    await t.test('two concurrent saves at one revision have exactly one winner and stable object id',async()=>{
      const d=await repo.createDraft();
      const results=await Promise.allSettled(['甲','乙'].map(name=>repo.saveDraft(d.id,{data:{...d.data,name},revision:0})));
      assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
      const loser=results.find(x=>x.status==='rejected') as PromiseRejectedResult; assert.equal(loser.reason.status,409);
      const latest=(await repo.listDrafts()).find(x=>x.id===d.id)!;
      await assert.rejects(repo.saveDraft(d.id,{data:{...latest.data,id:'spoofed'},revision:1}),/标识/);
    });
    await t.test('remove/restore use their own CAS and completed drafts cannot restore',async()=>{
      let d=await repo.createDraft();d=await repo.removeDraft(d.id,0);
      await assert.rejects(repo.restoreDraft(d.id,0),/修订/);
      const restored=await repo.restoreDraft(d.id,1);assert.deepEqual(restored.data,d.data);
    });
    await t.test('late history insert failure rolls back object, model and draft together',async()=>{
      const d=await ready('rollback_equipment');const beforeModel=await repo.load();
      await admin`INSERT INTO metaontoos_ontology.model_history(workspace_id,revision,snapshot) VALUES(${scope},${beforeModel.revision+1},'{}')`;
      try { await assert.rejects(repo.completeDraft(d.id,d.revision)); }
      finally { await admin`DELETE FROM metaontoos_ontology.model_history WHERE workspace_id=${scope} AND revision=${beforeModel.revision+1}`; }
      assert.deepEqual(await repo.load(),beforeModel);
      assert.deepEqual((await repo.listDrafts()).find(x=>x.id===d.id),d);
      assert.equal((await admin`SELECT id FROM metaontoos_ontology.objects WHERE workspace_id=${scope}`).length,0);
    });
    await t.test('concurrent and repeated completion commits one object, model revision and stable result',async()=>{
      const d=await ready('equipment'),revision=(await repo.load()).revision;
      const [first,repeat]=await Promise.all([repo.completeDraft(d.id,d.revision),repo.completeDraft(d.id,d.revision)]);
      assert.deepEqual(repeat,first);assert.equal(first.snapshot.revision,revision+1);assert.equal(first.draft.status,'completed');
      assert.deepEqual(await repo.completeDraft(d.id,first.draft.revision),first);
      assert.equal((await repo.load()).model.working.objects.filter(x=>x.id===d.data.id).length,1);
      await assert.rejects(repo.restoreDraft(d.id,first.draft.revision),/状态/);
      const mirrored=await admin`SELECT definition FROM metaontoos_ontology.objects WHERE workspace_id=${scope}`;
      assert.deepEqual(mirrored.map(x=>x.definition),(await repo.load()).model.working.objects);
    });
    await t.test('same business key cannot complete two drafts and input survives rejection',async()=>{
      const a=await ready('competing'),b=await ready('competing');
      const results=await Promise.allSettled([repo.completeDraft(a.id,a.revision),repo.completeDraft(b.id,b.revision)]);
      assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
      assert.equal((await repo.load()).model.working.objects.filter(x=>x.key==='competing').length,1);
      const drafts=await repo.listDrafts();assert.equal(drafts.filter(x=>[a.id,b.id].includes(x.id)&&x.status==='draft').length,1);
    });
    await t.test('model CAS rejects stale revisions; histories are immutable and RLS denies cross workspace',async()=>{
      const snapshot=await repo.load(),next=structuredClone(snapshot.model); next.note='full schema2 custom field';
      const outcomes=await Promise.allSettled([repo.saveModel(next,snapshot.revision),repo.saveModel(next,snapshot.revision)]);
      assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,1);assert.equal((await repo.load()).model.note,next.note);
      await other.load();assert.equal((await other.listDrafts()).length,0);
      const restricted=postgres(config.databaseUrl,{max:1});
      try {
        assert.equal((await restricted`SELECT * FROM metaontoos_ontology.workspaces`).length,0);
        await restricted.begin(async tx=>{
          await tx`SELECT set_config('metaontoos.workspace_id',${otherScope},true),set_config('metaontoos.operator_id',${config.operatorId},true)`;
          assert.equal((await tx`SELECT * FROM metaontoos_ontology.drafts WHERE workspace_id=${scope}`).length,0);
        });
        await assert.rejects(restricted.begin(async tx=>{
          await tx`SELECT set_config('metaontoos.workspace_id',${otherScope},true),set_config('metaontoos.operator_id',${config.operatorId},true)`;
          await tx`INSERT INTO metaontoos_ontology.drafts(workspace_id,id,revision,payload) VALUES(${scope},'forbidden',0,'{}')`;
        }),e=>(e as {code:string}).code==='42501');
        const wrongOperator=new OntologyRepository({...config,workspaceId:scope,operatorId:'unauthorized-operator'});
        try{await assert.rejects(wrongOperator.load(),e=>(e as {status:number}).status===403);}finally{await wrongOperator.close();}
        await assert.rejects(restricted`UPDATE metaontoos_ontology.model_history SET snapshot='{}' WHERE workspace_id=${scope}`,e=>(e as {code:string}).code==='42501');
        await assert.rejects(restricted`DELETE FROM metaontoos_ontology.draft_history WHERE workspace_id=${scope}`,e=>(e as {code:string}).code==='42501');
      } finally {await restricted.end();}
    });
    await t.test('one initial import preserves full schema2 history and pins a published semantic without changing it',async()=>{
      const model=emptyModel();model.semantics.items=[{id:'s',versions:[{version:'1.0',snapshot:{kind:'term',name:'设备',extra:{source:'explicit import'}}}]}];
      model.releases=[{version:'1.0',snapshot:structuredClone(model.working),note:'immutable release'}];model.customMetadata={keep:true};
      const imported=await other.importModel(model,0);assert.equal(imported.model.releases[0]!.publication,'imported');
      assert.deepEqual(imported.model.releases[0]!.importProvenance && (imported.model.releases[0]!.importProvenance as any).originalRecord,model.releases[0]);
      assert.deepEqual(imported.model,{...model,releases:imported.model.releases});
      await assert.rejects(other.importModel(model,1),/首次/);
      let d=await other.createDraft();
      for(const step of [2,3,4]) d=await other.saveDraft(d.id,{data:{...d.data,name:'语义设备',key:'semantic_equipment',semanticRefs:[{semanticId:'s',version:'1.0'}]},revision:d.revision,step});
      const done=await other.completeDraft(d.id,d.revision);
      assert.deepEqual(done.snapshot.model.semantics,model.semantics);assert.deepEqual(done.snapshot.model.releases,imported.model.releases);
      assert.deepEqual(done.snapshot.model.working.objects[0]!.semanticRefs,[{semanticId:'s',version:'1.0'}]);
      const altered=structuredClone(done.snapshot.model);altered.releases[0]!.note='changed';
      await assert.rejects(other.saveModel(altered,done.snapshot.revision),/发布历史/);
      assert.deepEqual(await other.load(),done.snapshot);
    });
  } finally {
    await repo.close();await other.close();
    for(const id of [scope,otherScope]) await admin.begin(async tx=>{
      await tx`DELETE FROM metaontoos_ontology.draft_history WHERE workspace_id=${id}`;await tx`DELETE FROM metaontoos_ontology.model_history WHERE workspace_id=${id}`;
      await tx`DELETE FROM metaontoos_ontology.objects WHERE workspace_id=${id}`;await tx`DELETE FROM metaontoos_ontology.drafts WHERE workspace_id=${id}`;await tx`DELETE FROM metaontoos_ontology.workspaces WHERE id=${id}`;
    });
    assert.deepEqual(await counts(),before);await admin.end();
  }
});
