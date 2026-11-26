// Round 6 / A1 — draft object type created in the ontology workbench, saved, page reloaded,
// then read back through the UI version directory and the kernel API.
// Isolation: new model id acceptance-r6-a1-<ts>, version 1; never touches local-ontology.
import {readAccount,readBackendConfig,launch,ensureOut,netLog,shot,login,openOntologyCenter,openNewModelEditor,gotoWorkbenchNav,setModelIdentity,createObjectViaWizard,saveDraft,kernelGet,writeJson,delay,cookieNames,definitionView} from './round6-ontology-lib.mjs';

await ensureOut();
const account=await readAccount();
const config=await readBackendConfig();
const stamp=new Date().toISOString().replace(/[-:T]/g,'').slice(0,14);
const MODEL_ID=`acceptance-r6-a1-${stamp}`;
const VERSION='1';
const OBJECT={name:'验收设备对象',key:`r6-a1-device-${stamp}`,identifier:'以设备编号作为统一对象标识',lifecycle:'有效、停用',description:'A1 草稿保存刷新验收对象'};
const started=new Date().toISOString();
const {browser,context,page}=await launch();
const net=netLog(page);
const report={item:'A1',started,modelId:MODEL_ID,version:VERSION,object:OBJECT,steps:[],evidence:{screenshots:[]},status:'FAIL'};
const step=async(name,fn)=>{const t=Date.now();try{const detail=await fn();report.steps.push({name,ok:true,ms:Date.now()-t,detail});return detail;}catch(e){report.steps.push({name,ok:false,ms:Date.now()-t,error:String(e?.message??e)});throw e;}};

