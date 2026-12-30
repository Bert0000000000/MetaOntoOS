import type {ExecutionBinding,ApplicationBuilder,ApplicationBuilderAction,ApplicationBuilderBinding,ApplicationBuilderEffect,ApplicationBuilderEvent,ApplicationBuilderPage,ApplicationBuilderTheme,ApplicationBuilderTrigger,ApplicationBuilderV2,ApplicationForm,ApplicationTask} from '../../contracts/application.mjs';
import type {ObjectFilter,ObjectQueryResult,ObjectQueryRow} from '../../contracts/object-query.mjs';
import type {OntologyObject} from '../../contracts/ontology.ts';
import type {ActionDefinition} from '../../contracts/ontology-modeling.ts';

export const BUILDER_THEMES: {id:ApplicationBuilderTheme;label:string}[]=[
 {id:'graphite',label:'石墨 · 黑金'},{id:'azure',label:'湖蓝 · 清透'},{id:'emerald',label:'松石 · 沉静'},
];
export const BUILDER_TRIGGERS: {id:ApplicationBuilderTrigger;label:string;hint:string}[]=[
 {id:'app-open',label:'应用打开',hint:'进入已发布应用并读取能力后触发。'},
 {id:'record-selected',label:'选中记录',hint:'在数据表中选中一行后触发。'},
 {id:'proposal-created',label:'提案已生成',hint:'正式服务已创建待人工确认提案；不代表业务写入已执行。'},
 {id:'proposal-confirmed',label:'提案已确认',hint:'人工确认提案后触发；后续仍须显式执行。'},
 {id:'proposal-succeeded',label:'执行成功',hint:'动作执行并读取到成功回执后触发。'},
 {id:'proposal-failed',label:'执行或补偿失败',hint:'动作执行失败或补偿失败、未写入时触发。'},
 {id:'proposal-compensated',label:'补偿完成',hint:'人工核对并完成补偿后触发。'},
 {id:'request-failed',label:'请求失败',hint:'能力读取、查询或创建提案的请求未完成。'},
];
const EFFECT_LABELS:Record<ApplicationBuilderEffect,string>={ 'refresh-records':'刷新当前数据表','notice':'显示提示消息','open-proposal':'打开刚生成的提案' };
const ALLOWED_EFFECTS:Record<ApplicationBuilderTrigger,ApplicationBuilderEffect[]>={
 'app-open':['refresh-records','notice'],'record-selected':['refresh-records','notice'],'proposal-created':['refresh-records','notice','open-proposal'],
 'proposal-confirmed':['notice','open-proposal'],'proposal-succeeded':['refresh-records','notice','open-proposal'],'proposal-failed':['refresh-records','notice','open-proposal'],
 'proposal-compensated':['refresh-records','notice','open-proposal'],'request-failed':['refresh-records','notice'],
};
export function allowedEffects(trigger:ApplicationBuilderTrigger):ApplicationBuilderEffect[]{return ALLOWED_EFFECTS[trigger];}
export function effectLabel(effect:ApplicationBuilderEffect){return EFFECT_LABELS[effect];}
export function triggerLabel(trigger:ApplicationBuilderTrigger){return BUILDER_TRIGGERS.find(item=>item.id===trigger)?.label??trigger;}
export function parameterNameForProperty(propertyId:string,action:ActionDefinition|undefined):string|undefined{
 const binding=action?.execution as ExecutionBinding|null|undefined;
 const assignment=binding?.assignments.find(item=>'parameter' in item&&item.propertyId===propertyId);
 return assignment&&'parameter' in assignment?assignment.parameter:undefined;
}
export function platformProperties(object:OntologyObject|undefined){return (object?.properties??[]).filter(property=>property.origin==='platform'&&property.type!=='reference');}
export function builderPropertyIds(object:OntologyObject|undefined,action:ActionDefinition|undefined){
 const assigned=((action?.execution as ExecutionBinding|null|undefined)?.assignments??[]).map(item=>item.propertyId);
 const ids=[...new Set([...assigned,...platformProperties(object).map(property=>property.id)])];
 const platform=new Set(platformProperties(object).map(property=>property.id));
 return ids.filter(id=>platform.has(id)).slice(0,20);
}
export interface DefaultBuilderResult {forms:ApplicationForm[];tasks:ApplicationTask[];builder:ApplicationBuilder}
/** Builds a complete, valid first draft around one formal object action. No data or provider is invented. */
export function defaultBuilder(object:OntologyObject|undefined,action:ActionDefinition,name:string,description:string):DefaultBuilderResult|null{
 const ids=builderPropertyIds(object,action);if(!ids.length)return null;
 const propertyName=(id:string)=>object?.properties?.find(property=>property.id===id)?.name??id;
 const fields=ids.map(propertyId=>({propertyId,label:propertyName(propertyId).slice(0,80),required:parameterNameForProperty(propertyId,action)!==undefined}));
 const desc=description.trim()||`围绕“${action.name}”组织业务记录与行动入口。提交后先形成待确认提案，由确认人核对并显式执行。`;
 const label=(action.name||'执行业务动作').slice(0,40);
 const actionDescription=(action.description?.trim()||`承载“${action.name}”的正式动作；不会绕过提案、确认与执行边界。`).slice(0,240);
 const builder:ApplicationBuilder={
  version:1,theme:'graphite',
  pages:[{id:'page-overview',title:'业务概览',blocks:[
   {id:'block-brief',type:'notice',title:'应用说明',body:desc.slice(0,600)},
   {id:'block-records',type:'table',title:'业务记录',columns:ids.slice(0,4),pageSize:10},
   {id:'block-action',type:'form',title:'业务动作',formId:'form-1'},
  ]}],
  actions:[{id:'action-main',label,description:actionDescription,formId:'form-1',emphasis:'primary'}],
  events:[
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
  ],
 };
 return {forms:[{id:'form-1',name:'业务表单',fields}],tasks:[{id:'task-1',name:'执行任务',formId:'form-1'}],builder};
}
export function fallbackBuilder(forms:ApplicationForm[],action:ActionDefinition|null|undefined):ApplicationBuilder{
 const f=forms[0];
 const propIds=f?.fields.map(field=>field.propertyId)??[];
 return {version:1,theme:'graphite',pages:[{id:'page-overview',title:'业务概览',blocks:[
  ...(f?[{id:'block-action',type:'form' as const,title:'业务动作',formId:f.id}]:[]),
  ]}],actions:f?[{id:'action-main',label:(action?.name??'执行动作').slice(0,40),description:'由应用表单提交业务动作。',formId:f.id,emphasis:'primary'}]:[],events:[]};
}
export function nextLocalId(prefix:string,existing:string[]){let n=existing.length+1;while(existing.includes(`${prefix}-${n}`))n++;return `${prefix}-${n}`;}
export interface BindingSelection {objectId:string;objectVersion:string;actionId:string;flowId:string}
/** Upgrade a saved single-action draft in memory. The caller must upgrade forms with the same mapping. */
export function upgradeToMultiBuilder(builder:ApplicationBuilder,forms:ApplicationForm[],primary:BindingSelection):{builder:ApplicationBuilderV2;forms:ApplicationForm[]}{
 if(builder.version===2)return {builder,forms:forms.map(form=>({...form,bindingId:form.bindingId??builder.bindings[0]?.id??''}))};
 const bindingId='binding-1';
 return {
  builder:{...builder,version:2,bindings:[{id:bindingId,objectId:primary.objectId,objectVersion:primary.objectVersion,actionId:primary.actionId,flowId:primary.flowId}],pages:builder.pages.map(page=>({...page,bindingId}))},
  forms:forms.map(form=>({...form,bindingId})),
 };
}
/** Add a bound formal action, its default form and a ready-to-edit page without touching existing pages. */
export function appendBindingToBuilder(
 current:{builder:ApplicationBuilderV2;forms:ApplicationForm[]},
 binding:BindingSelection,
 generated:DefaultBuilderResult,
):{builder:ApplicationBuilderV2;forms:ApplicationForm[];pageId:string;formId:string;actionId:string;bindingId:string}{
 if(current.builder.bindings.length>=6)throw new Error('最多绑定 6 个正式动作');
 const bindingId=nextLocalId('binding',current.builder.bindings.map(item=>item.id));
 const formId=nextLocalId('form',current.forms.map(item=>item.id));
 const pageId=nextLocalId('page',current.builder.pages.map(item=>item.id));
 const actionId=nextLocalId('action',current.builder.actions.map(item=>item.id));
 const generatedForm=generated.forms[0];
 const generatedPage=generated.builder.pages[0];
 const generatedAction=generated.builder.actions[0];
 if(!generatedForm||!generatedPage||!generatedAction)throw new Error('正式动作未能生成有效的初始草稿');
 return {
  builder:{
   ...current.builder,
   bindings:[...current.builder.bindings,{id:bindingId,objectId:binding.objectId,objectVersion:binding.objectVersion,actionId:binding.actionId,flowId:binding.flowId}],
   pages:[...current.builder.pages,{...generatedPage,id:pageId,bindingId,blocks:generatedPage.blocks.map(block=>block.type==='form'?{...block,formId}:block)}],
   actions:[...current.builder.actions,{...generatedAction,id:actionId,formId}],
  },
  forms:[...current.forms,{...generatedForm,id:formId,bindingId}],
  pageId,formId,actionId,bindingId,
 };
}
/** Publish-time completeness per binding: every binding needs at least one page and one action entry. */
export function bindingReadinessIssues(builder:ApplicationBuilder,forms:ApplicationForm[]):{bindingId:string;missing:'pages'|'actions'}[]{
 if(builder.version!==2)return [
  ...(builder.pages.length<1?[{bindingId:'primary',missing:'pages' as const}]:[]),
  ...(builder.actions.length<1||builder.actions.some(entry=>!forms.some(form=>form.id===entry.formId))?[{bindingId:'primary',missing:'actions' as const}]:[]),
 ];
 const formBinding=new Map(forms.map(form=>[form.id,form.bindingId]));
 return builder.bindings.flatMap(binding=>[
  ...(builder.pages.some(page=>page.bindingId===binding.id)?[]:[{bindingId:binding.id,missing:'pages' as const}]),
  ...(builder.actions.some(entry=>formBinding.get(entry.formId)===binding.id)?[]:[{bindingId:binding.id,missing:'actions' as const}]),
 ]);
}

