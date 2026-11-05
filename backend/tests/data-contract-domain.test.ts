import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DomainError} from '../src/ontology/domain.ts';
import {validateDatasetInput} from '../src/data/http-domain.ts';
import {
  CONTRACT_HISTORY_LIMIT, advanceContract, compareContract, contractHistoryAfter, createContract,
  datasetStructureSnapshot, describeContractChanges, fieldsSnapshot, postgresSnapshot, schemaSnapshot,
  type DataContractSnapshot,
} from '../src/data/dataset-contract.ts';
import type {DataDatasetContract,DataHttpField,DataPostgresColumn,DataPostgresTable} from '../../frontend/packages/workbench/src/contracts/data-integration.ts';

const now='2026-11-05T00:00:00.000Z';
const code=(expected:string)=>(error:unknown)=>error instanceof DomainError&&error.code===expected;
const column=(name:string,udtName:string,options:{nullable?:boolean;primaryKey?:boolean;ordinal:number}):DataPostgresColumn=>({
  name,dataType:udtName,udtName,nullable:options.nullable??false,ordinal:options.ordinal,primaryKey:options.primaryKey??false,comparable:true,
});
const table:DataPostgresTable={schema:'public',name:'items',primaryKey:['id'],columns:[
  column('id','int4',{primaryKey:true,ordinal:1}),
  column('name','text',{ordinal:2}),
  column('note','text',{nullable:true,ordinal:3}),
  column('updated_at','timestamptz',{ordinal:4}),
]};
const pgSnapshot:DataContractSnapshot=postgresSnapshot(table);
const contract=createContract(pgSnapshot,'strict',now);
const changed=(change:(value:DataContractSnapshot)=>void):DataContractSnapshot=>{const value=JSON.parse(JSON.stringify(pgSnapshot)) as DataContractSnapshot;change(value);return value;};
const fields:DataHttpField[]=[{name:'编号',path:'/id'},{name:'金额',path:'/payment/amount'}];

test('contract snapshots keep stable ids, declared types, nullability, uniqueness and primary keys',()=>{
  assert.deepEqual(pgSnapshot,{
    columns:[
      {id:'id',name:'id',type:'int4',nullable:false,unique:true},
      {id:'name',name:'name',type:'text',nullable:false,unique:false},
      {id:'note',name:'note',type:'text',nullable:true,unique:false},
      {id:'updated_at',name:'updated_at',type:'timestamptz',nullable:false,unique:false},
    ],primaryKey:['id'],
  });
  assert.deepEqual(schemaSnapshot({schema:'public',table:'items',capturedAt:now,columns:table.columns,primaryKey:['id']}),pgSnapshot);
  assert.deepEqual(fieldsSnapshot(fields),{columns:[
    {id:'/id',name:'编号',type:'unknown',nullable:true,unique:false},
    {id:'/payment/amount',name:'金额',type:'unknown',nullable:true,unique:false},
  ],primaryKey:[]});
  assert.deepEqual(fieldsSnapshot([{name:'值',path:''}]).columns,[{id:'(root)',name:'值',type:'unknown',nullable:true,unique:false}]);
  assert.deepEqual(datasetStructureSnapshot({fields}),fieldsSnapshot(fields));
  assert.deepEqual(datasetStructureSnapshot({schema:{schema:'public',table:'items',capturedAt:now,columns:table.columns,primaryKey:['id']},fields}),pgSnapshot);
});

test('the first contract is version 1 and holds a detached copy of the structure',()=>{
  assert.equal(contract.version,1);
  assert.equal(contract.createdAt,now);
  assert.equal(contract.compatPolicy,'strict');
  assert.deepEqual(contract.primaryKey,['id']);
  assert.equal(contract.columns[0]!.id,'id');
  const copy=createContract(pgSnapshot,'additive',now);copy.columns[0]!.name='changed';
  assert.equal(pgSnapshot.columns[0]!.name,'id','snapshots are copied, not aliased');
  assert.equal(contract.compatPolicy,'strict');
});

test('an equal structure is UNCHANGED',()=>{
  const check=compareContract(contract,pgSnapshot,{checkedAt:now});
  assert.equal(check.result,'UNCHANGED');
  assert.deepEqual(check.changes,[]);
  assert.equal(check.contractVersion,1);
  assert.equal(check.source,'save');
});

