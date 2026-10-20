import test from 'node:test';
import assert from 'node:assert/strict';
import {createHttpDataService} from '../src/services/http-data-service.ts';
import {dataDetail} from './data-fixtures.mjs';
const integration={datasetId:'a'.repeat(64),sourceId:'6e902803-f1a2-4788-9af8-e0a93a15c499',sourceName:'库存接口',mode:'copy',sourceRevision:0,currentRunId:null,lastQueryRunId:null};
const service=value=>createHttpDataService({fetch:async()=>new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}})});
test('independent data imports remain real provenance and HTTP assets retain validated logical identity',async()=>{
 const detail={...dataDetail,asset:{...dataDetail.asset,datasetId:integration.datasetId},integration,sources:[{taskId:'import-one',fileId:'file-one',name:'库存.csv',entry:'data-import',taskStatus:'parsed',fileStatus:'parsed',createdAt:'2026-10-20T00:00:00.000Z',originalAvailable:true}]};
 assert.equal((await service(detail).get(dataDetail.asset.id)).sources[0].entry,'data-import');
 assert.equal((await service(detail).get(dataDetail.asset.id)).integration.datasetId,integration.datasetId);
});
test('malformed HTTP asset integration identities and modes are rejected at the existing data boundary',async()=>{
 const detail={...dataDetail,asset:{...dataDetail.asset,datasetId:integration.datasetId}};assert.equal((await service({...detail,integration}).get(dataDetail.asset.id)).integration.mode,'copy');
 for(const invalid of [{...integration,datasetId:'foreign'},{...integration,sourceId:'foreign'},{...integration,mode:'write'},{...integration,sourceRevision:-1},{...integration,currentRunId:'other-run'}])await assert.rejects(service({...detail,integration:invalid}).get(dataDetail.asset.id),/无效|不一致/);
});
