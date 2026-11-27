import {APPLICATION_LIMITS,validateApplicationAppDraft,validateApplicationRequest} from './application.mjs';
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
const status=v=>['pending','confirmed','succeeded','failed','unknown','compensated'].includes(v);
const selectionValue=v=>v&&{objectId:v.objectId,version:v.version,actionId:v.actionId,flowId:v.flowId};
const selection=v=>{try{const s=validateApplicationRequest('capability',v);return['objectId','version','actionId','flowId'].every(k=>typeof s[k]==='string')&&same(selectionValue(s),selectionValue(v));}catch{return false;}};
function result(v){
 return object(v)&&applicationUuid(v.executionId)&&time(v.finishedAt)&&(v.errorCode===null||text(v.errorCode))&&Array.isArray(v.changes)&&v.changes.length<=APPLICATION_LIMITS.maxTargets
  &&new Set(v.changes.map(c=>c.businessIdentityKey)).size===v.changes.length&&v.changes.every(c=>object(c)&&text(c.businessIdentityKey)&&count(c.revision)&&c.revision>0&&values(c.values)&&time(c.updatedAt));
}
function compensation(v){return object(v)&&applicationUuid(v.executionId)&&time(v.finishedAt)&&time(v.at)&&text(v.accountId)&&text(v.principalId)&&Array.isArray(v.reverted)&&v.reverted.length<=APPLICATION_LIMITS.maxTargets
 &&new Set(v.reverted.map(c=>c.businessIdentityKey)).size===v.reverted.length&&v.reverted.every(c=>object(c)&&text(c.businessIdentityKey)&&count(c.revision)&&c.revision>0&&values(c.values)&&time(c.updatedAt));}
