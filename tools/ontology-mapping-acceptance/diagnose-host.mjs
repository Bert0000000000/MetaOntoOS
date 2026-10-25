import {harness,web} from './live.mjs';
import {guardedSql} from './environment.mjs';
const h=await harness();for(const path of ['/api/data/semantic/status','/api/data/semantic/catalog'])console.log('DIRECT',path,JSON.stringify(await h.call(path)));
for(const path of ['/metaontoos-platform/auth/session','/metaontoos-platform/semantic-data-api/status','/metaontoos-platform/semantic-data-api/catalog']){try{const r=await fetch(web+path,{headers:{cookie:h.state.adminCookie,origin:web},signal:AbortSignal.timeout(10000)});console.log('HOST',path,r.status,await r.text());}catch(e){console.log('HOST',path,e.name,e.message,e.cause?.code);}}
for(let i=0;i<3;i++){const t=Date.now(),r=await h.call('/api/auth/accounts');console.log('ACCOUNT_LATENCY',Date.now()-t,r.status);}
console.log(await guardedSql(`SELECT pid,state,wait_event_type,wait_event,extract(epoch from clock_timestamp()-xact_start)::int,left(query,100) FROM pg_stat_activity WHERE datname='${h.saved.plan.databaseName}' AND state<>'idle' ORDER BY xact_start;`));
