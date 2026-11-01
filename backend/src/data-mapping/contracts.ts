import type {MappingPlan,MappingIssue,MappingRun,MappingOutcome} from '../../../frontend/packages/workbench/src/contracts/data-mapping.ts';
import type {ObjectInput,RelationInput} from '../ontology-kernel/contracts.ts';
export type {MappingPlan,MappingIssue,MappingRun,MappingOutcome};
export type InternalIssue=MappingIssue&{keyDigest?:string};
export type Candidate=ObjectInput&{row:number;keyDigest:string};
export type CheckInput={plan:MappingPlan;source:MappingRun['source'];graphRevision:string;summary:MappingRun['summary'];issues:InternalIssue[];expected:{objectId:string;revision:number;fields:string[]}[];relations?:RelationInput[];comparison:MappingRun['comparison'];planDigest:string};
export type StoredRun={id:string;actor_id:string;fingerprint:string;revision:number|string;status:MappingRun['status'];input:CheckInput;outcome:MappingOutcome|null;created_at:string|Date;updated_at:string|Date};
