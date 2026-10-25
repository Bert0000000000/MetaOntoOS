/** Two real authenticated workspaces sharing the isolated DB and namespace. */
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
import {privateRoot} from './environment.mjs';
import {loadEnvironment,restartBackend} from './verify.mjs';
import {workspaceOverride,experimentConfig,validateEffectiveUi} from './safety.mjs';
const saved=await loadEnvironment(),permit=workspaceOverride(),temporary=experimentConfig(saved,permit),file=resolve(privateRoot,'ui-config.private.json'),original=await readFile(file),config=JSON.parse(original.toString()),attempt=new Date().toISOString().replace(/[:.]/g,'-'),workspaceId=temporary.workspaceId,suffix=workspaceId.slice(-10),email=temporary.auth.bootstrapEmail,checks=[];let changed=false;
const call=async(path,body,cookie)=>{const r=await fetch('http://127.0.0.1:56654'+path,{method:body===undefined?'GET':'POST',headers:{authorization:'Bearer '+config.apiToken,origin:'http://127.0.0.1:56653',cookie:cookie??'','content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};};
const good=async(...args)=>{const r=await call(...args);assert.equal(r.status,200,JSON.stringify(r.body));return r;};
try{
 const originalCookie=(await good('/api/auth/login',{email:saved.credentials.adminEmail,password:saved.credentials.password})).cookie;assert.equal((await good('/api/data/semantic/objects/g2_product',undefined,originalCookie)).body.revision,2);
 validateEffectiveUi(saved,temporary,permit);await writeFile(resolve(privateRoot,'cross-account-'+suffix+'.private.json'),JSON.stringify({workspaceId,email,password:saved.credentials.password},null,2),{flag:'wx'});await writeFile(file,JSON.stringify(temporary,null,2));changed=true;await restartBackend(permit);
 assert.equal((await call('/api/data/semantic/catalog',undefined,originalCookie)).status,401,'Session from original workspace cannot enter other workspace');
 const initialized=await good('/api/auth/initialize',{email,password:saved.credentials.password,bootstrapToken:saved.credentials.bootstrapToken});assert.ok(initialized.cookie);
 assert.deepEqual((await good('/api/data/semantic/catalog',undefined,initialized.cookie)).body.models,[]);assert.equal((await good('/api/data/semantic/objects/g2_product',undefined,initialized.cookie)).body,null);assert.equal((await good('/api/data/semantic/relations/g2_supply',undefined,initialized.cookie)).body,null);
 assert.equal((await call('/api/auth/login',{email:saved.credentials.adminEmail,password:saved.credentials.password})).status,401);
 checks.push({name:'real second GoTrue workspace cannot use first session/account or read its graph',status:'pass',workspaceId,newAccountId:initialized.body.user.id,models:0,objectAbsent:true,relationAbsent:true});
 await writeFile(file,original);changed=false;await restartBackend();assert.equal((await call('/api/data/semantic/catalog',undefined,initialized.cookie)).status,401);assert.equal((await good('/api/data/semantic/objects/g2_product',undefined,originalCookie)).body.revision,2);checks.push({name:'original workspace configuration and session restored with prior graph data',status:'pass'});console.log('PASS two real authenticated workspaces cannot cross-read');
}catch(error){checks.push({status:'fail',error:error.message});process.exitCode=1;}
finally{if(changed){await writeFile(file,original);await restartBackend();}await writeFile(resolve(privateRoot,'cross-workspace-'+attempt+'.json'),JSON.stringify({checks,originalConfigSha256:createHash('sha256').update(original).digest('hex'),restoredConfigSha256:createHash('sha256').update(await readFile(file)).digest('hex')},null,2),{flag:'wx'});}
