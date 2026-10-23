import { performance } from 'node:perf_hooks';
import { mkdir, writeFile } from 'node:fs/promises';

// Query API errors are meaningful even when the HTTP response is 202.
export async function query({ origin, username, password }, statement, parameters = {}) {
  const response = await fetch(`${origin}/db/neo4j/query/v2`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json',
      Authorization: `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}` },
    body: JSON.stringify({ statement, parameters }), signal: AbortSignal.timeout(60000),
  });
  const body = await response.json();
  if (!response.ok || body.errors?.length) {
    const error=new Error(`Neo4j query rejected: ${body.errors?.map(e => e.code).join(',') || response.status}`);
    error.neo4jCodes=body.errors?.map(e=>e.code) || [];
    throw error;
  }
  return body.data?.values || [];
}

export async function expectUniqueConstraintFailure(write) {
  try {await write();} catch(error) {
    if(error.neo4jCodes?.length===1&&error.neo4jCodes[0]==='Neo.ClientError.Schema.ConstraintValidationFailed')return true;
    throw error;
  }
  throw new Error('Duplicate identity accepted');
}

export function verifyObjectPage(rows, expectedEntities) {
  const expected=expectedEntities.map(e=>[e.key,e.name,e.value]);
  if(JSON.stringify(rows)!==JSON.stringify(expected))throw new Error('Object property pagination oracle mismatch');
}

export function verifyRestoredGraph({nodes,edges,restoredNodes,restoredEdges,runId,restoreId}) {
  const ids=new Map(nodes.map(([id],index)=>[id,index]));
  const props=(p,restored=false)=>Object.fromEntries(Object.entries(p).filter(([k])=>!restored||k!=='g0ExportIndex').map(([k,v])=>[k,k==='run'&&(v===runId||v===restoreId)?runId:v]).sort(([a],[b])=>a.localeCompare(b)));
  const sorted=rows=>rows.map(JSON.stringify).sort();
  const expectedNodes=nodes.map(([,labels,p],index)=>[index,[...labels].sort(),props(p)]);
  const actualNodes=restoredNodes.map(([index,labels,p])=>[index,[...labels].sort(),props(p,true)]);
  const expectedEdges=edges.map(([a,t,p,b])=>[ids.get(a),t,props(p),ids.get(b)]);
  const actualEdges=restoredEdges.map(([a,t,p,b])=>[a,t,props(p),b]);
  if(JSON.stringify(sorted(expectedNodes))!==JSON.stringify(sorted(actualNodes))||JSON.stringify(sorted(expectedEdges))!==JSON.stringify(sorted(actualEdges)))throw new Error('Export/import graph property fidelity mismatch');
}

