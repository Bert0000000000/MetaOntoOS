import type {EmployeeConfig} from './employee-config.ts';
export interface EmployeeModelCatalog{default:{providerId:string;modelId:string}|null;groups:{id:string;name:string;models:{id:string;name:string}[]}[];unavailableProviders:{id:string;name:string}[]}
export interface EmployeeBuiltinPreset{id:string;name:string;description:string;config:EmployeeConfig;available:boolean;message?:string}
export interface EmployeeRuntimeDirectory{models(signal?:AbortSignal):Promise<EmployeeModelCatalog>;openWorkbench():void;presets?(signal?:AbortSignal):Promise<EmployeeBuiltinPreset[]>;startPreset?(id:string):Promise<void>}