const DRAFT_KEYS=['name','description','modelId','modelVersion','objectId','objectVersion','actionId','flowId','forms','tasks'];
function draftOf(v){return v&&object(v)?Object.fromEntries(DRAFT_KEYS.map(k=>[k,v[k]])):v;}
function appDraft(v){try{return validateApplicationAppDraft(v);}catch{invalid();}}
function app(v){
 appDraft(draftOf(v));
 if(!applicationUuid(v.id)||!['draft','published','retired'].includes(v.status)||!count(v.revision)||!time(v.createdAt)||!time(v.updatedAt))invalid();
 if(!object(v.createdBy)||!text(v.createdBy.accountId)||!text(v.createdBy.principalId))invalid();
 if(v.publishedAt!==null&&!time(v.publishedAt)||v.publishedBy!==null&&(!object(v.publishedBy)||!text(v.publishedBy.accountId)||!text(v.publishedBy.principalId))||v.publishedDefinition!==null&&!hash(v.publishedDefinition)||v.provider!==null&&!text(v.provider))invalid();
 if(v.retiredAt!==null&&!time(v.retiredAt)||v.retiredBy!==null&&(!object(v.retiredBy)||!text(v.retiredBy.accountId)||!text(v.retiredBy.principalId)))invalid();
 if(v.status==='draft'&&(v.revision<0||v.publishedAt!==null||v.publishedBy!==null||v.publishedDefinition!==null||v.provider!==null||v.retiredAt!==null||v.retiredBy!==null))invalid();
 if(v.status==='published'&&(v.revision<1||!v.publishedAt||!v.publishedBy||!v.publishedDefinition||!v.provider||v.retiredAt!==null))invalid();
 if(v.status==='retired'&&(v.revision<2||!v.publishedAt||!v.publishedBy||!v.publishedDefinition||!v.retiredAt||!v.retiredBy))invalid();
 return v;
}
function appSummary(v){
 if(!object(v)||!applicationUuid(v.id)||!text(v.name)||!['draft','published','retired'].includes(v.status)||!count(v.revision)||!text(v.modelId)||!text(v.modelVersion)||!text(v.objectId)||!text(v.objectVersion)||!text(v.actionId)||!text(v.flowId)||!time(v.updatedAt))invalid();
 return v;
}
export function validateApplicationResponse(kind,value,expected){
 if(!object(value))invalid();
 if(kind==='capability'){
  if(!same(value.selection,selectionValue(expected))||!selection(value.selection)||!['definition-only','queryable','executable','unavailable'].includes(value.status)||!text(value.code)||value.humanConfirmationRequired!==true||value.provider!==undefined&&!text(value.provider))invalid();
  return value;
 }
 if(kind==='apps-list'){
  if(!same(value.request,expected)||!Array.isArray(value.items)||value.items.length>expected.limit||value.nextCursor!==null&&!applicationUuid(value.nextCursor))invalid();
  let previous=expected.after??'';
  for(const item of value.items){appSummary(item);if(item.id<=previous)invalid();previous=item.id;}
  if(value.nextCursor!==null&&(value.items.length!==expected.limit||value.nextCursor!==previous))invalid();
  return value;
 }
 if(kind==='app-read'){if(app(value.app).id!==expected.id)invalid();return value;}
 if(kind==='app-save'){
  const a=app(value.app);
  if(expected.id!==undefined){if(a.id!==expected.id||a.revision!==expected.revision+1)invalid();}
  else if(a.revision!==0||a.status!=='draft')invalid();
  if(!same(appDraft(expected.app),appDraft(draftOf(a))))invalid();
  return value;
 }
 if(kind==='app-publish'||kind==='app-retire'){
  const a=app(value.app);
  if(a.id!==expected.id||a.revision!==expected.input.revision+1||a.status!==(kind==='app-publish'?'published':'retired'))invalid();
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
 if(p.compensation!==undefined&&p.compensation!==null&&!compensation(p.compensation))invalid();
 if(p.status==='pending'&&(p.revision!==0||p.confirmation!==null||p.result!==null||p.compensation!==undefined&&p.compensation!==null)||p.status==='confirmed'&&(p.revision!==1||!p.confirmation||p.result!==null)||['succeeded','failed'].includes(p.status)&&(p.revision!==2||!p.confirmation||!p.result)||p.status==='compensated'&&(p.revision!==3||!p.confirmation||!p.result||!p.compensation))invalid();
 if((p.status==='succeeded'||p.status==='compensated')&&(p.result.errorCode!==null||p.result.changes.length!==p.targets.length||p.targets.some(t=>!p.result.changes.some(c=>c.businessIdentityKey===t.businessIdentityKey&&c.revision===t.revision+1&&applied(c.values,t.after)))))invalid();
 if(p.status==='compensated'&&p.targets.some(t=>!p.compensation.reverted.some(c=>c.businessIdentityKey===t.businessIdentityKey&&c.revision===t.revision+2)))invalid();
 if(p.status==='failed'&&(!p.result.errorCode||p.result.changes.length))invalid();
 if(!Array.isArray(value.audit)||value.audit.length>100||new Set(value.audit.map(a=>a.id)).size!==value.audit.length)invalid();
 for(const a of value.audit)if(!object(a)||!applicationUuid(a.id)||a.proposalId!==p.id||!['proposed','confirmed','succeeded','failed','compensated'].includes(a.event)||!text(a.actorId)||!text(a.accountId)||!['human','agent'].includes(a.invocation)||!time(a.at)||a.digest!==p.digest||a.errorCode!==null&&!text(a.errorCode)||a.result!==null&&!result(a.result))invalid();
 if(!object(e)||typeof e.canConfirm!=='boolean'||typeof e.canExecute!=='boolean'||e.canCompensate!==undefined&&typeof e.canCompensate!=='boolean'||!text(e.code)||!text(e.confirmGroupId)||e.canConfirm&&p.status!=='pending'||e.canExecute&&p.status!=='confirmed'||e.canCompensate&&p.status!=='succeeded')invalid();
 if(kind==='create'){if(!same(p.request,expected))invalid();}
 else {
  if(p.id!==expected.id)invalid();
  if(['confirm','execute','compensate'].includes(kind)){
   if(p.digest!==expected.input.digest||p.revision!==expected.input.revision+1||!(kind==='confirm'?['confirmed']:kind==='execute'?['succeeded','failed']:['compensated']).includes(p.status))invalid();
  }
 }
 return value;
}
