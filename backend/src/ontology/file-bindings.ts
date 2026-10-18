import {createHash} from 'node:crypto';
import type {OntologyModel} from './domain.ts';
import type {CapturedLocalSource,LocalFileSource} from '../../../frontend/packages/workbench/src/contracts/ontology-local-sources.ts';
import {sourceDataSetId} from '../recognition/data-store.ts';

const clean=(value:unknown)=>String(value??'').trim().replace(/\s+/g,' ');
const normalized=(value:unknown)=>clean(value).replace(/\s+/g,'').toLowerCase();
const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const sourceId=(file:LocalFileSource)=>`file-${sourceDataSetId(file).slice(0,24)}`;

function columns(table:any){
 return (table.columns??[]).map((column:any,index:number)=>({name:clean(column.name)||`column-${index+1}`,field:''}))
  .map((column:any)=>({...column,field:column.name}))
  .filter((column:any,_index:number,all:any[])=>all.findIndex(other=>other.field===column.field)===_index);
}

function assetRef(file:LocalFileSource,sheet:string){
 return {provider:'local-file',taskId:file.taskId,fileId:file.fileId,dataSetId:sourceDataSetId(file),sha256:file.sha256,sheet,adoptedAt:file.adoptedAt};
}

function mergeMappings(binding:any,mappings:{propertyId:string;sourceField:string}[]):{propertyId:string;sourceField:string}[]{
 const existing=new Map<string,{propertyId:string;sourceField:string}>((Array.isArray(binding.mappings)?binding.mappings:[]).map((mapping:{propertyId:string;sourceField:string})=>[mapping.propertyId,mapping]));
 for(const mapping of mappings)existing.set(mapping.propertyId,mapping);
 return [...existing.values()];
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
    const sheet=clean(table.sheet);if(!sheet)continue;
    const fields=columns(table);if(!fields.length)continue;
    let entity=fileSource.entities.find((item:any)=>item.id===sheet);
    if(!entity){
     entity={id:sheet,name:sheet,fields:fields.map((field:any)=>field.field),records:[],keyField:fields[0].field,assetRef:assetRef(file,sheet)};
     fileSource.entities.push(entity);changed=true;
    }
    const properties=Array.isArray(object.properties)?object.properties:[];
    const mappings:{propertyId:string;sourceField:string}[]=[];
    const used=new Set<string>();
    for(const property of properties){
     const field=fields.find((item:any)=>normalized(item.name)===normalized(property.name)||normalized(item.name)===normalized(property.key))?.field;
     if(field&&!used.has(field)){mappings.push({propertyId:property.id,sourceField:field});used.add(field);}
    }
    const sourceKey=mappings[0]?.sourceField||fields[0].field;
    const bindingId=`binding-file-${hash([object.id,id,sheet]).slice(0,24)}`;
    const reference=assetRef(file,sheet);
    let binding=bindings.find((item:any)=>item.id===bindingId||(item.objectId===object.id&&item.sourceId===id&&item.sourceEntity===sheet));
    if(!binding){
     binding={id:bindingId,objectId:object.id,name:`文件来源：${file.name} / ${sheet}`,key:`file_${hash([object.id,id,sheet]).slice(0,24)}`,sourceId:id,sourceEntity:sheet,sourceKey,mappings,mappingStatus:mappings.length?'mapped':'unmapped',assetRef:reference};
     bindings.push(binding);changed=true;
    }else{
     const merged=mergeMappings(binding,mappings);
     if(JSON.stringify(merged)!==JSON.stringify(binding.mappings)){binding.mappings=merged;changed=true;}
     const mappingStatus=merged.length?'mapped':'unmapped';
     if(binding.mappingStatus!==mappingStatus){binding.mappingStatus=mappingStatus;changed=true;}
     if(binding.sourceKey!==sourceKey){binding.sourceKey=sourceKey;changed=true;}
     if(JSON.stringify(binding.assetRef)!==JSON.stringify(reference)){binding.assetRef=reference;changed=true;}
    }
   }
  }
 }
 if(changed){next.sources=sources;next.working.bindings=bindings;}
 return next;
}
