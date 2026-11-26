// Round 6 B2 — shared-config history audit fields: who / when / what / old-new values, and version numbers.
// Read-only: no shared-config command is sent. Evidence = API responses + the 变更记录 UI table.
import {ensureOut,launch,netLog,shot,login,hostGet,writeJson,delay,readAccount} from './round6-ontology-lib.mjs';

const started=new Date().toISOString();
const steps=[];
async function step(name,fn){const t=Date.now();try{const value=await fn();steps.push({name,ok:true,ms:Date.now()-t,value});return {ok:true,value};}catch(error){const value={error:String(error&&error.message||error)};steps.push({name,ok:false,ms:Date.now()-t,value});return {ok:false,value};}}
const OLD_NEW_KEYS=/^(old|previous|before|prior|from|oldValue|previousValue|beforeValue|oldState|previousState)$/i;
const NEW_KEYS=/^(new|after|next|to|newValue|afterValue|newState|nextState|diff|changes|patch|delta)$/i;

async function main(){
  await ensureOut();
  const account=await readAccount();
  const {browser,context,page}=await launch();
  const net=netLog(page,300);const screenshots=[];
  const snap=async name=>{const path=await shot(page,name);screenshots.push(path);return path;};
  const evidence={started};
  try{
    await step('login',()=>login(page,account));
    evidence.state=await step('read-shared-state',async()=>{
      const r=await hostGet(page,'/metaontoos-platform/shared-api/state');
      const state=r.json?.state??r.json??{};
      return {status:r.status,revision:state.revision??r.json?.revision??null,canManage:r.json?.canManage??null,keysOfState:Object.keys(state),
        versions:{identity:state.identity?.version??null,roles:(state.roles||[]).map(x=>({id:x.id,version:x.version??null,hasEffective:x.effective!==undefined&&x.effective!==null})),policies:(state.policies||[]).map(x=>({id:x.id,version:x.version??null})),settings:{version:state.settings?.version??null},brand:{version:state.brand?.version??null},dsh:{version:state.dsh?.version??null},credentials:(state.credentials||[]).map(x=>({id:x.id,version:x.version??null}))},
        body:r.body?.slice(0,800)};
    }).then(r=>r.value);
    evidence.history=await step('read-shared-history',async()=>{
      const r=await hostGet(page,'/metaontoos-platform/shared-api/history');
      const rows=Array.isArray(r.json)?r.json:(r.json?.items||r.json?.history||[]);
      const keys=[...new Set(rows.flatMap(row=>Object.keys(row)))].sort();
      const oldNew=[...new Set(rows.flatMap(row=>Object.keys(row).filter(k=>OLD_NEW_KEYS.test(k)||NEW_KEYS.test(k))))].sort();
      return {status:r.status,count:rows.length,keys,oldNewKeys:oldNew,first:rows.slice(0,3),last:rows.slice(-2),body:r.body?.slice(0,600)};
    }).then(r=>r.value);

    evidence.ui=await step('ui-history-tab',async()=>{
      const center=page.getByRole('button',{name:'共享配置'}).first();
      if(await center.isVisible().catch(()=>false))await center.click({timeout:30000});
      else await page.goto(account.origin+'/workbench',{waitUntil:'domcontentloaded'});
      await page.locator('[data-testid="shared-frontend"]').waitFor({state:'visible',timeout:60000});
      await delay(1000);
      await page.getByRole('button',{name:'变更记录'}).first().click({timeout:30000});
      await delay(2500);
      const table=page.locator('table').first();
      await table.waitFor({state:'visible',timeout:30000}).catch(()=>{});
      const headers=await table.locator('thead th').allInnerTexts().catch(()=>[]);
      const rows=await table.locator('tbody tr').evaluateAll(trs=>trs.slice(0,3).map(tr=>[...tr.querySelectorAll('td')].map(td=>(td.innerText||'').replace(/\s+/g,' ').trim())));
      const heading=await page.getByRole('heading',{name:'变更记录'}).first().innerText().catch(()=>null);
      const body=(await page.locator('body').innerText()).replace(/\s+/g,' ');
      const path=await snap('40-b2-01-shared-history.png');
      return {heading,headers,rows,panelTitle:(body.match(/最近100条变更/)||[])[0]||null,body:body.slice(0,900),screenshot:path};
    }).then(r=>r.value);

    const keys=evidence.history?.keys||[];
    const hasWhoName=keys.some(k=>/^(actorName|operatorName|who|userName|memberName)$/i.test(k));
    const hasWhoId=keys.includes('actorId');
    const hasWhen=keys.includes('at');
    const hasTarget=keys.some(k=>/target/i.test(k))||keys.includes('action');
    const hasOldNew=(evidence.history?.oldNewKeys||[]).length>0;
    const versionNumbersPresent=Object.values(evidence.state?.versions||{}).some(v=>Array.isArray(v)?v.some(x=>x.version!==null&&x.version!==undefined):(v&&v.version!==null&&v.version!==undefined));
    const criteria={
      historyReadable:evidence.history?.status===200,
      hasWhoId,hasWhoDisplayName:hasWhoName,hasWhen,hasTarget,hasOldNew,versionNumbersPresent,
      uiHistoryTableRendered:(evidence.ui?.headers||[]).length>0,
      uiColumnsMatchContract:JSON.stringify(evidence.ui?.headers||[])===JSON.stringify(['时间','操作','目标','操作身份']),
    };
    evidence.criteria=criteria;
    evidence.gap={
      present:['actorId（操作身份，可经 sharedDisplay 映射为名称/标识）','at（时间）','action（操作）','targetId（目标）','state.revision 与各配置对象的 version（发布版本号）'],
      missing:['old/previous 值','new/after 值','changes/diff（改了什么）'],
      note:'SharedChange 契约只有 {revision,at,actorId,action,targetId}；变更记录表列为 时间/操作/目标/操作身份。发布前确认弹窗会显示“变更项/当前值/本次值”差异，但该差异不进入 history，也不随历史记录留存；因此“改了什么/旧值/新值”在审计记录中缺失。',
    };
    evidence.pass=criteria.historyReadable&&criteria.hasWhoId&&criteria.hasWhen&&criteria.hasTarget&&criteria.hasOldNew&&criteria.versionNumbersPresent;
    evidence.partial=criteria.historyReadable&&criteria.hasWhoId&&criteria.hasWhen&&criteria.hasTarget&&!criteria.hasOldNew;
    evidence.screenshots=screenshots;evidence.net=net;evidence.finished=new Date().toISOString();
    console.log(JSON.stringify({pass:evidence.pass,partial:evidence.partial,criteria,gap:evidence.gap,history:{count:evidence.history?.count,keys,first:evidence.history?.first},ui:{headers:evidence.ui?.headers,rows:evidence.ui?.rows}},null,2));
    process.exitCode=evidence.pass?0:(evidence.partial?3:2);
  }finally{
    evidence.steps=steps;evidence.net=net;evidence.screenshots=screenshots;evidence.finished=evidence.finished||new Date().toISOString();
    await writeJson('b2-shared-history.json',evidence).catch(()=>{});
    await browser.close().catch(()=>{});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
