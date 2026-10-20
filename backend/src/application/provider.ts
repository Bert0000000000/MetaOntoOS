import {createHash} from 'node:crypto';
import type {OntologySnapshot,OntologyProperty} from '../../../frontend/packages/workbench/src/contracts/ontology.ts';
import type {ActionDefinition,FlowDefinition} from '../../../frontend/packages/workbench/src/contracts/ontology-modeling.ts';
import {validateExecutionBinding,type ApplicationSelection,type ProposalInput} from '../../../frontend/packages/workbench/src/contracts/application.mjs';
import {validatePlatformValue,type PlatformValue} from '../../../frontend/packages/workbench/src/contracts/object-state.ts';
import {formalObjectReleases} from '../../../frontend/packages/workbench/src/services/object-publication.ts';
import {compilePredicates} from '../ontology/object-query.ts';
import {DomainError} from '../ontology/domain.ts';
export const PROVIDER='platform-property-update@1';
// Stable object-key ordering gives retries a payload fingerprint independent of JSON member ordering.
export function canonical(value:unknown):string {return JSON.stringify(value,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);}
export const fingerprint=(value:unknown)=>createHash('sha256').update(canonical(value)).digest('hex');
export const reject=(code:string,status=409):never=>{throw new DomainError(code,status,code);};
export function resolveProvider(snapshot:OntologySnapshot,selection:ApplicationSelection){
 const releases=formalObjectReleases(snapshot.model,selection.objectId),current=releases.at(-1);
 if(!current||current.deleted)reject('APPLICATION_WITHDRAWN');
 if(current!.version!==selection.version)reject('APPLICATION_VERSION_STALE');
 const fixed=current!.snapshot;
 const action=(fixed.actions as ActionDefinition[]).find(a=>a.id===selection.actionId&&a.objectId===selection.objectId);
 const flow=(fixed.flows as FlowDefinition[]).find(f=>f.id===selection.flowId&&f.objectId===selection.objectId);
 if(!action?.execution)reject('APPLICATION_DEFINITION_ONLY',422);
 const identityRules=(fixed.identityRules??[]) as {objectId:string;runtime?:{kind:string;version:number}}[];
 if(identityRules.filter(r=>r.objectId===selection.objectId&&r.runtime?.kind==='exact-tuple'&&r.runtime.version===1).length!==1)reject('APPLICATION_IDENTITY_UNAVAILABLE',422);
 const liveSources=snapshot.model.sources as {id:string;status:string}[];
 for(const source of (fixed.sources??[]) as {id:string}[])if(!liveSources.some(s=>s.id===source.id&&s.status==='available'))reject('APPLICATION_SOURCE_UNAVAILABLE',422);
 let binding;try{binding=validateExecutionBinding(action!.execution)!;}catch{reject('APPLICATION_PROVIDER_UNSUPPORTED',422);}
 if(!flow||flow.steps.length<1||flow.steps.length>3||flow.steps.filter(s=>s.kind==='action').length!==1||flow.steps.some(s=>s.kind==='condition'||s.condition?.trim()||s.inputs?.trim()||s.outputs?.trim())||flow.steps.filter(s=>s.kind==='action')[0]?.actionId!==action!.id||flow.endCondition?.trim()||flow.exceptionPath?.trim())reject('APPLICATION_FLOW_UNSUPPORTED',422);
 // A linear start? -> action -> end? is the entire supported graph.
 const ordered=[...flow!.steps.filter(s=>s.kind==='start'),...flow!.steps.filter(s=>s.kind==='action'),...flow!.steps.filter(s=>s.kind==='end')];
 if(ordered.length!==flow!.steps.length||ordered.filter(s=>s.kind==='start').length>1||ordered.filter(s=>s.kind==='end').length>1||ordered.some((s,i)=>canonical(s.nextIds)!==canonical(ordered[i+1]?[ordered[i+1].id]:[])))reject('APPLICATION_FLOW_UNSUPPORTED',422);
 // Descriptive conditions cannot silently add executable requirements.
 if(action!.precondition?.trim())reject('APPLICATION_PRECONDITION_UNSUPPORTED',422);
 const object=(fixed.objects as {id:string;properties:OntologyProperty[]}[]).find(o=>o.id===selection.objectId)!;
 const semantics=((fixed as any).semantics?.items??snapshot.model.semantics.items);
 const parameters=new Map(action!.parameters.map(p=>[p.name,p]));
 for(const assignment of binding!.assignments){
  const property=object.properties.find(p=>p.id===assignment.propertyId);
  if(!property||property.origin!=='platform'||property.type==='reference')reject('APPLICATION_PROPERTY_UNSUPPORTED',422);
  if('value' in assignment){try{validatePlatformValue(property!,assignment.value,semantics);}catch{reject('APPLICATION_VALUE_INVALID',422);}}
  else {const parameter=parameters.get(assignment.parameter);if(!parameter||parameter.propertyId!==property!.id||parameter.type!==property!.type||!parameter.required)reject('APPLICATION_PARAMETER_UNSUPPORTED',422);}
 }
 if(action!.parameters.some(p=>!binding!.assignments.some(a=>'parameter' in a&&a.parameter===p.name)))reject('APPLICATION_PARAMETER_UNSUPPORTED',422);
 compilePredicates(object.properties,binding!.preconditions);
 if(binding!.amount.kind==='sum'&&!object.properties.some(p=>p.id===(binding!.amount as {propertyId:string}).propertyId&&p.type==='number'))reject('APPLICATION_AMOUNT_UNSUPPORTED',422);
 return {binding:binding!,object,semantics,definition:fingerprint(fixed),provider:PROVIDER};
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
