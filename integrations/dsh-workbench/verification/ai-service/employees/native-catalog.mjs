import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {safeScreenshot,openModels,closeSettings} from '../../personal-runtime/browser.mjs';
import {MODEL_CATALOG_RPC} from '../../personal-runtime/native-rpc.mjs';
import {dismissNativeSetup,openPlatformHome} from '../../../scripts/browser-support.mjs';
import {employeeCatalogRoles} from './catalog-fixture.mjs';

/** Actual per-account native Remote catalog and employee UI. Call only in an owned UUID workspace. */
export async function verifyEmployeeNativeCatalog({pages,owners,origin,command,admin,workspaceId,output,secrets,report,ontology}){
 const [a,b]=owners,[page,reader]=pages;
 assert.ok(ontology?.modelId&&ontology?.version,'Employee acceptance requires the seeded published active ontology');
 const binding={modelId:ontology.modelId,version:ontology.version},bindingKey=binding.modelId+'@'+binding.version;
 const ownerByPage=new Map([[page,a],[reader,b]]);
 const ownerFor=tab=>{const owner=ownerByPage.get(tab);assert.ok(owner&&typeof owner.accountId==='string'&&owner.accountId,'Native request must use its exact known page owner');return owner;};
 for(const role of employeeCatalogRoles()){
  const saved=await command('role-save',{id:role.id,name:role.name,grants:role.grants});assert.ok(saved.body?.state,'Employee role draft must persist through the shared command boundary');
  const published=await command('role-publish',{id:role.id});assert.ok(published.body?.state,'Employee role must publish before accounts are assigned');
 }
 for(const [owner,role] of [[a,'employee-author'],[b,'employee-reader']]){
  const saved=await command('member-save',{id:owner.id,name:owner.id,kind:'human',email:owner.email,roleIds:[role],delegateId:''});assert.ok(saved.body?.state,'Employee account must receive its active role');
 }
 const detail=tab=>tab.getByRole('article',{name:'数字员工详情',exact:true});
 const catalog=tab=>tab.getByRole('complementary',{name:'数字员工目录',exact:true});
 const request=async(tab,path,method='GET',payload)=>{const owner=ownerFor(tab),response=await tab.request.fetch(origin+'/metaontoos-platform/ai-api'+path,{method,headers:{Origin:origin,'X-MetaOntoOS-Account-Match':owner.accountId,...payload===undefined?{}:{'Content-Type':'application/json'}},...payload===undefined?{}:{data:payload}});return {status:response.status(),body:await response.json()};};
 const pair=(owner,index)=>JSON.stringify([owner.channels[index].route,owner.channels[index].model]);
 const safeMetadata=value=>{for(const secret of secrets)if(secret)assert.equal(JSON.stringify(value).includes(secret),false,'Only public catalog metadata may enter diagnostics');return value;};
 const waitPair=(tab,value)=>tab.waitForFunction(value=>{const select=document.querySelector('[aria-label="个人提供方与模型"]');return select&&[...select.querySelectorAll('optgroup option')].some(option=>option.value===value);},value);
 async function catalogDiagnosis(tab){
  const owner=ownerFor(tab);
  const response=await tab.request.post(origin+'/api/'+MODEL_CATALOG_RPC,{headers:{Origin:origin,'X-MetaOntoOS-Account-Match':owner.accountId},data:{type:'client-request',rpcId:randomUUID(),method:MODEL_CATALOG_RPC,payload:{args:{}}}}),raw=await response.text();
  let body;try{body=JSON.parse(raw);}catch{body=null;}
  const value=body?.result?.value;
  const metadata={owner:owner.id,rpc:MODEL_CATALOG_RPC,status:response.status(),contentType:response.headers()['content-type']??null,json:body!==null,ok:body?.result?.ok===true,keys:value&&typeof value==='object'?Object.keys(value):[],groups:Array.isArray(value?.groups)?value.groups.map(g=>({id:g.id,name:g.name,models:g.models?.map(m=>({id:m.id,name:m.name}))})):[],unavailableProviders:Array.isArray(value?.failures)?value.failures.map(p=>({id:p.id,name:p.name})):[]};
  safeMetadata(metadata);report.employeeNativeCatalogDiagnostics??=[];report.employeeNativeCatalogDiagnostics.push(metadata);
 }
 await page.getByTestId('metaontoos-center-AI').click();await catalog(page).getByRole('button',{name:'新建数字员工',exact:true}).click();
 await detail(page).getByLabel('员工名称',{exact:true}).fill('个人目录验收员工');await detail(page).getByLabel('员工标识',{exact:true}).fill('native-catalog-employee');await detail(page).getByLabel('角色',{exact:true}).fill('资料核对');await detail(page).getByLabel('职责',{exact:true}).fill('核对来源和事实');
 await detail(page).getByLabel('模型选择',{exact:true}).selectOption('named');const models=detail(page).getByLabel('个人提供方与模型',{exact:true});
 await catalogDiagnosis(page);
 try{await models.selectOption(pair(a,1));}catch(error){report.employeeNativeCatalogUi=safeMetadata({options:await models.locator('option').evaluateAll(nodes=>nodes.map(n=>({value:n.value,label:n.label}))),alerts:await detail(page).getByRole('alert').allTextContents()});throw error;}
 const aOptions=await models.locator('optgroup option').evaluateAll(nodes=>nodes.map(n=>n.value));for(let i=0;i<a.channels.length;i++)assert.ok(aOptions.includes(pair(a,i)));for(let i=0;i<b.channels.length;i++)assert.ok(!aOptions.includes(pair(b,i)));
 await detail(page).getByRole('button',{name:'前往工作台配置模型',exact:true}).click();await dismissNativeSetup(page,3000);await openPlatformHome(page);const dialog=await openModels(page);await dialog.getByRole('listitem').filter({hasText:a.channels[1].route}).waitFor();await closeSettings(page);await page.getByTestId('metaontoos-center-AI').click();await detail(page).getByLabel('员工名称',{exact:true}).waitFor();assert.equal(await detail(page).getByLabel('员工名称',{exact:true}).inputValue(),'个人目录验收员工');assert.equal(await detail(page).getByLabel('角色',{exact:true}).inputValue(),'资料核对');assert.equal(await detail(page).getByLabel('职责',{exact:true}).inputValue(),'核对来源和事实');
 assert.equal(await models.inputValue(),JSON.stringify([a.channels[1].route,a.channels[1].model]));
 const ontologySelect=detail(page).getByLabel('本体版本',{exact:true});
 await ontologySelect.locator('option[value="'+bindingKey+'"]').waitFor({state:'attached'});
 await ontologySelect.selectOption(bindingKey);
 assert.equal(await detail(page).getByTestId('employee-ontology-binding').isVisible(),true,'Author must see the exact bound ontology version before saving');
 await detail(page).getByRole('button',{name:'保存草稿',exact:true}).click();await detail(page).getByRole('heading',{name:'个人目录验收员工',exact:true}).waitFor();await detail(page).getByRole('status').filter({hasText:'正在提交'}).waitFor({state:'hidden'});
 const listing=await request(page,'/resources?kind=employee');assert.equal(listing.status,200,'Author employee catalog request must succeed');assert.ok(Array.isArray(listing.body.resources),'Author employee catalog must return resources');let employee=listing.body.resources.find(r=>r.key==='native-catalog-employee');assert.ok(employee);assert.deepEqual(employee.draft.provider,{mode:'named',providerId:a.channels[1].route,modelId:a.channels[1].model});
 assert.deepEqual(employee.draft.ontology,binding,'Saved draft must retain the ontology binding across the settings trip');
 const [stored]=await admin`select draft,created_by from metaontoos_ai.resources where workspace_id=${workspaceId} and id=${employee.id}`;assert.deepEqual(stored.draft,employee.draft);assert.equal(stored.created_by,a.id);
 await detail(page).getByRole('button',{name:'核对并发布',exact:true}).click();await page.getByRole('dialog',{name:'核对已保存员工草稿并发布',exact:true}).getByRole('button',{name:'确认发布',exact:true}).click();await detail(page).getByText(/已发布 v1/).waitFor();await detail(page).getByRole('status').filter({hasText:'正在提交'}).waitFor({state:'hidden'});const fetched=await request(page,'/resources/'+employee.id);assert.equal(fetched.status,200,'Author employee detail request must succeed');assert.equal(fetched.body.id,employee.id);employee=fetched.body;
 await safeScreenshot(page,resolve(output,'employee-native-author.png'),secrets);
 await reader.getByTestId('metaontoos-center-AI').click();await catalog(reader).getByRole('button').filter({hasText:employee.name}).click();await detail(reader).getByRole('heading',{name:employee.name,exact:true}).waitFor();
 const ownModels=detail(reader).getByLabel('个人提供方与模型',{exact:true});await catalogDiagnosis(reader);await waitPair(reader,pair(b,0));
 const bOptions=await ownModels.locator('optgroup option').evaluateAll(nodes=>nodes.map(n=>n.value));for(let i=0;i<b.channels.length;i++)assert.ok(bOptions.includes(pair(b,i)));for(let i=0;i<a.channels.length;i++)assert.ok(!bOptions.includes(pair(a,i)));
 assert.ok((await ownModels.locator('option:checked').innerText()).includes('当前不可用'));assert.equal(await detail(reader).getByLabel('员工名称',{exact:true}).isDisabled(),true);assert.equal(await detail(reader).getByRole('button',{name:'保存草稿',exact:true}).isDisabled(),true);assert.equal(await detail(reader).getByRole('button',{name:'核对并发布',exact:true}).isDisabled(),true);assert.equal(await catalog(reader).getByRole('button',{name:'新建数字员工',exact:true}).isDisabled(),true);
 assert.equal((await request(reader,'/resources/'+employee.id,'PUT',{revision:employee.revision,name:employee.name,config:employee.draft})).status,403);assert.equal((await request(reader,'/resources/'+employee.id+'/publish','POST',{revision:employee.revision})).status,403);
 const fixed=await request(reader,'/resources/'+employee.id+'/versions/1');assert.equal(fixed.status,200);assert.deepEqual(fixed.body.config.provider,employee.draft.provider);assert.deepEqual(fixed.body.config.ontology,binding,'Published fixed version must retain its ontology binding');
 await reader.reload();await dismissNativeSetup(reader,3000);await openPlatformHome(reader);await reader.getByTestId('metaontoos-center-AI').click();await catalog(reader).getByRole('button').filter({hasText:employee.name}).click();await waitPair(reader,pair(b,0));assert.equal(await detail(reader).getByLabel('员工名称',{exact:true}).isDisabled(),true);
 await safeScreenshot(reader,resolve(output,'employee-native-reader.png'),secrets);
 const metadata=JSON.stringify({a:aOptions,b:bOptions,employee});for(const secret of secrets)if(secret)assert.equal(metadata.includes(secret),false,'Employee catalog DTO must not contain private material');
 report.employeeNativeCatalog={employeeId:employee.id,actualPersonalRemote:true,authorNamedReferenceSaved:true,existingSettingsOpened:true,unsavedConfigSurvivesSettingsTrip:true,ontologyPublishedAndBound:true,ontologySurvivesSettingsTrip:true,fixedVersionOntologyReadback:true,aOnlyOwnCatalog:true,bOnlyOwnCatalog:true,unavailableSavedReferenceExplicit:true,readerUiDisabled:true,readerMutationsDenied:true,readerReloadReadback:true,fixedVersionReadback:true,employeeRuntimeExecutionConfirmed:false};
 // Leave the ordinary conversation selected for the existing native composer tests.
 for(const tab of pages)await tab.getByTestId('metaontoos-home').click();
}
