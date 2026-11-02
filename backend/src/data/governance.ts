/**
 * Data-governance checks that can be computed from the model definition and acquisition history.
 *
 * Missing / duplicate / format problems are already produced by mapping preflight and surface as
 * mapping-run issues; this module covers the two dimensions those runs cannot see across the whole
 * model: which external properties have no binding or value rule, and which datasets are stale.
 */
import type {DataCoverageItem,DataCoverageReport,DataFreshnessItem,DataFreshnessReport} from '../../../frontend/packages/workbench/src/contracts/data.ts';
export interface GovernanceObject {id:string;name?:string;properties?:GovernanceProperty[]}
export interface GovernanceProperty {id:string;name?:string;origin?:string;required?:boolean}
export interface GovernanceBinding {objectId?:string;mappings?:Array<{propertyId?:string}>}
export interface GovernanceValueRule {objectId?:string;propertyId?:string;authoritativeSourceId?:string}
export type CoverageItem=DataCoverageItem;export type CoverageReport=DataCoverageReport;
export interface FreshnessInput {id:string;name:string;lastSuccessAt:string|null}
export type FreshnessItem=DataFreshnessItem;export interface FreshnessReport {items:DataFreshnessItem[];stale:number;staleAfterHours:number}
export type {DataFreshnessReport};

/** A property is external unless the model explicitly says the platform owns its value. */
export function sourceCoverage(model:{working?:{objects?:GovernanceObject[];bindings?:GovernanceBinding[];valueRules?:GovernanceValueRule[]}}):CoverageReport {
  const objects=Array.isArray(model.working?.objects)?model.working!.objects!:[],
    bindings=Array.isArray(model.working?.bindings)?model.working!.bindings!:[],
    valueRules=Array.isArray(model.working?.valueRules)?model.working!.valueRules!:[];
  const bound=new Map<string,Set<string>>();
  for(const binding of bindings){
    if(typeof binding.objectId!=='string')continue;
    const set=bound.get(binding.objectId)??new Set<string>();bound.set(binding.objectId,set);
    for(const mapping of binding.mappings??[])if(typeof mapping.propertyId==='string')set.add(mapping.propertyId);
  }
  const valued=new Set(valueRules.filter(rule=>typeof rule.objectId==='string'&&typeof rule.propertyId==='string'&&(rule.authoritativeSourceId??'').length>0).map(rule=>rule.objectId+'\u0000'+rule.propertyId));
  const items:CoverageItem[]=[];
  let external=0;
  for(const object of objects){
    for(const property of object.properties??[]){
      if(property.origin==='platform')continue;
      external++;
      const coveredBy=bound.get(object.id)?.has(property.id)?'binding':valued.has(object.id+'\u0000'+property.id)?'value-rule':null;
      if(!coveredBy)items.push({objectId:object.id,objectName:object.name??object.id,propertyId:property.id,propertyName:property.name??property.id,required:property.required===true,coveredBy});
    }
  }
  return {items,summary:{objects:objects.length,externalProperties:external,covered:external-items.length,uncovered:items.length}};
}

export function datasetFreshness(datasets:FreshnessInput[],now:Date,staleAfterHours:number):FreshnessReport {
  const items=datasets.map(dataset=>{
    const parsed=dataset.lastSuccessAt===null?NaN:Date.parse(dataset.lastSuccessAt);
    const ageHours=Number.isFinite(parsed)?Math.max(0,(now.getTime()-parsed)/3_600_000):null;
    return {...dataset,ageHours:ageHours===null?null:Math.round(ageHours*10)/10,stale:ageHours===null||ageHours>staleAfterHours};
  });
  return {items,stale:items.filter(item=>item.stale).length,staleAfterHours};
}
