import {APPLICATION_LIMITS,validateApplicationRequest} from './application.mjs';
const invalid=()=>{throw Object.assign(new Error('应用响应无效或与请求不一致，请重新读取。'),{code:'INVALID_APPLICATION_RESPONSE'});};
const object=v=>Boolean(v&&typeof v==='object'&&!Array.isArray(v));
const text=v=>typeof v==='string'&&v.length>0&&v.length<=4000;
const count=v=>Number.isSafeInteger(v)&&v>=0;
const time=v=>text(v)&&Number.isFinite(Date.parse(v));
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
export const applicationUuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const amount=v=>typeof v==='string'&&/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(v)&&v.length<=200;
const values=v=>object(v)&&Object.entries(v).every(([k,x])=>text(k)&&(typeof x==='boolean'||typeof x==='string'&&x.length<=4000))
 &&new TextEncoder().encode(JSON.stringify(v)).byteLength<=APPLICATION_LIMITS.responseBytes;
// C1 returns the complete merged persisted state. Every frozen assignment must
// match, while retained fields independently pass the bounded PlatformValue map.
const applied=(state,assignments)=>Object.entries(assignments).every(([key,value])=>Object.hasOwn(state,key)&&state[key]===value);
const same=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
function canonical(v){return Array.isArray(v)?v.map(canonical):object(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;}
const status=v=>['pending','confirmed','succeeded','failed','unknown'].includes(v);
function selection(v){try{return same(validateApplicationRequest('capability',v),v);}catch{return false;}}
function result(v){
 return object(v)&&applicationUuid(v.executionId)&&time(v.finishedAt)&&(v.errorCode===null||text(v.errorCode))&&Array.isArray(v.changes)&&v.changes.length<=APPLICATION_LIMITS.maxTargets
  &&new Set(v.changes.map(c=>c.businessIdentityKey)).size===v.changes.length&&v.changes.every(c=>object(c)&&text(c.businessIdentityKey)&&count(c.revision)&&c.revision>0&&values(c.values)&&time(c.updatedAt));
}
export function validateApplicationResponse(kind,value,expected){
 if(!object(value))invalid();
 if(kind==='capability'){
  if(!same(value.selection,expected)||!selection(value.selection)||!['definition-only','queryable','executable','unavailable'].includes(value.status)||!text(value.code)||value.humanConfirmationRequired!==true||value.provider!==undefined&&!text(value.provider))invalid();
  return value;
 }
 if(kind==='list'){
  if(!same(value.request,expected)||!Array.isArray(value.items)||value.items.length>expected.limit||value.nextCursor!==null&&!applicationUuid(value.nextCursor))invalid();
  let previous=expected.after??'';
  for(const item of value.items){
   if(!object(item)||!applicationUuid(item.id)||item.id<=previous||!status(item.status)||!count(item.revision)||!selection(item.selection)||!time(item.createdAt)||!time(item.expiresAt)||!amount(item.amount)||!count(item.targetCount)||item.targetCount>APPLICATION_LIMITS.maxTargets)invalid();
   previous=item.id;
  }
  if(value.nextCursor!==null&&(value.items.length!==expected.limit||value.nextCursor!==previous))invalid();
  return value;
 }
 const p=value.proposal,e=value.eligibility;
 if(!object(p)||!applicationUuid(p.id)||!status(p.status)||!count(p.revision)||!hash(p.digest)||!time(p.createdAt)||!time(p.expiresAt)||!amount(p.amount))invalid();
 try{validateApplicationRequest('create',p.request);}catch{invalid();}
 if(!object(p.proposer)||!text(p.proposer.accountId)||!text(p.proposer.principalId)||!['human','agent'].includes(p.proposer.invocation))invalid();
 if(!object(p.pins)||!['definition','sources','policy'].every(k=>hash(p.pins[k]))||!text(p.pins.provider)||!text(p.pins.policyId)||!count(p.pins.policyVersion))invalid();
 if(!Array.isArray(p.targets)||!p.targets.length||p.targets.length>APPLICATION_LIMITS.maxTargets||new Set(p.targets.map(t=>t.businessIdentityKey)).size!==p.targets.length)invalid();
 for(const t of p.targets)if(!object(t)||!text(t.businessIdentityKey)||!text(t.canonicalRowId)||!count(t.revision)||!object(t.before)||!values(t.after)||!object(t.relevant)||!['definitionFingerprint','identitySchemaFingerprint','platformSchemaFingerprint'].every(k=>hash(t[k])))invalid();
 if(p.confirmation!==null&&(!object(p.confirmation)||!['accountId','principalId','sessionId'].every(k=>text(p.confirmation[k]))||!time(p.confirmation.at)||!time(p.confirmation.expiresAt)||p.confirmation.digest!==p.digest))invalid();
 if(p.result!==null&&!result(p.result))invalid();
 if(p.status==='pending'&&(p.revision!==0||p.confirmation!==null||p.result!==null)||p.status==='confirmed'&&(p.revision!==1||!p.confirmation||p.result!==null)||['succeeded','failed'].includes(p.status)&&(p.revision!==2||!p.confirmation||!p.result))invalid();
 if(p.status==='succeeded'&&(p.result.errorCode!==null||p.result.changes.length!==p.targets.length||p.targets.some(t=>!p.result.changes.some(c=>c.businessIdentityKey===t.businessIdentityKey&&c.revision===t.revision+1&&applied(c.values,t.after))))||p.status==='failed'&&(!p.result.errorCode||p.result.changes.length))invalid();
 if(!Array.isArray(value.audit)||value.audit.length>100||new Set(value.audit.map(a=>a.id)).size!==value.audit.length)invalid();
 for(const a of value.audit)if(!object(a)||!applicationUuid(a.id)||a.proposalId!==p.id||!['proposed','confirmed','succeeded','failed'].includes(a.event)||!text(a.actorId)||!text(a.accountId)||!['human','agent'].includes(a.invocation)||!time(a.at)||a.digest!==p.digest||a.errorCode!==null&&!text(a.errorCode)||a.result!==null&&!result(a.result))invalid();
 if(!object(e)||typeof e.canConfirm!=='boolean'||typeof e.canExecute!=='boolean'||!text(e.code)||!text(e.confirmGroupId)||e.canConfirm&&p.status!=='pending'||e.canExecute&&p.status!=='confirmed')invalid();
 if(kind==='create'){if(!same(p.request,expected))invalid();}
 else {
  if(p.id!==expected.id)invalid();
  if(kind==='confirm'||kind==='execute'){
   if(p.digest!==expected.input.digest||p.revision!==expected.input.revision+1||!(kind==='confirm'?['confirmed']:['succeeded','failed']).includes(p.status))invalid();
  }
 }
 return value;
}
