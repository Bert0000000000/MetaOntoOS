import {readFile,writeFile,rename} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {request} from 'node:https';
import {captureStatus} from '../backend/scripts/local-target.mjs';
import {validateDevelopmentConfig} from './development-config.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
try {
  const topology=validateDevelopmentConfig(JSON.parse(await readFile(resolve(root,'development.json'),'utf8')),root);
  const email=process.argv[2]?.trim().toLowerCase();
  if(!email||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw new Error('Supply the approved administrator email.');
  const file=resolve(topology.runtimeRoot,'backend-config.json'),current=JSON.parse(await readFile(file,'utf8'));
  if(current.port!==topology.apiPort||current.workspaceId!==topology.workspaceId||current.operatorId!==topology.operatorId||!current.vaultKey)throw new Error('Fixed runtime configuration does not match the registered environment.');
  const status=captureStatus(),url=new URL(status.API_URL),caFile='D:/Hermes/Runtime/MetaOntoOS/desktop/tls/ca.crt';
  if(url.protocol!=='https:'||url.hostname!=='127.0.0.1'||url.port!=='56421'||url.pathname!=='/')throw new Error('Unexpected Auth target.');
  const anonKey=status.ANON_KEY??status.PUBLISHABLE_KEY,serviceRoleKey=status.SERVICE_ROLE_KEY??status.SECRET_KEY;
  if(!anonKey||!serviceRoleKey)throw new Error('Verified Auth credentials are unavailable.');
  const ca=await readFile(caFile);
  await new Promise((accept,reject)=>{const req=request(new URL('/auth/v1/health',url),{ca,headers:{apikey:anonKey}},res=>{res.resume();res.on('end',()=>res.statusCode===200?accept():reject(new Error('Auth health verification failed.')));});req.on('error',()=>reject(new Error('Auth TLS health verification failed.')));req.setTimeout(8000,()=>req.destroy());req.end();});
  if(current.auth){
    if(current.auth.bootstrapEmail.toLowerCase()!==email||new URL(current.auth.url).origin!==url.origin)throw new Error('Existing Auth configuration differs; it was preserved for review.');
    console.log('Existing account configuration retained; no credentials or bootstrap token were rotated.');
  }else{
    const bootstrapFile=resolve(topology.runtimeRoot,'bootstrap.json');
    let bootstrap;
    try{bootstrap=JSON.parse(await readFile(bootstrapFile,'utf8'));if(bootstrap.email!==email||!/^[A-Za-z0-9_-]{43}$/.test(bootstrap.token))throw new Error('Private initialization file mismatch.');}
    catch(error){if(error.code!=='ENOENT')throw error;bootstrap={email,token:randomBytes(32).toString('base64url'),createdAt:new Date().toISOString()};await writeFile(bootstrapFile,JSON.stringify(bootstrap,null,2),{flag:'wx',mode:0o600});}
    await writeFile(resolve(topology.runtimeRoot,'backend-config.pre-accounts.json'),JSON.stringify(current,null,2),{flag:'wx',mode:0o600});
    const updated={...current,webOrigin:`http://${topology.host}:${topology.platformPort}`,auth:{url:url.origin,anonKey,serviceRoleKey,caFile,bootstrapEmail:email,bootstrapTokenHash:createHash('sha256').update(bootstrap.token).digest('hex')}};
    const temporary=file+'.'+randomUUID()+'.tmp';await writeFile(temporary,JSON.stringify(updated,null,2),{flag:'wx',mode:0o600});await rename(temporary,file);
    console.log('Verified Supabase Auth and its existing CA; private configuration prepared. Administrator password remains unset.');
  }
}catch{console.error('Account configuration failed. Existing credentials and data were preserved; inspect the private target and backup.');process.exitCode=1;}
