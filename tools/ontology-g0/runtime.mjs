import {execFileSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';import {createHash} from 'node:crypto';
import {resolve,relative,isAbsolute} from 'node:path';
export const probeSources=Object.freeze(['fixture.mjs','runtime.mjs','run.mjs','typedb.mjs','neo4j.mjs'].map(name=>`tools/ontology-g0/${name}`));
export async function sourceManifest(root,paths=probeSources){
 const files=[];
 for(const path of [...new Set(paths)].sort()){
  const absolute=resolve(root,path),local=relative(resolve(root),absolute);
  if(!local||isAbsolute(local)||local.startsWith('..'))throw new Error('Source path must stay inside probe root');
  const bytes=await readFile(absolute);files.push({path:local.replaceAll('\\','/'),bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});
 }
 return {algorithm:'sha256',files,sha256:createHash('sha256').update(JSON.stringify(files)).digest('hex')};
}
export const targets=Object.freeze({
 typedb:{origin:'http://127.0.0.1:56641',name:'metaontoos-g0-typedb-20261023',image:'typedb/typedb:3.14.1',port:'8000/tcp',data:'/var/lib/typedb/data'},
 neo4j:{origin:'http://127.0.0.1:56642',name:'metaontoos-g0-neo4j-20261023',image:'neo4j:2026.10.0',port:'7474/tcp',data:'/data'}
});
export function validateTarget(engine,origin,runId){
 const t=targets[engine];if(!t)throw new Error('Unknown G0 engine');const url=new URL(origin),expected=new URL(t.origin);
 if(url.protocol!=='http:'||!['127.0.0.1','localhost'].includes(url.hostname)||url.port!==expected.port||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw new Error('G0 target must be the dedicated loopback origin');
 if(!/^[a-z][a-z0-9_]{0,47}$/.test(runId))throw new Error('Invalid G0 namespace');
 return {engine,origin:url.origin,runId};
}
export function verifyContainer(engine,c){
 const t=targets[engine];if(!t)throw new Error('Unknown G0 engine');
 if(c.Name!==`/${t.name}`||c.Config?.Image!==t.image||c.Config?.Labels?.['io.metaontoos.g0']!=='20261023'||c.Config?.Labels?.['io.metaontoos.g0.engine']!==engine||!c.State?.Running)throw new Error('G0 container identity mismatch');
 if(c.HostConfig?.Memory!==1536*1024*1024||c.HostConfig?.NanoCpus!==1500000000)throw new Error('G0 resource quotas mismatch');
 if(!c.Mounts?.some(m=>m.Type==='volume'&&m.Name===`${t.name}-data`&&m.Destination===t.data))throw new Error('G0 data volume mismatch');
 const port=new URL(t.origin).port,bindings=c.NetworkSettings?.Ports?.[t.port];
 if(!bindings?.length||!bindings.every(p=>p.HostIp==='127.0.0.1'&&p.HostPort===port))throw new Error('G0 port mapping mismatch');
 if(Object.values(c.NetworkSettings?.Ports??{}).flatMap(p=>p??[]).some(p=>p.HostIp!=='127.0.0.1'))throw new Error('G0 unexpected public port');
 return {id:c.Id,image:t.image,imageId:c.Image,name:t.name,origin:t.origin,memory:c.HostConfig.Memory,nanoCpus:c.HostConfig.NanoCpus,volume:`${t.name}-data`};
}
export function inspectRuntime(engine){
 const t=targets[engine];if(!t)throw new Error('Unknown G0 engine');
 const [container]=JSON.parse(execFileSync('docker',['inspect',t.name],{encoding:'utf8',maxBuffer:1024*1024}));
 const metadata=verifyContainer(engine,container);
 const [image]=JSON.parse(execFileSync('docker',['image','inspect',metadata.imageId],{encoding:'utf8',maxBuffer:1024*1024}));
 verifyImage(metadata,image);
 // Test-only credentials stay in memory, never in the evidence metadata.
 const auth=container.Config.Env.find(e=>e.startsWith('NEO4J_AUTH='))?.slice('NEO4J_AUTH='.length);
 const credentials=engine==='neo4j'?{username:auth?.split('/')[0],password:auth?.slice(auth.indexOf('/')+1)}:{username:'admin',password:process.env.G0_TYPEDB_PASSWORD??'password'};
 if(!credentials.username||!credentials.password)throw new Error('G0 local credentials unavailable');
 return {metadata,credentials};
}
export function verifyImage(metadata,image){
 if(image.Id!==metadata.imageId)throw new Error('G0 image metadata does not match the running container image');
 metadata.repoDigests=image.RepoDigests??[];return metadata;
}
