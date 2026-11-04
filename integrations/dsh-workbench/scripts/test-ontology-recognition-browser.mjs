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
async function editCandidate(id){const card=candidate(id);await card.waitFor();const button=card.getByRole('button',{name:/^编辑候选 /});if(await button.count())await button.click();}
let restoredConfirmation=false;
async function check(name,run){await run();report.checks.push(name);console.log('PASS '+name);}
async function api(path,method='GET',body){return page.evaluate(async({path,method,body,prefix})=>{const r=await fetch(prefix+path,{method,credentials:'same-origin',headers:body===undefined?{}:{'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,body:await r.json()};},{path,method,body,prefix});}
async function getTask(id){const result=await api('/recognition/tasks/'+id);assert.equal(result.status,200);return result.body;}
async function model(){const result=await api('/model');assert.equal(result.status,200);return result.body;}
async function shot(name){try{await page.screenshot({path:resolve(output,name)});report.screenshots.push(name);}catch(error){report.screenshotErrors??=[];report.screenshotErrors.push({name,message:error instanceof Error?error.message:String(error)});}}
async function upload(name){
 const fresh=dialog().getByRole('button',{name:'新建识别',exact:true});if(await fresh.count())await fresh.click();
 const extra=name==='devices.csv'?Array.from({length:41},(_,index)=>{const number=index+3;return `D${String(number).padStart(3,'0')},分页设备${number},L${String(number).padStart(3,'0')}`;}).join('\n'):'';
 const input=live?{name:'devices.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:await readFile(resolve(root,'../../backend/tests/fixtures/recognition-equipment.xlsx'))}:{name,mimeType:'text/csv',buffer:Buffer.from('设备编码,设备名称,位置编码\nD001,压缩机,L001\nD002,泵,L002\n'+extra)};
 await dialog().getByLabel('选择识别文件',{exact:true}).setInputFiles(input);
 const response=page.waitForResponse(r=>new URL(r.url()).pathname===prefix+'/recognition/tasks'&&r.request().method()==='POST');
 await dialog().getByRole('button',{name:'上传并解析',exact:true}).click();const r=await response;assert.equal(r.status(),200);const t=await r.json();if(live)assert.equal(t.files[0].format,'xlsx');
 await dialog().getByRole('heading',{name:'解析预览与有效范围',exact:true}).waitFor();return t;
}
async function clearRecognitionBuffers(){await page.evaluate(()=>{for(const key of Object.keys(sessionStorage))if(key.includes(':recognition:'))sessionStorage.removeItem(key);});}
async function closeReview(){await dialog().getByRole('button',{name:'关闭识别审核',exact:true}).click();await dialog().waitFor({state:'hidden'});}
async function goAI(){const next=dialog().getByRole('button',{name:'下一步：AI 分析',exact:true});if(await next.count())await next.click();}
async function analyze(t){
 await goAI();
 await dialog().getByLabel('识别要求',{exact:true}).fill('请识别一个设备对象，仅使用普通文本属性。所有建议须附准确来源依据，不要枚举、语义引用或关系。');
 const endpoint=prefix+'/recognition/tasks/'+t.id+'/start';
 const response=page.waitForResponse(r=>new URL(r.url()).pathname===endpoint&&r.request().method()==='POST',{timeout:20000});
 if(!live){
  let progressOutages=2;
  await page.route('**/recognition/tasks/'+t.id,route=>progressOutages-->0?route.fulfill({status:503,json:{message:'隔离验收：进度连接暂时中断'}}):route.continue());
  await page.route('**/recognition/tasks/'+t.id+'/start',async route=>{
   const started=await route.fetch();assert.equal(started.status(),200);
   return route.fulfill({status:503,json:{message:'隔离验收：启动响应丢失，后台任务已接收'}});
  });
 }
 await dialog().getByRole('button',{name:'开始 AI 分析',exact:true}).click();
 const settled=await response;assert.equal(settled.status(),live?200:503);
 if(!live){await page.unroute('**/recognition/tasks/'+t.id+'/start');await dialog().getByText('连接暂时中断，正在自动恢复分析进度。文档与任务已保存，无需重复分析。',{exact:true}).waitFor();}
 await dialog().getByRole('heading',{name:'人工确认',exact:true}).waitFor({timeout:620000});
 if(!live)await page.unroute('**/recognition/tasks/'+t.id);
 const task=await getTask(t.id);
 assert.equal(task.status,'ready',task.error?.message);assert.equal(task.runs.length,t.runs.length+1,'a lost start response must never repeat inference');
 return task;
}
async function choose(id){const resume=dialog().getByRole('button',{name:'继续处理其余候选',exact:true});if(await resume.count())await resume.click();await candidate(id).getByRole('checkbox').first().check();}
async function adopt(){
 const confirm=dialog().getByRole('button',{name:'确认审核，下一步',exact:true});
 if(await confirm.count()){
  const before=(await model()).revision;
  const response=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/draft')&&r.request().postDataJSON()?.step===4);
  await confirm.click();const saved=await response;
  assert.equal((await model()).revision,before,'human confirmation must leave ontology unchanged');
  if(saved.status()!==200)return saved;
  const draft=await saved.json();assert.equal(draft.workflow.step,4);assert.equal(draft.workflow.status,'draft');assert.ok(draft.workflow.confirmation.requestId);
  if(!restoredConfirmation){
   await check('confirmed draft resumes after edit-buffer loss without committing or changing its request',async()=>{
    await closeReview();await clearRecognitionBuffers();await page.evaluate(id=>{location.hash='ontology-recognition='+id;},draft.id);await dialog().getByRole('region',{name:'第四步确认入库',exact:true}).waitFor();
    assert.deepEqual((await getTask(draft.id)).workflow.confirmation,draft.workflow.confirmation);assert.equal((await model()).revision,before);
   });restoredConfirmation=true;
  }
  assert.equal(await dialog().getByLabel('候选名称',{exact:true}).count(),0,'the final step shows the confirmed summary');
  await shot('confirm-desktop.png');
 }
 const response=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/adopt'));
 await dialog().getByRole('button',{name:/^确认入库/}).click();return response;
}
try{
 await check('unadmitted browser cannot access or create recognition tasks',async()=>{const stranger=await browser.newContext();try{for(const [method,url] of [['GET',prefix+'/recognition/tasks'],['POST',prefix+'/recognition/tasks']]){const r=await stranger.request.fetch(runtime.origin+url,{method,...(method==='POST'?{data:{entry:'upload',files:[]}}:{})});assert.ok([401,403].includes(r.status()));}}finally{await stranger.close();}});await page.goto(runtime.entryUrl);await page.waitForLoadState('networkidle');const preview=page.getByRole('button',{name:'进入本地预览',exact:true});try{await preview.waitFor({timeout:5000});await preview.click();}catch{}await dismissNativeSetup(page);
 await page.getByTestId('metaontoos-center-ONTO').click();await page.getByRole('button',{name:'既有建模'}).first().click();await page.getByTestId('ontology-frontend').waitFor();await page.getByRole('button',{name:'上传文档识别',exact:true}).click();await dialog().waitFor();
 await check('one file control and four ordered steps block analysis and database commit before parsing',async()=>{
  assert.equal(await dialog().locator('input[type=file]').count(),1);
  const steps=dialog().getByRole('navigation',{name:'文档识别步骤',exact:true});await steps.waitFor();
  assert.equal(await steps.getByRole('button').count(),4);
  assert.equal(await steps.getByRole('button',{name:/^第2步/}).isEnabled(),false);
  assert.equal(await steps.getByRole('button',{name:/^第4步/}).isEnabled(),false);
  assert.equal(await dialog().getByRole('button',{name:'上传新文件',exact:true}).count(),0);
  assert.equal(await dialog().getByRole('button',{name:/^确认入库/}).count(),0);
 });
 await check('closing selected files creates a parsed draft and unstarted AI inputs survive reload',async()=>{
  const revision=(await model()).revision;
  await dialog().getByLabel('选择识别文件',{exact:true}).setInputFiles({name:'draft-only.csv',mimeType:'text/csv',buffer:Buffer.from('设备,编码\n泵,D001\n')});
  const response=page.waitForResponse(r=>new URL(r.url()).pathname===prefix+'/recognition/tasks'&&r.request().method()==='POST');
  await dialog().getByRole('button',{name:'保存草稿并关闭',exact:true}).click();const parsed=await (await response).json();await dialog().waitFor({state:'hidden'});
  const saved=await getTask(parsed.id);assert.equal(saved.workflow.status,'draft');assert.equal(saved.workflow.step,1);assert.equal(saved.runs.length,0);
  await page.evaluate(id=>{location.hash='ontology-recognition='+id;},parsed.id);await dialog().getByRole('heading',{name:'解析预览与有效范围',exact:true}).waitFor();await goAI();
  const instructions='未开始 AI 分析时保存的业务要求';await dialog().getByLabel('识别要求',{exact:true}).fill(instructions);await closeReview();
  const paused=await getTask(parsed.id);assert.equal(paused.workflow.step,2);assert.equal(paused.workflow.instructions,instructions);assert.equal(paused.runs.length,0);
  await clearRecognitionBuffers();await page.evaluate(id=>{location.hash='ontology-recognition='+id;},parsed.id);await dialog().getByLabel('识别要求',{exact:true}).waitFor();assert.equal(await dialog().getByLabel('识别要求',{exact:true}).inputValue(),instructions);
  await page.route('**/recognition/tasks/*/draft',route=>route.fulfill({status:503,json:{code:'ACCEPTANCE_OFFLINE',message:'隔离验收保存不可用'}}));
  const newer='刷新前尚未同步的 AI 分析要求';await dialog().getByLabel('识别要求',{exact:true}).fill(newer);await page.reload();await page.waitForLoadState('networkidle');await dismissNativeSetup(page);await dialog().getByLabel('识别要求',{exact:true}).waitFor();assert.equal(await dialog().getByLabel('识别要求',{exact:true}).inputValue(),newer);
  await page.unroute('**/recognition/tasks/*/draft');const flushed=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/draft')&&r.request().postDataJSON()?.instructions===newer);await dialog().getByRole('button',{name:'保存草稿',exact:true}).click();assert.equal((await flushed).status(),200);assert.equal((await getTask(parsed.id)).workflow.instructions,newer);assert.equal((await model()).revision,revision);
 });
 let t;
 await check('actual upload and persisted parse preview; inference is explicit',async()=>{
  t=await upload('devices.csv');assert.equal(t.status,'parsed');assert.equal(t.candidates.length,0);assert.ok(t.files[0].tables[0].rows.length);
  await dialog().getByRole('columnheader',{name:'源行',exact:true}).waitFor();assert.equal((await getTask(t.id)).runs.length,0);await shot('parse-desktop.png');
  await dialog().getByLabel(/ 起始行$/).fill('2');
  const prepared=page.waitForResponse(response=>new URL(response.url()).pathname.endsWith('/'+t.id+'/prepare'));
  await dialog().getByRole('button',{name:'应用表头与范围',exact:true}).click();assert.equal((await prepared).status(),200);
  assert.equal((await getTask(t.id)).selections[0].rowStart,2);
  await dialog().getByRole('button',{name:'下一步：AI 分析',exact:true}).waitFor({state:'visible'});
 });
 if(!live)await check('selected non-first columns align source headers and displayed cells',async()=>{
  const apply=async()=>{const prepared=page.waitForResponse(response=>new URL(response.url()).pathname.endsWith('/'+t.id+'/prepare'));await dialog().getByRole('button',{name:'应用表头与范围',exact:true}).click();assert.equal((await prepared).status(),200);};
  await dialog().getByLabel(/ 起始列$/).fill('2');await apply();
  const table=dialog().getByRole('table').first();await table.locator('thead th').nth(3).waitFor({state:'detached'});await table.getByRole('columnheader',{name:/设备名称/}).waitFor();
  assert.deepEqual(await table.locator('tbody tr').filter({has:page.getByRole('cell',{name:'2',exact:true})}).locator('td').allTextContents(),['2','压缩机','L001']);
  await dialog().getByLabel(/ 起始列$/).fill('1');await apply();
 });
 await check('explicit inference and editable evidence-backed candidates',async()=>{t=await analyze(t);assert.equal(t.status,'ready');assert.ok(t.candidates.length);assert.ok(t.candidates.every(c=>c.evidence.length));report.upload={taskId:t.id,files:t.files.map(({id,name,format,sha256})=>({id,name,format,sha256})),execution:t.runs.findLast(run=>run.status==='succeeded').result.execution};await dialog().getByText(/来源依据/).first().waitFor();await candidate(t.candidates[0].id).scrollIntoViewIfNeeded();await shot('review-desktop.png');});
 await check('candidate review list supports bulk selection and compact editing',async()=>{const boxes=dialog().locator('[data-candidate-id] > .moo-recognition-candidate-row > input[type=checkbox]');await dialog().getByRole('button',{name:'全选待确认',exact:true}).click();assert.equal(await boxes.count(),t.candidates.length);assert.ok((await boxes.evaluateAll(nodes=>nodes.every(node=>node.checked))),'select all must check every pending candidate');assert.equal(await dialog().getByLabel('候选名称',{exact:true}).count(),0,'bulk selection must not open every editor');await dialog().getByRole('button',{name:/^一键确认全部/}).waitFor();await dialog().getByRole('button',{name:'清空选择',exact:true}).click();assert.ok((await boxes.evaluateAll(nodes=>nodes.every(node=>!node.checked))),'clear must uncheck every candidate');});
 if(!live)await check('new candidate generation replaces stale review edits despite reused candidate ids',async()=>{
  const original=t.candidates.find(value=>value.kind==='object');await editCandidate(original.id);await candidate(original.id).getByLabel('候选名称',{exact:true}).fill('旧识别的未提交编辑');await choose(original.id);
  await closeReview();
  t=await getTask(t.id);
  const result=structuredClone(t.runs.findLast(run=>run.status==='succeeded').result);result.candidates.find(value=>value.id===original.id).definition.name='重新识别的设备候选';
  const submitted=await api('/recognition/tasks/'+t.id+'/candidates','POST',{revision:t.revision,result});assert.equal(submitted.status,200);t=submitted.body;
  await page.evaluate(id=>{location.hash='ontology-recognition='+id;},t.id);await dialog().waitFor();
 await editCandidate(original.id);await candidate(original.id).getByLabel('候选名称',{exact:true}).waitFor();assert.equal(await candidate(original.id).getByLabel('候选名称',{exact:true}).inputValue(),'重新识别的设备候选');assert.equal(await candidate(original.id).getByRole('checkbox').first().isChecked(),false);
 });
 const chosen=t.candidates.find(c=>c.kind==='object');assert.ok(chosen,'Model must return an object candidate');const edited='人工审核设备';
 await editCandidate(chosen.id);await candidate(chosen.id).getByLabel('候选名称',{exact:true}).fill(edited);await choose(chosen.id);await candidate(chosen.id).locator('details').scrollIntoViewIfNeeded();await shot('review-evidence.png');await page.setViewportSize({width:390,height:844});for(const theme of ['light','dark']){await page.emulateMedia({colorScheme:theme});await candidate(chosen.id).getByLabel('候选名称',{exact:true}).scrollIntoViewIfNeeded();await shot('mobile-review-'+theme+'.png');}await page.setViewportSize({width:1440,height:1000});await page.emulateMedia({colorScheme:'light'});
 await check('server draft restores review after recognition edit buffers are cleared and reload',async()=>{const revision=(await model()).revision;await closeReview();const saved=await getTask(t.id);assert.equal(saved.workflow.status,'draft');assert.equal(saved.workflow.step,3);assert.equal(saved.workflow.review.edits[chosen.id].name,edited);assert.deepEqual(saved.workflow.review.selected,[chosen.id]);assert.equal((await model()).revision,revision);await clearRecognitionBuffers();await page.evaluate(id=>{location.hash='ontology-recognition='+encodeURIComponent(id);},t.id);await dialog().waitFor();await editCandidate(chosen.id);await candidate(chosen.id).getByLabel('候选名称',{exact:true}).waitFor();assert.equal(await candidate(chosen.id).getByLabel('候选名称',{exact:true}).inputValue(),edited);await page.reload();await page.waitForLoadState('networkidle');await dismissNativeSetup(page);await dialog().waitFor();await editCandidate(chosen.id);await candidate(chosen.id).getByLabel('候选名称',{exact:true}).waitFor();assert.equal(await candidate(chosen.id).getByLabel('候选名称',{exact:true}).inputValue(),edited);assert.equal(await candidate(chosen.id).getByRole('checkbox').first().isChecked(),true);});
 await check('fast refresh and failed autosave retain unsynchronized manual edits',async()=>{
  const revision=(await model()).revision;
  await page.route('**/recognition/tasks/*/draft',route=>route.fulfill({status:503,json:{code:'ACCEPTANCE_OFFLINE',message:'隔离验收保存不可用'}}));
  await editCandidate(chosen.id);await candidate(chosen.id).getByLabel('候选名称',{exact:true}).fill('快速刷新保留的编辑');await page.reload();await page.waitForLoadState('networkidle');await dismissNativeSetup(page);await editCandidate(chosen.id);await candidate(chosen.id).getByLabel('候选名称',{exact:true}).waitFor();assert.equal(await candidate(chosen.id).getByLabel('候选名称',{exact:true}).inputValue(),'快速刷新保留的编辑');
  const failed=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/draft')&&r.status()===503);await editCandidate(chosen.id);await candidate(chosen.id).getByLabel('候选名称',{exact:true}).fill('保存失败后保留的编辑');await failed;
  assert.equal((await getTask(t.id)).workflow.review.edits[chosen.id].name,edited);
  await page.reload();await page.waitForLoadState('networkidle');await dismissNativeSetup(page);await editCandidate(chosen.id);await candidate(chosen.id).getByLabel('候选名称',{exact:true}).waitFor();assert.equal(await candidate(chosen.id).getByLabel('候选名称',{exact:true}).inputValue(),'保存失败后保留的编辑');
  await page.unroute('**/recognition/tasks/*/draft');await editCandidate(chosen.id);await candidate(chosen.id).getByLabel('候选名称',{exact:true}).fill(edited);const saved=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/draft')&&r.status()===200);await dialog().getByRole('button',{name:'保存草稿',exact:true}).click();await saved;assert.equal((await getTask(t.id)).workflow.review.edits[chosen.id].name,edited);assert.equal((await model()).revision,revision);
 });
 await check('uncertain response preserves identical adoption payload and request id',async()=>{const baseRevision=(await model()).revision;let fail=true;await page.route('**/recognition/tasks/*/adopt',async route=>{if(fail){fail=false;const committed=await route.fetch();assert.equal(committed.status(),200);return route.fulfill({status:503,json:{code:'ACCEPTANCE_UNAVAILABLE',message:'隔离验收服务暂不可用，请重试'}});}return route.continue();});assert.equal((await adopt()).status(),503);await dialog().getByRole('button',{name:/^确认入库/}).scrollIntoViewIfNeeded();await shot('adoption-retained-retry.png');await dialog().getByRole('alert').first().waitFor();await candidate(chosen.id).getByText(edited,{exact:true}).waitFor();assert.equal((await adopt()).status(),200);assert.deepEqual(calls.at(-1),calls.at(-2));await candidate(chosen.id).getByText('已采纳',{exact:true}).waitFor();await page.unroute('**/recognition/tasks/*/adopt');const saved=await model();assert.equal(saved.revision,baseRevision+1);assert.equal(saved.model.working.objects.find(o=>o.id===chosen.definition.id)?.name,edited);assert.equal(saved.model.releases.some(r=>r.objectId===chosen.definition.id),false);});
 if(!live){
  await check('partial adoption, endpoint validation and explicit stale-model acknowledgement',async()=>{await choose('candidate-relation');await dialog().getByText(/关系端点需已存在或同时选中/).waitFor();assert.equal(await dialog().getByRole('button',{name:'确认审核，下一步',exact:true}).isEnabled(),false);await choose('candidate-location');const before=await model();const modified=structuredClone(before.model);modified.working.objects.find(o=>o.id===chosen.definition.id).description='隔离并发修改';const saved=await api('/model','PUT',{model:modified,revision:before.revision});assert.equal(saved.status,200);assert.equal((await adopt()).status(),409);await dialog().getByRole('checkbox',{name:'已核对模型变化',exact:true}).waitFor();assert.equal(await dialog().getByRole('button',{name:'确认审核，下一步',exact:true}).isEnabled(),false);assert.equal(await candidate('candidate-location').getByRole('checkbox').first().isChecked(),true);await dialog().getByRole('checkbox',{name:'已核对模型变化',exact:true}).check();assert.equal((await adopt()).status(),200);await candidate('candidate-relation').getByText('已采纳',{exact:true}).waitFor();assert.equal(calls.at(-1).acknowledgeModelChange,true);assert.deepEqual(calls.at(-1).selections.map(s=>s.candidateId).sort(),['candidate-location','candidate-relation']);await choose('candidate-semantic');assert.equal((await adopt()).status(),200);await candidate('candidate-semantic').getByText('已采纳',{exact:true}).waitFor();assert.ok((await model()).model.semantics.items.some(i=>i.id===t.candidates.find(c=>c.kind==='semantic').definition.id&&i.draft));});
  await check('inference failure and persisted cancellation remain recoverable',async()=>{const failed=await upload('inference-failure.csv');await goAI();await dialog().getByRole('button',{name:'开始 AI 分析',exact:true}).click();await dialog().getByRole('button',{name:'重试 AI 分析',exact:true}).waitFor();assert.equal((await getTask(failed.id)).status,'failed');assert.equal(await dialog().locator('[data-candidate-id]').count(),0);const cancel=await upload('inference-cancel.csv');await goAI();await dialog().getByRole('button',{name:'开始 AI 分析',exact:true}).click();await dialog().getByRole('button',{name:'取消识别',exact:true}).click();await dialog().getByRole('button',{name:'重试 AI 分析',exact:true}).waitFor();assert.equal((await getTask(cancel.id)).status,'cancelled');assert.equal((await getTask(cancel.id)).candidates.length,0);});
 }
 await check('modal focus isolation, mobile and light/dark themes',async()=>{await page.evaluate(()=>document.querySelector('.moo-ontology-background button')?.focus());await page.keyboard.press('Tab');assert.equal(await dialog().evaluate(e=>e.contains(document.activeElement)),true);assert.equal(await page.locator('.moo-ontology-background').evaluate(e=>e.inert),true);await page.getByTestId('metaontoos-chat-dock').waitFor({state:'hidden'});await page.setViewportSize({width:390,height:844});for(const theme of ['light','dark']){await page.emulateMedia({colorScheme:theme});await shot('mobile-'+theme+'.png');assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));}await page.setViewportSize({width:1440,height:1000});});
 await check('existing manual creation remains available and single official composer',async()=>{await closeReview();await page.getByRole('button',{name:'+ 创建',exact:true}).click();const manual=page.getByTestId('object-creation');await manual.waitFor();await shot('manual-creation.png');await manual.locator('input[name=name]').fill('保留手动输入');await page.evaluate(id=>{location.hash='ontology-recognition='+id;},t.id);assert.equal(await dialog().count(),0);assert.equal(await manual.locator('input[name=name]').inputValue(),'保留手动输入');const close=manual.getByRole('button',{name:/关闭/}).first();await close.click();await page.getByTestId('object-draft-inbox').getByRole('button',{name:'关闭草稿箱',exact:true}).last().click();await page.getByRole('button',{name:'继续打开文档识别任务',exact:true}).click();await dialog().waitFor();await closeReview();assert.ok(await page.locator('[data-conversation-content] [contenteditable="true"]').count()<=1);});
 if(!live)await check('unpublished adopted file previews its real rows by default without creating bindings or bypassing publication',async()=>{
  // The manual-creation check leaves the model workspace active; the adopted object
  // lives in the existing-modeling tree, so open that page before selecting it.
  if(!(await page.getByTestId('ontology-frontend').count())){await page.getByRole('button',{name:'既有建模'}).first().click();await page.getByTestId('ontology-frontend').waitFor();}
  const before=await model();await page.getByRole('button',{name:'选择'+edited,exact:true}).click();
  const response=page.waitForResponse(r=>new URL(r.url()).pathname===prefix+'/modeling/preview'&&r.request().postDataJSON()?.request?.objectId===chosen.definition.id&&r.request().postDataJSON()?.request?.mode==='local');
  await page.getByRole('tab',{name:'数据预览',exact:true}).click();const read=await response;assert.equal(read.status(),200);const value=await read.json();
  assert.equal(value.localData.files[0].retrieval,'database');assert.deepEqual(value.localData.files[0].tables[0].rows[1].values,['D001','压缩机','L001']);
  assert.deepEqual(value.localData.files[0].tables[0].pagination,{page:1,pageSize:20,totalRows:43,totalPages:3,scope:'original'});
  await page.getByRole('cell',{name:'压缩机',exact:true}).waitFor();await shot('local-data-preview.png');
  let pageOutage=true;
  await page.route('**/modeling/preview',route=>pageOutage&&route.request().postDataJSON()?.request?.pagination?.target?(pageOutage=false,route.fulfill({status:503,json:{message:'隔离分页读取暂不可用'}})):route.continue());
  await page.getByRole('button',{name:'CSV下一页',exact:true}).click();await page.getByText('隔离分页读取暂不可用',{exact:true}).waitFor();
  assert.equal(await page.getByRole('cell',{name:'D001',exact:true}).count(),0,'failed page reads must not leave old records labelled as the new page');
  await page.getByRole('button',{name:'重试此页',exact:true}).click();await page.getByRole('cell',{name:'D021',exact:true}).waitFor();
  await page.unroute('**/modeling/preview');await page.getByText('第 2 / 3 页',{exact:true}).waitFor();await shot('local-data-page-two.png');
  await page.getByRole('button',{name:'CSV末页',exact:true}).click();await page.getByRole('cell',{name:'D043',exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'CSV下一页',exact:true}).isEnabled(),false);
  await page.getByLabel('CSV每页条数',{exact:true}).selectOption('50');await page.getByRole('cell',{name:'D001',exact:true}).waitFor();await page.getByText('第 1 / 1 页',{exact:true}).waitFor();
  await page.getByLabel('预览方式',{exact:true}).selectOption('published');await page.getByText('尚无正式发布版本',{exact:true}).waitFor();
  await page.getByLabel('预览方式',{exact:true}).selectOption('local');await page.getByRole('cell',{name:'压缩机',exact:true}).waitFor();
  await page.setViewportSize({width:390,height:844});for(const theme of ['light','dark']){await page.emulateMedia({colorScheme:theme});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await shot('local-data-preview-mobile-'+theme+'.png');}
  await page.setViewportSize({width:1440,height:1000});await page.emulateMedia({colorScheme:'light'});assert.deepEqual(await model(),before);
  report.localDataPreview={objectId:chosen.definition.id,mode:value.mode,totalRows:43,pageSize:20,pages:3,pageTwo:true,lastPage:true,pageSizeChange:true,failedPageRetry:true,publicationRequired:false,modelUnchanged:true};
 });
 if(!live)await check('overview source count, strict version codes and formal file pages use the persisted dataset after reload',async()=>{
  await page.getByRole('tab',{name:'概览',exact:true}).click();await page.getByRole('button',{name:'1 来源绑定 →',exact:true}).waitFor();
  await page.getByRole('tab',{name:'版本',exact:true}).click();await page.getByRole('button',{name:'核对并发布本体',exact:true}).click();
  const publication=page.getByRole('dialog',{name:'本体发布核对',exact:true});await publication.getByLabel('发布版本',{exact:true}).fill('任意版本');await publication.getByLabel('生效范围',{exact:true}).fill('隔离验收');await publication.getByLabel('发布变更说明',{exact:true}).fill('读取同一数据库数据集');
  await publication.getByRole('button',{name:'核对当前保存内容',exact:true}).click();await publication.getByRole('heading',{name:/^核对结果/}).waitFor();
  assert.equal(await publication.getByLabel('发布版本',{exact:true}).getAttribute('aria-invalid'),'true');assert.equal(await publication.getByRole('button',{name:'确认正式发布',exact:true}).isEnabled(),false);
  await publication.getByLabel('发布版本',{exact:true}).fill('1.0.0');await publication.getByRole('button',{name:'确认正式发布',exact:true}).click();await publication.waitFor({state:'hidden'});
  await page.reload();await page.waitForLoadState('networkidle');await dismissNativeSetup(page);await page.getByRole('button',{name:'本体中心',exact:true}).click();
  if(!(await page.getByTestId('ontology-frontend').count())){await page.getByRole('button',{name:'既有建模'}).first().click();await page.getByTestId('ontology-frontend').waitFor();}
  await page.getByRole('button',{name:'选择'+edited,exact:true}).click();
  await page.getByRole('tab',{name:'数据预览',exact:true}).click();await page.getByRole('cell',{name:'D001',exact:true}).waitFor();assert.equal(await page.getByLabel('预览方式',{exact:true}).inputValue(),'published');
  const response=page.waitForResponse(r=>new URL(r.url()).pathname===prefix+'/modeling/preview'&&r.request().postDataJSON()?.request?.pagination?.page===2);
  await page.getByRole('button',{name:'CSV下一页',exact:true}).click();const read=await response,value=await read.json();assert.equal(value.mode,'published');assert.equal(value.modelVersion,'1.0.0');assert.equal(value.localData.files[0].retrieval,'database');assert.deepEqual(value.sources,[]);await page.getByRole('cell',{name:'D021',exact:true}).waitFor();await shot('published-data-page-two.png');
  await page.getByRole('button',{name:'CSV末页',exact:true}).click();await page.getByRole('cell',{name:'D043',exact:true}).waitFor();await page.getByLabel('CSV每页条数',{exact:true}).selectOption('50');await page.getByText('第 1 / 1 页',{exact:true}).waitFor();
  await page.setViewportSize({width:390,height:844});await page.emulateMedia({colorScheme:'dark'});await shot('published-data-mobile-dark.png');assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.setViewportSize({width:1440,height:1000});await page.emulateMedia({colorScheme:'light'});
  report.publishedDataPreview={version:'1.0.0',databaseOnly:true,pageTwo:true,lastPage:true,pageSizeChange:true,reloadReadback:true};
 });
 if(live)await verifyNativeRecognition({page,runtime,api,check,shot,report});
 const sql=createRequire(resolve(root,'../../backend/package.json'))('postgres')(config.databaseUrl,{max:1,onnotice:()=>{}});try{await sql.begin(async tx=>{
  await tx`select set_config('metaontoos.workspace_id',${config.workspaceId},true),set_config('metaontoos.operator_id',${config.operatorId},true)`;
  report.readback={tasks:[]};
  for(const id of [t.id,...(report.native?[report.native.taskId]:[])]){
   const fresh=await getTask(id),rows=await tx`select payload from metaontoos_ontology.recognition_tasks where workspace_id=${config.workspaceId} and id=${id}`;assert.deepEqual(rows[0].payload,fresh);
   assert.equal(fresh.workflow.status,'completed');assert.equal(fresh.workflow.step,4);report.readback.tasks.push({id,status:fresh.workflow.status,step:fresh.workflow.step,adoptedCandidateIds:fresh.workflow.adoptedCandidateIds});
   const originals=await tx`select id,sha256,storage_key from metaontoos_ontology.recognition_attachments where workspace_id=${config.workspaceId} and task_id=${id}`;
   for(const original of originals){assert.equal(original.storage_key,`${config.workspaceId}/${original.sha256}`);assert.equal(fresh.files.find(file=>file.id===original.id)?.sha256,original.sha256);}
   if(originals.length){const hashes=[...new Set(originals.map(original=>original.sha256))];const registered=await tx`select sha256 from metaontoos_storage.objects where workspace_id=${config.workspaceId} and sha256 in ${tx(hashes)}`;assert.equal(registered.length,hashes.length);}
  }
  const saved=await model(),stored=await tx`select snapshot from metaontoos_ontology.workspaces where id=${config.workspaceId}`;assert.deepEqual(stored[0].snapshot,saved);report.readback.modelRevision=saved.revision;report.readback.snapshotSha256=createHash('sha256').update(JSON.stringify(saved)).digest('hex');
 });report.checks.push('fresh API and scoped PostgreSQL model/tasks/storage-key hashes match');}finally{await sql.end();}
 assert.deepEqual(report.pageErrors,[]);
}catch(e){report.error=String(e.message).replace(/([?&](?:token|secret|key|password|auth)[^=]*=)[^&\s"']+/gi,'$1[redacted]');await shot('failure.png').catch(()=>{});console.error(report.error);process.exitCode=1;}
finally{report.finishedAt=new Date().toISOString();await writeFile(resolve(output,'browser-report.json'),JSON.stringify(report,null,2)+'\n');await browser.close();}
