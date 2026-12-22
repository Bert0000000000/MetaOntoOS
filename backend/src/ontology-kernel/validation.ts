import {createHash} from 'node:crypto';
import {KernelError, type ModelDefinition,type ObjectInput,type ObjectRecord,type PublishObjectReleasePayload,type RelationInput,type RelationRecord} from './contracts.ts';
import {isCanonicalTypeModel,isOntologyContainerModelId} from './model-identity.ts';

export function fail(code:string):never {throw new KernelError(code,'Semantic request rejected');}
/** Stable identity of one materialization batch: mapping run + plan + frozen input. */
export function sourceBatchId(input:{mappingRunId:string;planDigest:string;inputDigest:string}){return canonicalDigest({mappingRunId:input.mappingRunId,planDigest:input.planDigest,inputDigest:input.inputDigest}).slice(0,32);}
export function identifier(value:unknown):asserts value is string {
  if(typeof value!=='string'||!value.trim()||value.length>200)fail('INVALID_IDENTIFIER');
}
export function revision(value:unknown){if(!Number.isSafeInteger(value)||Number(value)<0)fail('INVALID_REVISION');}
export function shape(value:unknown,allowed:string[]):asserts value is Record<string,unknown>{
  if(!value||typeof value!=='object'||Array.isArray(value))fail('INVALID_SHAPE');
  if(Object.keys(value).some(key=>!allowed.includes(key)))fail('UNKNOWN_FIELD');
}
function modelRef(value:unknown){shape(value,['modelId','version','digest']);identifier(value.modelId);identifier(value.version);identifier(value.digest);}
/**
 * Phase 3 adoption payload: a closed decision set keeps the command auditable. `skip` explicitly
 * records a reviewed-but-not-adopted candidate; `mode` is only meaningful for `adopt`, where
 * `create` adds a new definition and `link-existing` binds the candidate to one already present.
 */
