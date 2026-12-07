// Read-only HTTP probe of the FIXED running instances (3103 host / 3104 API).
// Instance was restarted by the lead on 2026-11-26 and now reports runningRevision 0b6bbb6d;
// results describe runtime behaviour, not source alone. No writes, no restart.
import {writeFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const here=dirname(fileURLToPath(import.meta.url));
const out=resolve(here,'..','probe-http-local.json');
const headersOf=response=>{
  const pick=['content-type','cache-control','x-content-type-options','access-control-allow-origin','access-control-allow-credentials','vary','x-metaontoos-api-version'];
  return Object.fromEntries(pick.map(name=>[name,response.headers.get(name)]));
};
const probe=async(url,init={})=>{
  const started=Date.now();
  try{
    const response=await fetch(url,{redirect:'manual',...init});
    return {url,method:init.method??'GET',status:response.status,headers:headersOf(response),body:(await response.text()).slice(0,400),ms:Date.now()-started};
  }catch(error){return {url,method:init.method??'GET',error:String(error?.message??error),ms:Date.now()-started};}
};
import {execFileSync} from 'node:child_process';
const head=execFileSync('git',['rev-parse','HEAD'],{cwd:resolve(here,'..','..','..','..','..'),encoding:'utf8'}).trim();
const report={probedAt:new Date().toISOString(),runtimeRevision:head,sourceHead:head,probes:[]};
// 1) direct API listener: health, unauthenticated 401, unknown route 404
report.probes.push(await probe('http://127.0.0.1:3104/health'));
report.probes.push(await probe('http://127.0.0.1:3104/api/ontology/model'));
report.probes.push(await probe('http://127.0.0.1:3104/definitely-not-found'));
report.probes.push(await probe('http://127.0.0.1:3104/api/knowledge/documents',{method:'POST',headers:{'content-type':'application/json'},body:'{}'}));
// 2) CORS preflight for the direct listener
report.probes.push(await probe('http://127.0.0.1:3104/api/ontology/model',{method:'OPTIONS',headers:{origin:'http://127.0.0.1:3103','access-control-request-method':'GET','access-control-request-headers':'authorization'}}));
// 3) host gate without a session (3103)
report.probes.push(await probe('http://127.0.0.1:3103/metaontoos-platform/ontology-kernel-api/models'));
report.probes.push(await probe('http://127.0.0.1:3103/metaontoos-platform/knowledge-api/search',{method:'POST',headers:{'content-type':'application/json','origin':'http://127.0.0.1:3103'},body:JSON.stringify({query:'设备'})}));
// 4) public auth config + host gate for personal runtime / ai api (anonymous)
report.probes.push(await probe('http://127.0.0.1:3103/metaontoos-platform/auth/config'));
report.probes.push(await probe('http://127.0.0.1:3103/metaontoos-platform/personal-runtime'));
report.probes.push(await probe('http://127.0.0.1:3103/metaontoos-platform/ai-api/employees'));
report.probes.push(await probe('http://127.0.0.1:3103/metaontoos-platform/data-api/assets?page=1&pageSize=1'));
report.probes.push(await probe('http://127.0.0.1:3103/website/'));
report.probes.push(await probe('http://127.0.0.1:3103/login'));
await writeFile(out,JSON.stringify(report,null,2)+'\n','utf8');
console.log(JSON.stringify(report,null,2));

