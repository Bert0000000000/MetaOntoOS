// Browser acceptance for the second confirmed defect: platform records must list and load every
// active object type, not only the first active model. Also captures the type-first ontology list.
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {ORIGIN,OUT,launch,ensureLogin,openCenter,sleep,writeJson} from './browser.mjs';
const result={origin:ORIGIN,startedAt:new Date().toISOString(),checks:[],screenshots:[]};
const check=(id,passed,evidence)=>{result.checks.push({id,passed,evidence});console.log((passed?'PASS ':'FAIL ')+id+' :: '+String(typeof evidence==='string'?evidence:JSON.stringify(evidence)).slice(0,700));return passed;};
await mkdir(resolve(OUT,'screens'),{recursive:true});
const page=await launch({port:9369,profile:'chrome-profile-main',width:1600,height:1200});
const shot=async n=>{result.screenshots.push(await page.shot(n));};
try{
 await page.goto(ORIGIN+'/workbench',{settle:4000});
 const auth=await ensureLogin(page);result.login=auth;
 if(!auth.ok)throw new Error('LOGIN_FAILED');
 await sleep(1200);
 const ontoOpened=await openCenter(page,'ONTO',`/本体列表|本体目录|本体库/.test(document.body?.innerText??'')`,'ontology landing');
 await sleep(1800);
 const landing=await page.body();
 result.landingExcerpt=landing.slice(0,5000);
 check('landing-shows-business-names',ontoOpened&&/设备|位置|验收设备台账/.test(landing),'ontology landing loaded');
 check('landing-hides-auto-drafts',!/auto-kf-|auto-reg-/.test(landing),'no auto-* identifiers in landing text');
 await shot('ui-20-ontology-landing.png');
 const opened=await openCenter(page,'DATA',`/数据目录|数据中心|数据资产/.test(document.body?.innerText??'')`,'data center');
 check('open-data-center',opened,'data center opened');
 await sleep(1600);
 const tab=await page.ev(`(()=>{const b=[...document.querySelectorAll('button,[role="tab"]')].find(x=>x.textContent.trim()==='业务对象'&&!x.disabled);if(!b)return false;b.click();return true;})()`);
 check('open-business-objects',tab,'click 业务对象');
 await sleep(3500);
 await page.ev(`(()=>{const el=document.querySelector('[data-testid="platform-records"]');if(el)el.scrollIntoView({block:'start'});return Boolean(el);})()`);
 const ready=await page.waitFor(`Boolean(document.querySelector('select[name="platform-record-type"]'))`,'platform record selector',60000).then(()=>true).catch(()=>false);
 await sleep(2200);
 if(!ready)await shot('ui-21-records-missing.png');
 const options=await page.ev(`(()=>{const s=document.querySelector('select[name="platform-record-type"]');return s?[...s.options].map(o=>({value:o.value,text:o.textContent.trim()})):[];})()`);
 result.options=options;
 check('records-list-multiple-active-types',ready&&options.length>=4,JSON.stringify(options));
 const typeIdOf=o=>{try{const parsed=JSON.parse(o.value);return Array.isArray(parsed)?String(parsed[2]??parsed[0]):o.value;}catch{return o.value;}};
 const first=options[0]?.value;
 const alternatives=options.filter(o=>o.value!==first&&typeIdOf(o)!=='ot-demo-0001');
 const target=options.find(o=>typeIdOf(o)==='ot-demo-0001')??alternatives[0];
 if(target){
  const chosen=await page.selectByLabel('select[name="platform-record-type"]',{value:target.value});
  await sleep(2800);
  const detail=await page.ev(`(()=>{const p=document.querySelector('[data-testid="platform-records"]');if(!p)return null;return {selected:document.querySelector('select[name="platform-record-type"]')?.value,text:p.innerText.slice(0,1700),fields:[...p.querySelectorAll('form label')].map(x=>(x.textContent??'').replace(/\\s+/g,' ').trim().slice(0,80)).slice(0,10)};})()`);
  result.selectedType=target.value;result.recordsDetail=detail;
  check('records-nonfirst-type-loads',chosen?.ok===true&&detail?.selected===target.value&&Array.isArray(detail?.fields)&&detail.fields.length>0&&!Boolean(detail?.text?.match(/不可读取|不存在或已变化|定义不可读/)),JSON.stringify({chosen,selected:detail?.selected,fields:detail?.fields}));
  // Read existing demo record via form controls (real UI readback).
  if(typeIdOf(target)==='ot-demo-0001'){
   await page.setValue('input[name="platform-record-object"]','DEV-ACC-b');
   const readClicked=await page.ev(`(()=>{const p=document.querySelector('[data-testid="platform-records"]');const b=[...p.querySelectorAll('button')].find(x=>x.textContent.trim()==='读取记录'&&!x.disabled);if(!b)return false;b.click();return true;})()`);
   if(readClicked){
    const read=await page.waitFor(`/当前记录/.test(document.querySelector('[data-testid="platform-records"]')?.innerText??'')`,'platform record read',30000).then(()=>true).catch(()=>false);
    const detailAfter=await page.ev(`document.querySelector('[data-testid="platform-records"]')?.innerText??''`);
    result.recordReadExcerpt=detailAfter.slice(0,2200);
    check('records-read-existing-object',read,detailAfter.slice(0,700));
   }
  }
  await shot('ui-22-platform-records-selected.png');
 }else check('records-nonfirst-type-loads',false,'no non-first option');
 result.ok=result.checks.every(c=>c.passed);result.finishedAt=new Date().toISOString();
 await writeJson(resolve(OUT,'evidence','ui-platform-records-20261215.json'),result);
 console.log('SUMMARY',JSON.stringify({ok:result.ok,passed:result.checks.filter(c=>c.passed).length,total:result.checks.length,failed:result.checks.filter(c=>!c.passed).map(c=>c.id)}));
 if(!result.ok)process.exitCode=1;
}catch(error){
 result.error=String(error?.message??error);result.ok=false;result.finishedAt=new Date().toISOString();
 try{result.body=(await page.body()).slice(0,5000);}catch{}
 await shot('ui-29-records-error.png').catch(()=>{});
 await writeJson(resolve(OUT,'evidence','ui-platform-records-20261215.json'),result);
 console.error('ERROR',result.error);process.exitCode=1;
}finally{await page.close();}