export function adoptionCandidates(value:unknown):{modelId:string;taskId:string;expectedModelRevision:number;candidates:Array<{candidateId:string;decision:'adopt'|'skip';mode?:'create'|'link-existing';targetObjectId?:string;sources?:Array<{fileId:string;sheet:string;sourceKey:string;mappings:Array<{candidatePropertyId:string;targetPropertyId:string;sourceField:string}>}>}>}{
  shape(value,['modelId','taskId','expectedModelRevision','candidates']);
  const modelId=value.modelId,taskId=value.taskId,expectedModelRevision=value.expectedModelRevision;
  identifier(modelId);identifier(taskId);
  if(typeof expectedModelRevision!=='number'||!Number.isSafeInteger(expectedModelRevision)||expectedModelRevision<0)fail('INVALID_REVISION');
  if(!Array.isArray(value.candidates)||value.candidates.length<1||value.candidates.length>200)fail('INVALID_CANDIDATE');
  const bounded=(candidate:unknown,max:number):string=>{if(typeof candidate!=='string'||!candidate.trim()||candidate.length>max||/[\u0000-\u001f\u007f]/u.test(candidate))fail('INVALID_CANDIDATE');return candidate;};
  const seen=new Set<string>(),linkTargets=new Set<string>(),candidates:Array<{candidateId:string;decision:'adopt'|'skip';mode?:'create'|'link-existing';targetObjectId?:string;sources?:Array<{fileId:string;sheet:string;sourceKey:string;mappings:Array<{candidatePropertyId:string;targetPropertyId:string;sourceField:string}>}>}>= [];
  for(const item of value.candidates){
    const link=item&&typeof item==='object'&&item.decision==='adopt'&&item.mode==='link-existing';
    shape(item,['candidateId','decision','mode',...(item&&typeof item==='object'&&Object.hasOwn(item,'targetObjectId')?['targetObjectId']:[]),...(item&&typeof item==='object'&&Object.hasOwn(item,'sources')?['sources']:[])]);
    identifier(item.candidateId);if(seen.has(item.candidateId))fail('INVALID_CANDIDATE');seen.add(item.candidateId);
    if(item.decision!=='adopt'&&item.decision!=='skip')fail('INVALID_CANDIDATE');
    if(item.mode!==undefined&&(item.decision!=='adopt'||(item.mode!=='create'&&item.mode!=='link-existing')))fail('INVALID_CANDIDATE');
    if(!link){
      // Strict envelope: create/skip never carries link fields.
      if(item.targetObjectId!==undefined||item.sources!==undefined)fail('INVALID_CANDIDATE');
      candidates.push({candidateId:item.candidateId,decision:item.decision,...(item.mode===undefined?{}:{mode:item.mode})});continue;
    }
    if(item.targetObjectId===undefined||item.sources===undefined)fail('INVALID_CANDIDATE');
    identifier(item.targetObjectId);
    if(!Array.isArray(item.sources)||item.sources.length<1||item.sources.length>10)fail('INVALID_CANDIDATE');
    const sources=item.sources.map(source=>{
      shape(source,['fileId','sheet','sourceKey','mappings']);
      identifier(source.fileId);const sheet=bounded(source.sheet,240),sourceKey=bounded(source.sourceKey,240);
      if(!Array.isArray(source.mappings)||source.mappings.length<1||source.mappings.length>50)fail('INVALID_CANDIDATE');
      const propertySeen=new Set<string>(),targetSeen=new Set<string>();
      const mappings=source.mappings.map(mapping=>{
        shape(mapping,['candidatePropertyId','targetPropertyId','sourceField']);
        identifier(mapping.candidatePropertyId);identifier(mapping.targetPropertyId);const sourceField=bounded(mapping.sourceField,240);
        if(propertySeen.has(mapping.candidatePropertyId)||targetSeen.has(mapping.targetPropertyId))fail('INVALID_CANDIDATE');
        propertySeen.add(mapping.candidatePropertyId);targetSeen.add(mapping.targetPropertyId);
        return {candidatePropertyId:mapping.candidatePropertyId,targetPropertyId:mapping.targetPropertyId,sourceField};
      });
      const identity=JSON.stringify([item.targetObjectId,source.fileId,sheet]);
      if(linkTargets.has(identity))fail('INVALID_CANDIDATE');linkTargets.add(identity);
      return {fileId:source.fileId,sheet,sourceKey,mappings};
    });
    candidates.push({candidateId:item.candidateId,decision:item.decision,mode:item.mode,targetObjectId:item.targetObjectId,sources});
  }
  return {modelId,taskId,expectedModelRevision,candidates};
}
/**
 * One object release is a closed payload: exactly one target object version is published, and the
 * workbench-captured object projection travels with it. The server rejects unknown fields so a
 * client cannot smuggle a second object change or overwrite the authoritative release metadata.
 */
