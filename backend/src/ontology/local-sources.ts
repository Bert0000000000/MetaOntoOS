import type {OntologySnapshot,OntologyObject} from '../../../frontend/packages/workbench/src/contracts/ontology.ts';
import type {ObjectCreationDraft} from '../../../frontend/packages/workbench/src/contracts/object-drafts.ts';
import type {LocalFileSource,CapturedLocalSource,LocalSourceResult,LocalOntologyStorage} from '../../../frontend/packages/workbench/src/contracts/ontology-local-sources.ts';
import type {RecognitionAdoptionResult,RecognitionTask,RecognitionAdoptionSelection} from '../../../frontend/packages/workbench/src/contracts/recognition.ts';
import {DomainError} from './domain.ts';

export function captureLocalSources(task:RecognitionTask,adopted:RecognitionAdoptionResult['adopted'],adoptedAt:string,selections?:RecognitionAdoptionSelection[]):CapturedLocalSource[]{
  // A single table may support many candidates. Bound the entire receipt, not each copy.
  let previewCharactersRemaining=250000;
  return adopted.filter(item=>item.kind==='object').map(item=>{
    const candidate=task.candidates.find(candidate=>candidate.id===item.candidateId&&candidate.kind==='object');
    const selection=selections?.find(s=>s.candidateId===item.candidateId);
    const linked=selection?.mode==='link-existing'?selection:undefined;
    const files:LocalFileSource[]=candidate?task.files.flatMap(file=>{
      const evidence=candidate.evidence.filter(e=>e.fileId===file.id&&e.sha256===file.sha256);
      if(!evidence.length)return [];
      const sheets=new Set(linked?linked.sources.filter(s=>s.fileId===file.id).map(s=>s.sheet):evidence.flatMap(e=>e.location.kind==='table'?[e.location.sheet]:[]));
      if(linked&&!sheets.size)return [];
      const blocks=new Set(linked?[]:evidence.flatMap(e=>e.location.kind==='text'?[e.location.blockId]:[]));
      const preview={tables:file.tables.filter(table=>sheets.has(table.sheet)),excerpts:file.blocks.filter(block=>blocks.has(block.id)).map(block=>({label:block.label,text:block.text.slice(0,2000)}))};
      const characters=JSON.stringify(preview).length,saved=characters<=previewCharactersRemaining;if(saved)previewCharactersRemaining-=characters;
      return [{taskId:task.id,fileId:file.id,name:file.name,sha256:file.sha256,size:file.size,format:file.format,entry:task.entry,adoptedAt,available:true,
        ...(linked?{bindingPolicy:'explicit-only' as const}:{}),
        ...(linked&&item.sourceBindings?{reviewedBindings:structuredClone(item.sourceBindings.filter(source=>source.fileId===file.id&&sheets.has(source.sheet)))}:{}),
        ...(file.dataSetId?{dataSetId:file.dataSetId}:{}),
        tableSheets:[...sheets],textBlockIds:[...blocks],tableSelections:task.selections.filter(selection=>selection.fileId===file.id&&sheets.has(selection.sheet)).map(({fileId:_fileId,...selection})=>structuredClone(selection)),previewStatus:saved?'saved' as const:'unavailable' as const,tables:saved?structuredClone(preview.tables):[],excerpts:saved?preview.excerpts:[]}];
    }):[];
    return {objectId:item.id,files};
  });
}

