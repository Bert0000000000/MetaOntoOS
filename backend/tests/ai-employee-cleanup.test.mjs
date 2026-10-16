import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compileFunction} from 'node:vm';
import {resolve} from 'node:path';

/** Exercise the actual acceptance finalizer without loading its DB/browser/Docker setup. */
async function finalizer(failing){
 const source=(await readFile(new URL('../scripts/verify-ai-employee-accounts.mjs',import.meta.url),'utf8')).replaceAll('\r\n','\n');
 const start=source.lastIndexOf('\nfinally{');assert.ok(start>0);const body=source.slice(start+'\nfinally{'.length,source.lastIndexOf('\n}'));
 const events=[],report={checksCompleted:true,checks:[],cleanup:{}},state={exitCode:undefined};let written;
 const closer=name=>async()=>{events.push(name);if(failing.includes(name))throw Error(name+' private-fixture-material');};
 const sql=async()=>{events.push('users');return [];};sql.end=closer('sql');
 const env={report,process:state,browser:{close:closer('browser')},runtime:{close:closer('runtime')},app:{close:closer('app')},model:{close:closer('model')},
  clean:value=>String(value).replaceAll('private-fixture-material','[redacted]'),dockerRun:async()=>{events.push('ownedDocker');return '';},poolNamespace:'generated-fixture-pool',workspaceId:'employee-accounts-generated-fixture',assert,sql,emails:[],suffix:'fixture',beforeUsers:new Set(),createdUsers:new Map(),provider:async()=>{events.push('users');return {status:200,body:{users:[]}};},
  cleanupWorkspace:async()=>{events.push('workspace');report.cleanup.workspace=true;},inventoryBefore:[],inventory:async()=>{events.push('preservation');return [];},
  privateHashes:async()=>{events.push('private');return [];},beforePrivate:[],privateFiles:[],hash:()=> 'client-hash',readFile:async()=>{events.push('client');return '';},resolve,integration:'fixture-integration',clientSha256:'client-hash',
  execFileSync:()=>{events.push('head');return 'fixture-head';},root:'fixture-root',sourceRevision:'fixture-head',output:'fixture-output',writeFile:async(_path,text)=>{events.push('report');written=JSON.parse(text);},console:{log(){}}};
 await compileFunction('return (async()=>{'+body+'\n})();',Object.keys(env))(...Object.values(env));
 return {events,report:written,state};
}
for(const failing of [['app'],['model'],['sql'],['app','model','sql']])test('actual account finalizer attempts every owned cleanup and writes redacted failure report after '+failing.join('+')+' closer rejection',async()=>{
 const {events,report,state}=await finalizer(failing);for(const name of ['browser','runtime','app','model','ownedDocker','users','workspace','preservation','private','client','head','sql','report'])assert.ok(events.includes(name),'Missing cleanup/report stage '+name);
 assert.ok(events.indexOf('report')>events.indexOf('sql'));assert.equal(state.exitCode,1);assert.equal(report.completed,false);assert.equal(report.cleanup.workspace,true);assert.equal(report.qualifiedExistingDataPreserved,true);
 for(const name of failing)assert.equal(report.cleanup[name+'Error'],name+' [redacted]');assert.equal(JSON.stringify(report).includes('private-fixture-material'),false);
});
test('actual account finalizer writes successful preservation evidence after all clean stages',async()=>{const {report,state}=await finalizer([]);assert.equal(state.exitCode,undefined,JSON.stringify(report.cleanup));assert.equal(report.completed,true);assert.equal(report.cleanup.ownedVolumes,true);assert.equal(report.privateConfigFilesUnchanged,true);});
