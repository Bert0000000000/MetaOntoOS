import type {ObjectFilter} from './object-query.mjs';
import type {PlatformValue} from './object-state.ts';
export interface ExecutionBinding {
 provider:'platform-property-update';version:1;resourceId:'application';
 assignments:({propertyId:string;value:PlatformValue}|{propertyId:string;parameter:string})[];
 preconditions:ObjectFilter[];
 amount:{kind:'nonmonetary'}|{kind:'sum';propertyId:string};
}
export interface ApplicationSelection {objectId:string;version:string;actionId:string;flowId:string}
export interface ProposalInput extends ApplicationSelection {filters:ObjectFilter[];parameters:Record<string,PlatformValue>;idempotencyKey:string}
export interface ProposalDecision {digest:string;revision:number;idempotencyKey:string}
export interface ProposalTarget {
 businessIdentityKey:string;canonicalRowId:string;revision:number;
 before:Record<string,unknown>;after:Record<string,PlatformValue>;
 relevant:Record<string,unknown>;definitionFingerprint:string;identitySchemaFingerprint:string;platformSchemaFingerprint:string;
}
export interface ApplicationProposal {
 id:string;status:'pending'|'confirmed'|'succeeded'|'failed'|'unknown';revision:number;digest:string;
 request:ProposalInput;proposer:{accountId:string;principalId:string;invocation:'human'|'agent'};
 createdAt:string;expiresAt:string;amount:string;targets:ProposalTarget[];
 pins:{definition:string;sources:string;provider:string;policy:string;policyId:string;policyVersion:number};
 confirmation:null|{accountId:string;principalId:string;sessionId:string;at:string;expiresAt:string;digest:string};
 result:null|{executionId:string;finishedAt:string;errorCode:string|null;changes:{businessIdentityKey:string;revision:number;values:Record<string,PlatformValue>;updatedAt:string}[]};
}
export interface ApplicationAudit {id:string;proposalId:string;event:string;actorId:string;accountId:string;invocation:'human'|'agent';at:string;digest:string;errorCode:string|null;result:ApplicationProposal['result']}
export interface ApplicationEligibility {canConfirm:boolean;canExecute:boolean;code:string;confirmGroupId:string}
export interface ApplicationView {proposal:ApplicationProposal;audit:ApplicationAudit[];eligibility:ApplicationEligibility}
export interface ApplicationCapability {selection:ApplicationSelection;status:'definition-only'|'queryable'|'executable'|'unavailable';code:string;humanConfirmationRequired:true;provider?:string}
export interface ApplicationListInput {limit:number;after?:string}
export interface ApplicationSummary {id:string;status:ApplicationProposal['status'];revision:number;selection:ApplicationSelection;createdAt:string;expiresAt:string;amount:string;targetCount:number}
export interface ApplicationList {request:ApplicationListInput;items:ApplicationSummary[];nextCursor:string|null}
export interface ApplicationUnknown {status:'unknown';code:'APPLICATION_COMMIT_UNKNOWN';message:string;reconciliation:'read-proposal-and-retry-same-key'}
export interface ApplicationService {
 list(input:ApplicationListInput,signal?:AbortSignal):Promise<ApplicationList>;
 capability(selection:ApplicationSelection,signal?:AbortSignal):Promise<ApplicationCapability>;
 create(input:ProposalInput,signal?:AbortSignal):Promise<ApplicationView>;
 read(id:string,signal?:AbortSignal):Promise<ApplicationView>;
 confirm(id:string,input:ProposalDecision,signal?:AbortSignal):Promise<ApplicationView>;
 execute(id:string,input:ProposalDecision,signal?:AbortSignal):Promise<ApplicationView>;
}
export const APPLICATION_INGRESS_HEADER:string;
export const APPLICATION_LIMITS:{requestBytes:number;responseBytes:number;maxTargets:number};
export function validateExecutionBinding(input:unknown):ExecutionBinding|null;
export function validateApplicationRequest(kind:'create',input:unknown):ProposalInput;
export function validateApplicationRequest(kind:'capability',input:unknown):ApplicationSelection;
export function validateApplicationRequest(kind:'confirm'|'execute',input:unknown):ProposalDecision;
export function validateApplicationRequest(kind:'list',input:unknown):ApplicationListInput;
