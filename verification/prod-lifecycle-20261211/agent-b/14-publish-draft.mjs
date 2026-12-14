// The recognition panel says the adopted draft must be confirmed on the ontology save/publish path.
// Open the type in the workbench and try to publish the pending draft as the next version.
import {OUT,launch,writeJson,sleep,ensureLogin,openCenter} from './cdp.mjs';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const arg=n=>{const h=process.argv.slice(2).find(a=>a.startsWith('--'+n));return h?h.slice(n.length+3):undefined;};
const TYPE_ID=arg('type')??'ot-demo-0001';
const page=await launch({port:9366,profile:'chrome-profile-main',width:1600,height:1200});
const out={step:'publish-draft-via-workbench',type:TYPE_ID,samples:[],screenshots:[]};
const mark=(s,a,p,e={})=>{out.samples.push({step:s,actual:String(a).slice(0,3000),passed:p,...e});console.log(`${p?'PASS':'FAIL'} ${s} :: ${String(a).replaceAll('\n',' | ').slice(0,340)}`);};
const clickExact=(label)=>page.ev(`(()=>{const b=[...document.querySelectorAll('button,[role="button"]')].find(x=>(x.textContent??'').replace(/\\s+/g,' ').trim()===${JSON.stringify(label)}&&!x.disabled);if(!b)return 'missing';b.scrollIntoView({block:'center'});b.click();return 'clicked';})()`);

try{
  await page.goto('https://192.144.136.178/workbench',{settle:4000});
  const auth=await ensureLogin(page);out.login=auth;
  if(!auth.ok)throw new Error('LOGIN_FAILED');
  const ok=await openCenter(page,'ONTO',`/本体列表|本体目录/.test(document.body?.innerText??"")`,'ontology');
  if(!ok)throw new Error('ONTOLOGY_ENTRY_FAILED');
  await sleep(2500);
  const rows=await page.ev(`JSON.stringify([...document.querySelectorAll('button,a,[role="button"]')].map(b=>b.textContent.replace(/\\s+/g,' ').trim()).filter(t=>t.includes(${JSON.stringify(TYPE_ID)}))) `);
  out.rows=JSON.parse(rows||'[]');
  const open=await page.ev(`(()=>{const nodes=[...document.querySelectorAll('button,a,[role="button"]')].filter(x=>(x.textContent??'').includes(${JSON.stringify(TYPE_ID)}));
    if(!nodes.length)return 'missing';nodes.sort((a,b)=>a.textContent.length-b.textContent.length)[0].click();return 'clicked';})()`);
  await sleep(6000);
  const state=await page.ev('document.body?.innerText??""');
  await writeFile(resolve(OUT,'e0-workbench.txt'),state);
  out.screenshots.push(await page.shot('e0-workbench.png'));
  const statusLine=(state.match(/本体版本[^\n]*/)??[''])[0];
  out.statusLine=statusLine;
  mark('6a/open-type',`open=${open} url=${await page.url()} status=${statusLine}`,open==='clicked');

  const buttons=await page.ev(`JSON.stringify([...document.querySelectorAll('button')].map(b=>({l:b.textContent.replace(/\\s+/g,' ').trim().slice(0,40),d:b.disabled})).filter(x=>/发布|保存|草稿|版本/.test(x.l)))`);
  out.buttons=JSON.parse(buttons);
  mark('6a/toolbar',JSON.stringify(out.buttons).slice(0,500),Array.isArray(out.buttons)&&out.buttons.length>0);

  // Publish whatever draft the workbench currently holds.
  const pub=await page.ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/^发布本体版本/.test(x.textContent.trim())&&!x.disabled);if(!b)return 'missing-or-disabled';b.click();return b.textContent.trim();})()`);
  await sleep(2500);
  const confirm=await page.ev(`(()=>{const d=[...document.querySelectorAll('[role="dialog"]')].find(x=>/确认发布/.test(x.innerText??''));if(!d)return 'no-dialog';
    const b=[...d.querySelectorAll('button')].find(x=>x.textContent.trim()==='确认发布'&&!x.disabled);if(!b)return 'no-confirm';b.click();return 'clicked';})()`);
  await sleep(9000);
  const after=await page.ev('document.body?.innerText??""');
  await writeFile(resolve(OUT,'e1-after-publish.txt'),after);
  out.screenshots.push(await page.shot('e1-after-publish.png'));
  const errText=await page.ev(`(()=>[...document.querySelectorAll('[role="alert"],.moo-object-error,.model-notice')].map(x=>x.textContent.trim()).filter(Boolean).join(' | ').slice(0,600))()`);
  out.publishError=errText;
  out.published=/已发布/.test(after)&&!/草稿 · 未保存/.test(after);
  mark('6a/publish',`pub=${pub} confirm=${confirm} published=${out.published} err=${errText}`,confirm==='clicked'&&out.published);

  // Re-read the ontology list for the version line.
  await openCenter(page,'ONTO',`/本体列表|本体目录/.test(document.body?.innerText??"")`,'ontology-again');
  await sleep(3500);
  const listText=await page.ev('document.body?.innerText??""');
  await writeFile(resolve(OUT,'e2-ontology-list.txt'),listText);
  out.screenshots.push(await page.shot('e2-ontology-list.png'));
  const line=(listText.match(new RegExp(TYPE_ID+'[^\\n]*'))??[''])[0];
  out.listLine=line;
  mark('6a/verify-version',`line=${line}`,/1\.[1-9]/.test(line),{line});
  console.log('SUMMARY',JSON.stringify({type:TYPE_ID,statusLine,listLine:line,published:out.published,publishError:errText}));
}catch(error){
  out.error=String(error?.message??error);
  await page.shot('e9-error.png').catch(()=>{});
  console.error('ERROR',out.error);
  process.exitCode=1;
}finally{
  out.finishedAt=new Date().toISOString();
  await writeJson(resolve(OUT,'workbench-publish-evidence.json'),out);
  await page.close();
}
