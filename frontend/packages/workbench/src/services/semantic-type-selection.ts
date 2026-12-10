import type {SemanticCatalogModel} from '../contracts/semantic-data.ts';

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
 // Business domains lead in a stable order so the default type is a meaningful one; anchors last.
 const domains=['mfg','ret','fin','med','log','eng','tel','gov','edu','agr'];
 const rank=(id:string)=>{
  if(id.startsWith('ot-anchor-'))return 1000;
  const match=/^ot-([a-z]{3})-/.exec(id);
  const index=match?domains.indexOf(match[1]!):-1;
  return index<0?900:index;
 };
 return [...byModel.values()].sort((left,right)=>rank(left.model.modelId)-rank(right.model.modelId)||left.model.modelId.localeCompare(right.model.modelId,'zh-CN'));
}
