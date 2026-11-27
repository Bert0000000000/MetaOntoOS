import {validateObjectQueryShape} from './object-query.mjs';
export const APPLICATION_INGRESS_HEADER='x-metaontoos-application-ingress';
export const APPLICATION_LIMITS={requestBytes:16384,responseBytes:2097152,maxTargets:1000};
const fail=()=>{throw new Error('INVALID_APPLICATION_CONTRACT');};
const record=(v,keys)=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k)))fail();return v;};
const id=v=>{if(typeof v!=='string'||!/^[A-Za-z0-9_-]{1,160}$/.test(v))fail();return v;};
const value=v=>{if(typeof v!=='boolean'&&(typeof v!=='string'||v.length>4000))fail();};
const filters=v=>{if(!Array.isArray(v))fail();validateObjectQueryShape({objectId:'contract',mode:'published',filters:v});};
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const text=(v,min,max)=>{if(typeof v!=='string'||v.length<min||v.length>max)fail();return v;};
const version=v=>{if(typeof v!=='string'||v.length>32||!/^(0|[1-9]\d*)\.(0|[1-9]\d*)(\.(0|[1-9]\d*))?$/.test(v))fail();return v;};
const localId=v=>{if(typeof v!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(v))fail();return v;};
const modelVersion=v=>{if(typeof v!=='string'||v.length>160||!/^[A-Za-z0-9][A-Za-z0-9_.:-]*$/.test(v))fail();return v;};
export function validateApplicationAppDraft(input){
 const v=record(input,['name','description','modelId','modelVersion','objectId','objectVersion','actionId','flowId','forms','tasks']);
 text(v.name,1,120);text(v.description,0,1000);id(v.objectId);version(v.objectVersion);id(v.actionId);id(v.flowId);
 if(typeof v.modelId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(v.modelId))fail();modelVersion(v.modelVersion);
 if(!Array.isArray(v.forms)||v.forms.length<1||v.forms.length>10)fail();
 if(!Array.isArray(v.tasks)||v.tasks.length<1||v.tasks.length>20)fail();
 const formIds=new Set();
 for(const form of v.forms){
  record(form,['id','name','fields']);localId(form.id);if(formIds.has(form.id))fail();formIds.add(form.id);text(form.name,1,80);
  if(!Array.isArray(form.fields)||form.fields.length<1||form.fields.length>20)fail();
  const propertyIds=new Set();
  for(const field of form.fields){record(field,['propertyId','label','required']);id(field.propertyId);if(propertyIds.has(field.propertyId))fail();propertyIds.add(field.propertyId);text(field.label,1,80);if(typeof field.required!=='boolean')fail();}
 }
 const taskIds=new Set();
 for(const task of v.tasks){record(task,['id','name','formId']);localId(task.id);if(taskIds.has(task.id))fail();taskIds.add(task.id);text(task.name,1,80);localId(task.formId);if(!formIds.has(task.formId))fail();}
 return structuredClone(v);
}
export function validateExecutionBinding(input){
 if(input===null)return null;
 const v=record(input,['provider','version','resourceId','assignments','preconditions','amount']);
 if(v.provider!=='platform-property-update'||v.version!==1||v.resourceId!=='application')fail();
 if(!Array.isArray(v.assignments)||v.assignments.length<1||v.assignments.length>20)fail();
 const ids=new Set();
 for(const a of v.assignments){record(a,['propertyId','value','parameter']);id(a.propertyId);if(ids.has(a.propertyId))fail();ids.add(a.propertyId);if(Object.hasOwn(a,'value')===Object.hasOwn(a,'parameter'))fail();if(Object.hasOwn(a,'value'))value(a.value);else id(a.parameter);}
 filters(v.preconditions);
 record(v.amount,['kind','propertyId']);
 if(v.amount.kind==='nonmonetary'){if(Object.keys(v.amount).length!==1)fail();}
 else if(v.amount.kind==='sum')id(v.amount.propertyId);else fail();
 return structuredClone(v);
}
export function validateApplicationRequest(kind,input){
 if(kind==='list'||kind==='apps-list'){
  const v=record(input,['limit','after']);
  if(!Number.isSafeInteger(v.limit)||v.limit<1||v.limit>50||v.after!==undefined&&!uuid(v.after))fail();
  return structuredClone(v);
 }
 if(kind==='create'||kind==='capability'){
  const v=record(input,kind==='create'?['objectId','version','actionId','flowId','appId','filters','parameters','idempotencyKey']:['objectId','version','actionId','flowId','appId']);
  for(const key of ['objectId','actionId','flowId'])id(v[key]);
  if(v.appId!==undefined&&!uuid(v.appId))fail();
  if(typeof v.version!=='string'||!/^(0|[1-9]\d*)\.(0|[1-9]\d*)(\.(0|[1-9]\d*))?$/.test(v.version)||v.version.length>32)fail();
  if(kind==='create'){id(v.idempotencyKey);filters(v.filters);if(!v.parameters||typeof v.parameters!=='object'||Array.isArray(v.parameters)||Object.keys(v.parameters).length>20)fail();for(const [k,val] of Object.entries(v.parameters)){id(k);value(val);}}
  return structuredClone(v);
 }
 if(kind==='app-save'){
  const v=record(input,['id','revision','app']);
  if(v.id!==undefined&&!uuid(v.id))fail();
  if(v.id!==undefined){if(!Number.isSafeInteger(v.revision)||v.revision<0)fail();}
  else if(v.revision!==undefined)fail();
  validateApplicationAppDraft(v.app);return structuredClone(v);
 }
 if(kind==='app-publish'||kind==='app-retire'){
  const v=record(input,['revision']);
  if(!Number.isSafeInteger(v.revision)||v.revision<0)fail();
  return structuredClone(v);
 }
 const v=record(input,['digest','revision','idempotencyKey']);
 if(!['confirm','execute','compensate'].includes(kind)||typeof v.digest!=='string'||!/^[a-f0-9]{64}$/.test(v.digest)||!Number.isSafeInteger(v.revision)||v.revision<0)fail();
 id(v.idempotencyKey);return structuredClone(v);
}
export const applicationContract={uuid,version};
