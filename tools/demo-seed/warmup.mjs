#!/usr/bin/env node
/**
 * 演示前 T-5 预热：重建过期/临期的 P1 提案，保持 3 提案状态 1/1/1。
 *
 * - 策略 TTL 合同上限 120 分钟；若当前更短则提升到 120（不能到 240，需改合同）。
 * - 删除 pending 且剩余 <30 分钟的 P1（只删该 UUID，走 reset 守卫与审计）。
 * - 以 demo-planner 重建 INV-0003 22→25，校验 before=22、剩余 TTL ≥30 分钟。
 *
 * 用法：npm run demo:seed:warmup -- --json
 */

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO_ROOT } from './lib/seed-spec.mjs';
import { assertDemoTarget, loadDemoConfig } from './lib/http-client.mjs';
import {demoBaseOrigin,demoConfigPath,demoSeedPath,demoSessionCookie} from './lib/runtime-paths.mjs';

const CONFIG=demoConfigPath();
const CREDENTIALS=demoSeedPath('identity-credentials.json');
const MANIFEST=demoSeedPath('seed-manifest.json');
const BASE=demoBaseOrigin(),PREFIX='/metaontoos-platform',API='http://127.0.0.1:3108';
const argv=process.argv.slice(2);const has=name=>argv.includes(`--${name}`);
const MAX_TTL=120,MIN_REMAINING=30;

