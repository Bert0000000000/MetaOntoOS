import {createHash} from 'node:crypto';
import {DomainError} from '../ontology/domain.ts';
import type {OntologySnapshot} from '../../../frontend/packages/workbench/src/contracts/ontology.ts';
import type {RecognitionTask,RecognitionAnalysisResult,RecognitionExecution,RecognitionEvidence} from '../../../frontend/packages/workbench/src/contracts/recognition.ts';
import type {EngineSource} from './engine-input.ts';

const fail=():never=>{throw new DomainError('逆向发现结果含无效引用或缺少可核对来源。',422,'ENGINE_RESULT_INVALID');};
const id=(task:string,kind:string,original:string)=>'engine_'+createHash('sha256').update(JSON.stringify([task,kind,original])).digest('hex').slice(0,32);
const list=(v:any):any[]=>Array.isArray(v)?v:fail();
const name=(v:any):string=>typeof v==='string'&&v.trim()&&v.length<=200?v:fail();
const propertyType=(value:string):string=>({text:'string',string:'string',number:'number',date:'date',boolean:'boolean',enum:'enum',reference:'reference',integer:'number',float:'number',decimal:'number',datetime:'date'} as Record<string,string>)[value]??fail();
export function adaptEngineResult(task:RecognitionTask,_snapshot:OntologySnapshot,result:any,sources:EngineSource[],execution:RecognitionExecution):RecognitionAnalysisResult{
 const draft=result.draft??result,classes=list(draft.classes),relationships=list(draft.relationships??[]),mappings=list(draft.mappings??[]);
 const classIds=new Map<string,string>(),propertyIds=new Map<string,Map<string,string>>();
 for(const c of classes){name(c.id);if(classIds.has(c.id))fail();classIds.set(c.id,id(task.id,'object',c.id));const properties=new Map<string,string>();for(const p of list(c.properties)){name(p.id);if(properties.has(p.id))fail();properties.set(p.id,id(task.id,'property',JSON.stringify([c.id,p.id])));}propertyIds.set(c.id,properties);}
 const candidates:RecognitionAnalysisResult['candidates']=[],questions:string[]=list(draft.notes??[]).map(n=>typeof n==='string'&&n.trim()&&n.length<=4000?n:fail());
 const semantics=draft.semantics??{};if(!semantics||typeof semantics!=='object'||Array.isArray(semantics))fail();
 for(const q of list(semantics.questions??[]))if(typeof q.question==='string'&&q.question.trim())questions.push(q.question.slice(0,4000));
 if(list(semantics.definitions??[]).length)questions.push('引擎语义建议暂未自动转换，请在语义工作区人工核对。');
 const qualityFor=(item:string)=>result.quality?{structureErrors:result.quality.structureErrors??null,dataErrors:result.quality.dataErrors??null,fullDataRows:result.quality.fullDataRows??null,repairRounds:result.quality.repairRounds??null,policyVersion:result.quality.policyVersion??null,unmappedSheets:result.quality.unmappedSheets??[],findings:list(result.quality.findings??[]).filter(f=>f.item===item),identities:list(result.quality.identities??[]).filter(f=>f.classId===item),relationshipCandidates:list(result.quality.relationshipCandidates??[]).filter(f=>f.relationId===item),repairs:list(result.quality.repairs??[]).filter(r=>r.item===item)}:null;
 const evidenceFor=(source:EngineSource,fields:string[]):RecognitionEvidence=>{
  const file=task.files.find(f=>f.id===source.fileId),table=file?.tables.find(t=>t.sheet===source.originalSheet),header=table?.rows.find(r=>r.row===table.headerRow);
  if(!file||!table||!header||!fields.length||fields.some(f=>!table.columns.some(c=>c.name===f)))return fail();
  const positions=fields.map(f=>table.columns.find(c=>c.name===f)!.column),start=Math.min(...positions),end=Math.max(...positions);
  return {fileId:file.id,sha256:file.sha256,location:{kind:'table',sheet:table.sheet,rowStart:header.row,rowEnd:header.row,columnStart:start,columnEnd:end},quote:header.values.slice(start-1,end).join('\t'),kind:'inference',explanation:'根据原始表头及完整数据诊断提出候选；尚待人工核对。'};
 };
 const citedEvidence=(item:any):RecognitionEvidence[]=>list(item.evidence??[]).flatMap(e=>{
  if(!e.sheet){if(e.kind==='source')return fail();return [];}
  const source=sources.find(s=>s.sheet===e.sheet)??fail(),columns=list(e.columns??[]);
  const fields=columns.length?columns:task.files.find(f=>f.id===source.fileId)?.tables.find(t=>t.sheet===source.originalSheet)?.columns.map(c=>c.name)??fail();
  return [evidenceFor(source,fields)];
 });
 for(const c of classes){
  const properties=propertyIds.get(c.id)!,identity=list(c.identity??[]).map(p=>properties.get(p)??fail());
  if(c.parentClassId&&!classIds.has(c.parentClassId))fail();
  const explicit=mappings.filter(m=>m.classId===c.id).map(m=>{
   const source=sources.find(s=>s.sheet===m.sheet);if(!source||!m.bindings||typeof m.bindings!=='object'||Array.isArray(m.bindings))return fail();
   const bindings=Object.entries(m.bindings).map(([p,field])=>({propertyId:properties.get(p)??fail(),sourceField:name(field)}));
   return {fileId:source.fileId,sheet:source.originalSheet,bindings,evidence:evidenceFor(source,bindings.map(b=>b.sourceField))};
  });
  const descendantIds=new Set<string>([c.id]);let size=0;while(size!==descendantIds.size){size=descendantIds.size;for(const child of classes)if(descendantIds.has(child.parentClassId))descendantIds.add(child.id);}
  const citations=citedEvidence(c);
  const derivedEvidence=!explicit.length?mappings.filter(m=>descendantIds.has(m.classId)&&m.classId!==c.id).map(m=>{
   const source=sources.find(s=>s.sheet===m.sheet)??fail();return {...evidenceFor(source,Object.values(m.bindings) as string[]),explanation:'根据子类表头提出上位概念候选；不代表此概念存在直接来源映射。'};
  }):[];
  if(!explicit.length&&!derivedEvidence.length&&!citations.length)throw new DomainError(`概念 ${name(c.name)} 没有可核对来源；继承映射需人工建模。`,422,'ENGINE_UNMAPPED_CLASS');
  const warnings=[...(c.parentClassId?['分类继承尚未接入；未转换为父子组织关系，请人工建模。']:[]),...(!explicit.length?['此上位概念仅由子类来源支持，没有直接映射；不会自动建立文件绑定。']:[])];
  questions.push(...warnings);
  const definition:any={id:classIds.get(c.id),name:name(c.name),key:'eng_'+id(task.id,'object',c.id).slice(7),parentId:'',description:typeof c.description==='string'?c.description:'',identifier:identity.length?list(c.properties).filter(p=>list(c.identity).includes(p.id)).map(p=>p.name).join(' + ')+'（待人工确认）':'业务身份待确认',lifecycle:[],semanticRefs:[],properties:list(c.properties).map(p=>({id:properties.get(p.id),name:name(p.name),key:'p_'+properties.get(p.id)!.slice(7),type:propertyType(p.dataType),origin:'source',required:false,description:String(p.description??'')})),discovery:{version:1,engine:'reverse-ontology',accepted:false,abstract:!!c.abstract,identity,identityStatus:identity.length?'proposed':'unresolved',identityReason:String(c.identityReason??''),parentClassId:c.parentClassId?classIds.get(c.parentClassId):null,grain:c.grain??'',mappings:explicit.map(({evidence,...m})=>m),quality:qualityFor(c.id),warnings}};
  definition.discovery.semantics=list(semantics.definitions??[]).filter(s=>s.target==='class:'+c.id||s.target?.startsWith('property:'+c.id+':')).map(s=>({...s,confirmed:false}));
  candidates.push({id:id(task.id,'candidate',c.id),kind:'object',definition,evidence:[...explicit.map(m=>m.evidence),...citations,...derivedEvidence].slice(0,20),rationale:'完整数据逆向发现建议，需人工确认。',questions:warnings});
 }
 for(const m of mappings)if(!classIds.has(m.classId))fail();
 const relationIds=new Set<string>();
 for(const r of relationships){
  if(relationIds.has(r.id))fail();relationIds.add(name(r.id));const from=classIds.get(r.source),to=classIds.get(r.target);if(!from||!to)fail();
  const joins=list(r.joins??[]).map(j=>({sourceProperty:propertyIds.get(r.source)!.get(j.sourceProperty)??fail(),targetProperty:propertyIds.get(r.target)!.get(j.targetProperty)??fail()}));
  const evidence=[...citedEvidence(r),...candidates.filter(c=>c.definition.id===from||c.definition.id===to).flatMap(c=>c.evidence)].slice(0,20);
  if(r.cardinality!==undefined&&!['1:1','1:N','N:1','N:N','one-to-one','one-to-many','many-to-one','many-to-many'].includes(r.cardinality))fail();
  const cardinalityStatus=r.cardinalityStatus??'legacy',targetSelection=r.targetSelection??'legacy';
  if(!['legacy','proposed','confirmed','unresolved'].includes(cardinalityStatus)||!['legacy','entity','group'].includes(targetSelection))fail();
  const warnings=[...(cardinalityStatus==='unresolved'?['关系基数尚未确定；引擎默认值不作为业务结论。']:[]),...(targetSelection==='group'?['此连接指向目标分组，不代表唯一目标实体，请核对业务含义。']:[])];
  questions.push(...warnings);
  candidates.push({id:id(task.id,'relation-candidate',r.id),kind:'relation',definition:{id:id(task.id,'relation',r.id),key:'eng_'+id(task.id,'relation',r.id).slice(7),name:name(r.name),from:from!,to:to!,cardinality:cardinalityStatus==='unresolved'?'':typeof r.cardinality==='string'?r.cardinality:'',description:String(r.reason??''),discovery:{version:1,engine:'reverse-ontology',accepted:false,joins,cardinalityStatus,cardinalityReason:String(r.cardinalityReason??''),proposedCardinality:r.cardinality??'',targetSelection,warnings,quality:qualityFor(r.id)}},evidence,rationale:'连接由完整数据诊断提出，未确认其业务含义。',questions:warnings});
 }
 if(candidates.length&&result.quality?.reviewNotes){
  const notes=list(result.quality.reviewNotes).map(n=>typeof n==='string'&&n.length<=1000?n:fail());
  (candidates[0].definition.discovery as any).analysisNotes=notes;
  if(notes.length>30)questions.unshift('完整分批分析说明已保留，请展开首个候选的“完整分析说明”查看。');
 }
 return {candidates,questions:[...new Set(questions)].slice(0,50),execution};
}