test('removals, type changes, nullable narrowing, primary-key changes and required additions are BREAKING',()=>{
  const removed=compareContract(contract,changed(value=>{value.columns=value.columns.filter(item=>item.id!=='note');}),{checkedAt:now});
  assert.equal(removed.result,'BREAKING');
  assert.deepEqual(removed.changes.map(item=>[item.kind,item.column]),[['column-removed','note']]);

  const typed=compareContract(contract,changed(value=>{value.columns.find(item=>item.id==='name')!.type='varchar';}),{checkedAt:now});
  assert.equal(typed.result,'BREAKING');
  assert.deepEqual(typed.changes.map(item=>[item.kind,item.from,item.to]),[['type-changed','text','varchar']]);

  const narrowed=compareContract(contract,changed(value=>{value.columns.find(item=>item.id==='note')!.nullable=false;}),{checkedAt:now});
  assert.equal(narrowed.result,'BREAKING');
  assert.deepEqual(narrowed.changes.map(item=>item.kind),['nullable-narrowed']);

  const key=compareContract(contract,changed(value=>{value.primaryKey=['name'];}),{checkedAt:now});
  assert.equal(key.result,'BREAKING');
  assert.deepEqual(key.changes.map(item=>[item.kind,item.from,item.to]),[['primary-key-changed','id','name']]);

  const required=compareContract(contract,changed(value=>{value.columns.push({id:'required',name:'required',type:'text',nullable:false,unique:false});}),{checkedAt:now});
  assert.equal(required.result,'BREAKING');
  assert.deepEqual(required.changes.map(item=>[item.kind,item.column]),[['column-added','required']]);
});

test('renames are detected by a stable id and an id change is a removal plus an addition',()=>{
  const base=createContract(fieldsSnapshot(fields),'strict',now);
  const renamed=compareContract(base,fieldsSnapshot([{name:'业务编号',path:'/id'},{name:'金额',path:'/payment/amount'}]),{checkedAt:now});
  assert.equal(renamed.result,'BREAKING');
  assert.deepEqual(renamed.changes.map(item=>[item.kind,item.from,item.to]),[['column-renamed','编号','业务编号']]);

  const pathChanged=compareContract(base,fieldsSnapshot([{name:'业务编号',path:'/order/id'},{name:'金额',path:'/payment/amount'}]),{checkedAt:now});
  assert.equal(pathChanged.result,'BREAKING');
  assert.deepEqual(pathChanged.changes.map(item=>[item.kind,item.column]),[['column-removed','编号'],['column-added','业务编号']]);
});

test('added nullable columns and nullable widening are COMPATIBLE; strict records the addition, additive does not',()=>{
  const added=changed(value=>{value.columns.push({id:'extra',name:'extra',type:'text',nullable:true,unique:false});});
  const strict=compareContract(contract,added,{checkedAt:now});
  assert.equal(strict.result,'COMPATIBLE');
  assert.equal(strict.changes[0]!.kind,'column-added');
  assert.equal(strict.changes[0]!.severity,'COMPATIBLE');
  assert.equal(strict.changes[0]!.noted,true);
  assert.match(strict.changes[0]!.message,/strict 策略：记录提醒/);

  const additive=compareContract({...contract,compatPolicy:'additive'},added,{checkedAt:now});
  assert.equal(additive.result,'COMPATIBLE');
  assert.equal(additive.changes[0]!.noted,false);
  assert.match(additive.changes[0]!.message,/additive 策略：自动纳入/);
  assert.equal(additive.policy,'additive');

  const widened=compareContract(contract,changed(value=>{value.columns.find(item=>item.id==='name')!.nullable=true;}),{checkedAt:now});
  assert.equal(widened.result,'COMPATIBLE');
  assert.deepEqual(widened.changes.map(item=>item.kind),['nullable-widened']);
});

