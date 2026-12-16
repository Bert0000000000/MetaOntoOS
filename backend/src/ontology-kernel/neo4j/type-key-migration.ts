import {KernelError,type RelationType} from '../contracts.ts';
import type {QueryTransaction} from './client.ts';
import {relationOwnerTypeId} from '../type-keys.ts';
import {identifier} from '../validation.ts';

/**
 * L-01 graph key migration. Objects are keyed by (namespace, workspace, typeId, objectId);
 * relations by (namespace, workspace, ownerTypeId, relationId). The planner is pure so the audit,
 * collision checks and rollback backup can be tested without a database; the transaction helpers
 * only read the legacy properties and rewrite the existing stable keys atomically.
 */
export type KeyNodeLabel='OntoKernelObject'|'OntoKernelObjectRevision'|'OntoKernelRelation'|'OntoKernelRelationRevision';
type NodeKind='object'|'objectRevision'|'relation'|'relationRevision';
export type KeyMigrationInput={
  namespace:string;
  objects:Array<{key:string;workspaceId:string;objectId?:unknown;typeId?:unknown;currentRevision?:unknown}>;
  objectRevisions:Array<{key:string;workspaceId:string;objectId?:unknown;typeId?:unknown;revision?:unknown}>;
  relations:Array<{key:string;workspaceId:string;relationId?:unknown;ownerTypeId?:unknown;currentRevision?:unknown}>;
  relationRevisions:Array<{key:string;workspaceId:string;relationId?:unknown;typeId?:unknown;ownerTypeId?:unknown;revision?:unknown;modelId?:unknown;modelVersion?:unknown;modelDigest?:unknown}>;
  models:MigrationModel[];
  existingEntityKeys:string[];
};
export type MigrationModel={namespace:string;workspaceId:string;modelId:string;version:string;digest:string;definition?:unknown;legacyRelationTypes?:LegacyRelationType[]};
export type LegacyRelationType={id:string;from?:unknown;roles?:Array<{position?:unknown;objectTypeIds?:unknown}>};
export type KeyMigrationChange={label:KeyNodeLabel;oldKey:string;newKey:string;workspaceId:string;namespace:string;typeId?:string;ownerTypeId?:string};
export type KeyMigrationIssue={code:string;target:string;detail:string};
export type KeyMigrationSummary={
  objects:{containers:number;legacyContainers:number;revisions:number;legacyRevisions:number};
  relations:{containers:number;legacyContainers:number;revisions:number;legacyRevisions:number};
};
export type KeyMigrationPlan={namespace:string;changes:KeyMigrationChange[];issues:KeyMigrationIssue[];summary:KeyMigrationSummary};

const KINDS:Record<KeyNodeLabel,{kind:NodeKind;legacyLength:number;currentLength:number}> = {
  OntoKernelObject:{kind:'object',legacyLength:4,currentLength:5},
  OntoKernelObjectRevision:{kind:'objectRevision',legacyLength:5,currentLength:6},
  OntoKernelRelation:{kind:'relation',legacyLength:4,currentLength:5},
  OntoKernelRelationRevision:{kind:'relationRevision',legacyLength:5,currentLength:6},
};
type Parsed={parts:string[];current:boolean;label:KeyNodeLabel};
const stringValue=(value:unknown):value is string=>typeof value==='string'&&value.length>0;
const nonEmptyIdentifier=(value:unknown):value is string=>{
  if(!stringValue(value))return false;
  try{identifier(value);return true;}catch{return false;}
};
function issue(issues:KeyMigrationIssue[],code:string,target:string,detail:string){issues.push({code,target,detail});}
function parseKey(key:unknown,rowWorkspace:unknown,namespace:string,label:KeyNodeLabel,issues:KeyMigrationIssue[]):Parsed|null{
  if(!stringValue(key)){issue(issues,'INVALID_KEY','<missing>','node key must be a non-empty string');return null;}
  let value:unknown;
  try{value=JSON.parse(key);}catch{issue(issues,'INVALID_KEY',key,'key is not valid JSON');return null;}
  if(!Array.isArray(value)){issue(issues,'INVALID_KEY',key,'key must be a JSON array');return null;}
  const normalized=value.map((part,index)=>index===value.length-1&&typeof part==='number'&&Number.isSafeInteger(part)?String(part):part);
  if(normalized.some(part=>typeof part!=='string')){issue(issues,'INVALID_KEY',key,'key must contain string segments and only a numeric revision tail');return null;}
  const parts=normalized as string[],shape=KINDS[label];
  if(parts[0]!==namespace||parts[1]!==rowWorkspace||parts[2]!==shape.kind){issue(issues,'KEY_SCOPE_MISMATCH',key,'key prefix does not match the node namespace/workspace/kind');return null;}
  if(parts.length===shape.legacyLength)return {parts,current:false,label};
  if(parts.length===shape.currentLength)return {parts,current:true,label};
  issue(issues,'UNSUPPORTED_KEY_SHAPE',key,`expected ${shape.legacyLength} legacy or ${shape.currentLength} typed key segments`);
  return null;
}
function positiveRevision(value:unknown):value is number{return typeof value==='number'&&Number.isSafeInteger(value)&&value>0;}

