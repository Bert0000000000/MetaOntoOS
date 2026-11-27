// Round 6 / A1 (refresh half) — re-open the saved acceptance-r6-a1 draft after a full page reload
// and confirm the object type is still readable through the UI version directory and the kernel.
import {readAccount,launch,ensureOut,netLog,shot,login,openOntologyCenter,openNewModelEditor,gotoWorkbenchNav,kernelGet,writeJson,delay,definitionView} from './round6-ontology-lib.mjs';

const MODEL_ID=process.env.R6_MODEL_ID||'acceptance-r6-a1-20261125234631';
const VERSION='1';
const OBJECT_KEY='r6-a1-device-20261125234631';
const OBJECT_NAME='验收设备对象';
await ensureOut();
const account=await readAccount();
const {browser,context,page}=await launch();
const net=netLog(page);
const report={item:'A1-refresh',started:new Date().toISOString(),modelId:MODEL_ID,version:VERSION,steps:[],screenshots:[]};
const step=async(name,fn)=>{const t=Date.now();try{const detail=await fn();report.steps.push({name,ok:true,ms:Date.now()-t,detail});return detail;}catch(e){report.steps.push({name,ok:false,ms:Date.now()-t,error:String(e?.message??e)});throw e;}};
const directorySnapshot=async()=>{const r=await kernelGet(page,'/models?page=1&pageSize=20');const items=r.json?.items??[];const mine=items.find(i=>i.modelId===MODEL_ID&&i.version===VERSION);const workspace=items.find(i=>i.modelId==='local-ontology'&&i.active===true);return {status:r.status,dataRevision:r.json?.dataRevision,total:r.json?.pagination?.total,mine:mine?{modelId:mine.modelId,version:mine.version,revision:mine.revision,status:mine.status,active:mine.active,workspaceActive:mine.workspaceActive,digest:mine.digest}:null,workspacePointer:workspace?{modelId:workspace.modelId,version:workspace.version}:null};};
try{
 await step('login',async()=>login(page,account));
 await step('open-ontology-center',async()=>{await openOntologyCenter(page);return true;});
 const directoryBefore=await step('directory-before',async()=>directorySnapshot());
 report.directoryBefore=directoryBefore;
 const beforeReload=await step('kernel-read-before-reload',async()=>{const r=await kernelGet(page,`/models/${encodeURIComponent(MODEL_ID)}/versions/${VERSION}`);return {status:r.status,view:definitionView(r.json)};});
 report.beforeReload=beforeReload;
 await step('reload',async()=>{await page.reload({waitUntil:'domcontentloaded',timeout:60000});await delay(3500);report.screenshots.push(await shot(page,'10-a1-06-after-reload-landing.png'));return {url:page.url(),snippet:(await page.locator('body').innerText()).replace(/\s+/g,' ').slice(0,300)};});
 await step('open-ontology-center-after-reload',async()=>openOntologyCenter(page));
 const afterReload=await step('kernel-read-after-reload',async()=>{const r=await kernelGet(page,`/models/${encodeURIComponent(MODEL_ID)}/versions/${VERSION}`);return {status:r.status,view:definitionView(r.json),body:(r.body||'').slice(0,400)};});
 report.afterReload=afterReload;
 const reopened=await step('ui-reopen-from-version-directory',async()=>{
  await openNewModelEditor(page);
  await gotoWorkbenchNav(page,'版本与发布');
  const directory=page.locator('aside.model-directory');
  await directory.waitFor({state:'visible',timeout:45000});
  await delay(1200);
  const versionsText=(await directory.innerText()).replace(/\s+/g,' ');
  report.screenshots.push(await shot(page,'10-a1-07-version-directory.png'));
  const entry=directory.locator('ul li button').filter({hasText:/版本 1 · 修订 1/}).filter({hasText:/草稿/}).first();
  await entry.waitFor({state:'visible',timeout:30000});
  const entryText=(await entry.innerText()).replace(/\s+/g,' ');
  await entry.click({timeout:30000});
  await delay(900);
  const discard=page.getByRole('button',{name:'放弃输入并切换'});
  const discardVisible=await discard.isVisible().catch(()=>false);
  if(discardVisible)await discard.click({timeout:15000});
  await page.locator('[data-testid="ontology-kernel-workbench"]').waitFor({state:'visible',timeout:45000});
  await delay(2600);
  report.screenshots.push(await shot(page,'10-a1-08-reopened-object.png'));
  const overlays=await page.locator('[role="dialog"],.ant-modal,div[role="presentation"]').allInnerTexts().catch(()=>[]);
  const body=(await page.locator('body').innerText()).replace(/\s+/g,' ');
  report.reopenOverlays=overlays.map(t=>t.replace(/\s+/g,' ').slice(0,200)).filter(Boolean);
  const statusText=body.match(/版本\s*\S+\s*·\s*(草稿|已发布)\s*·\s*(?:修订|只读)/)?.[0]??null;
  return {directorySnippet:versionsText.slice(0,600),entryText,statusText,objectVisible:body.includes(OBJECT_NAME),objectKeyVisible:body.includes(OBJECT_KEY),snippet:body.slice(0,900)};
 });
 report.reopened=reopened;
 const directoryAfter=await step('directory-after',async()=>directorySnapshot());
 report.directoryAfter=directoryAfter;
 const c={
  readBeforeReload:beforeReload?.status===200&&beforeReload.view.objectTypes.some(t=>t.key===OBJECT_KEY),
  readAfterReload:afterReload?.status===200&&afterReload.view.objectTypes.some(t=>t.key===OBJECT_KEY),
  digestStable:Boolean(beforeReload?.view.digest)&&beforeReload?.view.digest===afterReload?.view.digest,
  uiReopened:reopened?.objectVisible===true,
  activeUntouched:Boolean(directoryBefore?.workspacePointer&&directoryAfter?.workspacePointer&&directoryBefore.workspacePointer.modelId===directoryAfter.workspacePointer.modelId&&directoryBefore.workspacePointer.version===directoryAfter.workspacePointer.version),
 };
 report.criteria=c;
 report.status=Object.values(c).every(Boolean)?'PASS':'PARTIAL';
}catch(e){report.fatal=String(e?.stack??e);}finally{
 report.net=net.filter(n=>n.url.includes('ontology-kernel-api'));
 report.finished=new Date().toISOString();
 await writeJson('a1-refresh-readback.json',report);
 console.log(JSON.stringify({status:report.status,criteria:report.criteria,fatal:report.fatal,steps:report.steps.map(s=>({name:s.name,ok:s.ok,error:s.error}))},null,2));
 await browser.close();
}
