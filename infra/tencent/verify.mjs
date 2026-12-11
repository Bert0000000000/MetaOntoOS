import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {verifyDataCenter} from './verify-data-center.mjs';
const require=createRequire(new URL('../../backend/package.json',import.meta.url)),postgres=require('postgres');
const config=JSON.parse(await readFile('/srv/metaontoos/shared/backend-config.json','utf8'));
const sql=postgres(config.databaseUrl,{max:1,onnotice:()=>{}});
const check=(condition,message)=>{if(!condition)throw Error(message);};
try{
 const health=await fetch('http://127.0.0.1:3104/health',{signal:AbortSignal.timeout(10000)});
 check(health.ok&&(await health.json()).ready===true,'Business API readiness failed');
 const metrics=await fetch('http://127.0.0.1:3104/metrics',{headers:{Authorization:'Bearer '+config.apiToken},signal:AbortSignal.timeout(10000)});
 const metricsText=await metrics.text();
 check(metrics.ok&&metricsText.includes('metaontoos_http_requests_total')&&metricsText.includes('metaontoos_process_uptime_seconds'),`Metrics endpoint failed (HTTP ${metrics.status}): ${metricsText.slice(0,200).replace(/\s+/g,' ')}`);
 const website=await fetch('http://127.0.0.1:9080/',{signal:AbortSignal.timeout(10000)});
 check(website.ok&&(await website.text()).includes('<html'),'Website failed');
 const login=await fetch('http://127.0.0.1:9080/login',{signal:AbortSignal.timeout(10000)});
 check(login.ok&&(await login.text()).includes('<html'),'Login page failed');
 const workbench=await fetch('http://127.0.0.1:9080/workbench',{headers:{Accept:'text/html'},redirect:'manual',signal:AbortSignal.timeout(10000)});
 const workbenchLocation=workbench.headers.get('location')??'';
 check(workbench.status===303&&workbenchLocation.startsWith('/login'),`Anonymous workbench navigation did not reach login (HTTP ${workbench.status}, location ${workbenchLocation})`);
 const auth=await fetch('http://127.0.0.1:9080/metaontoos-platform/auth/config',{signal:AbortSignal.timeout(10000)});
 const authConfig=await auth.json();
 check(auth.ok&&authConfig.mode==='account'&&typeof authConfig.bootstrapRequired==='boolean','Account service unavailable');
 const protectedPage=await fetch('http://127.0.0.1:9080/metaontoos-platform/ontology-api/model',{signal:AbortSignal.timeout(10000)});
 check(protectedPage.status===401,'Anonymous business access was not rejected');
 const badOrigin=await fetch('http://127.0.0.1:9080/metaontoos-platform/auth/login',{method:'POST',headers:{Origin:'https://attacker.example','Content-Type':'application/json'},body:'{}'});
 check(badOrigin.status===403,'Cross-origin authentication was not rejected');
 const rollback=Error('probe rollback');
 try{
  await sql.begin(async tx=>{
   const scope='cloud-acceptance-'+randomUUID();
   await tx`select set_config('metaontoos.workspace_id',${scope},true),set_config('metaontoos.operator_id',${config.operatorId},true)`;
   const flags=await tx`select rolsuper,rolbypassrls,rolcreatedb,rolcreaterole from pg_roles where rolname=current_user`;
   check(flags.length===1&&!Object.values(flags[0]).some(Boolean),'Application database role has elevated privileges');
   // The ontology workspace hangs off the shared root by foreign key; create that root first.
   await tx`insert into metaontoos_shared.workspaces(id,operator_id,revision,state) values(${scope},${config.operatorId},0,'{}'::jsonb) on conflict (id) do nothing`;
   await tx`insert into metaontoos_ontology.workspaces(id,operator_id,revision,snapshot) values(${scope},${config.operatorId},0,'{}')`;
   const saved=await tx`select id from metaontoos_ontology.workspaces`;
   check(saved.length===1&&saved[0].id===scope,'Database readback or workspace RLS failed');
   await tx`select set_config('metaontoos.workspace_id','cloud-acceptance-unrelated',true)`;
   check((await tx`select id from metaontoos_ontology.workspaces`).length===0,'Cross-workspace RLS failed');
   throw rollback;
  });
 }catch(error){if(error!==rollback)throw error;}
 const dataCenter=await verifyDataCenter(config,{sql});
 let knowledgeAnn={configured:false};
 if(config.embedding){
  const {dimension,metric,model}=config.embedding,ops=metric==='cosine'?'vector_cosine_ops':metric==='l2'?'vector_l2_ops':'vector_ip_ops';
  const name=`knowledge_embeddings_ann_${dimension}_${metric}`;
  const [index]=await sql`select indexdef from pg_indexes where schemaname='metaontoos_knowledge' and tablename='embeddings' and indexname=${name}`;
  check(index,'Knowledge ANN index missing for the configured embedding model');
  const matches=index.indexdef.includes(`vector(${dimension})`)&&index.indexdef.includes(ops)
   &&index.indexdef.includes(`'${model}'`)&&index.indexdef.includes(`dimension = ${dimension}`)
   &&index.indexdef.includes(`'${metric}'`);
  check(matches,'Knowledge ANN index does not match the configured embedding model');
  knowledgeAnn={configured:true,index:name,indexed:true};
 }
 console.log(JSON.stringify({ready:true,accountMode:true,bootstrapRequired:authConfig.bootstrapRequired,restrictedRole:true,databaseWriteReadback:true,workspaceIsolation:true,crossOriginRejected:true,anonymousRejected:true,...dataCenter,knowledgeAnn}));
}finally{await sql.end();}