/** Derive the owner exactly as the runtime does, with an older node-only model fallback. */
function ownerFor(model:MigrationModel,typeId:string):string|undefined{
  if(typeof model.definition==='string'){
    let definition:{relationTypes?:RelationType[]};
    try{definition=JSON.parse(model.definition);}catch{return undefined;}
    const type=definition.relationTypes?.find(item=>item.id===typeId);
    if(!type)return undefined;
    try{return relationOwnerTypeId(type);}catch{return undefined;}
  }
  const type=model.legacyRelationTypes?.find(item=>item.id===typeId);
  if(!type)return undefined;
  const from=type.from;
  const ordered=[...(type.roles??[])].sort((left,right)=>Number(left.position??Number.MAX_SAFE_INTEGER)-Number(right.position??Number.MAX_SAFE_INTEGER));
  const legacy:RelationType={id:type.id,roles:ordered.map(role=>({id:'role',objectTypeIds:(Array.isArray(role.objectTypeIds)?role.objectTypeIds:[]).filter(stringValue),min:0,max:1})),...(typeof from==='string'?{from}: {})} as RelationType;
  try{return relationOwnerTypeId(legacy);}catch{return undefined;}
}

export function planTypeKeyMigration(input:KeyMigrationInput):KeyMigrationPlan{
  const issues:KeyMigrationIssue[]=[],changes:KeyMigrationChange[]=[],planned=new Map<string,string>();
  const existing=new Set(input.existingEntityKeys);
  const summary:KeyMigrationSummary={objects:{containers:input.objects.length,legacyContainers:0,revisions:input.objectRevisions.length,legacyRevisions:0},relations:{containers:input.relations.length,legacyContainers:0,revisions:input.relationRevisions.length,legacyRevisions:0}};
  const plan=(label:KeyNodeLabel,oldKey:string,newKey:string,workspaceId:string,properties:Pick<KeyMigrationChange,'typeId'|'ownerTypeId'>,target:string)=>{
    if(oldKey===newKey)return;
    if(existing.has(newKey)){issue(issues,'KEY_COLLISION',target,`target key already exists: ${newKey}`);return;}
    const previous=planned.get(newKey);
    if(previous!==undefined&&previous!==oldKey){issue(issues,'KEY_COLLISION',target,`two legacy nodes map to the same typed key: ${newKey}`);return;}
    planned.set(newKey,oldKey);
    changes.push({label,oldKey,newKey,workspaceId,namespace:input.namespace,...properties});
  };

  // Object revisions carry the type of each existing version. A container may only be rekeyed when
  // every historical revision agrees: otherwise one typed container cannot represent that history.
  const revisionGroups=new Map<string,Array<{row:KeyMigrationInput['objectRevisions'][number];parsed:Parsed}>>();
  for(const row of input.objectRevisions){
    const parsed=parseKey(row.key,row.workspaceId,input.namespace,'OntoKernelObjectRevision',issues);
    if(!parsed)continue;
    if(!nonEmptyIdentifier(row.typeId)){issue(issues,'OBJECT_TYPE_MISSING',row.key,'object revision has no valid typeId');continue;}
    if(!stringValue(row.objectId)||!positiveRevision(row.revision)){issue(issues,'INVALID_REVISION_RECORD',row.key,'object revision lacks objectId or a positive integer revision');continue;}
    const oldParts=parsed.parts,typeId=row.typeId;
    if(!parsed.current){
      summary.objects.legacyRevisions++;
      if(oldParts[3]!==row.objectId||oldParts[4]!==String(row.revision)){issue(issues,'KEY_PROPERTY_MISMATCH',row.key,'legacy revision key does not match objectId/revision properties');continue;}
    }else if(oldParts[3]!==typeId||oldParts[4]!==row.objectId||oldParts[5]!==String(row.revision)){
      issue(issues,'KEY_PROPERTY_MISMATCH',row.key,'typed revision key does not match typeId/objectId/revision properties');continue;
    }
    const newKey=JSON.stringify([input.namespace,row.workspaceId,'objectRevision',typeId,row.objectId,row.revision]);
    plan('OntoKernelObjectRevision',row.key,newKey,row.workspaceId,{typeId},row.key);
    const group=`${row.workspaceId}\u0000${row.objectId}`;
    revisionGroups.set(group,[...(revisionGroups.get(group)??[]),{row,parsed}]);
  }
  for(const row of input.objects){
    const parsed=parseKey(row.key,row.workspaceId,input.namespace,'OntoKernelObject',issues);
    if(!parsed)continue;
    if(!stringValue(row.objectId)||!positiveRevision(row.currentRevision)){issue(issues,'INVALID_OBJECT_CONTAINER',row.key,'object container lacks objectId or currentRevision');continue;}
    if(!parsed.current){
      summary.objects.legacyContainers++;
      if(parsed.parts[3]!==row.objectId){issue(issues,'KEY_PROPERTY_MISMATCH',row.key,'legacy object container key does not match objectId');continue;}
    }else if(parsed.parts[4]!==row.objectId){issue(issues,'KEY_PROPERTY_MISMATCH',row.key,'typed object container key does not match objectId');continue;}
    const revisions=revisionGroups.get(`${row.workspaceId}\u0000${row.objectId}`)??[];
    if(!revisions.length){issue(issues,'OBJECT_HISTORY_MISSING',row.key,'object container has no revisions from which to derive its type');continue;}
    const types=[...new Set(revisions.map(({row:revision})=>revision.typeId as string))];
    if(types.length!==1){issue(issues,'OBJECT_TYPE_HISTORY_CONFLICT',row.key,`historical revisions span multiple types: ${types.join(', ')}`);continue;}
    const typeId=types[0]!;
    const current=revisions.find(({row:revision})=>revision.revision===row.currentRevision);
    if(!current||current.row.typeId!==typeId){issue(issues,'CURRENT_REVISION_MISSING',row.key,'current revision is missing from object history');continue;}
    if(parsed.current){
      if(parsed.parts[3]!==typeId||row.typeId!==typeId){issue(issues,'OBJECT_TYPE_PROPERTY_MISMATCH',row.key,'typed object container disagrees with its revisions');continue;}
    }else{
      if(row.typeId!=null&&row.typeId!==typeId){issue(issues,'OBJECT_TYPE_PROPERTY_MISMATCH',row.key,'legacy object container typeId disagrees with its revisions');continue;}
      plan('OntoKernelObject',row.key,JSON.stringify([input.namespace,row.workspaceId,'object',typeId,row.objectId]),row.workspaceId,{typeId},row.key);
    }
  }

  const models=new Map<string,MigrationModel>();
  for(const model of input.models){
    if(typeof model.modelId!=='string'||typeof model.version!=='string'||typeof model.digest!=='string')continue;
    models.set(`${model.workspaceId}\u0000${model.modelId}\u0000${model.version}\u0000${model.digest}`,model);
  }
  const relationGroups=new Map<string,Array<{row:KeyMigrationInput['relationRevisions'][number];owner:string}>>();
  for(const row of input.relationRevisions){
    const parsed=parseKey(row.key,row.workspaceId,input.namespace,'OntoKernelRelationRevision',issues);
    if(!parsed)continue;
    if(!stringValue(row.relationId)||!positiveRevision(row.revision)){issue(issues,'INVALID_REVISION_RECORD',row.key,'relation revision lacks relationId or a positive integer revision');continue;}
    if(!nonEmptyIdentifier(row.typeId)){issue(issues,'RELATION_TYPE_MISSING',row.key,'relation revision has no valid typeId');continue;}
    const model=models.get(`${row.workspaceId}\u0000${row.modelId}\u0000${row.modelVersion}\u0000${row.modelDigest}`);
    if(!model){issue(issues,'RELATION_MODEL_REVISION_MISSING',row.key,'relation revision has no matching model revision');continue;}
    const owner=ownerFor(model,row.typeId);
    if(!owner){issue(issues,'RELATION_OWNER_UNRESOLVED',row.key,`relation type ${row.typeId} has no resolvable owner in its model revision`);continue;}
    if(!parsed.current){
      summary.relations.legacyRevisions++;
      if(parsed.parts[3]!==row.relationId||parsed.parts[4]!==String(row.revision)){issue(issues,'KEY_PROPERTY_MISMATCH',row.key,'legacy relation revision key does not match relationId/revision');continue;}
    }else if(parsed.parts[3]!==owner||parsed.parts[4]!==row.relationId||parsed.parts[5]!==String(row.revision)||row.ownerTypeId!==owner){
      issue(issues,'KEY_PROPERTY_MISMATCH',row.key,'typed relation revision key/property disagrees with owner derived from its model');continue;
    }
    plan('OntoKernelRelationRevision',row.key,JSON.stringify([input.namespace,row.workspaceId,'relationRevision',owner,row.relationId,row.revision]),row.workspaceId,{ownerTypeId:owner},row.key);
    const group=`${row.workspaceId}\u0000${row.relationId}`;
    relationGroups.set(group,[...(relationGroups.get(group)??[]),{row,owner}]);
  }
  for(const row of input.relations){
    const parsed=parseKey(row.key,row.workspaceId,input.namespace,'OntoKernelRelation',issues);
    if(!parsed)continue;
    if(!stringValue(row.relationId)||!positiveRevision(row.currentRevision)){issue(issues,'INVALID_RELATION_CONTAINER',row.key,'relation container lacks relationId or currentRevision');continue;}
    if(!parsed.current){
      summary.relations.legacyContainers++;
      if(parsed.parts[3]!==row.relationId){issue(issues,'KEY_PROPERTY_MISMATCH',row.key,'legacy relation container key does not match relationId');continue;}
    }else if(parsed.parts[4]!==row.relationId){issue(issues,'KEY_PROPERTY_MISMATCH',row.key,'typed relation container key does not match relationId');continue;}
    const revisions=relationGroups.get(`${row.workspaceId}\u0000${row.relationId}`)??[];
    if(!revisions.length){issue(issues,'RELATION_HISTORY_MISSING',row.key,'relation container has no revision from which to derive its owner');continue;}
    const owners=[...new Set(revisions.map(({owner})=>owner))];
    if(owners.length!==1){issue(issues,'RELATION_OWNER_HISTORY_CONFLICT',row.key,`historical revisions span multiple owners: ${owners.join(', ')}`);continue;}
    const owner=owners[0]!;
    const current=revisions.find(({row:revision})=>revision.revision===row.currentRevision);
    if(!current){issue(issues,'CURRENT_REVISION_MISSING',row.key,'current revision is missing from relation history');continue;}
    if(parsed.current){
      if(parsed.parts[3]!==owner||row.ownerTypeId!==owner){issue(issues,'RELATION_OWNER_PROPERTY_MISMATCH',row.key,'typed relation container disagrees with its revisions');continue;}
    }else{
      if(row.ownerTypeId!=null&&row.ownerTypeId!==owner){issue(issues,'RELATION_OWNER_PROPERTY_MISMATCH',row.key,'legacy relation container ownerTypeId disagrees with its revisions');continue;}
      plan('OntoKernelRelation',row.key,JSON.stringify([input.namespace,row.workspaceId,'relation',owner,row.relationId]),row.workspaceId,{ownerTypeId:owner},row.key);
    }
  }
  return {namespace:input.namespace,changes,issues,summary};
}

