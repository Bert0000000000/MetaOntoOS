import fs from 'node:fs';
const config=JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json','utf8'));
const headers={authorization:`Bearer ${config.apiToken}`,cookie:'metaontoos_session=H2_C1WpZpMYQQRf-y6M9IgeKR97CM5mFs3OITp78GKY',origin:'http://127.0.0.1:3103'};
const url='http://127.0.0.1:3104/api/data/semantic/objects?modelId=local-ontology&version=snapshot-5&typeId=object-excel-demo-device-1015&pageSize=10';
const response=await fetch(url,{headers});
const body=await response.json();
if(!response.ok)throw new Error(`${response.status} ${JSON.stringify(body)}`);
const items=body.items??[];
const checks={
  status:response.status,
  total:body.pagination?.total,
  rows:items.length,
  allActiveVersion:items.every(item=>item.model?.version==='snapshot-5'),
  allDeviceType:items.every(item=>item.typeId==='object-excel-demo-device-1015'),
  codes:items.map(item=>item.values?.['property-excel-demo-device-1015-code']).sort(),
  mappingRunIds:[...new Set(items.map(item=>item.source?.mappingRunId))],
  batchIds:[...new Set(items.map(item=>item.source?.batchId))],
  verdict:response.status===200&&items.length===3&&items.every(item=>item.model?.version==='snapshot-5')&&items.every(item=>item.typeId==='object-excel-demo-device-1015'),
};
fs.mkdirSync('verification/2026-11-27-data-binding',{recursive:true});
fs.writeFileSync('verification/2026-11-27-data-binding/result.json',JSON.stringify(checks,null,2)+'\n');
console.log(JSON.stringify(checks,null,2));
if(!checks.verdict)process.exit(1);
