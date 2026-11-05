import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as mapping from '../src/data-mapping/validation.ts';
import {compileRules,evaluateRules} from '../src/data-mapping/rules.ts';
import {canonicalDigest} from '../src/ontology-kernel/validation.ts';
test('mapping identity is stable and isolated; explicit number and boolean conversions reject partial values',()=>{
 assert.equal(typeof mapping.mappingObjectId,'function');
 assert.equal(mapping.mappingObjectId('d','t','A'),mapping.mappingObjectId('d','t','A'));
 assert.notEqual(mapping.mappingObjectId('d','t','A'),mapping.mappingObjectId('e','t','A'));
 assert.equal(mapping.convertMappingValue('12.5','number'),12.5);
 for(const value of ['12x','Infinity','0xff',' ','1,2'])assert.throws(()=>mapping.convertMappingValue(value,'number'));
 assert.equal(mapping.convertMappingValue('false','boolean'),false);
 assert.throws(()=>mapping.convertMappingValue('yes','boolean'));
});
test('date, enum and reference conversions map string values; dates must parse',()=>{
 assert.equal(mapping.convertMappingValue('2025-01-15','date'),'2025-01-15');
 assert.equal(mapping.convertMappingValue('2025-01-15T00:00:00.000Z','date'),'2025-01-15T00:00:00.000Z');
 assert.throws(()=>mapping.convertMappingValue('not-a-date','date'));
 assert.equal(mapping.convertMappingValue('运行','enum'),'运行');
 assert.equal(mapping.convertMappingValue('partner-42','reference'),'partner-42');
 const plan={datasetId:'d'.repeat(64),sourceRunId:'00000000-0000-4000-8000-000000000000',model:{modelId:'m',version:'1',digest:'a'.repeat(64)},typeId:'t',identityColumnId:'column-1',fields:[{propertyId:'p1',columnId:'column-2',conversion:'date' as const},{propertyId:'p2',columnId:'column-3',conversion:'enum' as const},{propertyId:'p3',columnId:'column-4',conversion:'reference' as const}]};
 assert.ok(mapping.validateMappingPlan(plan));
});
test('enum conversion validates membership when a value set is supplied',()=>{
 const allowed=new Set(['运行','停机','检修']);
 assert.equal(mapping.convertMappingValue('运行','enum',allowed),'运行');
 assert.throws(()=>mapping.convertMappingValue('未知','enum',allowed),{code:'INVALID_VALUE'});
 assert.equal(mapping.convertMappingValue('运行','enum'),'运行','without a set, enum stays a pass-through string');
 const def:any={modelId:'m',version:'1',objectTypes:[{id:'partner',properties:[{id:'status',kind:'enum',required:true}]}],relationTypes:[],sections:{source:{
  working:{objects:[{id:'partner',properties:[{id:'status',type:'enum',required:true,enumSemanticId:'status-enum',enumSemanticIdVersion:'v1'}]}],relations:[{id:'bom',properties:[{id:'relation-status',type:'enum',required:false,enumSemanticId:'status-enum',enumSemanticIdVersion:'v1'}]}]},
  semantics:{items:[{id:'status-enum',draft:null,versions:[{version:'v1',snapshot:{kind:'enum',settings:{values:[{id:'a',value:'运行',name:'运行',meaning:''},{id:'b',value:'停机',name:'停机',meaning:''}]}}}]}]}
 }}};
 assert.deepEqual([...mapping.enumValueSets(def).get('status')!].sort(),['停机','运行']);
 assert.deepEqual([...mapping.enumValueSets(def).get('relation-status')!].sort(),['停机','运行'],'relation enum properties resolve the same semantic value set');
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
test('composite identity columns are ordered, unique and mutually exclusive with the legacy column',()=>{
 const base={datasetId:'d'.repeat(64),sourceRunId:'00000000-0000-4000-8000-000000000000',model:{modelId:'m',version:'1',digest:'a'.repeat(64)},typeId:'t',fields:[]};
 assert.ok(mapping.validateMappingPlan({...base,identityColumnIds:['material','warehouse','batch']}));
 assert.ok(mapping.validateMappingPlan({...base,identityColumnId:'material'}),'legacy single-column plans must keep validating');
 for(const identityColumnIds of [[],['material','material'],Array.from({length:9},(_,i)=>'column-'+i)])assert.throws(()=>mapping.validateMappingPlan({...base,identityColumnIds}),{code:'INVALID_MAPPING'});
 assert.throws(()=>mapping.validateMappingPlan(base),{code:'INVALID_MAPPING'},'one identity form is mandatory');
 assert.throws(()=>mapping.validateMappingPlan({...base,identityColumnId:'material',identityColumnIds:['material']}),{code:'INVALID_MAPPING'},'both forms are never accepted');
});
test('composite identity scans a unit-separated join, rejects empty parts and duplicate combinations',()=>{
 const plan:any={datasetId:'d',sourceRunId:'r',model:{modelId:'m',version:'1',digest:'a'.repeat(64)},typeId:'t',identityColumnIds:['material','warehouse','batch'],fields:[{propertyId:'qty',columnId:'qty',conversion:'number'}]};
 const type:any={id:'t',properties:[{id:'qty',kind:'number',required:false}]};
 const columns=[{id:'material',name:'物料'},{id:'warehouse',name:'仓库'},{id:'batch',name:'批次'},{id:'qty',name:'数量'}];
 const rows=[{row:1,values:['M1','W1','B1','1']},{row:2,values:['M1','W2','B1','2']}];
 const scan=mapping.scanMapping(plan,type,columns,rows),join='M1\u001fW1\u001fB1';
 assert.equal(scan.objects.length,2);
 assert.equal(scan.objects[0].objectId,mapping.mappingObjectId('d','t',join));
 assert.equal(scan.objects[0].keyDigest,canonicalDigest(join));
 assert.notEqual(scan.objects[0].objectId,scan.objects[1].objectId,'a different warehouse must produce a different object identity');
 assert.deepEqual(mapping.scanMapping(plan,type,columns,rows).objects.map(object=>object.objectId),scan.objects.map(object=>object.objectId),'composite identities must stay stable across scans');
 const duplicate=mapping.scanMapping(plan,type,columns,[rows[0],{row:2,values:['M1','W1','B1','2']}]);
 assert.equal(duplicate.objects.length,0);assert.deepEqual(duplicate.issues.map(issue=>issue.code),['DUPLICATE_IDENTITY','DUPLICATE_IDENTITY']);
 const empty=mapping.scanMapping(plan,type,columns,[{row:1,values:['M1','','B1','1']}]);
 assert.equal(empty.objects.length,0);assert.deepEqual(empty.issues.map(issue=>issue.code),['INVALID_IDENTITY']);
 assert.throws(()=>mapping.scanMapping({...plan,identityColumnIds:['material','missing']},type,columns,rows),{code:'UNKNOWN_COLUMN'});
});
test('legacy single-column identity keeps the same object id and digest as before',()=>{
 const plan:any={datasetId:'d',sourceRunId:'r',model:{modelId:'m',version:'1',digest:'a'.repeat(64)},typeId:'t',identityColumnId:'material',fields:[]};
 const scan=mapping.scanMapping(plan,{id:'t',properties:[]} as any,[{id:'material',name:'物料'}],[{row:1,values:['M1']}]);
 assert.equal(scan.objects[0].objectId,mapping.mappingObjectId('d','t','M1'));
 assert.equal(scan.objects[0].keyDigest,canonicalDigest('M1'));
 assert.deepEqual(mapping.mappingIdentityColumns(plan),['material']);
});
test('composite identity columns must all be named by the object identity rule',()=>{
 const base:any={datasetId:'d',sourceRunId:'r',model:{modelId:'m',version:'1',digest:'a'.repeat(64)},typeId:'device',identityColumnIds:['material','warehouse'],fields:[{propertyId:'material',columnId:'material',conversion:'string'},{propertyId:'warehouse',columnId:'warehouse',conversion:'string'}],ruleIds:['i1']};
 const type:any={id:'device',properties:[{id:'material',kind:'string',required:true},{id:'warehouse',kind:'string',required:true}]};
 const model:any={working:{rules:[],identityRules:[{id:'i1',name:'物料仓库唯一',objectId:'device',keys:['material','warehouse']}],valueRules:[]},sources:[],semantics:{items:[]}};
 const objects:any[]=[{objectId:'a',typeId:'device',model:base.model,values:{material:'M1',warehouse:'W1'},row:1,keyDigest:'k1'}];
 assert.deepEqual(evaluateRules(compileRules(model,type,['i1']),base,objects,{sourceId:'src-a'}),[]);
 const narrowed={...model,working:{...model.working,identityRules:[{id:'i1',name:'物料唯一',objectId:'device',keys:['material']}]}};
 assert.deepEqual(evaluateRules(compileRules(narrowed,type,['i1']),base,objects,{sourceId:'src-a'}).map(issue=>issue.code),['RULE_IDENTITY_COLUMN'],'every composite identity property must be in the rule keys');
 assert.deepEqual(evaluateRules(compileRules(model,type,['i1']),base,[...objects,{...objects[0],row:2,keyDigest:'k2'}],{sourceId:'src-a'}).map(issue=>issue.code),['RULE_IDENTITY_KEY'],'the rule checks the ordered combination');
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
test('mapping runs only the rules whose meaning is structured: identity keys and the authoritative source',()=>{
 const model:any={working:{rules:[{id:'b1',name:'自由文本',objectId:'device',expression:'amount>0'}],identityRules:[{id:'i1',name:'设备编号唯一',objectId:'device',keys:['code']}],valueRules:[{id:'v1',name:'台账取值',objectId:'device',propertyId:'price',authoritativeSourceId:'src-a'}]},sources:[],semantics:{items:[]}};
 const type:any={id:'device',properties:[{id:'code',kind:'string',required:true},{id:'price',kind:'number',required:true}]};
 const base:any={datasetId:'d',sourceRunId:'r',model:{modelId:'m',version:'1',digest:'a'.repeat(64)},typeId:'device',identityColumnId:'code',fields:[{propertyId:'code',columnId:'code',conversion:'string'},{propertyId:'price',columnId:'price',conversion:'number'}],ruleIds:['i1','v1','b1']};
 const compiled=compileRules(model,type,base.ruleIds);
 assert.deepEqual(compiled.map(rule=>rule.kind),['identity','value'],'free-text business rules are never compiled into executable checks');
 const objects:any[]=[{objectId:'a',typeId:'device',model:base.model,values:{code:'A',price:1},row:2,keyDigest:'k1'},{objectId:'b',typeId:'device',model:base.model,values:{code:'A',price:2},row:3,keyDigest:'k2'}];
 assert.deepEqual(evaluateRules(compiled,base,objects,{sourceId:'src-b'}).map(issue=>issue.code).sort(),['RULE_IDENTITY_KEY','VALUE_SOURCE_NOT_AUTHORITATIVE']);
 assert.deepEqual(evaluateRules(compiled,base,objects,{sourceId:'src-a'}).map(issue=>issue.code),['RULE_IDENTITY_KEY']);
 assert.deepEqual(evaluateRules(compiled,{...base,identityColumnId:'price'},objects,{sourceId:'src-a'}).map(issue=>issue.code),['RULE_IDENTITY_COLUMN']);
 assert.deepEqual(evaluateRules(compileRules(model,type,['v1']),{...base,fields:[{propertyId:'code',columnId:'code',conversion:'string'}]},[],{sourceId:'src-a'}).map(issue=>issue.code),['RULE_VALUE_PROPERTY']);
 assert.deepEqual(evaluateRules(compiled,base,[{objectId:'c',typeId:'device',model:base.model,values:{code:'C',price:1},row:4,keyDigest:'k3'}],{assetId:'asset'}),[],'a file asset has no source identity, so the value rule cannot be compared');
});
test('relation property columns are declared, typed, required and converted from the same row',()=>{
 const base={datasetId:'d'.repeat(64),sourceRunId:'00000000-0000-4000-8000-000000000000',model:{modelId:'m',version:'1',digest:'a'.repeat(64)},typeId:'product',identityColumnId:'c1',fields:[]};
 const definition:any={modelId:'m',version:'1',objectTypes:[{id:'product',properties:[]},{id:'material',properties:[]}],relationTypes:[
  {id:'bom',properties:[{id:'quantity',kind:'number',required:true},{id:'effective',kind:'date',required:false}],roles:[{id:'from',objectTypeIds:['product'],min:1,max:1},{id:'to',objectTypeIds:['material'],min:1,max:1}]},
  {id:'plain',roles:[{id:'from',objectTypeIds:['product'],min:1,max:1},{id:'to',objectTypeIds:['material'],min:1,max:1}]},
 ]};
 const values=[{propertyId:'quantity',columnId:'c4',conversion:'number'},{propertyId:'effective',columnId:'c5',conversion:'date'}];
 const plan:any={...base,relations:[{relationId:'bom',foreignKeyColumnId:'c2',targetTypeId:'material',targetIdentityColumnId:'c3',values}]};
 assert.ok(mapping.validateMappingPlan(plan));
 const [binding]=mapping.relationBindings(plan,definition);
 assert.deepEqual(binding.valueSpecs.map((spec:any)=>[spec.propertyId,spec.required]),[['quantity',true],['effective',false]]);
 const columns=[{id:'c4',name:'用量'},{id:'c5',name:'生效日'}];
 assert.deepEqual(mapping.relationValuesForRow(binding.valueSpecs,['2.5','2026-01-15'],columns),{quantity:2.5,effective:'2026-01-15'});
 assert.deepEqual(mapping.relationValuesForRow(binding.valueSpecs,['2.5',''],columns),{quantity:2.5},'an optional empty value is omitted, not stored as empty');
 assert.throws(()=>mapping.relationValuesForRow(binding.valueSpecs,['','2026-01-15'],columns),{code:'RELATION_REQUIRED_VALUE'});
 assert.throws(()=>mapping.relationValuesForRow(binding.valueSpecs,['not-a-number',''],columns),{code:'RELATION_VALUE_INVALID'});
 const relation=(patch:any)=>({...plan,relations:[{...plan.relations[0],...patch}]});
 assert.throws(()=>mapping.relationBindings(relation({values:[{propertyId:'missing',columnId:'c4',conversion:'number'}]}),definition),{code:'UNKNOWN_RELATION_PROPERTY'});
 assert.throws(()=>mapping.relationBindings(relation({values:[{propertyId:'quantity',columnId:'c4',conversion:'string'}]}),definition),{code:'RELATION_PROPERTY_TYPE'});
 assert.throws(()=>mapping.relationBindings(relation({values:[{propertyId:'effective',columnId:'c5',conversion:'date'}]}),definition),{code:'RELATION_REQUIRED_VALUE'});
 assert.throws(()=>mapping.relationBindings(relation({relationId:'plain',values:[{propertyId:'quantity',columnId:'c4',conversion:'number'}]}),definition),{code:'UNKNOWN_RELATION_PROPERTY'});
 assert.throws(()=>mapping.validateMappingPlan(relation({values:[values[0],values[0]]})),{code:'INVALID_MAPPING'});
 assert.throws(()=>mapping.validateMappingPlan(relation({values:[{propertyId:'quantity',columnId:'c4',conversion:'nope'}]})),{code:'INVALID_MAPPING'});
});
test('relation bindings map a foreign key to a deterministic edge between the two roles',()=>{
 const definition:any={modelId:'m',version:'1',objectTypes:[{id:'order',properties:[]},{id:'customer',properties:[]}],relationTypes:[{id:'placed-by',roles:[{id:'order',objectTypeIds:['order'],min:1,max:1},{id:'customer',objectTypeIds:['customer'],min:1,max:1}]}]};
 const plan:any={datasetId:'d'.repeat(64),sourceRunId:'00000000-0000-4000-8000-000000000000',model:{modelId:'m',version:'1',digest:'a'.repeat(64)},typeId:'order',identityColumnId:'c1',fields:[],relations:[{relationId:'placed-by',foreignKeyColumnId:'c2',targetTypeId:'customer',targetIdentityColumnId:'c3'}]};
 const [binding]=mapping.relationBindings(plan,definition);
 assert.equal(binding.sourceRole.id,'order');assert.equal(binding.targetRole.id,'customer');
 assert.equal(mapping.relationObjectId('d','placed-by','src_1','C1'),mapping.relationObjectId('d','placed-by','src_1','C1'));
 assert.notEqual(mapping.relationObjectId('d','placed-by','src_1','C1'),mapping.relationObjectId('d','placed-by','src_2','C1'));
 assert.throws(()=>mapping.relationBindings({...plan,relations:[{...plan.relations[0],targetTypeId:'order'}]},definition),{code:'INVALID_RELATION_BINDING'});
 assert.ok(mapping.validateMappingPlan(plan));
 assert.throws(()=>mapping.validateMappingPlan({...plan,relations:[plan.relations[0],plan.relations[0]]}),{code:'INVALID_MAPPING'});
});
test('defaults fill empty values, lookup runs after base conversion, and unitScale is explicit factor/offset',()=>{
 const model={modelId:'m',version:'1',digest:'a'.repeat(64)};
 const plan:any={datasetId:'d'.repeat(64),sourceRunId:'00000000-0000-4000-8000-000000000000',model,typeId:'t',identityColumnId:'key',fields:[
  {propertyId:'status',columnId:'status',conversion:'string',defaultValue:'未知'},
  {propertyId:'amount',columnId:'amount',conversion:'number',lookup:[{from:'1',to:'100'},{from:'2',to:'200'}],unitScale:{factor:0.01,offset:1,from:'分',to:'元'}},
  {propertyId:'level',columnId:'level',conversion:'number',defaultValue:0},
 ]};
 assert.ok(mapping.validateMappingPlan(plan));
 const type:any={id:'t',properties:[{id:'status',kind:'string',required:true},{id:'amount',kind:'number',required:true},{id:'level',kind:'number',required:false}]};
 const columns=[{id:'key',name:'编号'},{id:'status',name:'状态'},{id:'amount',name:'金额'},{id:'level',name:'级别'}];
 const scan=mapping.scanMapping(plan,type,columns,[{row:1,values:['A','','2','']},{row:2,values:['B','done','1','']}]);
 assert.deepEqual(scan.issues,[]);
 assert.deepEqual(scan.objects.map(object=>object.values),[{status:'未知',amount:3,level:0},{status:'done',amount:2,level:0}]);
});
test('a lookup miss is a row issue unless a default exists; enum defaults must belong to the value set',()=>{
 const model={modelId:'m',version:'1',digest:'a'.repeat(64)},base={datasetId:'d'.repeat(64),sourceRunId:'00000000-0000-4000-8000-000000000000',model,typeId:'t',identityColumnId:'key'};
 const type:any={id:'t',properties:[{id:'code',kind:'string',required:true},{id:'amount',kind:'number',required:true}]};
 const columns=[{id:'key',name:'编号'},{id:'code',name:'代码'},{id:'amount',name:'金额'}];
 const missing:any={...base,fields:[{propertyId:'code',columnId:'code',conversion:'string',lookup:[{from:'A',to:'甲'}]},{propertyId:'amount',columnId:'amount',conversion:'number',lookup:[{from:'1',to:'10'}]}]};
 assert.ok(mapping.validateMappingPlan(missing));
 const scan=mapping.scanMapping(missing,type,columns,[{row:1,values:['K1','Z','3']}]);
 assert.deepEqual(scan.issues.map(issue=>[issue.field,issue.code]),[['code','LOOKUP_UNMATCHED']]);
 assert.equal(scan.objects.length,0,'a row with an unmatched lookup is not silently materialized');
 const fallback:any={...base,fields:[{propertyId:'code',columnId:'code',conversion:'string',lookup:[{from:'A',to:'甲'}],defaultValue:'其他'},{propertyId:'amount',columnId:'amount',conversion:'number',lookup:[{from:'1',to:'10'}],defaultValue:1}]};
 const used=mapping.scanMapping(fallback,type,columns,[{row:1,values:['K1','Z','3']}]);
 assert.deepEqual(used.objects[0].values,{code:'其他',amount:1});
 const enumPlan:any={...base,fields:[{propertyId:'code',columnId:'code',conversion:'enum',defaultValue:'未知'}]};
 const enumScan=mapping.scanMapping(enumPlan,{id:'t',properties:[{id:'code',kind:'enum',required:true}]} as any,columns,[{row:1,values:['K1','']}],new Map([['code',new Set(['运行','停机'])]]));
 assert.deepEqual(enumScan.issues.map(issue=>issue.code),['INVALID_VALUE'],'an enum default outside the controlled set is a row issue');
});
test('unsupported transforms are rejected with distinct 422-level codes',()=>{
 const model={modelId:'m',version:'1',digest:'a'.repeat(64)},base:any={datasetId:'d'.repeat(64),sourceRunId:'00000000-0000-4000-8000-000000000000',model,typeId:'t',identityColumnId:'key'};
 const plan=(field:any)=>({...base,fields:[{propertyId:'p',columnId:'c',conversion:'number',...field}]});
 assert.ok(mapping.validateMappingPlan(plan({unitScale:{factor:1}})),'a valid number scale is accepted');
 const invalid:[any,string][]=[
  [{unitScale:{factor:0}},'INVALID_MAPPING'],
  [{unitScale:{factor:1e13}},'INVALID_MAPPING'],
  [{unitScale:{factor:1,offset:Number.POSITIVE_INFINITY}},'INVALID_MAPPING'],
  [{unitScale:{factor:1,from:'x'.repeat(65)}},'INVALID_MAPPING'],
  [{defaultValue:'12'},'UNSUPPORTED_MAPPING_TRANSFORM'],
  [{lookup:[{from:'1',to:'abc'}]},'UNSUPPORTED_MAPPING_TRANSFORM'],
  [{lookup:[{from:'1',to:'2'},{from:'1',to:'3'}]},'INVALID_MAPPING'],
  [{lookup:[{from:'',to:'2'}]},'INVALID_MAPPING'],
  [{lookup:[]},'INVALID_MAPPING'],
  [{lookup:Array.from({length:201},(_,index)=>({from:String(index),to:'1'}))},'INVALID_MAPPING'],
  [{lookup:[{from:'1',to:'2',extra:true}]},'INVALID_MAPPING'],
  [{lookupAt:[]},'INVALID_MAPPING'],
 ];
 for(const [patch,code] of invalid)assert.throws(()=>mapping.validateMappingPlan(plan(patch)),{code},JSON.stringify(patch));
 const stringPlan:any={...base,fields:[{propertyId:'p',columnId:'c',conversion:'string',unitScale:{factor:2}}]};
 assert.throws(()=>mapping.validateMappingPlan(stringPlan),{code:'UNSUPPORTED_MAPPING_TRANSFORM'},'unit conversion is number-only');
});
test('relation property values follow the same default, lookup and scale rules',()=>{
 const base:any={datasetId:'d'.repeat(64),sourceRunId:'00000000-0000-4000-8000-000000000000',model:{modelId:'m',version:'1',digest:'a'.repeat(64)},typeId:'product',identityColumnId:'c1',fields:[]};
 const definition:any={modelId:'m',version:'1',objectTypes:[{id:'product',properties:[]},{id:'material',properties:[]}],relationTypes:[{id:'bom',properties:[{id:'quantity',kind:'number',required:true},{id:'effective',kind:'date',required:false}],roles:[{id:'from',objectTypeIds:['product'],min:1,max:1},{id:'to',objectTypeIds:['material'],min:1,max:1}]}]};
 const values=[{propertyId:'quantity',columnId:'c2',conversion:'number',lookup:[{from:'2',to:'20'}],unitScale:{factor:10}},{propertyId:'effective',columnId:'c3',conversion:'date',defaultValue:'2026-01-01'}];
 const plan:any={...base,relations:[{relationId:'bom',foreignKeyColumnId:'c4',targetTypeId:'material',targetIdentityColumnId:'c5',values}]};
 assert.ok(mapping.validateMappingPlan(plan));
 const [binding]=mapping.relationBindings(plan,definition),columns=[{id:'c2',name:'用量'},{id:'c3',name:'生效日'}];
 assert.deepEqual(mapping.relationValuesForRow(binding.valueSpecs,['2',''],columns),{quantity:200,effective:'2026-01-01'});
 assert.throws(()=>mapping.relationValuesForRow(binding.valueSpecs,['',''],columns),{code:'RELATION_REQUIRED_VALUE'});
 assert.throws(()=>mapping.relationValuesForRow(binding.valueSpecs,['3',''],columns),{code:'LOOKUP_UNMATCHED'});
 const dateScale:any={...plan,relations:[{...plan.relations[0],values:[values[0],{propertyId:'effective',columnId:'c3',conversion:'date',unitScale:{factor:2}}]}]};
 assert.throws(()=>mapping.validateMappingPlan(dateScale),{code:'UNSUPPORTED_MAPPING_TRANSFORM'});
});
