#!/usr/bin/env node
/**
 * Controlled ADR 0024 data repair: split active mixed "type" models left by older file adoption.
 *
 * Reads the live kernel through the same authenticated product host routes as the browser, plans
 * canonical definitions with `splitAdoptedTypeModel`, writes only through kernel commands
 * (saveModel/publishModel/activateModel), and never edits published revisions in place.
 *
 * Dry run (default):  tsx tools/ontology-migration/repair-mixed-active-types.mjs
 * Apply:              tsx tools/ontology-migration/repair-mixed-active-types.mjs --apply
 *
 * Credentials: METAONTOOS_ADMIN_EMAIL/METAONTOOS_ADMIN_PASSWORD or --credentials <json file>.
 * Origin: METAONTOOS_ORIGIN or --origin. The tool intentionally has no default admin password and
 * prints no cookies, password, token or authorization header. Local backup/report files may contain
 * model definitions (business metadata), so keep them out of git.
 */
import {createHash} from 'node:crypto';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {splitAdoptedTypeModel,INITIAL_NEW_TYPE_VERSION} from './split-adopted-types.mjs';

const root=resolve(import.meta.dirname,'../..');
const {canonicalDigest,validateModel}=await import(pathToFileURL(resolve(root,'backend/src/ontology-kernel/validation.ts')).href);

const argv=process.argv.slice(2);
const flag=name=>argv.includes('--'+name);
const arg=(name,fallback)=>{const index=argv.indexOf('--'+name);return index>=0?argv[index+1]:fallback;};
const origin=(arg('origin',process.env.METAONTOOS_ORIGIN??'https://192.144.136.178')).replace(/\/$/,'');
const apply=flag('apply');
const credentialsFile=arg('credentials',process.env.METAONTOOS_ADMIN_CREDENTIALS??'.local/prod-admin.json');
const stamp=new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d+Z$/,'Z');
const backupFile=arg('backup',`.local/mixed-type-repair-backup-${stamp}.json`);
const reportFile=arg('report',`verification/prod-lifecycle-20261215/migration-report-${stamp}.json`);
const now=arg('now',new Date().toISOString());
const shortHash=value=>createHash('sha256').update(value).digest('hex').slice(0,16);
/** Content identity used for consumed-draft checks: version/snapshot timestamps are not changes. */
function material(definition){
 const copy=structuredClone(definition);
 delete copy.version;
 if(copy.sections){
  delete copy.sections.snapshot;delete copy.sections.internalDraft;
  const source=copy.sections.source;
  if(source&&typeof source==='object'){
   delete source.updatedAt;
   if(source.meta&&typeof source.meta==='object')delete source.meta.updatedAt;
  }
 }
 return copy;
}
const materialDigest=definition=>canonicalDigest(material(definition));

function readCredentials(){
 const email=process.env.METAONTOOS_ADMIN_EMAIL,password=process.env.METAONTOOS_ADMIN_PASSWORD;
 if(email&&password)return {email,password};
 return JSON.parse(requireFile(credentialsFile));
}
function requireFile(path){return readFileSync(resolve(path),'utf8');}

const creds=readCredentials();
if(typeof creds?.email!=='string'||typeof creds?.password!=='string')throw new Error('CREDENTIALS_REQUIRED');

