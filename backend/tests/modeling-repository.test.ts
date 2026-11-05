import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID,createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import postgres from 'postgres';
import { readConfig } from '../src/config.ts';
import { OntologyRepository } from '../src/ontology/repository.ts';
import { createApp } from '../src/app.ts';
import { emptyModel } from '../src/ontology/domain.ts';
import { SharedRepository } from '../src/shared/repository.ts';
import { assertSharedAccess } from '../src/shared/domain.ts';
import { sql } from 'drizzle-orm';
const config={...await readConfig(),legacyModeling:{mode:'writable' as const}},adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
test('real modeling API/DB: source copies, commands, CAS, immutable releases, restart readback and preservation',async()=>{
  const admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}}),scope=`test-modeling-${randomUUID()}`;
  const inventory=async()=>{
    const tables=['workspaces','objects','drafts','model_history','draft_history'],result:Record<string,unknown>={};
    for(const table of tables) result[table]=(await admin.unsafe(`SELECT count(*) AS n FROM metaontoos_ontology.${table}`))[0].n;
    for(const table of ['workspaces','history','secrets']) result['shared.'+table]=(await admin.unsafe(`SELECT count(*) AS n FROM metaontoos_shared.${table}`))[0].n;
    for(const table of ['auth.users','storage.objects']) {const [exists]=await admin`SELECT to_regclass(${table}) as name`;result[table]=exists!.name?(await admin.unsafe(`SELECT count(*) AS n FROM ${table}`))[0].n:null;}
    const normal=await admin`SELECT snapshot FROM metaontoos_ontology.workspaces WHERE id='local-ontology'`;result.normalHash=createHash('sha256').update(JSON.stringify(normal)).digest('hex');
    result.sharedHash=createHash('sha256').update(JSON.stringify(await admin`SELECT state FROM metaontoos_shared.workspaces WHERE id='local-ontology'`)).digest('hex');return result;
  };
  const before=await inventory(),local={...config,workspaceId:scope},repo=new OntologyRepository(local),app=await createApp(local),server=app.getHttpAdapter().getInstance();
  const request=(path:string,payload:any,authorized=true)=>server.inject({method:'POST',url:`/api/ontology/modeling/${path}`,payload,headers:authorized?{authorization:`Bearer ${config.apiToken}`,'x-workspace-id':'local-ontology'}:{}});
  const service={command:(command:any,revision:number)=>(repo as any).command(command,revision),check:(target:any)=>(repo as any).check(target)};
  /** Phase 4 removed `POST /modeling/preview`; the same repository read keeps its old observable shape for this fixture. */
  const previewCall=async(request:any,authorized=true)=>{if(!authorized)return{statusCode:401,body:'',json:()=>({code:'UNAUTHORIZED'})};try{const value=await (repo as any).preview(request.request);return{statusCode:200,body:JSON.stringify(value),json:()=>value};}catch(error){const e=error as any;return{statusCode:e.status??500,body:'',json:()=>({code:e.code??'ERROR'})};}};
  try{
    assert.equal((await request('check',{target:{kind:'model'}},false)).statusCode,401);
    const response=await request('check',{target:{kind:'model'}});assert.equal(response.statusCode,200);
    const fixture=emptyModel();fixture.custom={preserved:true};
    const object={id:'o',name:'设备',key:'equipment',parentId:'',description:'',identifier:'统一标识',lifecycle:['active'],semanticRefs:[],properties:[{id:'p',name:'数量',key:'quantity',type:'number',origin:'source',required:true,description:''}]};fixture.working.objects.push(object,{...structuredClone(object),id:'other',name:'其他对象',key:'other',properties:[]});
    fixture.sources=[{id:'source',name:'隔离数据库测试副本',status:'available',updatedAt:'2026-10-15T00:00:00Z',entities:[{id:'equipment',keyField:'id',fields:['id','quantity'],records:[{id:'zero',quantity:0},{id:'false',quantity:false},{id:'null',quantity:null}]}]}];
    fixture.releases=[{version:'browser-forged',snapshot:structuredClone(fixture.working),publishedAt:'1900-01-01T00:00:00Z',publication:'formal',simulated:false,custom:{keep:true}}];
    const imported=await server.inject({method:'POST',url:'/api/ontology/import',headers:{authorization:`Bearer ${config.apiToken}`},payload:{model:fixture,revision:0}});assert.equal(imported.statusCode,200);
    let saved=imported.json();
    assert.equal(saved.model.releases[0].publication,'imported');assert.deepEqual(saved.model.releases[0].importProvenance.originalRecord,fixture.releases[0]);
    assert.equal(saved.model.releases[0].importProvenance.kind,'browser-import');assert.ok(Date.parse(saved.model.releases[0].importProvenance.importedAt)>Date.parse('2026-01-01'));
    for(const input of [{objectId:'o'},{objectId:'o',version:'browser-forged'}]) assert.equal((await previewCall({request:input})).json().status,'unpublished');
    const importedReview=(await request('check',{target:{kind:'restore',version:'browser-forged'}})).json();assert.equal(importedReview.canPublish,false);
    assert.equal((await request('command',{command:{type:'restore-release',version:'browser-forged',reviewToken:importedReview.reviewToken},revision:saved.revision})).statusCode,422);
    assert.deepEqual(await repo.load(),saved);
    const definitions=[
      ['relations',{id:'rel',name:'关系',from:'o',to:'o',direction:'directed',cardinality:'many',condition:'含义'}],
      ['actions',{id:'a',name:'动作',objectId:'o',parameters:[{name:'quantity',type:'number',required:true,propertyId:'p'}],providerId:'source',failureMeaning:'失败',unknownMeaning:'未知',compensationMeaning:'人工核对'}],
      ['flows',{id:'f',name:'流程',objectId:'o',steps:[{id:'one',name:'动作',kind:'action',actionId:'a',nextIds:[]}]}],
      ['bindings',{id:'b',name:'绑定',objectId:'o',sourceId:'source',sourceEntity:'equipment',sourceKey:'id',mappings:[{propertyId:'p',sourceField:'quantity'}]}],
      ['rules',{id:'r',name:'业务规则',objectId:'o',propertyIds:['p'],expression:'quantity >= 0',priority:1}],
      ['identityRules',{id:'i',name:'识别',objectId:'o',keys:['p'],matchPolicy:'逐项核对'}],
      ['valueRules',{id:'v',name:'取值',objectId:'o',propertyId:'p',authoritativeSourceId:'source',prioritySources:['source'],condition:'明确条件'}],
    ] as const;
    for(const [collection,definition] of definitions) saved=await service.command({type:'save-definition',collection,definition:{...definition,customExtension:{preserved:true}}},saved.revision);
    const fresh=new OntologyRepository(local);try{assert.deepEqual((await fresh.load()).model,saved.model);}finally{await fresh.close();}
    // A failure after mirror/workspace updates must roll back the entire command transaction.
    await admin`INSERT INTO metaontoos_ontology.model_history(workspace_id,revision,snapshot) VALUES(${scope},${saved.revision+1},'{}')`;
    try{await assert.rejects(service.command({type:'save-definition',collection:'objects',definition:{...saved.model.working.objects[0],description:'must rollback'}},saved.revision));}
    finally{await admin`DELETE FROM metaontoos_ontology.model_history WHERE workspace_id=${scope} AND revision=${saved.revision+1}`;}
    assert.deepEqual(await repo.load(),saved);
    const contenders=await Promise.allSettled(['A','B'].map(description=>service.command({type:'save-definition',collection:'objects',definition:{...saved.model.working.objects[0],description}},saved.revision)));
    assert.equal(contenders.filter(r=>r.status==='fulfilled').length,1);assert.equal((contenders.find(r=>r.status==='rejected') as PromiseRejectedResult).reason.status,409);saved=await repo.load();
    await assert.rejects(service.command({type:'delete-definition',collection:'actions',id:'a'},saved.revision),/依赖/);
    await assert.rejects(service.command({type:'delete-definition',collection:'bindings',id:'b'},saved.revision),/依赖/);
    const stale=saved.revision-1;await assert.rejects(service.command({type:'delete-definition',collection:'rules',id:'r'},stale),/修订|核对/);
    const semantic={name:'设备',key:'equipment',kind:'concept',definition:'设备含义',scope:'测试',source:{title:'依据',version:'1',location:'节',excerpt:'定义',available:true},settings:{},changeNote:'首次'};
    saved=await service.command({type:'save-semantic',id:'s',objectId:'o',draft:semantic},saved.revision);let review=await service.check({kind:'object',objectId:'o'});
    assert.equal((await request('command',{command:{type:'publish-semantic',id:'s',version:'1.0',scope:'未核对范围',changeNote:'首次',reviewToken:review.reviewToken,acknowledgeBreaking:true},revision:saved.revision})).statusCode,422);
    saved=await service.command({type:'save-definition',collection:'objects',definition:{...saved.model.working.objects[0],description:'新修订'}},saved.revision);
    await assert.rejects(service.command({type:'publish-object',objectId:'o',version:'1.0',scope:'测试',changeNote:'首次',reviewToken:review.reviewToken},saved.revision),/修订|核对/);
    review=await service.check({kind:'object',objectId:'o'});
    await assert.rejects(service.command({type:'publish-object',objectId:'other',version:'1.0',scope:'测试',changeNote:'首次',reviewToken:review.reviewToken},saved.revision),/核对/);
    // Freeze + release + object mirrors are one transaction, including late SQL failure.
    await admin`INSERT INTO metaontoos_ontology.model_history(workspace_id,revision,snapshot) VALUES(${scope},${saved.revision+1},'{}')`;
    try{await assert.rejects(service.command({type:'publish-object',objectId:'o',version:'1.0',scope:'测试',changeNote:'首次',reviewToken:review.reviewToken},saved.revision));}
    finally{await admin`DELETE FROM metaontoos_ontology.model_history WHERE workspace_id=${scope} AND revision=${saved.revision+1}`;}
    assert.deepEqual(await repo.load(),saved);assert.equal(saved.model.semantics.items[0].versions.length,0);
    saved=await service.command({type:'publish-object',objectId:'o',version:'1.0',scope:'测试',changeNote:'首次',reviewToken:review.reviewToken},saved.revision);
    const aFirst=structuredClone(saved.model.releases.find((release:any)=>release.objectId==='o'&&release.version==='1.0'));
    assert.equal((await previewCall({request:{objectId:'other'}})).json().status,'unpublished');
    assert.equal((await previewCall({request:{objectId:'other',version:'1.0'}})).json().status,'unpublished');
    assert.equal(saved.model.semantics.items[0].versions[0].version,'ontology:o:1.0');assert.equal(saved.model.semantics.items[0].versions[0].objectId,'o');
    saved=await service.command({type:'save-definition',collection:'objects',definition:{...saved.model.working.objects[0],semanticRefs:[{semanticId:'s',version:'ontology:o:1.0',customPin:{keep:true}}]}},saved.revision);
    saved=await service.command({type:'save-definition',collection:'objects',definition:{...saved.model.working.objects[0],semanticRefs:[{semanticId:'s',version:'ontology:o:1.0'}]}},saved.revision);
    assert.deepEqual(saved.model.working.objects[0].semanticRefs[0].customPin,{keep:true});
    const metric={...semantic,kind:'metric',settings:{inputConcepts:[{semanticId:'s',version:'ontology:o:1.0',customPin:{keep:true}}]}};
    saved=await service.command({type:'save-semantic',id:'metric',draft:metric},saved.revision);
    saved=await service.command({type:'save-semantic',id:'metric',draft:{...metric,settings:{inputConcepts:[{semanticId:'s',version:'ontology:o:1.0'}]}}},saved.revision);
    assert.deepEqual((saved.model.semantics.items.find((i:any)=>i.id==='metric').draft.settings.inputConcepts[0]).customPin,{keep:true});
    const previousRef=structuredClone(saved.model.working.objects[0]!.semanticRefs[0]!);
    saved=await service.command({type:'save-semantic',id:'s',objectId:'o',draft:{...semantic,definition:'新含义'}},saved.revision);review=await service.check({kind:'object',objectId:'o'});
    assert.equal((await previewCall({request:{objectId:'o'}})).json().modelVersion,'1.0');assert.deepEqual(saved.model.releases.find((release:any)=>release.objectId==='o'&&release.version==='1.0'),aFirst);
    saved=await service.command({type:'publish-object',objectId:'o',version:'2.0',scope:'测试',changeNote:'升级',reviewToken:review.reviewToken,acknowledgeBreaking:true},saved.revision);assert.equal(previousRef.version,'ontology:o:1.0');assert.equal(saved.model.working.objects[0]!.semanticRefs[0]!.version,'ontology:o:2.0');
    saved=await service.command({type:'save-semantic',id:'s',objectId:'other',draft:{...semantic,definition:'其他对象引用同一草稿'}},saved.revision);
    review=await service.check({kind:'object',objectId:'other'});saved=await service.command({type:'publish-object',objectId:'other',version:'1.0',scope:'测试',changeNote:'其他对象首次',reviewToken:review.reviewToken},saved.revision);
    assert.equal((await previewCall({request:{objectId:'o'}})).json().modelVersion,'2.0');assert.deepEqual(saved.model.releases.find((release:any)=>release.objectId==='o'&&release.version==='1.0'),aFirst);
    const preview=(await previewCall({request:{objectId:'o'}})).json();assert.equal(preview.modelVersion,'2.0');assert.deepEqual(preview.sources[0].rows.map((r:any)=>r.values.p),[0,false,null]);assert.equal(preview.sources[0].status,'available');
    const bad=structuredClone(saved.model);bad.releases.find((release:any)=>release.objectId==='o').snapshot.objects=[];await assert.rejects(repo.saveModel(bad,saved.revision),/发布历史/);
    saved=await service.command({type:'save-definition',collection:'objects',definition:{...saved.model.working.objects[0],description:'新草稿'}},saved.revision);
    const other=structuredClone(saved.model.working.objects.find((entry:any)=>entry.id==='other'));
    review=await service.check({kind:'restore-object',objectId:'o',version:'1.0'});saved=await service.command({type:'restore-object-release',objectId:'o',version:'1.0',reviewToken:review.reviewToken,acknowledgeBreaking:true},saved.revision);assert.equal(saved.model.working.objects.find((entry:any)=>entry.id==='o').description,'新修订');assert.deepEqual(saved.model.working.objects.find((entry:any)=>entry.id==='other'),other);
    const restored=structuredClone(saved.model);review=await service.check({kind:'restore-object',objectId:'o',version:'1.0'});saved=await service.command({type:'restore-object-release',objectId:'o',version:'1.0',reviewToken:review.reviewToken,acknowledgeBreaking:true},saved.revision);assert.deepEqual(saved.model,restored);
    saved=await service.command({type:'set-semantic-deprecated',id:'s',deprecated:true},saved.revision);
    assert.equal((await request('command',{command:{type:'save-semantic',id:'new-metric',draft:metric},revision:saved.revision})).statusCode,422);
    const newDependency=structuredClone(saved.model);newDependency.semantics.items.push({id:'new-metric',versions:[],draft:metric});
    const put=await server.inject({method:'PUT',url:'/api/ontology/model',headers:{authorization:`Bearer ${config.apiToken}`},payload:{model:newDependency,revision:saved.revision}});assert.equal(put.statusCode,422);
    for(const fields of [{authoritativeSourceId:42,prioritySources:[]},{authoritativeSourceId:'source'},{authoritativeSourceId:'',prioritySources:[]}]) {
      assert.equal((await request('command',{command:{type:'save-definition',collection:'valueRules',definition:{id:'invalid-v',name:'无效取值',objectId:'o',propertyId:'p',...fields}},revision:saved.revision})).statusCode,422);
    }
    assert.deepEqual(await repo.load(),saved);
    assert.equal((await request('command',{command:{type:'publish-model',version:'forbidden',scope:'测试',changeNote:'拒绝整体发布',reviewToken:review.reviewToken},revision:saved.revision})).statusCode,422);
    saved=await service.command({type:'set-semantic-deprecated',id:'s',deprecated:false},saved.revision);
    for(const [collection,id] of [['flows','f'],['valueRules','v'],['rules','r'],['identityRules','i'],['actions','a'],['bindings','b'],['relations','rel'],['objects','o']])saved=await service.command({type:'delete-definition',collection,id},saved.revision);
    assert.equal((await previewCall({request:{objectId:'o'}})).json().modelVersion,'2.0');
    review=await service.check({kind:'object',objectId:'o'});saved=await service.command({type:'publish-object',objectId:'o',version:'3.0',scope:'测试',changeNote:'发布删除',reviewToken:review.reviewToken,acknowledgeBreaking:true},saved.revision);
    assert.equal((await previewCall({request:{objectId:'o'}})).json().status,'object-missing');assert.equal((await previewCall({request:{objectId:'o',version:'1.0'}})).json().status,'available');
    assert.equal((await service.check({kind:'restore-object',objectId:'o',version:'3.0'})).canPublish,false);
    review=await service.check({kind:'restore-object',objectId:'o',version:'1.0'});saved=await service.command({type:'restore-object-release',objectId:'o',version:'1.0',reviewToken:review.reviewToken,acknowledgeBreaking:true},saved.revision);
    const reopened=new OntologyRepository(local);try{assert.deepEqual(await reopened.load(),saved);assert.equal((await reopened.preview({objectId:'o'})).status,'object-missing');assert.equal((await reopened.preview({objectId:'o',version:'1.0'})).status,'available');}finally{await reopened.close();}
    for(const payload of [{command:{type:'unknown'},revision:saved.revision},{command:null,revision:saved.revision},{command:{type:'save-definition',collection:'__proto__',definition:{}},revision:saved.revision}]) assert.equal((await request('command',payload)).statusCode,422);
    assert.equal((await previewCall({request:{objectId:'o',limit:0}})).statusCode,422);
    assert.equal((await request('check',{target:{kind:'unknown'}})).statusCode,422);
    const mirror=await admin`SELECT definition FROM metaontoos_ontology.objects WHERE workspace_id=${scope} ORDER BY id`;assert.deepEqual(mirror.map(r=>r.definition),[...saved.model.working.objects].sort((a:any,b:any)=>a.id.localeCompare(b.id)));
    const history=await admin`SELECT snapshot FROM metaontoos_ontology.model_history WHERE workspace_id=${scope} ORDER BY revision DESC LIMIT 1`;assert.deepEqual(history[0]!.snapshot,saved);
    console.log('modeling DB preservation: UUID-owned workspace, source rows 0/false/null, immutable histories and normal snapshot hash verified');
  }finally{
    await app.close();await repo.close();await admin.begin(async tx=>{await tx`DELETE FROM metaontoos_ontology.draft_history WHERE workspace_id=${scope}`;await tx`DELETE FROM metaontoos_ontology.model_history WHERE workspace_id=${scope}`;await tx`DELETE FROM metaontoos_ontology.objects WHERE workspace_id=${scope}`;await tx`DELETE FROM metaontoos_ontology.drafts WHERE workspace_id=${scope}`;await tx`DELETE FROM metaontoos_ontology.workspaces WHERE id=${scope}`;await tx`DELETE FROM metaontoos_shared.secrets WHERE workspace_id=${scope}`;await tx`DELETE FROM metaontoos_shared.history WHERE workspace_id=${scope}`;await tx`DELETE FROM metaontoos_shared.workspaces WHERE id=${scope}`;});
    try{assert.deepEqual(await inventory(),before);console.log('modeling DB cleanup: all eight ontology/shared inventories + Auth/Storage counts + normal ontology/shared hashes unchanged');}finally{await admin.end();}
  }
});

