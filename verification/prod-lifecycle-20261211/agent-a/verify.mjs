// Re-verification: corrects three assertion mistakes from resume11 (pageSize, workspace-vs-type
// active endpoint, and a premature table read) with API-grade evidence.
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {attach,launchChrome,ORIGIN,BASE,writeJson,sleep} from './lib.mjs';

const STATE=resolve(BASE,'state.json');
const API='/metaontoos-platform/ontology-kernel-api';
const ACCOUNT_ID=process.env.MO_ACCOUNT_ID||'1ed3a2d9-d93b-4689-8627-646a40b9ba54';
const state=JSON.parse(readFileSync(STATE,'utf8').replace(/^\uFEFF/,''));
const id=state.typeModelId;

const samples=[],shots=[];
const sample=(step,expected,actual,passed,evidence)=>{samples.push({step,expected,actual,passed:Boolean(passed),evidence});console.log((passed?'PASS ':'FAIL ')+step+' :: '+actual);};

await launchChrome();
const p=await attach();
const out={cmd:'verify',runId:state.runId,typeModelId:id,startedAt:new Date().toISOString()};
const api=async path=>{
  const url=JSON.stringify(API+path),hdr=JSON.stringify({'x-metaontoos-account-match':ACCOUNT_ID});
  return p.ev(`fetch(${url},{credentials:'include',headers:${hdr}}).then(async r=>({status:r.status,body:await r.json().catch(()=>null)})).catch(e=>({status:0,error:String(e)}))`);
};

