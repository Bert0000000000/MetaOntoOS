#!/usr/bin/env node
/**
 * ADR 0024 repair helper for recognition-created mixed "type" models.
 *
 * Older recognition adoption appended newly discovered object types to the selected target type's
 * model. Such a record has `modelId` equal to one of several `objectTypes`. This helper turns it
 * into canonical single-type definitions without mutating the already-published historical record:
 * the target type gets a new version with only its own object type, and every additionally adopted
 * object type gets its own first version. Type-owned relations and file bindings follow the type
 * that owns them. Unsupported cross-type library content fails closed instead of being dropped.
 *
 * Usage:
 *   backend/node_modules/.bin/tsx tools/ontology-migration/split-adopted-types.mjs <definition.json> [--target-version 1.3] [--out <file>]
 */
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const root=resolve(import.meta.dirname,'../..');
const {projectOntologyModel,restoreWorkbenchModelOrSynthesize}=await import(pathToFileURL(resolve(root,'backend/src/ontology-kernel/model-projection.ts')).href);
const {canonicalDigest,validateModel}=await import(pathToFileURL(resolve(root,'backend/src/ontology-kernel/validation.ts')).href);
const {relationOwner}=await import(pathToFileURL(resolve(root,'backend/src/ontology-kernel/object-release.ts')).href);

const unsupported=['actions','flows','rules','identityRules','valueRules','measures'];
export const INITIAL_NEW_TYPE_VERSION='1.0';

/**
 * Pure split planner. Returns canonical definitions only after both structural and publish
 * validation succeed; callers write them through the kernel's normal saveModel/publishModel path.
 */
export function splitAdoptedTypeModel(definition,{targetVersion,now=new Date().toISOString()}={}){
 const types=Array.isArray(definition?.objectTypes)?definition.objectTypes:[];
 if(types.length<2||!types.some(type=>type.id===definition.modelId))throw new Error('NOT_MIXED_TYPE_MODEL');
 if(typeof targetVersion!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(targetVersion))throw new Error('TARGET_VERSION_REQUIRED');
 const targetType=types.find(type=>type.id===definition.modelId);
 const working=restoreWorkbenchModelOrSynthesize(definition);
 for(const key of unsupported){
  if((working.working?.[key]??[]).length)throw new Error(`MIXED_MODEL_UNSUPPORTED_${key.toUpperCase()}`);
 }
 if((working.semantics?.items??[]).length||(working.releases??[]).length)throw new Error('MIXED_MODEL_UNSUPPORTED_LIBRARY_CONTENT');
 const extraSections=Object.keys(definition.sections??{}).filter(key=>!['source','snapshot'].includes(key));
 if(extraSections.length)throw new Error('MIXED_MODEL_UNSUPPORTED_SECTIONS:'+extraSections.join(','));
 const objects=Array.isArray(working.working?.objects)?working.working.objects:[];
 const relations=Array.isArray(working.working?.relations)?working.working.relations:[];
 const bindings=Array.isArray(working.working?.bindings)?working.working.bindings:[];
 const typeIds=types.map(type=>type.id).sort(),workingIds=objects.map(object=>object.id).sort();
 if(JSON.stringify(typeIds)!==JSON.stringify(workingIds))throw new Error('MIXED_MODEL_WORKING_OBJECT_MISMATCH');
 const typedRelations=Array.isArray(definition.relationTypes)?definition.relationTypes.map(relation=>relation.id).sort():[];
 const workingRelations=relations.map(relation=>relation.id).sort();
 if(JSON.stringify(typedRelations)!==JSON.stringify(workingRelations))throw new Error('MIXED_MODEL_WORKING_RELATION_MISMATCH');
 const owners=new Map(relations.map(relation=>[relation.id,relationOwner(relation)]));
 if([...owners.values()].some(owner=>!owner||!typeIds.includes(owner)))throw new Error('MIXED_MODEL_UNOWNED_RELATION');
 for(const relation of Array.isArray(definition.relationTypes)?definition.relationTypes:[]){
  const owner=relationOwner(relation);
  if(!owner||owners.get(relation.id)!==owner)throw new Error('MIXED_MODEL_RELATION_OWNER_MISMATCH:'+relation.id);
 }
 const previousRevision=Number.isSafeInteger(definition.sections?.snapshot?.revision)?definition.sections.snapshot.revision:0;
 const built=types.map(type=>{
  const next=structuredClone(working);
  next.working.objects=[structuredClone(objects.find(object=>object.id===type.id))];
  // ADR 0024 §2: a relation type belongs to its source/owning object type. Recognition adopts
  // unowned object candidates without relations, but handle explicit source ownership too.
  next.working.relations=structuredClone(relations.filter(relation=>owners.get(relation.id)===type.id));
  next.working.bindings=structuredClone(bindings.filter(binding=>binding.objectId===type.id));
  const version=type.id===definition.modelId?targetVersion:INITIAL_NEW_TYPE_VERSION;
  const projected=projectOntologyModel(next,{modelId:type.id,version},{revision:previousRevision+1,updatedAt:now});
  const digest=canonicalDigest(projected);
  validateModel(projected,true);
  return {isTarget:type.id===definition.modelId,typeId:type.id,name:typeof type.name==='string'?type.name:type.id,version,digest,definition:projected};
 });
 const target=built.find(item=>item.isTarget);
 const newTypes=built.filter(item=>!item.isTarget);
 return {
  target:{...target,fromModelId:definition.modelId,fromVersion:definition.version,fromDigest:canonicalDigest(definition)},
  newTypes,
  bindings:{target:target.definition.sections.source.working.bindings.length,byType:Object.fromEntries(built.map(item=>[item.typeId,item.definition.sections.source.working.bindings.length]))},
  instances:{note:'Object records are deliberately not rewritten. The target keeps its namespace; each newly split candidate starts with zero objects until its mapping/remap is explicitly run.'},
 };
}

/** Collect object type ids that still need their own model for a split plan. */
export function newTypeModelIds(plan){return plan.newTypes.map(item=>item.typeId);}

const isMain=process.argv[1]&&resolve(process.argv[1])===resolve(import.meta.filename);
if(isMain){
 const [, , inputPath, ...rest]=process.argv;
 if(!inputPath){console.error('usage: tsx tools/ontology-migration/split-adopted-types.mjs <definition.json> [--target-version 1.3] [--out <file>]');process.exit(2);}
 const arg=name=>{const index=rest.indexOf('--'+name);return index>=0?rest[index+1]:undefined;};
 const payload=JSON.parse(await readFile(inputPath,'utf8')),definition=payload.definition??payload;
 const current=arg('target-version')??(()=>{const match=/^(\d+)\.(\d+)$/.exec(definition.version??'');return match?`${match[1]}.${Number(match[2])+1}`:`${definition.version??'1.0'}.1`;})();
 const plan=splitAdoptedTypeModel(definition,{targetVersion:current});
 const out=arg('out');
 if(out)await writeFile(resolve(out),JSON.stringify(plan,null,2)+'\n');
 console.log(JSON.stringify({target:{modelId:plan.target.typeId,version:plan.target.version,fromVersion:plan.target.fromVersion,digest:plan.target.digest},newTypes:plan.newTypes.map(item=>({typeId:item.typeId,version:item.version,digest:item.digest})),bindings:plan.bindings},null,2));
}