try{
 report.steps.push({name:'identity',ok:true,detail:{webOrigin:account.origin,backendOrigin:config.backendOrigin,workspaceId:config.workspaceId}});
 await step('login',async()=>{
  const url=await login(page,account);
  const cookies=await context.cookies();
  report.evidence.cookieNames=cookieNames(cookies);
  return {url,hasSessionCookie:cookies.some(c=>c.name==='metaontoos_session')};
 });
 await step('open-ontology-center',async()=>{await openOntologyCenter(page);report.evidence.screenshots.push(await shot(page,'10-a1-01-landing.png'));return (await page.locator('[aria-label="本体列表"]').innerText()).replace(/\s+/g,' ').slice(0,300);});
 const before=await step('read-active-before',async()=>{const r=await kernelGet(page,'/models/active');return {status:r.status,modelId:r.json?.modelId,version:r.json?.version,digest:r.json?.digest};});
 report.evidence.activeBefore=before;
 await step('new-model',async()=>{await openNewModelEditor(page);return true;});
 const identity=await step('set-model-identity',async()=>setModelIdentity(page,MODEL_ID,VERSION));
 report.evidence.identity=identity;
 await step('create-object-wizard',async()=>{
  const created=await createObjectViaWizard(page,OBJECT);
  const body=(await page.locator('body').innerText()).replace(/\s+/g,' ');
  report.evidence.wizardNotice=body.includes('本体对象已加入当前编辑会话')?'本体对象已加入当前编辑会话；保存后写入语义内核，尚未发布。':null;
  return {created,wizardNotice:report.evidence.wizardNotice};
 });
 const saved=await step('save-draft',async()=>{
  const result=await saveDraft(page);
  report.evidence.screenshots.push(await shot(page,'10-a1-02-draft-saved.png'));
  return result;
 });
 report.evidence.save= saved;
 const firstRead=await step('kernel-read-draft',async()=>{
  const r=await kernelGet(page,`/models/${encodeURIComponent(MODEL_ID)}/versions/${VERSION}`);
  return {status:r.status,record:r.json,view:definitionView(r.json)};
 });
 report.evidence.firstRead=firstRead;
 await step('reload-page',async()=>{
  await page.reload({waitUntil:'domcontentloaded',timeout:60000});
  await delay(2500);
  const body=(await page.locator('body').innerText()).replace(/\s+/g,' ');
  report.evidence.screenshots.push(await shot(page,'10-a1-03-after-reload.png'));
  return {url:page.url(),snippet:body.slice(0,500)};
 });
 const afterReloadRead=await step('kernel-read-after-reload',async()=>{
  await openOntologyCenter(page);
  const r=await kernelGet(page,`/models/${encodeURIComponent(MODEL_ID)}/versions/${VERSION}`);
  return {status:r.status,view:definitionView(r.json)};
 });
 report.evidence.afterReloadRead=afterReloadRead;
 const reopened=await step('ui-reopen-from-directory',async()=>{
  await openNewModelEditor(page);
  await gotoWorkbenchNav(page,'版本与发布');
  const section=page.locator(`section[aria-label="本体 ${MODEL_ID}"]`);
  await section.waitFor({state:'visible',timeout:45000});
  const sectionText=(await section.innerText()).replace(/\s+/g,' ');
  report.evidence.screenshots.push(await shot(page,'10-a1-04-version-directory.png'));
  await section.getByRole('button',{name:'打开本体'}).click({timeout:30000});
  await page.locator('[data-testid="ontology-kernel-workbench"]').waitFor({state:'visible',timeout:45000});
  await delay(1500);
  await gotoWorkbenchNav(page,'对象目录');
  const body=(await page.locator('body').innerText()).replace(/\s+/g,' ');
  report.evidence.screenshots.push(await shot(page,'10-a1-05-reopened-object.png'));
  return {directorySection:sectionText.slice(0,600),statusText:body.match(/版本\s*1\s*·\s*[^·]+·\s*[^ ]+/)?.[0]||null,objectVisible:body.includes(OBJECT.name),snippet:body.slice(0,900)};
 });
 report.evidence.reopened=reopened;
 report.evidence.definitionDigest=firstRead?.view?.digest;
 report.evidence.objectTypes=firstRead?.view?.objectTypes;
 const objectPresent=(firstRead?.view?.objectTypes||[]).some(t=>t.id===OBJECT.key||t.key===OBJECT.key||t.name===OBJECT.name);
 report.evidence.criteria={
  saveReturnedDraft: saved?.clicked===true && firstRead?.record?.status==='draft',
  contentPersistedInKernel:objectPresent&&Boolean(firstRead?.view?.digest),
  reloadKeptContent:Boolean(afterReloadRead?.view?.digest)&&afterReloadRead.view.digest===firstRead?.view?.digest&&(afterReloadRead.view.objectTypes||[]).some(t=>t.id===OBJECT.key||t.key===OBJECT.key||t.name===OBJECT.name),
  uiReopenReadsSameVersion:reopened?.objectVisible===true,
  activeUntouched:false
 };
 // The workspace active pointer must still be the pre-probe snapshot (local-ontology).
 const activeAfter=await kernelGet(page,'/models/active');
 report.evidence.activeAfter={status:activeAfter.status,modelId:activeAfter.json?.modelId,version:activeAfter.json?.version,digest:activeAfter.json?.digest};
 report.evidence.criteria.activeUntouched=before?.modelId===report.evidence.activeAfter.modelId&&before?.version===report.evidence.activeAfter.version&&before?.digest===report.evidence.activeAfter.digest;
 const c=report.evidence.criteria;
 report.status=c.saveReturnedDraft&&c.contentPersistedInKernel&&c.reloadKeptContent&&c.uiReopenReadsSameVersion&&c.activeUntouched?'PASS':'PARTIAL';
 report.conclusion=report.status==='PASS'
  ?'工作台新建对象类型草稿保存成功；刷新后内核记录与摘要一致，可通过版本目录重新打开且对象目录仍显示该对象；工作区 active 未变。'
  :'部分断言未满足，见 criteria。';
}catch(e){
 report.fatal=String(e?.stack??e);
}finally{
 report.net=net.filter(n=>!n.url.includes('shared-api'));
 report.finished=new Date().toISOString();
 await writeJson('a1-draft-persistence.json',report);
 console.log(JSON.stringify({status:report.status,modelId:MODEL_ID,evidence:report.evidence.criteria,fatal:report.fatal,steps:report.steps.map(s=>({name:s.name,ok:s.ok,error:s.error}))},null,2));
 await browser.close();
}
