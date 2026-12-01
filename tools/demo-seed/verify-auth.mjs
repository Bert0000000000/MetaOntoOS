#!/usr/bin/env node
/**
 * demo 5 身份权限矩阵（只读）。
 * 读取运行目录私有凭证登录；不打印口令；不改数据。
 *
 * 用法：node tools/demo-seed/verify-auth.mjs --json
 */

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { assertDemoTarget, loadDemoConfig } from './lib/http-client.mjs';

const CONFIG='D:/Hermes/Runtime/MetaOntoOS/demo/backend-config.json';
const CREDENTIALS='D:/Hermes/Runtime/MetaOntoOS/demo/seed/identity-credentials.json';
const MANIFEST='D:/Hermes/Runtime/MetaOntoOS/demo/seed/seed-manifest.json';
const BASE='http://127.0.0.1:3107';
const PREFIX='/metaontoos-platform';
const API='http://127.0.0.1:3108';
const IDS=['demo-admin','demo-planner','demo-warehouse','demo-buyer','demo-viewer'];

async function login(email,password){
 const r=await fetch(BASE+PREFIX+'/auth/login',{method:'POST',redirect:'manual',headers:{origin:BASE,accept:'application/json','content-type':'application/json'},body:JSON.stringify({email,password}),signal:AbortSignal.timeout(15000)});
 const cookie=(r.headers.get('set-cookie')??'').split(';')[0];
 if(!r.ok||!cookie.startsWith('metaontoos_session='))throw new Error(`login ${email} HTTP ${r.status}`);
 const s=await fetch(BASE+PREFIX+'/auth/session',{headers:{cookie,accept:'application/json'}});const body=await s.json();
 if(!s.ok)throw new Error(`session ${email}`);
 return {cookie,principalId:body.user?.principalId,email};
}

async function main(){
 try{
  const config=loadDemoConfig(CONFIG);assertDemoTarget(config);
  const manifest=JSON.parse(readFileSync(MANIFEST,'utf8'));
  const credentials=JSON.parse(readFileSync(CREDENTIALS,'utf8'));
  const materialAsset=manifest.importedAssetsByName?.['物料'];
  const allAssets=Object.values(manifest.importedAssetsByName??{}).join(',');
  const operatorLogin=await fetch(BASE+PREFIX+'/auth/dev-login',{redirect:'manual',headers:{origin:BASE,accept:'application/json'}});
  const operatorCookie=(operatorLogin.headers.get('set-cookie')??'').split(';')[0];
  const operatorSession=await (await fetch(BASE+PREFIX+'/auth/session',{headers:{cookie:operatorCookie,accept:'application/json'}})).json();
  const operatorHeaders={cookie:operatorCookie,accept:'application/json','content-type':'application/json','x-metaontoos-account-match':operatorSession.user?.id,origin:BASE};
  const rows=[];
  for(const id of IDS){
   const cred=credentials[id];
   if(!cred)throw new Error(`credentials missing ${id}`);
   const session=await login(cred.email,cred.password);
   const headers={authorization:'Bearer '+config.apiToken,cookie:session.cookie,origin:BASE,accept:'application/json'};
   const get=async path=>{const r=await fetch(API+path,{headers,signal:AbortSignal.timeout(20000)});let body=null;try{body=await r.json()}catch{}return {status:r.status,body};};
   const post=async(path,body)=>{const r=await fetch(API+path,{method:'POST',headers:{...headers,'content-type':'application/json','x-metaontoos-application-ingress':'human'},body:JSON.stringify(body),signal:AbortSignal.timeout(20000)});let value=null;try{value=await r.json()}catch{}return {status:r.status,body:value};};
   const shared=await get('/api/shared/state');
   const apps=await post('/api/application/apps/list',{limit:20});
   const active=await get('/api/ontology/kernel/models/active');
   const objects=await get('/api/data/semantic/objects?modelId=demo-ontology&version=1.0&typeId=object-poc-material&page=1&pageSize=5');
   const asset=materialAsset?await get('/api/data/assets/'+encodeURIComponent(materialAsset)+'/rows?page=1&pageSize=5'):{status:0,body:null};
   const coverage=await get('/api/data/semantic/mapping/coverage?assetIds='+encodeURIComponent(allAssets));
   const material=objects.body?.items?.[0];
   const values=material?.values??{};
   const evaluate=await fetch(BASE+PREFIX+'/shared-api/evaluate',{method:'POST',headers:operatorHeaders,body:JSON.stringify({subjectId:session.principalId,resourceId:'shared',action:'manage'})});
   const evaluation=await evaluate.json().catch(()=>null);
   rows.push({
    identity:id,
    principalId:session.principalId,
    sharedStatus:shared.status,
    sharedManage:shared.body?.canManage??null,
    sharedManageDecision:evaluation?.decision??null,
    sharedManageReason:evaluation?.reason??null,
    appsStatus:apps.status,
    appsError:apps.body?.code??null,
    activeModel:active.status,
    objectRead:objects.status,
    safetyStockInObject:Object.hasOwn(values,'property-poc-material-safety-stock'),
    dataPreviewStatus:asset.status,
    hiddenColumnCount:asset.body?.hiddenColumnCount??null,
    dataColumns:Array.isArray(asset.body?.columns)?asset.body.columns.map(c=>c.name):null,
    coverageStatus:coverage.status,
    coverageItems:coverage.body?.items?.length??null,
   });
  }
  const out={ok:true,workspaceId:config.workspaceId,rows};
  if(process.argv.includes('--json'))console.log(JSON.stringify(out,null,2));
  else for(const row of rows)console.log(JSON.stringify(row));
 }catch(error){if(process.argv.includes('--json'))console.log(JSON.stringify({ok:false,code:error?.code??'ERROR',message:String(error?.message??error)},null,2));else console.error('[verify-auth]',error?.message??error);process.exitCode=1;}
}
const isMain=process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href;
if(isMain)main();
