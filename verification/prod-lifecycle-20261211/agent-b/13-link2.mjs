// Step 5 (complete attempt): fill the link-existing mapping properly (target object, source key and
// every field mapping), adopt, then publish the adoption as a new version.
import {OUT,launch,writeJson,sleep,ensureLogin,openCenter} from './cdp.mjs';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const arg=n=>{const h=process.argv.slice(2).find(a=>a.startsWith('--'+n));return h?h.slice(n.length+3):undefined;};
const TARGET=arg('target')??'ot-demo-0001';
const page=await launch({port:9365,profile:'chrome-profile-main',width:1600,height:1200});
const out={step:'link-existing',target:TARGET,samples:[],screenshots:[],notices:[]};
const mark=(s,a,p,e={})=>{out.samples.push({step:s,actual:String(a).slice(0,3000),passed:p,...e});console.log(`${p?'PASS':'FAIL'} ${s} :: ${String(a).replaceAll('\n',' | ').slice(0,340)}`);};
const panel=()=>page.ev(`(()=>{const p=document.querySelector('[data-testid="ontology-recognition"]');return p?p.innerText:'';})()`);
const clickPanel=label=>page.ev(`(()=>{const p=document.querySelector('[data-testid="ontology-recognition"]');if(!p)return 'no-panel';
  const b=[...p.querySelectorAll('button')].find(x=>(x.textContent??'').replace(/\\s+/g,' ').trim()===${JSON.stringify(label)}&&!x.disabled);
  if(!b)return 'missing';b.scrollIntoView({block:'center'});b.click();return 'clicked';})()`);
const setSelect=(ariaPrefix,{value,text,index=0}={})=>page.ev(`(()=>{const sels=[...document.querySelectorAll('select[aria-label^="'+${JSON.stringify(ariaPrefix)}+'"]')];
  const el=sels[${index}];if(!el)return 'no-select';
  const opt=[...el.options].find(o=>(${JSON.stringify(value)}!==null&&o.value===${JSON.stringify(value)})||(${JSON.stringify(text)}!==null&&o.textContent.includes(${JSON.stringify(text)})));
  if(!opt)return 'no-option:'+[...el.options].map(o=>o.textContent.trim()).join('|');
  const setter=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set;setter.call(el,opt.value);
  el.dispatchEvent(new Event('change',{bubbles:true}));return opt.textContent.trim();})()`);