/** Runs again after human edits; stale property IDs never reach file adoption. */
export function validateDiscovery(candidate:any,task:RecognitionTask,objects:any[]):void{
 const d=candidate.definition,meta=d.discovery;if(meta===undefined)return;
 if(!meta||meta.version!==1||meta.engine!=='reverse-ontology'||meta.accepted!==false)fail();
 if(candidate.kind==='object'){
  const props=new Set(list(d.properties).map(p=>p.id));
  if(d.parentId||!['proposed','unresolved'].includes(meta.identityStatus)||list(meta.identity).some(p=>!props.has(p)))fail();
  if(meta.parentClassId&&!objects.some(o=>o.id===meta.parentClassId))fail();
  for(const m of list(meta.mappings)){
   const table=task.files.find(f=>f.id===m.fileId)?.tables.find(t=>t.sheet===m.sheet)??fail();
   if(!candidate.evidence.some((e:any)=>e.fileId===m.fileId&&e.location.kind==='table'&&e.location.sheet===m.sheet&&e.location.rowStart===table.headerRow&&e.location.rowEnd===table.headerRow))fail();
   const seen=new Set();for(const b of list(m.bindings)){if(!props.has(b.propertyId)||!table.columns.some(c=>c.name===b.sourceField)||seen.has(b.propertyId))fail();seen.add(b.propertyId);}
  }
 }else if(candidate.kind==='relation'){
  const from=objects.find(o=>o.id===d.from),to=objects.find(o=>o.id===d.to);if(!from||!to)fail();
  for(const j of list(meta.joins))if(!from.properties.some((p:any)=>p.id===j.sourceProperty)||!to.properties.some((p:any)=>p.id===j.targetProperty))fail();
 }else fail();
}
