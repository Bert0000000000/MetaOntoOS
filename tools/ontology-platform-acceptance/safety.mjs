import {writeFile} from 'node:fs/promises';
import {isDeepStrictEqual} from 'node:util';
import {randomBytes} from 'node:crypto';
import {Server} from 'node:http';
import {guardEnvironment,guardAuthOrigin} from './environment.mjs';
import {targets} from '../ontology-g0/runtime.mjs';
const permits=new WeakMap(),reject=()=>{throw new Error('UI_CONFIGURATION_REJECTED');};
function ownedAddress(server){if(!(server instanceof Server))reject();const address=server.listening&&server.address();if(!address||typeof address==='string'||address.address!=='127.0.0.1'||!Number.isInteger(address.port)||address.port<1024||[3103,3104,56653,56654,56421,56422,56642].includes(address.port))reject();return address;}
export function faultTransportOverride(server){const address=ownedAddress(server),permit=Object.freeze({kind:'fault'});permits.set(permit,{kind:'fault',server,port:address.port});return permit;}
export function workspaceOverride(){const suffix=randomBytes(5).toString('hex'),permit=Object.freeze({kind:'workspace'});permits.set(permit,{kind:'workspace',workspaceId:'g2_cross_'+suffix,bootstrapEmail:'g2-cross-'+suffix+'@example.com'});return permit;}
export function experimentConfig(saved,permit){
 const next=structuredClone(saved.ui);if(permit===undefined)return next;
 const allowed=permits.get(permit);if(!allowed)reject();
 if(allowed.kind==='fault'){const address=ownedAddress(allowed.server);if(address.port!==allowed.port)reject();next.ontologyKernel.origin='http://127.0.0.1:'+address.port;}
 else{next.workspaceId=allowed.workspaceId;next.auth.bootstrapEmail=allowed.bootstrapEmail;}
 return next;
}
export function validateEffectiveUi(saved,actual,permit){
 try{
  guardEnvironment(saved.plan);const expected=saved.ui,suffix=saved.plan.databaseName.slice(-10);
  if(expected.databaseUrl!==saved.plan.applicationUrl||expected.workspaceId!=='g2_ui_'+suffix||expected.operatorId!=='g2_admin'||expected.port!==56654||expected.webOrigin!=='http://127.0.0.1:56653'||expected.auth.bootstrapEmail!=='g2-admin-'+suffix+'@example.com'||expected.ontologyKernel.namespace!=='g2_'+suffix||expected.ontologyKernel.origin!==targets.neo4j.origin||expected.ontologyKernel.provider!=='neo4j')reject();
  guardAuthOrigin(expected.auth.url);if(!isDeepStrictEqual(actual,experimentConfig(saved,permit)))reject();return actual;
 }catch{reject();}
}
export async function finishRegressionReport(report,path){await writeFile(path,JSON.stringify(report,null,2));if(report.results.some(result=>result.code!==0||result.signal))throw new Error('REGRESSION_FAILED: completed attempt receipt retained');return report;}
