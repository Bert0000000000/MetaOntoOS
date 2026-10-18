export type ChartObjectProperty={
 id:string;name:string;key:string;type:string;origin:string;required:boolean;description:string;example:string;
 semantics:{id:string;version:string;name:string;label:string}[];
};
export type ChartObjectRelation={
 id:string;name:string;direction:'self'|'outgoing'|'incoming';otherId:string;otherName:string;cardinality:string;description:string;
};
export type ChartObjectDefinition={id:string;name:string;key:string;detail:string};
export type ChartObjectDetail={
 id:string;name:string;key:string;identifier:string;description:string;example:string;lifecycle:string[];
 parentPath:string[];revision:number;readAt:string;properties:ChartObjectProperty[];relations:ChartObjectRelation[];
 semanticRefs:{id:string;version:string;name:string;label:string}[];
 definitionGroups:{collection:string;title:string;items:ChartObjectDefinition[]}[];
 counts:{properties:number;relations:number;actions:number;flows:number;bindings:number};
};
export function chartObjectDetail(snapshot:unknown,objectId:string):ChartObjectDetail|null;
export function chartObjectPreviewModes(snapshot:unknown,objectId:string):('draft'|'published'|'local')[];
export function chartObjectInstanceSummary(result:unknown):{
 rows:number;totalRows:number;sourceRows:number;localRows:number;hasRows:boolean;modeLabel:string;
};
