import type {ModelDefinition,ObjectRecord,RelationRecord} from './contracts.ts';

export type TypePublishDataConflict={code:'PUBLISH_TYPE_IN_USE'|'PUBLISH_PROPERTY_IN_USE'|'PUBLISH_RELATION_TYPE_IN_USE'|'PUBLISH_DATA_SCAN_TRUNCATED';message:string};

/**
 * A type-level publish may not silently orphan data that already exists under the active version.
 * This is the type-first counterpart of the legacy release-data guard: it compares the active
 * definition with the candidate draft and rejects removing an object type or property that current
 * instances still carry. It deliberately does not rewrite or migrate those instances.
 */
export function typePublishDataConflict(
 previous:ModelDefinition|null|undefined,
 next:ModelDefinition,
 objects:readonly ObjectRecord[],
 relations:readonly RelationRecord[],
 options:{truncated?:boolean}={},
):TypePublishDataConflict|null{
 if(options.truncated)return {code:'PUBLISH_DATA_SCAN_TRUNCATED',message:'该类型已有实例数量超过发布前扫描上限，无法确认删除类型或属性是否会丢数据。请先迁移或缩小数据类型范围，再重新发布。'};
 if(!previous)return null;
 const nextTypes=new Map(next.objectTypes.map(type=>[type.id,type]));
 for(const type of previous.objectTypes){
  const dataObjects=objects.filter(object=>object.typeId===type.id);
  if(!nextTypes.has(type.id)&&dataObjects.length>0)return {code:'PUBLISH_TYPE_IN_USE',message:`对象类型“${type.id}”仍有 ${dataObjects.length} 个实例，不能直接删除；请先迁移或退役该类型。`};
 }
 for(const type of next.objectTypes){
  const previousType=previous.objectTypes.find(candidate=>candidate.id===type.id);
  if(!previousType)continue;
  const nextProperties=new Set(type.properties.map(property=>property.id));
  const removed=previousType.properties.filter(property=>!nextProperties.has(property.id)).map(property=>property.id);
  if(!removed.length)continue;
  const dataObjects=objects.filter(object=>object.typeId===type.id);
  for(const propertyId of removed){
   const withValue=dataObjects.filter(object=>Object.hasOwn(object.values,propertyId));
   if(withValue.length>0)return {code:'PUBLISH_PROPERTY_IN_USE',message:`属性“${propertyId}”已被 ${withValue.length} 个对象实例写入，不能直接删除；请先迁移历史数据或保留只读字段。`};
  }
 }
 const nextRelationTypes=new Set(next.relationTypes.map(type=>type.id));
 for(const type of previous.relationTypes){
  const instances=relations.filter(relation=>relation.typeId===type.id);
  if(!nextRelationTypes.has(type.id)&&instances.length>0)return {code:'PUBLISH_RELATION_TYPE_IN_USE',message:`关系类型“${type.id}”仍有 ${instances.length} 个关系实例，不能直接删除；请先迁移或清理这些实例。`};
 }
 return null;
}
