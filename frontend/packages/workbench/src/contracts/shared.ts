export type Status='active'|'disabled';
export type SharedAction='read'|'write'|'publish'|'manage';
export type Centre='SHARED'|'ONTO'|'DATA'|'AI'|'APP';
export interface Principal {id:string;name:string;kind:'human'|'agent'|'service';email:string;status:Status;roleIds:string[];delegateId:string}
export interface SharedGroup {id:string;name:string;memberIds:string[];roleIds:string[]}
export interface SharedResource {id:string;name:string;centre:Centre;kind:'configuration'|'business'}
export interface Grant {resourceId:string;actions:SharedAction[];effect:'allow'|'deny';recordScope:'all'|'own';hiddenFields:string[]}
export interface Versioned<T> {draft:T;effective:T|null;version:number}
export interface SharedDsh extends Versioned<DshFlags> {previous?:{version:number;flags:DshFlags}}
export interface SharedRole extends Versioned<{grants:Grant[]}> {id:string;name:string;status:Status;builtin:boolean}
export interface ExecutionPolicy {name:string;resourceId:string;mode:'auto'|'manual';maxAmount:number;confirmGroupId:string;validMinutes:number}
export interface SharedPolicy extends Versioned<ExecutionPolicy> {id:string;name:string;status:Status}
export interface CredentialReference {id:string;name:string;status:'active'|'revoked';version:number;subjectIds:string[];resourceIds:string[];updatedAt:string}
export interface PublicSettings {platformName:string;timezone:string;language:'zh-CN'|'en-US';concurrency:number;notification:'in-app'|'none'}
export interface BrandSettings {platformName:string;headline:string;badge:string;iconSvg:string;wordmarkSvg:string}
export const brandDefaults:BrandSettings={platformName:'HuntianOS',headline:'探索未至之境',badge:'预览版',iconSvg:'',wordmarkSvg:''};
export interface IdentitySettings {sessionMinutes:number}
export interface ParameterOverride {centre:Centre;key:'concurrency'|'notification';value:number|string}
export const dshFeatures=[
  {id:'plan',name:'规划模式',group:'规划与协作'}, {id:'goal',name:'Goal 持续目标',group:'规划与协作'},
  {id:'subagents',name:'直接子 Agent 委派',group:'规划与协作'}, {id:'agentTeams',name:'AgentTeam 团队协作',group:'规划与协作'},
  {id:'mcp',name:'MCP 服务与工具',group:'工具与访问'}, {id:'webSearch',name:'联网搜索',group:'工具与访问'},
  {id:'webFetch',name:'网页抓取',group:'工具与访问'}, {id:'fileEditing',name:'工作区文件编辑',group:'工具与访问'},
  {id:'shell',name:'命令执行',group:'工具与访问'}, {id:'backgroundJobs',name:'后台任务',group:'任务与记录'},
  {id:'sessionLog',name:'官方模型会话日志上传',group:'任务与记录'}
] as const;
export type DshFeature=typeof dshFeatures[number]['id'];
export type DshFlags=Record<DshFeature,boolean>;
export interface DshRuntimeStatus {
  status:'not-connected'|'applying'|'applied'|'error';
  publishedVersion:number|null;
  appliedVersion:number|null;
  checkedAt:string|null;
  appliedAt:string|null;
  scope:'new-sessions';
  message:string;
  flags:DshFlags|null;
  features:{id:keyof DshFlags;availableIn:string[];detail:string}[];
}
export interface DshVersionFields {
  current:string;
  status:'unchecked'|'checking'|'current'|'update-available'|'error';
  checkedAt:string|null;
  official:{tag:string;version:string}[];
  recommended:{tag:string;version:string}|null;
  updateAvailable:boolean;
  message:string;
  error:string|null;
  autoCheck:{enabled:boolean;intervalMinutes:number;nextCheckAt:string|null};
}
export interface DshVersionRecord extends DshVersionFields {updatedAt:string}
export interface DshVersionStatus extends DshVersionFields {
  packageName:'@deepseek-ai/dsh';
  registry:'npm';
  updatedAt:string|null;
  persistence:'saved'|'pending'|'failed'|'unavailable';
}
export interface DshUpdateTarget {version:string;tag:string;imageId:string}
export interface DshUpdateStatus {
  currentImage:string;
  target:DshUpdateTarget|null;
  available:boolean;
  current:boolean;
  message:string;
}
export interface DshUpdateResult extends DshUpdateTarget {status:'updated'|'current'}
export interface SharedState {
  schemaVersion:1;revision:number;updatedAt:string;
  members:Principal[];groups:SharedGroup[];resources:SharedResource[];roles:SharedRole[];policies:SharedPolicy[];credentials:CredentialReference[];retiredCredentialIds:string[];
  identity:Versioned<IdentitySettings>;settings:Versioned<PublicSettings>&{overrides:ParameterOverride[];draftOverrides:ParameterOverride[]};brand:Versioned<BrandSettings>;dsh:SharedDsh;
}
export interface SharedSnapshot {state:SharedState;operatorId:string;canManage:boolean;runtime:{dsh:'not-connected'|'host-managed';identity:'host-bound'|'account'}}
export interface SharedCommand {revision:number;action:string;payload:Record<string,unknown>}
export interface AccessRequest {subjectId:string;resourceId:string;action:string;delegateId?:string;ownerId?:string;amount?:number;sessionAgeMinutes?:number}
export interface AccessDecision {decision:'allow'|'confirm'|'deny';access:boolean;reason:string;roles:string[];scope:'all'|'own'|'none';hiddenFields:string[];policyVersion?:number;reviewers?:string[];validMinutes?:number}
export interface SharedChangeDetail {collection:string;id:string;kind:'added'|'removed'|'modified';fields:string[];before?:Record<string,unknown>;after?:Record<string,unknown>}
export interface SharedChange {revision:number;at:string;actorId:string;action:string;targetId:string;changes?:SharedChangeDetail[]}
export interface SharedService {
  dshRuntime?(signal?:AbortSignal):Promise<DshRuntimeStatus>;
  dshVersion?(signal?:AbortSignal):Promise<DshVersionStatus>;
  checkDshVersion?(signal?:AbortSignal):Promise<DshVersionStatus>;
  setDshAutoCheck?(input:{autoCheck:boolean}):Promise<DshVersionStatus>;
  dshUpdateStatus?(version:string,signal?:AbortSignal):Promise<DshUpdateStatus>;
  applyDshUpdate?(version:string):Promise<DshUpdateResult>;
  load(signal?:AbortSignal):Promise<SharedSnapshot>;
  command(command:SharedCommand):Promise<SharedSnapshot>;
  evaluate(request:AccessRequest):Promise<AccessDecision>;
  credentialCheck(input:{id:string;subjectId:string;resourceId:string}):Promise<{ok:boolean;reason:string;version?:number}>;
  history(signal?:AbortSignal):Promise<SharedChange[]>;
}
