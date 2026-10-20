import type {OntologyObject,OntologySnapshot} from './ontology.ts';
import type {RelationDefinition,SemanticDefinition} from './ontology-modeling.ts';
import type {CapturedLocalSource} from './ontology-local-sources.ts';

/** One-based source coordinates. Text offsets are zero-based UTF-16 offsets. */
export type RecognitionLocation={kind:'table';sheet:string;rowStart:number;rowEnd:number;columnStart:number;columnEnd:number}
  |{kind:'text';blockId:string;start:number;end:number};
export interface RecognitionEvidence {fileId:string;sha256:string;location:RecognitionLocation;quote:string;kind:'direct'|'statistic'|'inference';explanation:string}
export interface RecognitionColumn {column:number;name:string;nonEmpty:number;distinct:number;types:Record<string,number>}
/** Pagination is returned only by the read-only local preview; recognition keeps its bounded sample. */
export interface RecognitionTablePagination {page:number;pageSize:number;totalRows:number;totalPages:number;scope:'original'|'saved-sample'}
export interface RecognitionTable {sheet:string;headerRow:number;columnStart:number;rowCount:number;dataRowCount?:number;columnCount:number;sampledRows:number;sampleLimit:number;rows:{row:number;values:string[]}[];columns:RecognitionColumn[];pagination?:RecognitionTablePagination}
export interface RecognitionTextBlock {id:string;label:string;text:string}
export interface RecognitionFile {id:string;name:string;sha256:string;size:number;format:string;parser:string;dataSetId?:string;status:'parsed'|'unsupported'|'parse-failed';error?:{code:string;message:string};availableSheets:{sheet:string;firstRow:number;lastRow:number;columns:number}[];tables:RecognitionTable[];blocks:RecognitionTextBlock[];warnings:string[]}
interface CandidateBase {id:string;evidence:RecognitionEvidence[];rationale:string;questions:string[];existingMatchId?:string}
export type RecognitionCandidate=(CandidateBase&{kind:'object';definition:OntologyObject})
  |(CandidateBase&{kind:'relation';definition:RelationDefinition&{key:string}})
  |(CandidateBase&{kind:'semantic';definition:SemanticDefinition&{id:string}});
