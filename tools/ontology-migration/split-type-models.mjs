#!/usr/bin/env node
/**
 * ADR 0024 dry run: split one library-shaped model definition into per-object-type models.
 *
 * A type model has `modelId === its single object type id`; relation types are owned by the type
 * whose id appears in one of their roles, and the owned copies narrow that role to the owner while
 * keeping external role targets (for example a domain anchor) intact. Instances are not touched.
 *
 * Usage (the validation module uses TypeScript parameter properties, so run it with tsx):
 *   backend/node_modules/.bin/tsx tools/ontology-migration/split-type-models.mjs <definition.json> [--out <dir>]
 *
 * Without --out the script only validates and prints a summary. With --out it writes
 * `type-models.json` (an array of definitions) and `split-report.json`.
 */
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const validation=await import(pathToFileURL(resolve(import.meta.dirname,'../../backend/src/ontology-kernel/validation.ts')).href);
const {validateModel}=validation;

export function splitTypeModels(library){
 const types=Array.isArray(library?.objectTypes)?library.objectTypes:[];
 const relations=Array.isArray(library?.relationTypes)?library.relationTypes:[];
 return types.map(type=>{
 const owned=[];
  for(const relation of relations){
   // ADR 0024 ownership convention: the first declared role is the owning/source role. A type that
   // only appears in a later (target) role receives the relation as an external reference, not as an
   // owned relation; otherwise a domain anchor would duplicate every membership relation.
   const sourceRole=Array.isArray(relation.roles)?relation.roles[0]:undefined;
   if(!sourceRole||!Array.isArray(sourceRole.objectTypeIds)||!sourceRole.objectTypeIds.includes(type.id))continue;
   const copy=structuredClone(relation);
   copy.roles=copy.roles.map(role=>role.objectTypeIds.includes(type.id)?{...role,objectTypeIds:[type.id]}:role);
   owned.push(copy);
  }
  return {modelId:type.id,version:'1.0',objectTypes:[structuredClone(type)],relationTypes:owned};
 });
}

const [, , inputPath, ...rest]=process.argv;
if(!inputPath){console.error('usage: node tools/ontology-migration/split-type-models.mjs <library-definition.json> [--out <dir>]');process.exit(2);}
const payload=JSON.parse(await readFile(inputPath,'utf8'));
const library=payload.definition??payload;
const models=splitTypeModels(library);
const report={input:inputPath,objectTypes:Array.isArray(library.objectTypes)?library.objectTypes.length:0,relationTypes:Array.isArray(library.relationTypes)?library.relationTypes.length:0,typeModels:models.length,valid:0,invalid:[],relationsAssigned:models.reduce((sum,item)=>sum+item.relationTypes.length,0)};
for(const model of models){
 try{validateModel(model,true);report.valid++;}
 catch(error){report.invalid.push({modelId:model.modelId,code:error?.code??String(error)});}
}
const outIndex=rest.indexOf('--out');
const outDir=outIndex>=0?rest[outIndex+1]:null;
if(outDir){
 await mkdir(outDir,{recursive:true});
 await writeFile(resolve(outDir,'type-models.json'),JSON.stringify(models,null,1));
 await writeFile(resolve(outDir,'split-report.json'),JSON.stringify(report,null,2));
}
console.log(JSON.stringify(report,null,2));
if(report.invalid.length)process.exitCode=1;
