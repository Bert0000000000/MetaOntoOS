import type {OntologySnapshot} from '../../../frontend/packages/workbench/src/contracts/ontology.ts';
import type {ApplicationAppDraft,ApplicationAuthoringCatalog,ApplicationAuthoringOption,ApplicationBuilder,ApplicationBuilderAction,ApplicationBuilderEvent,ApplicationBuilderPage,ApplicationForm,ApplicationGenerateInput,ApplicationTask} from '../../../frontend/packages/workbench/src/contracts/application.mjs';
import {APPLICATION_AUTHORING_OPTIONS,validateApplicationAppDraft} from '../../../frontend/packages/workbench/src/contracts/application.mjs';
import {formalObjectReleases} from '../../../frontend/packages/workbench/src/services/object-publication.ts';
import {resolveProvider,reject} from './provider.ts';
import {DomainError} from '../ontology/domain.ts';

type PropertyView={id:string;name:string;origin?:string;type?:string};
type ObjectView={id:string;name?:string;properties:PropertyView[]};
type ActionView={id:string;objectId?:string;name?:string;description?:string;execution?:unknown};
type FlowView={id:string;objectId?:string;name?:string;steps?:{actionId?:string}[]};
interface WorkingModel {objects:ObjectView[];actions:ActionView[];flows:FlowView[]}
export interface ApplicationModelRef {modelId:string;version:string}

const workingOf=(snapshot:OntologySnapshot)=>snapshot.model.working as unknown as WorkingModel;
const assignmentsOf=(action:ActionView|undefined)=>((action?.execution as {assignments?:{propertyId?:string;parameter?:string;value?:unknown}[]}|null|undefined)?.assignments??[]);
const platformProperties=(object:ObjectView|undefined)=>(object?.properties??[]).filter(property=>property.origin==='platform'&&property.type!=='reference');
const parameterNameForProperty=(propertyId:string,action:ActionView|undefined)=>{
 const assignment=assignmentsOf(action).find(item=>item.propertyId===propertyId&&item.parameter!==undefined);
 return assignment?.parameter;
};
const builderPropertyIds=(object:ObjectView|undefined,action:ActionView|undefined)=>{
 const platform=new Set(platformProperties(object).map(property=>property.id));
 const assigned=assignmentsOf(action).map(item=>item.propertyId).filter((id):id is string=>typeof id==='string');
 return [...new Set([...assigned,...platformProperties(object).map(property=>property.id)])].filter(id=>platform.has(id)).slice(0,20);
};
const events:ApplicationBuilderEvent[]=[
 {id:'event-open-refresh',trigger:'app-open',effect:'refresh-records',message:''},
 {id:'event-created-refresh',trigger:'proposal-created',effect:'refresh-records',message:''},
 {id:'event-created-notice',trigger:'proposal-created',effect:'notice',message:'待确认提案已生成；请核对目标与差异，由确认人确认并显式执行。'},
 {id:'event-confirmed-notice',trigger:'proposal-confirmed',effect:'notice',message:'提案已确认，等待显式执行；此时业务记录尚未改变。'},
 {id:'event-succeeded-refresh',trigger:'proposal-succeeded',effect:'refresh-records',message:''},
 {id:'event-succeeded-notice',trigger:'proposal-succeeded',effect:'notice',message:'动作执行成功，已刷新业务记录与提案回执。'},
 {id:'event-failed-refresh',trigger:'proposal-failed',effect:'refresh-records',message:''},
 {id:'event-execution-failed-notice',trigger:'proposal-failed',effect:'notice',message:'动作未成功或补偿未完成，请核对提案证据后处理。'},
 {id:'event-compensated-refresh',trigger:'proposal-compensated',effect:'refresh-records',message:''},
 {id:'event-compensated-notice',trigger:'proposal-compensated',effect:'notice',message:'补偿已完成，请核对记录与提案回执。'},
 {id:'event-failed-notice',trigger:'request-failed',effect:'notice',message:'动作请求未完成，请检查表单、能力状态和网络后重试。'},
];

/**
 * Enumerates only formal object releases whose action tuple the application provider can actually
 * resolve and publish. Definition-only, unsupported or stale releases are omitted instead of being
 * offered as options the assistant would then fail to publish.
 */
