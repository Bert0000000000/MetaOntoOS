import type {OntologyModel,OntologyObject,OntologyProperty,OntologySemanticItem} from '../../../../contracts/ontology.ts';
import type {DefinitionCollection,ModelingImpact} from '../../../../contracts/ontology-modeling.ts';
import {definitionCollections} from '../../../../contracts/ontology-modeling.ts';
import {collectionNames,prepareEditor} from '../../modeling-fields.ts';
import type {FormRecord} from '../../modeling-fields.ts';
import {definitionDependencies,semanticConsumers} from '../../../../services/modeling-helpers.ts';

/** Everything the object-centered workbench can author as a named definition. */
export type RecordCollection='relations'|'actions'|'flows'|'bindings'|'rules'|'identityRules'|'valueRules'|'measures'|'semantics';
export const recordLabels:Record<RecordCollection,string>={...collectionNames,semantics:'语义定义'};
export const objectTabs=[['overview','概览'],['properties','属性'],['semantics','关联语义'],['relations','关系'],['actions','动作与编排'],['bindings','数据源绑定'],['rules','规则与取值'],['data','数据摘要'],['versions','版本']] as const;
export type ObjectTab=typeof objectTabs[number][0];
export const businessPages=['本体目录','本体图谱','语义与口径','动作与编排','数据源绑定','本体版本'] as const;
export type BusinessPage=typeof businessPages[number];
const clone=<T>(v:T):T=>structuredClone(v);

export function newRecord(collection:RecordCollection,objectId:string):FormRecord{
 const common={id:`${collection}-${crypto.randomUUID()}`,name:'',key:'',description:''};
 if(collection==='semantics')return prepareEditor({...common,kind:'concept',definition:'',scope:'',synonyms:[],positiveExamples:'',negativeExamples:'',settings:{},changeNote:'',source:{title:'',version:'',location:'',excerpt:'',available:false},mappings:[]});
 if(collection==='relations')return prepareEditor({...common,from:objectId,to:'',direction:'forward',cardinality:'1:n',condition:''});
 if(collection==='actions')return prepareEditor({...common,objectId,parameters:[]});
 if(collection==='flows')return prepareEditor({...common,objectId,steps:[]});
 if(collection==='bindings')return prepareEditor({...common,objectId,sourceId:'',sourceEntity:'',sourceKey:'',mappings:[]});
 if(collection==='rules')return prepareEditor({...common,objectId,propertyIds:[],priority:0,semanticRefs:[]});
 if(collection==='identityRules')return prepareEditor({...common,objectId,keys:[],semanticRefs:[]});
 if(collection==='valueRules')return prepareEditor({...common,objectId,propertyId:'',authoritativeSourceId:'',prioritySources:[],semanticRefs:[]});
 return prepareEditor({...common,objectId,propertyId:'',aggregation:'count'});
}
/** Records of one collection, in the same order the catalog renders them. */
export function recordList(model:OntologyModel,collection:RecordCollection):FormRecord[]{
 if(collection==='semantics')return model.semantics.items.map(item=>{
  const draft=currentSemanticValue(item);return {...draft,id:item.id,...(item.deprecated===true?{deprecated:true}:{})} as FormRecord;
 });
 return (model.working[collection]??[]) as FormRecord[];
}
/** The editable draft of a semantic item, falling back to its latest frozen copy. */
export function currentSemanticValue(item:OntologySemanticItem):FormRecord{
 if(item.draft&&typeof item.draft==='object')return clone(item.draft as FormRecord);
 const last=item.versions?.at(-1)?.snapshot;return last&&typeof last==='object'?clone(last as FormRecord):{};
}
export function recordLabel(record:FormRecord|undefined):string{return String(record?.name||record?.key||record?.id||'未命名定义');}
export function recordOwnerId(record:FormRecord):string{return String(record.objectId??record.from??'');}
export function withRecord(model:OntologyModel,collection:RecordCollection,value:FormRecord):OntologyModel{
 const next=clone(model),record=clone(value);
 if(collection==='semantics'){
  const id=String(record.id),items=next.semantics.items,index=items.findIndex(item=>item.id===id);
  const draft={...record} as Record<string,unknown>;delete draft.deprecated;
  if(index<0)items.push({id,draft,versions:[]});
  else items[index]={...items[index],id,versions:items[index].versions??[],draft};
  return next;
 }
 const list=(next.working[collection]??[]) as FormRecord[],index=list.findIndex(item=>String(item.id)===String(record.id));
 if(collection==='relations'&&record.roleContract){
  const contract=record.roleContract as Record<string,unknown>;
  if(contract.from!==record.from||contract.to!==record.to||contract.cardinality!==(record.cardinality||'n:n'))delete record.roleContract;
 }
 if(index<0)list.push(record);else list[index]=record;
 (next.working as Record<string,unknown>)[collection]=list;
 return next;
}
export function withoutRecord(model:OntologyModel,collection:RecordCollection,id:string):OntologyModel{
 const next=clone(model);
 if(collection==='semantics'){next.semantics.items=next.semantics.items.filter(item=>item.id!==id);return next;}
 (next.working as Record<string,unknown>)[collection]=((next.working[collection]??[]) as FormRecord[]).filter(item=>String(item.id)!==id);
 return next;
}
/** Consumers that block deleting a current draft; historical frozen copies are untouched. */
export function recordDependencies(model:OntologyModel,collection:RecordCollection,id:string):ModelingImpact[]{
 if(collection==='semantics')return semanticConsumers(model,id);
 return definitionDependencies(model,collection as Exclude<DefinitionCollection,'objects'> as DefinitionCollection,id);
}
export function withObject(model:OntologyModel,object:OntologyObject):OntologyModel{
 const next=clone(model),objects=next.working.objects,index=objects.findIndex(item=>item.id===object.id);
 const value=clone(object);
 if(index<0)objects.push(value);else objects[index]=value;
 return next;
}
export function withoutObject(model:OntologyModel,id:string):OntologyModel{
 const next=clone(model);next.working.objects=next.working.objects.filter(item=>item.id!==id);
 return next;
}
export function withProperty(model:OntologyModel,objectId:string,value:OntologyProperty):OntologyModel{
 const next=clone(model),owner=next.working.objects.find(item=>item.id===objectId);
 if(!owner)return model;
 const index=owner.properties.findIndex(item=>item.id===value.id),property=clone(value);
 if(index<0)owner.properties.push(property);else owner.properties[index]=property;
 return next;
}
export function withoutProperty(model:OntologyModel,objectId:string,propertyId:string):OntologyModel{
 const next=clone(model),owner=next.working.objects.find(item=>item.id===objectId);
 if(!owner)return model;
 owner.properties=owner.properties.filter(item=>item.id!==propertyId);
 return next;
}
/** Objects owned by the definition collection (relations use their start object as owner). */
export function recordsOfObject(model:OntologyModel,collection:RecordCollection,objectId:string):FormRecord[]{
 if(collection==='semantics')return [];
 return recordList(model,collection).filter(record=>collection==='relations'?(record.from===objectId||record.to===objectId):recordOwnerId(record)===objectId);
}
/** The model partitions beyond objects/relations that must never be dropped by an edit. */
export const sectionCollections=definitionCollections.filter(collection=>collection!=='objects') as Exclude<DefinitionCollection,'objects'>[];
