import {openBoundObjectReader,type BoundObjectReader} from '../ontology/bound-data.ts';
import {storedDataSet} from '../data/file-store.ts';
import {DomainError,type OntologyModel} from '../ontology/domain.ts';
import {fingerprint} from './domain.ts';
import type {OntologyTransaction} from '../ontology/repository.ts';
import type {RuntimeConfig} from '../config.ts';
import type {OntologySnapshot} from '../../../frontend/packages/workbench/src/contracts/ontology.ts';
import type {RecognitionTask,RecognitionAdoptionInput,RecognitionAdoptionResult} from '../../../frontend/packages/workbench/src/contracts/recognition.ts';

/** Private transaction resolution for historical dataset aliases. Never rewrites reviewed model references. */
export async function resolveLinkDataSets(tx:OntologyTransaction,scope:RuntimeConfig,task:RecognitionTask,model:OntologyModel):Promise<Map<string,string>>{
 const sources=(model.sources??[]) as any[];
 const refs=[...task.files.map(f=>({dataSetId:f.dataSetId})),...sources.flatMap(s=>[s.assetRef,...(s.entities??[]).map((e:any)=>e.assetRef)]),...model.working.bindings.map(b=>b.assetRef)];
 const aliases=new Map<string,string>();
 for(const id of new Set(refs.filter(Boolean).map(ref=>ref.dataSetId).filter((id):id is string=>typeof id==='string'))){const dataset=await storedDataSet(tx,scope.workspaceId,id);if(dataset)aliases.set(id,dataset.id);}
 return aliases;
}