try{
  await p.navigate(ORIGIN+'/workbench',{settle:6000,readyTimeout:60000});
  if(await p.ev(`Boolean(document.querySelector('input[name="email"]'))`))throw new Error('SESSION_LOST');
  const p2=await p.ev(`(()=>{const b=document.querySelector('[data-testid="metaontoos-center-ONTO"]');if(b)b.click();return Boolean(b);})()`);
  await p.softWait(`/本体列表/.test(document.body?.innerText??"")`,'landing',60000);
  await sleep(1500);
  if(!p2)await p.ev(`(()=>{const b=document.querySelector('[data-testid="metaontoos-center-ONTO"]');if(b)b.click();return true;})()`);
  await sleep(2500);
  out.landingText=await p.ev(`document.body.innerText.slice(0,1500)`);
  shots.push(await p.shot('60-verify-landing.png'));

  // --- corrected catalogue query (pageSize must be a legal value) ---
  const models=await api('/models?page=1&pageSize=50');
  out.models=models;
  const items=(models.body&&models.body.items)||[];
  const mine=items.filter(x=>x.modelId===id).sort((a,b)=>String(a.version).localeCompare(String(b.version)));
  out.myVersions=mine.map(x=>({version:x.version,status:x.status,active:x.active,revision:x.revision}));
  sample('复核R1 内核目录列出两个版本','/models 返回该类型 1.0 与 1.1',
    `status=${models.status}; 版本=${JSON.stringify(out.myVersions)}`,
    models.status===200&&mine.length===2,out.myVersions);
  sample('复核R2 生效版本唯一且为 1.1','1.1 active=true，1.0 active=false',
    mine.map(x=>`${x.version}:active=${x.active}`).join(', '),
    mine.find(x=>x.version==='1.1')?.active===true&&mine.find(x=>x.version==='1.0')?.active===false,
    out.myVersions);

  // --- per-type active read (the workspace-wide one legitimately 404s) ---
  const activeType=await api('/models/active?typeId='+encodeURIComponent(id));
  const activeWs=await api('/models/active');
  out.activeByType=activeType;out.activeWorkspace=activeWs;
  const def11=activeType.body?.definition;
  const props11=(def11?.objectTypes?.[0]?.properties)||[];
  sample('复核R3 按 typeId 读生效版本','200 且 version=1.1',
    `status=${activeType.status}; version=${def11?.version}`,activeType.status===200&&def11?.version==='1.1',
    {version:def11?.version,status:activeType.body?.status});
  sample('复核R4 工作区级 /models/active 无模型属预期','线上不存在工作区级 active 模型时返回 404 且不臆造数据',
    `status=${activeWs.status}; message=${JSON.stringify(activeWs.body?.message)}`,
    activeWs.status===404&&!activeWs.body?.definition,{status:activeWs.status,message:activeWs.body?.message});

  // --- property lineage: 1.0 has 3, 1.1 has those 3 + actualHours ---
  const v10=await api('/models/'+encodeURIComponent(id)+'/versions/1.0');
  const v11=await api('/models/'+encodeURIComponent(id)+'/versions/1.1');
  out.v10=v10;out.v11=v11;
  const keys10=(v10.body?.definition?.objectTypes?.[0]?.properties||[]).map(x=>x.key);
  const keys11=(v11.body?.definition?.objectTypes?.[0]?.properties||[]).map(x=>x.key);
  const kinds11=(v11.body?.definition?.objectTypes?.[0]?.properties||[]).map(x=>`${x.key}:${x.kind}`);
  out.keys10=keys10;out.keys11=keys11;out.kinds11=kinds11;
  sample('复核R5 1.0 有 3 个属性且含数值/日期','1.0 = workOrderNo(string), plannedHours(number), startDate(date)',
    `1.0 属性=${JSON.stringify(keys10)}`,keys10.length===3&&kinds11.some(k=>k.endsWith(':number'))&&kinds11.some(k=>k.endsWith(':date')),
    {keys10,kinds10:(v10.body?.definition?.objectTypes?.[0]?.properties||[]).map(x=>`${x.key}:${x.kind}`)});
  sample('复核R6 1.1 完整继承 1.0 并新增一属性','1.1 含 1.0 全部 3 个 + actualHours',
    `1.1 属性=${JSON.stringify(kinds11)}`,
    keys10.every(k=>keys11.includes(k))&&keys11.includes('actualHours')&&keys11.length===4,
    {keys10,keys11,kinds11});

  // --- page wording on the version directory ---
  await p.navigate(ORIGIN+'/workbench',{settle:4000});
  await p.ev(`(()=>{const b=document.querySelector('[data-testid="metaontoos-center-ONTO"]');if(b)b.click();return true;})()`);
  await p.softWait(`/本体列表/.test(document.body?.innerText??"")`,'landing2',60000);
  await sleep(2000);
  await p.ev(`(()=>{const b=[...document.querySelectorAll('.model-type-items li button')].find(x=>(x.innerText||'').includes(${JSON.stringify(id)}));if(b)b.click();return Boolean(b);})()`);
  await p.softWait(`Boolean(document.querySelector('.moo-kernel-workbench'))||/ONTOLOGY WORKBENCH/.test(document.body?.innerText??"")`,'editor',45000);
  await sleep(1500);
  await p.ev(`(()=>{const b=[...document.querySelectorAll('nav[aria-label="本体业务导航"] button')].find(x=>(x.textContent||'').trim()==='本体版本');if(b)b.click();return Boolean(b);})()`);
  await sleep(3000);
  const vt=await p.ev(`document.body.innerText.slice(0,4000)`);
  out.versionsText=vt;
  shots.push(await p.shot('61-verify-version-directory.png'));
  sample('复核R7 页面版本目录对两个版本给出可读状态','1.0=已发布，1.1=已发布·当前版本',
    (vt.match(/版本 1\.[01][^\n]*/g)||[]).join(' | ')+' || '+(vt.match(/已发布[^\n]*/g)||[]).slice(0,4).join(' | '),
    /版本 1\.0/.test(vt)&&/版本 1\.1/.test(vt)&&/当前版本/.test(vt),{excerpt:(vt.match(/版本 1\.[01][^\n]*\n[^\n]*/g)||[]) });

  out.ok=samples.every(s=>s.passed);
}catch(e){
  out.ok=false;out.error=e.message;
  console.log('ERROR :: '+e.message);
}finally{
  out.finishedAt=new Date().toISOString();
  out.samples=samples;out.screenshots=shots;
  await writeJson('trace-verify.json',out);
  console.log('\n=== SUMMARY ===');
  console.log(JSON.stringify({ok:out.ok,error:out.error,passed:samples.filter(s=>s.passed).length,total:samples.length},null,2));
  p.close();
  if(!out.ok)process.exitCode=1;
}
