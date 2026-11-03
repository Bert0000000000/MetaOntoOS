import type { OntologyModel, OntologyObject, OntologySnapshot } from './ontology.ts';
import type {LocalSourceResult,LocalDataPreview,LocalPreviewPageRequest} from './ontology-local-sources.ts';

export const definitionCollections = ['objects','relations','actions','flows','bindings','rules','identityRules','valueRules','measures'] as const;
export type DefinitionCollection = typeof definitionCollections[number];
/** Extension fields survive patch saves. Definitions describe contracts; none execute. */
export interface NamedDefinition { id:string; name:string; key?:string; description?:string; [key:string]:unknown }
export interface RelationDefinition extends NamedDefinition { from:string; to:string; direction?:string; cardinality?:string; condition?:string }
export interface ActionDefinition extends NamedDefinition {
  execution?:import('./application.mjs').ExecutionBinding|null;
  objectId:string; goal?:string; parameters:{name:string;type:string;required:boolean;propertyId?:string;[key:string]:unknown}[];
  precondition?:string; expectedResult?:string; providerId?:string; maintenanceTarget?:string;
  confirmation?:string; failureMeaning?:string; unknownMeaning?:string; compensationMeaning?:string;
}
export interface FlowStep {id:string;name:string;kind:'condition'|'action'|'start'|'end';actionId?:string;condition?:string;inputs?:string;outputs?:string;nextIds:string[];[key:string]:unknown}
export interface FlowDefinition extends NamedDefinition {objectId:string;goal?:string;trigger?:string;participants?:string;scope?:string;endCondition?:string;exceptionPath?:string;steps:FlowStep[]}
export interface BindingDefinition extends NamedDefinition {objectId:string;sourceId:string;sourceEntity:string;sourceKey:string;maintenanceLocation?:string;mappings:{propertyId:string;sourceField:string;[key:string]:unknown}[]}
export interface BusinessRuleDefinition extends NamedDefinition {objectId:string;kind?:string;expression?:string;propertyIds:string[];priority?:number;scope?:string;exceptionCondition?:string;semanticRefs?:{semanticId:string;version:string}[]}
export interface IdentityRuleDefinition extends NamedDefinition {objectId:string;keys:string[];runtime?:import('./object-state.ts').IdentityRuntimeRule;matchPolicy?:string;mergeImpact?:string;splitImpact?:string;semanticRefs?:{semanticId:string;version:string}[]}
export interface ValueRuleDefinition extends NamedDefinition {objectId:string;propertyId:string;authoritativeSourceId:string;prioritySources:string[];condition?:string;exceptionHandling?:string;semanticRefs?:{semanticId:string;version:string}[]}
export interface MeasureDefinition extends NamedDefinition {objectId:string;propertyId?:string;aggregation:'sum'|'avg'|'count'|'min'|'max'}
export interface DefinitionMap {objects:OntologyObject;relations:RelationDefinition;actions:ActionDefinition;flows:FlowDefinition;bindings:BindingDefinition;rules:BusinessRuleDefinition;identityRules:IdentityRuleDefinition;valueRules:ValueRuleDefinition;measures:MeasureDefinition}
export type SemanticKind='concept'|'term'|'unit'|'enum'|'time'|'metric';
export interface SemanticDefinition {
  name:string;id?:string;description?:string;[key:string]:unknown;
  key:string;kind:SemanticKind;definition:string;synonyms?:string[];scope:string;examples?:string;positiveExamples?:string;negativeExamples?:string;
  source?:{title:string;version:string;location:string;excerpt:string;available:boolean;[key:string]:unknown};
  mappings?:{id:string;sourceId?:string;sourceTerm:string;available?:boolean;[key:string]:unknown}[];
  /** unit: symbol/meaning; enum: values[{value,name,meaning}]; time: timezone/cycle/start/end;
   * metric: formula/inputConcepts[{semanticId,version}]/unit/grain/time/inclusion/exclusion. */
  settings:Record<string,unknown>;changeNote:string;
}
/** Only object and restore-object are executable. Legacy targets remain recognizable for an explicit policy error. */
export type PublicationTarget={kind:'object';objectId:string}|{kind:'restore-object';objectId:string;version:string}|{kind:'semantic';id:string}|{kind:'model'}|{kind:'restore';version:string};
export interface ModelingIssue {code:string;path:string;message:string}
export interface ModelingImpact {collection:string;id:string;name:string;message:string}
export interface ModelingDiff {path:string;before?:unknown;after?:unknown}
export interface PublicationCheck {target:PublicationTarget;revision:number;reviewToken:string;errors:ModelingIssue[];warnings:ModelingIssue[];impacts:ModelingImpact[];diff:ModelingDiff[];breaking:boolean;canPublish:boolean}
type SaveDefinition={ [K in DefinitionCollection]:{type:'save-definition';collection:K;definition:DefinitionMap[K]} }[DefinitionCollection];
interface PublicationInput {version:string;scope:string;changeNote:string;reviewToken:string;acknowledgeBreaking?:boolean}
export type ModelingCommand=SaveDefinition
  |{type:'delete-definition';collection:DefinitionCollection;id:string}
  /** In object context, atomically attach/rebind only this object's references to the saved semantic draft. */
  |{type:'save-semantic';id:string;draft:SemanticDefinition;objectId?:string}
  /** Deletes only draft; keeps all published versions and consumers. */
  |{type:'delete-semantic';id:string}
  |{type:'set-semantic-deprecated';id:string;deprecated:boolean}
  |({type:'publish-object';objectId:string}&PublicationInput)
  |{type:'restore-object-release';objectId:string;version:string;reviewToken:string;acknowledgeBreaking?:boolean}
  /** Deprecated: backend rejects independent semantic and aggregate model publication. */
  |({type:'publish-semantic';id:string}&PublicationInput)
  |({type:'publish-model'}&PublicationInput)
  |{type:'restore-release';version:string;reviewToken:string;acknowledgeBreaking?:boolean};
export interface DataPreviewRequest {objectId:string;mode?:'local'|'published'|'draft';version?:string;limit?:number;pagination?:LocalPreviewPageRequest}
export type SourcePreviewStatus='available'|'empty'|'unavailable'|'missing-field';
export interface SourcePreview {
  /** Complete count for this source only; separate ranges may overlap. */
  totalRows?:number|null;complete?:boolean;
  bindingId:string;sourceId:string;sourceName:string;sourceEntity:string;sourceUpdatedAt?:string;example:boolean;
  adapter:'persisted-registered-source-copy';status:SourcePreviewStatus;message:string;missingFields:string[];
  rows:{recordId:string;updatedAt?:string;values:Record<string,unknown>;missingFields:string[]}[];
}
export interface DataPreviewResult {revision:number;mode:'local'|'published'|'draft';modelVersion:string|null;objectId:string;status:SourcePreviewStatus|'unpublished'|'unbound'|'object-missing';message:string;sources:SourcePreview[];localData?:LocalDataPreview}
export interface OntologyModelingService {
  command(command:ModelingCommand,revision:number,signal?:AbortSignal):Promise<OntologySnapshot>;
  check(target:PublicationTarget,signal?:AbortSignal):Promise<PublicationCheck>;
  preview(request:DataPreviewRequest,signal?:AbortSignal):Promise<DataPreviewResult>;
  localSources(objectId?:string,signal?:AbortSignal):Promise<LocalSourceResult>;
}
export type WorkingModel=OntologyModel['working'];
