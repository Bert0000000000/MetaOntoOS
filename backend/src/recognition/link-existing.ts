import {createHash} from 'node:crypto';
import {DomainError,type OntologyModel} from '../ontology/domain.ts';
import {validRecognitionDecision} from '../../../frontend/packages/workbench/src/contracts/recognition-draft.ts';
import type {RecognitionTask,RecognitionCandidate,RecognitionAdoptionSelection} from '../../../frontend/packages/workbench/src/contracts/recognition.ts';

const fail=(message:string,code='LINK_INVALID'):never=>{throw new DomainError(message,422,code);};
const signature=(b:any)=>JSON.stringify([b.sourceKey,b.mappings.map((m:any)=>[m.propertyId,m.sourceField]).sort()]);
/** A separate binding plan: neither the candidate nor the target definition is edited. */
export function linkExisting(model:OntologyModel,task:RecognitionTask,candidate:RecognitionCandidate,selection:Extract<RecognitionAdoptionSelection,{mode:'link-existing'}>,aliases:ReadonlyMap<string,string>=new Map()):string[]{
 const canonical=(id:string)=>aliases.get(id)??id;
 const {candidateId:_id,...decision}=selection;
 if(!validRecognitionDecision(decision)||candidate.kind!=='object')fail('关联已有对象的选择格式无效。');
 const target=model.working.objects.find(o=>o.id===selection.targetObjectId);
 if(!target)fail('目标对象已不存在，请重新读取模型并选择目标。');
 if(!selection.sources.length)fail('请明确选择文件、工作表和字段映射。');
 const bindings=model.working.bindings??(model.working.bindings=[]),ids:string[]=[];
 const sources=(model.sources??[]) as any[],discovery=candidate.definition.discovery as any;
 const seenSources=new Set<string>();
 for(const selected of selection.sources){
  if(!selected.mappings.length||!selected.sourceKey.trim())fail('请选择来源标识和字段映射。');
  const file=task.files.find(f=>f.id===selected.fileId&&f.status==='parsed'),table=file?.tables.find(t=>t.sheet===selected.sheet);
  if(!file||!table||!file.dataSetId)fail('来源不属于当前任务已保存的工作表。');
  const registered=sources.filter(s=>s.mode==='file'&&s.assetRef?.sha256===file!.sha256&&s.provenance?.some((p:any)=>p.taskId===task.id&&p.fileId===file!.id));
  // Re-preparing a task retains its file ID/SHA but changes its canonical range.
  const source=registered.find(s=>canonical(s.assetRef.dataSetId)===canonical(file!.dataSetId!))??(registered.length===1?registered[0]:undefined),entity=source?.entities?.find((e:any)=>e.id===selected.sheet);
  if(!source||!entity?.assetRef)fail('请先到数据中心打开此任务，登记为本体来源，再重新读取任务与模型。','SOURCE_REGISTRATION_REQUIRED');
  if(source.status!=='available'||entity.assetRef.sha256!==file!.sha256||entity.assetRef.dataSetId!==source.assetRef.dataSetId||entity.assetRef.sheet!==selected.sheet)fail('已登记来源身份或状态发生变化，请重新核对。');
  const sourceIdentity=JSON.stringify([source.assetRef.dataSetId,selected.sheet]);
  if(seenSources.has(sourceIdentity))fail('同一文件工作表不能重复映射。');seenSources.add(sourceIdentity);
  const fields=table!.columns.map(c=>c.name),hasField=(field:string)=>fields.filter(f=>f===field).length===1&&entity.fields.includes(field);
  if(!hasField(selected.sourceKey))fail('来源标识字段不存在或不唯一。');
  if(!candidate.evidence.some(e=>e.fileId===file!.id&&e.sha256===file!.sha256&&e.location.kind==='table'&&e.location.sheet===selected.sheet))fail('所选工作表没有此候选的原始来源依据。');
  const original=discovery?.mappings?.filter((m:any)=>m.fileId===file!.id&&m.sheet===selected.sheet).flatMap((m:any)=>m.bindings);
  const seenTargets=new Set<string>(),seenCandidates=new Set<string>();
  const mappings=selected.mappings.map(m=>{
   const proposed=candidate.kind==='object'?candidate.definition.properties.find(p=>p.id===m.candidatePropertyId):undefined;
   const property=target!.properties.find(p=>p.id===m.targetPropertyId);
   if(!proposed||!property||property.origin!=='source')fail('只能映射目标对象现有的来源属性；平台维护与派生属性保持原值。');
   if(proposed!.type!==property!.type)fail('候选与目标属性类型不同；请先在本体编辑器明确处理模型差异，再重新审核。','LINK_TYPE_MISMATCH');
   if(!['string','number','boolean'].includes(property!.type))fail('此属性类型暂不支持文件关联转换，请先审核模型差异。','LINK_TYPE_UNSUPPORTED');
   if(!hasField(m.sourceField)||original&&!original.some((b:any)=>b.propertyId===m.candidatePropertyId&&b.sourceField===m.sourceField))fail('字段映射与候选原始发现来源不一致。','ENGINE_RESULT_INVALID');
   if(seenTargets.has(m.targetPropertyId)||seenCandidates.has(m.candidatePropertyId))fail('属性映射不能重复或冲突。');
   seenTargets.add(m.targetPropertyId);seenCandidates.add(m.candidatePropertyId);
   return {propertyId:m.targetPropertyId,sourceField:m.sourceField};
  });
  if(target!.properties.some(p=>p.origin==='source'&&p.required&&!seenTargets.has(p.id)))fail('目标必填来源属性缺少映射；请补全映射，或先在本体编辑器审核模型差异。','LINK_REQUIRED_MAPPING');
  if(!mappings.some(m=>m.sourceField===selected.sourceKey))fail('来源标识必须映射到已审核的来源属性。');
  const hash=createHash('sha256').update(JSON.stringify([target!.id,source.id,selected.sheet])).digest('hex').slice(0,24);
  const proposed={id:'binding-file-'+hash,key:'file_'+hash,name:`文件来源：${file!.name} / ${selected.sheet}`,objectId:target!.id,sourceId:source.id,sourceEntity:selected.sheet,sourceKey:selected.sourceKey,mappings,mappingStatus:'mapped',assetRef:{...structuredClone(entity.assetRef),taskId:task.id,fileId:file!.id}};
  const prior=bindings.filter((b:any)=>{
   const s=sources.find(s=>s.id===b.sourceId),e=s?.entities?.find((e:any)=>e.id===b.sourceEntity);
   return b.objectId===target!.id&&b.sourceEntity===selected.sheet&&(b.sourceId===source.id||[b.assetRef,e?.assetRef,s?.assetRef].some(ref=>ref?.dataSetId&&canonical(ref.dataSetId)===canonical(source.assetRef.dataSetId)));
  });
  if(prior.some(b=>signature(b)!==signature(proposed)))fail('此对象对同一来源已有不同映射，请先在数据源绑定中明确审核冲突。','LINK_BINDING_CONFLICT');
  if(prior.length)ids.push(...prior.map(b=>String(b.id)));
  else{bindings.push(proposed);ids.push(proposed.id);}
 }
 return [...new Set(ids)];
}
