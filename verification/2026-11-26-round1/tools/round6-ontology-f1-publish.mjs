// Round 6 F1 acceptance — object types + relation -> save draft -> publish -> visible in the
// semantic catalog, on an isolated acceptance-r6-* model (workspace active pointer untouched).
// UI path: 3103 workbench only. Reads/writes: product host proxy (ontology-kernel-api).
// Known transient defect: intermittent 500 from metaontoos_shared.workspaces FOR SHARE reads
// makes a save/publish POST /commands return "unknown"; the probe recovers via the product
// affordances (重新读取已提交修订 / 核对原操作) and, if the UI is stuck, retries the same
// publishModel command through the same product endpoint and records that honestly.
import {ensureOut,launch,netLog,shot,login,openOntologyCenter,openNewModelEditor,setModelIdentity,gotoWorkbenchNav,createObjectViaWizard,delay,readAccount,writeJson,kernelGet,catalogGet,pickCatalogModel} from './round6-ontology-lib.mjs';

const ts=new Date().toISOString().replace(/[-:]/g,'').replace('T','').slice(0,14);
const MODEL_ID=`acceptance-r6-f1-${ts}`;
const KEY_A=`r6-f1-device-a-${ts}`,KEY_B=`r6-f1-device-b-${ts}`,PROP_KEY='r6-f1-device-code',REL_KEY='r6-f1-belongs-to-line';
const NAME_A='验收设备甲',NAME_B='验收设备乙',PROP_NAME='设备编号',REL_NAME='设备归属产线';
const started=new Date().toISOString();
const steps=[];
async function step(name,fn){
  const t=Date.now();
  try{const value=await fn();steps.push({name,ok:true,ms:Date.now()-t,value});return {ok:true,value};}
  catch(error){const value={error:String(error&&error.message||error)};steps.push({name,ok:false,ms:Date.now()-t,value});return {ok:false,value};}
}
function bodyText(page){return page.locator('body').innerText().then(t=>t.replace(/\s+/g,' '));}
function parseActive(result){
  if(!result||result.status!==200)return {httpStatus:result?.status??null};
  const json=result.json||{},definition=json.definition||{};
  return {httpStatus:result.status,modelId:definition.modelId??json.modelId??null,version:definition.version??json.version??null,revision:json.revision??null,status:json.status??null,digest:json.digest??null};
}

async function settle(page,timeout=75000){
  const deadline=Date.now()+timeout;let last='';
  while(Date.now()<deadline){
    last=await bodyText(page);
    if(/本体版本已发布为语义内核当前生效版本。/.test(last))return {phase:'published',snippet:last.slice(0,1800)};
    if(/已保存到语义内核，尚未发布。|定义草稿已保存到语义内核，尚未发布。|本体草稿已保存，尚未发布。/.test(last))return {phase:'notice',snippet:last.slice(0,1800)};
    if(/提交已确认，读回待恢复/.test(last))return {phase:'pending-committed',snippet:last.slice(0,1800)};
    if(/提交结果尚未确认/.test(last))return {phase:'pending-unknown',snippet:last.slice(0,1800)};
    if(/保存未完成|本体操作未完成|未完成，请核对输入|服务已明确拒绝/.test(last))return {phase:'error',snippet:last.slice(0,1800)};
    await delay(600);
  }
  return {phase:'timeout',snippet:last.slice(0,1800)};
}

// Recover through the product's own affordances: 重新读取已提交修订 (committed) or 核对原操作
// (unknown). Poll until the button is enabled, tolerate detach, then wait for the banner to clear.
async function recoverPending(page,timeout=150000){
  const deadline=Date.now()+timeout;const attempts=[];let cleared=false;
  while(Date.now()<deadline){
    const body=await bodyText(page);
    if(!/提交已确认|正在提交|提交结果尚未确认/.test(body)){cleared=true;break;}
    const reread=page.getByRole('button',{name:'重新读取已提交修订'}).first();
    if(await reread.isVisible().catch(()=>false)&&!(await reread.isDisabled().catch(()=>true))){
      await reread.click({timeout:10000}).catch(()=>{});
      attempts.push({button:'重新读取已提交修订'});await delay(1800);continue;
    }
    const reconcile=page.getByRole('button',{name:'核对原操作'}).first();
    if(await reconcile.isVisible().catch(()=>false)&&!(await reconcile.isDisabled().catch(()=>true))){
      await reconcile.click({timeout:10000}).catch(()=>{});
      attempts.push({button:'核对原操作'});await delay(1800);continue;
    }
    await delay(800);
  }
  return {cleared,attempts,body:(await bodyText(page)).slice(0,900)};
}

