import type {ModelConfig,ModelTaskType} from './ai.ts';
import type {JsonValue} from './json.ts';
export type ModelSelection={kind:'draft';revision:number}|{kind:'version';revision:number;version:number};
export interface ModelCheckInput {idempotencyKey:string;selection:ModelSelection}
export interface ModelInferenceInput extends ModelCheckInput {taskType:ModelTaskType;requiredCapabilities:ModelConfig['capabilities'];context:{system:string;messages:{role:'user'|'assistant'|'tool';content:string}[];tools:{name:string;description:string;inputSchema:Record<string,JsonValue>}[]}}
export type ModelCallState='queued'|'running'|'succeeded'|'failed'|'cancelled'|'unknown';
export interface ModelSnapshot {resourceId:string;selection:ModelSelection;config:ModelConfig}
/** Missing legacy metadata means unknown; only supplied complete provider counters are recorded. */
export interface ModelAttempt {number:number;snapshot:ModelSnapshot;credentialVersion?:number|null;startedAt?:string|null;finishedAt?:string|null;state:ModelCallState;errorCode:string|null;requestId?:string|null;usage?:{inputTokens:number;outputTokens:number}|null}
export interface ModelCall {id:string;actorId:string;resourceId:string;kind:'check'|'inference';snapshot:ModelSnapshot;stateVersion:number;status:ModelCallState;createdAt:string;finishedAt:string|null;leaseUntil:string;cancellationRequestedAt?:string;errorCode:string|null;output:string|null;attempts:ModelAttempt[]}
export interface ModelCallsPage {calls:ModelCall[];nextCursor:string|null}
