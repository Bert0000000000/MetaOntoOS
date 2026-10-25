import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {harness,mapping,integration} from './live.mjs';
import {privateRoot,stamp,guardedSql} from './environment.mjs';
import {source,assertRunning} from './runtime.mjs';
const h=await harness(),report={startedAt:new Date().toISOString(),checks:[]};
try{
 await assertRunning('backend');await assertRunning('workbench');
 const graphBefore=await h.graphRows('MATCH (r:OntoKernelObjectRevision {namespace:$namespace,workspaceId:$workspaceId}) WHERE r.sourceJson IS NOT NULL RETURN r.objectId AS id,r.revision AS revision,r.sourceJson AS source ORDER BY id,revision');
 assert.equal(new Set(graphBefore.map(r=>r.id)).size,2);assert.ok(graphBefore.length>=8);
 for(const id of h.state.objects){const current=await h.good('/api/data/semantic/objects/'+id),history=await h.good('/api/data/semantic/objects/'+id+'?revision=1'),limitedCurrent=await h.good('/api/data/semantic/objects/'+id,undefined,h.state['g3-readerCookie']),limitedHistory=await h.good('/api/data/semantic/objects/'+id+'?revision=1',undefined,h.state['g3-readerCookie']);assert.ok(current.revision>=4);assert.equal(history.source.runId,h.state.goodSync.id);assert.equal(Object.hasOwn(limitedCurrent.values,'price'),false);assert.equal(Object.hasOwn(limitedHistory.values,'price'),false);for(const value of [current,history,limitedCurrent,limitedHistory]){assert.equal(Object.hasOwn(value.source,'keyDigest'),false);assert.equal(JSON.stringify(value).includes('SYNTHETIC-'),false);}}
 const old=await h.good(mapping+'/runs/'+h.state.goodCheck.id),reconciled=await h.good(mapping+'/runs/'+old.id+'/reconcile',{revision:old.revision});assert.equal(reconciled.state,'committed');assert.deepEqual(await h.graphRows('MATCH (r:OntoKernelObjectRevision {namespace:$namespace,workspaceId:$workspaceId}) WHERE r.sourceJson IS NOT NULL RETURN r.objectId AS id,r.revision AS revision,r.sourceJson AS source ORDER BY id,revision'),graphBefore);
 assert.deepEqual(await h.good(integration+'/datasets/'+h.state.dataset.id+'/rows?runId='+h.state.badSync.id),h.state.badRows);
 const trigger=await guardedSql(`SELECT count(*) FROM pg_trigger WHERE tgname='g3_mapping_fail_${h.saved.plan.suffix}';`);assert.equal(trigger.trim(),'0');
 report.checks.push({name:'restart-durable source history, field projection, historical reconciliation and raw snapshot',status:'pass',sourceObjectCount:2,sourceRevisionCount:graphBefore.length,reconciled,ownedFaultTriggerCount:0});report.status='pass';
}catch(e){report.status='fail';report.error=e.message;throw e;}
finally{report.source=await source();report.endedAt=new Date().toISOString();await writeFile(resolve(privateRoot,'durable-'+stamp()+'.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({status:report.status,checks:report.checks}));}
