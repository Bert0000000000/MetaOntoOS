import fs from 'node:fs';
const config=JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json','utf8'));
const kernel=config.ontologyKernel;
const auth=Buffer.from(`${kernel.username}:${kernel.password}`).toString('base64');
const response=await fetch(`${kernel.origin}/db/neo4j/query/v2`,{
  method:'POST',
  headers:{authorization:`Basic ${auth}`,'content-type':'application/json'},
  body:JSON.stringify({statement:`MATCH (r:OntoKernelModelRevision {namespace:$ns,workspaceId:$ws,modelId:$modelId,version:$version}) RETURN r.definition AS definition,r.revision AS revision,r.status AS status`,parameters:{ns:kernel.namespace,ws:config.workspaceId,modelId:'local-ontology',version:'snapshot-5'}}),
});
if(!response.ok)throw new Error(`neo4j ${response.status} ${await response.text()}`);
const json=await response.json();
const fields=json.data?.fields??[];
const values=json.data?.values??[];
const item=Object.fromEntries(fields.map((field,index)=>[field,values[0]?.[index]]));
const row=[item.definition,item.revision,item.status];
if(!row[0])throw new Error('no snapshot-5 revision');
const definition=JSON.parse(row[0]);
const working=definition?.sections?.source?.working??{};
console.log(JSON.stringify({
  revision:row[1],status:row[2],
  objects:working.objects?.filter(x=>String(x.id).includes('excel-demo')),
  bindings:(working.bindings??[]).filter(x=>String(x.objectId??x.id??'').includes('excel-demo')),
  allBindingKeys:Object.keys(working.bindings?.[0]??{}),
  sourceSections:Object.keys(definition?.sections?.source??{}),
},null,2));