/** Entire scan completes before the caller persists a confirmation or model. Caller already owns the authorized AppTx. */
export async function validateLinkedData(tx:OntologyTransaction,scope:RuntimeConfig,task:RecognitionTask,input:RecognitionAdoptionInput,snapshot:OntologySnapshot,adopted:RecognitionAdoptionResult['adopted']):Promise<string|undefined>{
 const selections=input.selections.filter(s=>s.mode==='link-existing');
 if(!selections.length)return;
 const pins:unknown[]=[],readers=new Map<string,BoundObjectReader>();
 for(const objectId of new Set(selections.map(s=>s.targetObjectId))){
  const reader=await openBoundObjectReader(tx,{scope,snapshot,assertActive:()=>{},assertDataRead:async()=>{}},{objectId,mode:'draft'});
  const unavailable=reader.sources.filter(source=>source.status!=='available'||!source.complete||source.missingFields.length);
  if(unavailable.length)throw new DomainError(`对象 ${objectId} 的绑定无法完整校验：${unavailable.map(source=>`${source.sourceName} / ${source.sourceEntity}（${source.bindingIds.join('、')}）：${source.error??(source.missingFields.length?'缺少字段 '+source.missingFields.join('、'):'行集不完整')}`).join('；')}。请先在数据源绑定中核对。`,422,'LINK_SOURCE_UNAVAILABLE');
  readers.set(objectId,reader);
 }
 for(const selected of selections)for(const source of selected.sources){
  const file=task.files.find(f=>f.id===source.fileId)!,prepared=file.tables.find(t=>t.sheet===source.sheet);
  const dataset=file.dataSetId?await storedDataSet(tx,scope.workspaceId,file.dataSetId):undefined,table=dataset?.metadata.tables.find(t=>t.sheet===source.sheet);
  const bindingIds=adopted.find(a=>a.candidateId===selected.candidateId)!.bindingIds!;
  const registered=(snapshot.model.sources as any[]).find(s=>s.assetRef?.dataSetId===dataset?.id&&s.provenance?.some((p:any)=>p.taskId===task.id&&p.fileId===file.id));
  const entity=registered?.entities?.find((e:any)=>e.id===source.sheet);
  const plan=readers.get(selected.targetObjectId)!.sources.find(p=>p.dataSetId===dataset?.id&&p.sourceEntity===source.sheet&&p.bindingIds.some(id=>bindingIds.includes(id)));
  const actualBindings=(snapshot.model.working.bindings as any[]).filter(b=>bindingIds.includes(b.id)&&plan?.bindingIds.includes(b.id));
  const binding=actualBindings[0];
  const range=entity?.assetRef?.range,selection=task.selections.find(s=>s.fileId===source.fileId&&s.sheet===source.sheet);
  if(!dataset||dataset.sha256!==file.sha256||dataset.metadata.scope!=='original'||!table||table.scope!=='original'||!prepared||!binding||!range
   ||table.headerRow!==prepared.headerRow||table.columnStart!==prepared.columnStart||table.columnCount!==prepared.columnCount
   ||prepared.dataRowCount!==undefined&&prepared.dataRowCount!==table.dataRowCount
   ||fingerprint(table.columns.map(c=>[c.column,c.name]))!==fingerprint(prepared.columns.map(c=>[c.column,c.name]))
   ||selection&&(selection.headerRow!==table.headerRow||selection.columnStart!==undefined&&selection.columnStart!==table.columnStart||selection.columnEnd!==undefined&&selection.columnEnd!==table.columnStart+table.columnCount-1||range.rowStart<selection.rowStart||range.rowEnd>selection.rowEnd))
   throw new DomainError('文件、已登记来源与完整持久化范围不一致，请重新准备并登记来源。',422,'LINK_SOURCE_CHANGED');
  const actualRefs=actualBindings.map(b=>{
   const s=(snapshot.model.sources as any[]).find(s=>s.id===b.sourceId),e=s?.entities?.find((e:any)=>e.id===b.sourceEntity);
   for(const ref of [s?.assetRef,e?.assetRef,b.assetRef].filter(Boolean)){
    const actualRange=ref.range??ref;
    if(Object.entries(range).some(([key,value])=>actualRange[key]!==undefined&&actualRange[key]!==''&&actualRange[key]!==value))throw new DomainError('复用绑定与本次审核的精确文件范围不同，请重新审核绑定。',422,'LINK_SOURCE_CHANGED');
   }
   return {binding:b,sourceRef:s?.assetRef,entityRef:e?.assetRef};
  });
  const receipt=adopted.find(a=>a.candidateId===selected.candidateId)!;
  (receipt.sourceBindings??=[]).push({fileId:file.id,sheet:source.sheet,dataSetId:dataset.id,sha256:dataset.sha256,range:structuredClone(range),bindings:actualBindings.map(({id,sourceId,sourceEntity,sourceKey,mappings})=>({id,sourceId,sourceEntity,sourceKey,mappings:structuredClone(mappings)}))});
  pins.push({candidate:task.candidates.find(c=>c.id===selected.candidateId),fileId:file.id,sha256:dataset.sha256,dataSetId:dataset.id,table:{sheet:table.sheet,headerRow:table.headerRow,columnStart:table.columnStart,columnCount:table.columnCount,columns:table.columns,dataRowCount:table.dataRowCount},range,selection,actualRefs,sourceRef:registered.assetRef,entityRef:entity.assetRef});
 }
 for(const objectId of new Set(selections.map(s=>s.targetObjectId))){
  const relevant=new Set(adopted.filter(a=>a.mode==='link-existing'&&a.id===objectId).flatMap(a=>a.bindingIds??[]));
  const object=snapshot.model.working.objects.find(o=>o.id===objectId)!;
  const reader=readers.get(objectId)!;
  const result=await reader.scan({maxRows:1_000_000},async rows=>{
   for(const row of rows){
    if(!row.provenance.bindingIds.some(id=>relevant.has(id)))continue;
    if(row.identityStatus==='missing')throw new DomainError('来源标识存在空值，请核对完整文件。',422,'LINK_IDENTITY_INVALID');
    for(const property of object.properties.filter(p=>p.origin==='source')){
     const raw=row.rawValues[property.id];
     if(property.required&&(raw===undefined||!raw.trim()))throw new DomainError(`必填来源属性 ${property.name} 存在空值。`,422,'LINK_REQUIRED_VALUE');
     if(raw!==undefined&&!['string','number','boolean'].includes(property.type))throw new DomainError('此属性类型暂不支持文件关联转换，请先审核模型差异。',422,'LINK_TYPE_UNSUPPORTED');
    }
   }
  });
  if(result.duplicateRecordIds.length||result.missingIdentityRows)throw new DomainError('来源标识有重复或缺失，请核对最终对象的数据身份。',422,'LINK_IDENTITY_INVALID');
 }
 return fingerprint(pins);
}
