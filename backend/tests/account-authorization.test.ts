import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {assertSharedAccess} from '../src/shared/domain.ts';
import type {SharedState} from '../../frontend/packages/workbench/src/contracts/shared.ts';
import {sql} from 'drizzle-orm';

test('authenticated actors share the fixed database owner but permissions and audit use the actual person',async()=>{
  const config={...await readConfig(),legacyModeling:{mode:'writable' as const},workspaceId:'test-account-permissions-'+randomUUID()};
  const shared=new SharedRepository(config);
  const ontology=new OntologyRepository(config,async(tx,action,scope)=>{
    const rows=await tx.execute(sql`select state from metaontoos_shared.workspaces where id=${config.workspaceId} for share`) as unknown as {state:SharedState}[];
    assertSharedAccess(rows[0]!.state,scope.principalId??scope.operatorId,'ontology',action);
  });
  try {
    let state=(await shared.load()).state;
    async function command(action:string,payload:Record<string,unknown>){state=(await shared.command({revision:state.revision,action,payload})).state;}
    await command('role-save',{id:'reader-role',name:'Reader',grants:[{resourceId:'ontology',actions:['read'],effect:'allow',recordScope:'all',hiddenFields:[]},{resourceId:'shared',actions:['read'],effect:'allow',recordScope:'all',hiddenFields:[]}]});
    await command('role-publish',{id:'reader-role'});
    await command('member-save',{id:'reader',name:'Reader',kind:'human',email:'reader@example.test',roleIds:['reader-role'],delegateId:''});
    await command('member-save',{id:'second-admin',name:'Second admin',kind:'human',email:'second@example.test',roleIds:['administrator'],delegateId:''});
    const reader={principalId:'reader',createdAt:new Date().toISOString()},admin={principalId:'second-admin',createdAt:new Date().toISOString()};
    assert.equal((await shared.forActor(reader).load()).canManage,false);
    assert.equal((await shared.forActor(admin).load()).operatorId,'second-admin');
    assert.equal((await ontology.forActor(reader).load()).model.working.objects.length,0);
    await assert.rejects(ontology.forActor(reader).createDraft(),error=>(error as {status:number}).status===403);
    await assert.rejects(shared.forActor(reader).command({revision:state.revision,action:'settings-publish',payload:{}}),error=>(error as {status:number}).status===403);
    state=(await shared.forActor(admin).command({revision:state.revision,action:'settings-publish',payload:{}})).state;
    assert.equal((await shared.history())[0]!.actorId,'second-admin');
    await assert.rejects(shared.forActor({...reader,createdAt:new Date(Date.now()-121*60000).toISOString()}).load(),error=>(error as {status:number}).status===401);
    await command('member-status',{id:'reader',status:'disabled'});
    await assert.rejects(ontology.forActor(reader).load(),error=>(error as {status:number}).status===403);
    // A different concurrent actor never changes the root repository's identity.
    assert.equal((await shared.load()).operatorId,config.operatorId);
  } finally {
    await Promise.all([shared.close(),ontology.close()]);
    const admin=postgres(JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl,{max:1});
    try{await admin.begin(async tx=>{
      for(const table of ['metaontoos_ontology.draft_history','metaontoos_ontology.model_history','metaontoos_ontology.objects','metaontoos_ontology.drafts','metaontoos_shared.history','metaontoos_shared.secrets'])await tx`delete from ${tx(table)} where workspace_id=${config.workspaceId}`;
      await tx`delete from metaontoos_ontology.workspaces where id=${config.workspaceId}`;
      await tx`delete from metaontoos_shared.workspaces where id=${config.workspaceId}`;
    });}finally{await admin.end();}
  }
});