export type KeyMigrationScope={namespace:string;workspaceId?:string};
const scopeParams=(scope:KeyMigrationScope)=>({namespace:scope.namespace,workspaceId:scope.workspaceId??null});
/** Read one consistent snapshot of the graph keys and model definitions. */
export async function readTypeKeyMigrationInput(tx:QueryTransaction,scope:KeyMigrationScope):Promise<KeyMigrationInput>{
  if(!nonEmptyIdentifier(scope.namespace))throw new KernelError('INVALID_REQUEST','Invalid migration namespace');
  if(scope.workspaceId!==undefined&&!nonEmptyIdentifier(scope.workspaceId))throw new KernelError('INVALID_REQUEST','Invalid migration workspace');
  const p=scopeParams(scope);
  const scoped=scope.workspaceId===undefined?'{namespace:$namespace}':'{namespace:$namespace,workspaceId:$workspaceId}';
  const objects=await tx.query(`MATCH (i:OntoKernelObject ${scoped}) RETURN i.key AS key,i.workspaceId AS workspaceId,i.objectId AS objectId,i.typeId AS typeId,i.currentRevision AS currentRevision`,p);
  const objectRevisions=await tx.query(`MATCH (r:OntoKernelObjectRevision ${scoped}) RETURN r.key AS key,r.workspaceId AS workspaceId,r.objectId AS objectId,r.typeId AS typeId,r.revision AS revision`,p);
  const relations=await tx.query(`MATCH (i:OntoKernelRelation ${scoped}) RETURN i.key AS key,i.workspaceId AS workspaceId,i.relationId AS relationId,i.ownerTypeId AS ownerTypeId,i.currentRevision AS currentRevision`,p);
  const relationRevisions=await tx.query(`MATCH (r:OntoKernelRelationRevision ${scoped}) RETURN r.key AS key,r.workspaceId AS workspaceId,r.relationId AS relationId,r.ownerTypeId AS ownerTypeId,r.typeId AS typeId,r.revision AS revision,r.modelId AS modelId,r.modelVersion AS modelVersion,r.modelDigest AS modelDigest`,p);
  const modelRows=await tx.query(`MATCH (m:OntoKernelModelRevision {namespace:$namespace}) WHERE ($workspaceId IS NULL OR m.workspaceId=$workspaceId)
    OPTIONAL MATCH (m)-[:HAS_RELATION_TYPE]->(t:OntoKernelRelationType {namespace:$namespace})
    OPTIONAL MATCH (t)-[:HAS_ROLE]->(role:OntoKernelRoleDefinition {namespace:$namespace})
    RETURN m.workspaceId AS workspaceId,m.modelId AS modelId,m.version AS version,m.digest AS digest,m.definition AS definition,t.id AS typeId,t.from AS from,role.position AS position,role.objectTypeIds AS objectTypeIds`,p);
  const models:MigrationModel[]=[];
  for(const row of modelRows){
    if(typeof row.modelId!=='string'||typeof row.version!=='string'||typeof row.digest!=='string')continue;
    let model=models.find(item=>item.workspaceId===row.workspaceId&&item.modelId===row.modelId&&item.version===row.version&&item.digest===row.digest);
    if(!model){model={namespace:scope.namespace,workspaceId:String(row.workspaceId),modelId:row.modelId,version:row.version,digest:row.digest,definition:row.definition??null,legacyRelationTypes:[]};models.push(model);}
    if(typeof row.typeId==='string'){
      let type=model.legacyRelationTypes!.find(item=>item.id===row.typeId);
      if(!type){type={id:row.typeId,...(typeof row.from==='string'?{from:row.from}:{}),roles:[]};model.legacyRelationTypes!.push(type);}
      if(Array.isArray(row.objectTypeIds))type.roles!.push({...(row.position===undefined?{}:{position:row.position}),objectTypeIds:row.objectTypeIds});
    }
  }
  for(const model of models){
    for(const type of model.legacyRelationTypes??[]){
      type.roles?.sort((left,right)=>Number(left.position??Number.MAX_SAFE_INTEGER)-Number(right.position??Number.MAX_SAFE_INTEGER));
    }
  }
  const keyRows=await tx.query('MATCH (n:OntoKernelEntity {namespace:$namespace}) WHERE n.key IS NOT NULL RETURN n.key AS key',{namespace:scope.namespace});
  const existingEntityKeys=keyRows.map(row=>row.key).filter((key):key is string=>typeof key==='string');
  // The protected workspace scheduler lock is not a domain key, but including all entity keys keeps
  // collision checks honest without special cases.
  return {namespace:scope.namespace,objects:objects as unknown as KeyMigrationInput['objects'],objectRevisions:objectRevisions as unknown as KeyMigrationInput['objectRevisions'],relations:relations as unknown as KeyMigrationInput['relations'],relationRevisions:relationRevisions as unknown as KeyMigrationInput['relationRevisions'],models,existingEntityKeys};
}
export async function inspectTypeKeyMigration(tx:QueryTransaction,scope:KeyMigrationScope):Promise<KeyMigrationPlan>{
  return planTypeKeyMigration(await readTypeKeyMigrationInput(tx,scope));
}