try{
  await page.goto('https://192.144.136.178/workbench',{settle:4000});
  const auth=await ensureLogin(page);out.login=auth;
  if(!auth.ok)throw new Error('LOGIN_FAILED');
  const ok=await openCenter(page,'ONTO',`/本体列表|本体目录/.test(document.body?.innerText??"")`,'ontology');
  if(!ok)throw new Error('ONTOLOGY_ENTRY_FAILED');
  await sleep(1500);
  await page.ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='上传文档识别'&&!x.disabled);if(b)b.click();return Boolean(b);})()`);
  await page.waitFor(`Boolean(document.querySelector('[data-testid="ontology-recognition"]'))`,'panel',45000);
  await sleep(3000);
  const taskOpen=await page.ev(`(()=>{const p=document.querySelector('[data-testid="ontology-recognition"]');
    const b=[...p.querySelectorAll('button')].filter(x=>/recognition-equipment\\.xlsx/.test(x.textContent??'')&&!x.disabled);
    if(!b.length)return 'no-task';b[0].click();return b[0].textContent.replace(/\\s+/g,' ').trim().slice(0,60);})()`);
  await sleep(3000);
  mark('5/open-task',taskOpen,taskOpen!=='no-task');
  const picked=await page.selectByLabel('select[name="recognition-target-type"]',{value:TARGET});
  await sleep(3000);
  mark('5/select-target',JSON.stringify(picked),picked?.ok===true);

  const already=(await panel()).match(/已把\s*\d+\s*个文件工作表登记到目标对象类型（[^）]*）/)?.[0]??'';
  if(!already){
    const reg=await clickPanel('登记当前文件来源');
    await sleep(3000);
    mark('5/register-source',`click=${reg}`,reg==='clicked');
  }else{
    mark('5/register-source','复用已登记来源：'+already,true);
  }
  out.registered=await panel().then(t=>(t.match(/已把\s*\d+\s*个文件工作表登记到目标对象类型（[^）]*）/)??[''])[0]);

  const tick=await page.ev(`(()=>{const root=document.querySelector('[aria-label="识别候选"]');if(!root)return 'no-candidates';
    const cards=[...root.querySelectorAll('article')];
    for(const card of cards){const title=(card.querySelector('h3,h4,strong')?.textContent??'').trim();
      if(title.includes('设备')&&!title.includes('位置')){const box=card.querySelector('input[type="checkbox"]');if(!box)return 'no-checkbox';if(!box.checked)box.click();return {title,checked:box.checked};}}
    return 'not-found';})()`);
  await sleep(2000);
  const mode=await setSelect('采纳方式',{value:'link-existing'});
  await sleep(3000);
  mark('5/link-mode',`tick=${JSON.stringify(tick)} mode=${mode}`,mode==='采纳并关联已有对象');

  const linkTarget=await setSelect('关联目标对象',{text:'DEV-'});
  await sleep(2500);
  mark('5/link-object',`target=${linkTarget}`,Boolean(linkTarget)&&!String(linkTarget).startsWith('no-'));

  const sourceKey=await setSelect('来源标识字段',{text:'设备编码'});
  await sleep(1500);
  mark('5/source-key',`key=${sourceKey}`,Boolean(sourceKey)&&!String(sourceKey).startsWith('no-'));

  // Map each candidate property row to the workbook column of the same name.
  const rows=await page.ev(`(()=>[...document.querySelectorAll('select[aria-label^="候选属性"]')].map(s=>s.selectedOptions[0]?.textContent.trim()??''))()`);
  out.candidateRows=rows;
  const mapped=[];
  for(let i=0;i<rows.length;i++){
    const column=(rows[i].match(/设备编码|设备名称|位置编码|金额|运行状态/)??[''])[0];
    const value=column?await setSelect('来源字段',{text:column,index:i}):'skip';
    mapped.push({row:rows[i],column,set:value});
    await sleep(800);
  }
  out.mappings=mapped;
  await sleep(2000);
  await writeFile(resolve(OUT,'d0-link-config.txt'),await panel());
  out.screenshots.push(await page.shot('d0-link-configured.png'));
  mark('5/map-fields',JSON.stringify(mapped),mapped.every(m=>m.set!=='no-option:') );

  const issues=await page.ev(`(()=>{const u=document.querySelector('.moo-recognition-link-issues');return u?u.innerText.slice(0,600):'';})()`);
  out.linkIssues=issues;
  const review=await page.ev(`(()=>{const p=document.querySelector('[data-testid="ontology-recognition"]');
    const b=[...p.querySelectorAll('button')].find(x=>/核对采纳变更/.test(x.textContent??'')&&!x.disabled);
    if(!b)return {ok:false,summary:(p.innerText.match(/已选择采纳[^\\n]*/)??[''])[0]};
    b.click();return {ok:true,label:b.textContent.trim()};})()`);
  await sleep(2500);
  const dialog=await page.ev(`(()=>{const d=document.querySelector('[role="dialog"][aria-label="确认采纳识别候选"]');return d?d.innerText.slice(0,900):'';})()`);
  out.screenshots.push(await page.shot('d1-confirm.png'));
  mark('5/review',`review=${JSON.stringify(review)} issues=${issues} dialog=${dialog.replaceAll('\n',' | ').slice(0,260)}`,Boolean(dialog));
  if(!dialog)throw new Error('link 配置仍未通过：'+(issues||JSON.stringify(review)));
  out.confirmSummary=dialog;

  const confirm=await page.ev(`(()=>{const d=document.querySelector('[role="dialog"][aria-label="确认采纳识别候选"]');const b=[...d.querySelectorAll('button')].find(x=>x.textContent.trim()==='确认采纳并写入内核'&&!x.disabled);if(!b)return 'missing';b.click();return 'clicked';})()`);
  await sleep(2500);
  const commit=await page.waitFor(`(()=>{const t=document.body?.innerText??'';if(/采纳结果已在内部草稿中/.test(t))return 'committed';if(/错误|失败|冲突/.test(t))return 'failed';return '';})()`,'commit',180000).catch(()=>'timeout');
  await sleep(2500);
  await writeFile(resolve(OUT,'d2-committed.txt'),await panel());
  out.screenshots.push(await page.shot('d2-committed.png'));
  out.committed=commit==='committed';
  mark('5/commit',`confirm=${confirm} result=${commit}`,out.committed);

  if(out.committed){
    const pub=await clickPanel('发布采纳结果为新版本');
    await sleep(4000);
    const pubText=await page.ev(`(()=>{const p=document.querySelector('[data-testid="ontology-recognition"]');
      return {errors:[...p.querySelectorAll('[role="alert"],.moo-object-error')].map(x=>x.textContent.trim()).filter(Boolean),
              notices:[...p.querySelectorAll('[role="status"],.moo-object-notice')].map(x=>x.textContent.trim()).filter(Boolean).slice(0,6)};})()`);
    out.publishResult=pubText;
    await sleep(2000);
    await writeFile(resolve(OUT,'d3-publish.txt'),await panel());
    out.screenshots.push(await page.shot('d3-publish.png'));
    const failed=pubText.errors.some(e=>/模型版本不存在|失败|错误/.test(e));
    out.published=!failed;
    mark('5/publish',`click=${pub} errors=${JSON.stringify(pubText.errors).slice(0,300)} notices=${JSON.stringify(pubText.notices).slice(0,300)}`,out.published,{publishErrors:pubText.errors});
  }

  await page.ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/关闭识别审核/.test(x.textContent??''));if(b)b.click();return Boolean(b);})()`);
  await sleep(2000);
  await openCenter(page,'ONTO',`/本体列表|本体目录/.test(document.body?.innerText??"")`,'ontology-again');
  await sleep(3000);
  const listText=await page.ev('document.body?.innerText??""');
  await writeFile(resolve(OUT,'d4-ontology-list.txt'),listText);
  out.screenshots.push(await page.shot('d4-ontology-list.png'));
  const line=(listText.match(new RegExp(TARGET+'[^\\n]*'))??[''])[0];
  out.listLine=line;
  mark('5/verify-version',`line=${line}`,/1\.[1-9]/.test(line),{line});
  console.log('SUMMARY',JSON.stringify({target:TARGET,registered:out.registered,linkObject:linkTarget,sourceKey,committed:out.committed,published:out.published,listLine:line,errors:out.publishResult?.errors??[]}));
}catch(error){
  out.error=String(error?.message??error);
  await page.shot('d9-error.png').catch(()=>{});
  console.error('ERROR',out.error);
  process.exitCode=1;
}finally{
  out.finishedAt=new Date().toISOString();
  await writeJson(resolve(OUT,'link2-evidence.json'),out);
  await page.close();
}
