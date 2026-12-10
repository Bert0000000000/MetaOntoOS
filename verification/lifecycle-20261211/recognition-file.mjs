#!/usr/bin/env node
// File-assisted ontology lifecycle on the fixed instance: upload -> parse -> AI analyze ->
// use one object candidate to create and publish an ADR 0024 type model -> read it back.
//
// Writes a recognition task and one type model. Set METAONTOOS_ACCEPTANCE_MUTATIONS=true to run.
import {createHash} from 'node:crypto';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
if(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw new Error('Set METAONTOOS_ACCEPTANCE_MUTATIONS=true to run the file-assisted acceptance writes.');
const O='http://127.0.0.1:3103';
const out=resolve('verification/lifecycle-20261211/evidence');
await mkdir(out,{recursive:true});
let cookie='';
for(let i=0;i<10&&!cookie;i++){const l=await fetch(O+'/metaontoos-platform/auth/dev-login',{redirect:'manual'});cookie=(l.headers.getSetCookie?.()??[]).map(c=>c.split(';')[0]).filter(c=>c.startsWith('metaontoos_session=')).join('; ');if(!cookie)await sleep(1200);}
if(!cookie)throw new Error('dev-login did not set a session cookie');
const account=(await (await fetch(O+'/metaontoos-platform/auth/session',{headers:{cookie,accept:'application/json'}})).json()).user.id;
const call=async(path,{method='GET',body}={})=>{for(let attempt=0;attempt<5;attempt++){try{const r=await fetch(O+path,{method,headers:{cookie,'x-metaontoos-account-match':account,accept:'application/json',...(body?{'content-type':'application/json',origin:O}:{})},body:body?JSON.stringify(body):undefined,redirect:'error'});const t=await r.text();let v;try{v=JSON.parse(t);}catch{v=t.slice(0,400);}return {status:r.status,value:v};}catch(error){if(attempt===4)throw error;await sleep(1500);}}};
const fixture=resolve('backend/tests/fixtures/recognition-equipment.xlsx');
const created=await call('/metaontoos-platform/ontology-api/recognition/tasks',{method:'POST',body:{entry:'upload',files:[{name:'recognition-equipment.xlsx',base64:(await readFile(fixture)).toString('base64')}]}});
if(created.status!==200)throw new Error('upload '+created.status+' '+JSON.stringify(created.value).slice(0,400));
let task=created.value;
const analyze=await call(`/metaontoos-platform/ontology-api/recognition/tasks/${encodeURIComponent(task.id)}/analyze`,{method:'POST',body:{revision:task.revision}});
if(analyze.status!==200)throw new Error('analyze '+analyze.status+' '+JSON.stringify(analyze.value).slice(0,400));
for(let attempt=0;attempt<90;attempt++){
 await sleep(2000);
 task=(await call(`/metaontoos-platform/ontology-api/recognition/tasks/${encodeURIComponent(task.id)}`)).value;
 if(['ready','failed','interrupted','cancelled'].includes(task.status))break;
}
if(task.status!=='ready')throw new Error('analysis did not become ready: '+task.status);
const candidate=(task.candidates??[]).find(item=>item.kind==='object');
if(!candidate)throw new Error('analysis produced no object candidate');
const typeId='ot-file-'+createHash('sha256').update(candidate.id).digest('hex').slice(0,8);
const propKey=(property,index)=>{const raw=typeof property.key==='string'&&/^[A-Za-z0-9_]+$/.test(property.key)?property.key:'field_'+(index+1);return raw.toLowerCase();};
const properties=(candidate.definition.properties??[]).map((property,index)=>({id:`${typeId}-${propKey(property,index)}`,kind:property.type??property.kind??'string',required:property.required===true,name:property.name??property.id,key:propKey(property,index),origin:'source'}));
const definition={modelId:typeId,version:'1.0',objectTypes:[{id:typeId,name:candidate.definition.name??'文件识别本体',key:typeof candidate.definition.key==='string'&&/^[A-Za-z0-9_]+$/.test(candidate.definition.key)?candidate.definition.key:'file_created_ontology',description:candidate.definition.description??'',properties}],relationTypes:[],sections:{}};
const saved=await call('/metaontoos-platform/ontology-kernel-api/commands',{method:'POST',body:{operationId:crypto.randomUUID(),expectedRevision:0,kind:'saveModel',payload:definition}});
if(saved.status!==200)throw new Error('save '+saved.status+' '+JSON.stringify(saved.value).slice(0,500));
const revision=saved.value.receipt.revision;
const check=await call(`/metaontoos-platform/ontology-kernel-api/models/${encodeURIComponent(typeId)}/versions/1.0/check`,{method:'POST',body:{expectedRevision:revision}});
const published=await call('/metaontoos-platform/ontology-kernel-api/commands',{method:'POST',body:{operationId:crypto.randomUUID(),expectedRevision:revision,kind:'publishModel',payload:{modelId:typeId,version:'1.0'}}});
const active=await call('/metaontoos-platform/ontology-kernel-api/models/active?typeId='+encodeURIComponent(typeId));
const objects=await call('/metaontoos-platform/semantic-data-api/objects?typeId='+encodeURIComponent(typeId)+'&page=1&pageSize=1');
const evidence={at:new Date().toISOString(),sourceFile:'backend/tests/fixtures/recognition-equipment.xlsx',task:{id:task.id,status:task.status,revision:task.revision,fileStatus:task.files?.[0]?.status,format:task.files?.[0]?.format,sheet:task.files?.[0]?.tables?.[0]?.sheet},candidate:{id:candidate.id,name:candidate.definition.name,properties:properties.map(property=>({id:property.id,name:property.name,type:property.kind}))},type:{modelId:typeId,version:'1.0'},save:{status:saved.status,revision},check:{status:check.status,valid:check.value?.valid,issues:check.value?.issues},publish:{status:published.status,state:published.value?.state,revision:published.value?.receipt?.revision},active:{status:active.status,version:active.value?.definition?.version,published:active.value?.status},objects:{status:objects.status,total:objects.value?.pagination?.total}};
await writeFile(resolve(out,'file-lifecycle-'+typeId+'.json'),JSON.stringify(evidence,null,2));
console.log(JSON.stringify(evidence,null,2));
process.exit(published.status===200&&active.status===200&&active.value?.status==='published'?0:1);
