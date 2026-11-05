import type {OntologyModel,OntologyObjectReleaseSnapshot,OntologyRelease} from '../contracts/ontology.ts';
import {definitionCollections} from '../contracts/ontology-modeling.ts';
import {formalReleases,isRecord,modelDiff,normalizeOntologyModel,records} from './modeling-helpers.ts';

/** A reference to a durable semantic draft, never a separately published version. */
export const DRAFT_SEMANTIC_VERSION='__draft__';
export const publicationVersionPattern='(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)(\\.(0|[1-9][0-9]*))?';
export const validPublicationVersion=(value:unknown):value is string=>typeof value==='string'&&value.length<=32&&value===value.trim()&&new RegExp(`^(?:${publicationVersionPattern})$`).test(value);
/** Keep immutable legacy codes readable without adding a second v prefix. */
export const publicationVersionLabel=(version:string)=>/^[vV]/.test(version)?version:`v${version}`;
export interface SemanticPin {semanticId:string;version:string}
export const objectSemanticVersion=(objectId:string,version:string)=>`ontology:${encodeURIComponent(objectId)}:${encodeURIComponent(version)}`;
export const formalObjectReleases=(model:OntologyModel,objectId?:string)=>formalReleases(model).filter(release=>typeof release.objectId==='string'&&!!release.objectId&&(objectId===undefined||release.objectId===objectId));

