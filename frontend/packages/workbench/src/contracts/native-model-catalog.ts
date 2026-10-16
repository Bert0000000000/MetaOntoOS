/** Stable native routes for a future employee selector; these contain no configuration. */
export interface NativeModelReference { readonly provider:string; readonly model:string }
export interface NativeModelOption extends NativeModelReference { readonly providerName:string; readonly modelName:string }
export interface NativeModelCatalog {
 readonly groups:readonly {readonly id:string;readonly name:string;readonly models:readonly {readonly id:string;readonly name:string}[]}[];
 readonly default:NativeModelReference|null;
}
export interface NativeModelCatalogService { load(signal?:AbortSignal):Promise<NativeModelCatalog> }
const object=(value:unknown):value is Record<string,unknown>=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value);
const text=(value:unknown):value is string=>typeof value==='string'&&value.trim().length>0;
const invalid=()=>new Error('原生模型目录响应无效，请刷新重试。');
/** Whitelist the public names/routes and intersect availability with official routing. */
export function projectNativeModelCatalog(value:unknown):NativeModelCatalog {
 if(!object(value)||!Array.isArray(value.groups)||!Array.isArray(value.routableProviders)||!value.routableProviders.every(text)||!Array.isArray(value.failures)||!object(value.default)||!text(value.default.provider)||!text(value.default.model))throw invalid();
 const routable=new Set(value.routableProviders),ids=new Set<string>();
 const groups:NativeModelCatalog['groups'][number][]=[];
 for(const group of value.groups){
  if(!object(group)||!text(group.id)||!text(group.name)||!Array.isArray(group.models)||ids.has(group.id))throw invalid();
  ids.add(group.id);const modelIds=new Set<string>();
  const models=group.models.map((model:unknown)=>{
   if(!object(model)||!text(model.id)||!text(model.name)||modelIds.has(model.id))throw invalid();
   modelIds.add(model.id);return {id:model.id,name:model.name};
  });
  if(routable.has(group.id)&&models.length)groups.push({id:group.id,name:group.name,models});
 }
 const selection=value.default;
 const matches=groups.some(group=>group.id===selection.provider&&group.models.some(model=>model.id===selection.model));
 return {groups,default:matches?{provider:selection.provider as string,model:selection.model as string}:null};
}
export function nativeModelOptions(catalog:NativeModelCatalog):NativeModelOption[]{
 return catalog.groups.flatMap(group=>group.models.map(model=>({provider:group.id,model:model.id,providerName:group.name,modelName:model.name})));
}
