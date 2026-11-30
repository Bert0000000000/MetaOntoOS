import {login,makeClient,summarize,save,brief,mask} from './data9-lib.mjs';

const startedAt=new Date().toISOString();
const auth=await login();
const session=await fetch('http://127.0.0.1:3103/metaontoos-platform/auth/session',{headers:{Cookie:auth.cookie,Accept:'application/json'},signal:AbortSignal.timeout(15000)});
const sessionBody=await session.json().catch(()=>null);
const client=makeClient({cookie:auth.cookie});

const paths=[
 '/metaontoos-platform/data-api/integration/connectors',
 '/metaontoos-platform/data-api/integration/connectors/postgresql/sources',
 '/metaontoos-platform/data-api/integration/sources',
 '/metaontoos-platform/data-api/sources',
 '/metaontoos-platform/data-api/connectors',
 '/metaontoos-platform/data-api/integration/datasets',
 '/metaontoos-platform/data-api/integration/schedules',
 '/metaontoos-platform/data-api/integration/schedules/dispatches',
 '/metaontoos-platform/data-api/integration/runs',
 '/metaontoos-platform/data-api/integration/runs?pageSize=5',
 '/metaontoos-platform/data-api/integration/backfills',
 '/metaontoos-platform/data-api/integration/events',
 '/metaontoos-platform/data-api/integration/events/export',
 '/metaontoos-platform/data-api/assets',
 '/metaontoos-platform/data-api/governance',
 '/metaontoos-platform/data-api/operations',
 '/metaontoos-platform/data-api/service-calls',
 '/metaontoos-platform/data-api/services',
 '/metaontoos-platform/data-api/compute/definitions',
 '/metaontoos-platform/data-api/compute/runs',
 '/metaontoos-platform/data-api/metrics',
 '/metaontoos-platform/data-api/columnar',
 '/metaontoos-platform/data-api/notifications',
 '/metaontoos-platform/data-api/metadata-changes/proposals',
 '/metaontoos-platform/data-api/metadata-changes/log',
 '/metaontoos-platform/data-api/metadata-changes/projects',
 '/metaontoos-platform/semantic-data-api/mapping/context',
 '/metaontoos-platform/semantic-data-api/mapping/runs',
];

const results=[];
for(const path of paths){
 const entry=await client.call('GET',path);
 results.push({...summarize(entry),sample:entry.json?brief(entry.json):undefined});
}
await save('01-lists.json',{
 generatedAt:startedAt,
 session:{status:session.status,mode:sessionBody?.mode,principalId:sessionBody?.user?.principalId,accountMasked:mask(sessionBody?.user?.id),expiresAt:sessionBody?.expiresAt,capabilities:sessionBody?.capabilities},
 results,
});
console.log(JSON.stringify({session:{status:session.status,principalId:sessionBody?.user?.principalId},results:results.map(r=>({path:r.path,status:r.status,code:r.code,items:r.items,total:r.total,array:r.array,keys:r.keys,error:r.error}))},null,1));
