export interface MethodStep {id:string;title:string;instructions:string}
export interface MethodConfig {description:string;goal:string;situations:string[];assumptions:string[];steps:MethodStep[];input:string;output:string;criteria:string[]}
export interface AiMethodResource {id:string;key:string;kind:'method';name:string;revision:number;status:'active'|'disabled';publishedVersion:number|null;draft:MethodConfig;createdAt:string;updatedAt:string;createdBy:string;updatedBy:string}
export interface AiCreateInput {key:string;kind:'method';name:string;config:MethodConfig}
export interface AiSaveInput {revision:number;name:string;config:MethodConfig}
export interface AiCatalog {resources:AiMethodResource[];principalId:string;canWrite:boolean;canPublish:boolean}
export interface AiService {list(signal?:AbortSignal):Promise<AiCatalog>;get(id:string,signal?:AbortSignal):Promise<AiMethodResource>;create(input:AiCreateInput):Promise<AiMethodResource>;save(id:string,input:AiSaveInput):Promise<AiMethodResource>}