export function publishObjectRelease(value:unknown):PublishObjectReleasePayload{
  const code='INVALID_OBJECT_RELEASE';
  const versionText=(candidate:unknown):candidate is string=>typeof candidate==='string'&&candidate.length<=32&&/^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(\.(0|[1-9][0-9]*))?$/.test(candidate);
  const optionalText=(candidate:unknown,max:number):string|undefined=>{
    if(candidate===undefined)return undefined;
    if(typeof candidate!=='string'||candidate.length>max||/[\u0000-\u001f\u007f]/u.test(candidate))fail(code);
    return candidate;
  };
  shape(value,['modelId','objectId','version','source','release']);
  identifier(value.modelId);identifier(value.objectId);
  if(!versionText(value.version))fail(code);
  shape(value.source,['modelId','version','revision']);
  const source=value.source as Record<string,unknown>;
  identifier(source.modelId);identifier(source.version);revision(source.revision);
  if(source.modelId!==value.modelId)fail(code);
  shape(value.release,['objectId','objectName','objectKey','version','note','scope','publication','snapshot']);
  const release=value.release as Record<string,unknown>;
  identifier(release.objectId);identifier(release.version);
  if(release.objectId!==value.objectId||release.version!==value.version)fail(code);
  if(release.publication!==undefined&&release.publication!=='formal')fail(code);
  const objectName=release.objectName===undefined?undefined:(()=>{identifier(release.objectName);return release.objectName;})();
  const objectKey=release.objectKey===undefined?undefined:(()=>{identifier(release.objectKey);return release.objectKey;})();
  const note=optionalText(release.note,2000);
  const scope=optionalText(release.scope,2000);
  const snapshot=release.snapshot;
  if(!snapshot||typeof snapshot!=='object'||Array.isArray(snapshot)||(Object.getPrototypeOf(snapshot)!==Object.prototype&&Object.getPrototypeOf(snapshot)!==null))fail(code);
  try{canonicalDigest(snapshot);}catch{fail(code);}
  if(Buffer.byteLength(JSON.stringify(snapshot))>256*1024)fail(code);
  return {
    modelId:value.modelId,objectId:value.objectId,version:value.version,
    source:{modelId:source.modelId,version:source.version,revision:source.revision as number},
    release:{
      objectId:release.objectId,version:release.version,...(objectName===undefined?{}:{objectName}),
      ...(objectKey===undefined?{}:{objectKey}),...(note===undefined?{}:{note}),...(scope===undefined?{}:{scope}),
      ...(release.publication===undefined?{}:{publication:'formal' as const}),
      snapshot:snapshot as Record<string,unknown>,
    },
  };
}
export function canonicalDigest(value:unknown):string {
  const seen=new Set<object>();
  function canonical(v:unknown):string {
    if(v===null)return 'null';
    if(typeof v==='string'||typeof v==='boolean'||(typeof v==='number'&&Number.isFinite(v)))return JSON.stringify(v);
    if(typeof v!=='object'||seen.has(v))fail('INVALID_JSON');
    if(!Array.isArray(v)&&Object.getPrototypeOf(v)!==Object.prototype&&Object.getPrototypeOf(v)!==null)fail('INVALID_JSON');
    if(Object.getOwnPropertySymbols(v).length)fail('INVALID_JSON');
    seen.add(v);
    let result:string;
    if(Array.isArray(v)){
      if(Object.keys(v).length!==v.length)fail('INVALID_JSON');
      result='['+Array.from(v,canonical).join(',')+']';
    }else{
      result='{'+Object.keys(v).sort().map(k=>{
        const d=Object.getOwnPropertyDescriptor(v,k)!;if(!('value' in d))fail('INVALID_JSON');
        return JSON.stringify(k)+':'+canonical(d.value);
      }).join(',')+'}';
    }
    seen.delete(v);return result;
  }
  return createHash('sha256').update(canonical(value)).digest('hex');
}
function entries(values:unknown):asserts values is any[]{if(!Array.isArray(values))fail('INVALID_DEFINITION');}
function unique(values:{id:string}[]){const ids=new Set<string>();for(const item of values){identifier(item?.id);if(ids.has(item.id))fail('DUPLICATE_DEFINITION');ids.add(item.id);}}
const propertyKinds=['string','number','boolean','date','enum','reference'];
// Action contracts are short prose; bound them so a draft cannot smuggle an unbounded text body
// into the model definition. Empty strings stay legal so a partially filled action remains savable.
const ACTION_TEXT_LIMIT=4000;
const PARAMETER_TEXT_LIMIT=2000;
function optionalText(value:unknown,max:number,code:string){
  if(value===undefined)return;
  if(typeof value!=='string'||value.length>max)fail(code);
}
function propertyDefinition(property:{id:string;kind:string;required:boolean;primaryKey?:boolean;enumValues?:string[];targetObjectId?:string},code:string,objectIds:Set<string>,typeModel:boolean){
  shape(property,['id','kind','required','name','key','origin','description','primaryKey','enumValues','targetObjectId']);
  if(!propertyKinds.includes(property.kind)||typeof property.required!=='boolean')fail(code);
  // A primary-key flag only makes sense on a property objects can never omit.
  if(property.primaryKey!==undefined&&typeof property.primaryKey!=='boolean')fail(code);
  if(property.primaryKey===true&&property.required!==true)fail(code);
  // Enum members are an explicit, non-empty, duplicate-free set of labels on enum properties only.
  if(property.enumValues!==undefined){
    if(property.kind!=='enum'||!Array.isArray(property.enumValues)||!property.enumValues.length)fail(code);
    const values=new Set<string>();
    for(const value of property.enumValues){
      if(typeof value!=='string'||!value.trim()||value.length>200)fail(code);
      if(values.has(value))fail(code);values.add(value);
    }
  }
  // A reference may name its target object type; when present it must resolve inside this model.
  if(property.targetObjectId!==undefined){
    if(property.kind!=='reference'||typeof property.targetObjectId!=='string'||!property.targetObjectId.trim()||property.targetObjectId.length>200)fail(code);
    // A canonical single-type model owns only one type; its references may point at other types
    // in the library (the same closure rule ADR 0024 applies to relation roles). Library-shaped
    // models and ontology containers must keep their targets inside the definition.
    if(!typeModel&&!objectIds.has(property.targetObjectId))fail('UNKNOWN_OBJECT_TYPE');
  }
}
/**
 * Object and relation values follow exactly the same rules (declared properties only, required
 * present, kind-compatible scalar). They differ only in the code returned, so the caller can tell
 * which side of an association failed.
 */
