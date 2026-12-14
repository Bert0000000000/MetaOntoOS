// Step 1c standalone: prove the platform-record read-back for an existing object id without
// writing anything. Reuses the persisted browser session (no new login attempt).
import {OUT,launch,writeJson,sleep} from './cdp.mjs';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const arg=name=>{const hit=process.argv.slice(2).find(a=>a.startsWith('--'+name));return hit?hit.slice(name.length+3):undefined;};
const OBJECT_ID=arg('id')??'DEV-ACC-b';
const RUN_ID=arg('runId')??'acc2128';
const evidence={runId:RUN_ID,step:'instance/readback',objectId:OBJECT_ID,samples:[],screenshots:[]};
const page=await launch({port:9354,profile:'chrome-profile-main'});
try{
  await page.goto('https://192.144.136.178/workbench',{settle:4000});
  if(/\/login/i.test(await page.url()))throw new Error('SESSION_EXPIRED: 需要重新登录');
  await page.ev(`(()=>{const el=document.querySelector('[data-testid="metaontoos-center-DATA"]');if(!el)return false;el.click();return true;})()`);
  await page.waitFor(`Boolean(document.querySelector('[data-testid="data-center"]'))`,'data center',60000);
  await sleep(2000);
  await page.ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='业务对象'&&!x.disabled);if(!b)return false;b.click();return true;})()`);
  await sleep(5000);
  await page.waitFor(`Boolean(document.querySelector('[data-testid="platform-records"]'))`,'platform records',60000);
  const panelText=await page.ev(`(()=>{const p=document.querySelector('[data-testid="platform-records"]');return p?p.innerText.slice(0,800):'';})()`);
  evidence.panelText=panelText;
  const blocked=/当前工作区没有生效的已发布本体/.test(panelText);
  evidence.blocked=blocked;
  if(blocked){await writeJson(resolve(OUT,'readback-evidence.json'),evidence);throw new Error('platform records blocked');}

  // Another type may have been published meanwhile, so the page defaults to it; pin the demo type
  // in both the explorer model selector and the platform-record type selector before reading.
  const pinDemo=await page.ev(`(()=>{const out={};
    const pick=(sel,re)=>{const s=document.querySelector(sel);if(!s)return 'no-select';
      const o=[...s.options].find(x=>re.test(x.value+' '+x.textContent));if(!o)return 'no-option:'+[...s.options].map(x=>x.textContent.trim()).join('|');
      const setter=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set;setter.call(s,o.value);
      s.dispatchEvent(new Event('change',{bubbles:true}));return o.textContent.trim();};
    out.model=pick('select[name="semantic-model"]',/ot-demo-0001/);
    out.record=pick('select[name="platform-record-type"]',/ot-demo-0001/);
    return out;})()`);
  evidence.pinnedType=pinDemo;
  await sleep(4000);

  // Type the object id again (the previous run's reload cleared the panel state) and read.
  await page.setValue('input[name="platform-record-object"]',OBJECT_ID);
  await sleep(800);
  const read=await page.ev(`(()=>{const p=document.querySelector('[data-testid="platform-records"]');
    const b=[...p.querySelectorAll('button')].find(x=>x.textContent.trim()==='读取记录'&&!x.disabled);if(!b)return 'missing';b.click();return 'clicked';})()`);
  evidence.samples.push({step:'readback/click',actual:read,passed:read==='clicked'});
  await sleep(4000);
  const current=await page.ev(`(()=>{const s=document.querySelector('[aria-label="当前记录"]');return s?s.innerText.trim():'';})()`);
  await page.ev(`(()=>{const p=document.querySelector('[data-testid="platform-records"]');const b=[...p.querySelectorAll('button')].find(x=>x.textContent.trim()==='读取历史'&&!x.disabled);if(b)b.click();return Boolean(b);})()`);
  await sleep(3000);
  const history=await page.ev(`(()=>{const s=document.querySelector('[aria-label="平台记录历史"]');return s?s.innerText.trim().slice(0,1200):'';})()`);
  // The explorer list is the "list" view; capture the row text for the same object.
  const row=await page.ev(`(()=>{const t=[...document.querySelectorAll('button')].map(b=>b.textContent.replace(/\\s+/g,' ').trim()).find(x=>x.startsWith(${JSON.stringify(OBJECT_ID)}));return t??'';})()`);
  const shot=await page.shot('22-instance-readback.png');
  evidence.screenshots.push(shot);
  await writeFile(resolve(OUT,'readback.txt'),`CURRENT:\n${current}\n\nHISTORY:\n${history}\n\nLIST ROW:\n${row}\n\nPANEL:\n${panelText}`);
  const revision=(current.match(/修订\s*(\d+)/)??[])[1]??null;
  const consistent=current.includes(OBJECT_ID)&&Boolean(revision);
  evidence.samples.push({step:'readback/detail',expected:'当前记录显示对象 ID 与修订号',actual:current.replaceAll('\n',' | ').slice(0,600),passed:consistent});
  evidence.samples.push({step:'readback/list',expected:'列表行与详情一致',actual:row,passed:row.includes(OBJECT_ID)});
  evidence.objectId=OBJECT_ID;evidence.revision=revision;evidence.current=current;evidence.history=history;evidence.listRow=row;
  console.log('READBACK',JSON.stringify({objectId:OBJECT_ID,revision,listRow:row,consistent}));
  console.log('CURRENT:\n'+current);
}catch(error){
  evidence.error=String(error?.message??error);
  await page.shot('22-instance-readback-error.png').catch(()=>{});
  console.error('ERROR',evidence.error);
  process.exitCode=1;
}finally{
  evidence.finishedAt=new Date().toISOString();
  await writeJson(resolve(OUT,'readback-evidence.json'),evidence);
  await page.close();
}
