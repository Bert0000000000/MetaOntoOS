import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {loadEnvironment,privateRoot,root,json,sha,stamp} from './environment.mjs';
import {canonicalSnapshot} from '../ontology-platform-acceptance/environment.mjs';
import {assertRunning,source} from './runtime.mjs';
const saved=await loadEnvironment(),before=await json(resolve(privateRoot,'canonical-before.json')),after=canonicalSnapshot();
assert.equal(after.tables.length,41);assert.deepEqual(after.tables,before.tables,'FORMAL_DATABASE_CHANGED');
const preserved=await json(resolve(privateRoot,'preserved-before.json'));
for(const {path,sha256}of preserved)assert.equal(sha(await readFile(resolve(root,path))),sha256,'PRESERVED_FILE_CHANGED: '+path);
const prereq=await json(resolve(privateRoot,'controller-prereq.json'));
for(const [path,digest]of Object.entries(prereq.preservedFileHashes))assert.equal(sha(await readFile(resolve(root,path))),digest);
const previous=[];
for(const [file,ports]of [['.local/ontology-platform-acceptance/processes.private.json',{backend:56654,workbench:56653}],['.local/ontology-mapping-acceptance/processes.private.json',{backend:56657,workbench:56656,fixture:56658}]]){
 const record=await json(resolve(root,file));
 for(const own of record.processes){const raw=execFileSync('powershell.exe',['-NoProfile','-Command',`$p=Get-CimInstance Win32_Process -Filter "ProcessId = ${own.pid}"; $l=@(Get-NetTCPConnection -LocalPort ${ports[own.name]} -State Listen -ErrorAction Stop); [pscustomobject]@{pid=$p.ProcessId; executable=$p.ExecutablePath; command=$p.CommandLine; listeners=@($l | Select-Object LocalAddress,OwningProcess)} | ConvertTo-Json -Depth 4 -Compress`],{encoding:'utf8'}),actual=JSON.parse(raw);assert.equal(actual.pid,own.pid);assert.ok(actual.command);assert.ok(actual.listeners.length);assert.ok(actual.listeners.every(l=>l.OwningProcess===own.pid&&['127.0.0.1','::1'].includes(l.LocalAddress)));if(own.executable)assert.equal(actual.executable,own.executable);previous.push({name:own.name,pid:own.pid,port:ports[own.name],executable:actual.executable,commandSha256:sha(actual.command)});}
}
for(const name of ['fixture','backend','workbench'])await assertRunning(name);
const health=[];for(const url of ['http://127.0.0.1:56654/health','http://127.0.0.1:56653/metaontoos-platform/auth/config','http://127.0.0.1:56657/health','http://127.0.0.1:56656/metaontoos-platform/auth/config']){const r=await fetch(url);assert.equal(r.status,200);health.push({url,status:r.status});}
const report={at:new Date().toISOString(),databaseName:saved.plan.databaseName,formalDatabaseUnchanged:true,formalTables:after.tables,preserved,previousProcesses:previous,health,newConfigSha256:sha(await readFile(resolve(privateRoot,'config.private.json'))),source:await source()};
await writeFile(resolve(privateRoot,'preserved-'+stamp()+'.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({formalDatabaseUnchanged:true,formalTableCount:41,preservedFileCount:preserved.length,oldProcessCount:previous.length,oldPreviewsHealthy:true}));
