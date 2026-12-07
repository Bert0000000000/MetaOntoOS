// Read-only reachability check for local dependencies (Postgres, Neo4j, Supabase storage).
import {readFile,writeFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const here=dirname(fileURLToPath(import.meta.url));
const config=JSON.parse(await readFile('D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json','utf8'));
const out={checkedAt:new Date().toISOString(),checks:[]};
const timed=async(name,fn)=>{const started=Date.now();try{out.checks.push({name,ok:true,ms:Date.now()-started,detail:await fn()});}catch(error){out.checks.push({name,ok:false,ms:Date.now()-started,error:String(error?.message??error)});}};

await timed('supabase-auth-health',async()=>{
  const response=await fetch(new URL('/auth/v1/health',config.auth.url),{headers:{apikey:config.auth.anonKey},signal:AbortSignal.timeout(10000)});
  return {status:response.status,body:(await response.text()).slice(0,300)};
});
await timed('object-storage-bucket',async()=>{
  const response=await fetch(`${config.objectStorage.origin}/storage/v1/bucket/${encodeURIComponent(config.objectStorage.bucket)}`,{headers:{authorization:`Bearer ${config.objectStorage.serviceKey}`,apikey:config.objectStorage.serviceKey},signal:AbortSignal.timeout(10000)});
  const text=await response.text();
  return {status:response.status,body:text.slice(0,400)};
});
await timed('object-storage-list',async()=>{
  const response=await fetch(`${config.objectStorage.origin}/storage/v1/object/list/${encodeURIComponent(config.objectStorage.bucket)}`,{method:'POST',headers:{authorization:`Bearer ${config.objectStorage.serviceKey}`,apikey:config.objectStorage.serviceKey,'content-type':'application/json'},body:JSON.stringify({prefix:'',limit:3}),signal:AbortSignal.timeout(10000)});
  const text=await response.text();
  return {status:response.status,count:(()=>{try{return JSON.parse(text).length;}catch{return null;}})(),body:text.slice(0,400)};
});
await timed('neo4j-http',async()=>{
  const response=await fetch(config.ontologyKernel.origin+'/',{redirect:'manual',signal:AbortSignal.timeout(10000)});
  return {status:response.status,location:response.headers.get('location')};
});
await writeFile(resolve(here,'..','deps-health.json'),JSON.stringify(out,null,2)+'\n','utf8');
console.log(JSON.stringify(out,null,2));
