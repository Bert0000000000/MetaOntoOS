export interface EmployeeModelCatalog{default:{providerId:string;modelId:string}|null;groups:{id:string;name:string;models:{id:string;name:string}[]}[];unavailableProviders:{id:string;name:string}[]}
export interface EmployeeRuntimeDirectory{models(signal?:AbortSignal):Promise<EmployeeModelCatalog>;openWorkbench():void}
