import type {SemanticCatalogModel} from '../contracts/semantic-data.ts';

// Business domains lead in a stable order so defaults are meaningful; anchors last.
const domains=['mfg','ret','fin','med','log','eng','tel','gov','edu','agr'];
const typeRank=(id:string)=>{
 if(id.startsWith('ot-anchor-'))return 1000;
 const match=/^ot-([a-z]{3})-/.exec(id);
 const index=match?domains.indexOf(match[1]!):-1;
 return index<0?900:index;
};
/** Stable type ordering shared by the business-object explorer and platform-record maintenance. */
export function compareCatalogTypeIds(left:string,right:string):number{
 return typeRank(left)-typeRank(right)||left.localeCompare(right,'zh-CN');
}

/**
 * ADR 0024: a catalog entry is a published type version. The data centre selects an object type,
 * so collapse the catalog to one entry per `modelId` (the type's active published version) instead
 * of asking the user to pick one of hundreds of versions. Domain anchors sort after regular types.
 */
export function catalogTypes(models: readonly SemanticCatalogModel[]): SemanticCatalogModel[]{
 const byModel=new Map<string,SemanticCatalogModel>();
 for(const entry of models){
  const current=byModel.get(entry.model.modelId);
  if(!current||(!current.active&&entry.active))byModel.set(entry.model.modelId,entry);
 }
 return [...byModel.values()].sort((left,right)=>compareCatalogTypeIds(left.model.modelId,right.model.modelId));
}

/**
 * One selectable object type for platform-record maintenance.
 *
 * `active` is the kernel's per-modelId pointer: every active catalog entry is one independently
 * published type model. A legacy multi-type container may declare several object types under one
 * active model; each declared type remains selectable and keeps that container as its source model.
 * `ambiguous` means more than one active model declares the same typeId, in which case the backend
 * write resolver refuses the target as non-unique and the UI must not present a writable form.
 */
export interface PlatformRecordTypeOption {
 typeId:string;
 modelId:string;
 version:string;
 digest:string;
 propertyCount:number;
 ambiguous:boolean;
}

/**
 * Flatten every object type declared by every active catalog entry. Inactive published versions
 * and old workspace-level markers never participate: ADR 0024 has no single workspace-active model.
 */
export function platformRecordTypes(models:readonly SemanticCatalogModel[]):PlatformRecordTypeOption[]{
 const flattened:PlatformRecordTypeOption[]=[];
 for(const entry of models){
  if(entry.active!==true)continue;
  for(const type of entry.objectTypes){
   flattened.push({
    typeId:type.id,
    modelId:entry.model.modelId,
    version:entry.model.version,
    digest:entry.model.digest,
    propertyCount:type.propertyCount,
    ambiguous:false,
   });
  }
 }
 const counts=new Map<string,number>();
 for(const option of flattened)counts.set(option.typeId,(counts.get(option.typeId)??0)+1);
 return flattened
  .map(option=>({...option,ambiguous:(counts.get(option.typeId)??0)>1}))
  .sort((left,right)=>compareCatalogTypeIds(left.typeId,right.typeId)
   ||left.modelId.localeCompare(right.modelId,'zh-CN')
   ||left.version.localeCompare(right.version,'zh-CN'));
}
