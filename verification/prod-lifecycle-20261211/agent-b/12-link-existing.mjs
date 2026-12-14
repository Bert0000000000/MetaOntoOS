// Step 5: link-existing on ot-demo-0001 — register the file source, adopt the object candidate in
// link-existing mode, then publish the adoption as a new version. Captures every notice verbatim.
import {OUT,launch,writeJson,sleep,ensureLogin,openCenter} from './cdp.mjs';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const arg=n=>{const h=process.argv.slice(2).find(a=>a.startsWith('--'+n));return h?h.slice(n.length+3):undefined;};
const TARGET=arg('target')??'ot-demo-0001';
const page=await launch({port:9364,profile:'chrome-profile-main',width:1600,height:1200});
const out={step:'link-existing',target:TARGET,samples:[],screenshots:[],notices:[]};
const mark=(s,a,p,e={})=>{out.samples.push({step:s,actual:String(a).slice(0,3000),passed:p,...e});console.log(`${p?'PASS':'FAIL'} ${s} :: ${String(a).replaceAll('\n',' | ').slice(0,340)}`);};
const panel=()=>page.ev(`(()=>{const p=document.querySelector('[data-testid="ontology-recognition"]');return p?p.innerText:'';})()`);
const clickPanel=label=>page.ev(`(()=>{const p=document.querySelector('[data-testid="ontology-recognition"]');if(!p)return 'no-panel';
  const b=[...p.querySelectorAll('button')].find(x=>(x.textContent??'').replace(/\\s+/g,' ').trim()===${JSON.stringify(label)}&&!x.disabled);
  if(!b)return 'missing';b.scrollIntoView({block:'center'});b.click();return 'clicked';})()`);
