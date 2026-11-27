import type {EmployeeConfig,EmployeeOntologyBinding} from './employee-config.ts';

/** Bounded directory returned to a personal dsh runtime. */
export const AI_RUNTIME_EMPLOYEE_LIMIT=100;

/** Published employee metadata visible to the personal runtime. */
export interface AiRuntimeEmployeeSummary{
 id:string;
 key:string;
 name:string;
 role:string;
 description:string;
 publishedVersion:number;
 publishedAt:string;
 /** The ontology revision fixed at publication; it does not follow the active pointer. */
 ontology:EmployeeOntologyBinding|null;
}

/** Active published employees available for team composition. */
export interface AiRuntimeEmployeeList{employees:AiRuntimeEmployeeSummary[]}

/** One immutable employee version resolved for a member instance. */
export interface AiRuntimeEmployeeVersion{
 employeeId:string;
 version:number;
 name:string;
 config:EmployeeConfig;
 publishedAt:string;
 ontology:EmployeeOntologyBinding|null;
}