let session={cookie:'',accountId:''};
async function login(){
 const response=await fetch(origin+'/metaontoos-platform/auth/login',{method:'POST',headers:{'content-type':'application/json',origin},body:JSON.stringify({email:creds.email,password:creds.password})});
 if(!response.ok)throw new Error('LOGIN_FAILED_HTTP_'+response.status);
 const body=await response.json();
 const cookie=(response.headers.getSetCookie?.()??[]).map(value=>value.split(';')[0]).join('; ');
 if(!cookie||!body?.user?.id)throw new Error('LOGIN_SESSION_INVALID');
 session={cookie,accountId:String(body.user.id)};
}
const baseHeaders=()=>({origin,accept:'application/json',cookie:session.cookie,'x-metaontoos-account-match':session.accountId});
async function json(path,{method='GET',body}={}){
 const response=await fetch(origin+path,{method,headers:{...baseHeaders(),...(body===undefined?{}:{'content-type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});
 const text=await response.text();let value;try{value=JSON.parse(text);}catch{}
 return {status:response.status,value,text};
}
const kernelPath='/metaontoos-platform/ontology-kernel-api';
async function directory(){
 const items=[];
 for(let page=1;page<=100;page++){
  const response=await json(`${kernelPath}/models?page=${page}&pageSize=50`);
  if(response.status!==200||!Array.isArray(response.value?.items))throw new Error('DIRECTORY_READ_FAILED_HTTP_'+response.status);
  items.push(...response.value.items);
  const totalPages=Math.max(1,response.value.pagination?.totalPages??1);
  if(page>=totalPages)return items;
 }
 throw new Error('DIRECTORY_TOO_LARGE');
}
async function modelRecord(modelId,version){
 const response=await json(`${kernelPath}/models/${encodeURIComponent(modelId)}/versions/${encodeURIComponent(version)}`);
 if(response.status===404)return null;
 if(response.status!==200||!response.value?.definition)throw new Error(`MODEL_READ_FAILED ${modelId}@${version} HTTP ${response.status}`);
 return response.value;
}
async function typeInstanceTotal(modelId,version,typeId){
 const response=await json(`/metaontoos-platform/semantic-data-api/objects?modelId=${encodeURIComponent(modelId)}&version=${encodeURIComponent(version)}&typeId=${encodeURIComponent(typeId)}&page=1&pageSize=1`);
 if(response.status!==200||typeof response.value?.pagination?.total!=='number')throw new Error(`INSTANCE_COUNT_UNAVAILABLE ${modelId}@${version} type=${typeId} HTTP ${response.status}`);
 return response.value.pagination.total;
}
async function command(command){
 const response=await json(`${kernelPath}/commands`,{method:'POST',body:command});
 if(response.status!==200||!response.value?.state)throw new Error(`COMMAND_HTTP_FAILED ${command.kind} HTTP ${response.status} ${String(response.value?.message??response.text).slice(0,200)}`);
 if(response.value.state!=='committed')throw new Error(`COMMAND_${response.value.state.toUpperCase()} ${command.kind} ${response.value.code??''}`);
 return response.value;
}
const isMixed=definition=>Array.isArray(definition?.objectTypes)&&definition.objectTypes.length>1&&definition.objectTypes.some(type=>type.id===definition.modelId);
const isCanonical=definition=>Array.isArray(definition?.objectTypes)&&definition.objectTypes.length===1&&definition.objectTypes[0]?.id===definition.modelId;
function nextMinor(version){const match=/^(\d+)\.(\d+)$/.exec(version);return match?`${match[1]}.${Number(match[2])+1}`:`${version}.1`;}
function operationId(prefix,...parts){return `${prefix}-${shortHash(parts.join('|'))}-${(parts.at(-1)??'').toString().slice(0,20)}`.slice(0,128);}

async function ensureCanonical({typeId,version,name,definition,items,report}){
 const existingItem=items.find(item=>item.modelId===typeId&&item.version===version);
 if(existingItem){
  const record=await modelRecord(typeId,version);
  if(!record||!isCanonical(record.definition))throw new Error(`EXISTING_VERSION_NOT_CANONICAL ${typeId}@${version}`);
  if(materialDigest(record.definition)!==materialDigest(definition))throw new Error(`EXISTING_VERSION_DIFFERS ${typeId}@${version}`);
  if(record.status==='published'){
   const activeItem=items.find(item=>item.modelId===typeId&&item.active===true);
   if(activeItem?.version===version){report.push({typeId,version,action:'already-active',digest:record.digest});return;}
   const active=activeItem?await modelRecord(typeId,activeItem.version):null;
   if(!active)throw new Error(`ACTIVE_POINTER_UNREADABLE ${typeId}`);
   const activated=await command({operationId:operationId('repair-activate',typeId,version,record.digest),expectedRevision:active.revision,kind:'activateModel',payload:{modelId:typeId,version}});
   report.push({typeId,version,action:'activated-existing',digest:record.digest,receipt:activated.receipt});return;
  }
  const published=await command({operationId:operationId('repair-publish',typeId,version,record.digest),expectedRevision:record.revision,kind:'publishModel',payload:{modelId:typeId,version}});
  report.push({typeId,version,action:'published-existing-draft',digest:record.digest,receipt:published.receipt,already:published.already===true});return;
 }
 const saved=await command({operationId:operationId('repair-save',typeId,version,canonicalDigest(definition)),expectedRevision:0,kind:'saveModel',payload:definition});
 report.push({typeId,version,action:'saved',digest:canonicalDigest(definition),receipt:saved.receipt});
 const published=await command({operationId:operationId('repair-publish',typeId,version,canonicalDigest(definition)),expectedRevision:saved.receipt.revision,kind:'publishModel',payload:{modelId:typeId,version}});
 report.push({typeId,version,action:'published',digest:canonicalDigest(definition),receipt:published.receipt,name});
}

await login();
const before=await directory();
const mixedActive=[];
for(const item of before.filter(entry=>entry.status==='published'&&entry.active===true)){
 const record=await modelRecord(item.modelId,item.version);
 if(record&&isMixed(record.definition))mixedActive.push({item,record});
 else if(record&&!isCanonical(record.definition))mixedActive.push({item,record,otherShape:true});
}
const plans=[];const backup={origin,createdAt:now,readOnly:!apply,models:[],drafts:[]};
for(const {item,record,otherShape} of mixedActive){
 if(otherShape||!isMixed(record.definition))throw new Error(`UNSUPPORTED_ACTIVE_MODEL_SHAPE ${item.modelId}@${item.version}`);
 let targetVersion=nextMinor(item.version);
 while(before.some(entry=>entry.modelId===item.modelId&&entry.version===targetVersion))targetVersion=nextMinor(targetVersion);
 const plan=splitAdoptedTypeModel(record.definition,{targetVersion,now});
 plans.push({activeVersion:item.version,targetVersion,plan});
 backup.models.push({modelId:item.modelId,version:item.version,active:true,revision:record.revision,digest:record.digest,definition:record.definition});
 const instances={};
 const historicalVersions=before.filter(entry=>entry.modelId===item.modelId&&entry.status==='published').map(entry=>entry.version);
 for(const type of record.definition.objectTypes){
  let total=0;
  for(const version of historicalVersions)total+=await typeInstanceTotal(item.modelId,version,type.id);
  instances[type.id]=total;
  if(instances[type.id]>0)throw new Error(`SPLIT_TYPE_HAS_INSTANCES ${type.id} has ${instances[type.id]} object(s) across ${item.modelId} published versions; migrate them explicitly before splitting`);
 }
 plans.at(-1).instances=instances;
 const drafts=before.filter(entry=>entry.modelId===item.modelId&&entry.status==='draft'&&entry.version.startsWith('auto-'));
 for(const draft of drafts){
  const draftRecord=await modelRecord(item.modelId,draft.version);
  if(draftRecord&&isMixed(draftRecord.definition)){
   backup.drafts.push({modelId:item.modelId,version:draft.version,revision:draftRecord.revision,digest:draftRecord.digest,definition:draftRecord.definition});
   // Reuse the same splitter for the draft target; version stays the internal draft id.
   const clean=splitAdoptedTypeModel(draftRecord.definition,{targetVersion:draft.version,now}).target.definition;
   // The old mixed draft is not deleted (the kernel has no delete verb). Replace it with a clean
   // single-type copy and mark it promoted/consumed so future adoption uses the corrected active
   // version instead of branching from this historical working copy.
   clean.sections={...clean.sections,internalDraft:{status:'promoted',promotedVersion:targetVersion,promotedAt:now}};
   validateModel(clean,false);
   plans.at(-1).draftRepairs??=[];
   plans.at(-1).draftRepairs.push({version:draft.version,revision:draftRecord.revision,digest:draftRecord.digest,definition:clean});
  }
 }
}
// Canonical types can also carry old auto-* drafts that were promoted before the marker existed.
// Only an identical material definition is safe to mark consumed automatically; a draft with real
// pending changes is left untouched and reported for human review.
const staleCanonicalDrafts=[];const reviewedPendingDrafts=[];
for(const activeItem of before.filter(entry=>entry.status==='published'&&entry.active===true)){
 const activeRecord=await modelRecord(activeItem.modelId,activeItem.version);
 if(!activeRecord||!isCanonical(activeRecord.definition))continue;
 const drafts=before.filter(entry=>entry.modelId===activeItem.modelId&&entry.status==='draft'&&entry.version.startsWith('auto-'));
 for(const draft of drafts){
  const draftRecord=await modelRecord(activeItem.modelId,draft.version);
  if(!draftRecord||draftRecord.status!=='draft'||!isCanonical(draftRecord.definition))continue;
  if(materialDigest(draftRecord.definition)===materialDigest(activeRecord.definition)){
   backup.drafts.push({modelId:activeItem.modelId,version:draft.version,revision:draftRecord.revision,digest:draftRecord.digest,definition:draftRecord.definition});
   staleCanonicalDrafts.push({modelId:activeItem.modelId,activeVersion:activeItem.version,draftVersion:draft.version,revision:draftRecord.revision,digest:draftRecord.digest,definition:draftRecord.definition});
  }else reviewedPendingDrafts.push({modelId:activeItem.modelId,draftVersion:draft.version,reason:'DIFFERS_FROM_ACTIVE_PUBLISHED'});
 }
}
const report={origin,startedAt:new Date().toISOString(),apply,readOnly:!apply,now,backupFile:apply?backupFile:null,summary:{mixedActiveModels:mixedActive.length,plannedTargetVersions:plans.map(plan=>({modelId:plan.plan.target.typeId,from:plan.activeVersion,to:plan.targetVersion})),newTypes:plans.flatMap(plan=>plan.plan.newTypes.map(item=>({typeId:item.typeId,version:item.version}))),draftsToRepair:plans.flatMap(plan=>(plan.draftRepairs??[]).map(d=>`${plan.plan.target.typeId}@${d.version}`)),instances:plans.map(plan=>({modelId:plan.plan.target.typeId,counts:plan.instances})),staleCanonicalDrafts:staleCanonicalDrafts.map(item=>`${item.modelId}@${item.draftVersion}`),reviewedPendingDrafts},operations:[]};
if(!apply){
 console.log(JSON.stringify({dryRun:true,summary:report.summary,bindings:plans.map(plan=>plan.plan.bindings)},null,2));
 process.exit(0);
}
await mkdir(dirname(resolve(backupFile)),{recursive:true});
await writeFile(resolve(backupFile),JSON.stringify(backup,null,2)+'\n');
for(const plan of plans){
 report.operations.push({step:'repair-internal-drafts',modelId:plan.plan.target.typeId,results:[]});
 for(const repair of plan.draftRepairs??[]){
  const result=await command({operationId:operationId('repair-mixed-draft',plan.plan.target.typeId,repair.version,repair.digest,now),expectedRevision:repair.revision,kind:'saveModel',payload:repair.definition});
  report.operations.at(-1).results.push({version:repair.version,action:'draft-cleaned',receipt:result.receipt,digest:canonicalDigest(repair.definition)});
 }
}
report.operations.push({step:'mark-consumed-canonical-drafts',results:[]});
for(const stale of staleCanonicalDrafts){
 const marked={...stale.definition,sections:{...(stale.definition.sections??{}),internalDraft:{status:'promoted',promotedVersion:stale.activeVersion,promotedAt:now}}};
 const result=await command({operationId:operationId('repair-mark-promoted',stale.modelId,stale.draftVersion,stale.digest,now),expectedRevision:stale.revision,kind:'saveModel',payload:marked});
 report.operations.at(-1).results.push({modelId:stale.modelId,version:stale.draftVersion,action:'draft-marked-promoted',receipt:result.receipt,digest:canonicalDigest(marked)});
}
const refreshed=await directory();
for(const plan of plans){
 for(const item of plan.plan.newTypes){
  report.operations.push({step:'publish-new-type',typeId:item.typeId});
  await ensureCanonical({typeId:item.typeId,version:item.version,name:item.name,definition:item.definition,items:refreshed,report:report.operations});
 }
}
for(const plan of plans){
 report.operations.push({step:'publish-corrected-target',typeId:plan.plan.target.typeId,fromVersion:plan.activeVersion,toVersion:plan.targetVersion});
 await ensureCanonical({typeId:plan.plan.target.typeId,version:plan.targetVersion,name:plan.plan.target.name,definition:plan.plan.target.definition,items:await directory(),report:report.operations});
}
report.finishedAt=new Date().toISOString();
await mkdir(dirname(resolve(reportFile)),{recursive:true});
await writeFile(resolve(reportFile),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({apply:true,reportFile,summary:report.summary,operations:report.operations,backupFile},null,2));