export function applicationAuthoringOptions(snapshot:OntologySnapshot,objectId?:string){
 const working=workingOf(snapshot),options:ApplicationAuthoringOption[]=[];let truncated=false;
 const releases=formalObjectReleases(snapshot.model) as unknown as {objectId?:string;objectName?:string;version:string;deleted?:boolean;snapshot:{actions?:ActionView[];flows?:FlowView[]}}[];
 outer:for(const release of releases){
  if(release.deleted||!release.objectId)continue;
  if(objectId!==undefined&&release.objectId!==objectId)continue;
  const workObject=working.objects.find(item=>item.id===release.objectId);
  const objectName=String(release.objectName??workObject?.name??release.objectId).slice(0,240);
  for(const archivedAction of release.snapshot.actions??[])for(const archivedFlow of release.snapshot.flows??[]){
   if(!archivedFlow.steps?.some(step=>step.actionId===archivedAction.id))continue;
   const selection={objectId:release.objectId,version:release.version,actionId:archivedAction.id,flowId:archivedFlow.id};
   try{resolveProvider(snapshot,selection);}catch(e){if(e instanceof DomainError)continue;throw e;}
   const workAction=working.actions.find(item=>item.id===archivedAction.id&&item.objectId===release.objectId);
   const workFlow=working.flows.find(item=>item.id===archivedFlow.id&&item.objectId===release.objectId);
   const actionName=String(workAction?.name??archivedAction.name??archivedAction.id).slice(0,240);
   const flowName=String(workFlow?.name??archivedFlow.name??archivedFlow.id).slice(0,240);
   if(options.length>=APPLICATION_AUTHORING_OPTIONS){truncated=true;break outer;}
   options.push({
    key:JSON.stringify([selection.objectId,selection.version,selection.actionId,selection.flowId]),
    label:`${objectName} v${release.version} · ${actionName} · ${flowName}`.slice(0,600),
    objectId:selection.objectId,objectVersion:selection.version,actionId:selection.actionId,flowId:selection.flowId,
    objectName,actionName,flowName,
   });
  }
 }
 return {options,truncated};
}

export function applicationAuthoringCatalog(snapshot:OntologySnapshot,modelRef:ApplicationModelRef,objectId?:string):ApplicationAuthoringCatalog{
 const {options,truncated}=applicationAuthoringOptions(snapshot,objectId);
 return {modelId:modelRef.modelId,modelVersion:modelRef.version,options,truncated};
}

/**
 * Server-side twin of the workbench's first-draft builder. The draft is derived only from the
 * pinned published model's formal action and its platform properties; business values and provider
 * mutations are never synthesized here. The result still has to pass the normal publish path.
 */
export function applicationDraftFromSelection(snapshot:OntologySnapshot,modelRef:ApplicationModelRef,input:ApplicationGenerateInput):ApplicationAppDraft{
 const selection={objectId:input.objectId,version:input.objectVersion,actionId:input.actionId,flowId:input.flowId};
 let resolved:ReturnType<typeof resolveProvider>;
 try{resolved=resolveProvider(snapshot,selection);}
 catch(e){if(e instanceof DomainError&&e.status!==401&&e.status!==403)throw new DomainError(e.message,422,e.code);throw e;}
 const working=workingOf(snapshot);
 const object=resolved.object as unknown as ObjectView;
 const found=working.actions.find(item=>item.id===input.actionId&&item.objectId===input.objectId);
 if(!found)reject('APPLICATION_WITHDRAWN',422);
 const action:ActionView=found!;
 const ids=builderPropertyIds(object,action);
 if(!ids.length)reject('APPLICATION_APP_NO_FORM_FIELDS',422);
 const propertyName=(id:string)=>object.properties.find(property=>property.id===id)?.name??id;
 const fields=ids.map(propertyId=>({propertyId,label:propertyName(propertyId).slice(0,80),required:parameterNameForProperty(propertyId,action)!==undefined}));
 const actionName=action.name??input.actionId;
 const description=(input.description??'').trim().slice(0,1000);
 const desc=description||`围绕“${actionName}”组织业务记录与行动入口。提交后先形成待确认提案，由确认人核对并显式执行。`;
 const label=(actionName||'执行业务动作').slice(0,40);
 const actionDescription=((action.description??'').trim()||`承载“${actionName}”的正式动作；不会绕过提案、确认与执行边界。`).slice(0,240);
 const page:ApplicationBuilderPage={id:'page-overview',title:'业务概览',blocks:[
  {id:'block-brief',type:'notice',title:'应用说明',body:desc.slice(0,600)},
  {id:'block-records',type:'table',title:'业务记录',columns:ids.slice(0,4),pageSize:10},
  {id:'block-action',type:'form',title:'业务动作',formId:'form-1'},
 ]};
 const actionEntry:ApplicationBuilderAction={id:'action-main',label,description:actionDescription,formId:'form-1',emphasis:'primary'};
 const builder:ApplicationBuilder={version:1,theme:input.theme??'graphite',pages:[page],actions:[actionEntry],events:events.map(event=>({...event}))};
 const forms:ApplicationForm[]=[{id:'form-1',name:'业务表单',fields}];
 const tasks:ApplicationTask[]=[{id:'task-1',name:'执行任务',formId:'form-1'}];
 const name=(input.name??'').trim()?input.name!.trim().slice(0,120):`${actionName}应用`.slice(0,120);
 return validateApplicationAppDraft({name,description,modelId:modelRef.modelId,modelVersion:modelRef.version,objectId:input.objectId,objectVersion:input.objectVersion,actionId:input.actionId,flowId:input.flowId,forms,tasks,builder});
}
