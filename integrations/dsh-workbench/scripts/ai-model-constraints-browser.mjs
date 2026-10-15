import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {resolve} from 'node:path';

const registrationKeys=['description','mode','protocol','modelId','endpoint','credentialRef','capabilities'];
const registration=config=>Object.fromEntries(registrationKeys.map(key=>[key,structuredClone(config[key])]));

/** Real form/API/DB checks in the launcher's disposable UUID; no provider requests. */
export async function verifyModelConstraints({page,check,api,sql,config,model:initial,modelEditor,save,stored,historyRows,select,suffix,out,report}){
 let model=initial;
 await check('模型任务范围、上下文与输出预算和Temperature真实保存，非法边界原子拒绝',async()=>{
  await page.getByRole('button',{name:'编辑草稿',exact:true}).click();
  await modelEditor().getByLabel('上下文上限（Token）',{exact:true}).fill('16384');
  await modelEditor().getByLabel('最大输出（Token）',{exact:true}).fill('2048');
  await modelEditor().getByLabel('Temperature（可选）',{exact:true}).fill('0.25');
  for(const label of ['对话','分析','信息提取'])await modelEditor().getByLabel(label,{exact:true}).check();
  await save(model.name);model=(await api('/resources/'+model.id)).body;
  assert.equal(model.draft.contextLimit,16384);assert.equal(model.draft.maxOutputTokens,2048);assert.deepEqual(model.draft.parameters,{temperature:0.25});assert.deepEqual([...model.draft.taskTypes].sort(),['analysis','conversation','extraction']);assert.deepEqual((await stored(model.id)).draft,model.draft);
  const before=await historyRows(model.id),legacy=registration(model.draft);
  for(const bad of [{...model.draft,contextLimit:255},{...model.draft,contextLimit:2000001},{...model.draft,contextLimit:8192.5},{...model.draft,maxOutputTokens:0},{...model.draft,maxOutputTokens:16385},{...model.draft,parameters:{temperature:-0.1}},{...model.draft,parameters:{temperature:2.1}},{...model.draft,parameters:{temperature:0.2,topP:0.9}},{...model.draft,parameters:[]},{...model.draft,taskTypes:[]},{...model.draft,taskTypes:['analysis','analysis']},{...legacy,contextLimit:16384}])assert.equal((await api('/resources/'+model.id,'PUT',{revision:model.revision,name:model.name,config:bad})).status,422);
  assert.deepEqual(await historyRows(model.id),before);assert.equal((await stored(model.id)).revision,String(model.revision));await page.screenshot({path:resolve(out,'model-constraints-saved.png')});
 });
 await check('DeepSeek无效Temperature明确拒绝发布且历史不变，显式清空后允许后续发布',async()=>{
  const before=await historyRows(model.id),versions=(await api('/resources/'+model.id+'/versions')).body;
  const rejected=await api('/resources/'+model.id+'/publish','POST',{revision:model.revision});assert.equal(rejected.status,422);assert.equal(rejected.body.code,'UNSUPPORTED_MODEL_PARAMETER');
  await page.getByRole('button',{name:'核对并发布',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'确认发布此草稿',exact:true}).click();await page.locator('.moo-ai-method-actions > [role="alert"]').filter({hasText:'Temperature'}).waitFor();
  assert.deepEqual(await historyRows(model.id),before);assert.equal((await stored(model.id)).revision,String(model.revision));assert.deepEqual((await api('/resources/'+model.id+'/versions')).body,versions);await page.screenshot({path:resolve(out,'deepseek-temperature-rejected.png')});
  await page.getByRole('button',{name:'编辑草稿',exact:true}).click();await modelEditor().getByLabel('Temperature（可选）',{exact:true}).fill('');await save(model.name);model=(await api('/resources/'+model.id)).body;assert.deepEqual(model.draft.parameters,{});assert.equal(model.draft.contextLimit,16384);assert.deepEqual((await stored(model.id)).draft.parameters,{});
 });
 await check('旧登记客户端保留新约束，旧发布模型原始配置保留并明确未配置执行参数',async()=>{
  const legacy=registration(model.draft),beforeConstraints={contextLimit:model.draft.contextLimit,maxOutputTokens:model.draft.maxOutputTokens,parameters:model.draft.parameters,taskTypes:model.draft.taskTypes};
  const saved=await api('/resources/'+model.id,'PUT',{revision:model.revision,name:model.name,config:{...legacy,description:'旧登记客户端保存 '+suffix}});assert.equal(saved.status,200);model=saved.body;for(const [key,value] of Object.entries(beforeConstraints))assert.deepEqual(model.draft[key],value);
  const id=randomUUID(),name='旧发布模型 '+suffix,key='legacy_constraints_'+suffix,at=new Date(Date.now()-1000).toISOString(),old=registration(model.draft),base={id,key,kind:'model',name,status:'active',draft:old,createdAt:at,updatedAt:at,createdBy:config.operatorId,updatedBy:config.operatorId};
  const created={...base,revision:0,publishedVersion:null},published={...base,revision:1,publishedVersion:1};
  await sql.begin(async tx=>{
   await tx`select set_config('metaontoos.workspace_id',${config.workspaceId},true),set_config('metaontoos.operator_id',${config.operatorId},true)`;
   await tx`insert into metaontoos_ai.resources(workspace_id,id,key,kind,name,revision,status,published_version,draft,created_at,updated_at,created_by,updated_by) values(${config.workspaceId},${id},${key},'model',${name},1,'active',1,${tx.json(old)},${at},${at},${config.operatorId},${config.operatorId})`;
   await tx`insert into metaontoos_ai.versions(workspace_id,resource_id,version,kind,name,config,at,actor_id) values(${config.workspaceId},${id},1,'model',${name},${tx.json(old)},${at},${config.operatorId})`;
   for(const [revision,action,snapshot] of [[0,'create',created],[1,'publish',published]])await tx`insert into metaontoos_ai.changes(workspace_id,resource_id,revision,at,actor_id,action,snapshot) values(${config.workspaceId},${id},${revision},${at},${config.operatorId},${action},${tx.json(snapshot)})`;
  });
  const versions=(await api('/resources/'+id+'/versions')).body;assert.deepEqual(versions.versions[0].config,old);assert.equal(Object.hasOwn(versions.versions[0].config,'contextLimit'),false);
  await page.getByRole('button',{name:'刷新目录',exact:true}).click();await select(name);const detail=page.getByTestId('ai-model-detail');assert.match(await detail.getByTestId('ai-model-constraints').innerText(),/尚未配置执行参数/);
  await page.getByRole('button',{name:'查看版本历史',exact:true}).click();const history=page.getByTestId('ai-version-history');await history.waitFor();await history.locator('summary').click();assert.match(await history.getByTestId('ai-model-constraints').innerText(),/尚未配置执行参数/);await page.screenshot({path:resolve(out,'legacy-model-constraints.png')});
  await page.getByRole('button',{name:'编辑草稿',exact:true}).click();assert.match(await modelEditor().getByTestId('ai-model-constraint-defaults').innerText(),/原草稿尚未配置执行参数/);assert.equal(await modelEditor().getByLabel('上下文上限（Token）',{exact:true}).inputValue(),'8192');await modelEditor().getByLabel('上下文上限（Token）',{exact:true}).fill('4096');await modelEditor().getByLabel('最大输出（Token）',{exact:true}).fill('512');await save(name);
  const extended=(await api('/resources/'+id)).body;assert.equal(extended.draft.contextLimit,4096);assert.equal(extended.draft.maxOutputTokens,512);assert.deepEqual((await api('/resources/'+id+'/versions')).body,versions);
  const persisted=await sql.begin(async tx=>{await tx`select set_config('metaontoos.workspace_id',${config.workspaceId},true),set_config('metaontoos.operator_id',${config.operatorId},true)`;const [row]=await tx`select config from metaontoos_ai.versions where workspace_id=${config.workspaceId} and resource_id=${id} and version=1`;return row.config;});assert.deepEqual(persisted,old);await select(model.name);
  report.modelConstraints={contextLimit:16384,maxOutputTokens:2048,taskTypes:beforeConstraints.taskTypes,temperatureExplicitlyCleared:true,deepseekUnsupportedPublicationRejected:true,olderClientPreservedConstraints:true,legacyPublishedConfigUnchanged:true,legacyFixture:'New UUID-scoped resource/version/change rows inserted only to represent the previous service shape; no existing version was modified.'};
 });
 return {model,addedModels:1};
}