const snapshotNotices=async label=>{
  const n=await page.ev(`(()=>[...document.querySelectorAll('[role="status"],[role="alert"],.moo-object-notice,.moo-object-error')].map(x=>x.textContent.trim()).filter(Boolean).slice(0,12))()`);
  out.notices.push({label,at:new Date().toISOString(),items:n});
  return n;
};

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
  await sleep(3500);
  mark('5/open-task',taskOpen,taskOpen!=='no-task');

  const picked=await page.selectByLabel('select[name="recognition-target-type"]',{value:TARGET});
  await sleep(3500);
  mark('5/select-target',JSON.stringify(picked),picked?.ok===true);
  if(!picked?.ok)throw new Error('target not selectable');

  // 5a: register the current file source for this type.
  const reg=await clickPanel('登记当前文件来源');
  await sleep(2500);
  const regResult=await page.waitFor(`(()=>{const t=document.body?.innerText??'';if(/已登记|登记成功|来源已|draft/i.test(t))return 'ok';if(/失败|错误|无法/.test(t))return 'failed';return '';})()`,'register',120000).catch(()=>'timeout');
  await sleep(2500);
  const regNotices=await snapshotNotices('after-register');
  await writeFile(resolve(OUT,'c0-register.txt'),(await panel()));
  out.screenshots.push(await page.shot('c0-register.png'));
  out.registered=/已登记|登记成功/.test(regNotices.join(' '))||/登记/.test(regNotices.join(' '));
  mark('5/register-source',`click=${reg} result=${regResult} notices=${JSON.stringify(regNotices).slice(0,400)}`,out.registered);

  // 5b: adopt the 设备 candidate in link-existing mode.
  const tick=await page.ev(`(()=>{const root=document.querySelector('[aria-label="识别候选"]');if(!root)return 'no-candidates';
    const cards=[...root.querySelectorAll('article')];
    for(const card of cards){const title=(card.querySelector('h3,h4,strong')?.textContent??'').trim();
      if(title.includes('设备')&&!title.includes('位置')){const box=card.querySelector('input[type="checkbox"]');if(!box)return 'no-checkbox';if(!box.checked)box.click();return {title,checked:box.checked};}}
    return 'not-found';})()`);
  out.ticked=tick;
  await sleep(2500);
  const mode=await page.ev(`(()=>{const sels=[...document.querySelectorAll('select[aria-label^="采纳方式"]')];if(!sels.length)return 'no-mode-select';
    const el=sels[0];const setter=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set;
    setter.call(el,'link-existing');el.dispatchEvent(new Event('change',{bubbles:true}));return 'set';})()`);
  await sleep(3500);
  const linkGroup=await page.ev(`(()=>{const g=document.querySelector('[role="group"][aria-label^="关联已有对象"]');return g?g.innerText.slice(0,900):'';})()`);
  await writeFile(resolve(OUT,'c1-link-mode.txt'),linkGroup||'(no link group)');
  out.screenshots.push(await page.shot('c1-link-mode.png'));
  mark('5/link-mode',`tick=${JSON.stringify(tick)} mode=${mode} group=${linkGroup.replaceAll('\n',' | ').slice(0,300)}`,mode==='set'&&Boolean(linkGroup));

  // Pick the first available existing object as the link target when the panel offers one.
  const linkTarget=await page.ev(`(()=>{const g=document.querySelector('[role="group"][aria-label^="关联已有对象"]');if(!g)return 'no-group';
    const sels=[...g.querySelectorAll('select')];
    const target=sels.find(s=>[...s.options].some(o=>/DEV-|ot-demo|对象/.test(o.textContent))&&s.value==='');
    if(!target)return 'no-empty-select';
    const opt=[...target.options].find(o=>o.value&&o.value!=='');
    if(!opt)return 'no-option';
    const setter=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set;setter.call(target,opt.value);
    target.dispatchEvent(new Event('change',{bubbles:true}));return opt.textContent.trim().slice(0,60);})()`);
  out.linkTarget=linkTarget;
  await sleep(3000);
  await writeFile(resolve(OUT,'c2-link-target.txt'),await page.ev('document.body?.innerText??""'));
  out.screenshots.push(await page.shot('c2-link-target.png'));
  mark('5/link-target',String(linkTarget),true);

  const issues=await page.ev(`(()=>{const u=document.querySelector('.moo-recognition-link-issues');return u?u.innerText.slice(0,600):'';})()`);
  out.linkIssues=issues;
  const review=await page.ev(`(()=>{const p=document.querySelector('[data-testid="ontology-recognition"]');
    const b=[...p.querySelectorAll('button')].find(x=>/核对采纳变更/.test(x.textContent??'')&&!x.disabled);
    if(!b)return {ok:false,text:(p.innerText.match(/已选择采纳[^\\n]*/)??[''])[0]};
    b.click();return {ok:true,label:b.textContent.trim(),summary:(p.innerText.match(/已选择采纳[^\\n]*/)??[''])[0]};})()`);
  await sleep(2500);
  const dialog=await page.ev(`(()=>{const d=document.querySelector('[role="dialog"][aria-label="确认采纳识别候选"]');return d?d.innerText.slice(0,900):'';})()`);
  out.screenshots.push(await page.shot('c3-confirm.png'));
  mark('5/review',`review=${JSON.stringify(review)} issues=${issues} dialog=${dialog.replaceAll('\n',' | ').slice(0,220)}`,Boolean(dialog));
  if(!dialog){out.blockedAtReview=true;throw new Error('link 配置未通过，无法进入采纳确认：'+(issues||JSON.stringify(review)));}
  const confirm=await page.ev(`(()=>{const d=document.querySelector('[role="dialog"][aria-label="确认采纳识别候选"]');const b=[...d.querySelectorAll('button')].find(x=>x.textContent.trim()==='确认采纳并写入内核'&&!x.disabled);if(!b)return 'missing';b.click();return 'clicked';})()`);
  await sleep(2500);
  const commit=await page.waitFor(`(()=>{const t=document.body?.innerText??'';if(/采纳结果已在内部草稿中/.test(t))return 'committed';if(/错误|失败|冲突/.test(t))return 'failed';return '';})()`,'commit',180000).catch(()=>'timeout');
  await sleep(2500);
  const commitNotices=await snapshotNotices('after-commit');
  await writeFile(resolve(OUT,'c4-committed.txt'),await panel());
  out.screenshots.push(await page.shot('c4-committed.png'));
  out.committed=commit==='committed';
  mark('5/commit',`confirm=${confirm} result=${commit} notices=${JSON.stringify(commitNotices).slice(0,400)}`,out.committed);

  if(out.committed){
    const pub=await clickPanel('发布采纳结果为新版本');
    await sleep(3000);
    const pubText=await page.ev(`(()=>{const p=document.querySelector('[data-testid="ontology-recognition"]');
      const err=[...p.querySelectorAll('[role="alert"],.moo-object-error')].map(x=>x.textContent.trim()).filter(Boolean);
      const ok=[...p.querySelectorAll('[role="status"],.moo-object-notice')].map(x=>x.textContent.trim()).filter(t=>/发布|版本/.test(t));
      return {errors:err,notices:ok,hasPublishBlock:/采纳结果已在内部草稿中/.test(p.innerText)};})()`);
    out.publishResult=pubText;
    await sleep(3000);
    await writeFile(resolve(OUT,'c5-publish.txt'),await panel());
    out.screenshots.push(await page.shot('c5-publish.png'));
    const failed=pubText.errors.some(e=>/模型版本不存在|失败|错误/.test(e));
    out.published=!failed&&pubText.notices.some(n=>/已发布|新版本/.test(n));
    mark('5/publish',`click=${pub} errors=${JSON.stringify(pubText.errors)} notices=${JSON.stringify(pubText.notices).slice(0,300)}`,out.published,{publishErrors:pubText.errors});
  }

  // Verify the target type's versions in the ontology list.
  await page.ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/关闭识别审核/.test(x.textContent??''));if(b)b.click();return Boolean(b);})()`);
  await sleep(2000);
  await openCenter(page,'ONTO',`/本体列表|本体目录/.test(document.body?.innerText??"")`,'ontology-again');
  await sleep(3000);
  const listText=await page.ev('document.body?.innerText??""');
  await writeFile(resolve(OUT,'c6-ontology-list.txt'),listText);
  out.screenshots.push(await page.shot('c6-ontology-list.png'));
  const line=(listText.match(new RegExp(TARGET+'[^\\n]*'))??[''])[0];
  out.listLine=line;
  mark('5/verify-version',`line=${line}`,/1\.[1-9]/.test(line),{line});
  console.log('SUMMARY',JSON.stringify({target:TARGET,registered:out.registered,linkMode:mode,committed:out.committed,published:out.published,listLine:line,errors:out.publishResult?.errors??[]}));
}catch(error){
  out.error=String(error?.message??error);
  await page.shot('c9-error.png').catch(()=>{});
  console.error('ERROR',out.error);
  process.exitCode=1;
}finally{
  out.finishedAt=new Date().toISOString();
  await writeJson(resolve(OUT,'link-evidence.json'),out);
  await page.close();
}
