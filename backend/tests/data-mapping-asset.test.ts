import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assetSnapshot} from '../src/data-mapping/snapshot.ts';
import {assetMappingDatasetId} from '../src/data-mapping/validation.ts';

const digest='a'.repeat(64),sheet='设备台账',assetId=digest+'.t.'+Buffer.from(sheet,'utf8').toString('base64url');
function lease(responses:unknown[]){
 const calls:number[]=[];let index=0;
 const transaction={execute:async()=>{calls.push(index);const value=responses[index++];if(value instanceof Error)throw value;return value;}};
 return {value:{transaction,workspaceId:'workspace',principalId:'actor'} as never,calls};
}
const table={metadata:{tables:[{sheet,columns:[{column:1,name:'设备编码'},{column:2,name:'设备名称'}]}]}};
const rows=[{row:1,values:['E-1','空压机']},{row:2,values:['E-2','输送线']}];

test('a file asset freezes its saved worksheet rows and exact revision into mapping source evidence',async()=>{
 const fake=lease([[{status:'active',revision:3}],[table],rows]);
 const frozen=await assetSnapshot(fake.value,assetId,3);
 assert.deepEqual(frozen.columns,[{id:'column-1',name:'设备编码'},{id:'column-2',name:'设备名称'}]);
 assert.deepEqual(frozen.rows,rows);
 assert.equal(frozen.source.assetId,assetId);assert.equal(frozen.source.assetRevision,3);assert.equal(frozen.source.rowCount,2);
 assert.match(frozen.source.inputDigest,/^[a-f0-9]{64}$/);
 const again=await assetSnapshot(lease([[{status:'active',revision:3}],[table],rows]).value,assetId,3);
 assert.equal(again.source.inputDigest,frozen.source.inputDigest);
});

test('a stale asset revision, disabled asset, missing worksheet or malformed rows are explicit source failures',async()=>{
 await assert.rejects(assetSnapshot(lease([[{status:'active',revision:4}],[table],rows]).value,assetId,3),error=>(error as {code?:string}).code==='SOURCE_NOT_CURRENT');
 await assert.rejects(assetSnapshot(lease([[{status:'disabled',revision:3}],[table],rows]).value,assetId,3),error=>(error as {code?:string}).code==='SOURCE_INCOMPLETE');
 await assert.rejects(assetSnapshot(lease([[{status:'active',revision:3}],[{metadata:{tables:[]}}],rows]).value,assetId,3),error=>(error as {code?:string}).code==='SOURCE_INCOMPLETE');
 await assert.rejects(assetSnapshot(lease([[{status:'active',revision:3}],[table],[{row:1,values:['only-one']}]]).value,assetId,3),error=>(error as {code?:string}).code==='SOURCE_INCOMPLETE');
 await assert.rejects(assetSnapshot(lease([[{status:'active',revision:3}],[table],rows]).value,digest+'.d',0),error=>(error as {code?:string}).code==='SOURCE_INCOMPLETE');
});

test('the asset key is derived from asset identity rather than a mutable revision',()=>{
 assert.match(assetMappingDatasetId(assetId),/^[a-f0-9]{64}$/);
 assert.notEqual(assetMappingDatasetId(assetId),assetMappingDatasetId(digest+'.t.'+Buffer.from('另一张','utf8').toString('base64url')));
});
