export interface PathNode {objectId:string;label:string;key:string}
export interface PathEdge {relationId:string;label:string;from:string;to:string;traversal:'forward'|'reverse';cardinality:string}
export type PathSource={kind:'ontology-model';label:string;revision:number;readAt:string};
export interface AgentPath {
 schemaVersion:1;kind:'metaontoos-path';mode:'ontology';status:'complete'|'no-path';title:string;message?:string;
 nodes:PathNode[];edges:PathEdge[];source:PathSource;
}
export const pathToolNames:readonly string[];
export function validateAgentPath(value:unknown):AgentPath;
export function ontologyPath(snapshot:unknown,args:{from:string;to:string;maxDepth?:number},readAt?:string):AgentPath;
export function pathsFromToolData(data:unknown):{callId:string;path:AgentPath}[];
