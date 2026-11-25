import {createHash} from 'node:crypto';
import {DomainError} from '../ontology/domain.ts';
import type {OntologySnapshot} from '../../../frontend/packages/workbench/src/contracts/ontology.ts';
import type {RecognitionTask,RecognitionAnalysisResult,RecognitionExecution,RecognitionEvidence} from '../../../frontend/packages/workbench/src/contracts/recognition.ts';
import type {EngineSource} from './engine-input.ts';

/** Locator is structural only (stage/index/field path); engine values are never interpolated into it. */
const fail=(where?:string):never=>{throw new DomainError(where?`逆向发现结果含无效引用或缺少可核对来源（${where}），请核对原始表格后重试。`:'逆向发现结果含无效引用或缺少可核对来源。',422,'ENGINE_RESULT_INVALID');};
const id=(task:string,kind:string,original:string)=>'engine_'+createHash('sha256').update(JSON.stringify([task,kind,original])).digest('hex').slice(0,32);
const list=(v:any,where?:string):any[]=>Array.isArray(v)?v:fail(where);
const name=(v:any,where?:string):string=>typeof v==='string'&&v.trim()&&v.length<=200?v:fail(where);
const propertyType=(value:string,where?:string):string=>({text:'string',string:'string',number:'number',date:'date',boolean:'boolean',enum:'enum',reference:'reference',integer:'number',float:'number',decimal:'number',datetime:'date'} as Record<string,string>)[value]??fail(where);
export function adaptEngineResult(task:RecognitionTask,_snapshot:OntologySnapshot,result:any,sources:EngineSource[],execution:RecognitionExecution):RecognitionAnalysisResult{
 const draft=result.draft??result,classes=list(draft.classes,'classes'),relationships=list(draft.relationships??[],'relationships'),mappings=list(draft.mappings??[],'mappings');
 const classIds=new Map<string,string>(),propertyIds=new Map<string,Map<string,string>>();
 for(const [ci,c] of classes.entries()){
  const at=`classes[${ci}]`;
  name(c.id,`${at}.id`);if(classIds.has(c.id))fail(`${at}.id`);classIds.set(c.id,id(task.id,'object',c.id));
  const properties=new Map<string,string>();
  for(const [pi,p] of list(c.properties,`${at}.properties`).entries()){const path=`${at}.properties[${pi}]`;name(p.id,`${path}.id`);if(properties.has(p.id))fail(`${path}.id`);properties.set(p.id,id(task.id,'property',JSON.stringify([c.id,p.id])));}
  propertyIds.set(c.id,properties);
 }
 const candidates:RecognitionAnalysisResult['candidates']=[],questions:string[]=list(draft.notes??[],'notes').map((n,i)=>typeof n==='string'&&n.trim()&&n.length<=4000?n:fail(`notes[${i}]`));
 const semantics=draft.semantics??{};if(!semantics||typeof semantics!=='object'||Array.isArray(semantics))fail('semantics');
 for(const q of list(semantics.questions??[],'semantics.questions'))if(typeof q.question==='string'&&q.question.trim())questions.push(q.question.slice(0,4000));
 if(list(semantics.definitions??[],'semantics.definitions').length)questions.push('引擎语义建议暂未自动转换，请在语义工作区人工核对。');
 const qualityFor=(item:string)=>result.quality?{structureErrors:result.quality.structureErrors??null,dataErrors:result.quality.dataErrors??null,fullDataRows:result.quality.fullDataRows??null,repairRounds:result.quality.repairRounds??null,policyVersion:result.quality.policyVersion??null,unmappedSheets:result.quality.unmappedSheets??[],findings:list(result.quality.findings??[],'quality.findings').filter(f=>f.item===item),identities:list(result.quality.identities??[],'quality.identities').filter(f=>f.classId===item),relationshipCandidates:list(result.quality.relationshipCandidates??[],'quality.relationshipCandidates').filter(f=>f.relationId===item),repairs:list(result.quality.repairs??[],'quality.repairs').filter(r=>r.item===item)}:null;
 const evidenceFor=(source:EngineSource,fields:string[],where:string,labels?:string[]):RecognitionEvidence=>{
  const file=task.files.find(f=>f.id===source.fileId),table=file?.tables.find(t=>t.sheet===source.originalSheet),header=table?.rows.find(r=>r.row===table.headerRow);
  if(!file||!table||!header)return fail(`${where}.sheet`);
  if(!fields.length)return fail(`${where}.fields`);
  const missing=fields.findIndex(f=>!table.columns.some(c=>c.name===f));
  if(missing>=0)return fail(labels?.[missing]??`${where}.fields`);
  const positions=fields.map(f=>table.columns.find(c=>c.name===f)!.column),start=Math.min(...positions),end=Math.max(...positions);
  return {fileId:file.id,sha256:file.sha256,location:{kind:'table',sheet:table.sheet,rowStart:header.row,rowEnd:header.row,columnStart:start,columnEnd:end},quote:header.values.slice(start-1,end).join('\t'),kind:'inference',explanation:'根据原始表头及完整数据诊断提出候选；尚待人工核对。'};
 };
 const citedEvidence=(item:any,where:string):RecognitionEvidence[]=>list(item.evidence??[],`${where}.evidence`).flatMap((e,ei)=>{
  const at=`${where}.evidence[${ei}]`;
  if(!e.sheet){if(e.kind==='source')return fail(`${at}.sheet`);return [];}
  const source=sources.find(s=>s.sheet===e.sheet)??fail(`${at}.sheet`),columns=list(e.columns??[],`${at}.columns`);
  const fields=columns.length?columns:task.files.find(f=>f.id===source.fileId)?.tables.find(t=>t.sheet===source.originalSheet)?.columns.map(c=>c.name)??fail(`${at}.columns`);
  return [evidenceFor(source,fields,at)];
 });
 for(const [ci,c] of classes.entries()){
  const at=`classes[${ci}]`,properties=propertyIds.get(c.id)!,identity=list(c.identity??[],`${at}.identity`).map((p,i)=>properties.get(p)??fail(`${at}.identity[${i}]`));
  if(c.parentClassId&&!classIds.has(c.parentClassId))fail(`${at}.parentClassId`);
  const explicit:any[]=[];
  mappings.forEach((m,mi)=>{
   if(m.classId!==c.id)return;
   const mat=`mappings[${mi}]`,source=sources.find(s=>s.sheet===m.sheet)??fail(`${mat}.sheet`);
   if(!m.bindings||typeof m.bindings!=='object'||Array.isArray(m.bindings))fail(`${mat}.bindings`);
   const bindings=Object.entries(m.bindings).map(([p,field],bi)=>({propertyId:properties.get(p)??fail(`${mat}.bindings[${bi}]`),sourceField:name(field,`${mat}.bindings[${bi}].sourceField`)}));
   explicit.push({fileId:source.fileId,sheet:source.originalSheet,bindings,evidence:evidenceFor(source,bindings.map(b=>b.sourceField),mat,bindings.map((_,bi)=>`${mat}.bindings[${bi}].sourceField`))});
  });
  const descendantIds=new Set<string>([c.id]);let size=0;while(size!==descendantIds.size){size=descendantIds.size;for(const child of classes)if(descendantIds.has(child.parentClassId))descendantIds.add(child.id);}
  const citations=citedEvidence(c,at);
  const derivedEvidence:any[]=[];
  if(!explicit.length)mappings.forEach((m,mi)=>{
   if(!descendantIds.has(m.classId)||m.classId===c.id)return;
   const mat=`mappings[${mi}]`,source=sources.find(s=>s.sheet===m.sheet)??fail(`${mat}.sheet`);
   derivedEvidence.push({...evidenceFor(source,Object.values(m.bindings) as string[],mat,Object.keys(m.bindings).map((_,bi)=>`${mat}.bindings[${bi}].sourceField`)),explanation:'根据子类表头提出上位概念候选；不代表此概念存在直接来源映射。'});
  });
  if(!explicit.length&&!derivedEvidence.length&&!citations.length)throw new DomainError(`概念 ${name(c.name,`${at}.name`)} 没有可核对来源；继承映射需人工建模。`,422,'ENGINE_UNMAPPED_CLASS');
  const warnings=[...(c.parentClassId?['分类继承尚未接入；未转换为父子组织关系，请人工建模。']:[]),...(!explicit.length?['此上位概念仅由子类来源支持，没有直接映射；不会自动建立文件绑定。']:[])];
  questions.push(...warnings);
  const definition:any={id:classIds.get(c.id),name:name(c.name,`${at}.name`),key:'eng_'+id(task.id,'object',c.id).slice(7),parentId:'',description:typeof c.description==='string'?c.description:'',identifier:identity.length?list(c.properties,`${at}.properties`).filter(p=>list(c.identity,`${at}.identity`).includes(p.id)).map(p=>p.name).join(' + ')+'（待人工确认）':'业务身份待确认',lifecycle:[],semanticRefs:[],properties:list(c.properties,`${at}.properties`).map((p,pi)=>({id:properties.get(p.id),name:name(p.name,`${at}.properties[${pi}].name`),key:'p_'+properties.get(p.id)!.slice(7),type:propertyType(p.dataType,`${at}.properties[${pi}].dataType`),origin:'source',required:false,description:String(p.description??'')})),discovery:{version:1,engine:'reverse-ontology',accepted:false,abstract:!!c.abstract,identity,identityStatus:identity.length?'proposed':'unresolved',identityReason:String(c.identityReason??''),parentClassId:c.parentClassId?classIds.get(c.parentClassId):null,grain:c.grain??'',mappings:explicit.map(({evidence,...m})=>m),quality:qualityFor(c.id),warnings}};
  definition.discovery.semantics=list(semantics.definitions??[],'semantics.definitions').filter(s=>s.target==='class:'+c.id||s.target?.startsWith('property:'+c.id+':')).map(s=>({...s,confirmed:false}));
  candidates.push({id:id(task.id,'candidate',c.id),kind:'object',definition,evidence:[...explicit.map(m=>m.evidence),...citations,...derivedEvidence].slice(0,20),rationale:'完整数据逆向发现建议，需人工确认。',questions:warnings});
 }
 for(const [mi,m] of mappings.entries())if(!classIds.has(m.classId))fail(`mappings[${mi}].classId`);
 const relationIds=new Set<string>();
 for(const [ri,r] of relationships.entries()){
  const at=`relations[${ri}]`;
  if(relationIds.has(r.id))fail(`${at}.id`);relationIds.add(name(r.id,`${at}.id`));
  const from=classIds.get(r.source),to=classIds.get(r.target);if(!from)fail(`${at}.source`);if(!to)fail(`${at}.target`);
  const joins=list(r.joins??[],`${at}.joins`).map((j,ji)=>({sourceProperty:propertyIds.get(r.source)!.get(j.sourceProperty)??fail(`${at}.joins[${ji}].sourceProperty`),targetProperty:propertyIds.get(r.target)!.get(j.targetProperty)??fail(`${at}.joins[${ji}].targetProperty`)}));
  const evidence=[...citedEvidence(r,at),...candidates.filter(c=>c.definition.id===from||c.definition.id===to).flatMap(c=>c.evidence)].slice(0,20);
  if(r.cardinality!==undefined&&!['1:1','1:N','N:1','N:N','one-to-one','one-to-many','many-to-one','many-to-many'].includes(r.cardinality))fail(`${at}.cardinality`);
  const cardinalityStatus=r.cardinalityStatus??'legacy',targetSelection=r.targetSelection??'legacy';
  if(!['legacy','proposed','confirmed','unresolved'].includes(cardinalityStatus))fail(`${at}.cardinalityStatus`);
  if(!['legacy','entity','group'].includes(targetSelection))fail(`${at}.targetSelection`);
  const warnings=[...(cardinalityStatus==='unresolved'?['关系基数尚未确定；引擎默认值不作为业务结论。']:[]),...(targetSelection==='group'?['此连接指向目标分组，不代表唯一目标实体，请核对业务含义。']:[])];
  questions.push(...warnings);
  candidates.push({id:id(task.id,'relation-candidate',r.id),kind:'relation',definition:{id:id(task.id,'relation',r.id),key:'eng_'+id(task.id,'relation',r.id).slice(7),name:name(r.name,`${at}.name`),from:from!,to:to!,cardinality:cardinalityStatus==='unresolved'?'':typeof r.cardinality==='string'?r.cardinality:'',description:String(r.reason??''),discovery:{version:1,engine:'reverse-ontology',accepted:false,joins,cardinalityStatus,cardinalityReason:String(r.cardinalityReason??''),proposedCardinality:r.cardinality??'',targetSelection,warnings,quality:qualityFor(r.id)}},evidence,rationale:'连接由完整数据诊断提出，未确认其业务含义。',questions:warnings});
 }
 if(candidates.length&&result.quality?.reviewNotes){
  const notes=list(result.quality.reviewNotes,'quality.reviewNotes').map((n,i)=>typeof n==='string'&&n.length<=1000?n:fail(`quality.reviewNotes[${i}]`));
  (candidates[0].definition.discovery as any).analysisNotes=notes;
  if(notes.length>30)questions.unshift('完整分批分析说明已保留，请展开首个候选的“完整分析说明”查看。');
 }
 return {candidates,questions:[...new Set(questions)].slice(0,50),execution};
}