export interface RecognitionExecution {provider:string;model:string;runId:string;agentId?:string;configVersion?:string;skillVersion?:string;tools?:string[]}
export interface RecognitionAnalysisResult {candidates:RecognitionCandidate[];questions:string[];execution:RecognitionExecution}
export interface RecognitionRun {id:string;startedAt:string;finishedAt?:string;targetModelRevision:number;provenance:'server-analyzer'|'caller-reported';status:'running'|'succeeded'|'failed'|'cancelled'|'interrupted';result?:RecognitionAnalysisResult;error?:{code:string;message:string}}
export interface RecognitionSelection {fileId:string;sheet:string;headerRow:number;rowStart:number;rowEnd:number;columnStart?:number;columnEnd?:number}
export interface RecognitionIndexBinding {fromBindingId:string;toBindingId:string;fromObjectId:string;toObjectId:string;fromSheet:string;toSheet:string;fromField:string;toField:string;normalize:'trim'|'trim-casefold'}
export interface RecognitionIndexCounts {fromRows:number;toRows:number;fromKeys:number;toKeys:number;matched:number;orphansFrom:number;orphansTo:number;duplicateToKeys:number;ambiguous:number;nullKeys:number;coverage:number}
export interface RecognitionIndexBuild {id:string;relationId:string;relationName:string;binding:RecognitionIndexBinding;status:'ready'|'partial'|'failed';generation:number;counts:RecognitionIndexCounts;createdAt:string;error?:{code:string;message:string}}
export interface BuildRecognitionIndexInput {revision:number;relationId:string;fromBindingId:string;toBindingId:string;fromField:string;toField:string;normalize?:'trim'|'trim-casefold'}
export interface SuggestRecognitionIndexInput {revision:number;relationId:string;fromBindingId?:string;toBindingId?:string}
export interface RecognitionIndexSuggestion {fromField:string;toField:string;matched:number;coverage:number;duplicateToKeys:number;score:number}
export interface PrepareRecognitionInput {revision:number;selections:RecognitionSelection[]}
export interface RecognitionLinkSource {fileId:string;sheet:string;sourceKey:string;mappings:{candidatePropertyId:string;targetPropertyId:string;sourceField:string}[]}
/** Server-resolved receipt evidence; never accepted in an adoption request. */
export interface RecognitionResolvedSource {
 fileId:string;sheet:string;dataSetId:string;sha256:string;range:Omit<RecognitionSelection,'fileId'>;
 bindings:{id:string;sourceId:string;sourceEntity:string;sourceKey:string;mappings:{propertyId:string;sourceField:string}[]}[];
}
export type RecognitionDecision={mode:'create'}|{mode:'link-existing';targetObjectId:string;sources:RecognitionLinkSource[]};
export type RecognitionAdoptionSelection={candidateId:string;mode?:'create';definition?:RecognitionCandidate['definition']}|({candidateId:string}&Extract<RecognitionDecision,{mode:'link-existing'}>);
export interface RecognitionReviewDraft {resultGeneration:string;edits:Record<string,RecognitionCandidate['definition']>;selected:string[];decisions?:Record<string,RecognitionDecision>}
export interface RecognitionWorkflow {status:'draft'|'completed';step:1|2|3|4;instructions:string;ranges?:RecognitionSelection[];review?:RecognitionReviewDraft;confirmation?:RecognitionAdoptionInput;confirmationPlan?:string;adoptedCandidateIds:string[];completedAt?:string}
export interface SaveRecognitionDraftInput {revision:number;step:1|2|3|4;instructions:string;ranges?:RecognitionSelection[];review?:RecognitionReviewDraft;modelRevision?:number;acknowledgeModelChange?:boolean}
export interface RecognitionTask {id:string;revision:number;entry:'upload'|'conversation';createdAt:string;updatedAt:string;status:'parsed'|'parse-failed'|'running'|'ready'|'failed'|'cancelled'|'interrupted';files:RecognitionFile[];selections:RecognitionSelection[];runs:RecognitionRun[];activeRunId?:string;candidates:RecognitionCandidate[];questions:string[];targetModelRevision:number;error?:{code:string;message:string};workflow?:RecognitionWorkflow;indexes?:RecognitionIndexBuild[]}
export interface CreateRecognitionInput {entry:'upload'|'conversation';files:{name:string;base64:string}[];requestId?:string}
export interface AnalyzeRecognitionInput {revision:number;instructions?:string}
export interface SubmitRecognitionInput {revision:number;result:RecognitionAnalysisResult}
export interface RecognitionAdoptionInput {requestId:string;revision:number;modelRevision:number;acknowledgeModelChange?:boolean;selections:RecognitionAdoptionSelection[]}
export interface RecognitionAdoptionResult {requestId:string;taskId:string;candidateIds:string[];snapshot:OntologySnapshot;adopted:{candidateId:string;kind:RecognitionCandidate['kind'];id:string;mode?:'create'|'link-existing';bindingIds?:string[];sourceBindings?:RecognitionResolvedSource[]}[];localSources?:CapturedLocalSource[]}
/** Actor/workspace are supplied by the verified transport; never caller DTO fields. */
export interface RecognitionService {
  list(signal?:AbortSignal):Promise<RecognitionTask[]>;
  create(input:CreateRecognitionInput,signal?:AbortSignal):Promise<RecognitionTask>;
  removeFile(id:string,fileId:string,revision:number,signal?:AbortSignal):Promise<RecognitionTask>;
  buildIndex(id:string,input:BuildRecognitionIndexInput,signal?:AbortSignal):Promise<RecognitionTask>;
  suggestIndex(id:string,input:SuggestRecognitionIndexInput,signal?:AbortSignal):Promise<RecognitionIndexSuggestion[]>;
  get(id:string,signal?:AbortSignal):Promise<RecognitionTask>;
  saveDraft(id:string,input:SaveRecognitionDraftInput,signal?:AbortSignal):Promise<RecognitionTask>;
  prepare(id:string,input:PrepareRecognitionInput,signal?:AbortSignal):Promise<RecognitionTask>;
  analyze(id:string,input:AnalyzeRecognitionInput,signal?:AbortSignal):Promise<RecognitionTask>;
  submitCandidates(id:string,input:SubmitRecognitionInput,signal?:AbortSignal):Promise<RecognitionTask>;
  cancel(id:string,revision:number,signal?:AbortSignal):Promise<RecognitionTask>;
  adopt(id:string,input:RecognitionAdoptionInput,signal?:AbortSignal):Promise<RecognitionAdoptionResult>;
}
