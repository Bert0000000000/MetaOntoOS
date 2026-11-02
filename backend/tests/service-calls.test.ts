import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import postgres from 'postgres';
import {createApp} from '../src/app.ts';
import {readConfig} from '../src/config.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import {DataRepository} from '../src/data/repository.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';

test('semantic and kernel calls leave durable evidence and other routes do not',async()=>{
  const config={...await readConfig(),workspaceId:`test-service-calls-${randomUUID()}`},scope=config.workspaceId;
  const shared=new SharedRepository(config),data=new DataRepository(config),ontology=new OntologyRepository(config);
  const admin=postgres(JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl,{max:1,onnotice:()=>{}});
  const app=await createApp(config),server=app.getHttpAdapter().getInstance();
  const headers={authorization:`Bearer ${config.apiToken}`};
  try{
    await shared.load();await ontology.load();
    assert.equal((await server.inject({method:'GET',url:'/api/data/semantic/status',headers})).statusCode,503,'no identity service in this fixture');
    assert.equal((await server.inject({method:'GET',url:'/api/ontology/kernel/models',headers})).statusCode,503);
    assert.equal((await server.inject({method:'GET',url:'/metrics',headers})).statusCode,200);
    let items:any[]=[];
    for(let attempt=0;attempt<20&&!items.length;attempt++){
      await new Promise(resolve=>setTimeout(resolve,100));
      items=(await data.serviceCalls({limit:10})).items;
    }
    assert.equal(items.length,2,'one row per semantic/kernel call, none for metrics');
    const byPath=new Map(items.map(item=>[item.path,item]));
    const semantic=byPath.get('/api/data/semantic/status'),kernel=byPath.get('/api/ontology/kernel/models');
    assert.ok(semantic&&kernel);
    assert.deepEqual({surface:semantic.surface,method:semantic.method,status:semantic.status,principalId:semantic.principalId},{surface:'semantic',method:'GET',status:503,principalId:config.operatorId});
    assert.equal(kernel.surface,'kernel');assert.ok(semantic.durationMs>=0);assert.equal(semantic.operationId,null);
    assert.ok(!items.some(item=>item.path==='/metrics'));
    assert.throws(()=>data.serviceCalls({limit:101}),{status:422});
  }finally{
    await app.close();await shared.close();await data.close();await ontology.close();
    await admin.begin(async tx=>{
      await tx`delete from metaontoos_data.service_calls where workspace_id=${scope}`;
      await tx`delete from metaontoos_ontology.draft_history where workspace_id=${scope}`;
      await tx`delete from metaontoos_ontology.model_history where workspace_id=${scope}`;
      await tx`delete from metaontoos_ontology.objects where workspace_id=${scope}`;
      await tx`delete from metaontoos_shared.secrets where workspace_id=${scope}`;
      await tx`delete from metaontoos_shared.history where workspace_id=${scope}`;
      await tx`delete from metaontoos_ontology.workspaces where id=${scope}`;
      await tx`delete from metaontoos_shared.workspaces where id=${scope}`;
    });
    await admin.end();
  }
});