export function resolveSemanticDefinition(model:OntologyModel,id:string,version:string):Record<string,unknown>|undefined{
  const item=model.semantics.items.find(semantic=>semantic.id===id);
  const value=version===DRAFT_SEMANTIC_VERSION?item?.draft:item?.versions.find(fixed=>fixed.version===version)?.snapshot;
  return isRecord(value)?structuredClone(value):undefined;
}
export function semanticReferenceLabel(model:OntologyModel,id:string,version:string):string{
  const value=resolveSemanticDefinition(model,id,version),name=String(value?.name||id);
  if(version===DRAFT_SEMANTIC_VERSION)return `${name} · 草稿（随本体发布）`;
  const fixed=model.semantics.items.find(semantic=>semantic.id===id)?.versions.find(item=>item.version===version);
  if(fixed?.objectId&&fixed.objectVersion){
    const owner=model.working.objects.find(object=>object.id===fixed.objectId)?.name||formalObjectReleases(model,fixed.objectId).at(-1)?.objectName||fixed.objectId;
    return `${name} · ${owner} v${fixed.objectVersion}`;
  }
  return `${name} · 历史固定 v${version}`;
}
/** Accept both object/property pins and metric input pins, including extension rows. */
export function semanticPinsOf(value:unknown):SemanticPin[]{
  const result=new Map<string,SemanticPin>();
  function visit(input:unknown){
    if(Array.isArray(input)){input.forEach(visit);return;}
    if(!isRecord(input))return;
    for(const field of ['semanticId','unitSemanticId','enumSemanticId']){
      const id=input[field],versions=[input[`${field}Version`],...(field==='semanticId'?[input.version]:[])];
      for(const version of versions)if(typeof id==='string'&&id&&typeof version==='string'&&version)result.set(JSON.stringify([id,version]),{semanticId:id,version});
    }
    Object.values(input).forEach(visit);
  }
  visit(value);return [...result.values()];
}
/** Extract one object's draft. Referenced objects contribute labels, never their definitions. */
export function objectDraftSnapshot(model:OntologyModel,objectId:string):OntologyObjectReleaseSnapshot|null{
  model=normalizeOntologyModel(model);
  const owner=model.working.objects.find(object=>object.id===objectId);if(!owner)return null;
  const selected:Record<string,unknown>={objects:[structuredClone(owner)]};
  for(const key of definitionCollections)if(key!=='objects'){
    const collection=model.working[key];
    if(!Array.isArray(collection))continue;
    selected[key]=structuredClone(collection.filter(item=>key==='relations'?item.from===objectId:item.objectId===objectId));
  }
  const external=new Set<string>();
  function references(value:unknown){
    if(Array.isArray(value)){value.forEach(references);return;}
    if(!isRecord(value))return;
    for(const field of ['objectId','parentId','from','to','referenceObjectId','targetObjectId'])if(typeof value[field]==='string'&&value[field]&&value[field]!==objectId)external.add(value[field]);
    Object.values(value).forEach(references);
  }
  references(selected);
  selected.references=[...external].sort().map(id=>{const object=model.working.objects.find(item=>item.id===id);return {id,name:object?.name||id,key:object?.key||id};});
  const sourceIds=new Set(records((selected as Record<string,unknown>).bindings).map(binding=>binding.sourceId).filter(value=>typeof value==='string'));
  selected.sources=records((model as Record<string,unknown>).sources).filter(source=>typeof source.id==='string'&&sourceIds.has(source.id)).map(source=>structuredClone(source));
  const queue=semanticPinsOf(selected),seen=new Set<string>(),used=new Map<string,{draft:boolean;versions:Set<string>}>();
  for(let index=0;index<queue.length;index++){
    const pin=queue[index]!,key=JSON.stringify([pin.semanticId,pin.version]);if(seen.has(key))continue;seen.add(key);
    let entry=used.get(pin.semanticId);if(!entry){entry={draft:false,versions:new Set()};used.set(pin.semanticId,entry);}
    if(pin.version===DRAFT_SEMANTIC_VERSION)entry.draft=true;else entry.versions.add(pin.version);
    const definition=resolveSemanticDefinition(model,pin.semanticId,pin.version);if(definition)queue.push(...semanticPinsOf(definition));
  }
  selected.semantics={items:[...used].sort(([a],[b])=>a.localeCompare(b)).map(([id,used])=>{
    const item=model.semantics.items.find(semantic=>semantic.id===id);
    return {id,deprecated:item?.deprecated===true,versions:structuredClone((item?.versions||[]).filter(version=>used.versions.has(version.version)).sort((a,b)=>a.version.localeCompare(b.version))),...(used.draft?{draft:structuredClone(item?.draft??null)}:{})};
  })};
  return selected as OntologyObjectReleaseSnapshot;
}
/** Validate a trusted owned projection without importing another object's draft. */
export function objectSnapshotValidationModel(model:OntologyModel,snapshot:OntologyObjectReleaseSnapshot):OntologyModel{
  const working=Object.fromEntries(definitionCollections.map(key=>[key,structuredClone(snapshot[key])])) as OntologyModel['working'];
  working.objects.push(...snapshot.references.map(reference=>({...reference,parentId:'',description:'',identifier:'id',lifecycle:[],semanticRefs:[],properties:[]})));
  return {...structuredClone(model),working,semantics:structuredClone(snapshot.semantics),sources:structuredClone((snapshot.sources??(model as Record<string,unknown>).sources??[]) as Record<string,unknown>[]),releases:[]};
}
export type ObjectPublicationStatus='draft'|'published'|'modified'|'pending-deletion'|'deleted';
export interface ObjectPublicationState {status:ObjectPublicationStatus;version:string|null;release:OntologyRelease|null;hasUnpublishedChanges:boolean}
export function objectPublicationState(model:OntologyModel,objectId:string):ObjectPublicationState{
  const release=formalObjectReleases(model,objectId).at(-1)||null,current=objectDraftSnapshot(model,objectId);
  const state=(status:ObjectPublicationStatus,hasUnpublishedChanges:boolean):ObjectPublicationState=>({status,version:release?.version??null,release,hasUnpublishedChanges});
  if(!current)return release?state(release.deleted?'deleted':'pending-deletion',!release.deleted):state('draft',false);
  if(!release||release.deleted)return state('draft',true);
  return modelDiff(release.snapshot,current).length?state('modified',true):state('published',false);
}