test('unique constraint changes are COMPATIBLE and recorded; policy changes are COMPATIBLE',()=>{
  const uniqueAdded=compareContract(contract,changed(value=>{value.columns.find(item=>item.id==='name')!.unique=true;}),{checkedAt:now});
  assert.equal(uniqueAdded.result,'COMPATIBLE');
  assert.deepEqual(uniqueAdded.changes.map(item=>[item.kind,item.severity,item.noted]),[['unique-added','COMPATIBLE',true]]);
  const uniqueRemoved=compareContract(contract,changed(value=>{value.columns.find(item=>item.id==='id')!.unique=false;}),{checkedAt:now});
  assert.equal(uniqueRemoved.result,'COMPATIBLE');
  assert.deepEqual(uniqueRemoved.changes.map(item=>item.kind),['unique-removed']);
  const policy=compareContract(contract,pgSnapshot,{policy:'additive',checkedAt:now});
  assert.equal(policy.result,'COMPATIBLE');
  assert.deepEqual(policy.changes.map(item=>[item.kind,item.from,item.to]),[['policy-changed','strict','additive']]);
  assert.match(describeContractChanges(policy),/兼容策略从 strict 变更为 additive/);
});

test('advancing a contract increments the version, keeps approval evidence and bounds read-only history',()=>{
  const approved=advanceContract(contract,changed(value=>{value.columns=value.columns.filter(item=>item.id!=='note');}),'strict',now,{reason:'确认下线匿名字段'});
  assert.equal(approved.version,2);
  assert.equal(approved.approvedAt,now);
  assert.equal(approved.approvalReason,'确认下线匿名字段');
  assert.equal(contract.version,1,'the previous version stays immutable');
  assert.equal(contract.approvalReason,undefined);

  let head=contract,history:DataDatasetContract[]=[];
  for(let index=0;index<CONTRACT_HISTORY_LIMIT+2;index++){
    history=contractHistoryAfter(head,history);
    head=advanceContract(head,pgSnapshot,'strict',now);
  }
  assert.equal(head.version,CONTRACT_HISTORY_LIMIT+3);
  assert.equal(history.length,CONTRACT_HISTORY_LIMIT);
  assert.deepEqual(history.map(item=>item.version),Array.from({length:CONTRACT_HISTORY_LIMIT},(_,index)=>index+3));
  assert.equal(new Set(history.map(item=>item.version)).size,history.length);
});

test('the dataset request accepts only a policy and an acknowledged breaking change with a bounded reason',()=>{
  const dataset={name:'订单',description:'',sourceId:'11111111-1111-4111-8111-111111111111',sourceRevision:0,mode:'copy' as const,fields:[{name:'编号',path:'/id'}],status:'active' as const};
  assert.deepEqual(validateDatasetInput({...dataset,contract:{compatPolicy:'additive'}}).contract,{compatPolicy:'additive'});
  assert.deepEqual(validateDatasetInput({...dataset,contract:{}}).contract,{});
  assert.deepEqual(validateDatasetInput({...dataset,acknowledgeBreakingContract:true,contractApprovalReason:'已核对下游消费方'}),{...dataset,acknowledgeBreakingContract:true,contractApprovalReason:'已核对下游消费方'});
  for(const contractValue of [{compatPolicy:'lenient'},{compatPolicy:'strict',columns:[]},'strict',[]])
    assert.throws(()=>validateDatasetInput({...dataset,contract:contractValue}),code('INVALID_DATA_DATASET_INPUT'),JSON.stringify(contractValue));
  assert.throws(()=>validateDatasetInput({...dataset,acknowledgeBreakingContract:true}),code('CONTRACT_APPROVAL_REASON_REQUIRED'));
  for(const value of [
    {...dataset,contractApprovalReason:'原因'},
    {...dataset,acknowledgeBreakingContract:false,contractApprovalReason:'原因'},
    {...dataset,acknowledgeBreakingContract:true,contractApprovalReason:''},
    {...dataset,acknowledgeBreakingContract:true,contractApprovalReason:' 首尾空白 '},
    {...dataset,acknowledgeBreakingContract:true,contractApprovalReason:'x'.repeat(241)},
    {...dataset,acknowledgeBreakingContract:true,contractApprovalReason:'控制\u0000字符'},
    {...dataset,acknowledgeBreakingContract:'true',contractApprovalReason:'原因'},
  ])assert.throws(()=>validateDatasetInput(value),code('INVALID_DATA_DATASET_INPUT'),JSON.stringify(value));
});