export interface LocalSourceAdoption {result:Pick<RecognitionAdoptionResult,'adopted'|'localSources'>&{snapshot:Pick<OntologySnapshot,'updatedAt'>};task:RecognitionTask|null}
/** Older receipts remain readable: choose the run completed before the immutable adoption. */
function recordedSources({result,task}:LocalSourceAdoption):CapturedLocalSource[]{
  if(result.localSources?.every(source=>source.files.every(file=>file.tableSheets!==undefined&&file.textBlockIds!==undefined)))return result.localSources;
  if(!task)return result.localSources??result.adopted.filter(item=>item.kind==='object').map(item=>({objectId:item.id,files:[]}));
  const run=task.runs.filter(run=>run.status==='succeeded'&&run.result&&run.finishedAt&&Date.parse(run.finishedAt)<=Date.parse(result.snapshot.updatedAt)).sort((a,b)=>Date.parse(b.finishedAt!)-Date.parse(a.finishedAt!))[0];
  // Legacy tasks never froze parsing selections at adoption. The original identity is
  // recoverable, but today's header/range cannot stand in for a historical preview.
  const recovered=captureLocalSources({...task,selections:[],files:task.files.map(({dataSetId:_dataSetId,...file})=>({...file,tables:[],blocks:[]})),candidates:run?.result?.candidates??[]},result.adopted,result.snapshot.updatedAt).map(source=>({...source,files:source.files.map(file=>({...file,tableSelections:undefined,previewStatus:'unavailable' as const}))}));
  if(!result.localSources)return recovered;
  // Earlier bounded receipts could retain identity but omit samples and associations.
  // Recover only association metadata; never replace immutable receipt identity or samples.
  return result.localSources.map(source=>({...source,files:source.files.map(file=>{
    const association=recovered.find(item=>item.objectId===source.objectId)?.files.find(item=>item.taskId===file.taskId&&item.fileId===file.fileId&&item.sha256===file.sha256);
    return association?{...file,tableSheets:file.tableSheets??association.tableSheets,textBlockIds:file.textBlockIds??association.textBlockIds}:file;
  })}));
}
export function localSourceInformation(snapshot:OntologySnapshot,adoptions:LocalSourceAdoption[],drafts:ObjectCreationDraft[],attachments:{taskId:string;fileId:string;sha256:string}[],stored:{objects:OntologyObject[];columns:LocalOntologyStorage['columns']},objectId?:string):LocalSourceResult{
  if(objectId!==undefined&&(typeof objectId!=='string'||!objectId.trim()||objectId.length>200))throw new DomainError('本体标识格式无效。');
  const objects=snapshot.model.working.objects.filter(object=>!objectId||object.id===objectId);
  if(objectId&&!objects.length)throw new DomainError('本体不存在。',404,'NOT_FOUND');
  const sources=adoptions.flatMap(recordedSources);
  return {revision:snapshot.revision,objectId:objectId??null,objects:objects.map(object=>{
    const recognized=sources.filter(source=>source.objectId===object.id),draft=drafts.find(draft=>draft.status==='completed'&&draft.objectId===object.id);
    const persisted=stored.objects.find(row=>row.id===object.id);
    const unique=new Map<string,LocalFileSource>();
    for(const source of recognized)for(const file of source.files){
      // Explicit selections are independent immutable evidence scopes. Never discard another
      // selected sheet/range (or its reviewed bindings) merely because the physical file is shared.
      const scope=file.bindingPolicy==='explicit-only'?[file.bindingPolicy,file.dataSetId,file.sha256,[...(file.tableSheets??[])].sort(),file.tableSelections,file.reviewedBindings]:undefined;
      const key=JSON.stringify([file.taskId,file.fileId,scope]);
      if(!unique.has(key)||file.adoptedAt>unique.get(key)!.adoptedAt)unique.set(key,{...file,available:attachments.some(a=>a.taskId===file.taskId&&a.fileId===file.fileId&&a.sha256===file.sha256)});
    }
    return {objectId:object.id,objectName:object.name,propertyCount:persisted?.properties.length??0,origin:recognized.length?'file':draft?'system':'unknown',...(draft?{createdAt:draft.updatedAt}:{}),files:[...unique.values()],storage:{table:'metaontoos_ontology.objects',objectKey:persisted?.key??object.key,status:persisted?'available':'unavailable',definitionRecords:persisted?1:0,businessRecords:null,columns:stored.columns,fields:persisted?.properties??[]}};
  })};
}
