import type {ObjectFilter} from './object-query.mjs';
import type {PlatformValue} from './object-state.ts';
export interface ExecutionBinding {
 provider:'platform-property-update';version:1;resourceId:'application';
 assignments:({propertyId:string;value:PlatformValue}|{propertyId:string;parameter:string})[];
 preconditions:ObjectFilter[];
 amount:{kind:'nonmonetary'}|{kind:'sum';propertyId:string};
}
export interface ApplicationSelection {objectId:string;version:string;actionId:string;flowId:string}
export interface ProposalInput extends ApplicationSelection {appId?:string;filters:ObjectFilter[];parameters:Record<string,PlatformValue>;idempotencyKey:string}
export interface ProposalDecision {digest:string;revision:number;idempotencyKey:string}
export interface ProposalTarget {
 businessIdentityKey:string;canonicalRowId:string;revision:number;
 before:Record<string,unknown>;after:Record<string,PlatformValue>;
 relevant:Record<string,unknown>;definitionFingerprint:string;identitySchemaFingerprint:string;platformSchemaFingerprint:string;
}
export interface AppliedState {businessIdentityKey:string;revision:number;values:Record<string,PlatformValue>;updatedAt:string}
export interface ProposalCompensation {executionId:string;finishedAt:string;at:string;accountId:string;principalId:string;reverted:AppliedState[]}
export interface ApplicationProposal {
 id:string;status:'pending'|'confirmed'|'succeeded'|'failed'|'unknown'|'compensated';revision:number;digest:string;
 request:ProposalInput;proposer:{accountId:string;principalId:string;invocation:'human'|'agent'};
 createdAt:string;expiresAt:string;amount:string;targets:ProposalTarget[];
 pins:{definition:string;sources:string;provider:string;policy:string;policyId:string;policyVersion:number};
 confirmation:null|{accountId:string;principalId:string;sessionId:string;at:string;expiresAt:string;digest:string};
 result:null|{executionId:string;finishedAt:string;errorCode:string|null;changes:AppliedState[]};
 compensation?:null|ProposalCompensation;
}
export interface ApplicationAudit {id:string;proposalId:string;event:string;actorId:string;accountId:string;invocation:'human'|'agent';at:string;digest:string;errorCode:string|null;result:ApplicationProposal['result']}
export interface ApplicationEligibility {canConfirm:boolean;canExecute:boolean;canCompensate?:boolean;code:string;confirmGroupId:string}
export interface ApplicationView {proposal:ApplicationProposal;audit:ApplicationAudit[];eligibility:ApplicationEligibility}
export interface ApplicationCapability {selection:ApplicationSelection;status:'definition-only'|'queryable'|'executable'|'unavailable';code:string;humanConfirmationRequired:true;provider?:string}
export interface ApplicationListInput {limit:number;after?:string}
export interface ApplicationSummary {id:string;status:ApplicationProposal['status'];revision:number;selection:ApplicationSelection;createdAt:string;expiresAt:string;amount:string;targetCount:number}
export interface ApplicationList {request:ApplicationListInput;items:ApplicationSummary[];nextCursor:string|null}
export interface ApplicationFormField {propertyId:string;label:string;required:boolean}
export interface ApplicationForm {id:string;name:string;fields:ApplicationFormField[]}
export interface ApplicationTask {id:string;name:string;formId:string}
export interface ApplicationAppDraft {
 name:string;description:string;
 modelId:string;modelVersion:string;
 objectId:string;objectVersion:string;actionId:string;flowId:string;
 forms:ApplicationForm[];tasks:ApplicationTask[];
}
export interface ApplicationApp extends ApplicationAppDraft {
 id:string;status:'draft'|'published'|'retired';revision:number;
 createdAt:string;updatedAt:string;
 createdBy:{accountId:string;principalId:string};
 publishedAt:string|null;publishedBy:{accountId:string;principalId:string}|null;publishedDefinition:string|null;publishedDefinitionVersion?:number;provider:string|null;
 retiredAt:string|null;retiredBy:{accountId:string;principalId:string}|null;
}
export interface ApplicationAppSummary {id:string;name:string;status:ApplicationApp['status'];revision:number;modelId:string;modelVersion:string;objectId:string;objectVersion:string;actionId:string;flowId:string;updatedAt:string}
export interface ApplicationAppListInput {limit:number;after?:string}
export interface ApplicationAppList {request:ApplicationAppListInput;items:ApplicationAppSummary[];nextCursor:string|null}
export interface ApplicationAppView {app:ApplicationApp}
export interface ApplicationAppSaveInput {id?:string;revision?:number;app:ApplicationAppDraft}
export interface ApplicationAppDecision {revision:number}
export interface ApplicationUnknown {status:'unknown';code:'APPLICATION_COMMIT_UNKNOWN';message:string;reconciliation:'read-proposal-and-retry-same-key'}
export interface ApplicationService {
 list(input:ApplicationListInput,signal?:AbortSignal):Promise<ApplicationList>;
 capability(selection:ApplicationSelection&{appId?:string},signal?:AbortSignal):Promise<ApplicationCapability>;
 create(input:ProposalInput,signal?:AbortSignal):Promise<ApplicationView>;
 read(id:string,signal?:AbortSignal):Promise<ApplicationView>;
 confirm(id:string,input:ProposalDecision,signal?:AbortSignal):Promise<ApplicationView>;
 execute(id:string,input:ProposalDecision,signal?:AbortSignal):Promise<ApplicationView>;
 compensate(id:string,input:ProposalDecision,signal?:AbortSignal):Promise<ApplicationView>;
}
export interface ApplicationAuthoringService {
 appsList(input:ApplicationAppListInput,signal?:AbortSignal):Promise<ApplicationAppList>;
 appGet(id:string,signal?:AbortSignal):Promise<ApplicationAppView>;
 appSave(input:ApplicationAppSaveInput,signal?:AbortSignal):Promise<ApplicationAppView>;
 appPublish(id:string,input:ApplicationAppDecision,signal?:AbortSignal):Promise<ApplicationAppView>;
 appRetire(id:string,input:ApplicationAppDecision,signal?:AbortSignal):Promise<ApplicationAppView>;
}
export const APPLICATION_INGRESS_HEADER:string;
export const APPLICATION_LIMITS:{requestBytes:number;responseBytes:number;maxTargets:number};
export function validateApplicationAppDraft(input:unknown):ApplicationAppDraft;
export function validateExecutionBinding(input:unknown):ExecutionBinding|null;
export function validateApplicationRequest(kind:'create',input:unknown):ProposalInput;
export function validateApplicationRequest(kind:'capability',input:unknown):ApplicationSelection&{appId?:string};
export function validateApplicationRequest(kind:'confirm'|'execute'|'compensate',input:unknown):ProposalDecision;
export function validateApplicationRequest(kind:'list',input:unknown):ApplicationListInput;
export function validateApplicationRequest(kind:'apps-list',input:unknown):ApplicationAppListInput;
export function validateApplicationRequest(kind:'app-save',input:unknown):ApplicationAppSaveInput;
export function validateApplicationRequest(kind:'app-publish'|'app-retire',input:unknown):ApplicationAppDecision;
