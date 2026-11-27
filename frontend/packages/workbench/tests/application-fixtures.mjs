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
 current.eligibility={...current.eligibility,canConfirm:false,canExecute:false,canCompensate:true,code:'EXPLICIT_COMPENSATION_REQUIRED'};return current;
}
export function compensatedView(){
 const current=succeededView(),p=current.proposal;p.status='compensated';p.revision=3;
 p.compensation={executionId:'77777777-7777-4777-8777-777777777777',finishedAt:'2026-10-20T00:03:00Z',at:'2026-10-20T00:03:00Z',accountId:'account',principalId:'human',reverted:p.targets.map(target=>({businessIdentityKey:target.businessIdentityKey,revision:target.revision+2,values:target.before,updatedAt:'2026-10-20T00:03:00Z'}))};
 current.audit.push({...current.audit[0],id:'88888888-8888-4888-8888-888888888888',event:'compensated',invocation:'human',at:p.compensation.at,result:null});
 current.eligibility={...current.eligibility,canConfirm:false,canExecute:false,canCompensate:false,code:'APPLICATION_TERMINAL'};return current;
}
export const appId='66666666-6666-4666-8666-666666666666';
export const appDraft={name:'订单复核应用',description:'订单复核流程',modelId:'orders-model',modelVersion:'1.0',objectId:'orders',objectVersion:'1.0',actionId:'review',flowId:'flow',forms:[{id:'form-1',name:'复核表单',fields:[{propertyId:'review',label:'复核',required:true}]}],tasks:[{id:'task-1',name:'复核任务',formId:'form-1'}]};
export const app={id:appId,...appDraft,status:'draft',revision:0,createdAt:'2026-10-20T00:00:00Z',updatedAt:'2026-10-20T00:00:00Z',createdBy:{accountId:'account',principalId:'human'},publishedAt:null,publishedBy:null,publishedDefinition:null,provider:null,retiredAt:null,retiredBy:null};
export const appSummary={id:appId,name:appDraft.name,status:'draft',revision:0,modelId:appDraft.modelId,modelVersion:'1.0',objectId:'orders',objectVersion:'1.0',actionId:'review',flowId:'flow',updatedAt:app.updatedAt};
export const publishedApp={...app,status:'published',revision:1,publishedAt:'2026-10-20T00:05:00Z',updatedAt:'2026-10-20T00:05:00Z',publishedBy:{accountId:'account',principalId:'human'},publishedDefinition:'a'.repeat(64),provider:'platform-property-update@1'};
export const retiredApp={...publishedApp,status:'retired',revision:2,retiredAt:'2026-10-20T00:06:00Z',retiredBy:{accountId:'account',principalId:'human'}};
