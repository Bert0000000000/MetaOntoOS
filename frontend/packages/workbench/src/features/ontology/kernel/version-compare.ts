import type {ModelRecord, ObjectType, PropertyDefinition, RelationType, RoleDefinition} from '../../../contracts/ontology-kernel.ts';

/**
 * Read-only comparison of two immutable kernel model versions.
 *
 * The typed core is compared entity-by-entity by `id` (never by array position), so reordering a
 * definition does not read as a change. Object-level fields and nested property definitions are
 * compared separately: adding a property modifies the property list, not the object type row.
 *
 * Deliberately out of scope: `sections` (actions, flows, bindings, rules, ...). The acceptance item
 * and the version page talk about object types, properties and relations; when only `sections`
 * differ the panel must say the typed core is unchanged while the digests differ, rather than
 * claiming the two versions are identical.
 */

export type CompareVersion={modelId:string;version:string;digest:string;revision:number;status:'draft'|'published'};
export type ChangeKind='added'|'removed'|'modified';
export type FieldChange={field:string;before:string;after:string};
export type ChangeSet<T>={added:T[];removed:T[];modified:T[]};
export type ChangeCounts={added:number;removed:number;modified:number};

/** One object type or relation type row. `fields` is empty for added/removed entities. */
export type EntityChange={kind:ChangeKind;id:string;name:string;propertyCount:number;fields:FieldChange[]};

/** One property row, tied to the object type or relation type that owns it. */
export type PropertyChange={kind:ChangeKind;id:string;name:string;ownerKind:'objectType'|'relationType';ownerId:string;ownerName:string;fields:FieldChange[]};

export type VersionDiff={
 base:CompareVersion;
 target:CompareVersion;
 objectTypes:ChangeSet<EntityChange>;
 properties:ChangeSet<PropertyChange>;
 relations:ChangeSet<EntityChange>;
 summary:{objectTypes:ChangeCounts;properties:ChangeCounts;relations:ChangeCounts;total:number};
 /** True only when the typed core (object types, properties, relations) is equal by id. */
 identical:boolean;
};

const OBJECT_FIELDS=['name','key','parentId','description'] as const;
const RELATION_FIELDS=['name','from','to','cardinality','direction','condition','description'] as const;
const PROPERTY_FIELDS=['name','key','origin','kind','required','description'] as const;

const text=(value:unknown):string=>(typeof value==='string'?value:'');
const flag=(value:unknown):string=>(value===true?'true':'false');
const named=(value:{id:string;name?:string}):string=>(value.name&&value.name!==value.id?value.name:value.id);

function compareFields(before:object,after:object,fields:readonly string[]):FieldChange[]{
 const changes:FieldChange[]=[];
 for(const field of fields){
  const left=(before as Record<string,unknown>)[field],right=(after as Record<string,unknown>)[field];
  const old=field==='required'?flag(left):text(left),next=field==='required'?flag(right):text(right);
  if(old!==next)changes.push({field,before:old,after:next});
 }
 return changes;
}

function roleText(role:RoleDefinition):string{
 const types=[...role.objectTypeIds].sort().join(' | ');
 const limit=role.maxRelationsPerObject===undefined?'':`，每对象上限 ${role.maxRelationsPerObject}`;
 return `${role.id}: ${types||'（未限定）'}，${role.min}..${role.max}${limit}`;
}

/** Stable text for a role list; sorted by role id and allowed type so role order is not a diff. */
export function describeRoles(roles:RoleDefinition[]):string{
 return [...roles].sort((left,right)=>left.id.localeCompare(right.id)).map(roleText).join('；');
}

function relationFields(before:RelationType,after:RelationType):FieldChange[]{
 const fields=compareFields(before,after,RELATION_FIELDS);
 const oldRoles=describeRoles(before.roles??[]),nextRoles=describeRoles(after.roles??[]);
 if(oldRoles!==nextRoles)fields.push({field:'roles',before:oldRoles,after:nextRoles});
 return fields;
}

const side=(record:ModelRecord):CompareVersion=>({modelId:record.definition.modelId,version:record.definition.version,digest:record.digest,revision:record.revision,status:record.status});

const counts=(<T>(changes:ChangeSet<T>):ChangeCounts=>({added:changes.added.length,removed:changes.removed.length,modified:changes.modified.length}));

function propertyChange(kind:ChangeKind,ownerKind:PropertyChange['ownerKind'],owner:{id:string;name?:string},property:PropertyDefinition,fields:FieldChange[]):PropertyChange{
 return {kind,id:property.id,name:named(property),ownerKind,ownerId:owner.id,ownerName:named(owner),fields};
}

