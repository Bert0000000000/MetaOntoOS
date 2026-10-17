export const AI_RUN_EVENT_BATCH_LIMIT=50;
export const AI_RUN_EVENT_BYTES=512*1024;
export const AI_RUN_RECORD_BYTES=1024*1024;
export const AI_RUN_DETAIL_EVENTS=100;

export type AiRunStatus='running'|'waiting'|'completed'|'failed'|'cancelled'|'unknown';
export type AiRunMemberStatus='running'|'inactive'|'completed'|'failed';
export type AiRunTaskStatus='pending'|'in_progress'|'completed'|'deleted';
export type AiRunEventKind='run.started'|'member.spawned'|'member.status'|'task.upsert'|'artifact.added'|'run.status';

export interface AiRunSkill{id:string;name:string}
export interface AiRunMember{
 memberId:string;name:string;employeeId:string;employeeVersion:number;role:string;
 status:AiRunMemberStatus;skills:AiRunSkill[];allowedTools:string[];model?:string;error?:string;
}
export interface AiRunTask{
 taskId:string;subject:string;description:string;status:AiRunTaskStatus;
 owner?:string;blockedBy:string[];revision:number;writeScopes?:string[];updatedAt:string;
}
export interface AiRunArtifact{
 id:string;kind:'text'|'json'|'file';name:string;sha256:string;
 content?:string;ref?:string;at:string;
}
export interface AiRun{
 id:string;objective:string;status:AiRunStatus;startedAt:string;updatedAt:string;endedAt?:string;
 hostId:string;sessionId:string;teamId?:string;source:'dsh';
 members:AiRunMember[];tasks:AiRunTask[];artifacts:AiRunArtifact[];
 latestEventSeq:number;error?:string;
}
export interface AiRunSummary{
 id:string;objective:string;status:AiRunStatus;startedAt:string;updatedAt:string;endedAt?:string;
 hostId:string;sessionId:string;teamId?:string;memberCount:number;taskCount:number;artifactCount:number;latestEventSeq:number;
}
export interface AiRunEventView{
 eventId:string;runId:string;seq:number;kind:AiRunEventKind;at:string;payload:Record<string,unknown>;
}
export interface AiRunDetail{run:AiRun;events:AiRunEventView[]}
export interface AiRunPage{runs:AiRunSummary[];nextCursor:string|null}
export interface AiRunEventInput{
 eventId:string;runId:string;seq:number;kind:AiRunEventKind;at:string;
 payload:Record<string,unknown>;snapshot:AiRun;
}

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA256=/^[0-9a-f]{64}$/i;
const RUN_STATUSES:readonly AiRunStatus[]=['running','waiting','completed','failed','cancelled','unknown'];
const MEMBER_STATUSES:readonly AiRunMemberStatus[]=['running','inactive','completed','failed'];
const TASK_STATUSES:readonly AiRunTaskStatus[]=['pending','in_progress','completed','deleted'];
const EVENT_KINDS:readonly AiRunEventKind[]=['run.started','member.spawned','member.status','task.upsert','artifact.added','run.status'];

const object=(value:unknown):value is Record<string,unknown>=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const exact=(value:unknown,required:readonly string[],optional:readonly string[]=[]):value is Record<string,unknown>=>object(value)&&required.every(key=>Object.hasOwn(value,key))&&Object.keys(value).every(key=>required.includes(key)||optional.includes(key));
const text=(value:unknown,max:number,min=1):value is string=>typeof value==='string'&&value.length<=max&&value.trim().length>=min&&!value.includes('\0');
const optionalText=(value:unknown,max:number)=>value===undefined||text(value,max,0);
const iso=(value:unknown)=>typeof value==='string'&&Number.isFinite(Date.parse(value));
const array=(value:unknown,max:number):value is unknown[]=>Array.isArray(value)&&value.length<=max;
const safe=(value:unknown,min=0)=>Number.isSafeInteger(value)&&Number(value)>=min;
const bytes=(value:unknown,max:number)=>{try{return new TextEncoder().encode(JSON.stringify(value)).byteLength<=max;}catch{return false;}};
const freeze=<T>(value:T):T=>{if(value&&typeof value==='object'){for(const child of Object.values(value as Record<string,unknown>))freeze(child);Object.freeze(value);}return value;};

