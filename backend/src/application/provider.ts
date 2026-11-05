import type {OntologySnapshot,OntologyProperty} from '../../../frontend/packages/workbench/src/contracts/ontology.ts';
import type {ActionDefinition,FlowDefinition} from '../../../frontend/packages/workbench/src/contracts/ontology-modeling.ts';
import {validateExecutionBinding,type ApplicationSelection,type ProposalInput} from '../../../frontend/packages/workbench/src/contracts/application.mjs';
import {validatePlatformValue,type PlatformValue} from '../../../frontend/packages/workbench/src/contracts/object-state.ts';
import {formalObjectReleases} from '../../../frontend/packages/workbench/src/services/object-publication.ts';
import {compilePredicates} from '../ontology/object-query.ts';
import {DomainError} from '../ontology/domain.ts';
import {canonicalJson,digest} from '../shared/identity.ts';
export const PROVIDER='platform-property-update@1';
// Retries fingerprint the payload independently of JSON member ordering.
export const fingerprint=(value:unknown)=>digest(value);
export const reject=(code:string,status=409):never=>{throw new DomainError(code,status,code);};
/**
 * Resolve one formal application capability against the current published model.
 *
 * D9 moved the definition authority into the kernel active model: the caller passes the snapshot
 * built from that model, so actions/flows/identity rules/sources below are the published definition.
 * Object-level releases do NOT migrate into the kernel, so the archived release is only consulted as
 * an archival read to prove the UI-pinned version still exists; it never supplies the executable
 * definition anymore. A stale pinned version fails closed instead of executing obsolete definitions.
 */
export function resolveProvider(snapshot:OntologySnapshot,selection:ApplicationSelection){
 const archived=formalObjectReleases(snapshot.model,selection.objectId).at(-1);
 if(!archived||archived.deleted)reject('APPLICATION_WITHDRAWN');
 if(archived!.version!==selection.version)reject('APPLICATION_VERSION_STALE');
 const model=snapshot.model,working=model.working;
 const object=(working.objects as {id:string;properties:OntologyProperty[]}[]).find(o=>o.id===selection.objectId);
 if(!object)reject('APPLICATION_WITHDRAWN');
 const target=object!;
 const action=(working.actions as ActionDefinition[]).find(a=>a.id===selection.actionId&&a.objectId===selection.objectId);
 const flow=(working.flows as FlowDefinition[]).find(f=>f.id===selection.flowId&&f.objectId===selection.objectId);
 if(!action?.execution)reject('APPLICATION_DEFINITION_ONLY',422);
 const identityRules=(working.identityRules??[]) as {objectId:string;runtime?:{kind:string;version:number}}[];
 if(identityRules.filter(r=>r.objectId===selection.objectId&&r.runtime?.kind==='exact-tuple'&&r.runtime.version===1).length!==1)reject('APPLICATION_IDENTITY_UNAVAILABLE',422);
 // Every source the published definition binds to this object must still be available; the archived
 // release is not the source authority either.
 const liveSources=model.sources as {id:string;status:string}[];
 const boundSources=new Set((working.bindings as {objectId?:string;sourceId?:string}[]|undefined??[]).filter(binding=>binding.objectId===selection.objectId).map(binding=>binding.sourceId));
 for(const sourceId of boundSources)if(!liveSources.some(source=>source.id===sourceId&&source.status==='available'))reject('APPLICATION_SOURCE_UNAVAILABLE',422);
 let binding;try{binding=validateExecutionBinding(action!.execution)!;}catch{reject('APPLICATION_PROVIDER_UNSUPPORTED',422);}
 if(!flow||flow.steps.length<1||flow.steps.length>3||flow.steps.filter(s=>s.kind==='action').length!==1||flow.steps.some(s=>s.kind==='condition'||s.condition?.trim()||s.inputs?.trim()||s.outputs?.trim())||flow.steps.filter(s=>s.kind==='action')[0]?.actionId!==action!.id||flow.endCondition?.trim()||flow.exceptionPath?.trim())reject('APPLICATION_FLOW_UNSUPPORTED',422);
 // A linear start? -> action -> end? is the entire supported graph.
 const ordered=[...flow!.steps.filter(s=>s.kind==='start'),...flow!.steps.filter(s=>s.kind==='action'),...flow!.steps.filter(s=>s.kind==='end')];
 if(ordered.length!==flow!.steps.length||ordered.filter(s=>s.kind==='start').length>1||ordered.filter(s=>s.kind==='end').length>1||ordered.some((s,i)=>canonicalJson(s.nextIds)!==canonicalJson(ordered[i+1]?[ordered[i+1].id]:[])))reject('APPLICATION_FLOW_UNSUPPORTED',422);
 // Descriptive conditions cannot silently add executable requirements.
 if(action!.precondition?.trim())reject('APPLICATION_PRECONDITION_UNSUPPORTED',422);
 const semantics=(model.semantics?.items??[]);
 const parameters=new Map(action!.parameters.map(p=>[p.name,p]));
 for(const assignment of binding!.assignments){
  const property=target.properties.find(p=>p.id===assignment.propertyId);
  if(!property||property.origin!=='platform'||property.type==='reference')reject('APPLICATION_PROPERTY_UNSUPPORTED',422);
  if('value' in assignment){try{validatePlatformValue(property!,assignment.value,semantics);}catch{reject('APPLICATION_VALUE_INVALID',422);}}
  else {const parameter=parameters.get(assignment.parameter);if(!parameter||parameter.propertyId!==property!.id||parameter.type!==property!.type||!parameter.required)reject('APPLICATION_PARAMETER_UNSUPPORTED',422);}
 }
 if(action!.parameters.some(p=>!binding!.assignments.some(a=>'parameter' in a&&a.parameter===p.name)))reject('APPLICATION_PARAMETER_UNSUPPORTED',422);
 compilePredicates(target.properties,binding!.preconditions);
 if(binding!.amount.kind==='sum'&&!target.properties.some(p=>p.id===(binding!.amount as {propertyId:string}).propertyId&&p.type==='number'))reject('APPLICATION_AMOUNT_UNSUPPORTED',422);
 // Pin the whole published definition: any model change between proposal and execution must invalidate it.
 return {binding:binding!,object:target,semantics,definition:fingerprint(model),provider:PROVIDER as string};
}
export function assignments(provider:ReturnType<typeof resolveProvider>,input:ProposalInput):Record<string,PlatformValue>{
 const expected=provider.binding.assignments.flatMap(a=>'parameter' in a?[a.parameter]:[]);
 if(Object.keys(input.parameters).length!==new Set(expected).size||Object.keys(input.parameters).some(k=>!expected.includes(k)))reject('APPLICATION_PARAMETERS_INVALID',422);
 return Object.fromEntries(provider.binding.assignments.map(a=>{
  const value='value' in a?a.value:input.parameters[a.parameter];
  try{validatePlatformValue(provider.object.properties.find(p=>p.id===a.propertyId)!,value,provider.semantics);}catch{reject('APPLICATION_VALUE_INVALID',422);}
  return [a.propertyId,value];
 }));
}
