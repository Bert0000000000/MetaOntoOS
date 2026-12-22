import type {Command, ModelDefinition} from './contracts.ts';
import {INTERNAL_DRAFT_PREFIX} from '../ontology/write-model-channel.ts';
import {canonicalDigest} from './validation.ts';
import {isCanonicalTypeModel} from './model-identity.ts';

export type PublicModelWriteRejection={code:string};

const record=(value:unknown):value is Record<string,unknown>=>value!==null&&typeof value==='object'&&!Array.isArray(value);
/**
 * The one public write an account may perform on an internal auto-* draft is consuming it after a
 * successful publish: mark `sections.internalDraft` as promoted without changing any content.
 * This keeps the legitimate post-publish mark working while editing/publishing auto-* stays closed.
 */
export function publicInternalPromotionMark(prior:ModelDefinition|undefined,next:ModelDefinition):boolean {
 if(!prior||!next||prior.modelId!==next.modelId||prior.version!==next.version)return false;
 const marker=record(next.sections)?next.sections.internalDraft:undefined;
 if(!record(marker)||marker.status!=='promoted'||typeof marker.promotedVersion!=='string'||!marker.promotedVersion||typeof marker.promotedAt!=='string'||Number.isNaN(Date.parse(marker.promotedAt)))return false;
 const content=(definition:ModelDefinition):ModelDefinition=>{
  const copy=structuredClone(definition);
  if(record(copy.sections)){
   const sections={...copy.sections};
   delete sections.internalDraft;
   if(Object.keys(sections).length)copy.sections=sections;
   else delete copy.sections;
  }
  return copy;
 };
 try{return canonicalDigest(content(prior))===canonicalDigest(content(next));}catch{return false;}
}

/**
 * Rules for the public account command path only. Trusted internal writers (recognition adoption
 * and data registration) own the `auto-*` draft channel and write through OntologyKernelService
 * directly, so they keep creating reserved working copies; an account can never create, publish
 * or activate one through PlatformKernelService.
 *
 * A canonical type model is a single object type named after its model id. Once a model has that
 * identity, an ordinary save must not delete/replace its sole type with an `object-*` placeholder,
 * turn it into a multi-object definition, or rename it. Ontology containers (`ontology-*`) are a
 * distinct identity: they are never canonical type models, so a one-object container draft may be
 * expanded into several member object types before it is saved again and published.
 */
export function publicModelWriteRejection(input:Pick<Command,'kind'|'payload'>,prior?:ModelDefinition):PublicModelWriteRejection|null {
 if(input.kind!=='saveModel'&&input.kind!=='publishModel'&&input.kind!=='activateModel')return null;
 const payload=input.payload as {modelId?:unknown;version?:unknown}|undefined;
 const version=typeof payload?.version==='string'?payload.version:'';
 if(version.startsWith(INTERNAL_DRAFT_PREFIX)){
  if(input.kind==='saveModel'&&prior&&publicInternalPromotionMark(prior,input.payload as ModelDefinition))return null;
  return {code:'RESERVED_INTERNAL_VERSION'};
 }
 if(!prior)return null;
 if(input.kind==='saveModel'){
  const next=input.payload as ModelDefinition;
  if(Array.isArray(prior.objectTypes)&&isCanonicalTypeModel(prior)&&!(Array.isArray(next.objectTypes)&&isCanonicalTypeModel(next)))return {code:'TYPE_MODEL_IDENTITY_LOCKED'};
 }
 // Publication itself does not reject legacy single-object workspaces (their model id need not be
 // an object type id). Canonical type lineage is protected at save time above, so a canonical
 // draft cannot be rewritten into a foreign object shape before reaching this point.
 return null;
}
