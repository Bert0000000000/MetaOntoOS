import {validateObjectQueryShape} from './object-query.mjs';
export const APPLICATION_INGRESS_HEADER='x-metaontoos-application-ingress';
export const APPLICATION_LIMITS={requestBytes:16384,authoringRequestBytes:131072,responseBytes:2097152,maxTargets:1000,maxRunEvents:100};
/** Upper bound on server-generated authoring options returned to one client. */
export const APPLICATION_AUTHORING_OPTIONS=24;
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
const BUILDER_THEMES=['graphite','azure','emerald'];
const BUILDER_EFFECTS={appOpen:['refresh-records','notice'],recordSelected:['refresh-records','notice'],proposalCreated:['refresh-records','notice','open-proposal'],requestFailed:['refresh-records','notice']};
// Lifecycle rules may react to a proposal outcome, but they only choose presentation effects.
// They never approve, execute, retry, compensate or write ontology data on the user's behalf.
const PROPOSAL_EFFECTS=['notice','open-proposal'];
const PROPOSAL_RESULT_EFFECTS=['refresh-records','notice','open-proposal'];
export const APPLICATION_BUILDER_TRIGGERS=['app-open','record-selected','proposal-created','proposal-confirmed','proposal-succeeded','proposal-failed','proposal-compensated','request-failed'];
export const APPLICATION_BUILDER_EFFECTS=['refresh-records','notice','open-proposal'];
const BUILDER_TRIGGERS={
 'app-open':BUILDER_EFFECTS.appOpen,'record-selected':BUILDER_EFFECTS.recordSelected,
 'proposal-created':BUILDER_EFFECTS.proposalCreated,'proposal-confirmed':PROPOSAL_EFFECTS,
 'proposal-succeeded':PROPOSAL_RESULT_EFFECTS,'proposal-failed':PROPOSAL_RESULT_EFFECTS,
 'proposal-compensated':PROPOSAL_RESULT_EFFECTS,'request-failed':BUILDER_EFFECTS.requestFailed,
};
/** Normalizes the primary reference of an app to the same binding shape as builder v2. */
export function applicationAppBindings(app){
 if(app?.builder?.version===2)return app.builder.bindings.map(binding=>({...binding}));
 return [{id:'primary',objectId:app.objectId,objectVersion:app.objectVersion,actionId:app.actionId,flowId:app.flowId}];
}
export function applicationBindingForId(app,id){
 return applicationAppBindings(app).find(binding=>binding.id===id)??null;
}
export function applicationPageBinding(app,page){
 if(app?.builder?.version!==2)return applicationBindingForId(app,'primary');
 return applicationBindingForId(app,page?.bindingId);
}
export function applicationFormBinding(app,form){
 if(app?.builder?.version!==2)return applicationBindingForId(app,'primary');
 return applicationBindingForId(app,form?.bindingId);
}
const isBuilderV2=input=>!!input&&typeof input==='object'&&!Array.isArray(input)&&input.version===2;
function validateApplicationBuilder(input,formIds,formBindingIds){
 const v2=isBuilderV2(input),b=record(input,v2?['version','theme','pages','actions','events','bindings']:['version','theme','pages','actions','events']);
 if((b.version!==1&&b.version!==2)||!BUILDER_THEMES.includes(b.theme))fail();
 const bindingIds=new Set();
 if(v2){
  if(!Array.isArray(b.bindings)||b.bindings.length<1||b.bindings.length>6)fail();
  const selections=new Set();
  for(const binding of b.bindings){
   record(binding,['id','objectId','objectVersion','actionId','flowId']);localId(binding.id);if(bindingIds.has(binding.id))fail();bindingIds.add(binding.id);
   id(binding.objectId);version(binding.objectVersion);id(binding.actionId);id(binding.flowId);
   const selection=JSON.stringify([binding.objectId,binding.objectVersion,binding.actionId,binding.flowId]);if(selections.has(selection))fail();selections.add(selection);
  }
 }
 if(!Array.isArray(b.pages)||b.pages.length<1||b.pages.length>6)fail();
 const pageIds=new Set();let blocksTotal=0;let appPageSize=null;
 for(const page of b.pages){
  record(page,v2?['id','title','bindingId','blocks']:['id','title','blocks']);localId(page.id);if(pageIds.has(page.id))fail();pageIds.add(page.id);text(page.title,1,80);
  if(v2){localId(page.bindingId);if(!bindingIds.has(page.bindingId))fail();}
  if(!Array.isArray(page.blocks)||page.blocks.length<1||page.blocks.length>12)fail();blocksTotal+=page.blocks.length;if(blocksTotal>36)fail();
  const blockIds=new Set();
  for(const block of page.blocks){
   if(!block||typeof block!=='object'||Array.isArray(block))fail();
   if(block.type==='table'){
    record(block,['id','type','title','columns','pageSize']);localId(block.id);if(blockIds.has(block.id))fail();blockIds.add(block.id);text(block.title,1,80);
    if(!Array.isArray(block.columns)||block.columns.length<1||block.columns.length>12||new Set(block.columns).size!==block.columns.length||block.columns.some(c=>typeof c!=='string'||!/^[A-Za-z0-9_-]{1,160}$/.test(c)))fail();
    if(![5,10,20,50].includes(block.pageSize))fail();
    if(appPageSize===null)appPageSize=block.pageSize;else if(appPageSize!==block.pageSize)fail();
   }else if(block.type==='form'){
    record(block,['id','type','title','formId']);localId(block.id);if(blockIds.has(block.id))fail();blockIds.add(block.id);text(block.title,1,80);localId(block.formId);if(!formIds.has(block.formId))fail();
    if(v2&&formBindingIds.get(block.formId)!==page.bindingId)fail();
   }else if(block.type==='notice'){
    record(block,['id','type','title','body']);localId(block.id);if(blockIds.has(block.id))fail();blockIds.add(block.id);text(block.title,1,80);text(block.body,1,600);
   }else fail();
  }
 }
 if(!Array.isArray(b.actions)||b.actions.length<1||b.actions.length>8)fail();
  const actionIds=new Set();
  for(const action of b.actions){
   record(action,['id','label','description','formId','emphasis']);localId(action.id);if(actionIds.has(action.id))fail();actionIds.add(action.id);
   text(action.label,1,40);text(action.description,0,240);localId(action.formId);if(!formIds.has(action.formId))fail();if(!['primary','secondary'].includes(action.emphasis))fail();
   if(v2){const bindingId=formBindingIds.get(action.formId);if(!bindingId||!bindingIds.has(bindingId))fail();}
 }
 if(v2)for(const bindingId of bindingIds){
  const visible=b.pages.some(page=>page.bindingId===bindingId);
  const actionable=b.actions.some(action=>formBindingIds.get(action.formId)===bindingId);
  if(!visible||!actionable)fail();
 }
 if(!Array.isArray(b.events)||b.events.length>24)fail();
 const eventIds=new Set();
 for(const event of b.events){
  record(event,['id','trigger','effect','message']);localId(event.id);if(eventIds.has(event.id))fail();eventIds.add(event.id);
  const allowed=BUILDER_TRIGGERS[event.trigger];if(!allowed||!allowed.includes(event.effect))fail();
  if(event.effect==='notice')text(event.message,1,240);else if(event.message!=='')fail();
 }
 return structuredClone(b);
}
export function validateApplicationAppDraft(input){
 const v=record(input,['name','description','modelId','modelVersion','objectId','objectVersion','actionId','flowId','forms','tasks','builder']);
 text(v.name,1,120);text(v.description,0,1000);id(v.objectId);version(v.objectVersion);id(v.actionId);id(v.flowId);
 if(typeof v.modelId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(v.modelId))fail();modelVersion(v.modelVersion);
 if(!Array.isArray(v.forms)||v.forms.length<1||v.forms.length>10)fail();
 if(!Array.isArray(v.tasks)||v.tasks.length<1||v.tasks.length>20)fail();
  const formIds=new Set(),formBindings=new Map(),builderV2=isBuilderV2(v.builder);
  for(const form of v.forms){
  record(form,builderV2?['id','name','fields','bindingId']:['id','name','fields']);localId(form.id);if(formIds.has(form.id))fail();formIds.add(form.id);text(form.name,1,80);
  if(builderV2){localId(form.bindingId);formBindings.set(form.id,form.bindingId);}
  if(!Array.isArray(form.fields)||form.fields.length<1||form.fields.length>20)fail();
  const propertyIds=new Set();
  for(const field of form.fields){record(field,['propertyId','label','required']);id(field.propertyId);if(propertyIds.has(field.propertyId))fail();propertyIds.add(field.propertyId);text(field.label,1,80);if(typeof field.required!=='boolean')fail();}
 }
 const taskIds=new Set();
  for(const task of v.tasks){record(task,['id','name','formId']);localId(task.id);if(taskIds.has(task.id))fail();taskIds.add(task.id);text(task.name,1,80);localId(task.formId);if(!formIds.has(task.formId))fail();}
  if(v.builder!==undefined){
   const parsed=validateApplicationBuilder(v.builder,formIds,formBindings);
   if(parsed.version===2){
    const valid=new Set(parsed.bindings.map(binding=>binding.id));for(const form of v.forms)if(!valid.has(form.bindingId))fail();
    const primary=parsed.bindings[0];if(primary.objectId!==v.objectId||primary.objectVersion!==v.objectVersion||primary.actionId!==v.actionId||primary.flowId!==v.flowId)fail();
   }
  }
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
 if(kind==='app-versions'){
  const v=record(input,['appId']);if(!uuid(v.appId))fail();return structuredClone(v);
 }
 if(kind==='app-version-read'){
  const v=record(input,['appId','version']);if(!uuid(v.appId)||!Number.isSafeInteger(v.version)||v.version<1||v.version>2147483647)fail();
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
 // Application generation is definition authoring: the server picks only a formal, resolvable
 // object/action/flow tuple and builds a fixed v1 draft from the working model. Nothing here
 // proposes, confirms or executes a business write.
 if(kind==='authoring-catalog'){
  const v=record(input,['objectId']);
  if(v.objectId!==undefined)id(v.objectId);
  return structuredClone(v);
 }
 if(kind==='app-generate'){
  const v=record(input,['objectId','objectVersion','actionId','flowId','name','description','theme','publish']);
  for(const key of ['objectId','actionId','flowId'])id(v[key]);
  version(v.objectVersion);
  if(v.name!==undefined)text(v.name,1,120);
  if(v.description!==undefined)text(v.description,0,1000);
  if(v.theme!==undefined&&!BUILDER_THEMES.includes(v.theme))fail();
  if(v.publish!==undefined&&typeof v.publish!=='boolean')fail();
  return structuredClone(v);
 }
 if(kind==='run-start'){
  const v=record(input,['appId']);if(!uuid(v.appId))fail();return structuredClone(v);
 }
 if(kind==='run-list'){
  const v=record(input,['limit','after','appId']);
  if(!Number.isSafeInteger(v.limit)||v.limit<1||v.limit>50||v.after!==undefined&&!uuid(v.after)||v.appId!==undefined&&!uuid(v.appId))fail();
  return structuredClone(v);
 }
 if(kind==='run-close')return structuredClone(record(input,[]));
 if(kind==='run-event'){
  const v=record(input,['trigger','proposalId']);
  if(typeof v.trigger!=='string'||!Object.hasOwn(BUILDER_TRIGGERS,v.trigger))fail();
  if(v.trigger.startsWith('proposal-')){if(!uuid(v.proposalId))fail();}
  else if(v.proposalId!==undefined)fail();
  return structuredClone(v);
 }
 const v=record(input,['digest','revision','idempotencyKey']);
 if(!['confirm','execute','compensate'].includes(kind)||typeof v.digest!=='string'||!/^[a-f0-9]{64}$/.test(v.digest)||!Number.isSafeInteger(v.revision)||v.revision<0)fail();
 id(v.idempotencyKey);return structuredClone(v);
}
export const applicationContract={uuid,version};
