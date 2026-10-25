import {harness} from './live.mjs';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {privateRoot,stamp} from './environment.mjs';
const h=await harness(),measure=async path=>{const t=Date.now(),r=await h.call(path);return {path,ms:Date.now()-t,status:r.status};};
const serial=[];for(const path of ['/api/auth/accounts','/api/data/semantic/status','/api/data/semantic/catalog','/api/data/semantic/mapping/runs?page=1&pageSize=20'])serial.push(await measure(path));
const concurrent=await Promise.all(['/api/auth/accounts','/api/data/semantic/status','/api/data/semantic/catalog','/api/data/semantic/mapping/runs?page=1&pageSize=20'].map(measure));
const report={at:new Date().toISOString(),serial,concurrent,gateTimeoutMs:2000};await writeFile(resolve(privateRoot,'gate-latency-'+stamp()+'.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