function propertyValues(values:unknown,properties:{id:string;kind:string;required:boolean}[],codes:{invalid:string;required:string;unknown:string;type:string}):void {
  if(!values||Array.isArray(values)||typeof values!=='object')fail(codes.invalid);
  const map=values as Record<string,unknown>;
  if(Object.keys(map).length>200)fail(codes.invalid);
  for(const property of properties){if(property.required&&!Object.hasOwn(map,property.id))fail(codes.required);}
  for(const [key,value] of Object.entries(map)){
    const property=properties.find(candidate=>candidate.id===key);if(!property)fail(codes.unknown);
    const valid=property.kind==='number'?typeof value==='number'&&Number.isFinite(value):property.kind==='boolean'?typeof value==='boolean':typeof value==='string';
    if(!valid)fail(codes.type);
  }
}
function sectionEntries(working:Record<string,unknown>,key:string,code:string):Record<string,unknown>[]|undefined{
  const value=working[key];if(value===undefined)return undefined;
  if(!Array.isArray(value)||value.some(item=>!item||typeof item!=='object'||Array.isArray(item)))fail(code);
  return value as Record<string,unknown>[];
}
const named=(value:unknown):value is string=>typeof value==='string'&&value.trim().length>0;
/**
 * Actions, flows, bindings and rules travel inside `sections.source` (the lossless model snapshot),
 * so the typed core above cannot see them. They are still part of the authoritative model: an action
 * that names a missing type or parameter property, a flow that names a missing step or action, or a
 * binding that maps an unknown source field would be silently unusable. The kernel refuses those
 * here instead of storing a definition nobody can execute.
 */
