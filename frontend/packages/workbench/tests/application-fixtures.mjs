export const selection={objectId:'orders',version:'1.0',actionId:'review',flowId:'flow'};
export const proposalId='11111111-1111-4111-8111-111111111111';
export const request={...selection,filters:[{propertyId:'amount',op:'gt',value:'100000'}],parameters:{},idempotencyKey:'create-one'};
export const view={
 proposal:{id:proposalId,status:'pending',revision:0,digest:'a'.repeat(64),request,proposer:{accountId:'account',principalId:'human',invocation:'agent'},createdAt:'2026-10-20T00:00:00Z',expiresAt:'2099-10-20T00:10:00Z',amount:'120000',
 targets:[{businessIdentityKey:'[["id","string","001"]]',canonicalRowId:'row',revision:0,before:{review:'未复核'},after:{review:'待复核'},relevant:{},definitionFingerprint:'a'.repeat(64),identitySchemaFingerprint:'b'.repeat(64),platformSchemaFingerprint:'c'.repeat(64)}],
 pins:{definition:'a'.repeat(64),sources:'b'.repeat(64),provider:'platform-property-update@1',policy:'c'.repeat(64),policyId:'policy',policyVersion:1},confirmation:null,result:null},
 audit:[{id:'22222222-2222-4222-8222-222222222222',proposalId,event:'proposed',actorId:'human',accountId:'account',invocation:'agent',at:'2026-10-20T00:00:00Z',digest:'a'.repeat(64),errorCode:null,result:null}],
 eligibility:{canConfirm:true,canExecute:false,code:'HUMAN_CONFIRMATION_REQUIRED',confirmGroupId:'confirmers'}
};
export function succeededView(){
 const current=structuredClone(view),p=current.proposal;p.status='succeeded';p.revision=2;
 p.confirmation={accountId:'account',principalId:'human',sessionId:'session',at:'2026-10-20T00:01:00Z',expiresAt:'2099-10-20T00:10:00Z',digest:p.digest};
 p.result={executionId:'55555555-5555-4555-8555-555555555555',finishedAt:'2026-10-20T00:02:00Z',errorCode:null,changes:p.targets.map(target=>({businessIdentityKey:target.businessIdentityKey,revision:target.revision+1,values:target.after,updatedAt:'2026-10-20T00:02:00Z'}))};
 current.audit.push({...current.audit[0],id:'33333333-3333-4333-8333-333333333333',event:'confirmed',invocation:'human',at:p.confirmation.at},{...current.audit[0],id:'44444444-4444-4444-8444-444444444444',event:'succeeded',invocation:'human',at:p.result.finishedAt,result:p.result});
 current.eligibility={...current.eligibility,canConfirm:false,canExecute:false,code:'APPLICATION_TERMINAL'};return current;
}
