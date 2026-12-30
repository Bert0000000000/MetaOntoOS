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
export interface ApplicationForm {id:string;name:string;fields:ApplicationFormField[];bindingId?:string}
export interface ApplicationTask {id:string;name:string;formId:string}
export type ApplicationBuilderTheme='graphite'|'azure'|'emerald';
export interface ApplicationBuilderTableBlock {id:string;type:'table';title:string;columns:string[];pageSize:5|10|20|50}
export interface ApplicationBuilderFormBlock {id:string;type:'form';title:string;formId:string}
export interface ApplicationBuilderNoticeBlock {id:string;type:'notice';title:string;body:string}
export type ApplicationBuilderBlock=ApplicationBuilderTableBlock|ApplicationBuilderFormBlock|ApplicationBuilderNoticeBlock;
export interface ApplicationBuilderPage {id:string;title:string;blocks:ApplicationBuilderBlock[];bindingId?:string}
export interface ApplicationBuilderAction {id:string;label:string;description:string;formId:string;emphasis:'primary'|'secondary'}
export type ApplicationBuilderTrigger='app-open'|'record-selected'|'proposal-created'|'proposal-confirmed'|'proposal-succeeded'|'proposal-failed'|'proposal-compensated'|'request-failed';
export type ApplicationBuilderEffect='refresh-records'|'notice'|'open-proposal';
export interface ApplicationBuilderEvent {id:string;trigger:ApplicationBuilderTrigger;effect:ApplicationBuilderEffect;message:string}
export interface ApplicationBuilderBinding {id:string;objectId:string;objectVersion:string;actionId:string;flowId:string}
interface ApplicationBuilderBase {theme:ApplicationBuilderTheme;pages:ApplicationBuilderPage[];actions:ApplicationBuilderAction[];events:ApplicationBuilderEvent[]}
/** Version 1 binds the top-level app selection. Version 2 binds 1–6 typed ontology actions; pages and forms name their binding. */
export interface ApplicationBuilderV1 extends ApplicationBuilderBase {version:1}
export interface ApplicationBuilderV2 extends ApplicationBuilderBase {version:2;bindings:ApplicationBuilderBinding[]}
export type ApplicationBuilder=ApplicationBuilderV1|ApplicationBuilderV2;
export interface ApplicationAppDraft {
 name:string;description:string;
 modelId:string;modelVersion:string;
 objectId:string;objectVersion:string;actionId:string;flowId:string;
 forms:ApplicationForm[];tasks:ApplicationTask[];
 builder?:ApplicationBuilder;
}
export interface ApplicationApp extends ApplicationAppDraft {
 id:string;status:'draft'|'published'|'retired';revision:number;
 createdAt:string;updatedAt:string;
 createdBy:{accountId:string;principalId:string};
 publishedAt:string|null;publishedBy:{accountId:string;principalId:string}|null;publishedDefinition:string|null;publishedDefinitionVersion?:number;/** First immutable version number; absent on legacy rows and drafts. */publishedVersion?:number;provider:string|null;
 publishedBindings?:{id:string;selection:ApplicationSelection;definition:string;provider:string}[];
 retiredAt:string|null;retiredBy:{accountId:string;principalId:string}|null;
}
export interface ApplicationAppSummary {id:string;name:string;status:ApplicationApp['status'];revision:number;modelId:string;modelVersion:string;objectId:string;objectVersion:string;actionId:string;flowId:string;updatedAt:string}
export interface ApplicationAppListInput {limit:number;after?:string}
export interface ApplicationAppList {request:ApplicationAppListInput;items:ApplicationAppSummary[];nextCursor:string|null}
export interface ApplicationAppView {app:ApplicationApp}
export interface ApplicationAppSaveInput {id?:string;revision?:number;app:ApplicationAppDraft}
export interface ApplicationAppDecision {revision:number}
/** One server-validated formal action tuple the assistant may turn into a first app draft. */
export interface ApplicationAuthoringOption {
 key:string;label:string;
 objectId:string;objectVersion:string;actionId:string;flowId:string;
 objectName:string;actionName:string;flowName:string;
}
export interface ApplicationAuthoringCatalog {
 modelId:string;modelVersion:string;options:ApplicationAuthoringOption[];truncated:boolean;
}
export interface ApplicationAuthoringCatalogInput {objectId?:string}
export interface ApplicationGenerateInput {
 objectId:string;objectVersion:string;actionId:string;flowId:string;
 name?:string;description?:string;theme?:ApplicationBuilderTheme;publish?:boolean;
}
/** Metadata of one immutable published version. Versions are numbered from 1 per app and never rewritten. */
export interface ApplicationAppVersionSummary {
 appId:string;version:number;appRevision:number;appName:string;
 definition:string;definitionVersion:number;provider:string;
 publishedAt:string;publishedBy:{accountId:string;principalId:string};
}
/** One immutable published version with the complete app record captured at publication. */
export interface ApplicationAppVersion extends ApplicationAppVersionSummary {snapshot:ApplicationApp}
export interface ApplicationAppVersionList {appId:string;items:ApplicationAppVersionSummary[]}
export interface ApplicationAppVersionView {version:ApplicationAppVersion}
export interface ApplicationAppVersionReadInput {appId:string;version:number}
export interface ApplicationRunEffect {ruleId:string;effect:ApplicationBuilderEffect;message:string}
export interface ApplicationRunEvent {
 id:string;seq:number;at:string;trigger:ApplicationBuilderTrigger;
 rules:ApplicationRunEffect[];proposalId:string|null;proposalStatus:ApplicationProposal['status']|null;
}
export interface ApplicationRunSummary {
 id:string;appId:string;appName:string;appRevision:number;/** Published version this run started on; absent on legacy runs. */appVersion?:number|null;status:'active'|'closed';
 startedAt:string;updatedAt:string;closedAt:string|null;eventCount:number;lastTrigger:ApplicationBuilderTrigger|null;
}
export interface ApplicationRun extends ApplicationRunSummary {appDefinition:string;revision:number;events:ApplicationRunEvent[]}
export interface ApplicationRunListInput {limit:number;after?:string;appId?:string}
export interface ApplicationRunList {request:ApplicationRunListInput;items:ApplicationRunSummary[];nextCursor:string|null}
/** Startup snapshot of the immutable published version; returned by runStart/runRead when pinned. */
export interface ApplicationRunView {run:ApplicationRun;appSnapshot?:ApplicationApp}
export interface ApplicationRunStartInput {appId:string}
export interface ApplicationRunEventInput {trigger:ApplicationBuilderTrigger;proposalId?:string}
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
/** Read access to immutable published versions; readable with read authority, never rewritten by clients. */
export interface ApplicationVersionService {
 appVersions(appId:string,signal?:AbortSignal):Promise<ApplicationAppVersionList>;
 appVersionRead(appId:string,version:number,signal?:AbortSignal):Promise<ApplicationAppVersionView>;
}
export interface ApplicationAuthoringService extends ApplicationVersionService {
 appsList(input:ApplicationAppListInput,signal?:AbortSignal):Promise<ApplicationAppList>;
 appGet(id:string,signal?:AbortSignal):Promise<ApplicationAppView>;
 appSave(input:ApplicationAppSaveInput,signal?:AbortSignal):Promise<ApplicationAppView>;
 appPublish(id:string,input:ApplicationAppDecision,signal?:AbortSignal):Promise<ApplicationAppView>;
 appRetire(id:string,input:ApplicationAppDecision,signal?:AbortSignal):Promise<ApplicationAppView>;
}
/** Authenticated, account-scoped runtime sessions. Events are declarative telemetry, not execution authority. */
export interface ApplicationRuntimeService {
 runStart(input:ApplicationRunStartInput,signal?:AbortSignal):Promise<ApplicationRunView>;
 runRead(id:string,signal?:AbortSignal):Promise<ApplicationRunView>;
 runList(input:ApplicationRunListInput,signal?:AbortSignal):Promise<ApplicationRunList>;
 runClose(id:string,signal?:AbortSignal):Promise<ApplicationRunView>;
 runEvent(id:string,input:ApplicationRunEventInput,signal?:AbortSignal):Promise<ApplicationRunView>;
}
export const APPLICATION_INGRESS_HEADER:string;
export const APPLICATION_LIMITS:{requestBytes:number;authoringRequestBytes:number;responseBytes:number;maxTargets:number;maxRunEvents:number};
export const APPLICATION_AUTHORING_OPTIONS:number;
export const APPLICATION_BUILDER_TRIGGERS:ApplicationBuilderTrigger[];
export const APPLICATION_BUILDER_EFFECTS:ApplicationBuilderEffect[];
export function applicationAppBindings(app:{objectId:string;objectVersion:string;actionId:string;flowId:string;builder?:ApplicationBuilder}):ApplicationBuilderBinding[];
export function applicationBindingForId(app:{objectId:string;objectVersion:string;actionId:string;flowId:string;builder?:ApplicationBuilder},id:string):ApplicationBuilderBinding|null;
export function applicationPageBinding(app:{objectId:string;objectVersion:string;actionId:string;flowId:string;builder?:ApplicationBuilder},page:ApplicationBuilderPage|undefined):ApplicationBuilderBinding|null;
export function applicationFormBinding(app:{objectId:string;objectVersion:string;actionId:string;flowId:string;builder?:ApplicationBuilder},form:ApplicationForm|undefined):ApplicationBuilderBinding|null;
export function validateApplicationAppDraft(input:unknown):ApplicationAppDraft;
export function validateExecutionBinding(input:unknown):ExecutionBinding|null;
export function validateApplicationRequest(kind:'create',input:unknown):ProposalInput;
export function validateApplicationRequest(kind:'capability',input:unknown):ApplicationSelection&{appId?:string};
export function validateApplicationRequest(kind:'confirm'|'execute'|'compensate',input:unknown):ProposalDecision;
export function validateApplicationRequest(kind:'list',input:unknown):ApplicationListInput;
export function validateApplicationRequest(kind:'apps-list',input:unknown):ApplicationAppListInput;
export function validateApplicationRequest(kind:'app-versions',input:unknown):{appId:string};
export function validateApplicationRequest(kind:'app-version-read',input:unknown):ApplicationAppVersionReadInput;
export function validateApplicationRequest(kind:'app-save',input:unknown):ApplicationAppSaveInput;
export function validateApplicationRequest(kind:'app-publish'|'app-retire',input:unknown):ApplicationAppDecision;
export function validateApplicationRequest(kind:'authoring-catalog',input:unknown):ApplicationAuthoringCatalogInput;
export function validateApplicationRequest(kind:'app-generate',input:unknown):ApplicationGenerateInput;
export function validateApplicationRequest(kind:'run-start',input:unknown):ApplicationRunStartInput;
export function validateApplicationRequest(kind:'run-list',input:unknown):ApplicationRunListInput;
export function validateApplicationRequest(kind:'run-close',input:unknown):Record<string,never>;
export function validateApplicationRequest(kind:'run-event',input:unknown):ApplicationRunEventInput;