/** Runs again after human edits; stale property IDs never reach file adoption. */
export function validateDiscovery(candidate:any,task:RecognitionTask,objects:any[]):void{
 const d=candidate.definition;if(!d||typeof d!=='object')fail('definition');
 const meta=d.discovery;if(meta===undefined)return;
 if(!meta||typeof meta!=='object')fail('definition.discovery');
 if(meta.version!==1)fail('definition.discovery.version');
 if(meta.engine!=='reverse-ontology')fail('definition.discovery.engine');
 if(meta.accepted!==false)fail('definition.discovery.accepted');
 if(candidate.kind==='object'){
  const props=new Set(list(d.properties,'definition.properties').map(p=>p.id));
  if(d.parentId)fail('definition.parentId');
  if(!['proposed','unresolved'].includes(meta.identityStatus))fail('definition.discovery.identityStatus');
  for(const [i,p] of list(meta.identity,'definition.discovery.identity').entries())if(!props.has(p))fail(`definition.discovery.identity[${i}]`);
  if(meta.parentClassId&&!objects.some(o=>o.id===meta.parentClassId))fail('definition.discovery.parentClassId');
  for(const [mi,m] of list(meta.mappings,'definition.discovery.mappings').entries()){
   const table=task.files.find(f=>f.id===m.fileId)?.tables.find(t=>t.sheet===m.sheet)??fail(`definition.discovery.mappings[${mi}].sheet`);
   if(!candidate.evidence.some((e:any)=>e.fileId===m.fileId&&e.location.kind==='table'&&e.location.sheet===m.sheet&&e.location.rowStart===table.headerRow&&e.location.rowEnd===table.headerRow))fail(`definition.discovery.mappings[${mi}].fileId`);
   const seen=new Set();for(const [bi,b] of list(m.bindings,`definition.discovery.mappings[${mi}].bindings`).entries()){
    if(!props.has(b.propertyId))fail(`definition.discovery.mappings[${mi}].bindings[${bi}].propertyId`);
    if(!table.columns.some(c=>c.name===b.sourceField))fail(`definition.discovery.mappings[${mi}].bindings[${bi}].sourceField`);
    if(seen.has(b.propertyId))fail(`definition.discovery.mappings[${mi}].bindings[${bi}].propertyId`);
    seen.add(b.propertyId);
   }
  }
 }else if(candidate.kind==='relation'){
  const from=objects.find(o=>o.id===d.from),to=objects.find(o=>o.id===d.to);if(!from)fail('definition.from');if(!to)fail('definition.to');
  for(const [ji,j] of list(meta.joins,'definition.discovery.joins').entries()){
   if(!from.properties.some((p:any)=>p.id===j.sourceProperty))fail(`definition.discovery.joins[${ji}].sourceProperty`);
   if(!to.properties.some((p:any)=>p.id===j.targetProperty))fail(`definition.discovery.joins[${ji}].targetProperty`);
  }
 }else fail('candidate.kind');
}
