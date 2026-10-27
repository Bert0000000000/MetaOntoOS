import test from 'node:test';
import assert from 'node:assert/strict';
const verifier=await import('../verify-data-center.mjs').catch(error=>{if(error.code==='ERR_MODULE_NOT_FOUND')return {};throw error;});
const password='private-fixture-credentials-32-characters';
const config={workspaceId:'cloud-platform',ontologyKernel:{provider:'neo4j',origin:'http://127.0.0.1:56643',username:'neo4j',password,namespace:'metaontoos_cloud'}};
function fixture({body={data:{values:[[1]]}},publicStatus=401,storage=true}={}){
 const seen=[];
 return {seen,fetchImpl:async(url,options)=>{
  seen.push(url);
  if(url.startsWith('http://127.0.0.1:56643/')){
   assert.equal(options.headers.Authorization,'Basic '+Buffer.from('neo4j:'+password).toString('base64'));
   assert.deepEqual(JSON.parse(options.body),{statement:'RETURN 1 AS ready'});
   return new Response(JSON.stringify(body),{status:202});
  }
  assert.equal(options?.headers?.Authorization,undefined);
  return new Response('{}',{status:publicStatus});
 },sql:async(strings)=>{
  const query=strings.join('?');
  if(query.includes('pg_class'))return storage?[{relrowsecurity:true,relforcerowsecurity:true,can_read:true,can_insert:true,can_update:true}]:[];
  if(query.includes('select id from metaontoos_data.mapping_runs'))return [];
  throw Error('Unexpected SQL probe');
 }};
}
test('release gate verifies authenticated graph, restricted mapping storage and anonymous model denial',async()=>{
 assert.equal(typeof verifier.verifyDataCenter,'function','Data-center release verifier required');
 const io=fixture();
 const receipt=await verifier.verifyDataCenter(config,io);
 assert.deepEqual(receipt,{ontologyAuthenticatedRead:true,mappingStorageReady:true,anonymousSemanticRejected:true});
 assert.deepEqual(io.seen,[
  'http://127.0.0.1:56643/db/neo4j/query/v2',
  'http://127.0.0.1:9080/metaontoos-platform/semantic-data-api/status',
  'http://127.0.0.1:9080/metaontoos-platform/semantic-data-api/mapping/context',
  'http://127.0.0.1:9080/metaontoos-platform/ontology-kernel-api/models',
  'http://127.0.0.1:9080/metaontoos-platform/ontology-kernel-api/models/cloud-check/versions/1']);
 assert.ok(!JSON.stringify(receipt).includes('private-fixture'));
});
test('HTTP success with graph errors or missing mapping storage cannot report ready',async()=>{
 assert.equal(typeof verifier.verifyDataCenter,'function','Data-center release verifier required');
 for(const options of [{body:{errors:[{code:'Neo.ClientError.Security.Unauthorized'}]}},{body:{}},{body:{data:{values:[[0]]}}},{storage:false},{publicStatus:200}]){
  await assert.rejects(()=>verifier.verifyDataCenter(config,fixture(options)));
 }
 await assert.rejects(()=>verifier.verifyDataCenter({...config,ontologyKernel:undefined},fixture()));
});