export async function probe({ origin, username, password, runId, outputDir, fixture }) {
  const url = new URL(origin);
  if (url.protocol!=='http:' || !['127.0.0.1','localhost'].includes(url.hostname) || url.port!=='56642' || url.username || url.password || url.pathname!=='/' || url.search || url.hash) throw new Error('G0 requires the dedicated Neo4j target http://127.0.0.1:56642');
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(runId)) throw new Error('Invalid runId');
  const options = { origin, username, password };
  const q = (s, p = {}) => query(options, s, { run: runId, ...p });
  const checks = [];
  const add = (id, status, layer, summary, evidence) => checks.push({ id, status, layer, summary, evidence });
  const assert = (v, message) => { if (!v) throw new Error(message); };
  const attempt = async (id, layer, fn) => { try { await fn(); } catch (e) {
    const safeError=String(e.message).split(password || '\0').join('[REDACTED]').slice(0,500);
    add(id, 'fail', layer, safeError, {error:safeError});
  } };
  const began = new Date().toISOString();
  const existing=await q('MATCH (n {run:$run}) RETURN count(n)');
  if(existing[0]?.[0]!==0)throw new Error('G0 run namespace already exists; choose a fresh runId');
  const restoreExisting=await q('MATCH (n {run:$restore}) RETURN count(n)',{restore:`${runId}-restore`});
  if(restoreExisting[0]?.[0]!==0)throw new Error('G0 restore namespace already exists; choose a fresh runId');
  await q('CREATE CONSTRAINT g0_entity_identity IF NOT EXISTS FOR (n:G0Entity) REQUIRE (n.run,n.key) IS UNIQUE');
  await q('CREATE CONSTRAINT g0_operation_identity IF NOT EXISTS FOR (n:G0Operation) REQUIRE (n.run,n.id) IS UNIQUE');
  await q('UNWIND $rows AS row CREATE (n:G0Entity) SET n=row, n.run=$run', { rows: fixture.entities });
  await q('UNWIND $rows AS row MATCH (a:G0Entity {run:$run,key:row.from}), (b:G0Entity {run:$run,key:row.to}) CREATE (a)-[r:G0_COMPOSITION]->(b) SET r=row,r.run=$run', { rows: fixture.relations });
  await q('UNWIND $rows AS row CREATE (m:G0Model) SET m=row,m.run=$run', { rows: fixture.models });
  await attempt('V1', 'mixed', async () => {
    const accepted = await q('CREATE (a:G0Invalid {run:$run,kind:"supplier"})-[r:G0_INVALID_ROLE]->(b:G0Invalid {run:$run,kind:"supplier"}) RETURN count(r)');
    assert(accepted[0][0] === 1, 'Native role-gap experiment failed');
    // The prototype explicitly validates the ternary role contract before writing.
    const validate = roles => ['supplier','material','product'].every(k => roles[k]?.kind === k);
    assert(!validate({ supplier:{kind:'product'}, material:{kind:'material'}, product:{kind:'product'} }), 'Invalid role accepted by prototype');
    let written = 0;
    for (const row of fixture.supplies) {
      const roles = Object.fromEntries(['supplier','material','product'].map(k => [k,fixture.entities.find(e=>e.key === row[k])]));
      assert(validate(roles), 'Fixture supply role mismatch');
      await q('MATCH (s:G0Entity {run:$run,key:$s}),(m:G0Entity {run:$run,key:$m}),(p:G0Entity {run:$run,key:$p}) CREATE (r:G0Supply {run:$run,id:$id}) CREATE (r)-[:SUPPLIER]->(s),(r)-[:MATERIAL]->(m),(r)-[:PRODUCT]->(p)', { s:row.supplier,m:row.material,p:row.product,id:row.id }); written++;
    }
    add('V1','partial','mixed','Native graph accepts invalid roles; prototype validates supply participants; cardinality enforcement remains incomplete',{nativeInvalidRoleAccepted:true,ternaryRelations:written,prototypeInvalidRoleRejected:true});
  });
  await attempt('V2','mixed',async()=>{
    const rejected=await expectUniqueConstraintFailure(()=>q('CREATE (:G0Entity {run:$run,key:$key})',{key:fixture.entities[0].key}));
    const identityReadback=await q('MATCH (n:G0Entity {run:$run,key:$key}) RETURN count(n)',{key:fixture.entities[0].key});
    assert(identityReadback[0]?.[0]===1,'Duplicate identity readback count is not one');
    await q('CREATE (:G0Counter {run:$run,value:0})');
    const cas=()=>q('MATCH (n:G0Counter {run:$run}) SET n.lock=coalesce(n.lock,0)+1 WITH n WHERE n.value=0 SET n.value=1 RETURN n.value');
    const results=await Promise.all([cas(),cas()]);
    assert(results.flat().length===1,'CAS did not admit exactly one writer');
    add('V2','partial','mixed','Native unique identity and locked compare-and-set verified; general role cardinality not implemented',{duplicateRejected:rejected,identityReadbackCount:identityReadback[0][0],successfulWriters:results.filter(x=>x.length).length});
  });
  await attempt('V3','platform',async()=>{
    await q('MATCH (m:G0Model {run:$run,workspace:"g0_a",version:2}) SET m.draftNote="edited"');
    const old=await q('MATCH (m:G0Model {run:$run,workspace:"g0_a",version:1}) RETURN m.state,m.draftNote');
    assert(old[0]?.[0]==='published'&&old[0][1]===null,'Draft polluted published model');
    await q('MATCH (old:G0Model {run:$run,workspace:"g0_a",version:1}),(next:G0Model {run:$run,workspace:"g0_a",version:2}) SET old.state="retired",next.state="published"');
    const published=await q('MATCH (m:G0Model {run:$run,workspace:"g0_a",state:"published"}) RETURN m.version');assert(published.length===1&&published[0][0]===2,'Publish scope mismatch');
    await q('MATCH (m:G0Model {run:$run,workspace:"g0_a",version:2}) SET m.state="withdrawn"');
    const withdrawn=await q('MATCH (m:G0Model {run:$run,workspace:"g0_a",state:"published"}) RETURN count(m)');assert(withdrawn[0][0]===0,'Withdrawal failed');
    add('V3','partial','platform','Persisted draft edit, atomic scoped publication and withdrawal readbacks verified; semantic pre-publication validation and service resolution unimplemented',{publishedVersion:2,activeAfterWithdrawal:0});
  });
  await attempt('V4','platform',async()=>{const rows=await q('MATCH (n:G0Entity {run:$run}) RETURN n.version,count(*) ORDER BY n.version');assert(rows.length>=2,'Missing parallel versions');add('V4','partial','platform','Version-tagged instances coexist; incompatible schema change and interpretation lifecycle remain untested',{versions:rows});});
  await attempt('V5','native',async()=>{
    const filtered=fixture.entities.filter(e=>e.workspace==='g0_a' && e.version===1).sort((a,b)=>a.key.localeCompare(b.key));
    const rows=await q('MATCH (n:G0Entity {run:$run,workspace:"g0_a",version:1}) RETURN n.key,n.name,n.value ORDER BY n.key SKIP 1 LIMIT 5');
    verifyObjectPage(rows,filtered.slice(1,6));
    const count=await q('MATCH (n:G0Entity {run:$run,workspace:"g0_a",version:1}) RETURN count(n)'); assert(count[0][0]===filtered.length,'Aggregate mismatch');
    add('V5','pass','native','Filtered ordered paginated object properties and count match fixture oracle',{page:rows,count:count[0][0]});
  });
  await attempt('V6','mixed',async()=>{
    const start=fixture.relations.find(r=>r.workspace==='g0_a'&&r.version===1)?.from;
    assert(start,'Missing relationship start');
    const expected=new Set();let frontier=[start];
    for(let depth=0;depth<8;depth++) {const next=[];for(const from of frontier)for(const r of fixture.relations.filter(r=>r.from===from&&r.workspace==='g0_a'&&r.version===1)){expected.add(r.to);next.push(r.to);}frontier=next;}
    const rows=await q('MATCH p=(a:G0Entity {run:$run,key:$start})-[:G0_COMPOSITION*1..8]->(b:G0Entity) WHERE all(n IN nodes(p) WHERE n.run=$run AND n.workspace="g0_a" AND n.version=1) RETURN DISTINCT b.key ORDER BY b.key',{start});
    assert(JSON.stringify(rows.map(r=>r[0]).sort())===JSON.stringify([...expected].sort()),'Forward path mismatch');
    const child=fixture.relations.find(r=>r.from===start).to;
    const reverse=await q('MATCH (a:G0Entity {run:$run})-[r:G0_COMPOSITION]->(b:G0Entity {run:$run,key:$child}) RETURN a.key',{child});
    assert(reverse.length>0&&JSON.stringify(reverse.map(r=>r[0]).sort())===JSON.stringify(fixture.relations.filter(r=>r.to===child).map(r=>r.from).sort()),'Reverse relation mismatch');
    add('V6','partial','mixed','Scoped forward multi-hop and reverse queries match independent fixture traversal; quantity filters and truncation reporting incomplete',{depthBound:8,descendants:rows.length,reverse:reverse.length});
  });
  await attempt('V7','platform',async()=>{
    const start=fixture.relations.find(r=>r.workspace==='g0_a'&&r.version===1)?.from;
    const publicKeys=new Set(fixture.entities.filter(e=>e.visibility==='public'&&e.workspace==='g0_a'&&e.version===1).map(e=>e.key));
    const expected=new Set();let frontier=publicKeys.has(start)?[start]:[];
    for(let depth=0;depth<8;depth++){const next=[];for(const from of frontier)for(const r of fixture.relations.filter(r=>r.from===from&&publicKeys.has(r.to))){expected.add(r.to);next.push(r.to);}frontier=next;}
    const rows=await q('MATCH p=(a:G0Entity {run:$run,key:$start})-[:G0_COMPOSITION*1..8]->(b:G0Entity) WHERE all(n IN nodes(p) WHERE n.run=$run AND n.workspace="g0_a" AND n.version=1 AND n.visibility="public") RETURN DISTINCT b.key ORDER BY b.key',{start});
    assert(JSON.stringify(rows.map(r=>r[0]).sort())===JSON.stringify([...expected].sort()),'Hidden intermediate path leaked');
    add('V7','partial','platform','Explicit per-node workspace/version/visibility predicates match public traversal; unrestricted database credential bypasses these predicates; property hiding and revocation remain untested',{publicDescendants:rows.length,authorizationNative:false});
  });
  await attempt('V8','mixed',async()=>{
    const op=()=>q('MERGE (o:G0Operation {run:$run,id:"fixed-op"}) ON CREATE SET o.applied=1 RETURN o.applied');
    await Promise.all([op(),op(),op()]);
    const rows=await q('MATCH (o:G0Operation {run:$run,id:"fixed-op"}) RETURN count(o),sum(o.applied)');assert(rows[0][0]===1&&rows[0][1]===1,'Idempotence failed');
    add('V8','partial','mixed','Concurrent operation marker deduplicates; mutation coupling and lost-response recovery not fully exercised',{markers:rows[0][0],applied:rows[0][1]});
  });
  await attempt('V9','mixed',async()=>{
    const headers={'Content-Type':'application/json',Accept:'application/json',Authorization:`Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`};
    const txResponse=await fetch(`${origin}/db/neo4j/query/v2/tx`,{method:'POST',headers,body:JSON.stringify({statement:'CREATE (:G0Rollback {run:$run})',parameters:{run:runId}})});
    const txBody=await txResponse.json();assert(txResponse.ok&&!txBody.errors?.length&&txBody.transaction?.id,'Transaction open failed');
    const rollback=await fetch(`${origin}/db/neo4j/query/v2/tx/${txBody.transaction.id}`,{method:'DELETE',headers});
    const rollbackBody=await rollback.json();assert(rollback.ok&&!rollbackBody.errors?.length,'Transaction rollback failed');
    const rollbackRows=await q('MATCH (n:G0Rollback {run:$run}) RETURN count(n)');assert(rollbackRows[0][0]===0,'Rolled-back write persisted');
    const nodes=await q('MATCH (n {run:$run}) RETURN elementId(n),labels(n),properties(n)');
    const edges=await q('MATCH (a {run:$run})-[r]->(b {run:$run}) RETURN elementId(a),type(r),properties(r),elementId(b)');
    await mkdir(outputDir,{recursive:true});
    await writeFile(`${outputDir}/neo4j-export-${runId}.json`,JSON.stringify({runId,nodes,edges},null,2));
    const restored=`${runId}-restore`;
    // Preserve all labels and properties, use export-local IDs for generic endpoints.
    const indexed=nodes.map(([exportId,labels,properties],i)=>({exportId,labels,properties,index:i}));
    const groups=new Map();for(const row of indexed){assert(row.labels.every(l=>/^G0[A-Za-z]+$/.test(l)),'Unexpected export label');const labels=row.labels.join(':');if(!groups.has(labels))groups.set(labels,[]);groups.get(labels).push({...row.properties,run:restored,g0ExportIndex:row.index});}
    for(const [labels,rows]of groups)await q(`UNWIND $rows AS row CREATE (n:${labels}) SET n=row`,{rows});
    const nodeIndex=id=>indexed.find(n=>n.exportId===id)?.index;
    const edgeGroups=new Map();for(const[a,type,properties,b]of edges){assert(/^[A-Z0-9_]+$/.test(type),'Unexpected export relationship');if(!edgeGroups.has(type))edgeGroups.set(type,[]);edgeGroups.get(type).push({a:nodeIndex(a),b:nodeIndex(b),properties:Object.hasOwn(properties,'run')?{...properties,run:restored}:properties});}
    for(const[type,rows]of edgeGroups)await q(`UNWIND $rows AS row MATCH (a {run:$restore,g0ExportIndex:row.a}),(b {run:$restore,g0ExportIndex:row.b}) CREATE (a)-[r:${type}]->(b) SET r=row.properties`,{restore:restored,rows});
    const nc=await q('MATCH (n {run:$restore}) RETURN count(n)',{restore:restored});const rc=await q('MATCH ({run:$restore})-[r]->({run:$restore}) RETURN count(r)',{restore:restored});
    assert(nc[0][0]===nodes.length&&rc[0][0]===edges.length,'Export/import count mismatch');
    const restoredNodes=await q('MATCH (n {run:$restore}) RETURN n.g0ExportIndex,labels(n),properties(n)',{restore:restored});
    const restoredEdges=await q('MATCH (a {run:$restore})-[r]->(b {run:$restore}) RETURN a.g0ExportIndex,type(r),properties(r),b.g0ExportIndex',{restore:restored});
    verifyRestoredGraph({nodes,edges,restoredNodes,restoredEdges,runId,restoreId:restored});
    add('V9','partial','mixed','Explicit transaction rollback verified; complete run-scoped graph JSON export and separate-namespace import labels, properties and endpoints match; process restart/crash and backup restore remain untested',{graphPropertyFidelity:true,rollbackReadbackCount:0,exportedNodes:nodes.length,exportedRelationships:edges.length,restoredNodes:nc[0][0],restoredRelationships:rc[0][0]});
  });
  await attempt('V10','platform',async()=>{
    await q('CREATE (a:G0Authority {run:$run,id:"source",authority:"source",version:1,value:1}), (b:G0Authority {run:$run,id:"manual",authority:"platform",version:1,value:7})');
    await q('MATCH (n:G0Authority {run:$run,authority:"source"}) SET n.version=2,n.value=2');
    await q('MATCH (n:G0Authority {run:$run,authority:"source"}) DETACH DELETE n');
    const rows=await q('MATCH (n:G0Authority {run:$run}) RETURN n.id,n.value');assert(rows.length===1&&rows[0][0]==='manual'&&rows[0][1]===7,'Manual authority overwritten');
    add('V10','partial','platform','Synthetic source replacement/deletion preserves separately marked manual record; actual relationship mapping reconciliation and provenance history not implemented',{remainingManualValue:7});
  });
  add('V11','partial','mixed','Actual Node fetch Query API adapter and native constraints exercised; upgrade and operational recovery untested',{protocol:'Neo4j Query API v2',edition:'Community',licenseAcceptance:false});
  const times=[];
  for(let i=0;i<20;i++){const start=performance.now();await q('MATCH (n:G0Entity {run:$run,workspace:"g0_a",version:1}) RETURN count(n)');times.push(performance.now()-start);}
  times.sort((a,b)=>a-b);
  add('V12','partial','mixed','Small sequential scoped count workload only; no selection ranking before semantic gates pass',{samples:times.length,p50Ms:times[10],p95Ms:times[18]});
  const report={engine:'neo4j',version:'2026.10.0',runId,checks:checks.sort((a,b)=>Number(a.id.slice(1))-Number(b.id.slice(1))),metrics:{entities:fixture.entities.length,relations:fixture.relations.length,queryP50Ms:times[10],queryP95Ms:times[18]},timestamps:{started:began,finished:new Date().toISOString()}};
  await mkdir(outputDir,{recursive:true}); await writeFile(`${outputDir}/neo4j-agent.json`,JSON.stringify(report,null,2)); return report;
}
