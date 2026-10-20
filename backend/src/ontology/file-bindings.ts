import {createHash} from 'node:crypto';
import type {OntologyModel} from './domain.ts';
import type {CapturedLocalSource,LocalFileSource} from '../../../frontend/packages/workbench/src/contracts/ontology-local-sources.ts';
import {sourceDataSetId} from '../data/file-store.ts';
import {DomainError} from './domain.ts';

const clean=(value:unknown)=>String(value??'').trim().replace(/\s+/g,' ');
const normalized=(value:unknown)=>clean(value).replace(/\s+/g,'').toLowerCase();
const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const fileSourceId=(dataSetId:string)=>`file-${dataSetId.slice(0,24)}`;
const sourceId=(file:LocalFileSource)=>fileSourceId(sourceDataSetId(file));

export interface RegisteredFileMetadata {
 taskId:string;fileId:string;name:string;dataSetId:string;sha256:string;registeredAt:string;
 tables:{sheet:string;fields:string[];range:{sheet:string;headerRow:number;rowStart:number;rowEnd:number;columnStart:number;columnEnd:number}}[];
}
/** Metadata only. Existing names, fields, logical status and extensions remain reviewed definitions. */
export function ensureRegisteredFileSources(model:OntologyModel,files:RegisteredFileMetadata[]):OntologyModel {
 const next=structuredClone(model),sources:any[]=Array.isArray(next.sources)?next.sources:[];
 for(const file of files){
  if(!file.tables.length)continue;
  const id=fileSourceId(file.dataSetId),ref={provider:'local-file',taskId:file.taskId,fileId:file.fileId,dataSetId:file.dataSetId,sha256:file.sha256,adoptedAt:file.registeredAt};
  let source=sources.find(s=>s.id===id);
  if(source&&(source.mode!=='file'||source.assetRef?.dataSetId!==file.dataSetId||source.assetRef?.sha256!==file.sha256))throw new DomainError('已登记来源身份不一致，请核对现有来源。',409,'SOURCE_IDENTITY_CONFLICT');
  if(!source){source={id,name:`文件：${file.name}`,mode:'file',status:'available',assetRef:{...ref,sheet:''},entities:[],updatedAt:file.registeredAt};sources.push(source);}
  const provenance=Array.isArray(source.provenance)?source.provenance:[];
  if(!provenance.some((p:any)=>p.taskId===file.taskId&&p.fileId===file.fileId))source.provenance=[...provenance,{taskId:file.taskId,fileId:file.fileId}];
  for(const table of file.tables){
   let entity=source.entities.find((e:any)=>e.id===table.sheet);
   if(!entity){entity={id:table.sheet,name:table.sheet,fields:[...table.fields],records:[],keyField:table.fields[0]??'',assetRef:{...ref,sheet:table.sheet,range:table.range}};source.entities.push(entity);}
   else{
    if(entity.assetRef&&(entity.assetRef.dataSetId!==file.dataSetId||entity.assetRef.sha256!==file.sha256||entity.assetRef.sheet!==table.sheet))throw new DomainError('已登记实体来源身份不一致。',409,'SOURCE_IDENTITY_CONFLICT');
    entity.fields=[...new Set([...(entity.fields??[]),...table.fields])];
    if(!entity.assetRef)entity.assetRef={...ref,sheet:table.sheet,range:table.range};
   }
  }
 }
 if(files.some(file=>file.tables.length))next.sources=sources;
 return next;
}

function columns(table:any,exact=false){
 return (table.columns??[]).map((column:any,index:number)=>({name:(exact?String(column.name??''):clean(column.name))||`column-${index+1}`,field:''}))
  .map((column:any)=>({...column,field:column.name}))
  .filter((column:any,_index:number,all:any[])=>all.findIndex(other=>other.field===column.field)===_index);
}

function assetRef(file:LocalFileSource,sheet:string){
 return {provider:'local-file',taskId:file.taskId,fileId:file.fileId,dataSetId:sourceDataSetId(file),sha256:file.sha256,sheet,adoptedAt:file.adoptedAt};
}

/**
 * File adoption creates a first-class file source and an object binding.
 * The binding carries a provider reference so a future data-center source can
 * replace local-file without changing the object or publication model.
 */