async function kernelVersion(page){
  const result=await kernelGet(page,`/models/${encodeURIComponent(MODEL_ID)}/versions/1`);
  return {result,view:viewOf(result)};
}
function viewOf(result){
  if(!result||result.status!==200)return {httpStatus:result?.status??null,body:result?.body??null};
  const json=result.json||{},record=json.model||json,definition=record.definition||json.definition||{};
  return {httpStatus:result.status,modelId:definition.modelId??record.modelId,version:definition.version??record.version,status:record.status,revision:record.revision,digest:record.digest,
    objectTypes:(definition.objectTypes||[]).map(t=>({id:t.id,key:t.key,name:t.name,properties:(t.properties||[]).map(p=>({id:p.id,key:p.key,name:p.name,type:p.type}))})),
    relationTypes:(definition.relationTypes||[]).map(r=>({id:r.id,key:r.key,name:r.name,from:r.from,to:r.to,direction:r.direction,cardinality:r.cardinality}))};
}
function draftSummary(view){return view&&view.status?{status:view.status,revision:view.revision,digest:view.digest,objectTypes:view.objectTypes,relationTypes:view.relationTypes}:{httpStatus:view?.httpStatus??null,body:view?.body??null};}

async function main(){
  await ensureOut();
  const account=await readAccount();
  const {browser,context,page}=await launch();
  const net=netLog(page,400);const screenshots=[];
  const evidence={modelId:MODEL_ID,version:'1',keys:{objectA:KEY_A,objectB:KEY_B,property:PROP_KEY,relation:REL_KEY},started};
  const snap=async name=>{const path=await shot(page,name);screenshots.push(path);return path;};
  try{
    await step('login',()=>login(page,account));
    await step('open-ontology-center',()=>openOntologyCenter(page));
    const activeBefore=await step('read-active-before',async()=>parseActive(await kernelGet(page,'/models/active')));
    evidence.activeBefore=activeBefore.value;
    const catalogBefore=await step('catalog-before',async()=>{
      const c=await catalogGet(page);const pick=pickCatalogModel(c,MODEL_ID);
      return {status:c.status,count:pick.count,dataRevision:pick.dataRevision};
    });
    evidence.catalogBefore=catalogBefore.value;

    await step('open-new-model-editor',()=>openNewModelEditor(page));
    const identity=await step('set-model-identity',()=>setModelIdentity(page,MODEL_ID,'1'));
    evidence.identity=identity.value;
    await snap('20-f1-01-new-model.png');

    evidence.objectA=(await step('create-object-A',()=>createObjectViaWizard(page,{name:NAME_A,key:KEY_A,description:'F1 验收用设备对象甲',identifier:'按设备序列号唯一识别',lifecycle:'有效'}))).value;
    await snap('20-f1-02-object-a.png');
    evidence.objectB=(await step('create-object-B',()=>createObjectViaWizard(page,{name:NAME_B,key:KEY_B,description:'F1 验收用设备对象乙',identifier:'按产线编号唯一识别',lifecycle:'有效'}))).value;
    await snap('20-f1-03-object-b.png');

    // Property on object A: the commit writes the whole draft (objects + property) to the kernel.
    evidence.property=await step('create-property',async()=>{
      await gotoWorkbenchNav(page,'对象目录');
      await page.getByRole('button',{name:`选择${NAME_A}`}).click({timeout:30000});
      await delay(600);
      await page.getByRole('tab',{name:'属性',exact:true}).click({timeout:30000});
      await delay(500);
      await page.getByRole('button',{name:'新增属性'}).click({timeout:30000});
      const dialog=page.getByRole('dialog').filter({hasText:'新增属性'});
      await dialog.waitFor({state:'visible',timeout:30000});
      await dialog.getByLabel('属性名称',{exact:true}).fill(PROP_NAME);
      await dialog.getByLabel('属性编码',{exact:true}).fill(PROP_KEY);
      await dialog.getByLabel('属性说明',{exact:true}).fill('设备的业务编号，发布后用于对象识别。');
      await snap('20-f1-04-property-dialog.png');
      await dialog.getByRole('button',{name:'保存本体草稿'}).click({timeout:30000});
      let settled=await settle(page,75000);
      let recovery=null;
      if(settled.phase.startsWith('pending')){
        recovery=await recoverPending(page,150000);
        settled=await settle(page,30000);
      }
      await delay(800);
      const read=await kernelVersion(page);
      return {settled,recovery,kernel:draftSummary(read.view),body:(await bodyText(page)).slice(0,1200)};
    });
    evidence.property=evidence.property.value;
    await snap('20-f1-05-property-saved.png');

    // Relation A -> B, saved through the same session (definition draft).
    evidence.relation=await step('create-relation',async()=>{
      await gotoWorkbenchNav(page,'对象目录');
      await page.getByRole('button',{name:`选择${NAME_A}`}).click({timeout:30000});
      await delay(600);
      await page.getByRole('tab',{name:'关系',exact:true}).click({timeout:30000});
      await delay(500);
      await page.getByRole('button',{name:'创建关系'}).click({timeout:30000});
      const dialog=page.getByRole('dialog').filter({hasText:'新建关系'});
      await dialog.waitFor({state:'visible',timeout:30000});
      await dialog.getByLabel('名称',{exact:true}).fill(REL_NAME);
      await dialog.getByLabel('定义编码',{exact:true}).fill(REL_KEY);
      await dialog.getByLabel('业务说明',{exact:true}).fill('设备归属到产线，用于关系发布验收。');
      await dialog.getByLabel('终点对象',{exact:true}).selectOption({label:NAME_B});
      await dialog.getByLabel('数量约束',{exact:true}).selectOption('n:1');
      await snap('20-f1-06-relation-dialog.png');
      await dialog.getByRole('button',{name:'保存定义草稿'}).click({timeout:30000});
      let settled=await settle(page,75000);
      let recovery=null;
      if(settled.phase.startsWith('pending')){
        recovery=await recoverPending(page,150000);
        settled=await settle(page,30000);
      }
      await delay(800);
      const read=await kernelVersion(page);
      return {settled,recovery,kernel:draftSummary(read.view),body:(await bodyText(page)).slice(0,1200)};
    });
    evidence.relation=evidence.relation.value;
    await snap('20-f1-07-relation-saved.png');

    const finalSave=await step('save-draft-if-dirty',async()=>{
      const button=page.getByRole('button',{name:'保存草稿'});
      if(await button.isDisabled().catch(()=>true))return {skipped:'按钮禁用（无未保存改动或正在提交/待核对）'};
      await button.click({timeout:30000});
      let settled=await settle(page,75000);
      let recovery=null;
      if(settled.phase.startsWith('pending')){recovery=await recoverPending(page,150000);settled=await settle(page,30000);}
      return {settled,recovery};
    });
    evidence.finalSave=finalSave.value;

    const draftRead=await step('kernel-read-draft',async()=>{
      const read=await kernelVersion(page);
      evidence.draft=draftSummary(read.view);
      return evidence.draft;
    });
    await snap('20-f1-08-before-publish.png');
    evidence.publishCheck=await step('publish-check',async()=>{
      await page.getByRole('button',{name:'发布校验'}).click({timeout:30000});
      await delay(2500);
      const body=await bodyText(page);
      return {snippet:body.slice(0,2200),invalidHint:/不通过|无效|校验失败|缺少/.test(body)};
    }).then(r=>r.value);
    await snap('20-f1-09-publish-check.png');

    const attempts=[];
    const doPublishAttempt=async label=>{
      const button=page.getByRole('button',{name:'发布版本'});
      const disabled=await button.isDisabled().catch(()=>true);
      const stateBefore=(await bodyText(page)).slice(0,400);
      if(disabled)return {label,clicked:false,disabled,stateBefore};
      await button.click({timeout:30000});
      const dialog=page.getByRole('dialog').filter({hasText:'确认发布本体版本'});
      await dialog.waitFor({state:'visible',timeout:30000});
      await snap('20-f1-10-publish-confirm.png');
      await dialog.getByRole('button',{name:'确认发布'}).click({timeout:30000});
      let settled=await settle(page,60000);
      let recovery=null;
      if(settled.phase.startsWith('pending')){recovery=await recoverPending(page,150000);settled=await settle(page,20000);}
      const read=await kernelVersion(page);
      const view=read.view;
      return {label,clicked:true,disabled,settled,recovery,kernel:{status:view?.status??null,revision:view?.revision??null,digest:view?.digest??null},body:(await bodyText(page)).slice(0,1400)};
    };
    attempts.push(await doPublishAttempt('ui-1'));
    if(attempts.at(-1)?.kernel?.status!=='published'){
      await delay(1500);
      attempts.push(await doPublishAttempt('ui-2'));
    }
    evidence.publishAttempts=attempts;
    evidence.publish=attempts.find(a=>a.kernel?.status==='published')||attempts.at(-1);

    // If the UI publish is still blocked by the transient command 500, retry the same
    // publishModel command through the same product endpoint with a fresh operationId.
    if((evidence.publish?.kernel?.status)!=='published'){
      const draft=await kernelVersion(page);
      const retry=await page.evaluate(async({modelId,revision})=>{
        const envelope={operationId:'round6-f1-retry-'+crypto.randomUUID(),expectedRevision:revision,kind:'publishModel',payload:{modelId,version:'1'}};
        const r=await fetch('/metaontoos-platform/ontology-kernel-api/commands',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json',accept:'application/json'},body:JSON.stringify(envelope)});
        const text=await r.text();let json=null;try{json=JSON.parse(text)}catch{}
        return {status:r.status,json,body:text.slice(0,3000),operationId:envelope.operationId};
      },{modelId:MODEL_ID,revision:draft.view?.revision??null});
      await delay(1500);
      const after=await kernelVersion(page);
      evidence.publishRetry={request:retry,kernelAfter:{status:after.view?.status??null,revision:after.view?.revision??null,digest:after.view?.digest??null}};
    }
    await snap('20-f1-11-after-publish.png');

    const published=await step('kernel-read-published',async()=>{
      const read=await kernelVersion(page);
      evidence.published=draftSummary(read.view);
      return evidence.published;
    });
    evidence.published=published.value;

    evidence.catalogAfter=await step('catalog-after',async()=>{
      const c=await catalogGet(page);const pick=pickCatalogModel(c,MODEL_ID);
      return {status:c.status,count:pick.count,entry:pick.entries[0]??null,active:c.json?.active??null,dataRevision:pick.dataRevision};
    }).then(r=>r.value);

    evidence.objectsQuery=await step('semantic-objects-query',async()=>{
      const typeId=evidence.draft?.objectTypes?.[0]?.id;
      const path='/metaontoos-platform/semantic-data-api/objects?modelId='+encodeURIComponent(MODEL_ID)+'&version=1'+(typeId?'&typeId='+encodeURIComponent(typeId):'');
      const r=await page.evaluate(async path=>{const resp=await fetch(path,{credentials:'same-origin',headers:{accept:'application/json'}});const text=await resp.text();let json=null;try{json=JSON.parse(text)}catch{};return {status:resp.status,json,body:text.slice(0,1200)};},path);
      return {path,status:r.status,body:r.body,count:Array.isArray(r.json?.objects)?r.json.objects.length:(Array.isArray(r.json?.items)?r.json.items.length:null)};
    }).then(r=>r.value);

    evidence.activeAfter=await step('read-active-after',async()=>parseActive(await kernelGet(page,'/models/active'))).then(r=>r.value);

    const draft=evidence.draft||{};
    const publishedView=evidence.published||{};
    const catalogEntry=evidence.catalogAfter?.entry||null;
    const criteria={
      objectsSaved:(draft.objectTypes||[]).length>=2,
      propertySaved:(draft.objectTypes||[]).some(t=>(t.properties||[]).some(p=>p.key===PROP_KEY)),
      relationSaved:(draft.relationTypes||[]).some(r=>r.key===REL_KEY&&r.to),
      publishExplicit:(evidence.publishAttempts||[]).some(a=>a.clicked===true),
      publishNotice:(evidence.publishAttempts||[]).some(a=>a.settled?.phase==='published'),
      publishedStatus:publishedView.status==='published',
      catalogVisible:(evidence.catalogAfter?.count??0)===1,
      catalogDigestMatch:Boolean(publishedView.digest&&catalogEntry?.model?.digest&&publishedView.digest===catalogEntry.model.digest),
      catalogObjectTypes:catalogEntry?((catalogEntry.objectTypes||[]).length>=2):false,
      catalogRelationTypes:catalogEntry?((catalogEntry.relationTypes||[]).length>=1):false,
      activeUntouched:Boolean(evidence.activeBefore?.modelId&&evidence.activeBefore.modelId===evidence.activeAfter?.modelId&&evidence.activeBefore?.digest===evidence.activeAfter?.digest),
    };
    evidence.criteria=criteria;
    const required=['objectsSaved','propertySaved','relationSaved','publishExplicit','publishedStatus','catalogVisible','catalogDigestMatch','catalogObjectTypes','catalogRelationTypes','activeUntouched'];
    evidence.pass=required.every(key=>criteria[key])&&criteria.publishNotice;
    evidence.partial=required.every(key=>criteria[key])&&!criteria.publishNotice;
    evidence.screenshots=screenshots;
    evidence.net=net;
    evidence.finished=new Date().toISOString();
    console.log(JSON.stringify({pass:evidence.pass,partial:evidence.partial,criteria,steps:steps.map(s=>({name:s.name,ok:s.ok,ms:s.ms,error:s.value?.error})),publishAttempts:(evidence.publishAttempts||[]).map(a=>({label:a.label,clicked:a.clicked,phase:a.settled?.phase,kernel:a.kernel})),publishRetry:evidence.publishRetry?.request?.status??null,published:evidence.published?.status,catalogCount:evidence.catalogAfter?.count,active:evidence.activeAfter},null,2));
    process.exitCode=evidence.pass?0:evidence.partial?3:2;
  }finally{
    evidence.steps=steps;
    evidence.net=net;
    evidence.screenshots=screenshots;
    evidence.finished=evidence.finished||new Date().toISOString();
    await writeJson('f1-model-publish.json',evidence).catch(()=>{});
    await browser.close().catch(()=>{});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
