import test from 'node:test';
import assert from 'node:assert/strict';
import {integrationComponentDriver,findDataElement,dataText,dataButton} from './data-integration-component-driver.mjs';
import {datasetId,dataset,datasetDetail} from './data-integration-fixtures.mjs';

const driver=integrationComponentDriver();
const proposalId='44444444-4444-4444-8444-444444444444',approvedId='55555555-5555-4555-8555-555555555555',logId='66666666-6666-4666-8666-666666666666';
const proposal=(overrides={})=>({id:proposalId,targetKind:'dataset',targetId:datasetId,baseRevision:dataset.revision,digest:'a'.repeat(64),status:'submitted',proposedBy:'operator',proposedAt:'2026-11-06T01:00:00.000Z',reviewedBy:null,reviewedAt:null,rejectionReason:null,appliedRevision:null,createdAt:'2026-11-06T01:00:00.000Z',updatedAt:'2026-11-06T01:00:00.000Z',...overrides});
const proposalDetail=(overrides={})=>({...proposal(overrides),change:{name:'新名称'}});
const logItem=(overrides={})=>({id:logId,proposalId:null,targetKind:'dataset',targetId:datasetId,version:2,changeKind:'direct-save',beforeDigest:'b'.repeat(64),afterDigest:'c'.repeat(64),actorId:'operator',at:'2026-11-06T02:00:00.000Z',...overrides});
const projectionItem=(overrides={})=>({targetKind:'dataset',targetId:datasetId,version:2,digest:'c'.repeat(64),summary:{name:'接口订单',description:'订单数据',contractVersion:1,contractPolicy:'strict',partitioning:null,qualityRuleCount:0,qualityPolicy:'off',slo:false,schemaColumns:null},updatedAt:'2026-11-06T02:00:00.000Z',...overrides});
const list=(items=[proposal()])=>({items,nextCursor:null});
const logList=(items=[logItem()])=>({items,nextCursor:null});
const projectionList=(items=[projectionItem()])=>({items,nextCursor:null,total:items.length});
const change=(view,name,value)=>{const element=findDataElement(view.tree,node=>node.props.name===name);assert.ok(element,name);element.props.onChange({target:{value}});};
const check=(view,name,checked)=>{const element=findDataElement(view.tree,node=>node.props.name===name);assert.ok(element,name);element.props.onChange({target:{checked}});};
const submit=view=>{const form=findDataElement(view.tree,node=>node.type==='form');assert.ok(form);form.props.onSubmit({preventDefault(){}});};

function service(overrides={}){
  const calls=[];
  return {calls,
    metadataProposals:async(query)=>{calls.push(['proposals',query]);return list();},
    createMetadataProposal:async(input)=>{calls.push(['create',input]);return proposalDetail({...input,status:input.status});},
    approveMetadataProposal:async id=>{calls.push(['approve',id]);return proposalDetail({id,status:'approved',reviewedBy:'operator',reviewedAt:'2026-11-06T01:05:00.000Z'});},
    rejectMetadataProposal:async(id,input)=>{calls.push(['reject',id,input]);return proposalDetail({id,status:'rejected',reviewedBy:'operator',reviewedAt:'2026-11-06T01:05:00.000Z',rejectionReason:input.reason});},
    applyMetadataProposal:async(id,input)=>{calls.push(['apply',id,input]);return {proposal:proposalDetail({id,status:'applied',appliedRevision:1}),datasetRevision:1};},
    metadataChangesLog:async(query)=>{calls.push(['log',query]);return logList();},
    metadataChangesProjection:async query=>projectionList(),
    rebuildMetadataChanges:async(input)=>{calls.push(['rebuild',input]);return input?.dryRun?{targets:1,checksum:'d'.repeat(64),dryRun:true,rebuilt:0,consistent:true}:{targets:1,checksum:'d'.repeat(64),dryRun:false,rebuilt:1,consistent:true};},
    getDataset:async()=>({...datasetDetail,dataset:{...dataset,revision:1,name:'新名称'}}),
    ...overrides};
}

