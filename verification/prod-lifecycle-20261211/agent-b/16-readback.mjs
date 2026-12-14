// Read-back for the 4c/5d retest: kernel model list + active model per type, plus a refreshed
// ontology list screenshot. Read-only.
import {OUT,launch,writeJson,sleep,ensureLogin,openCenter} from './cdp.mjs';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const ACCOUNT='1ed3a2d9-d93b-4689-8627-646a40b9ba54';
const TYPES=['ot-acc-retest1212','ot-demo-0001'];
const page=await launch({port:9371,profile:'chrome-profile-main',width:1600,height:1200});
const out={step:'kernel-readback',types:TYPES,samples:[],screenshots:[],api:[]};
const mark=(s,a,p,e={})=>{out.samples.push({step:s,actual:String(a).slice(0,1500),passed:p,...e});console.log(`${p?'PASS':'FAIL'} ${s} :: ${String(a).replaceAll('\n',' | ').slice(0,320)}`);};
const get=async path=>{
  const r=await page.ev(`(async()=>{try{const r=await fetch(${JSON.stringify(path)},{credentials:'include',headers:{'x-metaontoos-account-match':${JSON.stringify(ACCOUNT)},accept:'application/json'}});
    const t=await r.text();return {status:r.status,body:t};}catch(e){return {status:0,body:String(e)}}})()`);
  out.api.push({path,status:r.status,bytes:r.body.length});
  return r;
};

try{
  await page.goto('https://192.144.136.178/workbench',{settle:4000});
  const auth=await ensureLogin(page);out.login=auth;
  if(!auth.ok)throw new Error('LOGIN_FAILED');

  const base='/metaontoos-platform/ontology-kernel-api';
  const models=await get(`${base}/models?pageSize=50`);
  await writeFile(resolve(OUT,'k-models.json'),models.body);
  let list=null;try{list=JSON.parse(models.body);}catch{}
  out.listEnvelope={status:models.status,engine:list?.engine,dataRevision:list?.dataRevision,count:list?.items?.length??null};
  mark('api/models',`status=${models.status} engine=${list?.engine} dataRevision=${list?.dataRevision} items=${list?.items?.length??'?'}`,models.status===200&&Array.isArray(list?.items));

  const rows=(list?.items??[]).filter(i=>TYPES.includes(i.modelId));
  out.rows=rows.map(i=>({modelId:i.modelId,version:i.version,status:i.status,digest:(i.digest??'').slice(0,16),
    sources:Array.isArray(i.sections?.source)?i.sections.source.length:(i.sources?Object.keys(i.sources).length:null),
    bindings:Array.isArray(i.bindings)?i.bindings.length:null,
    properties:i.definition?.objectTypes?.[0]?.properties?.length??null}));
  mark('api/models rows',JSON.stringify(out.rows).slice(0,900),rows.length>0);

  for(const type of TYPES){
    const active=await get(`${base}/models/active?typeId=${type}`);
    await writeFile(resolve(OUT,`k-active-${type}.json`),active.body);
    let j=null;try{j=JSON.parse(active.body);}catch{}
    const version=j?.version??j?.definition?.version??null;
    const objectType=j?.definition?.objectTypes?.[0];
    const sources=j?.sections?.source??j?.sources??null;
    const bindings=j?.sections?.binding??j?.bindings??null;
    out[`active_${type}`]={status:active.status,revision:j?.revision??null,statusField:j?.status??null,version,
      properties:objectType?.properties?.length??null,relations:objectType?.relations?.length??null,
      sources:sources??null,bindings:bindings??null,digest:(j?.digest??'').slice(0,16)};
    mark(`active/${type}`,JSON.stringify(out[`active_${type}`]).slice(0,700),active.status===200&&Boolean(version),{version});
  }

  // Refresh the ontology list so the visible version is current.
  const ok=await openCenter(page,'ONTO',`/本体列表|本体目录/.test(document.body?.innerText??"")`,'ontology');
  if(!ok)throw new Error('ONTOLOGY_ENTRY_FAILED');
  await sleep(2500);
  await page.ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='刷新目录'&&!x.disabled);if(b)b.click();return Boolean(b);})()`);
  await sleep(4000);
  const listText=await page.ev('document.body?.innerText??""');
  await writeFile(resolve(OUT,'k-ontology-list.txt'),listText);
  out.screenshots.push(await page.shot('k-ontology-list.png'));
  const lines=TYPES.map(t=>({type:t,line:(listText.match(new RegExp(t+'[^\\n]*'))??[''])[0]}));
  out.listLines=lines;
  const allNew=lines.every(x=>/1\.[2-9]/.test(x.line));
  mark('list/refresh',JSON.stringify(lines),allNew);
  console.log('SUMMARY',JSON.stringify({listEnvelope:out.listEnvelope,rows:out.rows,listLines:lines,active:Object.fromEntries(TYPES.map(t=>[t,out[`active_${t}`]]))},null,1).slice(0,2500));
}catch(error){
  out.error=String(error?.message??error);
  await page.shot('k-error.png').catch(()=>{});
  console.error('ERROR',out.error);
  process.exitCode=1;
}finally{
  out.finishedAt=new Date().toISOString();
  await writeJson(resolve(OUT,'kernel-readback.json'),out);
  await page.close();
}
