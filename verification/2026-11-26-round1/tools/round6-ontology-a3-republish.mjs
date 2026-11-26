// Round 6 A3 — republish of an already published version.
// Expectation (criteria-snapshot.md:11): republishing the same version returns already:true and
// does not create a second version.
// Observed path: the workbench publishes through POST /metaontoos-platform/ontology-kernel-api/commands
// (kind=publishModel). The kernel rejects a second publish of a published version with
// MODEL_IMMUTABLE (backend/src/ontology-kernel/service.ts:81), so we assert the data invariants
// (no new version, revision/digest/status/catalog unchanged) and record the contract gap.
// The legacy route POST /api/ontology/model/publish (backend/src/app.ts:275-287) is the only
// place returning {already:true}; it is probed only with a wrong revision (409, no side effect)
// because the route takes only {revision} and publishes whatever the internal draft maps to.
import {ensureOut,launch,netLog,shot,login,readBackendConfig,backendCall,writeJson,kernelGet,kernelCommand,delay,readAccount,pickCatalogModel} from './round6-ontology-lib.mjs';

const MODEL_ID=(process.env.ROUND6_A3_MODEL||'').trim();
const VERSION='1';
const started=new Date().toISOString();
const steps=[];
async function step(name,fn){const t=Date.now();try{const value=await fn();steps.push({name,ok:true,ms:Date.now()-t,value});return {ok:true,value};}catch(error){const value={error:String(error&&error.message||error)};steps.push({name,ok:false,ms:Date.now()-t,value});return {ok:false,value};}}
function viewOf(result){const json=result?.json||{},record=json.model||json,definition=record.definition||json.definition||{};return {httpStatus:result?.status??null,modelId:definition.modelId??record.modelId??null,version:definition.version??record.version??null,status:record.status??null,revision:record.revision??null,digest:record.digest??null};}
function versionsIn(directory,modelId){const items=directory?.json?.items||[];return items.filter(i=>(i.modelId??i.model?.modelId)===modelId).map(i=>({version:i.version??i.model?.version,revision:i.revision,status:i.status,digest:i.digest}));}