test('the metadata panel creates a fieldized proposal and keeps an empty state',async()=>{
  const api=service({metadataProposals:async()=>list([]),metadataChangesLog:async()=>logList([]),metadataChangesProjection:async()=>projectionList([])}),saved=[];
  const view=driver.mount(driver.DataMetadataChangePanel,{service:api,detail:datasetDetail,onSaved:value=>saved.push(value)});await view.flush();
  let text=dataText(view.tree);
  assert.match(text,/元数据变更/);assert.match(text,/尚无提案/);assert.match(text,/尚无版本记录/);
  check(view,'metadata-include-name',true);await view.flush();change(view,'metadata-name','新名称');await view.flush();
  check(view,'metadata-include-contract',true);await view.flush();change(view,'metadata-contract-policy','additive');await view.flush();
  submit(view);await view.flush();
  const created=api.calls.find(call=>call[0]==='create');
  assert.ok(created);
  assert.deepEqual(created[1],{targetKind:'dataset',targetId:datasetId,baseRevision:dataset.revision,change:{name:'新名称',contract:{compatPolicy:'additive'}},status:'submitted'});
  assert.match(dataText(view.tree),/尚无提案/,'the list reloads after a create');
  check(view,'metadata-include-name',true);await view.flush();change(view,'metadata-name','草稿名称');await view.flush();
  dataButton(view.tree,'保存草稿').props.onClick();await view.flush();
  assert.equal(api.calls.filter(call=>call[0]==='create').length,2);
  assert.equal(api.calls.filter(call=>call[0]==='create')[1][1].status,'draft');
  assert.equal(saved.length,0);
  view.unmount();
});

test('approve, reject with a reason and apply carry the proposal id and refresh the dataset',async()=>{
  const approved=proposal({id:approvedId,status:'approved'}),api=service({metadataProposals:async()=>list([proposal(),approved])}),saved=[];
  const view=driver.mount(driver.DataMetadataChangePanel,{service:api,detail:datasetDetail,onSaved:value=>saved.push(value)});await view.flush();
  dataButton(view.tree,'批准').props.onClick();await view.flush();
  assert.deepEqual(api.calls.find(call=>call[0]==='approve'),['approve',proposalId]);
  dataButton(view.tree,'拒绝').props.onClick();await view.flush();
  change(view,'metadata-reject-'+proposalId,'命名不符合规范');await view.flush();
  dataButton(view.tree,'确认拒绝').props.onClick();await view.flush();
  assert.deepEqual(api.calls.find(call=>call[0]==='reject'),['reject',proposalId,{reason:'命名不符合规范'}]);
  dataButton(view.tree,'应用').props.onClick();await view.flush();
  const applied=api.calls.find(call=>call[0]==='apply');
  assert.deepEqual(applied.slice(1),[approvedId,{}]);
  assert.equal(saved.length,1);assert.equal(saved[0].dataset.name,'新名称','apply reloads the dataset and reports it upward');
  view.unmount();
});

test('the append-only log and projection rebuild are rendered with their real evidence',async()=>{
  const api=service(),view=driver.mount(driver.DataMetadataChangePanel,{service:api,detail:datasetDetail,onSaved(){}});await view.flush();
  let text=dataText(view.tree);
  assert.match(text,/v2 · 直接保存/);assert.match(text,/operator/);assert.match(text,/1 个目标/);
  dataButton(view.tree,'校验并重建投影').props.onClick();await view.flush();
  const calls=api.calls.filter(call=>call[0]==='rebuild');
  assert.deepEqual(calls.map(call=>call[1]),[{dryRun:true},{dryRun:false}]);
  text=dataText(view.tree);
  assert.match(text,/与当前索引一致/);assert.match(text,/已重建 1 个目标/);
  view.unmount();
});

test('read-only, permission and empty-index states stay explicit',async()=>{
  const readOnly=driver.mount(driver.DataMetadataChangePanel,{service:service(),detail:{...datasetDetail,canManage:false},onSaved(){}});await readOnly.flush();
  assert.match(dataText(readOnly.tree),/仅显示已有版本记录/);
  assert.equal(dataButton(readOnly.tree,'提交审批'),null);
  assert.equal(dataButton(readOnly.tree,'校验并重建投影'),null);
  readOnly.unmount();
  const denied=driver.mount(driver.DataMetadataChangePanel,{service:service({metadataProposals:async()=>{throw Object.assign(new Error('forbidden'),{status:403});}}),detail:datasetDetail,onSaved(){}});await denied.flush();
  assert.match(dataText(denied.tree),/没有此操作需要的数据权限/);
  denied.unmount();
  const unsupported=driver.mount(driver.DataMetadataChangePanel,{service:{},detail:datasetDetail,onSaved(){}});await unsupported.flush();
  assert.match(dataText(unsupported.tree),/未提供元数据变更接口/);
  unsupported.unmount();
});
