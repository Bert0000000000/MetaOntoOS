// Step 3a: create a brand-new object type through the real UI, then re-read the recognition
// panel to see whether the ontology write flushed the pending model-sync queue.
import {OUT,launch,writeJson,sleep} from './cdp.mjs';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const arg=name=>{const hit=process.argv.slice(2).find(a=>a.startsWith('--'+name));return hit?hit.slice(name.length+3):undefined;};
const MODEL_ID=arg('id')??'ot-acc-2128';
const MODEL_NAME=arg('name')??'验收设备台账 2128';
const page=await launch({port:9357,profile:'chrome-profile-main',width:1600,height:1200});
const out={step:'create-type',modelId:MODEL_ID,modelName:MODEL_NAME,samples:[],screenshots:[]};
const mark=(step,actual,passed,extra={})=>{out.samples.push({step,actual:String(actual).slice(0,3000),passed,...extra});console.log(`${passed?'PASS':'FAIL'} ${step} :: ${String(actual).replaceAll('\n',' | ').slice(0,320)}`);};
try{
  await page.goto('https://192.144.136.178/workbench',{settle:4000});
  if(/\/login/i.test(await page.url()))throw new Error('SESSION_EXPIRED');
  await page.ev(`(()=>{const el=document.querySelector('[data-testid="metaontoos-center-ONTO"]');if(!el)return false;el.click();return true;})()`);
  await page.waitFor(`/本体列表/.test(document.body?.innerText??"")`,'ontology',90000);
  await sleep(2000);
  await page.ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/新建 \\/ 编辑本体/.test(x.textContent??'')&&!x.disabled);if(!b)return false;b.click();return true;})()`);
  await sleep(3000);
  await page.setValue('input[name="type-model-id"]',MODEL_ID);
  await page.setValue('input[name="type-model-name"]',MODEL_NAME);
  out.screenshots.push(await page.shot('50-create-type-filled.png'));
  const submit=await page.ev(`(()=>{const d=document.querySelector('[role="dialog"]');const b=[...d.querySelectorAll('button')].find(x=>x.textContent.trim()==='确认创建'&&!x.disabled);if(!b)return 'missing';b.click();return 'clicked';})()`);
  await sleep(7000);
  const after=await page.ev('document.body?.innerText??""');
  await writeFile(resolve(OUT,'create-type-after.txt'),after);
  out.screenshots.push(await page.shot('51-after-create.png'));
  const created=new RegExp(MODEL_ID).test(after)||new RegExp(MODEL_NAME).test(after);
  mark('create-type/submit',`submit=${submit} created=${created}`,submit==='clicked'&&created);
  out.landing=after.slice(0,1500);

  // Does the recognition panel still answer KERNEL_NOT_READY?
  await page.ev(`(()=>{const el=document.querySelector('[data-testid="metaontoos-center-ONTO"]');if(el)el.click();return true;})()`);
  await sleep(3000);
  const openRec=await page.ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='上传文档识别'&&!x.disabled);if(!b)return 'missing';b.click();return 'clicked';})()`);
  await sleep(6000);
  const recText=await page.ev(`(()=>{const p=document.querySelector('[data-testid="ontology-recognition"]');return p?p.innerText.slice(0,1200):'';})()`);
  await writeFile(resolve(OUT,'create-type-recognition.txt'),recText);
  out.screenshots.push(await page.shot('52-recognition-after-create.png'));
  const notReady=/KERNEL_NOT_READY|本体镜像尚未同步/.test(recText);
  out.recognitionBlocked=notReady;
  mark('create-type/unblocks-recognition',`open=${openRec} notReady=${notReady} text=${recText.replaceAll('\n',' | ').slice(0,260)}`,!notReady);
  console.log('SUMMARY',JSON.stringify({created,notReady}));
}catch(error){
  out.error=String(error?.message??error);
  await page.shot('59-create-error.png').catch(()=>{});
  console.error('ERROR',out.error);
  process.exitCode=1;
}finally{
  out.finishedAt=new Date().toISOString();
  await writeJson(resolve(OUT,'create-type-evidence.json'),out);
  await page.close();
}