/**
 * Compare property lists of one owner. Property diffs are produced for added/removed owners too:
 * a property really is new when its object type is new, and hiding it would make the property
 * section silently incomplete.
 */
function propertyChanges(ownerKind:PropertyChange['ownerKind'],owner:{id:string;name?:string},before:PropertyDefinition[],after:PropertyDefinition[],changes:ChangeSet<PropertyChange>):void{
 const oldById=new Map(before.map(property=>[property.id,property]));
 const newById=new Map(after.map(property=>[property.id,property]));
 for(const property of before){
  const target=newById.get(property.id);
  if(!target){changes.removed.push(propertyChange('removed',ownerKind,owner,property,[]));continue;}
  const fields=compareFields(property,target,PROPERTY_FIELDS);
  if(fields.length>0)changes.modified.push(propertyChange('modified',ownerKind,owner,property,fields));
 }
 for(const property of after)if(!oldById.has(property.id))changes.added.push(propertyChange('added',ownerKind,owner,property,[]));
}

function entityChange(kind:ChangeKind,entity:{id:string;name?:string;properties?:PropertyDefinition[]},fields:FieldChange[]):EntityChange{
 return {kind,id:entity.id,name:named(entity),propertyCount:entity.properties?.length??0,fields};
}

function objectTypeChanges(before:ObjectType[],after:ObjectType[],properties:ChangeSet<PropertyChange>):ChangeSet<EntityChange>{
 const changes:ChangeSet<EntityChange>={added:[],removed:[],modified:[]};
 const oldById=new Map(before.map(type=>[type.id,type]));
 const newById=new Map(after.map(type=>[type.id,type]));
 for(const type of before){
  const target=newById.get(type.id);
  if(!target){
   changes.removed.push(entityChange('removed',type,[]));
   propertyChanges('objectType',type,type.properties??[],[],properties);
   continue;
  }
  propertyChanges('objectType',type,type.properties??[],target.properties??[],properties);
  const fields=compareFields(type,target,OBJECT_FIELDS);
  if(fields.length>0)changes.modified.push(entityChange('modified',target,fields));
 }
 for(const type of after){
  if(oldById.has(type.id))continue;
  changes.added.push(entityChange('added',type,[]));
  propertyChanges('objectType',type,[],type.properties??[],properties);
 }
 return changes;
}

function relationTypeChanges(before:RelationType[],after:RelationType[],properties:ChangeSet<PropertyChange>):ChangeSet<EntityChange>{
 const changes:ChangeSet<EntityChange>={added:[],removed:[],modified:[]};
 const oldById=new Map(before.map(type=>[type.id,type]));
 const newById=new Map(after.map(type=>[type.id,type]));
 for(const type of before){
  const target=newById.get(type.id);
  if(!target){
   changes.removed.push(entityChange('removed',type,[]));
   propertyChanges('relationType',type,type.properties??[],[],properties);
   continue;
  }
  propertyChanges('relationType',type,type.properties??[],target.properties??[],properties);
  const fields=relationFields(type,target);
  if(fields.length>0)changes.modified.push(entityChange('modified',target,fields));
 }
 for(const type of after){
  if(oldById.has(type.id))continue;
  changes.added.push(entityChange('added',type,[]));
  propertyChanges('relationType',type,[],type.properties??[],properties);
 }
 return changes;
}

/**
 * Compare two kernel records. Throws only for a caller mistake the UI must surface: versions of
 * different ontologies are not comparable. Missing/empty records are handled before this call.
 */
export function compareModelVersions(base:ModelRecord,target:ModelRecord):VersionDiff{
 if(base.definition.modelId!==target.definition.modelId)throw Error('不能对比两个不同本体的版本。');
 const properties:ChangeSet<PropertyChange>={added:[],removed:[],modified:[]};
 const objectTypes=objectTypeChanges(base.definition.objectTypes??[],target.definition.objectTypes??[],properties);
 const relations=relationTypeChanges(base.definition.relationTypes??[],target.definition.relationTypes??[],properties);
 const summary={objectTypes:counts(objectTypes),properties:counts(properties),relations:counts(relations),total:0};
 summary.total=summary.objectTypes.added+summary.objectTypes.removed+summary.objectTypes.modified+summary.properties.added+summary.properties.removed+summary.properties.modified+summary.relations.added+summary.relations.removed+summary.relations.modified;
 return {base:side(base),target:side(target),objectTypes,properties,relations,summary,identical:summary.total===0};
}
