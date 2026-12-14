// Retest 4c / 5d after the 3fffd750 release: adopt then publish the adoption as a new version.
// mode=create  → plain adoption into the target type (4c)
// mode=link    → register the file source, adopt in link-existing mode, then publish (5d)
import {OUT,launch,writeJson,sleep,ensureLogin,openCenter} from './cdp.mjs';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const arg=n=>{const h=process.argv.slice(2).find(a=>a.startsWith('--'+n));return h?h.slice(n.length+3):undefined;};
const TARGET=arg('target')??'ot-acc-retest1212';
const MODE=arg('mode')??'create';
const CANDIDATE=arg('candidate')??'设备';
const LABEL=arg('label')??(MODE==='link'?'5d':'4c');
const ACCOUNT='1ed3a2d9-d93b-4689-8627-646a40b9ba54';
const page=await launch({port:9370,profile:'chrome-profile-main',width:1600,height:1200});
const out={label:LABEL,target:TARGET,mode:MODE,startedAt:new Date().toISOString(),samples:[],screenshots:[],notices:[],kernel:[]};
const mark=(s,a,p,e={})=>{out.samples.push({step:s,actual:String(a).slice(0,3000),passed:p,...e});console.log(`${p?'PASS':'FAIL'} ${s} :: ${String(a).replaceAll('\n',' | ').slice(0,340)}`);};
const panel=()=>page.ev(`(()=>{const p=document.querySelector('[data-testid="ontology-recognition"]');return p?p.innerText:'';})()`);
const clickPanel=label=>page.ev(`(()=>{const p=document.querySelector('[data-testid="ontology-recognition"]');if(!p)return 'no-panel';
  const b=[...p.querySelectorAll('button')].find(x=>(x.textContent??'').replace(/\\s+/g,' ').trim()===${JSON.stringify(label)}&&!x.disabled);
  if(!b)return 'missing';b.scrollIntoView({block:'center'});b.click();return 'clicked';})()`);
const setSelect=(prefix,{value,text,index=0}={})=>page.ev(`(()=>{const sels=[...document.querySelectorAll('select[aria-label^="'+${JSON.stringify(prefix)}+'"]')];
  const el=sels[${index}];if(!el)return 'no-select';
  const opt=[...el.options].find(o=>(${JSON.stringify(value)}!==null&&o.value===${JSON.stringify(value)})||(${JSON.stringify(text)}!==null&&o.textContent.includes(${JSON.stringify(text)})));
  if(!opt)return 'no-option:'+[...el.options].map(o=>o.textContent.trim()).join('|');
  const setter=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set;setter.call(el,opt.value);
  el.dispatchEvent(new Event('change',{bubbles:true}));return opt.textContent.trim();})()`);
const kernelRead=async(path,label)=>{
  const result=await page.ev(`(async()=>{try{
    const r=await fetch(${JSON.stringify(path)},{credentials:'include',headers:{'x-metaontoos-account-match':${JSON.stringify(ACCOUNT)},'accept':'application/json'}});
    const t=await r.text();return {status:r.status,body:t.slice(0,4000)};}catch(e){return {status:0,body:String(e)}}})()`);
  out.kernel.push({label,path,...result});
  return result;
};