async function main(){
  await ensureOut();
  const account=await readAccount();
  const config=await readBackendConfig();
  const {browser,context,page}=await launch();
  const net=netLog(page,300);const screenshots=[];
  const snap=async name=>{const path=await shot(page,name);screenshots.push(path);return path;};
  const evidence={started,version:VERSION,requestedModelId:MODEL_ID||null};
  try{
    await step('login',()=>login(page,account));
    const directoryBefore=await step('directory-before',async()=>{const r=await kernelGet(page,'/models?page=1&pageSize=50');return {status:r.status,dataRevision:r.json?.dataRevision??null,items:(r.json?.items||[]).map(i=>({modelId:i.modelId??i.model?.modelId,version:i.version??i.model?.version,revision:i.revision,status:i.status,digest:i.digest}))};});
    evidence.directoryBefore=directoryBefore.value;

    // Prefer the F1 model (published by the F1 probe) when present; else pick a published
    // acceptance-r6-* model from the directory.
    const items=evidence.directoryBefore?.items||[];
    const candidates=items.filter(i=>i.modelId&&i.modelId.startsWith('acceptance-r6-')&&i.status==='published');
    const target=MODEL_ID?{modelId:MODEL_ID,version:VERSION}:candidates[0]||null;
    evidence.target=target;
    evidence.candidates=candidates;
    if(!target)throw new Error('未找到已发布的 acceptance-r6-* 隔离模型，无法执行重复发布探针');
    evidence.modelId=target.modelId;

    const readPublished=async()=>{
      const r=await kernelGet(page,`/models/${encodeURIComponent(evidence.modelId)}/versions/${VERSION}`);
      return {status:r.status,view:viewOf(r)};
    };
    const before=await step('read-published-before',readPublished);
    evidence.before=before.value;
    evidence.versionCountBefore=versionsIn(evidence.directoryBefore,evidence.modelId).length;

    const catalogBefore=await step('catalog-before',async()=>{const r=await kernelGet(page,'/../semantic-data-api/catalog');return {status:r.status,count:pickCatalogModel({json:r.json},evidence.modelId).count,entry:pickCatalogModel({json:r.json},evidence.modelId).entries[0]?.model??null};});
    evidence.catalogBefore=catalogBefore.value;

    // Republish attempt #1 through the product endpoint the workbench uses.
    const baseRevision=evidence.before?.view?.revision??null;
    const op1='round6-a3-republish-'+crypto.randomUUID();
    const republish1=await step('republish-kernel-command-1',async()=>{
      const r=await kernelCommand(page,{operationId:op1,expectedRevision:baseRevision,kind:'publishModel',payload:{modelId:evidence.modelId,version:VERSION}});
      return {request:{operationId:op1,expectedRevision:baseRevision,kind:'publishModel',payload:{modelId:evidence.modelId,version:VERSION}},response:r};
    });
    evidence.republish1=republish1.value;

    // Attempt #2 with the same operationId+definition (A6 idempotency path) to show the
    // replay does not create anything either.
    const republish2=await step('republish-kernel-command-2-same-operation',async()=>{
      const r=await kernelCommand(page,{operationId:op1,expectedRevision:baseRevision,kind:'publishModel',payload:{modelId:evidence.modelId,version:VERSION}});
      return {request:{operationId:op1,expectedRevision:baseRevision,kind:'publishModel',payload:{modelId:evidence.modelId,version:VERSION}},response:r};
    });
    evidence.republish2=republish2.value;

    await delay(1500);
    const directoryAfter=await step('directory-after',async()=>{const r=await kernelGet(page,'/models?page=1&pageSize=50');return {status:r.status,dataRevision:r.json?.dataRevision??null,items:(r.json?.items||[]).map(i=>({modelId:i.modelId??i.model?.modelId,version:i.version??i.model?.version,revision:i.revision,status:i.status,digest:i.digest}))};});
    evidence.directoryAfter=directoryAfter.value;
    evidence.versionCountAfter=versionsIn(evidence.directoryAfter,evidence.modelId).length;
    const after=await step('read-published-after',readPublished);
    evidence.after=after.value;

    const catalogAfter=await step('catalog-after',async()=>{const r=await kernelGet(page,'/../semantic-data-api/catalog');return {status:r.status,count:pickCatalogModel({json:r.json},evidence.modelId).count,entry:pickCatalogModel({json:r.json},evidence.modelId).entries[0]?.model??null};});
    evidence.catalogAfter=catalogAfter.value;
    await snap('30-a3-01-republish-after.png');

    // Legacy backend route evidence: wrong revision is rejected before any publish (no side effect),
    // and the body contract only accepts {revision} — so it cannot address one specific published
    // version without publishing the internal channel draft of config.workspaceId.
    evidence.legacyRoute=await step('legacy-publish-route-wrong-revision',async()=>{
      const bad=await backendCall(context,config,'/api/ontology/model/publish',{method:'POST',body:{revision:0}});
      const invalid=await backendCall(context,config,'/api/ontology/model/publish',{method:'POST',body:{revision:0,modelId:evidence.modelId}});
      return {wrongRevision:bad,extraKey:invalid};
    }).then(r=>r.value);

    // UI read-only evidence on the published model, when the version directory can locate it.
    evidence.ui=await step('ui-published-readonly',async()=>{
      const {openNewModelEditor,gotoWorkbenchNav}=await import('./round6-ontology-lib.mjs');
      await openNewModelEditor(page);
      await gotoWorkbenchNav(page,'版本与发布');
      await delay(1200);
      const entries=page.locator('aside.model-directory ul li button');
      const total=await entries.count();
      for(let index=0;index<Math.min(total,10);index++){
        const button=entries.nth(index);
        const text=(await button.innerText().catch(()=>'' )).replace(/\s+/g,' ');
        if(!/版本\s*1\b/.test(text)||!/已发布/.test(text))continue;
        await button.click({timeout:20000}).catch(()=>{});
        const guard=page.getByRole('button',{name:'放弃输入并切换'});
        if(await guard.isVisible().catch(()=>false))await guard.click({timeout:10000}).catch(()=>{});
        await delay(1600);
        const body=(await page.locator('body').innerText()).replace(/\s+/g,' ');
        if(body.includes('验收设备甲')||body.includes('验收设备乙')){
          const publishButton=page.getByRole('button',{name:'发布版本'});
          const disabled=await publishButton.isDisabled().catch(()=>null);
          const path=await snap('30-a3-02-published-readonly.png');
          return {matchedEntry:text,readonlyText:/已发布\s*·\s*只读/.test(body),publishButtonDisabled:disabled,body:body.slice(0,900),screenshot:path};
        }
      }
      return {matchedEntry:null,totalEntries:total,body:(await page.locator('body').innerText()).replace(/\s+/g,' ').slice(0,900)};
    }).then(r=>r.value).catch(error=>({error:String(error)}));

    const b=evidence.before?.view||{},a=evidence.after?.view||{};
    const alreadyTrue=Boolean(evidence.republish1?.response?.json?.already===true||evidence.republish2?.response?.json?.already===true);
    const criteria={
      publishedModelFound:Boolean(evidence.modelId),
      beforePublished:b.status==='published',
      republishSent:Boolean(evidence.republish1?.request?.operationId),
      alreadyTrueObserved:alreadyTrue,
      republishRejectedCode:evidence.republish1?.response?.json?.code||null,
      versionCountUnchanged:evidence.versionCountBefore===evidence.versionCountAfter,
      revisionUnchanged:b.revision===a.revision,
      digestUnchanged:Boolean(b.digest&&b.digest===a.digest),
      statusStillPublished:a.status==='published',
      catalogCountUnchanged:evidence.catalogBefore?.count===evidence.catalogAfter?.count,
      uiReadonly:Boolean(evidence.ui?.readonlyText),
      legacyRouteRejectsWrongRevision:evidence.legacyRoute?.wrongRevision?.status===409,
    };
    evidence.criteria=criteria;
    evidence.dataInvariantsHold=criteria.versionCountUnchanged&&criteria.revisionUnchanged&&criteria.digestUnchanged&&criteria.statusStillPublished&&criteria.catalogCountUnchanged;
    evidence.pass=criteria.publishedModelFound&&criteria.beforePublished&&criteria.alreadyTrueObserved&&evidence.dataInvariantsHold;
    evidence.partial=criteria.publishedModelFound&&criteria.beforePublished&&!criteria.alreadyTrueObserved&&evidence.dataInvariantsHold;
    evidence.gap=evidence.partial?'重复发布未返回 already:true：内核命令返回 '+(criteria.republishRejectedCode||'非 already 结果')+'；数据上未产生第二个版本（版本数/修订/digest/目录均不变）。唯一返回 already:true 的 POST /api/ontology/model/publish 仅接受 {revision}，版本由内部草稿推导，无法指定同一已发布版本；按 lead 要求未改写产品、未放宽判定。':null;
    evidence.gap='重复发布未观察到 already:true：内核命令返回 '+(criteria.republishRejectedCode||'非 already 结果')+'；数据不变（版本数/修订/digest/目录均未变）。唯一产出 already:true 的 3104 POST /api/ontology/model/publish 只接受 {revision} 且版本由内部通道草稿（auto-*）推导，无法指向同一已发布版本；未改产品、未放宽。';
    evidence.screenshots=screenshots;
    evidence.finished=new Date().toISOString();
    console.log(JSON.stringify({pass:evidence.pass,partial:evidence.partial,criteria,modelId:evidence.modelId,republish1:{status:evidence.republish1?.response?.status,body:evidence.republish1?.response?.json??evidence.republish1?.response?.body},republish2:{status:evidence.republish2?.response?.status,body:evidence.republish2?.response?.json??evidence.republish2?.response?.body},before:b,after:a,versionCounts:[evidence.versionCountBefore,evidence.versionCountAfter],legacy:{wrongRevision:evidence.legacyRoute?.wrongRevision?.status,extraKey:evidence.legacyRoute?.extraKey?.status},ui:evidence.ui?.matchedEntry},null,2));
    process.exitCode=evidence.pass?0:(evidence.partial?3:2);
  }finally{
    evidence.steps=steps;evidence.net=net;evidence.screenshots=screenshots;evidence.finished=evidence.finished||new Date().toISOString();
    await writeJson('a3-republish.json',evidence).catch(()=>{});
    await browser.close().catch(()=>{});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
