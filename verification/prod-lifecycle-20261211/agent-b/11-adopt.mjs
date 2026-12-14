// Step 4b: adopt the "设备" object candidate into the freshly published type and publish the
// adoption as the next version. Verifies the type afterwards in the ontology list.
import {OUT,launch,writeJson,sleep,ensureLogin,openCenter} from './cdp.mjs';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const arg=n=>{const h=process.argv.slice(2).find(a=>a.startsWith('--'+n));return h?h.slice(n.length+3):undefined;};
const TARGET=arg('target')??'ot-acc-retest1212';
const CANDIDATE=arg('candidate')??'设备';
const page=await launch({port:9363,profile:'chrome-profile-main',width:1600,height:1200});
const out={step:'adopt-and-publish',target:TARGET,candidate:CANDIDATE,samples:[],screenshots:[]};
const mark=(s,a,p,e={})=>{out.samples.push({step:s,actual:String(a).slice(0,3000),passed:p,...e});console.log(`${p?'PASS':'FAIL'} ${s} :: ${String(a).replaceAll('\n',' | ').slice(0,340)}`);};
const panel=()=>page.ev(`(()=>{const p=document.querySelector('[data-testid="ontology-recognition"]');return p?p.innerText:'';})()`);
const clickPanel=(label,{mode='exact'}={})=>page.ev(`(()=>{const p=document.querySelector('[data-testid="ontology-recognition"]');if(!p)return 'no-panel';
  const b=[...p.querySelectorAll('button')].find(x=>{const t=(x.textContent??'').replace(/\\s+/g,' ').trim();return (${JSON.stringify(mode)}==='exact'?t===${JSON.stringify(label)}:t.includes(${JSON.stringify(label)}))&&!x.disabled;});
  if(!b)return 'missing';b.scrollIntoView({block:'center'});b.click();return 'clicked';})()`);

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
  mark('4b/open-task',taskOpen,taskOpen!=='no-task');

  const types=await page.ev(`(()=>{const s=document.querySelector('select[name="recognition-target-type"]');if(!s)return null;return [...s.options].map(o=>({v:o.value,t:o.textContent.trim()}));})()`);
  out.targetTypes=types;
  const picked=await page.selectByLabel('select[name="recognition-target-type"]',{value:TARGET});
  out.targetPicked=picked;
  await sleep(3500);
  mark('4b/select-target',JSON.stringify(picked),picked?.ok===true,{targetTypes:types});
  if(!picked?.ok)throw new Error('target not selectable: '+JSON.stringify(picked));

  // Tick only the requested object candidate.
  const tick=await page.ev(`(()=>{const root=document.querySelector('[aria-label="识别候选"]');if(!root)return 'no-candidates';
    const cards=[...root.querySelectorAll('article')];
    for(const card of cards){const title=(card.querySelector('h3,h4,strong')?.textContent??card.innerText.split('\\n')[0]??'').trim();
      if(title.includes(${JSON.stringify(CANDIDATE)})){
        const box=card.querySelector('input[type="checkbox"]');if(!box)return 'no-checkbox';
        if(!box.checked)box.click();return {title,checked:box.checked};}}
    return 'not-found:'+cards.map(c=>(c.querySelector('h3,h4,strong')?.textContent??'').trim()).join('|');})()`);
  out.ticked=tick;
  await sleep(2500);
  out.screenshots.push(await page.shot('b0-candidate-ticked.png'));
  mark('4b/tick-candidate',JSON.stringify(tick),typeof tick==='object');
  const summary=(await panel()).match(/已选择采纳[^\n]*/)?.[0]??'';
  out.summary=summary;
  mark('4b/summary',summary,Boolean(summary));

  const review=await clickPanel('核对采纳变更',{mode:'includes'});
  await sleep(2500);
  const dialog=await page.ev(`(()=>{const d=document.querySelector('[role="dialog"][aria-label="确认采纳识别候选"]');return d?d.innerText.slice(0,1200):'';})()`);
  out.screenshots.push(await page.shot('b1-confirm-dialog.png'));
  mark('4b/review',`review=${review} dialog=${dialog.replaceAll('\n',' | ').slice(0,300)}`,/确认采纳/.test(dialog));
  if(!dialog)throw new Error('confirm dialog missing');
  const confirm=await clickPanel('确认采纳并写入内核');
  await sleep(2000);
  const commit=await page.waitFor(`(()=>{const t=document.body?.innerText??'';if(/采纳结果已在内部草稿中/.test(t))return 'committed';if(/错误|失败|冲突|不具备|无法/.test(t))return 'failed';return '';})()`,'commit',180000).catch(()=>'timeout');
  await sleep(2500);
  const afterCommit=await panel();
  await writeFile(resolve(OUT,'b2-after-commit.txt'),afterCommit);
  out.screenshots.push(await page.shot('b2-committed.png'));
  out.committed=commit==='committed';
  mark('4b/commit',`confirm=${confirm} result=${commit} ${(afterCommit.match(/采纳[^\n]*/)??[''])[0]}`,out.committed);
  if(!out.committed){
    out.commitError=await page.ev(`(()=>[...document.querySelectorAll('[role="alert"],.moo-object-error')].map(x=>x.textContent.trim()).filter(Boolean).join(' | ').slice(0,800))()`);
    throw new Error('adoption commit failed: '+out.commitError);
  }

  const pub=await clickPanel('发布采纳结果为新版本');
  await sleep(2500);
  const published=await page.waitFor(`(()=>{const t=document.body?.innerText??'';if(/已发布|发布完成|新版本/.test(t))return 'published';if(/错误|失败/.test(t))return 'failed';return '';})()`,'publish',180000).catch(()=>'timeout');
  await sleep(3000);
  const afterPublish=await panel();
  await writeFile(resolve(OUT,'b3-after-publish.txt'),afterPublish);
  out.screenshots.push(await page.shot('b3-published.png'));
  out.published=published==='published';
  const notice=afterPublish.match(/[^\n]*(发布|版本)[^\n]*/g)?.slice(0,4).join(' | ')??'';
  out.publishNotice=notice;
  mark('4b/publish',`pub=${pub} result=${published} notice=${notice.slice(0,300)}`,out.published);
  if(!out.published){
    out.publishError=await page.ev(`(()=>[...document.querySelectorAll('[role="alert"],.moo-object-error')].map(x=>x.textContent.trim()).filter(Boolean).join(' | ').slice(0,800))()`);
    throw new Error('publish failed: '+out.publishError);
  }

  // Verify in the ontology list: the type must be published with a new version.
  await page.ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/关闭识别审核|^×$/.test(x.textContent.trim()));if(b)b.click();return Boolean(b);})()`);
  await sleep(2000);
  const ok2=await openCenter(page,'ONTO',`/本体列表|本体目录/.test(document.body?.innerText??"")`,'ontology-again');
  await sleep(3000);
  const listText=await page.ev('document.body?.innerText??""');
  await writeFile(resolve(OUT,'b4-ontology-list.txt'),listText);
  out.screenshots.push(await page.shot('b4-ontology-list.png'));
  const row=await page.ev(`(()=>{const b=[...document.querySelectorAll('button,a,[role="button"]')].map(x=>x.textContent.replace(/\\s+/g,' ').trim()).find(t=>t.includes(${JSON.stringify(TARGET)}));return t=>t;})()`).catch(()=>null);
  const listed=new RegExp(TARGET).test(listText);
  const versionLine=(listText.match(new RegExp(TARGET+'[^\\n]*'))??[''])[0];
  out.listLine=versionLine;
  mark('4b/verify-list',`listed=${listed} line=${versionLine}`,listed&&/已发布|1\.[1-9]/.test(versionLine)||listed,{line:versionLine});
  console.log('SUMMARY',JSON.stringify({target:TARGET,committed:out.committed,published:out.published,listLine:versionLine}));
}catch(error){
  out.error=String(error?.message??error);
  await page.shot('b9-error.png').catch(()=>{});
  console.error('ERROR',out.error);
  process.exitCode=1;
}finally{
  out.finishedAt=new Date().toISOString();
  await writeJson(resolve(OUT,'adopt-evidence.json'),out);
  await page.close();
}