async function login(email,password){
 const r=await fetch(BASE+PREFIX+'/auth/login',{method:'POST',redirect:'manual',headers:{origin:BASE,accept:'application/json','content-type':'application/json'},body:JSON.stringify({email,password}),signal:AbortSignal.timeout(15000)});
 const cookie=(r.headers.get('set-cookie')??'').split(';')[0];
 if(!r.ok||!cookie.startsWith('metaontoos_session='))throw new Error(`login HTTP ${r.status}`);
 const s=await fetch(BASE+PREFIX+'/auth/session',{headers:{cookie,accept:'application/json'}});const body=await s.json();
 if(!s.ok)throw new Error('session failed');
 return {cookie,principalId:body.user?.principalId};
}
async function devLogin(){
 const provided=demoSessionCookie();
 if(provided){
  const s=await fetch(BASE+PREFIX+'/auth/session',{headers:{cookie:provided,accept:'application/json'}});const body=await s.json();
  if(!s.ok)throw new Error('host session failed');
  return {cookie:provided,accountId:body.user?.id};
 }
 const r=await fetch(BASE+PREFIX+'/auth/dev-login',{redirect:'manual',headers:{origin:BASE,accept:'application/json'}});
 const cookie=(r.headers.get('set-cookie')??'').split(';')[0];
 const s=await fetch(BASE+PREFIX+'/auth/session',{headers:{cookie,accept:'application/json'}});const body=await s.json();
 return {cookie,accountId:body.user?.id};
}
async function appReq(cookie,method,path,body,extra={}){
 const headers={authorization:'Bearer '+globalThis.__apiToken,cookie,origin:BASE,accept:'application/json','x-metaontoos-application-ingress':'human',...extra};
 if(body!==undefined)headers['content-type']='application/json';
 const r=await fetch(API+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(30000)});
 const text=await r.text();let value=null;try{value=text?JSON.parse(text):null}catch{value=text}
 if(!r.ok)throw Object.assign(new Error(`${method} ${path} HTTP ${r.status} ${value?.code??''} ${value?.message??''}`),{code:value?.code});
 return value;
}
async function ensureTtl(operator){
 const state=(await (await fetch(BASE+PREFIX+'/shared-api/state',{headers:{cookie:operator.cookie,accept:'application/json','x-metaontoos-account-match':operator.accountId}})).json()).state;
 const policy=state.policies.find(p=>p.id==='demo-policy-application');
 if(!policy)throw new Error('missing demo-policy-application');
 if((policy.effective?.validMinutes??0)>=MAX_TTL)return {updated:false,validMinutes:policy.effective.validMinutes};
 const draft=policy.draft??policy.effective;
 const headers={cookie:operator.cookie,accept:'application/json','content-type':'application/json','x-metaontoos-account-match':operator.accountId,origin:BASE};
 let saved=await (await fetch(BASE+PREFIX+'/shared-api/commands',{method:'POST',headers,body:JSON.stringify({revision:state.revision,action:'policy-save',payload:{id:policy.id,name:draft.name,resourceId:draft.resourceId,mode:draft.mode,maxAmount:draft.maxAmount,confirmGroupId:draft.confirmGroupId,validMinutes:MAX_TTL}})})).json();
 saved=await (await fetch(BASE+PREFIX+'/shared-api/commands',{method:'POST',headers,body:JSON.stringify({revision:saved.state.revision,action:'policy-publish',payload:{id:policy.id}})})).json();
 return {updated:true,validMinutes:saved.state.policies.find(p=>p.id===policy.id)?.effective?.validMinutes};
}
async function main(){
 try{
  const config=loadDemoConfig(CONFIG);assertDemoTarget(config);globalThis.__apiToken=config.apiToken;
  const manifest=JSON.parse(readFileSync(MANIFEST,'utf8'));
  const appId=manifest.applications?.find(a=>a.name.includes('库存调整'))?.id;
  if(!appId)throw new Error('manifest missing inventory app');
  const credentials=JSON.parse(readFileSync(CREDENTIALS,'utf8'));
  const operator=await devLogin();
  const planner=await login(credentials['demo-planner'].email,credentials['demo-planner'].password);
  const ttl=await ensureTtl(operator);
  const list=await appReq(operator.cookie,'POST','/api/application/proposals/list',{limit:20});
  const now=Date.now();
  const expired=[];
  for(const item of list.items??[]){
   if(item.status!=='pending')continue;
   const detail=await appReq(operator.cookie,'GET',`/api/application/proposals/${item.id}`);
   const expires=Date.parse(detail.proposal.expiresAt);
   if(Number.isFinite(expires)&&expires-now<MIN_REMAINING*60000)expired.push({id:item.id,expiresAt:detail.proposal.expiresAt,selection:detail.proposal.request});
  }
  const deleted=[];
  for(const item of expired){
   const out=execFileSync(process.execPath,['tools/demo-seed/reset.mjs','--proposal-id',item.id,'--execute','--confirm=demo-ontology','--json'],{cwd:REPO_ROOT,encoding:'utf8'});
   deleted.push({id:item.id,result:JSON.parse(out)});
  }
  const created=await (async()=>{
   // Reuse an already-fresh P1 instead of stacking another pending proposal on every warmup.
   for(const item of (await appReq(operator.cookie,'POST','/api/application/proposals/list',{limit:20})).items??[]){
    if(item.status!=='pending')continue;
    const detail=await appReq(operator.cookie,'GET',`/api/application/proposals/${item.id}`);
    const request=detail.proposal.request;
    if(request.objectId!=='object-poc-inventory')continue;
    if(!(request.filters??[]).some(filter=>filter.propertyId==='property-poc-inv-id'&&filter.value==='INV-0003'))continue;
    if(Date.parse(detail.proposal.expiresAt)-Date.now()<MIN_REMAINING*60000)continue;
    return {proposal:detail.proposal,reused:true};
   }
   const value=await appReq(planner.cookie,'POST','/api/application/proposals',{
    objectId:'object-poc-inventory',version:'1.0',actionId:'demo-adjust-inventory',flowId:'demo-inventory-adjust-flow',appId,
    filters:[{propertyId:'property-poc-inv-id',op:'eq',value:'INV-0003'}],
    parameters:{newAvailableQty:'25'},idempotencyKey:`demo-seed-warmup-${Date.now()}`,
   });
   return {proposal:value.proposal,reused:false};
  })();
  const before=created.proposal?.targets?.[0]?.before?.['property-poc-inv-available'];
  const after=created.proposal?.targets?.[0]?.after?.['property-poc-inv-available'];
  const expiresAt=created.proposal.expiresAt,remaining=Math.floor((Date.parse(expiresAt)-Date.now())/60000);
  if(before!=='22')throw new Error(`P1 before=${before}，期望 22`);
  if(remaining<MIN_REMAINING)throw new Error(`P1 剩余 ${remaining} 分钟，低于 ${MIN_REMAINING}`);
  const afterList=await appReq(operator.cookie,'POST','/api/application/proposals/list',{limit:20});
  const counts={};for(const item of afterList.items??[])counts[item.status]=(counts[item.status]??0)+1;
  const total=afterList.items?.length??0;
  if(total!==3||counts.pending!==1||counts.succeeded!==1||counts.compensated!==1)throw new Error(`提案状态不符合 1/1/1：total=${total} ${JSON.stringify(counts)}`);
  const out={ok:true,workspaceId:config.workspaceId,ttl,ttlContractMax:MAX_TTL,deleted,proposal:{id:created.proposal.id,status:created.proposal.status,record:'INV-0003',before,after,expiresAt,remainingMinutes:remaining,proposer:planner.principalId,reused:created.reused},statusCounts:counts,total};
  if(has('json'))console.log(JSON.stringify(out,null,2));else console.log(`[warmup] OK pending ${created.proposal.id} 22→25 剩余 ${remaining} 分钟；状态 1/1/1`);
 }catch(error){if(has('json'))console.log(JSON.stringify({ok:false,code:error?.code??'ERROR',message:String(error?.message??error)},null,2));else console.error('[warmup]',error?.message??error);process.exitCode=1;}
}
const isMain=process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href;if(isMain)main();