try{
  await page.goto('https://192.144.136.178/workbench',{settle:4000});
  const auth=await ensureLogin(page);out.login=auth;
  if(!auth.ok)throw new Error('LOGIN_FAILED '+JSON.stringify(auth));
  // First probe which kernel API base answers, so the read-back uses a real endpoint.
  for(const p of ['/metaontoos-platform/ontology-kernel-api/models?pageSize=50','/ontology-kernel-api/models?pageSize=50']){
    const r=await kernelRead(p,'probe');
    console.log('PROBE',p,'→',r.status,r.body.slice(0,120).replaceAll('\n',' '));
    if(r.status===200&&/model|version|typeId/i.test(r.body)){out.kernelBase=p.split('/models')[0];break;}
  }
  const ok=await openCenter(page,'ONTO',`/本体列表|本体目录/.test(document.body?.innerText??"")`,'ontology');
  if(!ok)throw new Error('ONTOLOGY_ENTRY_FAILED');
  await sleep(1500);
  await page.ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='上传文档识别'&&!x.disabled);if(b)b.click();return Boolean(b);})()`);
  await page.waitFor(`Boolean(document.querySelector('[data-testid="ontology-recognition"]'))`,'panel',45000);
  await sleep(3000);
  const taskOpen=await page.ev(`(()=>{const p=document.querySelector('[data-testid="ontology-recognition"]');
    const b=[...p.querySelectorAll('button')].filter(x=>/recognition-equipment\\.xlsx/.test(x.textContent??'')&&!x.disabled);
    if(!b.length)return 'no-task';b[0].click();return b[0].textContent.replace(/\\s+/g,' ').trim().slice(0,60);})()`);
  await sleep(3500);
  mark('open-task',taskOpen,taskOpen!=='no-task');
  const picked=await page.selectByLabel('select[name="recognition-target-type"]',{value:TARGET});
  await sleep(3500);
  mark('select-target',JSON.stringify(picked),picked?.ok===true);
  if(!picked?.ok)throw new Error('target not selectable: '+JSON.stringify(picked));
  out.targetLine=(await panel()).match(/目标对象类型：[^\n]*/)?.[0]??'';

  if(MODE==='link'){
    const reg=await clickPanel('登记当前文件来源');
    await sleep(3000);
    const regLine=(await panel()).match(/已把\s*\d+\s*个文件工作表登记到目标对象类型[^\n]*/)?.[0]??'';
    out.registration=regLine;
    mark('register-source',`click=${reg} line=${regLine}`,reg==='clicked'||Boolean(regLine));
  }

  const tick=await page.ev(`(()=>{const root=document.querySelector('[aria-label="识别候选"]');if(!root)return 'no-candidates';
    const cards=[...root.querySelectorAll('article')];
    const want=${JSON.stringify(CANDIDATE)};
    for(const card of cards){const title=(card.querySelector('h3,h4,strong')?.textContent??'').trim();
      const hit=want==='设备'?(title.includes('设备')&&!title.includes('位置')):title.includes(want);
      if(hit){const box=card.querySelector('input[type="checkbox"]');if(!box)return 'no-checkbox';if(!box.checked)box.click();return {title,checked:box.checked};}}
    return 'not-found:'+cards.map(c=>(c.querySelector('h3,h4,strong')?.textContent??'').trim()).join('|');})()`);
  await sleep(2000);
  mark('tick-candidate',JSON.stringify(tick),typeof tick==='object');

  if(MODE==='link'){
    const mode=await setSelect('采纳方式',{value:'link-existing'});
    await sleep(3000);
    const linkTarget=await setSelect('关联目标对象',{value:undefined,text:'演示设备台账'});
    await sleep(2500);
    const sourceKey=await setSelect('来源标识字段',{text:'设备编码'});
    await sleep(1500);
    const rows=await page.ev(`(()=>[...document.querySelectorAll('select[aria-label^="候选属性"]')].map(s=>s.selectedOptions[0]?.textContent.trim()??''))()`);
    const mapped=[];
    for(let i=0;i<rows.length;i++){
      const column=(rows[i].match(/设备编码|设备名称|位置编码|金额|运行状态/)??[''])[0];
      const v=column?await setSelect('来源字段',{text:column,index:i}):'skip';
      mapped.push({row:rows[i],column,set:v});
      await sleep(700);
    }
    out.mappings=mapped;
    mark('link-config',`mode=${mode} target=${linkTarget} key=${sourceKey} mapped=${JSON.stringify(mapped).slice(0,300)}`,mode==='采纳并关联已有对象'&&Boolean(sourceKey)&&!String(sourceKey).startsWith('no-'));
  }
  await sleep(1500);
  await page.shot(`r-${LABEL}-configured.png`).then(s=>out.screenshots.push(s)).catch(()=>{});

  const review=await page.ev(`(()=>{const p=document.querySelector('[data-testid="ontology-recognition"]');
    const b=[...p.querySelectorAll('button')].find(x=>/核对采纳变更/.test(x.textContent??'')&&!x.disabled);
    if(!b)return {ok:false,issues:(document.querySelector('.moo-recognition-link-issues')?.innerText??''),summary:(p.innerText.match(/已选择采纳[^\\n]*/)??[''])[0]};
    b.click();return {ok:true,label:b.textContent.trim()};})()`);
  await sleep(2500);
  const dialog=await page.ev(`(()=>{const d=document.querySelector('[role="dialog"][aria-label="确认采纳识别候选"]');return d?d.innerText.slice(0,900):'';})()`);
  out.screenshots.push(await page.shot(`r-${LABEL}-confirm.png`));
  mark('review',JSON.stringify(review)+' | '+dialog.replaceAll('\n',' | ').slice(0,260),Boolean(dialog));
  if(!dialog)throw new Error('adoption review blocked: '+JSON.stringify(review));
  const confirm=await page.ev(`(()=>{const d=document.querySelector('[role="dialog"][aria-label="确认采纳识别候选"]');const b=[...d.querySelectorAll('button')].find(x=>x.textContent.trim()==='确认采纳并写入内核'&&!x.disabled);if(!b)return 'missing';b.click();return 'clicked';})()`);
  await sleep(2500);
  const commit=await page.waitFor(`(()=>{const t=document.body?.innerText??'';if(/采纳结果已在内部草稿中/.test(t))return 'committed';
    if(/服务拒绝了|已明确拒绝|不完整\\/不唯一|错误|失败|冲突/.test(t))return 'rejected';return '';})()`,'commit',180000).catch(()=>'timeout');
  await sleep(2500);
  const commitLine=(await panel()).match(/已写入内核 draft[^\n]*/)?.[0]??'';
  if(commit==='rejected'){
    out.commitError=await page.ev(`(()=>{const p=document.querySelector('[data-testid="ontology-recognition"]');
      return [...p.querySelectorAll('[role="alert"],.moo-object-error')].map(x=>x.textContent.trim()).filter(Boolean).join(' | ');})()`);
  }
  out.commitLine=commitLine;
  out.screenshots.push(await page.shot(`r-${LABEL}-committed.png`));
  mark('commit',`confirm=${confirm} result=${commit} line=${commitLine}`,commit==='committed');
  if(commit!=='committed')throw new Error('adoption commit did not complete');

  // 4c / 5d: publish the adoption as a new version (the step that used to fail).
  const before=await kernelRead(`${out.kernelBase??'/ontology-kernel-api'}/models/active?typeId=${TARGET}`,'active-before');
  out.screenshots.push(await page.shot(`r-${LABEL}-before-publish.png`));
  const pub=await clickPanel('发布采纳结果为新版本');
  const wait=await page.waitFor(`(()=>{const p=document.querySelector('[data-testid="ontology-recognition"]');if(!p)return '';
    const err=[...p.querySelectorAll('[role="alert"],.moo-object-error')].map(x=>x.textContent.trim()).filter(Boolean).join(' | ');
    if(/模型版本不存在|失败|错误/.test(err))return 'failed:'+err;
    const ok=[...p.querySelectorAll('[role="status"],.moo-object-notice')].map(x=>x.textContent.trim()).filter(t=>/发布|新版本|版本\s*\d/.test(t)).join(' | ');
    if(/已发布|发布完成|新版本/.test(ok))return 'published:'+ok;
    return '';})()`,'publish',180000).catch(()=>'timeout');
  await sleep(3500);
  const afterPanel=await panel();
  await writeFile(resolve(OUT,`r-${LABEL}-after-publish.txt`),afterPanel);
  const errs=await page.ev(`(()=>{const p=document.querySelector('[data-testid="ontology-recognition"]');
    return [...p.querySelectorAll('[role="alert"],.moo-object-error')].map(x=>x.textContent.trim()).filter(Boolean);})()`);
  const oks=await page.ev(`(()=>{const p=document.querySelector('[data-testid="ontology-recognition"]');
    return [...p.querySelectorAll('[role="status"],.moo-object-notice')].map(x=>x.textContent.trim()).filter(Boolean).slice(0,8);})()`);
  out.publishErrors=errs;out.publishNotices=oks;out.publishWait=wait;
  out.screenshots.push(await page.shot(`r-${LABEL}-published.png`));
  const succeeded=String(wait).startsWith('published')&&!errs.some(e=>/模型版本不存在|失败|错误/.test(e));
  mark('publish',`click=${pub} wait=${wait.slice(0,160)} errors=${JSON.stringify(errs)} notices=${JSON.stringify(oks).slice(0,300)}`,succeeded);

  // Read back the version/sources/bindings from the kernel API.
  await sleep(2500);
  const models=await kernelRead(`${out.kernelBase??'/ontology-kernel-api'}/models?pageSize=50`,'models');
  const active=await kernelRead(`${out.kernelBase??'/ontology-kernel-api'}/models/active?typeId=${TARGET}`,'active-after');
  out.activeBefore=before;out.activeAfter=active;out.models=models;
  let activeJson=null;try{activeJson=JSON.parse(active.body);}catch{}
  out.activeVersion=activeJson?.version??activeJson?.model?.version??null;
  out.activeSources=activeJson?.sources??activeJson?.model?.sources??null;
  out.activeBindings=activeJson?.bindings??activeJson?.model?.bindings??null;
  mark('kernel-readback',`status=${active.status} version=${JSON.stringify(out.activeVersion)} sources=${JSON.stringify(out.activeSources).slice(0,200)} body=${active.body.slice(0,300)}`,active.status===200,{version:out.activeVersion});

  // Ontology list line for the target type.
  await page.ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/关闭识别审核/.test(x.textContent??''));if(b)b.click();return Boolean(b);})()`);
  await sleep(2000);
  await openCenter(page,'ONTO',`/本体列表|本体目录/.test(document.body?.innerText??"")`,'ontology-again');
  await sleep(3500);
  const listText=await page.ev('document.body?.innerText??""');
  await writeFile(resolve(OUT,`r-${LABEL}-ontology-list.txt`),listText);
  out.screenshots.push(await page.shot(`r-${LABEL}-ontology-list.png`));
  const line=(listText.match(new RegExp(TARGET+'[^\\n]*'))??[''])[0];
  out.listLine=line;
  mark('verify-list',`line=${line}`,Boolean(line),{line});
  console.log('SUMMARY',JSON.stringify({label:LABEL,target:TARGET,mode:MODE,publishWait:wait.slice(0,120),errors:errs,listLine:line,activeVersion:out.activeVersion}));
}catch(error){
  out.error=String(error?.message??error);
  await page.shot(`r-${LABEL}-error.png`).catch(()=>{});
  console.error('ERROR',out.error);
  process.exitCode=1;
}finally{
  out.finishedAt=new Date().toISOString();
  await writeJson(resolve(OUT,`retest-${LABEL}.json`),out);
  await page.close();
}
