// Step 3b: give the new type one property, save the draft, validate and publish v1.0 through the
// real workbench UI. Publishing is also the ontology write that re-syncs the model channel, so the
// recognition panel is re-checked afterwards.
import {OUT,launch,writeJson,sleep} from './cdp.mjs';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const arg=name=>{const hit=process.argv.slice(2).find(a=>a.startsWith('--'+name));return hit?hit.slice(name.length+3):undefined;};
const MODEL_ID=arg('id')??'ot-acc-2128';
const MODEL_NAME=arg('name')??'验收设备台账 2128';
const page=await launch({port:9358,profile:'chrome-profile-main',width:1600,height:1200});
const out={step:'publish-type',modelId:MODEL_ID,samples:[],screenshots:[]};
const mark=(s,a,p,e={})=>{out.samples.push({step:s,actual:String(a).slice(0,2500),passed:p,...e});console.log(`${p?'PASS':'FAIL'} ${s} :: ${String(a).replaceAll('\n',' | ').slice(0,300)}`);};
const text=()=>page.ev('document.body?.innerText??""');
const clickBtn=(label,{scope='document'}={})=>page.ev(`(()=>{const root=${scope};const b=[...root.querySelectorAll('button,[role="button"]')].find(x=>(x.textContent??'').replace(/\\s+/g,' ').trim()===${JSON.stringify(label)}&&!x.disabled);if(!b)return 'missing';b.scrollIntoView({block:'center'});b.click();return 'clicked';})()`);

