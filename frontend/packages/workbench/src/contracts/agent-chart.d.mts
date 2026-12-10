export type ChartTarget={kind:'ontology-object';objectId:string}|{kind:'object-instance';objectId:string;typeId:string};
export interface ChartPoint {label:string;value:number;target?:ChartTarget}
export type ChartSource={kind:'ontology-model';label:string;revision:number;readAt:string}|{kind:'provided';label:string}|{kind:'object-type';label:string;typeId:string;typeVersion:string;digest:string;revision:number;readAt:string;totalRows:number;scannedRows:number;complete:boolean};
export interface AgentChart {schemaVersion:1;kind:'metaontoos-chart';chart:'bar'|'line'|'pie';title:string;unit:string;points:ChartPoint[];source:ChartSource}
export const chartToolNames:readonly string[];
export function validChartObjectId(value:unknown):value is string;
export function validateAgentChart(value:unknown):AgentChart;
export function ontologyChart(snapshot:unknown,args:{chart:'bar'|'line'|'pie';metric:'properties'|'relations';objectIds?:string[]},readAt?:string):AgentChart;
export function providedChart(args:unknown):AgentChart;
export function chartsFromToolData(data:unknown):{callId:string;chart:AgentChart}[];
export function ontologyObjectHash(objectId:string):string;
export function ontologyObjectFromHash(hash:unknown):string|undefined;
export function businessObjectHash(objectId:string):string;
export function businessObjectFromHash(hash:unknown):string|undefined;
