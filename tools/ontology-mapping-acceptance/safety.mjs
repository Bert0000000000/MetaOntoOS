import {isDeepStrictEqual as equal} from 'node:util';
import {createServer} from 'node:net';
import {win32} from 'node:path';
import {Server} from 'node:http';
import {createHash,randomBytes} from 'node:crypto';
const reject=()=>{throw new Error('MAPPING_ACCEPTANCE_REJECTED');};
export const databaseName='metaontoos_personal_ai_146ddc8ebf';
const permits=new WeakMap();
function ownListener(server){const address=server instanceof Server&&server.listening&&server.address();if(!address||typeof address==='string'||address.address!=='127.0.0.1'||!Number.isInteger(address.port)||address.port<1024||[3103,3104,56421,56422,56642,56653,56654,56656,56657,56658].includes(address.port))reject();return address;}
export function faultPermit(server){const address=ownListener(server),permit=Object.freeze({kind:'fault'});permits.set(permit,{kind:'fault',server,port:address.port});return permit;}
export function workspacePermit(){const suffix=randomBytes(5).toString('hex'),permit=Object.freeze({kind:'workspace'});permits.set(permit,{kind:'workspace',workspaceId:'g3_cross_'+suffix,email:'g3-cross-'+suffix+'@example.com'});return permit;}
export function permittedConfig(config,permit){const next=structuredClone(config);if(permit===undefined)return next;const value=permits.get(permit);if(!value||config.ontologyKernel.origin!=='http://127.0.0.1:56642')reject();if(value.kind==='fault'){const address=ownListener(value.server);if(address.port!==value.port)reject();next.ontologyKernel.origin='http://127.0.0.1:'+address.port;}else{next.workspaceId=value.workspaceId;next.auth.bootstrapEmail=value.email;}return next;}
export function guardCheckout(path){if(win32.resolve(path).toLowerCase()===win32.resolve('D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology').toLowerCase())reject();}
export function guardAttestation(review,actual){for(const key of ['databaseName','schemaSha256','helperSha256','guardSha256'])if(!actual[key]||review[key]!==actual[key])reject();}
export const atomicMigration=sql=>'BEGIN;\n'+sql+'\nCOMMIT;';
export function guardPlan(p){
 if(!p||p.databaseName!==databaseName||!/^\w{10}$/.test(p.suffix)||!/^[a-f0-9]{10}$/.test(p.suffix)||p.workspaceId!=='g3_mapping_'+p.suffix||p.namespace!=='g3_mapping_'+p.suffix||!equal(p.ports,[56656,56657,56658])||!p.runtime?.postgres?.id||!p.runtime?.neo4j?.id)reject();
 for(const [key,role] of [['applicationUrl','metaontoos_ontology_app'],['adminUrl','postgres']]){const u=new URL(p[key]);if(!['postgres:','postgresql:'].includes(u.protocol)||u.hostname!=='127.0.0.1'||u.port!=='56422'||u.pathname!=='/'+databaseName||u.username!==role||!u.password||u.search||u.hash)reject();}return p;
}
export function guardEffective(p,expected,actual,live,hash,permit){
 guardPlan(p);const c=expected;
 if(c.databaseUrl!==p.applicationUrl||c.workspaceId!==p.workspaceId||c.operatorId!=='g3_admin'||c.port!==56657||c.webOrigin!=='http://127.0.0.1:56656'||c.auth?.url!=='https://127.0.0.1:56421'||c.auth.bootstrapEmail!=='g3-admin-'+p.suffix+'@example.com'||c.ontologyKernel?.provider!=='neo4j'||c.ontologyKernel.origin!=='http://127.0.0.1:56642'||c.ontologyKernel.namespace!==p.namespace||!equal(c.dataNetwork,{allowedOrigins:[{origin:'http://127.0.0.1:56658',addresses:['127.0.0.1']}]}))reject();
 const allowed=permittedConfig(expected,permit),allowedHash=permit===undefined?p.configSha256:createHash('sha256').update(JSON.stringify(allowed,null,2)).digest('hex');
 if(!equal(allowed,actual)||hash!==allowedHash||live.postgres.id!==p.runtime.postgres.id||live.neo4j.id!==p.runtime.neo4j.id||!equal(live.applicationRole,{superuser:false,bypassRls:false}))reject();return actual;
}
export function guardProcess(owned,actual){if(!Number.isSafeInteger(owned?.pid)||owned.pid<1||owned.pid!==actual?.pid||owned.executable!==actual.executable||!equal(owned.args,actual.args))reject();return owned;}
export async function freePort(port){if(![56656,56657,56658].includes(port))reject();await new Promise((ok,no)=>{const s=createServer();s.once('error',()=>no(new Error('MAPPING_PORT_OCCUPIED')));s.listen(port,'127.0.0.1',()=>s.close(ok));});}
export function guardMigration(name,sql){
 if(name!=='0017_data_mapping.sql'||!sql.includes('metaontoos_data.mapping_runs')||/\b(?:CREATE|ALTER|DROP)\s+(?:ROLE|USER|DATABASE|TABLESPACE|SYSTEM)\b|\\(?:connect|c)\b|\b(?:DELETE\s+FROM|TRUNCATE|INSERT\s+INTO|UPDATE)\s+metaontoos_/i.test(sql))reject();
 const objects=[...sql.matchAll(/\bmetaontoos_\w+\.\w+/g)].map(m=>m[0]);if(objects.some(v=>!['metaontoos_data.mapping_runs','metaontoos_ontology.workspaces'].includes(v)))reject();
 if(/\b(?:ALTER\s+TABLE|DROP\s+TABLE|CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?)\s+metaontoos_ontology\.workspaces/i.test(sql))reject();return sql;
}
