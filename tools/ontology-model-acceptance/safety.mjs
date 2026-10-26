import {isDeepStrictEqual as equal} from 'node:util';
import {createServer} from 'node:net';
import {win32} from 'node:path';
const reject=()=>{throw Error('MODEL_ACCEPTANCE_REJECTED');};
export const databaseName='metaontoos_personal_ai_146ddc8ebf';
export function guardCheckout(path){if(win32.resolve(path).toLowerCase()!==win32.resolve('C:/Users/houuu/.codex/worktrees/ontology-g0/MetaPlatform-Ontology').toLowerCase())reject();}
export function guardPlan(p){
 if(!p||p.databaseName!==databaseName||!/^[a-f0-9]{10}$/.test(p.suffix)||p.workspaceId!=='g4_model_'+p.suffix||p.namespace!==p.workspaceId||!equal(p.ports,[56660,56661,56662])||!p.runtime?.postgres?.id||!p.runtime?.neo4j?.id)reject();
 for(const [key,role] of [['applicationUrl','metaontoos_ontology_app'],['adminUrl','postgres']]){const u=new URL(p[key]);if(!['postgres:','postgresql:'].includes(u.protocol)||u.hostname!=='127.0.0.1'||u.port!=='56422'||u.pathname!=='/'+databaseName||u.username!==role||!u.password||u.search||u.hash)reject();}return p;
}
export function guardEffective(p,expected,actual,live,hash){
 guardPlan(p);const c=expected;
 if(c.databaseUrl!==p.applicationUrl||c.workspaceId!==p.workspaceId||c.operatorId!=='g4_admin'||c.port!==56661||c.webOrigin!=='http://127.0.0.1:56660'||c.auth?.url!=='https://127.0.0.1:56421'||c.auth.bootstrapEmail!=='g4-admin-'+p.suffix+'@example.com'||c.ontologyKernel?.provider!=='neo4j'||c.ontologyKernel.origin!=='http://127.0.0.1:56642'||c.ontologyKernel.namespace!==p.namespace||!equal(c.dataNetwork,{allowedOrigins:[{origin:'http://127.0.0.1:56662',addresses:['127.0.0.1']}]}))reject();
 if(!equal(expected,actual)||hash!==p.configSha256||!equal(live,p.runtime)||!equal(live.applicationRole,{superuser:false,bypassRls:false}))reject();return actual;
}
export function guardProcess(owned,actual,port){
 if(!Number.isSafeInteger(owned?.pid)||owned.pid<1||owned.pid!==actual?.pid||owned.executable!==actual.executable||!equal(owned.args,actual.args)||!actual.listeners?.length||!actual.listeners.every(v=>v.pid===owned.pid&&['127.0.0.1','::1'].includes(v.address)&&v.port===port))reject();return owned;
}
export async function freePort(port){if(![56660,56661,56662].includes(port))reject();await new Promise((ok,no)=>{const s=createServer();s.once('error',()=>no(Error('MODEL_PORT_OCCUPIED')));s.listen(port,'127.0.0.1',()=>s.close(ok));});}
