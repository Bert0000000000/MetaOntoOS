/** Actual HTTP/GoTrue + PostgreSQL locks + blocked Neo4j writes; no provider mocks. */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {randomBytes} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {root,privateRoot} from './environment.mjs';
import {loadEnvironment} from './verify.mjs';
import {inspectRuntime} from '../ontology-g0/runtime.mjs';
import {Neo4jClient} from '../../backend/src/ontology-kernel/neo4j/client.ts';
const saved=await loadEnvironment(),config=saved.ui,creds=saved.credentials;
const postgres=createRequire(resolve(root,'backend/package.json'))('postgres'),admin=postgres(saved.plan.adminUrl,{max:1,onnotice:()=>{}}),neo=inspectRuntime('neo4j'),graph=new Neo4jClient({origin:neo.metadata.origin,...neo.credentials});
const checks=[],attempt=new Date().toISOString().replace(/[:.]/g,'-');let adminCookie,writerCookie,shared;
const call=async(path,body,cookie=adminCookie)=>{const r=await fetch('http://127.0.0.1:56654'+path,{method:body===undefined?'GET':'POST',headers:{authorization:'Bearer '+config.apiToken,origin:'http://127.0.0.1:56653',cookie:cookie??'','content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};};
const good=async(...args)=>{const r=await call(...args);assert.equal(r.status,200,JSON.stringify(r.body));return r;};
const role=async(grants)=>{shared=(await good('/api/shared/state')).body.state;for(const [action,payload] of [['role-save',{id:'g2-none',name:'g2-none',grants}],['role-publish',{id:'g2-none'}]])shared=(await good('/api/shared/commands',{revision:shared.revision,action,payload})).body.state;};
const grant=(resourceId,actions)=>({resourceId,actions,effect:'allow',recordScope:'all',hiddenFields:[]});
try{
 adminCookie=(await good('/api/auth/login',{email:creds.adminEmail,password:creds.password},null)).cookie;
 const catalog=(await good('/api/data/semantic/catalog')).body,model=catalog.models.find(m=>m.model.modelId==='acceptance_supply').model;
 for(const kind of ['role revocation','logout']){
  await role([grant('ontology',['read','write']),grant('data',['read','write','manage'])]);writerCookie=(await good('/api/auth/login',{email:creds.deniedEmail,password:creds.password},null)).cookie;
  let release,locked,lockError;const ready=new Promise((ok,no)=>{locked=ok;lockError=no;}),hold=new Promise(ok=>release=ok);
  const lock=graph.transaction(async tx=>{await tx.query('MATCH (w:OntoKernelWorkspace {namespace:$namespace,workspaceId:$workspaceId}) SET w.lockVersion=w.lockVersion+0 RETURN w.lockVersion',{namespace:config.ontologyKernel.namespace,workspaceId:config.workspaceId});locked();await hold;}).catch(error=>{lockError(error);throw error;});
  let write,change,writeDone=false,changeDone=false;
  try{
   await ready;const suffix=randomBytes(5).toString('hex'),objectId='lease_'+suffix;
   write=good('/api/ontology/kernel/commands',{operationId:'lease_'+suffix,kind:'putObject',expectedRevision:0,payload:{objectId,model,typeId:'product',values:{name:'真实锁顺序验收 '+kind,price:1}}},writerCookie).then(value=>{writeDone=true;return value;});
   let leaseObserved=false;for(let i=0;i<80;i++){const [row]=await admin`select count(*)::int as count from pg_stat_activity where datname=${saved.plan.databaseName} and usename='metaontoos_ontology_app' and state='idle in transaction'`;if(row.count>0){leaseObserved=true;break;}await delay(50);}assert.ok(leaseObserved,'Real PG authorization lease is held during blocked Graph write');
   await delay(200);assert.equal(writeDone,false,'Graph write must still be blocked by owned Neo4j transaction');
   change=(kind==='logout'?good('/api/auth/logout',{},writerCookie):role([grant('ontology',['read'])])).then(value=>{changeDone=true;return value;});
   await delay(300);assert.equal(changeDone,false,'Revocation/logout must wait for outstanding graph lease');
   release();await lock;const result=await write;assert.equal(result.body.state,'committed');await change;
   assert.equal((await call('/api/data/semantic/objects/'+objectId,undefined,writerCookie)).status,kind==='logout'?401:403);
   assert.equal((await good('/api/data/semantic/objects/'+objectId)).body.revision,1);
   checks.push({name:kind,status:'pass',realPgLeaseObserved:true,changeBlockedUntilGraphCommit:true,subsequentAdmissionDenied:true,objectId});console.log('PASS actual lease ordering: '+kind);
  }finally{release();await lock;await Promise.allSettled([write,change].filter(Boolean));}
 }
}catch(error){checks.push({status:'fail',error:error.message});process.exitCode=1;}
finally{try{if(adminCookie)await role([grant('ontology',['read'])]);}finally{await admin.end();await writeFile(resolve(privateRoot,'lease-'+attempt+'.json'),JSON.stringify({startedAt:attempt,checks},null,2),{flag:'wx'});}}
