import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as mapping from '../src/data-mapping/validation.ts';
test('mapping identity is stable and isolated; explicit number and boolean conversions reject partial values',()=>{
 assert.equal(typeof mapping.mappingObjectId,'function');
 assert.equal(mapping.mappingObjectId('d','t','A'),mapping.mappingObjectId('d','t','A'));
 assert.notEqual(mapping.mappingObjectId('d','t','A'),mapping.mappingObjectId('e','t','A'));
 assert.equal(mapping.convertMappingValue('12.5','number'),12.5);
 for(const value of ['12x','Infinity','0xff',' ','1,2'])assert.throws(()=>mapping.convertMappingValue(value,'number'));
 assert.equal(mapping.convertMappingValue('false','boolean'),false);
 assert.throws(()=>mapping.convertMappingValue('yes','boolean'));
});
test('whole snapshot scan blocks duplicate keys and invalid rows; resolved needs present valid identity',()=>{
 assert.equal(typeof mapping.scanMapping,'function');
 const plan={datasetId:'d',sourceRunId:'r',model:{modelId:'m',version:'1',digest:'a'.repeat(64)},typeId:'t',identityColumnId:'key',fields:[{propertyId:'price',columnId:'price',conversion:'number' as const}]};
 const type={id:'t',properties:[{id:'price',kind:'number' as const,required:true}]};
 const columns=[{id:'key',name:'key'},{id:'price',name:'price'}];
 const checked=mapping.scanMapping(plan,type,columns,[{row:1,values:['A','bad']},{row:2,values:['B','2']},{row:3,values:['B','3']},{row:4,values:[' ','4']}]);
 assert.equal(checked.issues.length,4);assert.equal(checked.objects.length,0);
 const fixed=mapping.scanMapping(plan,type,columns,[{row:1,values:['A','1']}]);
 assert.deepEqual(mapping.compareIssues('previous',checked.issues,fixed),{previousRunId:'previous',resolved:1,remaining:0,unmatched:3});
 assert.throws(()=>mapping.validateMappingPlan({...plan,rows:[]}));
 assert.throws(()=>mapping.scanMapping({...plan,fields:[]},type,columns,[{row:1,values:['A','1']}]));
});
test('file asset plans bind a stable asset key to the exact frozen revision',()=>{
 const assetId='a'.repeat(64)+'.t.'+Buffer.from('设备台账','utf8').toString('base64url'),datasetId=mapping.assetMappingDatasetId(assetId),runId=mapping.assetSnapshotRunId(assetId,3);
 assert.match(datasetId,/^[a-f0-9]{64}$/);assert.match(runId,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-8[a-f0-9]{3}-[a-f0-9]{12}$/);
 assert.notEqual(mapping.assetSnapshotRunId(assetId,4),runId);
 const plan={datasetId,sourceRunId:runId,model:{modelId:'m',version:'1',digest:'a'.repeat(64)},typeId:'t',identityColumnId:'column-1',fields:[{propertyId:'p',columnId:'column-2',conversion:'string' as const}],assetId,assetRevision:3};
 assert.ok(mapping.validateMappingPlan(plan));
 assert.throws(()=>mapping.validateMappingPlan({...plan,assetRevision:2}));
 assert.throws(()=>mapping.validateMappingPlan({...plan,datasetId:'b'.repeat(64)}));
 assert.throws(()=>mapping.validateMappingPlan({...plan,assetId:'bad'}));
 assert.throws(()=>mapping.validateMappingPlan({...plan,assetRevision:-1}));
 assert.throws(()=>mapping.validateMappingPlan({...plan,extra:true}));
});