try{
  await page.goto('https://192.144.136.178/workbench',{settle:4000});
  if(/\/login/i.test(await page.url()))throw new Error('SESSION_EXPIRED');
  await page.ev(`(()=>{const el=document.querySelector('[data-testid="metaontoos-center-ONTO"]');if(!el)return false;el.click();return true;})()`);
  await page.waitFor(`/本体列表/.test(document.body?.innerText??"")`,'ontology',90000);
  await sleep(2500);
  // Open the type card by its name.
  const open=await page.ev(`(()=>{const nodes=[...document.querySelectorAll('button,a,[role="button"]')].filter(x=>(x.textContent??'').includes(${JSON.stringify(MODEL_NAME)}));
    if(!nodes.length)return 'missing';nodes.sort((a,b)=>a.textContent.length-b.textContent.length)[0].click();return 'clicked';})()`);
  await sleep(5000);
  await page.waitFor(`/ONTOLOGY WORKBENCH|本体工作台/.test(document.body?.innerText??"")`,'workbench',60000).catch(()=>{});
  out.screenshots.push(await page.shot('60-type-workbench.png'));
  mark('publish/open-type',`open=${open} url=${await page.url()}`,open==='clicked');

  // Properties tab -> add property.
  const tab=await page.ev(`(()=>{const t=[...document.querySelectorAll('[role="tab"],button')].find(x=>x.textContent.replace(/\\s+/g,' ').trim()==='属性');if(!t)return 'missing';t.click();return 'clicked';})()`);
  await sleep(2000);
  const add=await clickBtn('新增属性');
  await sleep(2500);
  out.screenshots.push(await page.shot('61-property-form.png'));
  mark('publish/property-open',`tab=${tab} add=${add}`,add==='clicked');
  if(add!=='clicked'){
    const dialogText=await page.ev(`(()=>{const d=document.querySelector('[role="dialog"]');return d?d.innerText.slice(0,600):'';})()`);
    throw new Error('新增属性不可用: '+dialogText);
  }
  // Fill the modal by field order (the inputs carry no name attribute).
  const filled=await page.ev(`(()=>{const d=document.querySelector('[role="dialog"]');if(!d)return 'no-dialog';
    const inputs=[...d.querySelectorAll('input[type="text"],input:not([type])')];
    const set=(el,v)=>{const proto=el instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto,'value').set.call(el,v);el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));};
    if(inputs.length<2)return 'too-few-inputs:'+inputs.length;
    set(inputs[0],'设备编码');set(inputs[1],'code');
    const ta=d.querySelector('textarea');if(ta)set(ta,'设备唯一编码（验收自建属性）');
    return {inputs:inputs.length,name:inputs[0].value,key:inputs[1].value};})()`);
  out.screenshots.push(await page.shot('62-property-filled.png'));
  mark('publish/property-fill',JSON.stringify(filled),typeof filled==='object');
  const saveProp=await clickBtn('保存本体草稿');
  await sleep(4000);
  const afterProp=await text();
  await writeFile(resolve(OUT,'publish-after-property.txt'),afterProp);
  out.screenshots.push(await page.shot('63-after-property-save.png'));
  mark('publish/property-save',`click=${saveProp} hasCode=${/设备编码|code/.test(afterProp)}`,saveProp==='clicked'&&/设备编码|code/.test(afterProp));

  // Toolbar: save draft -> validate -> publish.
  const saveDraft=await clickBtn('保存草稿');
  if(saveDraft==='clicked')await sleep(4000);
  const validate=await clickBtn('发布校验');
  await sleep(6000);
  const afterCheck=await text();
  await writeFile(resolve(OUT,'publish-after-check.txt'),afterCheck);
  out.screenshots.push(await page.shot('64-publish-check.png'));
  const checkOk=/校验通过/.test(afterCheck);
  mark('publish/validate',`saveDraft=${saveDraft} validate=${validate} passed=${checkOk} text=${afterCheck.slice(0,300).replaceAll('\n',' | ')}`,checkOk);

  const publish=await page.ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/发布本体版本/.test(x.textContent??'')&&!x.disabled);if(!b)return 'missing';b.click();return 'clicked';})()`);
  await sleep(2500);
  const confirm=await page.ev(`(()=>{const d=[...document.querySelectorAll('[role="dialog"]')].find(x=>/确认发布/.test(x.innerText??''));if(!d)return 'no-dialog';
    const b=[...d.querySelectorAll('button')].find(x=>x.textContent.trim()==='确认发布'&&!x.disabled);if(!b)return 'no-confirm';b.click();return 'clicked';})()`);
  await sleep(8000);
  const afterPublish=await text();
  await writeFile(resolve(OUT,'publish-after-publish.txt'),afterPublish);
  out.screenshots.push(await page.shot('65-published.png'));
  const publishedNotice=/已发布/.test(afterPublish)&&/版本/.test(afterPublish);
  mark('publish/publish',`publish=${publish} confirm=${confirm} notice=${(afterPublish.match(/已发布[^\n]*/)??[''])[0]}`,publishedNotice);
  out.publishedText=afterPublish.slice(0,1500);

  // Did publishing re-sync the channel? Ask the recognition panel.
  await page.ev(`(()=>{const el=document.querySelector('[data-testid="metaontoos-center-ONTO"]');if(el)el.click();return true;})()`);
  await sleep(3000);
  await page.ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='上传文档识别'&&!x.disabled);if(b)b.click();return Boolean(b);})()`);
  await sleep(7000);
  const recText=await page.ev(`(()=>{const p=document.querySelector('[data-testid="ontology-recognition"]');return p?p.innerText.slice(0,1500):'';})()`);
  await writeFile(resolve(OUT,'publish-recognition-state.txt'),recText);
  out.screenshots.push(await page.shot('66-recognition-after-publish.png'));
  const notReady=/KERNEL_NOT_READY|本体镜像尚未同步/.test(recText);
  out.recognitionBlocked=notReady;
  mark('publish/unblocks-recognition',`notReady=${notReady} text=${recText.replaceAll('\n',' | ').slice(0,260)}`,!notReady);
  console.log('SUMMARY',JSON.stringify({checkOk,publishedNotice,notReady}));
}catch(error){
  out.error=String(error?.message??error);
  await page.shot('69-publish-error.png').catch(()=>{});
  console.error('ERROR',out.error);
  process.exitCode=1;
}finally{
  out.finishedAt=new Date().toISOString();
  await writeJson(resolve(OUT,'publish-type-evidence.json'),out);
  await page.close();
}
