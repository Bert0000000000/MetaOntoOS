/** Read-only release gates; real account login/write/restart acceptance is separate. */
const check=(value,message)=>{if(!value)throw Error(message);};
export async function verifyDataCenter(config,{sql,fetchImpl=fetch}){
 const k=config.ontologyKernel;
 check(config.workspaceId==='cloud-platform'&&k?.provider==='neo4j'&&k.origin==='http://127.0.0.1:56643'&&k.username==='neo4j'&&typeof k.password==='string'&&k.password.length>=32&&k.namespace==='metaontoos_cloud','Cloud ontology configuration unavailable');
 const response=await fetchImpl(k.origin+'/db/neo4j/query/v2',{
  method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json',Authorization:'Basic '+Buffer.from(k.username+':'+k.password).toString('base64')},
  body:JSON.stringify({statement:'RETURN 1 AS ready'}),signal:AbortSignal.timeout(15000),
 });
 const body=await response.json();
 check(response.ok&&!body.errors?.length&&JSON.stringify(body.data?.values)==='[[1]]','Authenticated ontology read failed');
 const table=await sql`select c.relrowsecurity,c.relforcerowsecurity,
  has_table_privilege(current_user,c.oid,'SELECT') as can_read,
  has_table_privilege(current_user,c.oid,'INSERT') as can_insert,
  has_column_privilege(current_user,c.oid,'status','UPDATE') as can_update
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='metaontoos_data' and c.relname='mapping_runs' and c.relkind='r'`;
 check(table.length===1&&['relrowsecurity','relforcerowsecurity','can_read','can_insert','can_update'].every(key=>table[0][key]===true),'Mapping storage or restricted permissions unavailable');
 await sql`select id from metaontoos_data.mapping_runs limit 1`;
 for(const path of ['semantic-data-api/status','semantic-data-api/mapping/context','ontology-kernel-api/models','ontology-kernel-api/models/cloud-check/versions/1']){
  const anonymous=await fetchImpl('http://127.0.0.1:9080/metaontoos-platform/'+path,{redirect:'manual',signal:AbortSignal.timeout(10000)});
  check(anonymous.status===401,'Anonymous semantic or model access was not rejected');
 }
 return {ontologyAuthenticatedRead:true,mappingStorageReady:true,anonymousSemanticRejected:true};
}