function validateSections(model:ModelDefinition):void {
  const source=(model.sections as Record<string,unknown>|undefined)?.source;
  if(source===undefined)return;
  if(!source||typeof source!=='object'||Array.isArray(source))fail('INVALID_SECTIONS');
  const root=source as Record<string,unknown>,working=root.working;
  if(working===undefined)return;
  if(!working||typeof working!=='object'||Array.isArray(working))fail('INVALID_SECTIONS');
  const workspace=working as Record<string,unknown>;
  const objectIds=new Set(model.objectTypes.map(type=>type.id));
  const propertiesOf=(objectId:unknown)=>new Set((typeof objectId==='string'?model.objectTypes.find(type=>type.id===objectId)?.properties??[]:[]).map(property=>property.id));
  const requireObject=(objectId:unknown)=>{identifier(objectId);if(!objectIds.has(objectId))fail('UNKNOWN_OBJECT_TYPE');};
  const requireProperty=(objectId:unknown,propertyId:unknown)=>{identifier(propertyId);if(!propertiesOf(objectId).has(propertyId))fail('UNKNOWN_PROPERTY');};

  const sourceList=root.sources===undefined?[]:Array.isArray(root.sources)?root.sources as Record<string,unknown>[]:fail('INVALID_SECTIONS');
  if(sourceList.some(item=>!item||typeof item!=='object'||Array.isArray(item)))fail('INVALID_SECTIONS');
  const sourceIds=new Set<string>();for(const item of sourceList)if(typeof item.id==='string')sourceIds.add(item.id);
  const fieldsOf=(sourceId:string,entityId:unknown)=>{
    const source=sourceList.find(item=>item.id===sourceId),entities=source?.entities;
    if(!Array.isArray(entities)||typeof entityId!=='string')return undefined;
    const entity=entities.find(candidate=>candidate&&typeof candidate==='object'&&!Array.isArray(candidate)&&(candidate as Record<string,unknown>).id===entityId) as Record<string,unknown>|undefined;
    return entity===undefined?undefined:new Set(Array.isArray(entity.fields)?entity.fields as unknown[]:[]);
  };
  const semantics=new Map<string,Set<string>>();
  const items=root.semantics;
  for(const item of items&&typeof items==='object'&&Array.isArray((items as Record<string,unknown>).items)?(items as Record<string,unknown>).items as unknown[]:[]){
    if(!item||typeof item!=='object')continue;const entry=item as Record<string,unknown>;if(typeof entry.id!=='string')continue;
    const versions=new Set<string>();if(entry.draft!==undefined)versions.add('__draft__');
    for(const version of Array.isArray(entry.versions)?entry.versions as unknown[]:[]) if(version&&typeof version==='object'&&typeof (version as Record<string,unknown>).version==='string')versions.add((version as Record<string,unknown>).version as string);
    semantics.set(entry.id,versions);
  }

  const actions=sectionEntries(workspace,'actions','INVALID_ACTION')??[];
  for(const action of actions){
    requireObject(action.objectId);
    if(action.providerId!==undefined){identifier(action.providerId);if(sourceIds.size&&!sourceIds.has(action.providerId))fail('UNKNOWN_SOURCE');}
    optionalText(action.provider,200,'INVALID_ACTION');
    for(const field of ['goal','precondition','expectedResult','failureMeaning','confirmation','compensation'])optionalText(action[field],ACTION_TEXT_LIMIT,'INVALID_ACTION');
    if(action.parameters===undefined)continue;
    if(!Array.isArray(action.parameters))fail('INVALID_ACTION');
    const names=new Set<string>(),parameterIds=new Set<string>();
    for(const parameter of action.parameters as unknown[]){
      if(!parameter||typeof parameter!=='object'||Array.isArray(parameter))fail('INVALID_ACTION');
      const value=parameter as Record<string,unknown>;
      if(!named(value.name)||names.has(value.name))fail('INVALID_ACTION');names.add(value.name);
      if(!propertyKinds.includes(String(value.type))||typeof value.required!=='boolean')fail('INVALID_ACTION');
      if(value.id!==undefined){
        if(!named(value.id)||value.id.length>200||parameterIds.has(value.id))fail('INVALID_ACTION');
        parameterIds.add(value.id);
      }
      if(value.key!==undefined&&(!named(value.key)||value.key.length>200))fail('INVALID_ACTION');
      if(value.description!==undefined&&(typeof value.description!=='string'||value.description.length>PARAMETER_TEXT_LIMIT))fail('INVALID_ACTION');
      if(value.propertyId!==undefined){
        requireProperty(action.objectId,value.propertyId);
        const property=model.objectTypes.find(type=>type.id===action.objectId)?.properties.find(candidate=>candidate.id===value.propertyId);
        if(property?.kind!==value.type)fail('INVALID_ACTION');
      }
    }
  }

  for(const flow of sectionEntries(workspace,'flows','INVALID_FLOW')??[]){
    requireObject(flow.objectId);
    if(!Array.isArray(flow.steps)||!flow.steps.length)fail('INVALID_FLOW');
    const steps=flow.steps as unknown[],ids=new Set<string>();
    for(const step of steps){
      if(!step||typeof step!=='object'||Array.isArray(step))fail('INVALID_FLOW');
      identifier((step as Record<string,unknown>).id);
      const id=(step as Record<string,unknown>).id as string;
      if(ids.has(id))fail('DUPLICATE_DEFINITION');ids.add(id);
    }
    const nextOf=new Map<string,string[]>();
    for(const step of steps){
      const value=step as Record<string,unknown>,id=value.id as string;
      if(!['start','condition','action','end'].includes(String(value.kind)))fail('INVALID_FLOW');
      if(value.actionId!==undefined&&value.actionId!==''){identifier(value.actionId);if(!actions.some(action=>action.id===value.actionId))fail('UNKNOWN_ACTION');if(actions.find(action=>action.id===value.actionId)!.objectId!==flow.objectId)fail('INVALID_FLOW');}
      else if(value.kind==='action')fail('INVALID_FLOW');
      const next:string[]=[];
      if(value.nextIds!==undefined){
        if(!Array.isArray(value.nextIds))fail('INVALID_FLOW');
        for(const target of value.nextIds as unknown[]){identifier(target);if(!ids.has(target))fail('INVALID_FLOW');next.push(target);}
      }
      nextOf.set(id,next);
      if(value.propertyId!==undefined)requireProperty(flow.objectId,value.propertyId);
      if(value.propertyIds!==undefined){if(!Array.isArray(value.propertyIds))fail('INVALID_FLOW');for(const propertyId of value.propertyIds as unknown[])requireProperty(flow.objectId,propertyId);}
    }
    const incoming=new Set([...nextOf.values()].flat());
    if([...ids].filter(id=>!incoming.has(id)).length!==1)fail('FLOW_ENTRY');
    const marks=new Map<string,0|1|2>(),visit=(id:string):void=>{
      if(marks.get(id)===1)fail('FLOW_CYCLE');if(marks.get(id)===2)return;marks.set(id,1);
      for(const next of nextOf.get(id)??[])visit(next);
      marks.set(id,2);
    };
    for(const id of ids)visit(id);
  }

  for(const binding of sectionEntries(workspace,'bindings','INVALID_BINDING')??[]){
    requireObject(binding.objectId);
    if(binding.sourceId!==undefined)identifier(binding.sourceId);
    if(binding.mappings!==undefined&&!Array.isArray(binding.mappings))fail('INVALID_BINDING');
    // Reference checks only run when the model declares a source catalog: a model without one
    // cannot be checked against fields it never described, and refusing it would lose the draft.
    if(sourceIds.size){
      if(typeof binding.sourceId!=='string'||!sourceIds.has(binding.sourceId))fail('UNKNOWN_SOURCE');
      const fields=fieldsOf(binding.sourceId,binding.sourceEntity);
      if(!fields)fail('UNKNOWN_SOURCE_ENTITY');
      if(binding.sourceKey!==undefined&&!fields!.has(binding.sourceKey))fail('UNKNOWN_SOURCE_FIELD');
      const mapped=new Set<string>();
      for(const mapping of binding.mappings??[]){
        if(!mapping||typeof mapping!=='object'||Array.isArray(mapping))fail('INVALID_BINDING');
        const value=mapping as Record<string,unknown>;
        requireProperty(binding.objectId,value.propertyId);
        if(mapped.has(value.propertyId as string))fail('DUPLICATE_DEFINITION');mapped.add(value.propertyId as string);
        if(!fields!.has(value.sourceField))fail('UNKNOWN_SOURCE_FIELD');
      }
    }
  }

  for(const collection of ['rules','identityRules','valueRules'] as const){
    const list=sectionEntries(workspace,collection,'INVALID_RULE');if(list===undefined)continue;
    for(const rule of list){
      identifier(rule.objectId);
      if(!objectIds.has(rule.objectId))fail('UNKNOWN_OBJECT_TYPE');
      const properties=propertiesOf(rule.objectId);
      const refs=(ids:unknown)=>{if(ids===undefined)return;if(!Array.isArray(ids))fail('INVALID_RULE');for(const id of ids){identifier(id);if(!properties.has(id))fail('UNKNOWN_PROPERTY');}};
      if(collection==='rules')refs(rule.propertyIds);
      if(collection==='identityRules')refs(rule.keys);
      if(collection==='valueRules'){identifier(rule.propertyId);if(!properties.has(rule.propertyId))fail('UNKNOWN_PROPERTY');if(rule.authoritativeSourceId!==undefined){identifier(rule.authoritativeSourceId);if(sourceIds.size&&!sourceIds.has(rule.authoritativeSourceId))fail('UNKNOWN_SOURCE');}}
      if(rule.semanticRefs!==undefined){
        if(!Array.isArray(rule.semanticRefs))fail('INVALID_RULE');
        for(const pin of rule.semanticRefs as unknown[]){
          if(!pin||typeof pin!=='object'||Array.isArray(pin))fail('INVALID_RULE');
          const ref=pin as Record<string,unknown>;identifier(ref.semanticId);identifier(ref.version);
          const versions=semantics.get(ref.semanticId);
          if(!versions||!versions.has(ref.version))fail('UNKNOWN_SEMANTIC');
        }
      }
    }
  }
  const measureIds=new Set<string>();
  for(const measure of sectionEntries(workspace,'measures','INVALID_MEASURE')??[]){
    identifier(measure.id);if(measureIds.has(measure.id as string))fail('DUPLICATE_DEFINITION');measureIds.add(measure.id as string);
    requireObject(measure.objectId);
    const aggregation=String(measure.aggregation);
    if(!['sum','avg','count','min','max'].includes(aggregation))fail('INVALID_MEASURE');
    const hasProperty=measure.propertyId!==undefined&&measure.propertyId!=='';
    if(aggregation==='count'){if(hasProperty)requireProperty(measure.objectId,measure.propertyId);}
    else{
      if(!hasProperty)fail('INVALID_MEASURE');
      requireProperty(measure.objectId,measure.propertyId);
      const property=model.objectTypes.find(type=>type.id===measure.objectId)?.properties.find(p=>p.id===measure.propertyId);
      if(property?.kind!=='number')fail('INVALID_MEASURE');
    }
  }
}
export function validateModel(model:ModelDefinition,publish:boolean):void {
  canonicalDigest(model);shape(model,['modelId','version','objectTypes','relationTypes','sections']);identifier(model?.modelId);identifier(model?.version);
  entries(model.objectTypes);entries(model.relationTypes);if(!model.objectTypes.length)fail('EMPTY_MODEL');
  // ADR 0024: a model named after an object type is that single type's version. Accepting extra
  // object types here produced "type" records that the workbench refused to edit and the type
  // active adapter refused to read. Legacy library models (whose id is not an object type id)
  // remain readable for migration compatibility.
  // Platform ontology containers (本体容器) use the reserved `ontology-*` namespace: the model id
  // names the container, never one of its member types, so any number of member object types is
  // a valid container shape and ADR 0024's single-type rule does not apply to them.
  if(model.objectTypes.length>1&&!isOntologyContainerModelId(model.modelId)&&model.objectTypes.some(type=>type.id===model.modelId))fail('TYPE_MODEL_HAS_EXTRA_OBJECT_TYPES');
  unique(model.objectTypes);unique(model.relationTypes);
  const objectIds=new Set(model.objectTypes.map(type=>type.id));
  const typeModel=isCanonicalTypeModel(model);
  for(const type of model.objectTypes){shape(type,['id','properties','name','key','parentId','description']);entries(type.properties);unique(type.properties);for(const p of type.properties)propertyDefinition(p,'INVALID_PROPERTY',objectIds,typeModel);}
  // ADR 0024: once the versioned unit is the object type, a type-model owns its relation types
  // but a role may point at any object type in the library. The per-model closure below therefore
  // applies to the legacy library-shaped model and to ontology containers (whose roles must stay
  // inside the container on publication); a canonical type-model (modelId === its single type id)
  // is closed when relations are written, not when the type is published.
  for(const type of model.relationTypes){shape(type,['id','roles','properties','name','from','to','cardinality','direction','condition','description']);entries(type.roles);unique(type.roles);if(!type.roles.length)fail('EMPTY_ROLES');
    // Relation properties are the same value-bearing definitions as object properties; they are
    // declared on the association type, not on either endpoint.
    if(type.properties!==undefined){entries(type.properties);unique(type.properties);for(const p of type.properties)propertyDefinition(p,'INVALID_RELATION_PROPERTY',objectIds,typeModel);}

    for(const role of type.roles){
      shape(role,['id','objectTypeIds','min','max','maxRelationsPerObject']);
      entries(role.objectTypeIds);const seen=new Set<string>();for(const id of role.objectTypeIds){identifier(id);if(seen.has(id))fail('DUPLICATE_DEFINITION');seen.add(id);}
      if(!Number.isSafeInteger(role.min)||!Number.isSafeInteger(role.max)||role.min<0||role.max<role.min)fail('CARDINALITY');
      if(role.maxRelationsPerObject!==undefined&&(!Number.isSafeInteger(role.maxRelationsPerObject)||role.maxRelationsPerObject<1))fail('CARDINALITY');
      if(publish&&(!role.objectTypeIds.length||(!typeModel&&role.objectTypeIds.some(id=>!model.objectTypes.some(t=>t.id===id)))))fail('UNKNOWN_OBJECT_TYPE');
    }
  }
  validateSections(model);
}
export function validateObject(input:ObjectInput,model:ModelDefinition):void {
  shape(input,['objectId','model','typeId','values']);identifier(input.objectId);identifier(input.typeId);canonicalDigest(input);modelRef(input.model);
  const type=model.objectTypes.find(t=>t.id===input.typeId);if(!type)fail('UNKNOWN_OBJECT_TYPE');
  if(!input.values||Array.isArray(input.values)||typeof input.values!=='object')fail('INVALID_VALUES');
  propertyValues(input.values,type.properties,{invalid:'INVALID_VALUES',required:'REQUIRED_PROPERTY',unknown:'UNKNOWN_PROPERTY',type:'PROPERTY_TYPE'});
}
export function validateRelation(input:RelationInput,model:ModelDefinition,objects:ObjectRecord[],relations:RelationRecord[]):RelationRecord['participants'] {
  shape(input,['relationId','model','typeId','participants','values','authority']);identifier(input.relationId);identifier(input.typeId);canonicalDigest(input);modelRef(input.model);
  if(input.authority?.kind!=='platform')fail('AUTHORITY_FORBIDDEN');
  shape(input.authority,['kind']);
  const type=model.relationTypes.find(t=>t.id===input.typeId);if(!type)fail('UNKNOWN_RELATION_TYPE');
  // An omitted values map is the same as an empty one: required relation properties must still be
  // present, so a BOM quantity can never disappear silently.
  propertyValues(input.values??{},type.properties??[],{invalid:'INVALID_RELATION_VALUES',required:'REQUIRED_RELATION_PROPERTY',unknown:'UNKNOWN_RELATION_PROPERTY',type:'RELATION_PROPERTY_TYPE'});
  entries(input.participants);const seen=new Set<string>();
  const participants=input.participants.map(p=>{
    shape(p,['roleId','objectId']);
    identifier(p.roleId);identifier(p.objectId);const role=type.roles.find(r=>r.id===p.roleId);if(!role)fail('UNKNOWN_ROLE');
    const key=JSON.stringify([p.roleId,p.objectId]);if(seen.has(key))fail('DUPLICATE_PARTICIPANT');seen.add(key);
    const matches=objects.filter(o=>o.objectId===p.objectId);if(!matches.length)fail('OBJECT_NOT_FOUND');
    const allowed=matches.filter(o=>role.objectTypeIds.includes(o.typeId));if(!allowed.length)fail('PARTICIPANT_TYPE');
    if(allowed.length>1)fail('OBJECT_ID_AMBIGUOUS');
    const o=allowed[0]!;
    // A canonical type owns its own model id: cross-type (and cross-version) endpoints are valid
    // when the role explicitly permits that object type. Legacy shared-library models still need
    // the exact owning model so a coincidental type id from another library cannot be linked.
    const sameModel=canonicalDigest(o.model)===canonicalDigest(input.model);
    if(!sameModel&&o.model.modelId!==o.typeId)fail('MODEL_MISMATCH');
    if(role.maxRelationsPerObject!==undefined){
      const count=relations.filter(r=>r.relationId!==input.relationId&&r.model.modelId===input.model.modelId&&r.typeId===input.typeId&&r.participants.some(q=>q.roleId===p.roleId&&q.objectId===p.objectId)).length;
      if(count>=role.maxRelationsPerObject)fail('RELATION_LIMIT');
    }
    return {...p,objectRevision:o.revision};
  });
  for(const role of type.roles){const count=participants.filter(p=>p.roleId===role.id).length;if(count<role.min||count>role.max)fail('CARDINALITY');}
  return participants;
}
