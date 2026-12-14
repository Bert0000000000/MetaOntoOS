// Step 4a: create a brand-new object type, add one property, save, validate and publish v1.0 —
// all through the real workbench UI, in one continuous session.
import {OUT,launch,writeJson,sleep,ensureLogin,openCenter} from './cdp.mjs';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const arg=n=>{const h=process.argv.slice(2).find(a=>a.startsWith('--'+n));return h?h.slice(n.length+3):undefined;};
const MODEL_ID=arg('id')??'ot-acc-retest1212';
const MODEL_NAME=arg('name')??'验收设备台账 1212';
const page=await launch({port:9362,profile:'chrome-profile-main',width:1600,height:1200});
const out={step:'create-and-publish-type',modelId:MODEL_ID,modelName:MODEL_NAME,samples:[],screenshots:[]};
const mark=(s,a,p,e={})=>{out.samples.push({step:s,actual:String(a).slice(0,3000),passed:p,...e});console.log(`${p?'PASS':'FAIL'} ${s} :: ${String(a).replaceAll('\n',' | ').slice(0,340)}`);};
const text=()=>page.ev('document.body?.innerText??""');
const clickExact=(label,scope='document')=>page.ev(`(()=>{const root=${scope};const b=[...root.querySelectorAll('button,[role="button"]')].find(x=>(x.textContent??'').replace(/\\s+/g,' ').trim()===${JSON.stringify(label)}&&!x.disabled);if(!b)return 'missing';b.scrollIntoView({block:'center'});b.click();return 'clicked';})()`);
const clickIncludes=(label,scope='document')=>page.ev(`(()=>{const root=${scope};const b=[...root.querySelectorAll('button,[role="button"]')].find(x=>(x.textContent??'').replace(/\\s+/g,' ').includes(${JSON.stringify(label)})&&!x.disabled);if(!b)return 'missing';b.scrollIntoView({block:'center'});b.click();return 'clicked';})()`);

try{
  await page.goto('https://192.144.136.178/workbench',{settle:4000});
  const auth=await ensureLogin(page);out.login=auth;
  if(!auth.ok)throw new Error('LOGIN_FAILED '+JSON.stringify(auth));
  const ok=await openCenter(page,'ONTO',`/本体列表|本体目录/.test(document.body?.innerText??"")`,'ontology');
  if(!ok)throw new Error('ONTOLOGY_ENTRY_FAILED');
  await sleep(2000);

  const open=await clickIncludes('新建 / 编辑本体');
  await sleep(3000);
  await page.setValue('input[name="type-model-id"]',MODEL_ID);
  await page.setValue('input[name="type-model-name"]',MODEL_NAME);
  out.screenshots.push(await page.shot('a0-create-filled.png'));
  const submit=await clickExact('确认创建');
  await sleep(7000);
  const afterCreate=await text();
  await writeFile(resolve(OUT,'a1-after-create.txt'),afterCreate);
  out.screenshots.push(await page.shot('a1-after-create.png'));
  const inWorkbench=/ONTOLOGY WORKBENCH|本体工作台/.test(afterCreate)&&afterCreate.includes(MODEL_ID);
  mark('4a/create',`open=${open} submit=${submit} workbench=${inWorkbench}`,submit==='clicked'&&inWorkbench);
  if(!inWorkbench)throw new Error('create did not land in workbench');

  const tab=await clickExact('属性');
  await sleep(2500);
  const add=await clickExact('新增属性');
  await sleep(3000);
  out.screenshots.push(await page.shot('a2-property-dialog.png'));
  mark('4a/property-open',`tab=${tab} add=${add}`,add==='clicked');
  if(add!=='clicked'){
    const d=await page.ev(`(()=>{const x=document.querySelector('[role="dialog"]');return x?x.innerText.slice(0,400):document.body.innerText.slice(0,400);})()`);
    throw new Error('新增属性 missing: '+d);
  }
  const filled=await page.ev(`(()=>{const d=document.querySelector('[role="dialog"]');if(!d)return 'no-dialog';
    const inputs=[...d.querySelectorAll('input[type="text"],input:not([type])')];
    const set=(el,v)=>{const proto=el instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto,'value').set.call(el,v);el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));};
    if(inputs.length<2)return 'too-few:'+inputs.length;
    set(inputs[0],'设备编码');set(inputs[1],'code');
    const ta=d.querySelector('textarea');if(ta)set(ta,'设备唯一编码（验收自建）');
    return {count:inputs.length,name:inputs[0].value,key:inputs[1].value};})()`);
  mark('4a/property-fill',JSON.stringify(filled),typeof filled==='object');
  out.screenshots.push(await page.shot('a3-property-filled.png'));
  const saveProp=await clickExact('保存本体草稿');
  await sleep(5000);
  const afterProp=await text();
  await writeFile(resolve(OUT,'a4-after-property.txt'),afterProp);
  out.screenshots.push(await page.shot('a4-after-property.png'));
  mark('4a/property-save',`save=${saveProp} hasProp=${/设备编码/.test(afterProp)}`,saveProp==='clicked'&&/设备编码/.test(afterProp));

  const saveDraft=await clickExact('保存草稿');
  if(saveDraft==='clicked')await sleep(4000);
  const validate=await clickExact('发布校验');
  await sleep(7000);
  const afterCheck=await text();
  await writeFile(resolve(OUT,'a5-after-check.txt'),afterCheck);
  out.screenshots.push(await page.shot('a5-check.png'));
  const checkOk=/校验通过/.test(afterCheck);
  mark('4a/validate',`saveDraft=${saveDraft} validate=${validate} passed=${checkOk} ${(afterCheck.match(/校验[^\n]*/)??[''])[0]}`,checkOk);

  const pub=await clickIncludes('发布本体版本');
  await sleep(2500);
  const confirm=await page.ev(`(()=>{const d=[...document.querySelectorAll('[role="dialog"]')].find(x=>/确认发布/.test(x.innerText??''));if(!d)return 'no-dialog';
    const b=[...d.querySelectorAll('button')].find(x=>x.textContent.trim()==='确认发布'&&!x.disabled);if(!b)return 'no-confirm';b.click();return 'clicked';})()`);
  await sleep(9000);
  const afterPublish=await text();
  await writeFile(resolve(OUT,'a6-after-publish.txt'),afterPublish);
  out.screenshots.push(await page.shot('a6-published.png'));
  const published=/已发布/.test(afterPublish);
  mark('4a/publish',`pub=${pub} confirm=${confirm} published=${published} ${(afterPublish.match(/已发布[^\n]*/)??[''])[0]}`,confirm==='clicked'&&published);
  out.publishedText=afterPublish.slice(0,1200);
  console.log('SUMMARY',JSON.stringify({modelId:MODEL_ID,created:inWorkbench,checkOk,published}));
}catch(error){
  out.error=String(error?.message??error);
  await page.shot('a9-error.png').catch(()=>{});
  console.error('ERROR',out.error);
  process.exitCode=1;
}finally{
  out.finishedAt=new Date().toISOString();
  await writeJson(resolve(OUT,'create-publish-evidence.json'),out);
  await page.close();
}
