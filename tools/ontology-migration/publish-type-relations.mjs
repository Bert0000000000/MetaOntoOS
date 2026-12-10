#!/usr/bin/env node
/**
 * ADR 0024 migration step 2: publish each type's relation set as its next type version.
 *
 * The running backend (1ebc1c4d) still closes relation roles inside one model, so the type models
 * were seeded at `1.0` without relations. This script talks to the Neo4j kernel directly through
 * the ADR 0024 service/validation in the working tree, which allows a type model to reference other
 * object types in the library, and publishes `1.1` with the owned relations.
 *
 * Usage (tsx is required for the kernel TypeScript modules):
 *   backend/node_modules/.bin/tsx tools/ontology-migration/publish-type-relations.mjs <type-models.json> [--report file] [--limit N]
 */
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const root=resolve(import.meta.dirname,'../..');
const {Neo4jKernelStore}=await import(pathToFileURL(resolve(root,'backend/src/ontology-kernel/neo4j/store.ts')).href);
const {OntologyKernelService}=await import(pathToFileURL(resolve(root,'backend/src/ontology-kernel/service.ts')).href);

const config=JSON.parse(await readFile('D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json','utf8'));
const workspaceId=config.workspaceId;
const store=new Neo4jKernelStore(config.ontologyKernel);
await store.initialize();
// A migration runs with the operator's authority; validation and digest checks still apply.
const authorizer=async()=>({revision:'0'});
const service=new OntologyKernelService(store,authorizer);
const actor={principalId:config.operatorId??'migration'};

const [, , inputPath, ...rest]=process.argv;
if(!inputPath){console.error('usage: tsx publish-type-relations.mjs <type-models.json> [--report file] [--limit N]');process.exit(2);}
const reportIndex=rest.indexOf('--report');
const reportPath=reportIndex>=0?rest[reportIndex+1]:null;
const limitIndex=rest.indexOf('--limit');
const limit=limitIndex>=0?Number(rest[limitIndex+1]):Infinity;
const definitions=JSON.parse(await readFile(inputPath,'utf8'));
const targets=definitions.filter(item=>Array.isArray(item.relationTypes)&&item.relationTypes.length>0);

const report={startedAt:new Date().toISOString(),workspaceId,candidates:targets.length,processed:0,published:0,skipped:0,failed:[]};
for(const definition of targets.slice(0,limit)){
 const modelId=definition.modelId,version='1.1';
 try{
  const current=await store.transaction(workspaceId,false,tx=>tx.getModel({modelId,version}));
  if(current?.status==='published'){report.skipped++;continue;}
  let revision=current?.revision;
  if(revision===undefined){
   const saved=await service.execute(actor,{workspaceId,operationId:`adr0024:${modelId}:1.1:save`,expectedRevision:0,kind:'saveModel',payload:{modelId,version,objectTypes:definition.objectTypes,relationTypes:definition.relationTypes}});
   if(saved.state!=='committed')throw Error(`save ${saved.state} ${saved.code??''}`);
   revision=saved.receipt.revision;
  }
  const published=await service.execute(actor,{workspaceId,operationId:`adr0024:${modelId}:1.1:publish`,expectedRevision:revision,kind:'publishModel',payload:{modelId,version}});
  if(published.state!=='committed')throw Error(`publish ${published.state} ${published.code??''}`);
  report.published++;
 }catch(error){report.failed.push({modelId,code:error?.code??null,message:String(error?.message??error).slice(0,200)});}
 report.processed++;
 if(report.processed%25===0)console.error(`progress ${report.processed}/${Math.min(targets.length,limit)} published=${report.published} failed=${report.failed.length}`);
}

report.finishedAt=new Date().toISOString();
const text=JSON.stringify(report,null,2);
if(reportPath)await writeFile(reportPath,text);
console.log(text);
if(report.failed.length)process.exitCode=1;