const runtimeOpenedRunIds=new Set<string>();
/** A browser page lifetime records at most one app-open event for an active run.
 * Identity hydration may remount the shell with a fresh service instance; that
 * should restore the same run silently instead of appending a second open event.
 * A real refresh resets this module state and records a new open for the resumed run. */
export function claimRuntimeOpen(runId:string):boolean{
 if(runtimeOpenedRunIds.has(runId))return false;
 runtimeOpenedRunIds.add(runId);return true;
}
/** Boot reads are separate from the one-shot open event. A remount that must
 * suppress its duplicate app-open still has to read the current table. */
export function planRuntimeBootRead(runId:string,hasTable:boolean):{appOpen:boolean;afterSwitch:boolean}{
 const appOpen=claimRuntimeOpen(runId);
 return {appOpen,afterSwitch:!appOpen&&hasTable};
}

export interface BuilderSelection {object?:OntologyObject;action?:ActionDefinition}
export function filtersForRow(fields:ObjectQueryResult['fields'],row:ObjectQueryRow):ObjectFilter[]{
 const filters:ObjectFilter[]=[];
 for(const field of fields){
  if(filters.length>=10)break;if(field.type==='reference')continue;
  const value=row.values[field.id];if(value===null||value===undefined)continue;
  if(field.type==='boolean'){if(typeof value==='boolean')filters.push({propertyId:field.id,op:'eq',value});}
  else if(typeof value==='string'||typeof value==='number')filters.push({propertyId:field.id,op:'eq',value});
 }
 return filters;
}
export type ParameterValues=Record<string,string|boolean>;
export function initialParameterValues(form:ApplicationForm|undefined,action:ActionDefinition,row?:ObjectQueryRow):ParameterValues{
 const values:ParameterValues={};
 for(const field of form?.fields??[]){
  const name=parameterNameForProperty(field.propertyId,action);if(!name)continue;
  const raw=row?.values[field.propertyId];
  if(typeof raw==='boolean')values[name]=raw;else if(typeof raw==='string'||typeof raw==='number')values[name]=String(raw);
 }
 return values;
}
export function missingParameters(form:ApplicationForm|undefined,action:ActionDefinition,values:ParameterValues){
 const missing:string[]=[];
 // The formal application provider resolves every declared parameter as a required binding input.
 // Never let an unmarked or missing form field turn a required ontology parameter into a partial request.
 for(const parameter of action.parameters??[]){
  const field=(form?.fields??[]).find(item=>parameterNameForProperty(item.propertyId,action)===parameter.name);
  const value=values[parameter.name];
  if((parameter.required||field?.required)&&(value===undefined||value===''))missing.push(field?.label||parameter.name);
 }
 for(const field of form?.fields??[]){
  const name=parameterNameForProperty(field.propertyId,action);if(!name||(action.parameters??[]).some(parameter=>parameter.name===name))continue;
  const value=values[name];if(field.required&&(value===undefined||value===''))missing.push(field.label||name);
 }
 return [...new Set(missing)];
}
/** Publish-time readiness of a builder form against the formal action's parameter contract. */
export function formParameterWarnings(form:ApplicationForm|undefined,action:ActionDefinition|undefined):string[]{
 const warnings:string[]=[];
 for(const parameter of action?.parameters??[]){
  const field=(form?.fields??[]).find(item=>parameterNameForProperty(item.propertyId,action)===parameter.name);
  if(!field)warnings.push(`缺少正式入参 ${parameter.name}`);
  else if(parameter.required&&!field.required)warnings.push(`${field.label||parameter.name} 必须设为必填`);
 }
 return warnings;
}
export function parametersForForm(form:ApplicationForm|undefined,action:ActionDefinition,values:ParameterValues):Record<string,string|boolean>{
 const parameters:Record<string,string|boolean>={};
 for(const field of form?.fields??[]){
  const name=parameterNameForProperty(field.propertyId,action);if(!name)continue;
  const value=values[name];if(value!==undefined&&value!=='')parameters[name]=value;
 }
 return parameters;
}
export function builderForApp(app:{builder?:ApplicationBuilder;forms:ApplicationForm[]},action:ActionDefinition|undefined,object:OntologyObject|undefined,name:string,description:string):ApplicationBuilder{
 return app.builder??(action?defaultBuilder(object,action,name,description)?.builder:undefined)??fallbackBuilder(app.forms,action);
}
