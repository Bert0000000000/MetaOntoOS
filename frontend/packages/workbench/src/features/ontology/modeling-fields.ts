import type { OntologyModel } from '../../contracts/ontology.ts';
import type { DefinitionCollection } from '../../contracts/ontology-modeling.ts';
import { records } from '../../services/modeling-helpers.ts';
export type FormRecord=Record<string,unknown>;
export type Choice={value:string;label:string};
export interface ModelingField {key:string;label:string;type?:'text'|'textarea'|'number'|'boolean'|'select'|'multi'|'list'|'ordered'|'semanticRefs';choices?:Choice[];required?:boolean}
export const collectionNames:Record<Exclude<DefinitionCollection,'objects'>,string>={relations:'关系',actions:'动作',flows:'语义编排',bindings:'数据源绑定',rules:'业务规则',identityRules:'识别规则',valueRules:'取值规则',measures:'度量'};
export const semanticKinds:Record<string,string>={concept:'概念',term:'术语',unit:'单位',enum:'枚举',time:'时间口径',metric:'指标口径'};
const f=(key:string,label:string,type:ModelingField['type']='text',choices?:Choice[],required=false):ModelingField=>({key,label,type,choices,required});
export const choices=(rows:FormRecord[]):Choice[]=>rows.map(v=>({value:String(v.id),label:String(v.name||v.id)}));
export const getPath=(value:FormRecord,path:string):unknown=>path.split('.').reduce<unknown>((v,k)=>v&&typeof v==='object'?(v as FormRecord)[k]:undefined,value);
export function setPath(value:FormRecord,path:string,next:unknown):FormRecord{
  const out=structuredClone(value),keys=path.split('.');let target=out;
  for(const key of keys.slice(0,-1)){if(!target[key]||typeof target[key]!=='object')target[key]={};target=target[key] as FormRecord;}
  target[keys.at(-1)!]=next;return out;
}
export function definitionFields(collection:string,model:OntologyModel,value:FormRecord,relationTypeChoices:Choice[]=[]):ModelingField[]{
  const objects=choices(model.working.objects),owner=model.working.objects.find(o=>o.id===value.objectId);
  const relationObjects=[...objects];
  for(const choice of relationTypeChoices){
    if(choice?.value&&!relationObjects.some(current=>current.value===choice.value))relationObjects.push({value:choice.value,label:`${choice.label||choice.value}（其他类型）`});
  }
  const properties=choices(owner?.properties||[]),sources=choices(records(model.sources));
  const source=records(model.sources).find(s=>s.id===value.sourceId),entities=records(source?.entities),entity=entities.find(e=>e.id===value.sourceEntity);
  const fields=(Array.isArray(entity?.fields)?entity.fields:[]).map(v=>({value:String(v),label:String(v)}));
  const common=[f('name','名称','text',undefined,true),f('key','定义编码'),f('description','业务说明','textarea')];
  const own=f('objectId','所属对象','select',objects,true);
  const mappedSources=choices(records(model.sources).filter(s=>model.working.bindings.some(b=>b.objectId===value.objectId&&b.sourceId===s.id&&records(b.mappings).some(m=>m.propertyId===value.propertyId))));
  const schemas:Record<string,ModelingField[]>={
    relations:[...common,f('from','起点对象','select',relationObjects,true),f('to','终点对象','select',relationObjects,true),f('direction','方向','select',[{value:'forward',label:'从起点到终点'},{value:'bidirectional',label:'双向'}]),f('cardinality','数量约束','select',['1:1','1:n','n:1','n:n'].map(value=>({value,label:value}))),f('condition','关联条件','textarea')],
    actions:[...common,own,f('goal','动作目标','textarea'),f('precondition','前置条件','textarea'),f('expectedResult','结果核对','textarea'),f('providerId','实施能力来源','select',sources),f('maintenanceTarget','维护位置'),f('confirmation','确认要求'),f('failureMeaning','失败含义','textarea'),f('unknownMeaning','结果未知时的核对含义','textarea'),f('compensationMeaning','补偿含义','textarea')],
    flows:[...common,own,f('goal','编排目标','textarea'),f('trigger','触发条件'),f('participants','参与者'),f('scope','适用范围'),f('endCondition','结束条件','textarea'),f('exceptionPath','异常路径','textarea')],
    bindings:[...common,own,f('sourceId','已登记来源','select',sources,true),f('sourceEntity','源实体','select',choices(entities),true),f('sourceKey','源记录标识字段','select',fields,true),f('maintenanceLocation','维护位置')],
    rules:[...common,own,f('kind','规则用途'),f('expression','表达含义','textarea'),f('propertyIds','涉及属性','multi',properties),f('priority','优先级','number'),f('scope','适用范围'),f('exceptionCondition','例外条件','textarea'),f('semanticRefs','关联语义','semanticRefs')],
    identityRules:[...common,own,f('keys','关键属性','multi',properties),f('matchPolicy','匹配含义','textarea'),f('mergeImpact','合并影响','textarea'),f('splitImpact','拆分影响','textarea'),f('semanticRefs','关联语义','semanticRefs')],
    valueRules:[...common,own,f('propertyId','业务属性','select',properties,true),f('authoritativeSourceId','权威来源','select',mappedSources,true),f('prioritySources','来源优先序','ordered',mappedSources),f('condition','采用条件','textarea'),f('exceptionHandling','例外处理','textarea'),f('semanticRefs','关联语义','semanticRefs')],
    measures:[...common,own,f('aggregation','聚合方式','select',['sum','avg','count','min','max'].map(value=>({value,label:value})),true),f('propertyId','统计属性','select',properties)],
  };
  return schemas[collection]||[];
}
export function semanticFields():ModelingField[]{return [f('name','规范名称','text',undefined,true),f('key','语义编码','text',undefined,true),f('kind','语义类型','select',Object.entries(semanticKinds).map(([value,label])=>({value,label})),true),f('definition','定义','textarea'),f('synonyms','同义词','list'),f('description','业务说明','textarea'),f('scope','适用范围'),f('positiveExamples','正例','textarea'),f('negativeExamples','反例','textarea'),f('examples','补充示例','textarea'),f('changeNote','变更说明','textarea'),f('source.title','依据标题'),f('source.version','依据版本'),f('source.location','依据位置'),f('source.excerpt','依据片段','textarea'),f('source.available','依据可用','boolean')];}
export function typeSettingFields(kind:unknown):ModelingField[]{
  const keys:Record<string,[string,string][]>= {unit:[['symbol','单位符号'],['meaning','单位含义']],time:[['timezone','时区（IANA）'],['cycle','周期'],['start','起始'],['end','结束']],metric:[['formula','公式含义'],['unit','单位口径'],['grain','粒度'],['time','时间口径'],['inclusion','纳入条件'],['exclusion','排除条件']]};
  return (keys[String(kind)]||[]).map(([key,label])=>f(`settings.${key}`,label));
}
export function rowFields(collection:string,model:OntologyModel,value:FormRecord):{path:string;label:string;fields:ModelingField[];empty:()=>FormRecord}[]{
  const owner=model.working.objects.find(o=>o.id===value.objectId),properties=choices(owner?.properties||[]);
  const source=records(model.sources).find(s=>s.id===value.sourceId),entity=records(source?.entities).find(e=>e.id===value.sourceEntity);
  const fields=(Array.isArray(entity?.fields)?entity.fields:[]).map(v=>({value:String(v),label:String(v)}));
  const id=()=>`row-${crypto.randomUUID()}`;
  if(collection==='actions')return [{path:'parameters',label:'动作参数',empty:()=>({id:id(),name:'',type:'string',required:false,propertyId:''}),fields:[f('name','参数名称','text',undefined,true),f('type','参数类型','select',['string','number','boolean','date','enum','reference'].map(value=>({value,label:value}))),f('required','必填','boolean'),f('propertyId','对应属性','select',properties)]}];
  if(collection==='flows')return [{path:'steps',label:'步骤',empty:()=>({id:id(),name:'',kind:'condition',nextIds:[]}),fields:[f('id','步骤 ID','text',undefined,true),f('name','步骤名称','text',undefined,true),f('kind','步骤用途','select',[{value:'start',label:'开始'},{value:'condition',label:'条件'},{value:'action',label:'动作'},{value:'end',label:'结束'}]),f('actionId','动作引用','select',choices(model.working.actions.filter(a=>a.objectId===value.objectId))),f('condition','条件含义'),f('inputs','输入'),f('outputs','输出'),f('nextIds','后续步骤','multi',choices(records(value.steps)))]}];
  if(collection==='bindings')return [{path:'mappings',label:'属性来源映射',empty:()=>({id:id(),propertyId:'',sourceField:''}),fields:[f('propertyId','业务属性','select',properties,true),f('sourceField','源字段','select',fields,true)]}];
  if(collection==='semantics')return [{path:'mappings',label:'来源术语映射',empty:()=>({id:id(),sourceTerm:'',sourceId:'',available:true}),fields:[f('sourceTerm','来源术语'),f('sourceId','已登记来源','select',choices(records(model.sources))),f('available','映射可用','boolean')]} ,...(value.kind==='enum'?[{path:'settings.values',label:'枚举值',empty:()=>({id:id(),value:'',name:'',meaning:''}),fields:[f('value','值','text',undefined,true),f('name','名称','text',undefined,true),f('meaning','含义')]}]:[])];
  return [];
}
/** Existing id-less rows share an origin identity across first editors. New rows
 * are created by rowFields.empty with independent UUIDs and are never coalesced. */
export function prepareEditor(value:FormRecord):FormRecord{
  const out=structuredClone(value);
  for(const path of ['parameters','mappings','settings.values']){
    const rows=getPath(out,path);if(!Array.isArray(rows))continue;
    const occurrences=new Map<string,number>();
    const next=rows.map((v,index)=>{
      if(!v||typeof v!=='object'||Array.isArray(v))return v;
      const row=v as FormRecord;if(row.id)return row;
      const origin=path==='parameters'?['name',row.name??index]:path==='settings.values'?['value',row.value??index]:row.propertyId?['property',row.propertyId]:['source-term',row.sourceId??'',row.sourceTerm??index];
      const originKey=JSON.stringify(origin),occurrence=occurrences.get(originKey)||0;occurrences.set(originKey,occurrence+1);
      return {...row,id:`legacy-row-${encodeURIComponent(JSON.stringify([value.id??'',path,origin,occurrence]))}`};
    });
    Object.assign(out,setPath(out,path,next));
  }
  return out;
}
