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
export type ChartObjectModelRef={modelId:string;version:string;digest:string};
export type ChartObjectInstanceSummary={
 available:boolean;hasRows:boolean;total:number;rows:number;page:number;pageSize:number;totalPages:number;
 model:ChartObjectModelRef|null;dataRevision:string;modeLabel:string;fileEvidence:'unavailable';fileEvidenceNote:string;
};
export function chartObjectDetail(snapshot:unknown,objectId:string):ChartObjectDetail|null;
export function chartObjectModelRef(snapshot:unknown):{modelId:string;version:string;digest:string}|null;
export function chartObjectInstanceSummary(page:unknown):ChartObjectInstanceSummary;
export function chartObjectInstanceError(error:unknown):string;
export type ChartObjectTypeProperty={id:string;name:string;key:string;type:string;required:boolean};
export type ChartObjectTypeDetail={
 typeId:string;name:string;version:string;revision:number;digest:string;properties:ChartObjectTypeProperty[];propertyCount:number;
};
export type ChartObjectInstanceSource={kind:string;assetId:string;datasetId:string;row:number|null;mappingRunId:string;batchId:string};
export type ChartObjectInstanceRecord={
 objectId:string;typeId:string;revision:number;values:Record<string,string|number|boolean>;
 source:ChartObjectInstanceSource|null;model:{modelId:string;version:string}|null;
};
export type ChartObjectEntityProperty={id:string;name:string;key:string;type:string;required:boolean;value:string|number|boolean|undefined};
export type ChartObjectEntityDetail={
 variant:'object-instance';typeId:string;typeName:string;typeVersion:string;typeRevision:number;typeDigest:string;
 entityId:string;entityRevision:number;entityModel:{modelId:string;version:string}|null;totalRows:number|null;
 properties:ChartObjectEntityProperty[];source:ChartObjectInstanceSource|null;readAt:string;
};
export function chartObjectTypeDetail(record:unknown,expectedTypeId?:string):ChartObjectTypeDetail|null;
export function chartObjectInstanceRecord(value:unknown,expectedTypeId?:string,expectedObjectId?:string):ChartObjectInstanceRecord|null;
export function chartObjectEntityDetail(input:unknown,expectedTypeId?:string,expectedObjectId?:string):ChartObjectEntityDetail|null;
export function chartObjectEntityError(error:unknown):string;
