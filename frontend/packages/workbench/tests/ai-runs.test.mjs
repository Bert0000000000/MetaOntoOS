import test from 'node:test';
import assert from 'node:assert/strict';
import {employeeComponentDriver} from './employee-component-driver.mjs';

const at='2026-10-17T00:00:00.000Z',runId='11111111-1111-4111-8111-111111111111',memberId='22222222-2222-4222-8222-222222222222';
const run={id:runId,objective:'双人调度验收',status:'completed',startedAt:at,updatedAt:at,endedAt:at,hostId:'dsh-host',sessionId:runId,teamId:runId,source:'dsh',latestEventSeq:2,members:[{memberId,name:'analyst',employeeId:'33333333-3333-4333-8333-333333333333',employeeVersion:1,role:'资料分析员',status:'completed',skills:[{id:'source-review',name:'资料核对'}],allowedTools:['read']}],tasks:[{taskId:'task-1',subject:'核对资料',description:'核对并标注出处',status:'completed',blockedBy:[],revision:1,updatedAt:at}],artifacts:[{id:'artifact-1',kind:'text',name:'核对结果',sha256:'a'.repeat(64),content:'结论与出处',at}]};
const summary={id:runId,objective:run.objective,status:run.status,startedAt:at,updatedAt:at,endedAt:at,hostId:run.hostId,sessionId:run.sessionId,teamId:run.teamId,memberCount:1,taskCount:1,artifactCount:1,latestEventSeq:2};
const events=[{eventId:'44444444-4444-4444-8444-444444444444',runId,seq:1,kind:'run.started',at,payload:{objective:run.objective}},{eventId:'55555555-5555-4555-8555-555555555555',runId,seq:2,kind:'run.status',at,payload:{status:'completed'}}];

test('run workspace renders the real run, members, tasks, artifacts and event timeline',()=>{
 const driver=employeeComponentDriver(),view=driver.mount(driver.RunWorkspaceView,{runs:[summary],selected:runId,detail:{run,events},loading:false,detailLoading:false,error:'',onSelect(){},onRefresh(){}});
 const text=JSON.stringify(view.tree);
 for(const label of ['双人调度验收','资料分析员','核对资料','核对结果','结论与出处','run.started','run.status','已完成'])assert.ok(text.includes(label),label);
 assert.equal(text.includes('暂无真实运行记录'),false);
 view.unmount();
});

test('run workspace shows an honest empty state instead of invented runs',()=>{
 const driver=employeeComponentDriver(),view=driver.mount(driver.RunWorkspaceView,{runs:[],selected:null,detail:null,loading:false,detailLoading:false,error:'',onSelect(){},onRefresh(){}});
 assert.ok(JSON.stringify(view.tree).includes('暂无真实运行记录'));
 view.unmount();
});
