#!/usr/bin/env node
// ADR 0024 "adopt and link an existing object" (link-existing) end-to-end:
// target type -> upload/analyze -> register file sources into the type draft -> link-existing
// adoption -> promote the draft into version 1.1 and publish -> read the active definition back.
//
// Writes one recognition task and one target type model. Set
// METAONTOOS_ACCEPTANCE_MUTATIONS=true to run.
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
if(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw new Error('Set METAONTOOS_ACCEPTANCE_MUTATIONS=true to run the link-existing acceptance writes.');
const O='http://127.0.0.1:3103';
const out=resolve('verification/lifecycle-20261211/evidence');
await mkdir(out,{recursive:true});
let cookie='';
for(let i=0;i<10&&!cookie;i++){const l=await fetch(O+'/metaontoos-platform/auth/dev-login',{redirect:'manual'});cookie=(l.headers.getSetCookie?.()??[]).map(c=>c.split(';')[0]).filter(c=>c.startsWith('metaontoos_session=')).join('; ');if(!cookie)await sleep(1200);}
if(!cookie)throw new Error('dev-login did not set a session cookie');
const account=(await (await fetch(O+'/metaontoos-platform/auth/session',{headers:{cookie,accept:'application/json'}})).json()).user.id;
const call=async(path,{method='GET',body}={})=>{for(let attempt=0;attempt<5;attempt++){try{const r=await fetch(O+path,{method,headers:{cookie,'x-metaontoos-account-match':account,accept:'application/json',...(body?{'content-type':'application/json',origin:O}:{})},body:body?JSON.stringify(body):undefined,redirect:'error'});const t=await r.text();let v;try{v=JSON.parse(t);}catch{v=t.slice(0,400);}return {status:r.status,value:v};}catch(error){if(attempt===4)throw error;await sleep(1200);}}};
const run=process.env.ACCEPTANCE_RUN??new Date().toISOString().replace(/[-:.TZ]/g,'').slice(0,12);
const typeId=('ot-link-'+run).toLowerCase().slice(0,128),version='1.0';
const prop=(key,name,kind='string',required=false)=>({id:`${typeId}-${key}`,kind,required,name,key,origin:'source'});
const definition={modelId:typeId,version,objectTypes:[{id:typeId,name:'设备关联验收',key:'device_link_acceptance',description:'link-existing 验收目标类型',properties:[prop('code','设备编码','string',true),prop('name','设备名称'),prop('location','位置编码')]}],relationTypes:[],sections:{}};
const save=await call('/metaontoos-platform/ontology-kernel-api/commands',{method:'POST',body:{operationId:crypto.randomUUID(),expectedRevision:0,kind:'saveModel',payload:definition}});
if(save.status!==200)throw new Error('save '+save.status+' '+JSON.stringify(save.value).slice(0,400));
const publish=await call('/metaontoos-platform/ontology-kernel-api/commands',{method:'POST',body:{operationId:crypto.randomUUID(),expectedRevision:save.value.receipt.revision,kind:'publishModel',payload:{modelId:typeId,version}}});
if(publish.status!==200)throw new Error('publish '+publish.status+' '+JSON.stringify(publish.value).slice(0,400));
const active=await call('/metaontoos-platform/ontology-kernel-api/models/active?typeId='+encodeURIComponent(typeId));
const activeRevision=active.value.revision;

const fixture=resolve('backend/tests/fixtures/recognition-equipment.xlsx');
const upload=await call('/metaontoos-platform/ontology-api/recognition/tasks',{method:'POST',body:{entry:'upload',files:[{name:'recognition-equipment.xlsx',base64:(await readFile(fixture)).toString('base64')}]}});
if(upload.status!==200)throw new Error('upload '+upload.status+' '+JSON.stringify(upload.value).slice(0,400));
let task=upload.value;
const analyze=await call(`/metaontoos-platform/ontology-api/recognition/tasks/${task.id}/analyze`,{method:'POST',body:{revision:task.revision}});
if(analyze.status!==200)throw new Error('analyze '+analyze.status+' '+JSON.stringify(analyze.value).slice(0,400));
for(let i=0;i<90;i++){await sleep(2000);task=(await call(`/metaontoos-platform/ontology-api/recognition/tasks/${task.id}`)).value;if(['ready','failed','interrupted','cancelled'].includes(task.status))break;}
if(task.status!=='ready')throw new Error('analysis did not become ready: '+task.status);
const candidate=(task.candidates??[]).find(item=>item.kind==='object');
if(!candidate)throw new Error('analysis produced no object candidate');
const candidateProps=(candidate.definition.properties??[]).map(p=>({id:p.id,name:p.name,type:p.type??p.kind}));
const file=task.files.find(f=>f.status==='parsed'),sheet=file.tables[0].sheet;

const context=await call('/metaontoos-platform/ontology-api/modeling/registration-context?typeId='+encodeURIComponent(typeId));
if(context.status!==200)throw new Error('registration context '+context.status+' '+JSON.stringify(context.value).slice(0,400));
const registration=await call('/metaontoos-platform/data-api/registrations',{method:'POST',body:{requestId:crypto.randomUUID(),taskId:task.id,taskRevision:task.revision,typeId,modelRevision:context.value.modelRevision,modelDigest:context.value.modelDigest,workspaceRevision:context.value.workspaceRevision??context.value.revision,files:[{fileId:file.id,sheets:[sheet],includeDocument:false}]}});
if(registration.status!==200)throw new Error('registration '+registration.status+' '+JSON.stringify(registration.value).slice(0,500));
const draftVersion=registration.value.kernel?.version;
if(!draftVersion)throw new Error('registration returned no kernel draft version');

const targetProps=definition.objectTypes[0].properties;
const mappings=candidateProps.map((p,index)=>({candidatePropertyId:p.id,targetPropertyId:targetProps[index]?.id??targetProps[targetProps.length-1].id,sourceField:p.name}));
const adoption=await call('/metaontoos-platform/ontology-kernel-api/commands',{method:'POST',body:{operationId:crypto.randomUUID(),expectedRevision:activeRevision,kind:'adoptRecognitionCandidates',payload:{modelId:typeId,taskId:task.id,expectedModelRevision:activeRevision,candidates:[{candidateId:candidate.id,decision:'adopt',mode:'link-existing',targetObjectId:typeId,sources:[{fileId:file.id,sheet,sourceKey:'设备编码',mappings}]}]}}});
if(adoption.status!==200||adoption.value.state!=='committed')throw new Error('adoption '+adoption.status+' '+JSON.stringify(adoption.value).slice(0,500));

const draft=await call(`/metaontoos-platform/ontology-kernel-api/models/${encodeURIComponent(typeId)}/versions/${encodeURIComponent(draftVersion)}`);
if(draft.status!==200)throw new Error('draft read '+draft.status);
const draftSource=draft.value.definition.sections?.source;
if(!draftSource?.sources?.length||!draftSource.working?.bindings?.length)throw new Error('adoption draft has no registered source/binding');

const nextVersion='1.1';
const promote=await call('/metaontoos-platform/ontology-kernel-api/commands',{method:'POST',body:{operationId:crypto.randomUUID(),expectedRevision:0,kind:'saveModel',payload:{...draft.value.definition,version:nextVersion}}});
if(promote.status!==200)throw new Error('promote '+promote.status+' '+JSON.stringify(promote.value).slice(0,500));
const promotePublish=await call('/metaontoos-platform/ontology-kernel-api/commands',{method:'POST',body:{operationId:crypto.randomUUID(),expectedRevision:promote.value.receipt.revision,kind:'publishModel',payload:{modelId:typeId,version:nextVersion}}});
if(promotePublish.status!==200)throw new Error('promote publish '+promotePublish.status+' '+JSON.stringify(promotePublish.value).slice(0,500));
const finalActive=await call('/metaontoos-platform/ontology-kernel-api/models/active?typeId='+encodeURIComponent(typeId));
const finalDefinition=finalActive.value?.definition,finalSource=finalDefinition?.sections?.source;
const evidence={at:new Date().toISOString(),taskId:task.id,targetType:typeId,activeRevision,draftVersion,candidate:{id:candidate.id,properties:candidateProps},registration:{status:registration.status,taskRevision:registration.value.taskRevision,modelVersion:registration.value.modelVersion},adoption:{status:adoption.status,state:adoption.value.state,receipt:adoption.value.receipt},draft:{version:draft.value.definition.version,status:draft.value.status,sources:draftSource.sources.length,bindings:draftSource.working.bindings.length,mappings:draftSource.working.bindings[0]?.mappings?.length},promotion:{version:nextVersion,status:finalActive.value?.status,sources:finalSource?.sources?.length,bindings:finalSource?.working?.bindings?.length,mappings:finalSource?.working?.bindings?.[0]?.mappings?.length},sourceFile:file.name,sheet};
await writeFile(resolve(out,'link-existing-'+typeId+'.json'),JSON.stringify(evidence,null,2));
console.log(JSON.stringify(evidence,null,2));
process.exit(finalActive.status===200&&finalActive.value.status==='published'&&finalDefinition.version===nextVersion&&finalSource?.sources?.length&&finalSource?.working?.bindings?.length?0:1);
