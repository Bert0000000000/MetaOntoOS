import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {assertRecognitionAcceptanceScope} from '../../../scripts/recognition-acceptance-scope.mjs';
import {dismissNativeSetup} from './browser-support.mjs';
import {verifyNativeRecognition} from './recognition-native-browser.mjs';
import {createHash} from 'node:crypto';
const root=fileURLToPath(new URL('../',import.meta.url)),runtime=JSON.parse(await readFile(process.env.METAONTOOS_RUNTIME_FILE,'utf8')),config=JSON.parse(await readFile(process.env.METAONTOOS_API_CONFIG,'utf8')),live=process.argv.includes('--live');
assertRecognitionAcceptanceScope({optIn:process.env.METAONTOOS_ACCEPTANCE_MUTATIONS==='true',workspaceId:config.workspaceId,apiPort:config.port,origin:runtime.origin});
const output=process.env.METAONTOOS_RECOGNITION_OUTPUT||resolve(root,'verification/ontology-recognition');await mkdir(output,{recursive:true});
const require=createRequire(process.env.METAONTOOS_PLAYWRIGHT_PACKAGE||'C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json'),{chromium}=require('playwright');
const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1440,height:1000},locale:'zh-CN'}),page=await context.newPage();page.setDefaultTimeout(20000);
const report={mode:live?'actual configured model':'isolated inference fixture; real parser API and database',checks:[],screenshots:[],pageErrors:[]},prefix='/metaontoos-platform/ontology-api',calls=[];
page.on('pageerror',e=>report.pageErrors.push(e.message));page.on('request',r=>{if(r.method()==='POST'&&new URL(r.url()).pathname.endsWith('/adopt'))calls.push(r.postDataJSON());});
const dialog=()=>page.getByTestId('ontology-recognition'),candidate=id=>dialog().locator(`[data-candidate-id="${id}"]`);
async function check(name,run){await run();report.checks.push(name);console.log('PASS '+name);}
async function api(path,method='GET',body){return page.evaluate(async({path,method,body,prefix})=>{const r=await fetch(prefix+path,{method,credentials:'same-origin',headers:body===undefined?{}:{'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,body:await r.json()};},{path,method,body,prefix});}
async function getTask(id){const result=await api('/recognition/tasks/'+id);assert.equal(result.status,200);return result.body;}
async function model(){const result=await api('/model');assert.equal(result.status,200);return result.body;}
async function shot(name){await page.screenshot({path:resolve(output,name)});report.screenshots.push(name);}
async function upload(name){
 await dialog().getByRole('button',{name:'上传新文件',exact:true}).click();
 const input=live?{name:'devices.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:await readFile(resolve(root,'../../backend/tests/fixtures/recognition-equipment.xlsx'))}:{name,mimeType:'text/csv',buffer:Buffer.from('设备编码,设备名称,位置编码\nD001,压缩机,L001\nD002,泵,L002\n')};
 await dialog().getByLabel('选择识别文件',{exact:true}).setInputFiles(input);
 const response=page.waitForResponse(r=>new URL(r.url()).pathname===prefix+'/recognition/tasks'&&r.request().method()==='POST');
 await dialog().getByRole('button',{name:'上传并解析',exact:true}).click();const r=await response;assert.equal(r.status(),200);const t=await r.json();if(live)assert.equal(t.files[0].format,'xlsx');
 await dialog().getByRole('heading',{name:'解析预览与有效范围',exact:true}).waitFor();return t;
}
async function analyze(t){
 await dialog().getByLabel('识别要求',{exact:true}).fill('请识别一个设备对象，仅使用普通文本属性。所有建议须附准确来源依据，不要枚举、语义引用或关系。');
 const response=page.waitForResponse(r=>new URL(r.url()).pathname===prefix+'/recognition/tasks/'+t.id+'/analyze'&&r.request().method()==='POST',{timeout:110000});
 await dialog().getByRole('button',{name:'开始识别',exact:true}).click();
 const settled=await response;assert.equal(settled.status(),200);const task=await settled.json();
 if(task.status!=='ready')throw Error('Recognition settled without candidates: '+JSON.stringify({status:task.status,error:task.error,runs:task.runs.map(run=>({id:run.id,status:run.status,error:run.error}))}));
 await dialog().getByRole('heading',{name:'候选审核',exact:true}).waitFor();return getTask(t.id);
}
async function choose(id){await candidate(id).getByRole('checkbox').first().check();}
async function adopt(){const [response]=await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/adopt')),dialog().getByRole('button',{name:/^确认采纳所选候选/}).click()]);return response;}
try{
 await check('unadmitted browser cannot access or create recognition tasks',async()=>{const stranger=await browser.newContext();try{for(const [method,url] of [['GET',prefix+'/recognition/tasks'],['POST',prefix+'/recognition/tasks']]){const r=await stranger.request.fetch(runtime.origin+url,{method,...(method==='POST'?{data:{entry:'upload',files:[]}}:{})});assert.ok([401,403].includes(r.status()));}}finally{await stranger.close();}});await page.goto(runtime.entryUrl);await page.waitForLoadState('networkidle');const preview=page.getByRole('button',{name:'进入本地预览',exact:true});try{await preview.waitFor({timeout:5000});await preview.click();}catch{}await dismissNativeSetup(page);
 await page.getByTestId('metaontoos-center-ONTO').click();await page.getByTestId('ontology-frontend').waitFor();await page.getByRole('button',{name:'上传文档识别',exact:true}).click();await dialog().waitFor();
 let t;
 await check('actual upload and persisted parse preview; inference is explicit',async()=>{
  t=await upload('devices.csv');assert.equal(t.status,'parsed');assert.equal(t.candidates.length,0);assert.ok(t.files[0].tables[0].rows.length);
  await dialog().getByRole('columnheader',{name:'源行',exact:true}).waitFor();assert.equal((await getTask(t.id)).runs.length,0);await shot('parse-desktop.png');
  await dialog().getByLabel(/ 起始行$/).fill('2');
  const prepared=page.waitForResponse(response=>new URL(response.url()).pathname.endsWith('/'+t.id+'/prepare'));
  await dialog().getByRole('button',{name:'应用表头与范围',exact:true}).click();assert.equal((await prepared).status(),200);
  assert.equal((await getTask(t.id)).selections[0].rowStart,2);
  await dialog().getByRole('button',{name:'开始识别',exact:true}).waitFor({state:'visible'});
 });
 if(!live)await check('selected non-first columns align source headers and displayed cells',async()=>{
  const apply=async()=>{const prepared=page.waitForResponse(response=>new URL(response.url()).pathname.endsWith('/'+t.id+'/prepare'));await dialog().getByRole('button',{name:'应用表头与范围',exact:true}).click();assert.equal((await prepared).status(),200);};
  await dialog().getByLabel(/ 起始列$/).fill('2');await apply();
  const table=dialog().getByRole('table').first();await table.locator('thead th').nth(3).waitFor({state:'detached'});await table.getByRole('columnheader',{name:/设备名称/}).waitFor();
  assert.deepEqual(await table.locator('tbody tr').filter({has:page.getByRole('cell',{name:'2',exact:true})}).locator('td').allTextContents(),['2','压缩机','L001']);
  await dialog().getByLabel(/ 起始列$/).fill('1');await apply();
 });
 await check('explicit inference and editable evidence-backed candidates',async()=>{t=await analyze(t);assert.equal(t.status,'ready');assert.ok(t.candidates.length);assert.ok(t.candidates.every(c=>c.evidence.length));await dialog().getByText(/来源依据/).first().waitFor();await dialog().getByRole('button',{name:/^审核候选/}).click();await candidate(t.candidates[0].id).scrollIntoViewIfNeeded();await shot('review-desktop.png');});
 if(!live)await check('new candidate generation replaces stale review edits despite reused candidate ids',async()=>{
  const original=t.candidates.find(value=>value.kind==='object');await candidate(original.id).getByLabel('候选名称',{exact:true}).fill('旧识别的未提交编辑');await choose(original.id);
  await dialog().getByRole('button',{name:'关闭并保留审核',exact:true}).click();
  const result=structuredClone(t.runs.findLast(run=>run.status==='succeeded').result);result.candidates.find(value=>value.id===original.id).definition.name='重新识别的设备候选';
  const submitted=await api('/recognition/tasks/'+t.id+'/candidates','POST',{revision:t.revision,result});assert.equal(submitted.status,200);t=submitted.body;
  await page.evaluate(id=>{location.hash='ontology-recognition='+id;},t.id);await dialog().waitFor();
  await candidate(original.id).getByLabel('候选名称',{exact:true}).waitFor();assert.equal(await candidate(original.id).getByLabel('候选名称',{exact:true}).inputValue(),'重新识别的设备候选');assert.equal(await candidate(original.id).getByRole('checkbox').first().isChecked(),false);
 });
 const chosen=t.candidates.find(c=>c.kind==='object');assert.ok(chosen,'Model must return an object candidate');const edited='人工审核设备';
 await candidate(chosen.id).getByLabel('候选名称',{exact:true}).fill(edited);await choose(chosen.id);await candidate(chosen.id).locator('details').scrollIntoViewIfNeeded();await shot('review-evidence.png');await page.setViewportSize({width:390,height:844});for(const theme of ['light','dark']){await page.emulateMedia({colorScheme:theme});await candidate(chosen.id).getByLabel('候选名称',{exact:true}).scrollIntoViewIfNeeded();await shot('mobile-review-'+theme+'.png');}await page.setViewportSize({width:1440,height:1000});await page.emulateMedia({colorScheme:'light'});
 await check('safe task link reload retains review edits and selection',async()=>{await dialog().getByRole('button',{name:'关闭并保留审核',exact:true}).click();await page.evaluate(id=>{location.hash='ontology-recognition='+encodeURIComponent(id);},t.id);await dialog().waitFor();await candidate(chosen.id).getByLabel('候选名称',{exact:true}).waitFor();assert.equal(await candidate(chosen.id).getByLabel('候选名称',{exact:true}).inputValue(),edited);await page.reload();await page.waitForLoadState('networkidle');await dismissNativeSetup(page);await dialog().waitFor();await candidate(chosen.id).getByLabel('候选名称',{exact:true}).waitFor();assert.equal(await candidate(chosen.id).getByLabel('候选名称',{exact:true}).inputValue(),edited);assert.equal(await candidate(chosen.id).getByRole('checkbox').first().isChecked(),true);});
 await check('uncertain response preserves identical adoption payload and request id',async()=>{const baseRevision=(await model()).revision;let fail=true;await page.route('**/recognition/tasks/*/adopt',async route=>{if(fail){fail=false;const committed=await route.fetch();assert.equal(committed.status(),200);return route.fulfill({status:503,json:{code:'ACCEPTANCE_UNAVAILABLE',message:'隔离验收服务暂不可用，请重试'}});}return route.continue();});assert.equal((await adopt()).status(),503);await dialog().getByRole('button',{name:/^确认采纳所选候选/}).scrollIntoViewIfNeeded();await shot('adoption-retained-retry.png');await dialog().getByRole('alert').first().waitFor();assert.equal(await candidate(chosen.id).getByLabel('候选名称',{exact:true}).inputValue(),edited);assert.equal((await adopt()).status(),200);assert.deepEqual(calls.at(-1),calls.at(-2));await candidate(chosen.id).getByText('已采纳',{exact:true}).waitFor();await page.unroute('**/recognition/tasks/*/adopt');const saved=await model();assert.equal(saved.revision,baseRevision+1);assert.equal(saved.model.working.objects.find(o=>o.id===chosen.definition.id)?.name,edited);assert.equal(saved.model.releases.some(r=>r.objectId===chosen.definition.id),false);});
 if(!live){
  await check('partial adoption, endpoint validation and explicit stale-model acknowledgement',async()=>{await choose('candidate-relation');await dialog().getByText(/关系端点需已存在或同时选中/).waitFor();assert.equal(await dialog().getByRole('button',{name:/^确认采纳所选候选/}).isEnabled(),false);await choose('candidate-location');const before=await model();const modified=structuredClone(before.model);modified.working.objects.find(o=>o.id===chosen.definition.id).description='隔离并发修改';const saved=await api('/model','PUT',{model:modified,revision:before.revision});assert.equal(saved.status,200);assert.equal((await adopt()).status(),409);await dialog().getByRole('checkbox',{name:'已核对模型变化',exact:true}).waitFor();assert.equal(await dialog().getByRole('button',{name:/^确认采纳所选候选/}).isEnabled(),false);assert.equal(await candidate('candidate-location').getByRole('checkbox').first().isChecked(),true);await dialog().getByRole('checkbox',{name:'已核对模型变化',exact:true}).check();assert.equal((await adopt()).status(),200);await candidate('candidate-relation').getByText('已采纳',{exact:true}).waitFor();assert.equal(calls.at(-1).acknowledgeModelChange,true);assert.deepEqual(calls.at(-1).selections.map(s=>s.candidateId).sort(),['candidate-location','candidate-relation']);await choose('candidate-semantic');assert.equal((await adopt()).status(),200);await candidate('candidate-semantic').getByText('已采纳',{exact:true}).waitFor();assert.ok((await model()).model.semantics.items.some(i=>i.id===t.candidates.find(c=>c.kind==='semantic').definition.id&&i.draft));});
  await check('inference failure and persisted cancellation remain recoverable',async()=>{const failed=await upload('inference-failure.csv');await dialog().getByRole('button',{name:'开始识别',exact:true}).click();await dialog().getByRole('button',{name:'重试识别',exact:true}).waitFor();assert.equal((await getTask(failed.id)).status,'failed');assert.equal(await dialog().locator('[data-candidate-id]').count(),0);const cancel=await upload('inference-cancel.csv');await dialog().getByRole('button',{name:'开始识别',exact:true}).click();await dialog().getByRole('button',{name:'取消识别',exact:true}).click();await dialog().getByRole('button',{name:'重试识别',exact:true}).waitFor();assert.equal((await getTask(cancel.id)).status,'cancelled');assert.equal((await getTask(cancel.id)).candidates.length,0);});
 }
 await check('modal focus isolation, mobile and light/dark themes',async()=>{await page.evaluate(()=>document.querySelector('.moo-ontology-background button')?.focus());await page.keyboard.press('Tab');assert.equal(await dialog().evaluate(e=>e.contains(document.activeElement)),true);assert.equal(await page.locator('.moo-ontology-background').evaluate(e=>e.inert),true);await page.getByTestId('metaontoos-chat-dock').waitFor({state:'hidden'});await page.setViewportSize({width:390,height:844});for(const theme of ['light','dark']){await page.emulateMedia({colorScheme:theme});await shot('mobile-'+theme+'.png');assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));}await page.setViewportSize({width:1440,height:1000});});
 await check('existing manual creation remains available and single official composer',async()=>{await dialog().getByRole('button',{name:'关闭并保留审核',exact:true}).click();await page.getByRole('button',{name:'+ 创建',exact:true}).click();const manual=page.getByTestId('object-creation');await manual.waitFor();await shot('manual-creation.png');await manual.locator('input[name=name]').fill('保留手动输入');await page.evaluate(id=>{location.hash='ontology-recognition='+id;},t.id);assert.equal(await dialog().count(),0);assert.equal(await manual.locator('input[name=name]').inputValue(),'保留手动输入');const close=manual.getByRole('button',{name:/关闭/}).first();await close.click();await page.getByTestId('object-draft-inbox').getByRole('button',{name:'关闭草稿箱',exact:true}).last().click();await page.getByRole('button',{name:'继续打开文档识别任务',exact:true}).click();await dialog().waitFor();await dialog().getByRole('button',{name:'关闭并保留审核',exact:true}).click();assert.ok(await page.locator('[data-conversation-content] [contenteditable="true"]').count()<=1);});
 if(live)await verifyNativeRecognition({page,runtime,api,check,shot,report});
 const sql=createRequire(resolve(root,'../../backend/package.json'))('postgres')(config.databaseUrl,{max:1,onnotice:()=>{}});try{await sql.begin(async tx=>{
  await tx`select set_config('metaontoos.workspace_id',${config.workspaceId},true),set_config('metaontoos.operator_id',${config.operatorId},true)`;
  for(const id of [t.id,...(report.native?[report.native.taskId]:[])]){
   const fresh=await getTask(id),rows=await tx`select payload from metaontoos_ontology.recognition_tasks where workspace_id=${config.workspaceId} and id=${id}`;assert.deepEqual(rows[0].payload,fresh);
   const originals=await tx`select id,sha256,original from metaontoos_ontology.recognition_attachments where workspace_id=${config.workspaceId} and task_id=${id}`;
   for(const original of originals){assert.equal(createHash('sha256').update(original.original).digest('hex'),original.sha256);assert.equal(fresh.files.find(file=>file.id===original.id)?.sha256,original.sha256);}
  }
  const saved=await model(),stored=await tx`select snapshot from metaontoos_ontology.workspaces where id=${config.workspaceId}`;assert.deepEqual(stored[0].snapshot,saved);
 });report.checks.push('fresh API and scoped PostgreSQL model/tasks/original-byte hashes match');}finally{await sql.end();}
 assert.deepEqual(report.pageErrors,[]);
}catch(e){report.error=String(e.message).replace(/([?&](?:token|secret|key|password|auth)[^=]*=)[^&\s"']+/gi,'$1[redacted]');await shot('failure.png').catch(()=>{});console.error(report.error);process.exitCode=1;}
finally{report.finishedAt=new Date().toISOString();await writeFile(resolve(output,'browser-report.json'),JSON.stringify(report,null,2)+'\n');await browser.close();}