test('modeling read POSTs use resolved handlers and transaction read authorization; revoked and encoded writes fail closed',async t=>{
  const scope='test-modeling-auth-'+randomUUID(),local={...config,workspaceId:scope},admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}});
  const shared=new SharedRepository(local),app=await createApp(local),server=app.getHttpAdapter().getInstance(),headers={authorization:`Bearer ${config.apiToken}`};
  const request=(url:string,payload:any,method:'POST'|'PUT'='POST')=>server.inject({method,url,payload,headers});
  let state=(await shared.load()).state;
  const command=async(action:string,payload:any)=>{state=(await shared.command({action,payload,revision:state.revision})).state;};
  const role=async(actions:string[])=>{await command('role-save',{id:'deny',name:'测试拒绝',grants:[{resourceId:'ontology',actions,effect:'deny',recordScope:'all',hiddenFields:[]}]});await command('role-publish',{id:'deny'});await command('member-save',{id:config.operatorId,name:'测试操作员',kind:'human',email:'',roleIds:['administrator','deny']});};
  try{
    await role(['write']);
    await t.test('read-only identity can check and preview including encoded resolved route, but cannot command or draft',async()=>{
      for(const prefix of ['/api/ontology','/api/%6fntology']) {
        assert.equal((await request(prefix+'/modeling/check',{target:{kind:'model'}})).statusCode,200);
        assert.equal((await request(prefix+'/modeling/preview',{request:{objectId:'absent'}})).statusCode,404,'Phase 4 removed the legacy preview route');
        for(const path of ['/modeling/command','/drafts','/import'])assert.equal((await request(prefix+path,{command:{type:'unknown'},revision:0})).statusCode,403);
        assert.equal((await request(prefix+'/model',{},'PUT')).statusCode,403);
      }
    });
    await t.test('repository classifies reads separately; revocation after preflight is checked inside the same transaction',async()=>{
      await shared.authorize('ontology','read');
      let afterPreflight=false;
      const repo=new OntologyRepository(local,async(tx,action)=>{
        assert.equal(action,'read');
        if(afterPreflight)await role(['read','write']);
        const rows=await tx.execute(sql`select state from metaontoos_shared.workspaces where id=${scope} for share`) as any;
        assertSharedAccess(rows[0].state,config.operatorId,'ontology',action);
      });
      try{
        await repo.check({kind:'model'});await repo.preview({objectId:'absent'});
        const review=await repo.check({kind:'model'});assert.ok(review.reviewToken);
        afterPreflight=true;await assert.rejects(repo.check({kind:'model'}),error=>(error as any).status===403);
        afterPreflight=false;await assert.rejects(repo.preview({objectId:'absent'}),error=>(error as any).status===403);
        assert.equal((await request('/api/%6fntology/modeling/check',{target:{kind:'model'}})).statusCode,403);
        assert.equal((await request('/api/ontology/modeling/command',{command:{type:'publish-model',version:'forbidden',scope:'test',changeNote:'test',reviewToken:review.reviewToken},revision:0})).statusCode,403);
      }finally{await repo.close();}
    });
    await t.test('actual HTTP handler rechecks revocation after its successful guard preflight',async()=>{
      await role(['write']);
      const original=SharedRepository.prototype.authorize;let revoked=false;
      // Boundary scheduling only: the real preflight completes, then a real DB command
      // revokes read before the actual production repository transaction starts.
      SharedRepository.prototype.authorize=async function(resource,action){await original.call(this,resource,action);if(!revoked&&resource==='ontology'){revoked=true;await role(['read','write']);}};
      try{
        const result=await request('/api/%6fntology/modeling/check',{target:{kind:'model'}});
        assert.equal(revoked,true);assert.equal(result.statusCode,403);
      }finally{SharedRepository.prototype.authorize=original;}
    });
  }finally{
    await app.close();await shared.close();await admin.begin(async tx=>{for(const table of ['draft_history','model_history','objects','drafts'])await tx.unsafe(`delete from metaontoos_ontology.${table} where workspace_id=$1`,[scope]);await tx`delete from metaontoos_ontology.workspaces where id=${scope}`;for(const table of ['secrets','history'])await tx.unsafe(`delete from metaontoos_shared.${table} where workspace_id=$1`,[scope]);await tx`delete from metaontoos_shared.workspaces where id=${scope}`;});await admin.end();
  }
});
