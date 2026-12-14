// Probe the ontology create/edit entry (the write that also flushes the model-sync queue) and
// re-read the recognition state. Read-only apart from opening dialogs.
import {OUT,launch,writeJson,sleep} from './cdp.mjs';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const page=await launch({port:9356,profile:'chrome-profile-main',width:1600,height:1200});
const out={probe:'ontology-create',samples:[],screenshots:[]};
try{
  await page.goto('https://192.144.136.178/workbench',{settle:4000});
  if(/\/login/i.test(await page.url()))throw new Error('SESSION_EXPIRED');
  await page.ev(`(()=>{const el=document.querySelector('[data-testid="metaontoos-center-ONTO"]');if(!el)return false;el.click();return true;})()`);
  await page.waitFor(`/本体列表/.test(document.body?.innerText??"")`,'ontology',90000);
  await sleep(2000);
  const landing=await page.ev('document.body?.innerText??""');
  await writeFile(resolve(OUT,'probe-ontology-landing.txt'),landing);
  out.screenshots.push(await page.shot('40-ontology-landing.png'));
  const btns=await page.ev(`JSON.stringify([...document.querySelectorAll('button')].map(b=>({l:b.textContent.replace(/\\s+/g,' ').trim().slice(0,40),d:b.disabled})).filter(x=>x.l))`);
  out.buttons=JSON.parse(btns);
  // Open the create dialog to learn the form.
  const open=await page.ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/新建 \\/ 编辑本体/.test(x.textContent??'')&&!x.disabled);if(!b)return 'missing';b.click();return 'clicked';})()`);
  await sleep(4000);
  const dialog=await page.ev(`(()=>{const d=document.querySelector('[role="dialog"]');return d?{label:d.getAttribute('aria-label'),text:d.innerText.slice(0,1500)}:null;})()`);
  out.dialog=await page.ev(`JSON.stringify(${JSON.stringify(dialog)})`).catch(()=>dialog);
  await writeFile(resolve(OUT,'probe-create-dialog.txt'),JSON.stringify(dialog,null,2));
  out.screenshots.push(await page.shot('41-create-dialog.png'));
  const fields=await page.ev(`JSON.stringify([...document.querySelectorAll('[role="dialog"] input,[role="dialog"] select,[role="dialog"] textarea,[role="dialog"] button')].map(el=>({t:el.tagName,n:el.name??null,al:el.getAttribute('aria-label'),l:(el.textContent||el.placeholder||'').replace(/\\s+/g,' ').trim().slice(0,40),d:el.disabled})).slice(0,60))`);
  out.fields=JSON.parse(fields);
  console.log('OPEN',open);
  console.log('FIELDS',fields.slice(0,1500));
  console.log('DIALOG',JSON.stringify(dialog).slice(0,600));
}catch(error){
  out.error=String(error?.message??error);
  await page.shot('49-probe-error.png').catch(()=>{});
  console.error('ERROR',out.error);
}finally{
  out.finishedAt=new Date().toISOString();
  await writeJson(resolve(OUT,'probe-create.json'),out);
  await page.close();
}
