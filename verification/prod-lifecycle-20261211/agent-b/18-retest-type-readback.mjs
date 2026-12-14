// Fetch the published ot-acc-retest1212 1.2 definition: try the type-scoped endpoints and record
// which one answers (the generic active lookup returns 502 for this type).
import {OUT,launch,writeJson,sleep,ensureLogin} from './cdp.mjs';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const ACCOUNT='1ed3a2d9-d93b-4689-8627-646a40b9ba54';
const TYPE='ot-acc-retest1212';
const page=await launch({port:9372,profile:'chrome-profile-main',width:1400,height:1000});
const out={type:TYPE,attempts:[]};
try{
  await page.goto('https://192.144.136.178/workbench',{settle:4000});
  const auth=await ensureLogin(page);out.login=auth;
  if(!auth.ok)throw new Error('LOGIN_FAILED');
  const base='/metaontoos-platform/ontology-kernel-api';
  const paths=[
    `${base}/models/active?typeId=${TYPE}`,
    `${base}/models?typeId=${TYPE}`,
    `${base}/models/${TYPE}/1.2`,
    `${base}/models?modelId=${TYPE}&version=1.2`,
  ];
  for(const p of paths){
    const r=await page.ev(`(async()=>{try{const r=await fetch(${JSON.stringify(p)},{credentials:'include',headers:{'x-metaontoos-account-match':${JSON.stringify(ACCOUNT)},accept:'application/json'}});
      const t=await r.text();return {status:r.status,body:t};}catch(e){return {status:0,body:String(e)}}})()`);
    let parsed=null;try{parsed=JSON.parse(r.body);}catch{}
    out.attempts.push({path:p,status:r.status,bytes:r.body.length,
      modelId:parsed?.definition?.modelId??parsed?.modelId??null,
      version:parsed?.definition?.version??parsed?.version??null,
      statusField:parsed?.status??null,
      properties:parsed?.definition?.objectTypes?.[0]?.properties?.map(x=>x.id)??null,
      bindings:(parsed?.definition?.sections?.source?.working?.bindings??[]).length,
      body:r.body.slice(0,200)});
    console.log(p,'→',r.status,(out.attempts.at(-1).version??''),r.body.slice(0,100).replaceAll('\n',' '));
    if(r.status===200&&parsed?.definition?.version==='1.2'){
      await writeFile(resolve(OUT,'k-active-ot-acc-retest1212.json'),r.body);
      out.ok=p;break;
    }
  }
  await writeJson(resolve(OUT,'k-retest-type-readback.json'),out);
  console.log('SUMMARY',JSON.stringify(out.attempts.map(a=>({path:a.path,status:a.status,version:a.version})),null,1));
}catch(error){
  out.error=String(error?.message??error);console.error('ERROR',out.error);process.exitCode=1;
}finally{
  out.finishedAt=new Date().toISOString();
  await writeJson(resolve(OUT,'k-retest-type-readback.json'),out);
  await page.close();
}
