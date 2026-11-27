import fs from 'node:fs';
import {randomUUID} from 'node:crypto';

const config=JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json','utf8'));
const headers={authorization:`Bearer ${config.apiToken}`,cookie:'metaontoos_session=H2_C1WpZpMYQQRf-y6M9IgeKR97CM5mFs3OITp78GKY',origin:'http://127.0.0.1:3103','content-type':'application/json'};
const origin='http://127.0.0.1:3104';
const request=async(path,init={})=>{
  const response=await fetch(origin+path,{...init,headers:{...headers,...(init.headers??{})}});
  const text=await response.text();
  let body;try{body=JSON.parse(text);}catch{body=text;}
  if(!response.ok)throw new Error(`${path} ${response.status} ${text.slice(0,400)}`);
  return body;
};
const plan={
  datasetId:'04400f2f020a13afd6c3d0d8c88889fc5a337c19153ae5f59ab4997f3cafe3e6',
  sourceRunId:'02f4c2f9-f3ad-4624-8960-e21e5edcc2f2',
  assetId:'9cf9aed86f8ddfcf4c817ca1f2ff7bc193b3dca5cd4580ae8a4977cdb96ad5ad.t.5ryU56S66K6-5aSH5Y-w6LSm',
  assetRevision:0,
  model:{modelId:'local-ontology',version:'snapshot-5',digest:'111e64f0cd5368dfbc3dd079f9031809a15612ea4959cdbe729f928c4a5496ee'},
  typeId:'object-excel-demo-device-1015',
  identityColumnIds:['column-1'],
  fields:[
    {propertyId:'property-excel-demo-device-1015-code',columnId:'column-1',conversion:'string'},
    {propertyId:'property-excel-demo-device-1015-name',columnId:'column-2',conversion:'string'},
    {propertyId:'property-excel-demo-device-1015-category',columnId:'column-3',conversion:'string'},
    {propertyId:'property-excel-demo-device-1015-rated-power',columnId:'column-4',conversion:'number'},
    {propertyId:'property-excel-demo-device-1015-commissioning-date',columnId:'column-5',conversion:'date'},
    {propertyId:'property-excel-demo-device-1015-run-status',columnId:'column-6',conversion:'string'},
  ],
};
const check=await request('/api/data/semantic/mapping/checks',{method:'POST',body:JSON.stringify({requestId:randomUUID(),plan})});
console.log('CHECK',JSON.stringify({id:check.id,status:check.status,summary:check.summary,issues:check.issues?.slice(0,5)}));
if(check.status!=='ready')throw new Error('mapping not ready');
const outcome=await request(`/api/data/semantic/mapping/runs/${check.id}/apply`,{method:'POST',body:JSON.stringify({revision:check.revision})});
console.log('APPLY',JSON.stringify(outcome));
