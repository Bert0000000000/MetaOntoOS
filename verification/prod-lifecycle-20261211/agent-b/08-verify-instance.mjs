// 1c re-verification: read the instance back through the business-object explorer, which can
// switch object types (the platform-record panel is bound to the single workspace-active type).
import {OUT,launch,writeJson,sleep} from './cdp.mjs';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const arg=n=>{const h=process.argv.slice(2).find(a=>a.startsWith('--'+n));return h?h.slice(n.length+3):undefined;};
const OBJECT_ID=arg('id')??'DEV-ACC-b';
const page=await launch({port:9360,profile:'chrome-profile-main',width:1600,height:1200});
const out={step:'verify-instance',objectId:OBJECT_ID,samples:[],screenshots:[]};
const mark=(s,a,p,e={})=>{out.samples.push({step:s,actual:String(a).slice(0,2500),passed:p,...e});console.log(`${p?'PASS':'FAIL'} ${s} :: ${String(a).replaceAll('\n',' | ').slice(0,340)}`);};
try{
  await page.goto('https://192.144.136.178/workbench',{settle:4000});
  if(/\/login/i.test(await page.url()))throw new Error('SESSION_EXPIRED');
  await page.ev(`(()=>{const el=document.querySelector('[data-testid="metaontoos-center-DATA"]');if(!el)return false;el.click();return true;})()`);
  await page.waitFor(`Boolean(document.querySelector('[data-testid="data-center"]'))`,'data center',60000);
  await sleep(2000);
  await page.ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='业务对象'&&!x.disabled);if(b)b.click();return Boolean(b);})()`);
  await page.waitFor(`Boolean(document.querySelector('select[name="semantic-model"]'))`,'semantic explorer',90000);
  await sleep(3000);
  const options=await page.ev(`(()=>{const s=document.querySelector('select[name="semantic-model"]');return [...s.options].map(o=>({v:o.value,t:o.textContent.trim()}));})()`);
  out.modelOptions=options;
  const picked=await page.ev(`(()=>{const s=document.querySelector('select[name="semantic-model"]');const o=[...s.options].find(x=>/ot demo 0001|ot-demo-0001/i.test(x.textContent+' '+x.value));if(!o)return 'no-option';
    const setter=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set;setter.call(s,o.value);s.dispatchEvent(new Event('change',{bubbles:true}));return o.textContent.trim();})()`);
  mark('verify/pick-type',`picked=${picked} options=${JSON.stringify(options)}`,picked!=='no-option');
  await sleep(5000);
  // Filter by the instance code through the real search control.
  const searched=await page.ev(`(()=>{const i=document.querySelector('input[name="semantic-search"]');if(!i)return 'no-input';
    const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;setter.call(i,${JSON.stringify(OBJECT_ID)});
    i.dispatchEvent(new Event('input',{bubbles:true}));i.dispatchEvent(new Event('change',{bubbles:true}));
    const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='搜索'&&!x.disabled);if(!b)return 'no-search-button';b.click();return 'searched';})()`);
  await sleep(5000);
  const rows=await page.ev(`JSON.stringify([...document.querySelectorAll('button')].map(b=>b.textContent.replace(/\\s+/g,' ').trim()).filter(t=>/业务记录/.test(t)).slice(0,10))`);
  out.rows=JSON.parse(rows);
  const text=await page.ev('document.body?.innerText??""');
  await writeFile(resolve(OUT,'verify-instance.txt'),text);
  out.screenshots.push(await page.shot('80-instance-list.png'));
  const found=out.rows.some(r=>r.includes(OBJECT_ID));
  mark('verify/list',`search=${searched} rows=${JSON.stringify(out.rows)}`,found);
  // Open the row to read the detail values.
  if(found){
    await page.ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.replace(/\\s+/g,' ').trim().startsWith(${JSON.stringify(OBJECT_ID)}));if(b)b.click();return Boolean(b);})()`);
    await sleep(5000);
    const detail=await page.ev(`(()=>{const t=document.body?.innerText??'';const i=t.indexOf(${JSON.stringify(OBJECT_ID)});return t.slice(Math.max(0,i-200),i+1200);})()`);
    out.detail=detail;
    out.screenshots.push(await page.shot('81-instance-detail.png'));
    const revision=(detail.match(/修订\s*(\d+)/)??[])[1]??null;
    out.revision=revision;
    mark('verify/detail',`revision=${revision} detail=${detail.replaceAll('\n',' | ').slice(0,400)}`,Boolean(revision));
  }
  console.log('SUMMARY',JSON.stringify({picked,found,revision:out.revision,rows:out.rows}));
}catch(error){
  out.error=String(error?.message??error);
  await page.shot('89-verify-error.png').catch(()=>{});
  console.error('ERROR',out.error);
  process.exitCode=1;
}finally{
  out.finishedAt=new Date().toISOString();
  await writeJson(resolve(OUT,'verify-instance.json'),out);
  await page.close();
}