const BATCH=500;
/** Apply a collision-free plan. Any count mismatch rolls the whole transaction back. */
export async function applyTypeKeyMigration(tx:QueryTransaction,plan:KeyMigrationPlan):Promise<{updated:number}>{
  if(plan.issues.length)throw new KernelError('MIGRATION_PRECONDITION_FAILED','Type-key migration has unresolved audit issues');
  let updated=0;
  const groups:Record<KeyNodeLabel,KeyMigrationChange[]>={OntoKernelObject:[],OntoKernelObjectRevision:[],OntoKernelRelation:[],OntoKernelRelationRevision:[]};
  for(const change of plan.changes)groups[change.label].push(change);
  for(const label of Object.keys(groups) as KeyNodeLabel[]){
    for(let offset=0;offset<groups[label].length;offset+=BATCH){
      const rows=groups[label].slice(offset,offset+BATCH);
      const set=label==='OntoKernelObject'?'n.key=row.newKey,n.typeId=row.typeId':
        label==='OntoKernelRelation'||label==='OntoKernelRelationRevision'?'n.key=row.newKey,n.ownerTypeId=row.ownerTypeId':'n.key=row.newKey';
      const result=await tx.query(`UNWIND $rows AS row MATCH (n:${label} {namespace:$namespace,workspaceId:row.workspaceId,key:row.oldKey}) SET ${set} RETURN count(n) AS updated`,{rows:rows.map(({oldKey,newKey,workspaceId,typeId,ownerTypeId})=>({oldKey,newKey,workspaceId,...(typeId===undefined?{}:{typeId}),...(ownerTypeId===undefined?{}:{ownerTypeId})})),namespace:plan.namespace});
      const count=Number(result[0]?.updated??0);
      if(count!==rows.length)throw new KernelError('MIGRATION_INCOMPLETE',`${label}: expected ${rows.length} updates, received ${count}`);
      updated+=count;
    }
  }
  return {updated};
}