export function parseAiRun(input:unknown):AiRun|null{
 if(!exact(input,['id','objective','status','startedAt','updatedAt','hostId','sessionId','source','members','tasks','artifacts','latestEventSeq'],['endedAt','teamId','error']))return null;
 if(typeof input.id!=='string'||!UUID.test(input.id)||!text(input.objective,4000,0)||!RUN_STATUSES.includes(input.status as AiRunStatus))return null;
 if(!iso(input.startedAt)||!iso(input.updatedAt)||(input.endedAt!==undefined&&!iso(input.endedAt)))return null;
 if(!text(input.hostId,200)||!text(input.sessionId,200)||(input.teamId!==undefined&&!text(input.teamId,200))||input.source!=='dsh')return null;
 if(!safe(input.latestEventSeq)||(input.error!==undefined&&!text(input.error,4000,0)))return null;
 if(!array(input.members,20)||!array(input.tasks,200)||!array(input.artifacts,50))return null;
 const memberIds=new Set<string>(),taskIds=new Set<string>(),artifactIds=new Set<string>(),artifactHashes=new Set<string>();
 for(const member of input.members){
  if(!exact(member,['memberId','name','employeeId','employeeVersion','role','status','skills','allowedTools'],['model','error']))return null;
  if(!text(member.memberId,200)||memberIds.has(member.memberId)||!text(member.name,200)||!text(member.employeeId,200)||!safe(member.employeeVersion,1)||!text(member.role,100,0))return null;
  if(!MEMBER_STATUSES.includes(member.status as AiRunMemberStatus)||!array(member.skills,20)||!array(member.allowedTools,100))return null;
  memberIds.add(member.memberId);
  if(member.skills.some(item=>!exact(item,['id','name'])||!text(item.id,100)||!text(item.name,200)))return null;
  if(member.allowedTools.some(item=>!text(item,200)))return null;
  if(member.model!==undefined&&!text(member.model,300,0)||member.error!==undefined&&!text(member.error,2000,0))return null;
 }
 for(const task of input.tasks){
  if(!exact(task,['taskId','subject','description','status','blockedBy','revision','updatedAt'],['owner','writeScopes']))return null;
  if(!text(task.taskId,200)||taskIds.has(task.taskId)||!text(task.subject,200)||!text(task.description,4000,0)||!TASK_STATUSES.includes(task.status as AiRunTaskStatus)||!safe(task.revision)||!iso(task.updatedAt))return null;
  if(!array(task.blockedBy,50)||task.blockedBy.some(item=>!text(item,200))||task.owner!==undefined&&!text(task.owner,200,0))return null;
  if(task.writeScopes!==undefined&&(!array(task.writeScopes,50)||task.writeScopes.some(item=>!text(item,500,0))))return null;
  taskIds.add(task.taskId);
 }
 for(const artifact of input.artifacts){
  if(!exact(artifact,['id','kind','name','sha256','at'],['content','ref']))return null;
  if(!text(artifact.id,200)||artifactIds.has(artifact.id)||!['text','json','file'].includes(String(artifact.kind))||!text(artifact.name,200)||typeof artifact.sha256!=='string'||!SHA256.test(artifact.sha256)||artifactHashes.has(artifact.sha256.toLowerCase())||!iso(artifact.at))return null;
  if(artifact.content!==undefined&&!text(artifact.content,256*1024,0)||artifact.ref!==undefined&&!text(artifact.ref,500,0))return null;
  artifactIds.add(artifact.id);artifactHashes.add(artifact.sha256.toLowerCase());
 }
 if(!bytes(input,AI_RUN_RECORD_BYTES))return null;
 return freeze(structuredClone(input) as unknown as AiRun);
}

export function parseAiRunEventInput(input:unknown):AiRunEventInput|null{
 if(!exact(input,['eventId','runId','seq','kind','at','payload','snapshot']))return null;
 if(typeof input.eventId!=='string'||!UUID.test(input.eventId)||typeof input.runId!=='string'||!UUID.test(input.runId)||!safe(input.seq,1))return null;
 if(!EVENT_KINDS.includes(input.kind as AiRunEventKind)||!iso(input.at)||!object(input.payload)||!bytes(input.payload,256*1024))return null;
 const snapshot=parseAiRun(input.snapshot);if(!snapshot||snapshot.id!==input.runId||snapshot.latestEventSeq!==input.seq)return null;
 return freeze(structuredClone({eventId:input.eventId,runId:input.runId,seq:input.seq,kind:input.kind,at:input.at,payload:input.payload,snapshot}) as AiRunEventInput);
}

export function parseAiRunEventView(input:unknown):AiRunEventView|null{
 if(!exact(input,['eventId','runId','seq','kind','at','payload']))return null;
 if(typeof input.eventId!=='string'||!UUID.test(input.eventId)||typeof input.runId!=='string'||!UUID.test(input.runId)||!safe(input.seq,1)||!EVENT_KINDS.includes(input.kind as AiRunEventKind)||!iso(input.at)||!object(input.payload)||!bytes(input.payload,256*1024))return null;
 return freeze(structuredClone(input) as unknown as AiRunEventView);
}

export function parseAiRunSummary(input:unknown):AiRunSummary|null{
 if(!exact(input,['id','objective','status','startedAt','updatedAt','hostId','sessionId','memberCount','taskCount','artifactCount','latestEventSeq'],['endedAt','teamId']))return null;
 if(typeof input.id!=='string'||!UUID.test(input.id)||!text(input.objective,4000,0)||!RUN_STATUSES.includes(input.status as AiRunStatus)||!iso(input.startedAt)||!iso(input.updatedAt)||(input.endedAt!==undefined&&!iso(input.endedAt)))return null;
 if(!text(input.hostId,200)||!text(input.sessionId,200)||(input.teamId!==undefined&&!text(input.teamId,200))||!safe(input.memberCount)||!safe(input.taskCount)||!safe(input.artifactCount)||!safe(input.latestEventSeq))return null;
 return freeze(structuredClone(input) as unknown as AiRunSummary);
}

export function parseAiRunPage(input:unknown):AiRunPage|null{
 if(!exact(input,['runs','nextCursor'])||!array(input.runs,50)||(input.nextCursor!==null&&typeof input.nextCursor!=='string'))return null;
 const runs=[];for(const run of input.runs){const parsed=parseAiRunSummary(run);if(!parsed)return null;runs.push(parsed);}
 return freeze({runs,nextCursor:input.nextCursor as string|null});
}

export function parseAiRunDetail(input:unknown):AiRunDetail|null{
 if(!exact(input,['run','events'])||!array(input.events,AI_RUN_DETAIL_EVENTS))return null;
 const run=parseAiRun(input.run);if(!run)return null;
 const events=[];for(const event of input.events){const parsed=parseAiRunEventView(event);if(!parsed||parsed.runId!==run.id)return null;events.push(parsed);}
 return freeze({run,events});
}