export function ensureFileBindings(model:OntologyModel,captured:CapturedLocalSource[]):OntologyModel{
 const next=structuredClone(model);
 const sources:any[]=Array.isArray(next.sources)?next.sources:[];
 const bindings:any[]=Array.isArray(next.working.bindings)?next.working.bindings:[];
 let changed=false;
 for(const source of captured){
  const object=next.working.objects.find(item=>item.id===source.objectId);
  if(!object||!Array.isArray(source.files)||!source.files.length)continue;
  for(const file of source.files){
   if(file.bindingPolicy==='explicit-only'){
    if(file.reviewedBindings){
     if((file.tableSheets??[]).some(sheet=>!file.reviewedBindings!.some(scope=>scope.sheet===sheet))||file.reviewedBindings.some(scope=>scope.bindings.some(reviewed=>!bindings.some(binding=>binding.objectId===object.id&&binding.id===reviewed.id&&binding.sourceId===reviewed.sourceId&&binding.sourceEntity===reviewed.sourceEntity&&binding.sourceKey===reviewed.sourceKey&&JSON.stringify((binding.mappings??[]).map((m:any)=>[m.propertyId,m.sourceField]).sort())===JSON.stringify(reviewed.mappings.map(m=>[m.propertyId,m.sourceField]).sort())))))throw new DomainError('显式关联的绑定已缺失或改变；请重新审核目标和字段映射，不能按名称自动修复。',422,'EXPLICIT_BINDING_REVIEW_REQUIRED');
     continue;
    }
    if((file.tableSheets??[]).some(sheet=>!bindings.some(binding=>binding.objectId===object.id&&binding.sourceId===sourceId(file)&&binding.sourceEntity===sheet)))throw new DomainError('显式关联的绑定已缺失；请重新审核目标和字段映射，不能按名称自动修复。',422,'EXPLICIT_BINDING_REVIEW_REQUIRED');
    continue;
   }
   const tables=(file.tables??[]).filter(table=>table&&Array.isArray(table.columns)&&table.columns.length);
   if(!tables.length)continue;
   const id=sourceId(file);
   let fileSource=sources.find((item:any)=>item.id===id);
   // Source availability is about the stored original/data, not the bounded preview receipt.
   const status=file.available?'available':'unavailable';
   if(!fileSource){
    fileSource={id,name:`文件：${file.name}`,mode:'file',status,assetRef:assetRef(file,''),entities:[],updatedAt:file.adoptedAt};
    sources.push(fileSource);changed=true;
   }else if(fileSource.status!==status){
    fileSource.status=status;fileSource.updatedAt=file.adoptedAt;changed=true;
   }
   for(const table of tables){
    const discovery=object.discovery as any;
    const exact=discovery?.engine==='reverse-ontology';
    const sheet=exact?String(table.sheet):clean(table.sheet);if(!sheet)continue;
    const fields=columns(table,exact);if(!fields.length)continue;
    let entity=fileSource.entities.find((item:any)=>item.id===sheet);
    if(!entity){
     entity={id:sheet,name:sheet,fields:fields.map((field:any)=>field.field),records:[],keyField:fields[0].field,assetRef:assetRef(file,sheet)};
     fileSource.entities.push(entity);changed=true;
    }
    const properties=Array.isArray(object.properties)?object.properties:[];
    const explicit=discovery?.engine==='reverse-ontology'?discovery.mappings.filter((m:any)=>m.fileId===file.fileId&&m.sheet===table.sheet):undefined;
    if(explicit&&!explicit.length)continue;
    const mappings:{propertyId:string;sourceField:string}[]=[];
    const used=new Set<string>();
    for(const property of explicit?[]:properties){
     const field=fields.find((item:any)=>normalized(item.name)===normalized(property.name)||normalized(item.name)===normalized(property.key))?.field;
     if(field&&!used.has(field)){mappings.push({propertyId:property.id,sourceField:field});used.add(field);}
    }
    if(explicit)for(const mapping of explicit.flatMap((m:any)=>m.bindings)){
     if(properties.some(p=>p.id===mapping.propertyId)&&fields.some((f:any)=>f.field===mapping.sourceField))mappings.push({...mapping});
    }
    const identity=discovery?.identity??[];
    const sourceKey=explicit?(identity.length===1?mappings.find(m=>m.propertyId===identity[0])?.sourceField??'':''):(mappings[0]?.sourceField||fields[0].field);
    // The platform's formal binding contract requires a real single source key.
    // Keep unsupported identity/mapping proposals on discovery and captured local
    // sources; do not create an invalid binding or replace it with a guessed key.
    if(explicit&&!sourceKey)continue;
    const bindingId=`binding-file-${hash([object.id,id,sheet]).slice(0,24)}`;
    const reference=assetRef(file,sheet);
    let binding=bindings.find((item:any)=>item.id===bindingId||(item.objectId===object.id&&item.sourceId===id&&item.sourceEntity===sheet));
    if(!binding){
     binding={id:bindingId,objectId:object.id,name:`文件来源：${file.name} / ${sheet}`,key:`file_${hash([object.id,id,sheet]).slice(0,24)}`,sourceId:id,sourceEntity:sheet,sourceKey,mappings,mappingStatus:mappings.length&&(!explicit||sourceKey)?'mapped':'unmapped',...(explicit?{identityStatus:sourceKey?'proposed':'unresolved',identityPropertyIds:identity}:{}),assetRef:reference};
     bindings.push(binding);changed=true;
    }
    // Existing mappings and source identity are reviewed model definitions.
    // Repair may create a missing binding, but must never re-infer these values.
   }
  }
 }
 if(changed){next.sources=sources;next.working.bindings=bindings;}
 return next;
}