/** Reverse exactly the nodes recorded in an apply backup. Only valid before serving new writes. */
export async function rollbackTypeKeyMigration(tx:QueryTransaction,namespace:string,changes:KeyMigrationChange[]):Promise<{updated:number}>{
  let updated=0;
  const groups:Record<KeyNodeLabel,KeyMigrationChange[]>={OntoKernelObject:[],OntoKernelObjectRevision:[],OntoKernelRelation:[],OntoKernelRelationRevision:[]};
  for(const change of changes){
    if(change.namespace!==namespace||!KINDS[change.label])throw new KernelError('MIGRATION_BACKUP_INVALID','Rollback backup contains an unsupported node');
    groups[change.label].push(change);
  }
  for(const label of Object.keys(groups) as KeyNodeLabel[]){
    for(let offset=0;offset<groups[label].length;offset+=BATCH){
      const rows=groups[label].slice(offset,offset+BATCH);
      const clear=label==='OntoKernelObject'?',n.typeId=NULL':label==='OntoKernelRelation'||label==='OntoKernelRelationRevision'?',n.ownerTypeId=NULL':'';
      const result=await tx.query(`UNWIND $rows AS row MATCH (n:${label} {namespace:$namespace,workspaceId:row.workspaceId,key:row.newKey}) SET n.key=row.oldKey${clear} RETURN count(n) AS updated`,{rows:rows.map(({oldKey,newKey,workspaceId})=>({oldKey,newKey,workspaceId})),namespace});
      const count=Number(result[0]?.updated??0);
      if(count!==rows.length)throw new KernelError('MIGRATION_INCOMPLETE',`${label}: expected ${rows.length} rollback updates, received ${count}`);
      updated+=count;
    }
  }
  return {updated};
}
