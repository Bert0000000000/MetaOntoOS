// Compact state read: ontology list rows, recognition panel state, adoption target options.
import {OUT,launch,writeJson,sleep} from './cdp.mjs';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const page=await launch({port:9359,profile:'chrome-profile-main',width:1600,height:1200});
const out={probe:'state',screenshots:[]};
try{
  await page.goto('https://192.144.136.178/workbench',{settle:4000});
  if(/\/login/i.test(await page.url()))throw new Error('SESSION_EXPIRED');
  await page.ev(`(()=>{const el=document.querySelector('[data-testid="metaontoos-center-ONTO"]');if(!el)return false;el.click();return true;})()`);
  await page.waitFor(`/本体列表/.test(document.body?.innerText??"")`,'ontology',90000);
  await sleep(2500);
  out.list=(await page.ev('document.body?.innerText??""')).slice(0,1200);
  out.screenshots.push(await page.shot('70-ontology-list.png'));
  const rows=await page.ev(`JSON.stringify([...document.querySelectorAll('button,a,[role="button"]')].map(b=>b.textContent.replace(/\\s+/g,' ').trim()).filter(t=>/ot-|版本/.test(t)).slice(0,20))`);
  out.rows=JSON.parse(rows);
  await page.ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='上传文档识别'&&!x.disabled);if(b)b.click();return Boolean(b);})()`);
  await sleep(8000);
  const rec=await page.ev(`(()=>{const p=document.querySelector('[data-testid="ontology-recognition"]');return p?p.innerText.slice(0,1800):'';})()`);
  out.recognition=rec;
  out.blocked=/KERNEL_NOT_READY|本体镜像尚未同步/.test(rec);
  out.screenshots.push(await page.shot('71-recognition-state.png'));
  const types=await page.ev(`(()=>{const s=document.querySelector('select[name="recognition-target-type"]');if(!s)return null;return [...s.options].map(o=>o.textContent.trim());})()`);
  out.targetTypes=types;
  await writeFile(resolve(OUT,'state-probe.txt'),`LIST:\n${out.list}\n\nROWS:\n${JSON.stringify(out.rows,null,2)}\n\nRECOGNITION:\n${rec}\n\nTARGET TYPES:\n${JSON.stringify(types)}`);
  console.log('ROWS',rows.slice(0,800));
  console.log('BLOCKED',out.blocked);
  console.log('TARGETS',JSON.stringify(types));
  console.log('REC',rec.replaceAll('\n',' | ').slice(0,600));
}catch(error){
  out.error=String(error?.message??error);
  await page.shot('79-state-error.png').catch(()=>{});
  console.error('ERROR',out.error);
}finally{
  out.finishedAt=new Date().toISOString();
  await writeJson(resolve(OUT,'state-probe.json'),out);
  await page.close();
}
