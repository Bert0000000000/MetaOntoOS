import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import postgres from 'postgres';
import {AiRepository} from '../src/ai/repository.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import {readConfig} from '../src/config.ts';
import type {AiRun,AiRunEventInput} from '../../frontend/packages/workbench/src/contracts/ai-runs.ts';
// @ts-expect-error shared executable acceptance helper intentionally has no declaration file
import {assertAiDatabaseTarget} from '../../scripts/ai-acceptance-scope.mjs';

const at='2026-10-17T00:00:00.000Z';
const code=(expected:string)=>(error:any)=>error.code===expected;
async function connection(){assert.equal(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS,'true');const base=await readConfig(),saved=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));assertAiDatabaseTarget({applicationUrl:base.databaseUrl,adminUrl:saved.databaseUrl});return {base,admin:postgres(saved.databaseUrl,{max:2,onnotice:()=>{}})};}
async function cleanup(admin:ReturnType<typeof postgres>,workspaceId:string){assert.match(workspaceId,/^test-ai-runs-[0-9a-f-]{36}$/);await admin.begin(async tx=>{await tx`delete from metaontoos_ai.run_events where workspace_id=${workspaceId}`;await tx`delete from metaontoos_ai.runs where workspace_id=${workspaceId}`;await tx`delete from metaontoos_shared.history where workspace_id=${workspaceId}`;await tx`delete from metaontoos_shared.workspaces where id=${workspaceId}`;});}

test('run ledger is append-only, idempotent, versioned and readable as a bounded projection',async()=>{
 const {base,admin}=await connection(),workspaceId='test-ai-runs-'+randomUUID(),config={...base,auth:undefined,workspaceId},shared=new SharedRepository(config),repo=new AiRepository(config);
 try{await shared.prepare();
  const runId=randomUUID(),hostId='test-dsh-host',sessionId=randomUUID(),memberId=randomUUID(),employeeId=randomUUID();
  const baseRun:AiRun={id:runId,objective:'双人调度验收',status:'running',startedAt:at,updatedAt:at,hostId,sessionId,teamId:sessionId,source:'dsh',members:[],tasks:[],artifacts:[],latestEventSeq:1};
  const event=(kind:AiRunEventInput['kind'],seq:number,payload:Record<string,unknown>,snapshot:AiRun):AiRunEventInput=>({eventId:randomUUID(),runId,seq,kind,at,payload,snapshot:{...structuredClone(snapshot),latestEventSeq:seq,updatedAt:at}});
  const started=event('run.started',1,{objective:baseRun.objective},baseRun);
  const first=await repo.ingestRunEvents({events:[started]});assert.deepEqual(first,{accepted:1,duplicates:0,latestSeq:1});
  assert.deepEqual(await repo.ingestRunEvents({events:[started]}),{accepted:0,duplicates:1,latestSeq:0});
  const member={memberId,name:'analyst',employeeId,employeeVersion:1,role:'资料分析员',status:'running' as const,skills:[{id:'source-review',name:'资料核对'}],allowedTools:['read']};
  const withMember:AiRun={...baseRun,members:[member],latestEventSeq:2};
  assert.equal((await repo.ingestRunEvents({events:[event('member.spawned',2,{memberId},withMember)]})).accepted,1);
  const task={taskId:'task-1',subject:'核对资料',description:'核对并标注出处',status:'pending' as const,blockedBy:[],revision:0,updatedAt:at};
  const withTask:AiRun={...withMember,tasks:[task],latestEventSeq:3};
  assert.equal((await repo.ingestRunEvents({events:[event('task.upsert',3,{task},withTask)]})).accepted,1);
  const page=await repo.listRuns({limit:10});assert.equal(page.runs.length,1);assert.equal(page.runs[0]?.memberCount,1);assert.equal(page.runs[0]?.taskCount,1);assert.equal(page.runs[0]?.latestEventSeq,3);
  const detail=await repo.getRun(runId);assert.equal(detail.run.members[0]?.employeeId,employeeId);assert.deepEqual(detail.events.map(item=>item.kind),['run.started','member.spawned','task.upsert']);
  await assert.rejects(repo.ingestRunEvents({events:[event('task.upsert',2,{task},withTask)]}),code('RUN_EVENT_STALE'));
  await assert.rejects(repo.ingestRunEvents({events:[event('task.upsert',5,{task},withTask)]}),code('RUN_EVENT_GAP'));
  const completed:AiRun={...withTask,tasks:[{...task,status:'completed',revision:1}],status:'completed',endedAt:at,latestEventSeq:4};
  assert.equal((await repo.ingestRunEvents({events:[event('run.status',4,{status:'completed'},completed)]})).accepted,1);
  await assert.rejects(repo.ingestRunEvents({events:[event('run.status',5,{status:'running'},{...completed,status:'running',latestEventSeq:5})]}),code('RUN_TERMINAL'));
  const terminal=await repo.getRun(runId);assert.equal(terminal.run.status,'completed');assert.equal(terminal.events.length,4);
 }finally{await Promise.all([repo.close(),shared.close()]);try{await cleanup(admin,workspaceId);}finally{await admin.end();}}
});
