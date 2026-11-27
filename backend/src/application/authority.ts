import type {SharedState} from '../../../frontend/packages/workbench/src/contracts/shared.ts';
import {evaluateAccess} from '../shared/domain.ts';
import {decimal,formatDecimal} from '../ontology/object-query.ts';
import {fingerprint,reject} from './provider.ts';
export function applicationReadAuthority(state:SharedState,principalId:string,age=0){
 const member=state.members.find(m=>m.id===principalId&&m.kind==='human'&&m.status==='active');
 if(!member)reject('APPLICATION_ACTOR_FORBIDDEN',403);
 for(const resourceId of ['ontology','data','application']){
  const access=evaluateAccess(state,{subjectId:principalId,resourceId,action:'read',sessionAgeMinutes:age},false);
  if(access.decision!=='allow'||access.scope!=='all'||access.hiddenFields.length)reject('APPLICATION_READ_FORBIDDEN',403);
 }
 const resource=state.resources.find(r=>r.id==='application');
 if(resource?.centre!=='APP'||resource.kind!=='business')reject('APPLICATION_RESOURCE_UNAVAILABLE',503);
}
/** Authoring is a definition write, not a business write; it never needs or consumes an execution policy. */
export function applicationAuthoringAuthority(state:SharedState,principalId:string,age=0,write=false){
 applicationReadAuthority(state,principalId,age);
 if(!write)return;
 const access=evaluateAccess(state,{subjectId:principalId,resourceId:'application',action:'write',amount:0,sessionAgeMinutes:age},true);
 if(access.decision==='deny'||access.scope!=='all'||access.hiddenFields.length)reject('APPLICATION_WRITE_FORBIDDEN',403);
}
export function applicationAuthority(state:SharedState,principalId:string,amount:string,age=0,confirm=false){
 applicationReadAuthority(state,principalId,age);
 const number=Number(amount);
 if(!Number.isFinite(number)||number<0||formatDecimal(decimal(String(number)))!==formatDecimal(decimal(amount)))reject('APPLICATION_AMOUNT_UNSUPPORTED',422);
 const matches=state.policies.filter(p=>p.status==='active'&&p.effective?.resourceId==='application');
 if(matches.length!==1)reject('APPLICATION_POLICY_UNAVAILABLE',403);
 const policy=matches[0]!,config=policy.effective!,group=state.groups.find(g=>g.id===config.confirmGroupId);
 if(!['auto','manual'].includes(config.mode)||!Number.isFinite(config.maxAmount)||config.maxAmount<0||!Number.isSafeInteger(config.validMinutes)||config.validMinutes<1||config.validMinutes>120||!group||!state.members.some(m=>m.status==='active'&&m.kind==='human'&&group.memberIds.includes(m.id)))reject('APPLICATION_POLICY_UNAVAILABLE',403);
 const access=evaluateAccess(state,{subjectId:principalId,resourceId:'application',action:'write',amount:number,sessionAgeMinutes:age},true);
 if(access.decision==='deny'||access.scope!=='all'||access.hiddenFields.length)reject('APPLICATION_WRITE_FORBIDDEN',403);
 if(confirm&&!group!.memberIds.includes(principalId))reject('APPLICATION_CONFIRM_GROUP_REQUIRED',403);
 return {policyId:policy.id,policyVersion:policy.version,policy:fingerprint({id:policy.id,version:policy.version,config}),minutes:config.validMinutes};
}
