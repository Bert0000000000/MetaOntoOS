import type {SemanticCatalogModel} from '../contracts/semantic-data.ts';

/**
 * L-01 detail reads: list rows already carry their published type identity, but object and relation
 * identifiers are only unique inside a semantic namespace. Derive a read scope only when the
 * verified catalog makes it unambiguous; never guess between several declared types.
 */

/** The type scope used by the kernel's single-type read and path prevalidation. */
export function catalogOnlyObjectTypeId(entry:Pick<SemanticCatalogModel,'objectTypes'>):string|undefined{
 return entry.objectTypes.length===1?entry.objectTypes[0]!.id:undefined;
}

/**
 * The owner namespace expected by a relation read. It mirrors the kernel's published projection:
 * a type-model is owned by its modelId; other models use the explicit relation source when the
 * catalog carries it, falling back to the first declared role for older backend responses.
 */
export function catalogRelationOwnerTypeId(entry:SemanticCatalogModel,relationTypeId:string):string|undefined{
 if(entry.objectTypes.length===1&&entry.objectTypes[0]!.id===entry.model.modelId)return entry.model.modelId;
 const relation=entry.relationTypes.find(type=>type.id===relationTypeId);
 return relation?.from??relation?.roles[0]?.objectTypeIds[0];
}

/** A participant row is read as an object only when its role in this relation names one type. */
export function catalogParticipantObjectTypeId(entry:SemanticCatalogModel,relationTypeId:string,roleId:string):string|undefined{
 const role=entry.relationTypes.find(type=>type.id===relationTypeId)?.roles.find(candidate=>candidate.id===roleId);
 return role?.objectTypeIds.length===1?role.objectTypeIds[0]:undefined;
}
