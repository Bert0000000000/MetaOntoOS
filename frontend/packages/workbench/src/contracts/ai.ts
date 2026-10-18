export interface MethodStep {id:string;title:string;instructions:string}
export interface MethodCase {id:string;title:string;input:string;expected:string}
export interface MethodConfig {description:string;goal:string;situations:string[];assumptions:string[];steps:MethodStep[];input:string;output:string;criteria:string[];cases:MethodCase[];restrictions:string[]}
export interface AiMethodResource {id:string;key:string;kind:'method';name:string;revision:number;status:'active'|'disabled';publishedVersion:number|null;draft:MethodConfig;createdAt:string;updatedAt:string;createdBy:string;updatedBy:string}
import type {EmployeeConfig} from './employee-config.ts';
import type {AiRunDetail,AiRunPage} from './ai-runs.ts';
export type AiKind='method'|'model'|'employee';
export interface ModelRegistrationConfig {description:string;mode:'external'|'internal';protocol:'openai-completions'|'openai-responses';modelId:string;endpoint:string;credentialRef:string;capabilities:('text'|'structured'|'tools'|'vision')[]}
export type ModelTaskType='conversation'|'analysis'|'extraction'|'generation';
export interface ModelConstraints {contextLimit:number;maxOutputTokens:number;parameters:{temperature?:number};taskTypes:ModelTaskType[]}
/** Legacy registrations stay unconfigured until an explicit complete constraint save/publication. */
export interface ModelExecutionPolicy {timeoutMs:number;retries:number;allowBackup:boolean;backup:{resourceId:string;version:number}|null}
export type ModelConfig=ModelRegistrationConfig&(ModelConstraints|{contextLimit?:never;maxOutputTokens?:never;parameters?:never;taskTypes?:never})&Partial<ModelExecutionPolicy>;
export interface AiModelResource extends Omit<AiMethodResource,'kind'|'draft'> {kind:'model';draft:ModelConfig}
export interface AiEmployeeResource extends Omit<AiMethodResource,'kind'|'draft'> {kind:'employee';draft:EmployeeConfig}
export type AiResource=AiMethodResource|AiModelResource|AiEmployeeResource;
export type AiCreateInput={key:string;kind:'method';name:string;config:MethodConfig}|{key:string;kind:'model';name:string;config:ModelConfig}|{key:string;kind:'employee';name:string;config:EmployeeConfig};
export interface AiSaveInput {revision:number;name:string;config:MethodConfig|ModelConfig|EmployeeConfig}
export interface AiMethodVersion {resourceId:string;version:number;name:string;config:MethodConfig;at:string;actorId:string}
export interface AiModelVersion extends Omit<AiMethodVersion,'config'> {kind:'model';config:ModelConfig}
export interface AiEmployeeVersion extends Omit<AiMethodVersion,'config'> {kind:'employee';config:EmployeeConfig}
export type AiVersion=(AiMethodVersion&{kind?:'method'})|AiModelVersion|AiEmployeeVersion;
export interface AiCredentialOption {id:string;name:string;version:number}
export interface AiPublishInput {revision:number}
export interface AiStatusInput {revision:number;status:'active'|'disabled'}
export interface AiPageQuery {cursor?:string;search?:string;kind?:AiKind}
export interface AiCatalog {resources:AiResource[];principalId:string;canWrite:boolean;canPublish:boolean;canManage:boolean;nextCursor:string|null}
export interface AiVersionsPage {versions:AiVersion[];nextCursor:string|null}
export interface AiService {list(signal?:AbortSignal,query?:AiPageQuery):Promise<AiCatalog>;get(id:string,signal?:AbortSignal):Promise<AiResource>;create(input:AiCreateInput):Promise<AiResource>;save(id:string,input:AiSaveInput):Promise<AiResource>;publish(id:string,input:AiPublishInput):Promise<AiResource>;setStatus(id:string,input:AiStatusInput):Promise<AiResource>;versions(id:string,signal?:AbortSignal,query?:Pick<AiPageQuery,'cursor'>):Promise<AiVersionsPage>;modelCredentials(signal?:AbortSignal):Promise<{credentials:AiCredentialOption[]}>;
 resolvePublishedVersion(id:string,version:number,signal?:AbortSignal):Promise<AiVersion>;
 listRuns(signal?:AbortSignal,query?:{limit?:number}):Promise<AiRunPage>;
 getRun(id:string,signal?:AbortSignal):Promise<AiRunDetail>;
 checkModel(id:string,input:import('./model-calls.ts').ModelCheckInput):Promise<import('./model-calls.ts').ModelCall>;
 getModelCall(id:string,signal?:AbortSignal):Promise<import('./model-calls.ts').ModelCall>;
 cancelModelCall(id:string):Promise<import('./model-calls.ts').ModelCall>;
 modelCalls(id:string,signal?:AbortSignal,cursor?:string):Promise<import('./model-calls.ts').ModelCallsPage>;
}
