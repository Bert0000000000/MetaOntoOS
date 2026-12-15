import type {Command, ModelDefinition} from './contracts.ts';
import {INTERNAL_DRAFT_PREFIX} from '../ontology/write-model-channel.ts';

export type PublicModelWriteRejection={code:string};

const canonicalTypeModel=(definition:ModelDefinition):boolean=>
 Array.isArray(definition.objectTypes)&&definition.objectTypes.length===1&&definition.objectTypes[0]?.id===definition.modelId;

/**
 * Rules for the public account command path only. Trusted internal writers (recognition adoption
 * and data registration) own the `auto-*` draft channel and write through OntologyKernelService
 * directly, so they keep creating reserved working copies; an account can never create, publish
 * or activate one through PlatformKernelService.
 *
 * A canonical type model is a single object type named after its model id. Once a model has that
 * identity, an ordinary save must not delete/replace its sole type with an `object-*` placeholder,
 * and a publish must not release a single-object non-canonical definition in that lineage.
 */
export function publicModelWriteRejection(input:Pick<Command,'kind'|'payload'>,prior?:ModelDefinition):PublicModelWriteRejection|null {
 if(input.kind!=='saveModel'&&input.kind!=='publishModel'&&input.kind!=='activateModel')return null;
 const payload=input.payload as {modelId?:unknown;version?:unknown}|undefined;
 const version=typeof payload?.version==='string'?payload.version:'';
 if(version.startsWith(INTERNAL_DRAFT_PREFIX))return {code:'RESERVED_INTERNAL_VERSION'};
 if(!prior)return null;
 if(input.kind==='saveModel'){
  const next=input.payload as ModelDefinition;
  if(Array.isArray(prior.objectTypes)&&canonicalTypeModel(prior)&&!(Array.isArray(next.objectTypes)&&canonicalTypeModel(next)))return {code:'TYPE_MODEL_IDENTITY_LOCKED'};
 }
 // Publication itself does not reject legacy single-object workspaces (their model id need not be
 // an object type id). Canonical type lineage is protected at save time above, so a canonical
 // draft cannot be rewritten into a foreign object shape before reaching this point.
 return null;
}
