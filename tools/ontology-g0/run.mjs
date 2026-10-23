import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';import {fileURLToPath} from 'node:url';import {randomUUID} from 'node:crypto';import {execFileSync} from 'node:child_process';
import {parseArgs} from 'node:util';
import {createFixture,summarizeEvidence} from './fixture.mjs';
import {targets,validateTarget,inspectRuntime,sourceManifest} from './runtime.mjs';

if(process.env.METAONTOOS_G0!=='1')throw new Error('Set METAONTOOS_G0=1 to opt into isolated synthetic engine probes');
const {values}=parseArgs({options:{engine:{type:'string',default:'all'},size:{type:'string',default:'100'}}});
const engines=values.engine==='all'?['neo4j','typedb']:[values.engine];
if(engines.some(engine=>!targets[engine]))throw new Error('Unknown engine');
const fixture=createFixture({size:Number(values.size)}),root=fileURLToPath(new URL('../../',import.meta.url));
const runId=`g0_${Date.now().toString(36)}_${randomUUID().slice(0,8)}`,directory=resolve(root,'.local/g0/runs',runId);
const runtimes=Object.fromEntries(engines.map(engine=>{validateTarget(engine,targets[engine].origin,runId);return [engine,inspectRuntime(engine)];}));
await mkdir(directory,{recursive:true});
const source={revision:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),gitStatus:execFileSync('git',['status','--porcelain=v1','--untracked-files=all'],{cwd:root,encoding:'utf8'}).trim(),manifest:await sourceManifest(root)};
source.dirty=Boolean(source.gitStatus);
await writeFile(resolve(directory,'source-manifest.json'),JSON.stringify(source,null,2));
const reports=[];const startedAt=new Date().toISOString();
for(const engine of engines){
 const {metadata,credentials}=runtimes[engine];
 const outputDir=resolve(directory,engine);await mkdir(outputDir,{recursive:true});
 const {probe}=await import(`./${engine}.mjs`);
 let report;
 try{report=await probe({origin:metadata.origin,...credentials,runId,outputDir,fixture});}
 catch(error){report={engine,version:metadata.image,checks:[],error:{code:'PROBE_INTERRUPTED',message:String(error.message).replaceAll(credentials.password,'[REDACTED]')}};}
 report.runtime=metadata;report.assessment=summarizeEvidence(report);
 // Last-line defensive redaction even though adapters are required not to log secrets.
 const safe=JSON.stringify(report,null,2).replaceAll(credentials.password,'[REDACTED]');
 report=JSON.parse(safe);reports.push(report);await writeFile(resolve(outputDir,'result.json'),safe);
 console.log(JSON.stringify({engine,assessment:report.assessment,error:report.error,report:resolve(outputDir,'result.json')}));
}
source.stable=(await sourceManifest(root)).sha256===source.manifest.sha256;
const summary={runId,startedAt,finishedAt:new Date().toISOString(),sourceRevision:source.revision,source,fixture:{materialsPerScope:Number(values.size),models:fixture.models.length,entities:fixture.entities.length,relations:fixture.relations.length,supplies:fixture.supplies.length},quotas:{cpu:1.5,memoryMiB:1536},reports,passed:source.stable&&reports.length===2&&reports.every(r=>r.assessment.passed)};
await writeFile(resolve(directory,'comparison.json'),JSON.stringify(summary,null,2));
await writeFile(resolve(root,'.local/g0/latest.json'),JSON.stringify({runId,directory,comparison:resolve(directory,'comparison.json')},null,2));
console.log(JSON.stringify({runId,directory,passed:summary.passed,classification:'evidence-only; partial cases block production selection'}));
process.exitCode=summary.passed?0:2;
