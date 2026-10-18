import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {parseAiRun,parseAiRunDetail,parseAiRunEventInput,parseAiRunPage} from '../../frontend/packages/workbench/src/contracts/ai-runs.ts';
import type {AiRun} from '../../frontend/packages/workbench/src/contracts/ai-runs.ts';

const at='2026-10-17T00:00:00.000Z',memberId=randomUUID(),runId=randomUUID();
const run:AiRun={
 id:runId,objective:'双人调度验收',status:'running',startedAt:at,updatedAt:at,hostId:'test-host',sessionId:randomUUID(),teamId:randomUUID(),source:'dsh',latestEventSeq:1,
 members:[{memberId,name:'analyst',employeeId:randomUUID(),employeeVersion:1,role:'资料分析员',status:'running',skills:[{id:'source-review',name:'资料核对'}],allowedTools:['read']}],
 tasks:[{taskId:'task-1',subject:'核对资料',description:'核对并标注出处',status:'pending',blockedBy:[],revision:0,updatedAt:at}],
 artifacts:[{id:'artifact-1',kind:'text',name:'核对结果',sha256:'a'.repeat(64),content:'结论',at}],
};
const event={eventId:randomUUID(),runId,seq:1,kind:'run.started' as const,at,payload:{objective:run.objective},snapshot:run};

test('run contracts accept the bounded snapshot and append-only event shape',()=>{
 assert.deepEqual(parseAiRun(run),run);
 assert.deepEqual(parseAiRunEventInput(event),event);
 const detail=parseAiRunDetail({run,events:[{eventId:event.eventId,runId,seq:1,kind:'run.started',at,payload:event.payload}]});assert.ok(detail);assert.equal(detail.run.id,runId);
 const summary={id:run.id,objective:run.objective,status:run.status,startedAt:run.startedAt,updatedAt:run.updatedAt,hostId:run.hostId,sessionId:run.sessionId,teamId:run.teamId,memberCount:1,taskCount:1,artifactCount:1,latestEventSeq:1};
 assert.ok(parseAiRunPage({runs:[summary],nextCursor:null}));
});

test('run contracts reject extra fields, duplicate identities, sequence drift and oversized payloads',()=>{
 assert.equal(parseAiRun({...run,extra:true}),null,'extra run key');
 assert.equal(parseAiRun({...run,members:[run.members[0],run.members[0]]}),null,'duplicate member');
 assert.equal(parseAiRun({...run,tasks:[run.tasks[0],run.tasks[0]]}),null,'duplicate task');
 assert.equal(parseAiRun({...run,artifacts:[{...run.artifacts[0],content:'x'.repeat(256*1024+1)}]}),null,'artifact bound');
 assert.equal(parseAiRunEventInput({...event,snapshot:{...run,latestEventSeq:2}}),null,'snapshot sequence mismatch');
 assert.equal(parseAiRunEventInput({...event,seq:2}),null,'event sequence mismatch');
 assert.equal(parseAiRunDetail({run,events:[{eventId:randomUUID(),runId:randomUUID(),seq:1,kind:'run.started',at,payload:{}}]}),null,'detail run mismatch');
 const summary={id:run.id,objective:run.objective,status:run.status,startedAt:run.startedAt,updatedAt:run.updatedAt,hostId:run.hostId,sessionId:run.sessionId,memberCount:1,taskCount:1,artifactCount:1,latestEventSeq:1};
 assert.equal(parseAiRunPage({runs:Array(51).fill(summary),nextCursor:null}),null,'page bound');
});
