import React,{useCallback,useEffect,useMemo,useReducer,useRef,useState} from 'react';
import type {OntologyKernelService,ModelDirectory,ModelDirectoryItem,ModelDefinition,ActiveModelOverview} from '../../../contracts/ontology-kernel.ts';
import type {OntologyModel,OntologyObject,OntologyProperty} from '../../../contracts/ontology.ts';
import {ontologyPropertyTypeNames} from '../../../contracts/ontology.ts';
import {workbenchModelFromDefinition} from '../../../services/ontology-workbench-projection.ts';
import {definitionDependencies} from '../../../services/modeling-helpers.ts';
import {loadTypeDirectory,type TypeDirectoryRow} from './model-directory.ts';
import {ModelWorkspaceSession} from './workspace-state.ts';
import {typeIdentifier} from './type-model.ts';
import {BindingsPanel,BindingForm,FunctionForm,OverviewDemoStats,RulesFunctionsPanel,RuleForm,SemanticForm,SemanticsPanel,StudioOnboardingHint,definitionExportState,ontologyDefinitionExportJson,ontologyDefinitionFilename,type OverviewDemoStatsKey} from './OntologyStudioCollections.tsx';
import {ActionsPanel,InterfaceProperties,ObjectProperties,RelationsPanel} from './OntologyModelingPanels.tsx';
import {
 actionPropertyCandidates,hasStoredRoleContract,normalizeParameters,normalizeProperty,roleContractFor,storePreparedProperty,validateParameter,validateProperty,validateRoles,
 type ModelingParameter,type ModelingProperty,type ModelingRole,type PreparedParameter,type PreparedProperty,
} from './modeling-contracts.ts';
import {
 RULE_KINDS,allRulesOfModel,bindingName,bindingsOfModel,buildBinding,buildFunction,buildRule,buildSemanticItem,functionName,functionsOfModel,ruleCollection,ruleName,rulesOfModel,semanticView,semanticsOfModel,
 type BindingInput,type FunctionInput,type RuleInput,type RuleKind,type SemanticInput,
} from './ontology-studio-collections.ts';

type DomainDef={id:string;name:string;mark:string;desc:string;tone:string};
/**
 * Business-domain vocabulary used to group the real kernel directory. The four workbench domains
 * come from the product prototype; the industry domains mirror the existing seed library
 * (`ot-agr`, `ot-mfg`, ...), so real models are not buried under one anonymous "other" bucket.
 * A domain is a navigation grouping: a model created with an explicit `meta.domain` always lands
 * in that domain, and a custom domain name is appended instead of being coerced.
 */
const DOMAIN_DEFS:DomainDef[]=[
 {id:'operations',name:'设备运维',mark:'设',desc:'设备、产线、工单与维护',tone:'operations'},
 {id:'rd',name:'研发项目',mark:'研',desc:'项目、需求、文档与评审',tone:'rd'},
 {id:'customer',name:'客户与营销',mark:'客',desc:'客户、商机、订单与服务',tone:'customer'},
 {id:'finance',name:'财务与核算',mark:'财',desc:'预算、核算、发票与结算',tone:'finance'},
 {id:'manufacturing',name:'制造',mark:'造',desc:'工厂、生产、质量与设备台账',tone:'manufacturing'},
 {id:'agri',name:'农业',mark:'农',desc:'农场、地块、作物与采收',tone:'agri'},
 {id:'education',name:'教育',mark:'教',desc:'学校、课程、师生与教学',tone:'education'},
 {id:'energy',name:'能源',mark:'能',desc:'电力、油气、新能源与设备',tone:'energy'},
 {id:'fin',name:'金融',mark:'金',desc:'银行、保险、证券与风控',tone:'fin'},
 {id:'government',name:'政务',mark:'政',desc:'政务服务、监管与公共事项',tone:'government'},
 {id:'logistics',name:'物流',mark:'物',desc:'运输、仓储、配送与运单',tone:'logistics'},
 {id:'medical',name:'医疗',mark:'医',desc:'医院、患者、诊疗与药品',tone:'medical'},
 {id:'retail',name:'零售',mark:'零',desc:'门店、商品、会员与交易',tone:'retail'},
 {id:'telecom',name:'电信',mark:'电',desc:'客户、套餐、计费与网络',tone:'telecom'},
 {id:'platform',name:'平台与示例',mark:'台',desc:'平台模型、验收与演示数据',tone:'other'},
];
const OTHER_DOMAIN='平台与示例';

type OntologyMeta={name?:string;domain?:string;description?:string};
type InterfaceProperty=ModelingProperty;
type InterfaceDef={id:string;name:string;description:string;properties:InterfaceProperty[]};
type RelationDef=Record<string,unknown>&{id:string;name?:string;from:string;to:string;cardinality?:string;description?:string};
type ActionDef=Record<string,unknown>&{id:string;name?:string;objectId:string;description?:string;parameters?:unknown[]};
type TabId='overview'|'objects'|'interfaces'|'relations'|'actions'|'rules'|'semantics'|'bindings'|'versions';

const metaOf=(model:OntologyModel):OntologyMeta=>{const meta=(model as unknown as {meta?:unknown}).meta;return meta&&typeof meta==='object'&&!Array.isArray(meta)?meta as OntologyMeta:{};};
const versionLabel=(version:string)=>`v${version.replace(/^v/i,'')}`;
const interfacesOfModel=(model:OntologyModel):InterfaceDef[]=>Array.isArray(model.working.interfaces)?(model.working.interfaces as InterfaceDef[]):[];
const actionsOfModel=(model:OntologyModel):ActionDef[]=>Array.isArray(model.working.actions)?model.working.actions as ActionDef[]:[];
const relationsOfModel=(model:OntologyModel):RelationDef[]=>Array.isArray(model.working.relations)?model.working.relations as RelationDef[]:[];
const implementedBy=(object:OntologyObject):string[]=>Array.isArray(object.implements)?(object.implements as unknown[]).filter((id):id is string=>typeof id==='string'):[];
const propertyTypeLabel=(type:string)=>ontologyPropertyTypeNames[type]??type;
const objectLabel=(id:string,objects:OntologyObject[])=>objects.find(object=>object.id===id)?.name??(id?`本体外类型（${id}）`:'未指定对象');
const uid=(prefix:string)=>`${prefix}-${crypto.randomUUID()}`;
const shortUid=(prefix:string)=>`${prefix}-${crypto.randomUUID().slice(0,8)}`;
const asciiKey=(value:string,fallback:string)=>{const key=value.normalize('NFKD').replace(/[^A-Za-z0-9]+/g,'_').replace(/^_+|_+$/g,'').replace(/_+/g,'_').slice(0,100).toLowerCase();return key||fallback;};
/** Deterministic de-duplication for generated keys: `property_3` taken → `property_3_2` → `property_3_3` … Never reuses an existing key. */
const uniqueKey=(base:string,taken:Iterable<string>)=>{const used=new Set(taken);if(!used.has(base))return base;for(let index=2;;index+=1){const candidate=`${base}_${index}`;if(!used.has(candidate))return candidate;}};
const cloneModel=(model:OntologyModel):OntologyModel=>JSON.parse(JSON.stringify(model)) as OntologyModel;
/** Copy only contract fields: runtime property records also carry `id`/`origin`, which must never overwrite the caller's ownership metadata. */
const clonePrepared=(fields:PreparedProperty):PreparedProperty=>({name:fields.name,key:fields.key,type:fields.type,required:fields.required,description:fields.description,...(fields.primaryKey?{primaryKey:fields.primaryKey}:{}),...(fields.enumValues?{enumValues:[...fields.enumValues]}:{}),...(fields.targetObjectId?{targetObjectId:fields.targetObjectId}:{})});
const withParameterFields=(id:string,fields:PreparedParameter):ModelingParameter=>({id,name:fields.name,type:fields.type,required:fields.required,...(fields.key?{key:fields.key}:{}),...(fields.description?{description:fields.description}:{}),...(fields.propertyId?{propertyId:fields.propertyId}:{})});
const guessDomain=(name:string,modelId:string)=>{
 const prefixDomain=(prefix:string,domain:string)=>modelId.toLowerCase().startsWith(prefix)?domain:'';
 const byPrefix=prefixDomain('ot-agr-','农业')||prefixDomain('ot-edu-','教育')||prefixDomain('ot-eng-','能源')||prefixDomain('ot-fin-','金融')||prefixDomain('ot-gov-','政务')||prefixDomain('ot-log-','物流')||prefixDomain('ot-med-','医疗')||prefixDomain('ot-mfg-','制造')||prefixDomain('ot-ret-','零售')||prefixDomain('ot-tel-','电信')||prefixDomain('ot-acpt-','平台与示例')||prefixDomain('ot-link-','平台与示例')||prefixDomain('ot-l0','平台与示例')||prefixDomain('ot-file-','平台与示例')||prefixDomain('ot-anchor-','平台与示例')||prefixDomain('ot-ui-','平台与示例')||prefixDomain('ot-demo-','平台与示例')||prefixDomain('local-ontology','平台与示例');
 if(byPrefix)return byPrefix;
 const text=`${name} ${modelId}`;
 if(/设备|运维|产线|工单|equip|maintenance|device|workorder|production/i.test(text))return'设备运维';
 if(/研发|项目|需求|文档|评审|project|requirement|research/i.test(text))return'研发项目';
 if(/客户|营销|订单|销售|商机|customer|sales|order|lead/i.test(text))return'客户与营销';
 if(/财务|核算|预算|发票|结算|finance|invoice|ledger|budget/i.test(text))return'财务与核算';
 return OTHER_DOMAIN;
};
const statusLabel=(status?:string)=>status==='published'?'已发布':status==='draft'?'草稿':'未保存';
const domainTone=(domain:string)=>DOMAIN_DEFS.find(item=>item.name===domain)?.tone??'other';

type CatalogSummary={
 row:TypeDirectoryRow;name:string;domain:string;description:string;version:string;status?:string;
 objectCount:number;relationCount:number;interfaceCount:number;actionCount:number;objects:string[];
 loaded:boolean;failed?:boolean;
};
type CatalogDetails=Record<string,CatalogSummary>;

function fallbackSummary(row:TypeDirectoryRow,failed=false):CatalogSummary{
 const name=row.objectTypeName||row.modelId;
 const version=row.draftVersion??row.version;
 return {row,name,domain:guessDomain(name,row.modelId),description:'',version,status:row.draftVersion?'draft':row.status,objectCount:0,relationCount:0,interfaceCount:0,actionCount:0,objects:[],loaded:false,failed};
}
function summaryFromModel(row:TypeDirectoryRow,model:OntologyModel):CatalogSummary{
 const meta=metaOf(model);
 const name=typeof meta.name==='string'&&meta.name.trim()?meta.name.trim():(row.objectTypeName||model.working.objects[0]?.name||row.modelId);
 const domain=typeof meta.domain==='string'&&meta.domain.trim()?meta.domain.trim():guessDomain(name,row.modelId);
 return {row,name,domain,description:typeof meta.description==='string'?meta.description:'',version:row.draftVersion??row.version,status:row.draftVersion?'draft':row.status,objectCount:model.working.objects.length,relationCount:relationsOfModel(model).length,interfaceCount:interfacesOfModel(model).length,actionCount:actionsOfModel(model).length,objects:model.working.objects.map(o=>o.name||o.id),loaded:true};
}

/** Small dependency-free structure graph used in the ontology overview. */
function StructureGraph({objects,relations,onSelect}:{objects:OntologyObject[];relations:RelationDef[];onSelect:(id:string)=>void}){
 const W=620,H=360,cx=W/2,cy=H/2;
 const positions=useMemo(()=>{
  const map=new Map<string,{x:number;y:number}>();
  if(objects.length===1){map.set(objects[0].id,{x:cx,y:cy});return map;}
  const radius=objects.length<=4?118:objects.length<=6?142:158;
  objects.forEach((object,index)=>{const angle=-Math.PI/2+(Math.PI*2*index)/objects.length;map.set(object.id,{x:cx+Math.cos(angle)*radius*1.35,y:cy+Math.sin(angle)*radius});});
  return map;
 },[objects]);
 const externalCount=relations.length-relations.filter(relation=>positions.has(String(relation.from))&&positions.has(String(relation.to))).length;
 return <div className="ols-graph" data-ols="structure-graph">
  <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="本体对象关系图">
   <defs><marker id="ols-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="currentColor"/></marker></defs>
   {relations.map(relation=>{const from=positions.get(String(relation.from)),to=positions.get(String(relation.to));if(!from||!to)return null;const self=String(relation.from)===String(relation.to);const mx=(from.x+to.x)/2,my=(from.y+to.y)/2;const lx=self?from.x:mx,ly=self?from.y-116:my-20;const label=String(relation.name||relation.id);const path=self?`M ${from.x+18} ${from.y-28} C ${from.x+70} ${from.y-100}, ${from.x-70} ${from.y-100}, ${from.x-18} ${from.y-28}`:`M ${from.x} ${from.y} L ${to.x} ${to.y}`;return <g key={String(relation.id)} className="ols-graph-edge"><path d={path} fill="none" markerEnd="url(#ols-arrow)"/><rect x={lx-30} y={ly} width="60" height="18" rx="9"/><text x={lx} y={ly+13} textAnchor="middle">{label.length>7?`${label.slice(0,7)}…`:label}</text></g>;})}
   {objects.map(object=>{const pos=positions.get(object.id);if(!pos)return null;const label=String(object.name||object.id);const width=Math.min(190,Math.max(112,label.length*15+34));return <g key={object.id} className="ols-graph-node" role="button" tabIndex={0} data-object-id={object.id} transform={`translate(${pos.x},${pos.y})`} onClick={()=>onSelect(object.id)} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();onSelect(object.id);}}}><rect x={-width/2} y={-27} width={width} height={54} rx={14}/><text y={-3} textAnchor="middle" className="ols-graph-node-name">{label.length>12?`${label.slice(0,12)}…`:label}</text><text y={15} textAnchor="middle" className="ols-graph-node-meta">{object.properties.length} 个属性</text></g>;})}
  </svg>
  {objects.length===0&&<div className="ols-empty-inline">还没有对象类型，添加后这里会出现结构图。</div>}
  {externalCount>0&&<p className="ols-graph-note" data-ols="graph-external-note">另有 {externalCount} 条关系指向本体外的对象类型，未在本图绘制。</p>}
 </div>;
}

type DialogState={kind:'ontology'}|{kind:'object'}|{kind:'interface'}|{kind:'relation'}|{kind:'action'}|{kind:'rule'}|{kind:'function'}|{kind:'semantic'}|{kind:'binding'}|{kind:'version'}|{kind:'activate';version:string;activeRevision:number}|null;
type ConfirmRequest={title:string;message:string;confirmLabel:string;danger?:boolean;onConfirm:()=>void};

/** Upper bound for version-history paging: 25 pages of 20 records = 500 version records per read. */
const VERSION_PAGE_LIMIT=25;
type VersionHistory={items:ModelDirectoryItem[];totalRecords:number;loadedRecords:number;autoHidden:number;pagesRead:number;totalPages:number;capped:boolean;truncated:boolean};
/**
 * Read the container's version history across every server page (bounded), then hide internal
 * `auto-*` copies. Those copies can fill whole pages, so filtering page 1 before walking the rest
 * used to hide real older versions. Any page failure rejects instead of returning a partial list.
 */
const loadVersionHistory=async(session:ModelWorkspaceSession,modelId:string,signal:AbortSignal):Promise<VersionHistory>=>{
 const collected:ModelDirectoryItem[]=[];const seen=new Set<string>();
 let declaredTotal=0;let totalPages=1;
 for(let page=1;page<=VERSION_PAGE_LIMIT;page+=1){
  let result:ModelDirectory;
  try{result=await session.loadModelVersions(modelId,page,signal);}
  catch(error){
   if(signal.aborted)throw error;
   const reason=error instanceof Error?error.message:'未知错误';
   throw new Error(`读取版本历史第 ${page} 页失败：${reason}`);
  }
  if(signal.aborted)throw Object.assign(new Error('版本历史读取已取消。'),{name:'AbortError'});
  if(page===1){
   const pages=Math.floor(Number(result.pagination?.totalPages));
   const total=Math.floor(Number(result.pagination?.total));
   totalPages=Number.isFinite(pages)&&pages>=1?pages:1;
   declaredTotal=Number.isFinite(total)&&total>=0?total:result.items.length;
  }
  for(const item of result.items){const key=`${item.version}@${item.revision}`;if(!seen.has(key)){seen.add(key);collected.push(item);}}
  if(page>=totalPages)break;
  if(result.items.length===0)throw new Error(`读取版本历史第 ${page} 页为空（服务端声明共 ${totalPages} 页），无法确认列表完整。`);
 }
 const visible=collected.filter(item=>!item.version.startsWith('auto-'));
 const capped=totalPages>VERSION_PAGE_LIMIT;
 const short=!capped&&declaredTotal>collected.length;
 return {items:visible,totalRecords:Math.max(declaredTotal,collected.length),loadedRecords:collected.length,autoHidden:collected.length-visible.length,pagesRead:Math.min(totalPages,VERSION_PAGE_LIMIT),totalPages,capped,truncated:capped||short};
};

export function OntologyLifecycleStudio({service,identityKey,canWrite=true,session:providedSession,onOpenRecognition}:{
 service:OntologyKernelService;identityKey?:string;canWrite?:boolean;session?:ModelWorkspaceSession;onOpenRecognition?:()=>void;
}){
 const ownedRef=useRef(false);
 const sessionRef=useRef<ModelWorkspaceSession|null>(null);
 if(!sessionRef.current){sessionRef.current=providedSession??new ModelWorkspaceSession(service);ownedRef.current=!providedSession;}
 const session=sessionRef.current;
 const [,force]=useReducer((value:number)=>value+1,0);
 useEffect(()=>session.subscribe(force),[session]);
 useEffect(()=>()=>{if(ownedRef.current)session.dispose();},[session]);
 void identityKey;
 const snapshot=session.snapshot;
 const editor=snapshot.editor;
 const [rows,setRows]=useState<TypeDirectoryRow[]>([]);
 const [details,setDetails]=useState<CatalogDetails>({});
 const [catalogBusy,setCatalogBusy]=useState(true);
 const [detailsProgress,setDetailsProgress]=useState({loaded:0,total:0});
 const [catalogError,setCatalogError]=useState('');
 const [detailsNotice,setDetailsNotice]=useState('');
 const [refreshTick,setRefreshTick]=useState(0);
 const [catalogQuery,setCatalogQuery]=useState('');
 const [expandedDomains,setExpandedDomains]=useState<Set<string>>(()=>new Set());
 const [domainLimits,setDomainLimits]=useState<Record<string,number>>({});
 const [resultLimit,setResultLimit]=useState(24);
 const [selectedDomain,setSelectedDomain]=useState<string|null>(null);
  const [treeOpen,setTreeOpen]=useState(false);
  const [expandedTree,setExpandedTree]=useState<Set<string>>(()=>new Set());
  const [collapsedTreeConcepts,setCollapsedTreeConcepts]=useState<Set<string>>(()=>new Set());
  const [treeLimits,setTreeLimits]=useState<Record<string,number>>({});
 const [activeId,setActiveId]=useState<string|null>(null);
 const [tab,setTab]=useState<TabId>('overview');
 const [selectedObjectId,setSelectedObjectId]=useState('');
 const [selectedInterfaceId,setSelectedInterfaceId]=useState('');
 const [dialog,setDialog]=useState<DialogState>(null);
 const [dialogError,setDialogError]=useState('');
 const [localError,setLocalError]=useState('');
 const [versions,setVersions]=useState<VersionHistory|null>(null);
 const [versionsBusy,setVersionsBusy]=useState(false);
 const [versionsError,setVersionsError]=useState('');
 const [confirm,setConfirm]=useState<ConfirmRequest|null>(null);
 const historyRef=useRef<{key:string;past:OntologyModel[];future:OntologyModel[]}>({key:'',past:[],future:[]});
 const [,bumpHistory]=useReducer((value:number)=>value+1,0);
 const refreshCatalog=useCallback(()=>setRefreshTick(value=>value+1),[]);

 // Directory: one row per ontology container. Active definitions arrive in one pinned overview read;
 // only drafts or mismatched rows fall back to individual reads. A failed summary stays unavailable
 // instead of being rendered as a real ontology with zero objects.
 useEffect(()=>{
  // The catalog is hidden while a workspace is open. Save/publish/activate still bump refreshTick so
  // the catalog is fresh when the user returns, but refreshing that hidden tree must not spend the
  // shared kernel request budget on a full directory walk for every edit.
  if(activeId)return;
  let alive=true;const abort=new AbortController();
  setCatalogBusy(true);setCatalogError('');setDetails({});setDetailsProgress({loaded:0,total:0});setDetailsNotice('');
  (async()=>{
   try{
    const listing=await loadTypeDirectory(service,{signal:abort.signal});
    if(!alive)return;setRows(listing.rows);setCatalogBusy(false);
    const targets=listing.rows.slice(0,600);
    if(!targets.length)return;
    setDetailsProgress({loaded:0,total:targets.length});
    let accumulated:CatalogDetails={};
    if(service.activeModelOverview){
     let overview:ActiveModelOverview;
     try{overview=await service.activeModelOverview(abort.signal);}
     catch(error){
      if(!alive||abort.signal.aborted)return;
      setDetails(Object.fromEntries(targets.map(row=>[row.modelId,fallbackSummary(row,true)])));
      setDetailsProgress({loaded:0,total:0});
      setDetailsNotice((error as {status?:unknown}).status===429?'对象结构读取较频繁，请稍后点击“重试”重新读取。':'对象结构与说明暂时没有读取到，请点击“重试”重新读取。');
      return;
     }
     if(!alive)return;
     const activeById=new Map(overview.models.map(item=>[item.model.modelId,item]));
     const remaining:TypeDirectoryRow[]=[];
     for(const row of targets){
      const item=activeById.get(row.modelId);
      if(item&&item.model.version===row.version&&!row.draftVersion)accumulated[row.modelId]=summaryFromModel(row,workbenchModelFromDefinition(item.definition));
      else remaining.push(row);
     }
     setDetails({...accumulated});
     setDetailsProgress({loaded:Object.keys(accumulated).length,total:targets.length});
     for(let index=0;index<remaining.length;index++){
      const row=remaining[index];
      if(!alive||abort.signal.aborted)return;
      try{
       const record=await service.model(row.modelId,row.draftVersion??row.version,undefined,abort.signal);
       accumulated[row.modelId]=record?summaryFromModel(row,workbenchModelFromDefinition(record.definition)):fallbackSummary(row,true);
      }catch(error){
       if(abort.signal.aborted)return;
       accumulated[row.modelId]=fallbackSummary(row,true);
       if((error as {status?:unknown}).status===429){
        // The session budget is shared by every read. Mark this row and the rest unavailable now
        // instead of sending a burst of doomed follow-up reads; one explicit retry re-reads them.
        const unavailable=remaining.length-index;
        for(const rest of remaining.slice(index+1))accumulated[rest.modelId]=fallbackSummary(rest,true);
        if(!alive)return;
        setDetails({...accumulated});
        setDetailsProgress({loaded:targets.length,total:targets.length});
        setDetailsNotice(`对象结构读取较频繁，还有 ${unavailable} 个本体的摘要尚未读取；请稍后点击“重试”继续读取。`);
        return;
       }
      }
      if(!alive)return;
      setDetails({...accumulated});
      setDetailsProgress({loaded:Object.keys(accumulated).length,total:targets.length});
     }
     const failedCount=Object.values(accumulated).filter(item=>item.failed).length;
     if(failedCount>0)setDetailsNotice(`有 ${failedCount} 个本体的对象结构暂时没有读取到，可点击“重试”重新读取。`);
     return;
    }
    // Legacy services without the overview method stay usable, but stop at the first rate limit.
    const batchSize=8;let stopped=false;
    for(let start=0;start<targets.length&&!stopped;start+=batchSize){
     const batch=targets.slice(start,start+batchSize);let limited=false;
     const entries=await Promise.all(batch.map(async row=>{
      try{
       const record=await service.model(row.modelId,row.draftVersion??row.version,undefined,abort.signal);
       if(!record)return [row.modelId,fallbackSummary(row,true)] as const;
       return [row.modelId,summaryFromModel(row,workbenchModelFromDefinition(record.definition))] as const;
      }catch(error){
       if((error as {status?:unknown}).status===429)limited=true;
       return [row.modelId,fallbackSummary(row,true)] as const;
      }
     }));
     if(!alive)return;
     accumulated={...accumulated,...Object.fromEntries(entries)};
     if(limited){
      for(const row of targets.slice(start+batchSize))accumulated[row.modelId]=fallbackSummary(row,true);
      stopped=true;
     }
     setDetails({...accumulated});
     setDetailsProgress({loaded:Math.min(start+batchSize,targets.length),total:targets.length});
    }
    const failedCount=Object.values(accumulated).filter(item=>item.failed).length;
    if(failedCount>0)setDetailsNotice(stopped?`对象结构读取较频繁，还有 ${failedCount} 个尚未读取；稍后点击“重试”继续读取。`:`有 ${failedCount} 个本体的对象结构暂时没有读取到，可点击“重试”重新读取。`);
   }catch(error){if(alive&&!abort.signal.aborted){setCatalogError(error instanceof Error?error.message:'无法读取本体目录。');setCatalogBusy(false);}}
   finally{if(alive)setCatalogBusy(false);}
  })();
  return()=>{alive=false;abort.abort();};
 },[service,refreshTick,activeId]);

 useEffect(()=>{setResultLimit(24);},[catalogQuery]);
 const summaries=useMemo(()=>rows.map(row=>details[row.modelId]??fallbackSummary(row)),[rows,details]);
 const grouped=useMemo(()=>{
  const groups=new Map<string,CatalogSummary[]>();
  for(const summary of summaries){const list=groups.get(summary.domain)??[];list.push(summary);groups.set(summary.domain,list);}
  const order=[...DOMAIN_DEFS.map(domain=>domain.name),...groups.keys()];
  return [...new Set(order)].filter(name=>groups.has(name)).map(name=>({name,items:groups.get(name)!}));
 },[summaries]);
 const normalizedQuery=catalogQuery.trim().toLowerCase();
 const searchResults=useMemo(()=>{
  if(!normalizedQuery)return[] as CatalogSummary[];
  return summaries.filter(summary=>[summary.name,summary.row.modelId,summary.row.objectTypeName??'',summary.description,summary.domain].some(value=>value.toLowerCase().includes(normalizedQuery)));
 },[summaries,normalizedQuery]);
 const loadedDetails=Object.keys(details).length;
 const toggleDomain=(name:string)=>setExpandedDomains(previous=>{const next=new Set(previous);if(next.has(name))next.delete(name);else next.add(name);return next;});
 const showMore=(name:string)=>setDomainLimits(previous=>({...previous,[name]:(previous[name]??12)+12}));

 const activeRow=activeId?rows.find(row=>row.modelId===activeId):undefined;
 const editorMatches=!!editor&&!!activeId&&editor.key.modelId===activeId;
 const model=editorMatches?editor.model:undefined;
 const meta=model?metaOf(model):{};
 const modelName=typeof meta.name==='string'&&meta.name.trim()?meta.name.trim():(editor?.model.working.objects[0]?.name||activeRow?.objectTypeName||activeId||'');
 const domain=typeof meta.domain==='string'&&meta.domain.trim()?meta.domain.trim():guessDomain(modelName,activeId??'');
 const interfaces=model?interfacesOfModel(model):[];
 const actions=model?actionsOfModel(model):[];
 const relations=model?relationsOfModel(model):[];
 const objects=model?model.working.objects:[];
 const rules=model?allRulesOfModel(model):[];
 const ruleCounts=model?RULE_KINDS.map(kind=>rulesOfModel(model,kind).length):[0,0,0];
 const functions=model?functionsOfModel(model):[];
 const semantics=model?semanticsOfModel(model):[];
 const bindings=model?bindingsOfModel(model):[];
 const ruleLabels=model?[...RULE_KINDS.flatMap(kind=>rulesOfModel(model,kind).map(rule=>ruleName(rule))),...functions.map(fn=>functionName(fn))]:[];
 const semanticLabels=model?semantics.map(item=>semanticView(item).name):[];
 const bindingLabels=model?bindings.map(item=>bindingName(item)):[];
 const selectedObject=objects.find(object=>object.id===selectedObjectId)??objects[0];
 const selectedInterface=interfaces.find(item=>item.id===selectedInterfaceId)??interfaces[0];
 const dirty=session.dirty;
 const writable=canWrite&&!session.readonly;
 const busy=!!snapshot.busy||!!snapshot.pending;
 const savedStatus=editor?.saved?.status;
 const loadedSummaries=summaries.filter(summary=>summary.loaded);
 const loadedCount=loadedSummaries.length;
 const statsReady=summaries.length>0&&loadedSummaries.length===summaries.length;
 const totalObjects=loadedSummaries.reduce((sum,summary)=>sum+summary.objectCount,0);
 const totalRelations=loadedSummaries.reduce((sum,summary)=>sum+summary.relationCount,0);
 const totalActions=loadedSummaries.reduce((sum,summary)=>sum+summary.actionCount,0);
 const selectedGroup=selectedDomain?grouped.find(group=>group.name===selectedDomain):undefined;
 const selectedMeta=selectedDomain?DOMAIN_DEFS.find(item=>item.name===selectedDomain):undefined;
 const activeVersion=versions?.items.find(item=>item.active);
 const exportState=model?definitionExportState(dirty,savedStatus):undefined;
 const overviewEmpty=!!model&&objects.length===0&&interfaces.length===0&&relations.length===0&&actions.length===0&&rules.length===0&&functions.length===0&&semantics.length===0&&bindings.length===0;
 const openOverviewTarget=(key:OverviewDemoStatsKey)=>setTab(key);

 useEffect(()=>{if(selectedObjectId&&objects.some(object=>object.id===selectedObjectId))return;setSelectedObjectId(objects[0]?.id??'');},[objects,selectedObjectId]);
 useEffect(()=>{if(selectedInterfaceId&&interfaces.some(item=>item.id===selectedInterfaceId))return;setSelectedInterfaceId(interfaces[0]?.id??'');},[interfaces,selectedInterfaceId]);

 // Version history is read only when its tab is visible, and always scoped to the current container.
 // Read every server page (bounded) before hiding internal `auto-*` copies, so those copies cannot
 // push real older versions out of view; a failed page is reported instead of a partial history.
 useEffect(()=>{
  if(tab!=='versions'||!activeId||!editorMatches)return;
  let alive=true;const abort=new AbortController();
  setVersionsBusy(true);setVersionsError('');setVersions(null);
  loadVersionHistory(session,activeId,abort.signal).then(history=>{if(alive)setVersions(history);}).catch(error=>{
   if(!alive||abort.signal.aborted)return;
   setVersionsError(error instanceof Error?error.message:'无法读取版本历史。');
  }).finally(()=>{if(alive)setVersionsBusy(false);});
  return()=>{alive=false;abort.abort();};
 },[tab,activeId,editorMatches,session,refreshTick,savedStatus,editor?.saved?.revision,editor?.key.version]);

 const clearMessages=()=>{setLocalError('');};
 const exportDefinition=()=>{
  clearMessages();
  if(!editorMatches||!editor||!model)return;
  const state=definitionExportState(dirty,savedStatus);
  const json=ontologyDefinitionExportJson(editor.model,{modelId:editor.key.modelId,version:editor.key.version,state});
  const filename=ontologyDefinitionFilename(editor.key.modelId,editor.key.version??'',state.kind);
  if(typeof document==='undefined'||typeof URL==='undefined'||typeof URL.createObjectURL!=='function'||typeof Blob==='undefined'){
   setLocalError('当前环境不支持浏览器文件下载，无法导出定义。');
   return;
  }
  let url='';
  let anchor:HTMLAnchorElement|undefined;
  try{
   const blob=new Blob([json],{type:'application/json;charset=utf-8'});
   url=URL.createObjectURL(blob);
   anchor=document.createElement('a');
   anchor.href=url;anchor.download=filename;anchor.style.display='none';
   document.body.appendChild(anchor);
   anchor.click();
  }catch{
   setLocalError('导出定义失败，请重试。');
  }finally{
   anchor?.remove();
   // Give the browser's download manager a turn to take ownership of the blob before releasing it.
   if(url){const objectUrl=url;setTimeout(()=>URL.revokeObjectURL(objectUrl),1000);}
  }
 };
 const historyKey=editor?`${editor.key.modelId}@${editor.key.version}`:'';
 const currentHistory=historyRef.current.key===historyKey?historyRef.current:null;
 const canUndo=!!currentHistory&&currentHistory.past.length>0;
 const canRedo=!!currentHistory&&currentHistory.future.length>0;
 const resetHistory=()=>{historyRef.current={key:'',past:[],future:[]};bumpHistory();};
 const mutate=(fn:(draft:OntologyModel)=>void):boolean=>{
  clearMessages();
  if(!canWrite){setLocalError('当前账号只有查看权限，不能修改本体。');return false;}
  if(session.readonly||snapshot.pending){setLocalError(session.snapshot.notice||'当前本体为只读状态，不能修改。');return false;}
  if(!editorMatches){setLocalError('本体尚未加载完成，请稍后再试。');return false;}
  const before=cloneModel(editor!.model);
  const key=historyKey;
  session.editModel(draft=>{fn(draft);return draft;});
  const after=session.snapshot.editor?.model;
  if(key&&after&&JSON.stringify(before)!==JSON.stringify(after)){
   const history=historyRef.current.key===key?historyRef.current:{key,past:[],future:[]};
   historyRef.current={key,past:[...history.past.slice(-49),before],future:[]};
   bumpHistory();
  }
  return true;
 };
 const undo=()=>{
  clearMessages();
  if(!writable||busy||!editorMatches||!editor||!currentHistory||currentHistory.past.length===0)return;
  const previous=currentHistory.past[currentHistory.past.length-1];
  const current=cloneModel(editor.model);
  session.editModel(()=>cloneModel(previous));
  historyRef.current={key:historyKey,past:currentHistory.past.slice(0,-1),future:[current,...currentHistory.future].slice(0,50)};
  bumpHistory();
 };
 const redo=()=>{
  clearMessages();
  if(!writable||busy||!editorMatches||!editor||!currentHistory||currentHistory.future.length===0)return;
  const next=currentHistory.future[0];
  const current=cloneModel(editor.model);
  session.editModel(()=>cloneModel(next));
  historyRef.current={key:historyKey,past:[...currentHistory.past,current].slice(-50),future:currentHistory.future.slice(1)};
  bumpHistory();
 };
 const requestConfirm=(request:ConfirmRequest)=>setConfirm(request);
 const confirmDiscard=()=>{
  if(!dirty)return;
  requestConfirm({title:'放弃未保存修改',message:'放弃后，当前草稿中尚未保存的修改将全部丢失；服务器上已保存的草稿保持不变。',confirmLabel:'确认放弃修改',danger:true,onConfirm:discard});
 };

 const openRow=async(row:TypeDirectoryRow)=>{
  clearMessages();
  if(dirty&&activeId&&activeId!==row.modelId){setLocalError('当前有未保存修改。请先保存草稿，或放弃修改后再切换本体。');return;}
  resetHistory();setSelectedDomain(null);setTreeOpen(false);setActiveId(row.modelId);setTab('overview');setVersions(null);
  const key=row.draftVersion?{modelId:row.modelId,version:row.draftVersion}:{modelId:row.modelId,version:row.version};
  // A catalog row is a live entry point: open the latest revision of its version so a draft stays
  // editable and saves against the revision that was actually read. Only the version-history view
  // below pins an immutable revision for read-only inspection.
  await session.open(key);
 };
 const backToCatalog=()=>{
  clearMessages();
  if(dirty){setLocalError('当前有未保存修改。请先保存草稿，或点击“放弃修改”后再返回目录。');return;}
  resetHistory();session.closeEditor();setActiveId(null);setSelectedDomain(null);setTab('overview');setVersions(null);setTreeOpen(false);
 };
 const openOverview=()=>{
  clearMessages();
  if(dirty&&activeId){setLocalError('当前有未保存修改。请先保存草稿，或点击“放弃修改”后再返回目录。');return;}
  if(activeId){resetHistory();session.closeEditor();setActiveId(null);setTab('overview');setVersions(null);}
  setSelectedDomain(null);setTreeOpen(false);
 };
  const openDomain=(name:string)=>{
  clearMessages();
  if(dirty&&activeId){setLocalError('当前有未保存修改。请先保存草稿，或点击“放弃修改”后再切换领域。');return;}
  if(activeId){resetHistory();session.closeEditor();setActiveId(null);setTab('overview');setVersions(null);}
  setSelectedDomain(name);setExpandedTree(previous=>new Set(previous).add(name));setTreeOpen(false);
  };
  const toggleTreeDomain=(name:string)=>setExpandedTree(previous=>{const next=new Set(previous);if(next.has(name))next.delete(name);else next.add(name);return next;});
  const toggleTreeConcept=(modelId:string)=>setCollapsedTreeConcepts(previous=>{const next=new Set(previous);if(next.has(modelId))next.delete(modelId);else next.add(modelId);return next;});
 const discard=()=>{clearMessages();setConfirm(null);if(session.discardChanges()){resetHistory();if(!session.snapshot.editor){setActiveId(null);setTab('overview');}}};
 const save=async()=>{clearMessages();const ok=await session.save();if(ok){resetHistory();refreshCatalog();}};
 const check=async()=>{clearMessages();await session.check();};
 const publish=async()=>{clearMessages();const ok=await session.publish();if(ok){resetHistory();refreshCatalog();}};
 const reconcile=async()=>{clearMessages();if(snapshot.pending?.phase==='unknown')await session.reconcile();else if(snapshot.pending?.phase==='committed')await session.readCommitted();};
 const openVersion=async(version:string,revision:number)=>{
  clearMessages();
  if(dirty){setLocalError('当前有未保存修改。请先保存或放弃修改，再查看其它版本。');return;}
  resetHistory();await session.open({modelId:activeId!,version},revision);setTab('overview');refreshCatalog();
 };
 const submitActivation=async(version:string,activeRevision:number)=>{
  setDialogError('');
  if(!canWrite){setDialogError('当前账号只有查看权限，不能切换生效版本。');return;}
  const ok=await session.activateVersion(version,activeRevision);
  if(!ok){setDialogError(session.snapshot.error||session.snapshot.notice||'切换生效版本失败，请重试。');return;}
  setDialog(null);setTab('versions');refreshCatalog();
 };

 // ---- mutations used by the editor panels ----
 const addObjectType=(name:string,id:string,key:string,description:string):string|undefined=>{
  const cleanName=name.trim();if(!cleanName)return'请填写对象类型名称。';if(cleanName.length>120)return'对象类型名称最长 120 字。';
  if(objects.some(object=>object.name.trim().toLowerCase()===cleanName.toLowerCase()))return'已存在同名对象类型。';
  const cleanId=id.trim()||shortUid('obj');if(!typeIdentifier(cleanId))return'对象标识须为 1–128 个 ASCII 字符，不能包含空格、% 或路径符号。';
  if(objects.some(object=>object.id===cleanId))return'对象类型标识已存在，请更换。';
  const cleanKey=key.trim()?asciiKey(key,'object_type'):asciiKey(cleanName,`object_type_${objects.length+1}`);
  if(objects.some(object=>object.key===cleanKey))return'对象类型 key 已存在，请更换。';
  if(!mutate(draft=>{draft.working.objects.push({id:cleanId,name:cleanName,key:cleanKey,parentId:'',description:description.trim(),identifier:'',lifecycle:['active','inactive'],semanticRefs:[],properties:[]});}))return session.snapshot.error||'无法添加对象类型。';
  setSelectedObjectId(cleanId);setTab('objects');return undefined;
 };
 const updateObject=(id:string,patch:Partial<OntologyObject>)=>mutate(draft=>{const object=draft.working.objects.find(item=>item.id===id);if(object)Object.assign(object,patch);});
 const deleteObject=(id:string)=>{
  const impacts=definitionDependencies(editor!.model,'objects',id);
  const extra=[...functionsOfModel(editor!.model).filter(fn=>fn.objectId===id).map(fn=>String(fn.name??fn.id)),...semanticsOfModel(editor!.model).filter(item=>semanticView(item).ownerObjectId===id).map(item=>semanticView(item).name)];
  const names=[...impacts.map(item=>item.name||item.id),...extra];
  if(names.length){setLocalError(`无法删除：仍被 ${names.slice(0,3).join('、')} 引用，请先解除关系或删除引用项。`);return;}
  const name=objects.find(item=>item.id===id)?.name||id;
  requestConfirm({title:'删除对象类型',message:`确定删除对象类型「${name}」吗？其下所有属性定义将一并移除，保存前可撤销。`,confirmLabel:'确认删除',danger:true,onConfirm:()=>{if(mutate(draft=>{draft.working.objects=draft.working.objects.filter(object=>object.id!==id);}))setSelectedObjectId('');}});
 };
 const addProperty=(objectId:string,fields:PreparedProperty):string|undefined=>{
  const object=objects.find(item=>item.id===objectId);if(!object)return'对象类型不存在。';
  const issue=validateProperty(fields,{siblings:object.properties.map(normalizeProperty),objects,allowPrimaryKey:true});if(issue)return issue;
  const prepared=storePreparedProperty({id:uid('property'),origin:'source'},fields);
  if(!mutate(draft=>{const target=draft.working.objects.find(item=>item.id===objectId);if(!target)return;target.properties.push(prepared);}))return session.snapshot.error||'无法添加属性。';
  return undefined;
 };
 const updateProperty=(objectId:string,propertyId:string,fields:PreparedProperty):string|undefined=>{
  const object=objects.find(item=>item.id===objectId);const raw=object?.properties.find(item=>item.id===propertyId);if(!object||!raw)return'属性不存在。';
  if(raw.origin.startsWith('interface:'))return'接口继承属性请在接口中修改约定。';
  const siblings=object.properties.filter(item=>item.id!==propertyId).map(normalizeProperty);
  const issue=validateProperty(fields,{siblings,objects,selfId:propertyId,allowPrimaryKey:true});if(issue)return issue;
  const prepared=storePreparedProperty(raw,fields);
  if(!mutate(draft=>{const target=draft.working.objects.find(item=>item.id===objectId);const index=target?.properties.findIndex(item=>item.id===propertyId)??-1;if(!target||index<0)return;target.properties[index]=prepared;}))return session.snapshot.error||'无法保存属性。';
  return undefined;
 };
 const removeProperty=(objectId:string,propertyId:string)=>{
  const object=objects.find(item=>item.id===objectId);const property=object?.properties.find(item=>item.id===propertyId);if(!property)return;
  if(property.origin.startsWith('interface:')){setLocalError('该属性由接口约定继承，请在右侧取消实现对应接口后再移除。');return;}
  const used=actions.some(action=>action.objectId===objectId&&Array.isArray(action.parameters)&&action.parameters.some(parameter=>parameter&&typeof parameter==='object'&&(parameter as {propertyId?:string}).propertyId===propertyId));
  if(used){setLocalError('该属性仍被动作参数引用，请先调整动作。');return;}
  const dependents:string[]=[];
  for(const kind of RULE_KINDS)for(const rule of rulesOfModel(editor!.model,kind)){
   if(rule.objectId!==objectId)continue;
   const refs=[rule.propertyId,...(Array.isArray(rule.propertyIds)?rule.propertyIds:[]),...(Array.isArray(rule.keys)?rule.keys:[])];
   if(refs.includes(propertyId))dependents.push(ruleName(rule));
  }
  for(const binding of bindingsOfModel(editor!.model)){
   if(binding.objectId!==objectId)continue;
   if(Array.isArray(binding.mappings)&&binding.mappings.some(mapping=>!!mapping&&typeof mapping==='object'&&(mapping as {propertyId?:string}).propertyId===propertyId))dependents.push(bindingName(binding));
  }
  for(const item of semanticsOfModel(editor!.model)){
   const view=semanticView(item);if(view.ownerObjectId===objectId&&view.linkedProperties.includes(propertyId))dependents.push(view.name);
  }
  if(dependents.length){setLocalError(`该属性仍被 ${dependents.slice(0,3).join('、')} 引用，请先解除引用。`);return;}
  requestConfirm({title:'移除属性',message:`确定从对象类型「${object?.name||objectId}」移除属性「${property.name||propertyId}」吗？它的类型、主键与约束定义会一并移除，保存前可撤销。`,confirmLabel:'确认移除',danger:true,onConfirm:()=>{mutate(draft=>{const target=draft.working.objects.find(item=>item.id===objectId);if(target)target.properties=target.properties.filter(item=>item.id!==propertyId);});}});
 };
 const applyToggleInterface=(objectId:string,interfaceId:string,on:boolean)=>{
  mutate(draft=>{
   const target=draft.working.objects.find(item=>item.id===objectId);if(!target)return;
   const current=implementedBy(target);
   const iface=interfacesOfModel(draft).find(item=>item.id===interfaceId);if(!iface)return;
   if(on){
    if(!current.includes(interfaceId))target.implements=[...current,interfaceId];
    for(const property of iface.properties){if(target.properties.some(prop=>prop.name===property.name||(prop.key===property.key&&prop.origin===`interface:${interfaceId}`)))continue;const key=uniqueKey(property.key,target.properties.map(prop=>prop.key));const prepared=storePreparedProperty({id:uid('property'),origin:`interface:${interfaceId}`},clonePrepared(property));target.properties.push({...prepared,key});}
   }else{
    target.implements=current.filter(id=>id!==interfaceId);
    target.properties=target.properties.filter(property=>property.origin!==`interface:${interfaceId}`);
   }
  });
 };
 const toggleInterface=(objectId:string,interfaceId:string,on:boolean)=>{
  const iface=interfaces.find(item=>item.id===interfaceId);if(!iface)return;
  const object=objects.find(item=>item.id===objectId);
  if(!on&&object&&implementedBy(object).includes(interfaceId)){
   const inherited=object.properties.filter(property=>property.origin===`interface:${interfaceId}`).length;
   requestConfirm({title:'取消实现接口',message:`取消实现接口「${iface.name}」将从对象「${object.name||objectId}」移除 ${inherited} 项继承属性约定，保存前可撤销。`,confirmLabel:'确认取消实现',danger:true,onConfirm:()=>applyToggleInterface(objectId,interfaceId,false)});return;
  }
  applyToggleInterface(objectId,interfaceId,on);
 };
 const addInterface=(name:string,description:string):string|undefined=>{
  const cleanName=name.trim();if(!cleanName)return'请填写接口名称。';if(interfaces.some(item=>item.name===cleanName))return'已存在同名接口。';
  const id=shortUid('iface');
  if(!mutate(draft=>{const list=interfacesOfModel(draft);list.push({id,name:cleanName,description:description.trim(),properties:[]});draft.working.interfaces=list;}))return session.snapshot.error||'无法添加接口。';
  setSelectedInterfaceId(id);setTab('interfaces');return undefined;
 };
 const updateInterface=(id:string,patch:Partial<InterfaceDef>)=>mutate(draft=>{const list=interfacesOfModel(draft);const index=list.findIndex(item=>item.id===id);if(index>=0)list[index]={...list[index],...patch};});
 const deleteInterface=(id:string)=>{
  const users=objects.filter(object=>implementedBy(object).includes(id));
  if(users.length){setLocalError(`无法删除：${users.slice(0,3).map(item=>item.name).join('、')} 正在实现该接口，请先解除实现。`);return;}
  const name=interfaces.find(item=>item.id===id)?.name||id;
  requestConfirm({title:'删除接口',message:`确定删除接口「${name}」及其属性约定吗？保存前可撤销。`,confirmLabel:'确认删除',danger:true,onConfirm:()=>{if(mutate(draft=>{draft.working.interfaces=interfacesOfModel(draft).filter(item=>item.id!==id);}))setSelectedInterfaceId('');}});
 };
 const addInterfaceProperty=(interfaceId:string,fields:PreparedProperty):string|undefined=>{
  const iface=interfaces.find(item=>item.id===interfaceId);if(!iface)return'接口不存在。';
  const issue=validateProperty(fields,{siblings:iface.properties.map(normalizeProperty),objects,allowPrimaryKey:false});if(issue)return issue;
  const prepared=clonePrepared(fields);
  if(!mutate(draft=>{const list=interfacesOfModel(draft);const target=list.find(item=>item.id===interfaceId);if(!target)return;target.properties.push({...clonePrepared(prepared),id:uid('interface-property'),origin:'interface'});for(const object of draft.working.objects){if(!implementedBy(object).includes(interfaceId))continue;if(object.properties.some(existing=>existing.name===prepared.name||(existing.key===prepared.key&&existing.origin===`interface:${interfaceId}`)))continue;const objectKey=uniqueKey(prepared.key,object.properties.map(existing=>existing.key));object.properties.push({...clonePrepared(prepared),id:uid('property'),key:objectKey,origin:`interface:${interfaceId}`});}}))return session.snapshot.error||'无法添加接口属性。';
  return undefined;
 };
 const updateInterfaceProperty=(interfaceId:string,propertyId:string,fields:PreparedProperty):string|undefined=>{
  const iface=interfaces.find(item=>item.id===interfaceId);const oldRaw=iface?.properties.find(item=>item.id===propertyId);if(!iface||!oldRaw)return'接口属性不存在。';
  const old=normalizeProperty(oldRaw);
  const siblings=iface.properties.filter(item=>item.id!==propertyId).map(normalizeProperty);
  const issue=validateProperty(fields,{siblings,objects,selfId:propertyId,allowPrimaryKey:false});if(issue)return issue;
  const prepared=clonePrepared(fields);
  if(!mutate(draft=>{
   const target=interfacesOfModel(draft).find(item=>item.id===interfaceId);const index=target?.properties.findIndex(item=>item.id===propertyId)??-1;if(!target||index<0)return;
   target.properties[index]={...clonePrepared(prepared),id:oldRaw.id,origin:oldRaw.origin};
   for(const object of draft.working.objects){
    if(!implementedBy(object).includes(interfaceId))continue;
    const copyIndex=object.properties.findIndex(property=>property.origin===`interface:${interfaceId}`&&(property.name===old.name||property.key===old.key));
    if(copyIndex<0)continue;
    const copy=object.properties[copyIndex];
    let nextKey=prepared.key;
    if(copy.key!==old.key)nextKey=copy.key;
    else if(nextKey!==old.key&&object.properties.some(property=>property.id!==copy.id&&property.key===nextKey))nextKey=old.key;
    object.properties[copyIndex]={...clonePrepared(prepared),id:copy.id,key:nextKey,origin:copy.origin};
   }
  }))return session.snapshot.error||'无法保存接口属性。';
  return undefined;
 };
 const removeInterfaceProperty=(interfaceId:string,propertyId:string)=>{
  const iface=interfaces.find(item=>item.id===interfaceId);const property=iface?.properties.find(item=>item.id===propertyId);if(!property)return;
  const normalized=normalizeProperty(property);
  requestConfirm({title:'移除接口约定',message:`确定从接口「${iface?.name||interfaceId}」移除属性约定「${property.name||propertyId}」吗？实现该接口的对象上对应继承属性也会一并移除，保存前可撤销。`,confirmLabel:'确认移除',danger:true,onConfirm:()=>{mutate(draft=>{const list=interfacesOfModel(draft);const target=list.find(item=>item.id===interfaceId);if(!target)return;target.properties=target.properties.filter(item=>item.id!==propertyId);for(const object of draft.working.objects){if(!implementedBy(object).includes(interfaceId))continue;object.properties=object.properties.filter(existing=>!(existing.origin===`interface:${interfaceId}`&&(existing.key===normalized.key||existing.name===normalized.name)));}});}});
 };
 const addRelation=(name:string,from:string,to:string,cardinality:string,description:string):string|undefined=>{
  const cleanName=name.trim();if(!cleanName)return'请填写关系名称。';if(!objects.some(object=>object.id===from)||!objects.some(object=>object.id===to))return'关系的起点和终点必须是当前本体中已有的对象类型。';
  const id=shortUid('rel');
  if(!mutate(draft=>{const list=relationsOfModel(draft);const key=uniqueKey(asciiKey(cleanName,`relation_${list.length+1}`),list.map(item=>String(item.key??'')));list.push({id,key,name:cleanName,from,to,direction:'forward',cardinality,description:description.trim()});draft.working.relations=list;}))return session.snapshot.error||'无法添加关系。';
  setTab('relations');return undefined;
 };
 const applyRelationUpdate=(id:string,patch:Record<string,unknown>)=>mutate(draft=>{const list=relationsOfModel(draft);const index=list.findIndex(item=>item.id===id);if(index<0)return;const next={...list[index],...patch};if('from'in patch||'to'in patch||'cardinality'in patch)delete next.roleContract;list[index]=next;});
 const updateRelation=(id:string,patch:Record<string,unknown>)=>{
  clearMessages();const relation=relations.find(item=>item.id===id);if(!relation)return;
  const changed=['from','to','cardinality'].some(key=>key in patch&&patch[key]!==(key==='cardinality'?(relation[key]??'n:n'):relation[key]));
  if(changed){
   requestConfirm({title:'修改关系契约',message:`修改关系「${String(relation.name??id)}」的${'from'in patch||'to'in patch?'起点/终点':'基数'}会${hasStoredRoleContract(relation)?'使已有角色契约失效，并':'按新的端点与基数'}重配默认角色基数与目标对象。保存前可撤销。`,confirmLabel:'确认修改并重配角色',danger:true,onConfirm:()=>applyRelationUpdate(id,patch)});return;
  }
  applyRelationUpdate(id,patch);
 };
 const updateRelationRoles=(id:string,roles:ModelingRole[]):string|undefined=>{
  const relation=relations.find(item=>item.id===id);if(!relation)return'关系类型不存在。';
  const normalized=roles.map(role=>({...role,name:role.name.trim(),objectTypeIds:[...new Set(role.objectTypeIds)]}));
  const issue=validateRoles(normalized,objects);if(issue)return issue;
  const contract=roleContractFor(relation,normalized);
  if(!mutate(draft=>{const list=relationsOfModel(draft);const index=list.findIndex(item=>item.id===id);if(index>=0)list[index]={...list[index],roleContract:JSON.parse(JSON.stringify(contract))};}))return session.snapshot.error||'无法保存角色契约。';
  return undefined;
 };
 const addRelationProperty=(relationId:string,fields:PreparedProperty):string|undefined=>{
  const relation=relations.find(item=>item.id===relationId);if(!relation)return'关系类型不存在。';
  const raw=(Array.isArray(relation.properties)?relation.properties:[]) as unknown[];
  const issue=validateProperty(fields,{siblings:raw.map(normalizeProperty),objects,allowPrimaryKey:false});if(issue)return issue;
  const prepared=clonePrepared(fields);
  if(!mutate(draft=>{const target=relationsOfModel(draft).find(item=>item.id===relationId);if(!target)return;const properties=Array.isArray(target.properties)?target.properties:[];(target as Record<string,unknown>).properties=[...properties,{...clonePrepared(prepared),id:uid('relation-property'),origin:'relation'}];}))return session.snapshot.error||'无法添加关系属性。';
  return undefined;
 };
 const updateRelationProperty=(relationId:string,propertyId:string,fields:PreparedProperty):string|undefined=>{
  const relation=relations.find(item=>item.id===relationId);if(!relation)return'关系类型不存在。';
  const raw=(Array.isArray(relation.properties)?relation.properties:[]) as Array<Record<string,unknown>>;
  const existing=raw.find(item=>String(item.id)===propertyId);if(!existing)return'关系属性不存在。';
  const issue=validateProperty(fields,{siblings:raw.filter(item=>String(item.id)!==propertyId).map(normalizeProperty),objects,selfId:propertyId,allowPrimaryKey:false});if(issue)return issue;
  const prepared=clonePrepared(fields);
  if(!mutate(draft=>{const target=relationsOfModel(draft).find(item=>item.id===relationId);if(!target)return;const properties=(Array.isArray(target.properties)?target.properties:[]) as Array<Record<string,unknown>>;const index=properties.findIndex(item=>String(item.id)===propertyId);if(index<0)return;properties[index]={...clonePrepared(prepared),id:existing.id,origin:existing.origin};(target as Record<string,unknown>).properties=properties;}))return session.snapshot.error||'无法保存关系属性。';
  return undefined;
 };
 const removeRelationProperty=(relationId:string,propertyId:string)=>{
  const relation=relations.find(item=>item.id===relationId);if(!relation)return;
  const raw=(Array.isArray(relation.properties)?relation.properties:[]) as Array<Record<string,unknown>>;
  const property=raw.find(item=>String(item.id)===propertyId);if(!property)return;
  requestConfirm({title:'移除关系属性',message:`确定从关系「${String(relation.name??relationId)}」移除关系属性「${String(property.name??propertyId)}」吗？保存前可撤销。`,confirmLabel:'确认移除',danger:true,onConfirm:()=>{mutate(draft=>{const target=relationsOfModel(draft).find(item=>item.id===relationId);if(!target)return;const properties=(Array.isArray(target.properties)?target.properties:[]) as Array<Record<string,unknown>>;(target as Record<string,unknown>).properties=properties.filter(item=>String(item.id)!==propertyId);});}});
 };
 const deleteRelation=(id:string)=>{
  const name=String(relations.find(item=>item.id===id)?.name??id);
  requestConfirm({title:'删除关系类型',message:`确定删除关系类型「${name}」吗？其角色契约与关系属性将一并移除，保存前可撤销。`,confirmLabel:'确认删除',danger:true,onConfirm:()=>{mutate(draft=>{draft.working.relations=relationsOfModel(draft).filter(item=>item.id!==id);});}});
 };
 const addAction=(name:string,objectId:string,description:string):string|undefined=>{
  const cleanName=name.trim();if(!cleanName)return'请填写动作名称。';if(!objects.some(object=>object.id===objectId))return'请选择动作绑定的对象类型。';
  const id=shortUid('action');
  if(!mutate(draft=>{const list=actionsOfModel(draft);const key=uniqueKey(asciiKey(cleanName,`action_${list.length+1}`),list.map(item=>String(item.key??'')));list.push({id,key,name:cleanName,objectId,description:description.trim(),parameters:[]});draft.working.actions=list;}))return session.snapshot.error||'无法添加动作。';
  setTab('actions');return undefined;
 };
  const updateAction=(id:string,patch:Record<string,unknown>)=>mutate(draft=>{const list=actionsOfModel(draft);const index=list.findIndex(item=>item.id===id);if(index<0)return;const next={...list[index],...patch};if('provider'in patch){const provider=String(patch.provider??'').trim();if(provider)next.provider=provider;else delete next.provider;}list[index]=next;});
 const changeActionObject=(id:string,objectId:string)=>{
  const action=actions.find(item=>item.id===id);if(!action||action.objectId===objectId||!objects.some(object=>object.id===objectId))return;
  const affected=normalizeParameters(action).filter(parameter=>parameter.propertyId&&!actionPropertyCandidates(objects,objectId).some(property=>property.id===parameter.propertyId));
  const apply=()=>{mutate(draft=>{const list=actionsOfModel(draft);const index=list.findIndex(item=>item.id===id);if(index<0)return;const current=list[index];const parameters=normalizeParameters(current);const invalid=parameters.filter(parameter=>parameter.propertyId&&!actionPropertyCandidates(objects,objectId).some(property=>property.id===parameter.propertyId));const next={...current,objectId};if(invalid.length){next.parameters=parameters.map(parameter=>{if(parameter.propertyId&&!actionPropertyCandidates(objects,objectId).some(property=>property.id===parameter.propertyId)){const {propertyId:_removed,...rest}=parameter;return rest as unknown as ModelingParameter;}return parameter;});}list[index]=next;});};
  if(affected.length){requestConfirm({title:'切换动作绑定对象',message:`切换动作「${String(action.name??id)}」的绑定对象后，以下参数的属性绑定将失效并被解除：${affected.map(parameter=>parameter.name).join('、')}。参数本身与其他字段会保留，保存前可撤销。`,confirmLabel:'确认切换并解除绑定',danger:true,onConfirm:apply});return;}
  apply();
 };
 const addParameter=(actionId:string,fields:PreparedParameter):string|undefined=>{
  const action=actions.find(item=>item.id===actionId);if(!action)return'动作类型不存在。';
  const actionObject=objects.find(object=>object.id===action.objectId);
  const issue=validateParameter(fields,{siblings:normalizeParameters(action),actionObject});if(issue)return issue;
  if(!mutate(draft=>{const list=actionsOfModel(draft);const index=list.findIndex(item=>item.id===actionId);if(index<0)return;const current=list[index];const parameters=normalizeParameters(current);list[index]={...current,parameters:[...parameters,withParameterFields(uid('parameter'),fields)]};}))return session.snapshot.error||'无法添加动作参数。';
  return undefined;
 };
 const updateParameter=(actionId:string,parameterId:string,fields:PreparedParameter):string|undefined=>{
  const action=actions.find(item=>item.id===actionId);if(!action)return'动作类型不存在。';
  const parameters=normalizeParameters(action);const existing=parameters.find(parameter=>parameter.id===parameterId);if(!existing)return'动作参数不存在。';
  const actionObject=objects.find(object=>object.id===action.objectId);
  const issue=validateParameter(fields,{siblings:parameters.filter(parameter=>parameter.id!==parameterId),actionObject,selfId:parameterId});if(issue)return issue;
  if(!mutate(draft=>{const list=actionsOfModel(draft);const index=list.findIndex(item=>item.id===actionId);if(index<0)return;const current=list[index];list[index]={...current,parameters:normalizeParameters(current).map(parameter=>parameter.id===parameterId?withParameterFields(parameterId,fields):parameter)};}))return session.snapshot.error||'无法保存动作参数。';
  return undefined;
 };
 const removeParameter=(actionId:string,parameterId:string)=>{
  const action=actions.find(item=>item.id===actionId);if(!action)return;
  const parameter=normalizeParameters(action).find(item=>item.id===parameterId);if(!parameter)return;
  requestConfirm({title:'删除动作参数',message:`确定从动作「${String(action.name??actionId)}」删除参数「${parameter.name}」吗？保存前可撤销。`,confirmLabel:'确认删除',danger:true,onConfirm:()=>{mutate(draft=>{const list=actionsOfModel(draft);const index=list.findIndex(item=>item.id===actionId);if(index<0)return;const current=list[index];list[index]={...current,parameters:normalizeParameters(current).filter(item=>item.id!==parameterId)};});}});
 };
 const deleteAction=(id:string)=>{
  const name=String(actions.find(item=>item.id===id)?.name??id);
  requestConfirm({title:'删除动作类型',message:`确定删除动作类型「${name}」吗？其参数与属性绑定将一并移除，保存前可撤销。`,confirmLabel:'确认删除',danger:true,onConfirm:()=>{mutate(draft=>{draft.working.actions=actionsOfModel(draft).filter(item=>item.id!==id);});}});
 };
 const addRule=(input:RuleInput):string|undefined=>{
  const result=buildRule(editor!.model,input);if(!result.ok)return result.error;
  if(!mutate(draft=>{const next=[...rulesOfModel(draft,input.kind),result.record];(draft.working as unknown as Record<string,unknown>)[ruleCollection(input.kind)]=next;}))return session.snapshot.error||'无法添加规则。';
  setDialog(null);setTab('rules');return undefined;
 };
 const deleteRule=(kind:RuleKind,id:string)=>{
  const impacts=definitionDependencies(editor!.model,ruleCollection(kind),id);
  if(impacts.length){setLocalError(`无法删除：仍被 ${impacts.slice(0,3).map(item=>item.name||item.id).join('、')} 引用。`);return;}
  const rule=rulesOfModel(editor!.model,kind).find(item=>item.id===id);const label=rule?ruleName(rule):id;
  requestConfirm({title:'删除规则',message:`确定删除规则「${label}」吗？删除后相关约束不再生效，保存前可撤销。`,confirmLabel:'确认删除',danger:true,onConfirm:()=>{mutate(draft=>{(draft.working as unknown as Record<string,unknown>)[ruleCollection(kind)]=rulesOfModel(draft,kind).filter(item=>item.id!==id);});}});
 };
 const addFunction=(input:FunctionInput):string|undefined=>{
  const result=buildFunction(editor!.model,input);if(!result.ok)return result.error;
  if(!mutate(draft=>{(draft.working as unknown as Record<string,unknown>).functions=[...functionsOfModel(draft),result.record];}))return session.snapshot.error||'无法添加函数。';
  setDialog(null);setTab('rules');return undefined;
 };
 const deleteFunction=(id:string)=>{
  const fn=functions.find(item=>item.id===id);const label=fn?functionName(fn):id;
  requestConfirm({title:'删除函数',message:`确定删除函数「${label}」吗？保存前可撤销。`,confirmLabel:'确认删除',danger:true,onConfirm:()=>{mutate(draft=>{(draft.working as unknown as Record<string,unknown>).functions=functionsOfModel(draft).filter(item=>item.id!==id);});}});
 };
 const addSemantic=(input:SemanticInput):string|undefined=>{
  const result=buildSemanticItem(editor!.model,input);if(!result.ok)return result.error;
  if(!mutate(draft=>{draft.semantics.items=[...semanticsOfModel(draft),result.record];}))return session.snapshot.error||'无法添加语义口径。';
  setDialog(null);setTab('semantics');return undefined;
 };
 const deleteSemantic=(id:string)=>{
  const item=semanticsOfModel(editor!.model).find(entry=>entry.id===id);
  if(!item)return;
  if(item.versions.length>0){setLocalError('已发布或存在历史版本的语义口径不可删除，需保留版本记录。');return;}
  const label=semanticView(item).name;
  requestConfirm({title:'删除语义口径',message:`确定删除语义口径「${label}」吗？删除后相关口径不再可用，保存前可撤销。`,confirmLabel:'确认删除',danger:true,onConfirm:()=>{mutate(draft=>{draft.semantics.items=semanticsOfModel(draft).filter(entry=>entry.id!==id);});}});
 };
 const addBinding=(input:BindingInput):string|undefined=>{
  const result=buildBinding(editor!.model,input);if(!result.ok)return result.error;
  if(!mutate(draft=>{(draft.working as unknown as Record<string,unknown>).bindings=[...bindingsOfModel(draft),result.record];}))return session.snapshot.error||'无法添加数据源绑定。';
  setDialog(null);setTab('bindings');return undefined;
 };
 const deleteBinding=(id:string)=>{
  const impacts=definitionDependencies(editor!.model,'bindings',id);
  if(impacts.length){setLocalError(`无法删除：${impacts.slice(0,3).map(item=>item.name||item.id).join('、')} 依赖此数据源绑定。`);return;}
  const binding=bindings.find(item=>item.id===id);const label=binding?bindingName(binding):id;
  requestConfirm({title:'删除数据源绑定',message:`确定删除数据源绑定「${label}」吗？删除后该对象不再映射到此数据源，保存前可撤销。`,confirmLabel:'确认删除',danger:true,onConfirm:()=>{mutate(draft=>{(draft.working as unknown as Record<string,unknown>).bindings=bindingsOfModel(draft).filter(item=>item.id!==id);});}});
 };

 // ---- dialogs ----
 const openDialog=(next:DialogState)=>{setDialogError('');setDialog(next);};
 const submitOntology=(values:{name:string;modelId:string;domain:string;description:string;objectName:string})=>{
  const modelId=typeIdentifier(values.modelId.trim());if(!modelId){setDialogError('本体标识须为 1–128 个 ASCII 字符，不能包含空格、% 或路径符号。');return;}
  if(!modelId.startsWith('ontology-')){setDialogError('本体标识请以 ontology- 开头，例如 ontology-equipment-ops。');return;}
  if(rows.some(row=>row.modelId===modelId)){setDialogError('该本体标识已存在，请更换。');return;}
  if(!values.name.trim()){setDialogError('请填写本体名称。');return;}
  const ok=session.createOntology({modelId,name:values.name.trim(),domain:values.domain,description:values.description,version:'1.0',objectName:values.objectName});
  if(!ok){setDialogError(session.snapshot.error||session.snapshot.notice||'无法创建本体，请检查当前编辑状态。');return;}
  resetHistory();setActiveId(modelId);setTab('overview');setVersions(null);setDialog(null);setLocalError('');
 };
 const submitVersion=(version:string)=>{
  if(!editor?.saved){setDialogError('请先保存当前草稿，再创建新版本。');return;}
  if(!version.trim()){setDialogError('请输入新版本号，例如 1.1。');return;}
  void session.createVersion(editor.saved?editor.key:editor.key,version.trim()).then(ok=>{
   if(!ok){setDialogError(session.snapshot.error||'无法创建新版本。');return;}
   resetHistory();setDialog(null);setTab('overview');setVersions(null);refreshCatalog();
  });
 };

 const tabs:Array<{id:TabId;label:string;icon:string;count?:number}>=model?[
  {id:'overview',label:'本体概览',icon:'◎'},{id:'objects',label:'对象类型',icon:'▣',count:objects.length},{id:'interfaces',label:'接口',icon:'◈',count:interfaces.length},
  {id:'relations',label:'关系类型',icon:'⇄',count:relations.length},{id:'actions',label:'动作类型',icon:'▶',count:actions.length},
  {id:'rules',label:'规则与函数',icon:'§',count:ruleCounts.reduce((sum,count)=>sum+count,0)+functions.length},
  {id:'semantics',label:'语义口径',icon:'≡',count:semantics.length},{id:'bindings',label:'数据源绑定',icon:'⇥',count:bindings.length},{id:'versions',label:'版本与发布',icon:'◈'},
 ]:[];

 return <div className={`ols${treeOpen?' is-nav-open':''}`} data-ols="studio">
  <header className="ols-appbar">
   <div className="ols-appbar-left">
    <button type="button" className="ols-menu-btn" data-ols="tree-open" aria-label="打开本体目录" aria-expanded={treeOpen} aria-controls="ols-tree" onClick={()=>setTreeOpen(true)}>
     <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>
    </button>
    <div className="ols-brand">
     <span className="ols-brand-mark" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="6" cy="7" r="2.4"/><circle cx="18" cy="6" r="2.4"/><circle cx="12" cy="18" r="2.4"/><path d="M8.1 8.3l7.5-1.4M7.3 9l3.8 6.9M16.6 8.1l-3.8 7.2"/></svg></span>
     <span className="ols-brand-copy"><strong>MetaOntoOS</strong><small>本体建模工作台</small></span>
    </div>
    <nav className="ols-crumb" aria-label="当前位置">
     <button type="button" className="ols-crumb-link" onClick={openOverview}>领域本体总览</button>
     {!activeId&&selectedDomain&&<><i>/</i><span className="ols-crumb-current">{selectedDomain}</span></>}
     {activeId&&<><i>/</i><button type="button" className="ols-crumb-link" onClick={()=>openDomain(domain)}>{domain}</button><i>/</i><span className="ols-crumb-current">{modelName||activeId}</span></>}
    </nav>
   </div>
   <div className="ols-appbar-tools">
    <span className="ols-mode-badge" title="数据来自正式本体内核与版本记录"><i/>正式平台 · 实时数据</span>
   </div>
  </header>
  <div className="ols-shell">
   <aside className="ols-tree" id="ols-tree" aria-label="业务领域、本体概念与对象类型目录">
    <div className="ols-tree-head">
     <div><strong>本体目录</strong><p>领域 = 本体容器 › 本体概念 › 对象类型</p></div>
     <button type="button" className="ols-tree-close" aria-label="关闭目录导航" onClick={()=>setTreeOpen(false)}>×</button>
    </div>
    <nav className="ols-tree-nav" aria-label="本体目录树">
     <button type="button" className={`ols-tree-root${!activeId&&!selectedDomain?' is-active':''}`} data-ols="tree-overview" aria-current={!activeId&&!selectedDomain?'page':undefined} onClick={openOverview}>
      <span className="ols-tree-root-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="6" cy="7" r="2.4"/><circle cx="18" cy="6" r="2.4"/><circle cx="12" cy="18" r="2.4"/><path d="M8.1 8.3l7.5-1.4M7.3 9l3.8 6.9M16.6 8.1l-3.8 7.2"/></svg></span>
      <span className="ols-tree-root-copy"><strong>领域本体总览</strong><small>{grouped.length} 个领域 · {summaries.length} 个本体</small></span>
     </button>
     <p className="ols-tree-caption">业务领域容器 <span>本体概念按版本展开</span></p>
      {grouped.map(group=>{
      const activeInDomain=!!activeId&&domain===group.name;
      const expanded=activeInDomain||expandedTree.has(group.name);
      const limit=treeLimits[group.name]??6;
      const base=group.items.slice(0,limit);
      const visible=activeInDomain?[...base.filter(item=>item.row.modelId!==activeId),...group.items.filter(item=>item.row.modelId===activeId)]:base;
      return <div key={group.name} className={`ols-tree-domain${activeInDomain?' is-branch-active':''}${expanded?' is-expanded':''}`} data-ols="tree-domain" data-domain={group.name}>
       <div className={`ols-tree-domain-row${selectedDomain===group.name&&!activeId?' is-active':''}`}>
        <button type="button" className="ols-tree-caret" data-ols="tree-domain-toggle" aria-expanded={expanded} aria-label={`${expanded?'收起':'展开'}${group.name}`} onClick={()=>toggleTreeDomain(group.name)}><span aria-hidden="true">▸</span></button>
        <button type="button" className="ols-tree-domain-main" data-ols="tree-domain-open" onClick={()=>openDomain(group.name)}>
         <span className="ols-tree-domain-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/></svg></span>
         <span className="ols-tree-domain-copy">
          <span className="ols-tree-domain-title"><span className="ols-tree-domain-name">{group.name}</span><span className="ols-tree-count">{group.items.length}</span></span>
          <span className="ols-tree-domain-meta"><span className="ols-tree-domain-tag">领域 = 本体容器</span><span>{group.items.length} 个本体概念</span></span>
         </span>
        </button>
       </div>
       {expanded&&<div className="ols-tree-children">
        {visible.map(summary=>{
         const isActive=activeId===summary.row.modelId;
         const membersOpen=isActive&&!collapsedTreeConcepts.has(summary.row.modelId);
         return <div key={summary.row.modelId} className={`ols-tree-concept${isActive?' is-active':''}${membersOpen?' is-open':''}`} data-ols="tree-concept" data-model-id={summary.row.modelId}>
          <div className="ols-tree-concept-head">
           <button type="button" className="ols-tree-caret ols-tree-concept-caret" data-ols="tree-ontology-toggle" aria-expanded={membersOpen} aria-label={`${membersOpen?'收起':'展开'}${summary.name}的对象类型与共享资产`} onClick={()=>{if(isActive)toggleTreeConcept(summary.row.modelId);else void openRow(summary.row);}}><span aria-hidden="true">▸</span></button>
           <button type="button" className={`ols-tree-ontology${isActive?' is-active':''}`} data-ols="tree-ontology" data-model-id={summary.row.modelId} title={`${summary.name} · ${versionLabel(summary.version)}`} onClick={()=>{setTreeOpen(false);if(!isActive)void openRow(summary.row);}}>
            <span className="ols-tree-concept-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3l7.5 4.4v9.2L12 21l-7.5-4.4V7.4L12 3z"/><circle cx="12" cy="12" r="2.2"/></svg></span>
            <span className="ols-tree-concept-copy">
             <span className="ols-tree-concept-title"><strong className="ols-tree-ontology-name">{summary.name}</strong><em className="ols-tree-concept-chip">本体概念</em></span>
             <span className="ols-tree-concept-meta"><small>语义主体 · 共享资产</small><span className={`ols-tree-version ols-tree-version--${summary.status}`}>{versionLabel(summary.version)}</span></span>
            </span>
           </button>
          </div>
          {isActive&&membersOpen&&editorMatches&&model&&<div className="ols-tree-members" data-ols="tree-members">
           <div className="ols-tree-group"><span>对象类型</span><b>{objects.length}</b></div>
           {objects.map(object=><button key={object.id} type="button" className={`ols-tree-object${tab==='objects'&&selectedObject?.id===object.id?' is-active':''}`} data-ols="tree-object" onClick={()=>{setSelectedObjectId(object.id);setTab('objects');setTreeOpen(false);}}><i aria-hidden="true">◇</i><span>{object.name}</span><small>{object.properties.length}</small></button>)}
           <div className="ols-tree-group"><span>本体共享资产</span></div>
           <button type="button" className={`ols-tree-asset${tab==='interfaces'?' is-active':''}`} onClick={()=>{setTab('interfaces');setTreeOpen(false);}}><i aria-hidden="true">◈</i><span>接口</span><b>{interfaces.length}</b></button>
           <button type="button" className={`ols-tree-asset${tab==='relations'?' is-active':''}`} onClick={()=>{setTab('relations');setTreeOpen(false);}}><i aria-hidden="true">⇄</i><span>关系类型</span><b>{relations.length}</b></button>
           <button type="button" className={`ols-tree-asset${tab==='actions'?' is-active':''}`} onClick={()=>{setTab('actions');setTreeOpen(false);}}><i aria-hidden="true">▶</i><span>动作类型</span><b>{actions.length}</b></button>
           <button type="button" className={`ols-tree-asset${tab==='rules'?' is-active':''}`} onClick={()=>{setTab('rules');setTreeOpen(false);}}><i aria-hidden="true">§</i><span>规则与函数</span><b>{rules.length+functions.length}</b></button>
           <button type="button" className={`ols-tree-asset${tab==='semantics'?' is-active':''}`} onClick={()=>{setTab('semantics');setTreeOpen(false);}}><i aria-hidden="true">≡</i><span>语义口径</span><b>{semantics.length}</b></button>
           <button type="button" className={`ols-tree-asset${tab==='bindings'?' is-active':''}`} onClick={()=>{setTab('bindings');setTreeOpen(false);}}><i aria-hidden="true">⇥</i><span>数据源绑定</span><b>{bindings.length}</b></button>
          </div>}
         </div>;
        })}
        {group.items.length>visible.length&&<button type="button" className="ols-tree-more" data-ols="tree-show-more" onClick={()=>setTreeLimits(previous=>({...previous,[group.name]:(previous[group.name]??6)+12}))}>还有 {group.items.length-visible.length} 个，展开更多…</button>}
       </div>}
      </div>;
     })}
    </nav>
    <div className="ols-tree-foot"><strong>正式平台</strong><p>目录读取本体内核的真实版本记录；修改需保存草稿、校验并发布后生效。</p></div>
   </aside>
   <button type="button" className="ols-nav-backdrop" aria-label="关闭目录导航" tabIndex={treeOpen?0:-1} onClick={()=>setTreeOpen(false)}/>
   <main className="ols-main">
    {!activeId&&<div className="ols-catalog" data-ols="catalog">
     {selectedDomain?<>
      <header className="ols-page-head ols-page-head--domain">
       <div>
        <button type="button" className="ols-back-link" data-ols="back-overview" onClick={openOverview}>← 返回领域本体总览</button>
        <p className="ols-eyebrow">ONTOLOGY CENTER · 业务领域</p>
        <div className="ols-domain-title-row">
         <span className={`ols-domain-mark ols-domain-mark--lg ols-domain--${selectedMeta?.tone??'other'}`}>{selectedMeta?.mark??'域'}</span>
         <div><h1>{selectedDomain}</h1><p className="ols-lede">{selectedMeta?.desc??'自定义业务领域'} · 共 {selectedGroup?.items.length??0} 个本体概念，各自维护版本、对象类型与共享资产。</p></div>
        </div>
       </div>
       <div className="ols-page-actions">{canWrite&&onOpenRecognition&&<button type="button" aria-label="上传文档识别" className="ols-btn ols-btn--recognition" data-ols="open-recognition" onClick={onOpenRecognition}>⇪ 上传文档识别</button>}<button type="button" className="ols-btn ols-btn--primary" data-ols="new-ontology" disabled={!canWrite||!!snapshot.pending} onClick={()=>openDialog({kind:'ontology'})}>＋ 新建本体</button></div>
      </header>
     </>:<>
      <header className="ols-page-head">
       <div>
        <p className="ols-eyebrow">ONTOLOGY CENTER · 业务领域即本体容器</p>
        <h1>领域本体总览</h1>
        <p className="ols-lede">从业务领域进入本体容器，查看其中按版本管理的本体概念，再向内展开对象类型与共享资产；每一次修改都经过保存草稿、校验与发布。</p>
       </div>
        <div className="ols-page-actions">{canWrite&&onOpenRecognition&&<button type="button" aria-label="上传文档识别" className="ols-btn ols-btn--recognition" data-ols="open-recognition" onClick={onOpenRecognition}>⇪ 上传文档识别</button>}<button type="button" className="ols-btn ols-btn--primary" data-ols="new-ontology" disabled={!canWrite||!!snapshot.pending} onClick={()=>openDialog({kind:'ontology'})}>＋ 新建本体</button></div>
      </header>
      <div className="ols-hierarchy" aria-label="本体层级说明">
       <div className="ols-hierarchy-step"><span className="ols-hierarchy-num">L1</span><div><strong>业务领域</strong><small>一个领域就是一个本体容器</small></div></div>
       <i aria-hidden="true">›</i>
       <div className="ols-hierarchy-step"><span className="ols-hierarchy-num">L2</span><div><strong>本体概念</strong><small>按主题组织，带版本标签，可独立发布</small></div></div>
       <i aria-hidden="true">›</i>
       <div className="ols-hierarchy-step"><span className="ols-hierarchy-num">L3</span><div><strong>对象类型与共享资产</strong><small>对象、接口、关系类型与动作类型</small></div></div>
      </div>
      <div className="ols-summary-stats" aria-label="本体目录规模">
       <div><span>业务领域</span><strong>{grouped.length}</strong><small>本体容器</small></div>
       <div><span>本体概念</span><strong>{summaries.length}</strong><small>{loadedCount}/{summaries.length} 个摘要就绪</small></div>
       <div><span>对象类型</span><strong>{statsReady?totalObjects:'—'}</strong><small>{statsReady?'跨本体成员':'等待摘要读取'}</small></div>
       <div><span>关系类型</span><strong>{statsReady?totalRelations:'—'}</strong><small>{statsReady?'对象间连接':'等待摘要读取'}</small></div>
       <div><span>动作类型</span><strong>{statsReady?totalActions:'—'}</strong><small>{statsReady?'可执行行为定义':'等待摘要读取'}</small></div>
      </div>
     </>}

     {catalogError&&<div className="ols-alert ols-alert--error" role="alert">{catalogError}<button type="button" className="ols-btn ols-btn--small" onClick={refreshCatalog}>重试</button></div>}
     {detailsNotice&&<div className="ols-alert ols-alert--warning" role="status" data-ols="details-notice">{detailsNotice}<button type="button" className="ols-btn ols-btn--small" onClick={refreshCatalog}>重试</button></div>}
     {catalogBusy&&rows.length===0&&<div className="ols-loading" aria-busy="true"><span className="ols-spinner"/>正在读取本体目录…</div>}

     {selectedDomain?<>
      {!catalogBusy&&!catalogError&&!selectedGroup&&<div className="ols-empty" data-ols="domain-empty"><h2>没有找到这个领域</h2><p>它可能已经被重命名或不在当前目录中。</p><button type="button" className="ols-btn" onClick={openOverview}>返回领域本体总览</button></div>}
      {selectedGroup&&selectedGroup.items.length>0&&<>
       <div className="ols-domain-view-bar"><span>共 <strong>{selectedGroup.items.length}</strong> 个本体 · <strong>{selectedGroup.items.filter(item=>item.status==='published').length}</strong> 个已发布</span><span className="ols-domain-view-hint">点击任一卡片进入本体工作台，查看对象类型、关系与版本。</span></div>
       <div className="ols-domain-view-grid">{(selectedGroup.items.slice(0,domainLimits[selectedDomain]??24)).map(summary=><OntologyCard key={summary.row.modelId} summary={summary} onOpen={row=>void openRow(row)}/>)}</div>
       {selectedGroup.items.length>(domainLimits[selectedDomain]??24)&&<div className="ols-show-more"><button type="button" className="ols-btn" data-ols="domain-view-show-more" onClick={()=>showMore(selectedDomain)}>显示更多（剩余 {selectedGroup.items.length-(domainLimits[selectedDomain]??24)} 个）</button></div>}
      </>}
     </>:<>
      {!catalogBusy&&!catalogError&&summaries.length===0&&<div className="ols-empty" data-ols="catalog-empty"><h2>还没有本体</h2><p>创建第一个业务本体容器，添加对象类型、接口与关系，然后保存、校验并发布。</p><button type="button" className="ols-btn ols-btn--primary" disabled={!canWrite} onClick={()=>openDialog({kind:'ontology'})}>＋ 新建本体</button><StudioOnboardingHint surface="catalog"/></div>}
      {rows.length>0&&<div className="ols-catalog-tools">
       <label className="ols-search"><span aria-hidden="true">⌕</span><input type="search" aria-label="搜索本体" data-ols="catalog-search" placeholder="搜索本体名称、说明或标识…" value={catalogQuery} onChange={event=>setCatalogQuery(event.target.value)}/></label>
       <div className="ols-catalog-tools-meta"><span>共 <strong>{summaries.length}</strong> 个本体 · <strong>{grouped.length}</strong> 个领域</span>{detailsProgress.total>0&&detailsProgress.loaded<detailsProgress.total&&<span className="ols-detail-progress" data-ols="detail-progress">正在读取对象结构 {detailsProgress.loaded}/{detailsProgress.total}</span>}</div>
      </div>}
      {normalizedQuery&&!catalogBusy&&<section className="ols-search-results" data-ols="search-results" aria-label="搜索结果">
       <header><div><h2>搜索结果</h2><p>在 {summaries.length} 个本体中找到 {searchResults.length} 个匹配“{catalogQuery.trim()}”。</p></div><button type="button" className="ols-btn ols-btn--small" onClick={()=>setCatalogQuery('')}>清空搜索</button></header>
       {searchResults.length===0?<div className="ols-empty-inline">没有匹配的本体。可以换一个关键词，或清空搜索后按领域浏览。</div>:<div className="ols-search-grid">{searchResults.slice(0,resultLimit).map(summary=><OntologyCard key={summary.row.modelId} summary={summary} onOpen={row=>void openRow(row)}/>)}</div>}
       {searchResults.length>resultLimit&&<div className="ols-show-more"><button type="button" className="ols-btn" onClick={()=>setResultLimit(limit=>limit+24)}>显示更多（剩余 {searchResults.length-resultLimit} 个）</button></div>}
      </section>}
      {!normalizedQuery&&<div className="ols-domains">
       {grouped.map(group=>{
        const meta=DOMAIN_DEFS.find(item=>item.name===group.name);const tone=domainTone(group.name);const expanded=expandedDomains.has(group.name);const limit=domainLimits[group.name]??12;const visible=group.items.slice(0,limit);
        return <section key={group.name} className={`ols-domain ols-domain--${tone}${expanded?' is-expanded':''}`} data-ols="domain-card" data-domain={group.name}>
         <header className="ols-domain-head">
          <button type="button" className="ols-domain-toggle" aria-expanded={expanded} data-ols="domain-toggle" onClick={()=>toggleDomain(group.name)}>
           <span className="ols-domain-mark">{meta?.mark??'域'}</span>
           <span className="ols-domain-copy"><strong className="ols-domain-name">{group.name}</strong><small>{meta?.desc??'自定义业务领域'}</small></span>
           <span className="ols-domain-count">{group.items.length} 个本体</span>
           <span className="ols-domain-chevron" aria-hidden="true">{expanded?'收起 ▴':'展开 ▾'}</span>
          </button>
         </header>
         {expanded?<div className="ols-domain-body">
          <div className="ols-domain-list">{visible.map(summary=><OntologyCard key={summary.row.modelId} summary={summary} onOpen={row=>void openRow(row)}/>)}</div>
          {group.items.length>visible.length&&<div className="ols-show-more"><button type="button" className="ols-btn" data-ols="domain-show-more" onClick={()=>showMore(group.name)}>显示更多（剩余 {group.items.length-visible.length} 个）</button></div>}
         </div>:<div className="ols-domain-preview" aria-label={`${group.name}的本体预览`}>
          <div className="ols-ontology-mini-list">
           {group.items.slice(0,6).map(summary=><button key={summary.row.modelId} type="button" className="ols-ontology-mini" data-ols="ontology-chip" data-model-id={summary.row.modelId} title={`${summary.name} · ${versionLabel(summary.version)}`} onClick={()=>void openRow(summary.row)}>
            <span className="ols-mini-dot" aria-hidden="true"/><span className="ols-ontology-mini-copy">
              <span className="ols-mini-title-row"><strong>{summary.name}</strong><span className={`ols-mini-version ols-mini-version--${summary.status}`}>{versionLabel(summary.version)}</span></span>
             <span className="ols-mini-meta"><code>{summary.row.modelId}</code>{summary.loaded?<><i>·</i><span>{summary.objectCount} 对象类型</span><i>·</i><span>{summary.relationCount} 关系</span></>:summary.failed?<><i>·</i><span>结构暂不可用</span></>:<><i>·</i><span>正在读取结构…</span></>}</span>
            </span><span className="ols-row-arrow" aria-hidden="true">→</span>
           </button>)}
           {group.items.length>6&&<span className="ols-domain-more">还有 {group.items.length-6} 个本体</span>}
          </div>
         </div>}
         <footer className="ols-domain-foot"><span>共 {group.items.length} 个本体 · {group.items.filter(item=>item.status==='published').length} 个已发布 · {group.items.filter(item=>item.status==='draft').length} 个草稿</span><button type="button" className="ols-link-btn" onClick={()=>openDomain(group.name)}>查看领域 <span aria-hidden="true">→</span></button></footer>
        </section>;
       })}
      </div>}
     </>}
    </div>}
  {activeId&&<div className="ols-workspace" data-ols="workspace" data-model-id={activeId}>
   <div className="ols-topbar">
    <button type="button" className="ols-btn ols-btn--ghost" data-ols="back-catalog" onClick={backToCatalog}>← 全部本体</button>
    <nav className="ols-breadcrumb" aria-label="当前位置"><span>{domain}</span><i>/</i><strong>{modelName||activeId}</strong></nav>
    <div className="ols-topbar-actions">
     {editor&&<span className={`ols-badge ols-badge--${savedStatus==='published'?'published':savedStatus==='draft'?'draft':'unsaved'}`} data-ols="status">{dirty?'有未保存修改':statusLabel(savedStatus)}</span>}
     {editor&&canWrite&&<button type="button" className="ols-btn" aria-label="撤销" data-ols="undo" disabled={!writable||busy||!canUndo} title="撤销上一次草稿修改" onClick={undo}>↶ 撤销</button>}
     {editor&&canWrite&&<button type="button" className="ols-btn" aria-label="重做" data-ols="redo" disabled={!writable||busy||!canRedo} title="重做上一次撤销" onClick={redo}>↷ 重做</button>}
     {dirty&&canWrite&&<button type="button" className="ols-btn" data-ols="discard" onClick={confirmDiscard}>放弃修改</button>}
     <button type="button" className="ols-btn ols-btn--primary" data-ols="save" disabled={!writable||busy||!dirty} onClick={()=>void save()}>{snapshot.busy==='readback'?'保存中…':dirty?'保存草稿':'已保存'}</button>
    </div>
   </div>
    {snapshot.pending&&<div className="ols-alert ols-alert--warning"><span>提交状态：{snapshot.pending.phase==='unknown'?'结果未确认':snapshot.pending.phase==='committed'?'已提交，待读回':'提交中'}。{snapshot.pending.phase==='unknown'?'核对前不能编辑或提交新操作。':''}</span><button type="button" className="ols-btn" disabled={!!snapshot.busy} onClick={()=>void reconcile()}>{snapshot.pending.phase==='unknown'?'核对原操作':'恢复读回'}</button></div>}
   {(localError||snapshot.error)&&<div className="ols-alert ols-alert--error" role="alert" data-ols="error">{localError||snapshot.error}</div>}
   {snapshot.notice&&<div className="ols-alert ols-alert--notice" role="status" data-ols="notice">{snapshot.notice}</div>}
   {!canWrite&&<div className="ols-alert ols-alert--warning">当前账号只有查看权限，可以浏览结构与版本历史，不能修改或发布。</div>}

   {!editorMatches&&<div className="ols-loading" aria-busy="true"><span className="ols-spinner"/>{snapshot.busy==='read'?'正在读取本体定义…':'尚未打开本体。'}{snapshot.error&&<button type="button" className="ols-btn" onClick={()=>{const row=rows.find(item=>item.modelId===activeId);if(row)void openRow(row);}}>重新读取</button>}</div>}

   {editorMatches&&model&&<>
     <header className="ols-hero">
      <div className="ols-hero-copy"><p className="ols-eyebrow">{domain} / 本体容器</p><h1>{modelName}</h1><p>{typeof meta.description==='string'&&meta.description?meta.description:'尚未填写本体说明。'}</p><div className="ols-hero-meta"><code>{editor.key.modelId}</code><span>版本 {versionLabel(editor.key.version)}</span><span>{statusLabel(savedStatus)}</span>{editor.saved&&<span>修订 {editor.saved.revision}</span>}</div></div>
      <div className="ols-hero-actions">
      {canWrite&&onOpenRecognition&&<button type="button" aria-label="上传文档识别" className="ols-btn ols-btn--recognition" data-ols="open-recognition" title="上传 Excel、CSV、Word 或 PDF，经识别候选审核后采纳为本体定义" onClick={onOpenRecognition}>⇪ 上传文档识别</button>}
      <button type="button" className="ols-btn" data-ols="export-definition" data-export-state={exportState?.kind} aria-label={`导出定义（${exportState?.label??'工作草稿'}）`} title={`${exportState?.label??'工作草稿'}：仅导出当前真实模型的正式定义，不含实例事实、凭据或执行数据`} onClick={exportDefinition}>导出定义</button>
      <button type="button" className="ols-btn" data-ols="validate" disabled={!writable||busy||dirty||!editor.saved||savedStatus==='published'} onClick={()=>void check()}>{snapshot.busy==='check'?'校验中…':'校验草稿'}</button>
      <button type="button" className="ols-btn ols-btn--primary" data-ols="publish" disabled={!canWrite||!session.canPublish||busy} onClick={()=>void publish()}>{savedStatus==='published'?'已发布':'发布生效'}</button>
      <button type="button" className="ols-btn" data-ols="new-version" disabled={!canWrite||busy||dirty||!editor.saved} onClick={()=>openDialog({kind:'version'})}>创建新版本</button>
     </div>
    </header>

    <nav className="ols-tabs" aria-label="本体工作台视图">
     {tabs.map(item=><button key={item.id} type="button" role="tab" aria-selected={tab===item.id} data-ols-tab={item.id} className={tab===item.id?'is-active':''} onClick={()=>setTab(item.id)}><i className="ols-tab-icon" aria-hidden="true">{item.icon}</i>{item.label}{item.count!==undefined&&<span>{item.count}</span>}</button>)}
    </nav>

    {tab==='overview'&&<div className="ols-panel" role="tabpanel" data-ols-panel="overview">
     <OverviewDemoStats objects={objects.length} interfaces={interfaces.length} relations={relations.length} actions={actions.length} rules={ruleCounts.reduce((sum,count)=>sum+count,0)} functions={functions.length} semantics={semantics.length} bindings={bindings.length} onSelect={openOverviewTarget}/>
     {overviewEmpty&&<StudioOnboardingHint surface="overview"/>}
     {snapshot.check&&<div className={`ols-check ${snapshot.check.valid?'is-ok':'is-bad'}`} data-ols="check-result" role="status">
      <strong>{snapshot.check.valid?'校验通过':'校验未通过'}</strong><span> · 修订 {snapshot.check.revision} · {snapshot.check.status==='published'?'已发布':'草稿'} · {snapshot.check.issues.length} 个问题</span>
      {snapshot.check.issues.length>0&&<ul>{snapshot.check.issues.map((issue,index)=><li key={`${issue.code}-${index}`}><code>{issue.code}</code></li>)}</ul>}
     </div>}
     <section className="ols-boundary-card" data-ols="ownership-boundary" aria-label="归属边界">
      <div className="ols-boundary-copy"><span className="ols-boundary-mark" aria-hidden="true">⌘</span><div><h3>归属边界</h3><p>本体层统一管理共享契约、关系、行为、规则、语义与数据源映射；对象类型成员只承载自己的属性、生命周期与实例数据。两者随本体版本一起校验与发布。</p></div></div>
      <div className="ols-boundary-tags"><span><i/>本体层共享</span><span><i/>对象类型成员</span><span><i/>版本统一发布</span></div>
     </section>
     <div className="ols-overview-double">
      <section className="ols-card ols-demo-assets" data-ols="overview-shared-assets">
       <header><div><h2>本体层共享资产</h2><p>跨对象复用的契约、行为、语义口径与数据来源。</p></div><span className="ols-demo-card-badge">本体层</span></header>
       <div className="ols-asset-row">
        <button type="button" className="ols-asset-label ols-asset-label--button" data-ols="overview-asset" data-asset-kind="interfaces" aria-label="查看接口页签" onClick={()=>setTab('interfaces')}>
         <span className="ols-asset-icon ols-asset-icon--violet" aria-hidden="true">◈</span>
         <span className="ols-asset-copy"><span className="ols-asset-title">接口</span><small>{interfaces.length} 个共享契约</small></span>
        </button>
        {interfaces.length===0?<p className="ols-empty-inline">还没有接口，定义可复用的属性契约。</p>:<div className="ols-tag-list">{interfaces.map(item=><button type="button" key={item.id} className="ols-tag ols-tag--button" data-ols="overview-chip" data-asset-kind="interfaces" data-chip-id={item.id} data-chip-label={item.name} aria-label={`在接口页签中打开 ${item.name}`} onClick={()=>{setSelectedInterfaceId(item.id);setTab('interfaces');}}><span>{item.name}</span><small>{item.properties.length} 项约定</small></button>)}</div>}
       </div>
       <div className="ols-asset-row">
        <button type="button" className="ols-asset-label ols-asset-label--button" data-ols="overview-asset" data-asset-kind="relations" aria-label="查看关系类型页签" onClick={()=>setTab('relations')}>
         <span className="ols-asset-icon ols-asset-icon--amber" aria-hidden="true">⇄</span>
         <span className="ols-asset-copy"><span className="ols-asset-title">关系类型</span><small>{relations.length} 条对象连接</small></span>
        </button>
        {relations.length===0?<p className="ols-empty-inline">还没有关系类型。</p>:<div className="ols-tag-list">{relations.map(item=>{const label=String(item.name||item.id);return <button type="button" key={String(item.id)} className="ols-tag ols-tag--button" data-ols="overview-chip" data-asset-kind="relations" data-chip-id={String(item.id)} data-chip-label={label} aria-label={`在关系类型页签中打开 ${label}`} onClick={()=>setTab('relations')}><span>{label}</span><small>{objectLabel(String(item.from),objects)} → {objectLabel(String(item.to),objects)}</small></button>;})}</div>}
       </div>
       <div className="ols-asset-row">
        <button type="button" className="ols-asset-label ols-asset-label--button" data-ols="overview-asset" data-asset-kind="actions" aria-label="查看动作类型页签" onClick={()=>setTab('actions')}>
         <span className="ols-asset-icon ols-asset-icon--rose" aria-hidden="true">▶</span>
         <span className="ols-asset-copy"><span className="ols-asset-title">动作类型</span><small>{actions.length} 个行为定义</small></span>
        </button>
        {actions.length===0?<p className="ols-empty-inline">还没有动作类型。</p>:<div className="ols-tag-list">{actions.map(item=>{const label=String(item.name||item.id);return <button type="button" key={String(item.id)} className="ols-tag ols-tag--button" data-ols="overview-chip" data-asset-kind="actions" data-chip-id={String(item.id)} data-chip-label={label} aria-label={`在动作类型页签中打开 ${label}`} onClick={()=>setTab('actions')}><span>{label}</span><small>绑定 {objects.find(object=>object.id===item.objectId)?.name??String(item.objectId)}</small></button>;})}</div>}
       </div>
       <div className="ols-asset-row">
        <button type="button" className="ols-asset-label ols-asset-label--button" data-ols="overview-asset" data-asset-kind="rules" aria-label="查看规则与函数页签" onClick={()=>setTab('rules')}>
         <span className="ols-asset-icon ols-asset-icon--violet" aria-hidden="true">§</span>
         <span className="ols-asset-copy"><span className="ols-asset-title">规则与函数</span><small>业务 {ruleCounts[0]} · 身份 {ruleCounts[1]} · 取值 {ruleCounts[2]} · 函数 {functions.length}</small></span>
        </button>
        {ruleLabels.length===0?<p className="ols-empty-inline">还没有规则或函数，可在“规则与函数”页签定义。</p>:<div className="ols-tag-list">{ruleLabels.slice(0,8).map((label,index)=><button type="button" key={`${label}-${index}`} className="ols-tag ols-tag--button" data-ols="overview-chip" data-asset-kind="rules" data-chip-label={label} aria-label={`在规则与函数页签中打开 ${label}`} onClick={()=>setTab('rules')}>{label}</button>)}{ruleLabels.length>8&&<button type="button" className="ols-tag ols-tag--button ols-tag--more" data-ols="overview-chip-more" data-asset-kind="rules" aria-label={`查看其余 ${ruleLabels.length-8} 项规则与函数`} onClick={()=>setTab('rules')}>+{ruleLabels.length-8}</button>}</div>}
       </div>
       <div className="ols-asset-row">
        <button type="button" className="ols-asset-label ols-asset-label--button" data-ols="overview-asset" data-asset-kind="semantics" aria-label="查看语义口径页签" onClick={()=>setTab('semantics')}>
         <span className="ols-asset-icon ols-asset-icon--teal" aria-hidden="true">≡</span>
         <span className="ols-asset-copy"><span className="ols-asset-title">语义口径</span><small>{semantics.length} 条统一业务口径</small></span>
        </button>
        {semanticLabels.length===0?<p className="ols-empty-inline">还没有语义口径，可定义指标、术语与枚举。</p>:<div className="ols-tag-list">{semanticLabels.slice(0,8).map((label,index)=><button type="button" key={`${label}-${index}`} className="ols-tag ols-tag--button" data-ols="overview-chip" data-asset-kind="semantics" data-chip-label={label} aria-label={`在语义口径页签中打开 ${label}`} onClick={()=>setTab('semantics')}>{label}</button>)}{semanticLabels.length>8&&<button type="button" className="ols-tag ols-tag--button ols-tag--more" data-ols="overview-chip-more" data-asset-kind="semantics" aria-label={`查看其余 ${semanticLabels.length-8} 项语义口径`} onClick={()=>setTab('semantics')}>+{semanticLabels.length-8}</button>}</div>}
       </div>
       <div className="ols-asset-row">
        <button type="button" className="ols-asset-label ols-asset-label--button" data-ols="overview-asset" data-asset-kind="bindings" aria-label="查看数据源绑定页签" onClick={()=>setTab('bindings')}>
         <span className="ols-asset-icon ols-asset-icon--teal" aria-hidden="true">⇥</span>
         <span className="ols-asset-copy"><span className="ols-asset-title">数据源绑定</span><small>{bindings.length} 组来源映射</small></span>
        </button>
        {bindingLabels.length===0?<p className="ols-empty-inline">还没有数据源绑定，可把属性映射到来源系统字段。</p>:<div className="ols-tag-list">{bindingLabels.slice(0,8).map((label,index)=><button type="button" key={`${label}-${index}`} className="ols-tag ols-tag--button" data-ols="overview-chip" data-asset-kind="bindings" data-chip-label={label} aria-label={`在数据源绑定页签中打开 ${label}`} onClick={()=>setTab('bindings')}>{label}</button>)}{bindingLabels.length>8&&<button type="button" className="ols-tag ols-tag--button ols-tag--more" data-ols="overview-chip-more" data-asset-kind="bindings" aria-label={`查看其余 ${bindingLabels.length-8} 项数据源绑定`} onClick={()=>setTab('bindings')}>+{bindingLabels.length-8}</button>}</div>}
       </div>
      </section>
      <section className="ols-card ols-demo-members" data-ols="overview-members">
       <header><div><h2>对象类型成员</h2><p>本体概念覆盖的业务实体，点击卡片直接进入对象视图。</p></div><button type="button" className="ols-link" disabled={!writable} onClick={()=>openDialog({kind:'object'})}>＋ 添加对象类型</button></header>
       {objects.length===0?<div className="ols-collection-empty"><strong>还没有对象类型</strong><span>添加第一个业务实体，为它定义属性、接口实现与关系。</span></div>
        :<div className="ols-member-list">{objects.map(object=>{
         const memberRuleCount=ruleLabels.length?[...RULE_KINDS].reduce((sum,kind)=>sum+rulesOfModel(model,kind).filter(rule=>rule.objectId===object.id).length,0)+functions.filter(fn=>fn.objectId===object.id).length:0;
         const memberRelations=relations.filter(relation=>relation.from===object.id||relation.to===object.id).length;
          return <button key={object.id} type="button" className="ols-member-card" data-ols="overview-member" data-object-id={object.id} aria-label={`打开对象类型 ${object.name}`} onClick={()=>{setSelectedObjectId(object.id);setTab('objects');}}>
          <span className="ols-member-icon" aria-hidden="true">▣</span>
          <span className="ols-member-copy"><strong>{object.name}</strong><code>{object.key}</code><span>{object.properties.length} 属性 · {implementedBy(object).length} 接口 · {memberRelations} 关系 · {memberRuleCount} 规则函数</span></span>
          <span className="ols-member-arrow" aria-hidden="true">→</span>
         </button>;
        })}</div>}
       <footer className="ols-demo-card-foot"><span>对象成员归属于本体层</span><span>{objects.length} 个对象类型</span></footer>
      </section>
     </div>
    </div>}

    {tab==='objects'&&<div className="ols-panel" role="tabpanel" data-ols-panel="objects">
     <section className="ols-card ols-structure-card" data-ols="structure-card"><header><div><h2>对象结构图</h2><p>点击节点选中对象类型；指向本体外类型的关系只提示，不在此图绘制。</p></div></header><StructureGraph objects={objects} relations={relations} onSelect={id=>setSelectedObjectId(id)}/></section>
     <div className="ols-split">
      <aside className="ols-list-pane">
       <header><h2>对象类型</h2><button type="button" className="ols-btn ols-btn--small" data-ols="add-object" disabled={!writable} onClick={()=>openDialog({kind:'object'})}>＋ 添加</button></header>
       {objects.length===0?<p className="ols-empty-inline">还没有对象类型，点击“添加”创建第一个业务实体。</p>:<ul className="ols-nav-list">{objects.map(object=><li key={object.id}><button type="button" className={selectedObject?.id===object.id?'is-active':''} aria-pressed={selectedObject?.id===object.id} onClick={()=>setSelectedObjectId(object.id)}><span><strong>{object.name}</strong><small>{object.properties.length} 属性 · {implementedBy(object).length} 接口</small></span><code>{object.key}</code></button></li>)}</ul>}
      </aside>
      <section className="ols-detail-pane">
       {!selectedObject?<div className="ols-empty-inline">选择左侧对象类型查看和编辑属性。</div>:<>
        <header className="ols-detail-head"><div><p className="ols-eyebrow">对象类型</p><h2>{selectedObject.name}</h2><code>{selectedObject.id}</code></div><button type="button" className="ols-btn ols-btn--danger" data-ols="delete-object" disabled={!writable||busy} onClick={()=>deleteObject(selectedObject.id)}>删除对象类型</button></header>
        <div className="ols-form-grid">
         <label>名称<input aria-label="对象类型名称" value={selectedObject.name} disabled={!writable} onChange={event=>updateObject(selectedObject.id,{name:event.target.value})}/></label>
         <label>标识<input aria-label="对象类型标识" value={selectedObject.id} disabled={!writable} onChange={event=>{const next=event.target.value;if(objects.some(object=>object.id===next&&object.id!==selectedObject.id)){setLocalError('对象类型标识已存在。');return;}clearMessages();updateObject(selectedObject.id,{id:next});setSelectedObjectId(next);}}/></label>
         <label>英文 key<input aria-label="对象类型 key" value={selectedObject.key} disabled={!writable} onChange={event=>updateObject(selectedObject.id,{key:event.target.value})}/></label>
         <label className="ols-span-2">说明<textarea aria-label="对象类型说明" rows={2} value={selectedObject.description} disabled={!writable} onChange={event=>updateObject(selectedObject.id,{description:event.target.value})}/></label>
        </div>
        <ObjectProperties object={selectedObject} objects={objects} writable={writable} onAdd={addProperty} onUpdate={updateProperty} onRemove={removeProperty} onToggleInterface={toggleInterface} interfaces={interfaces}/>
       </>}
      </section>
     </div>
    </div>}

    {tab==='interfaces'&&<div className="ols-panel" role="tabpanel" data-ols-panel="interfaces">
     <div className="ols-split">
      <aside className="ols-list-pane">
       <header><h2>接口</h2><button type="button" className="ols-btn ols-btn--small" data-ols="add-interface" disabled={!writable} onClick={()=>openDialog({kind:'interface'})}>＋ 添加</button></header>
       {interfaces.length===0?<p className="ols-empty-inline">接口把多个对象类型共享的属性约定集中定义，例如“可维护”“可调度”。</p>:<ul className="ols-nav-list">{interfaces.map(item=><li key={item.id}><button type="button" className={selectedInterface?.id===item.id?'is-active':''} aria-pressed={selectedInterface?.id===item.id} onClick={()=>setSelectedInterfaceId(item.id)}><span><strong>{item.name}</strong><small>{item.properties.length} 项属性约定 · {objects.filter(object=>implementedBy(object).includes(item.id)).length} 个对象实现</small></span></button></li>)}</ul>}
      </aside>
      <section className="ols-detail-pane">
       {!selectedInterface?<div className="ols-empty-inline">选择接口查看属性约定，或先创建一个接口。</div>:<>
        <header className="ols-detail-head"><div><p className="ols-eyebrow">共享接口</p><h2>{selectedInterface.name}</h2><code>{selectedInterface.id}</code></div><button type="button" className="ols-btn ols-btn--danger" disabled={!writable||busy} onClick={()=>deleteInterface(selectedInterface.id)}>删除接口</button></header>
        <div className="ols-form-grid">
         <label>接口名称<input aria-label="接口名称" value={selectedInterface.name} disabled={!writable} onChange={event=>updateInterface(selectedInterface.id,{name:event.target.value})}/></label>
         <label className="ols-span-2">说明<textarea aria-label="接口说明" rows={2} value={selectedInterface.description} disabled={!writable} onChange={event=>updateInterface(selectedInterface.id,{description:event.target.value})}/></label>
        </div>
        <InterfaceProperties iface={selectedInterface} writable={writable} onAdd={addInterfaceProperty} onUpdate={updateInterfaceProperty} onRemove={removeInterfaceProperty} objects={objects}/>
       </>}
      </section>
     </div>
    </div>}

    {tab==='relations'&&<div className="ols-panel" role="tabpanel" data-ols-panel="relations">
     <section className="ols-card"><header><div><h2>关系类型</h2><p>定义两个对象类型之间的连接与基数；每条关系可配置角色基数、目标对象与关系属性。</p></div><button type="button" className="ols-btn ols-btn--primary" data-ols="add-relation" disabled={!writable||objects.length===0} onClick={()=>openDialog({kind:'relation'})}>＋ 添加关系类型</button></header>
      {objects.length===0?<p className="ols-empty-inline">请先创建至少一个对象类型，再定义关系。</p>:<RelationsPanel relations={relations} objects={objects} writable={writable} onUpdateRelation={updateRelation} onDeleteRelation={deleteRelation} onUpdateRoles={updateRelationRoles} onAddProperty={addRelationProperty} onUpdateProperty={updateRelationProperty} onRemoveProperty={removeRelationProperty}/>}
     </section>
    </div>}

    {tab==='actions'&&<div className="ols-panel" role="tabpanel" data-ols-panel="actions">
      <section className="ols-card"><header><div><h2>动作类型</h2><p>动作绑定到一个对象类型，是本体中可被应用或智能体调用的业务行为定义；支持提供方、参数类型与对象属性绑定。</p></div><button type="button" className="ols-btn ols-btn--primary" data-ols="add-action" disabled={!writable||objects.length===0} onClick={()=>openDialog({kind:'action'})}>＋ 添加动作</button></header>
       {objects.length===0?<p className="ols-empty-inline">请先创建对象类型，再为它定义动作。</p>:<ActionsPanel actions={actions} objects={objects} writable={writable} onUpdateAction={updateAction} onChangeActionObject={changeActionObject} onDeleteAction={deleteAction} onAddParameter={addParameter} onUpdateParameter={updateParameter} onRemoveParameter={removeParameter}/>}
      </section>
    </div>}

    {tab==='rules'&&<RulesFunctionsPanel model={model} objects={objects} writable={writable} busy={busy} onAddRule={()=>openDialog({kind:'rule'})} onDeleteRule={(kind,id)=>deleteRule(kind,id)} onAddFunction={()=>openDialog({kind:'function'})} onDeleteFunction={id=>deleteFunction(id)}/>}

    {tab==='semantics'&&<SemanticsPanel model={model} items={semantics} writable={writable} busy={busy} onAdd={()=>openDialog({kind:'semantic'})} onDelete={id=>deleteSemantic(id)}/>}

    {tab==='bindings'&&<BindingsPanel model={model} objects={objects} bindings={bindings} writable={writable} busy={busy} onAdd={()=>openDialog({kind:'binding'})} onDelete={id=>deleteBinding(id)}/>}

    {tab==='versions'&&<div className="ols-panel" role="tabpanel" data-ols-panel="versions">
     <section className="ols-card"><header><div><h2>版本与发布</h2><p>同一本体容器下的版本记录。已发布版本只读；修改需创建新版本或保存草稿。</p></div><button type="button" className="ols-btn ols-btn--primary" disabled={!canWrite||busy||dirty||!editor.saved} onClick={()=>openDialog({kind:'version'})}>＋ 创建新版本</button></header>
      {versionsError&&<div className="ols-alert ols-alert--error" role="alert" data-ols="versions-error">{versionsError}</div>}
       {versionsBusy?<div className="ols-loading" aria-busy="true"><span className="ols-spinner"/>正在读取版本历史（逐页核对全部版本）…</div>
        :versionsError?null
        :versions?<>
         <p className="ols-hint" data-ols="versions-summary">{versions.truncated?`已显示 ${versions.items.length} 个版本（不完整）`:`共 ${versions.items.length} 个版本`}{versions.autoHidden>0?`（已隐藏 ${versions.autoHidden} 条系统内部副本）`:''}{` · 已读取 ${versions.pagesRead}/${versions.totalPages} 页`}</p>
         {versions.truncated&&<div className="ols-alert ols-alert--error" role="status" data-ols="versions-truncated">{versions.capped?`版本记录超过单次读取上限（${VERSION_PAGE_LIMIT} 页），已读取前 ${versions.pagesRead} 页 / 共 ${versions.totalPages} 页（读取 ${versions.loadedRecords} 条，服务端声明 ${versions.totalRecords} 条），更早的版本未显示，当前列表不完整。`:`服务端声明 ${versions.totalRecords} 条版本记录，实际只读取到 ${versions.loadedRecords} 条（${versions.pagesRead}/${versions.totalPages} 页），当前列表不完整，请重试。`}</div>}
          {versions.items.length>0?<div className="ols-table-wrap"><table className="ols-table"><thead><tr><th>版本</th><th>状态</th><th>修订</th><th>当前</th><th>操作</th></tr></thead><tbody>{versions.items.map(item=>{const current=item.version===editor.key.version;return <tr key={`${item.version}-${item.revision}`} className={current?'is-current':''}><td><strong>{versionLabel(item.version)}</strong></td><td><span className={`ols-badge ols-badge--${item.status==='published'?'published':'draft'}`}>{statusLabel(item.status)}</span></td><td>{item.revision}</td><td>{item.active?(current?'生效中 · 当前打开':'生效中'):current?'当前打开':'—'}</td><td><div className="ols-version-actions"><button type="button" className="ols-btn ols-btn--small" disabled={current||busy||dirty} onClick={()=>void openVersion(item.version,item.revision)}>{current?'已打开':'查看此版本'}</button>{item.status==='published'&&!item.active&&<button type="button" className="ols-btn ols-btn--small ols-btn--primary" data-ols="activate-version" data-version={item.version} disabled={!canWrite||busy||dirty||!activeVersion} title={!canWrite?'当前账号只有查看权限':!activeVersion?'未找到当前生效版本，请刷新重试':undefined} onClick={()=>openDialog({kind:'activate',version:item.version,activeRevision:activeVersion!.revision})}>设为生效版本</button>}</div></td></tr>;})}</tbody></table></div>:<p className="ols-empty-inline">{versions.autoHidden>0?'当前没有可查看的业务版本记录（已隐藏系统内部副本）。':'还没有版本记录，保存草稿后会出现在这里。'}</p>}
        </>:<p className="ols-empty-inline">还没有版本记录，保存草稿后会出现在这里。</p>}
     </section>
    </div>}
   </>}
  </div>}
   </main>
  </div>

  {dialog?.kind==='ontology'&&<ModalDialog title="新建本体容器" subtitle="一个业务领域就是一个本体；版本、对象类型、接口、关系和动作都挂在它下面。" onClose={()=>setDialog(null)}>
   <OntologyForm rows={rows} error={dialogError} onSubmit={submitOntology}/>
  </ModalDialog>}
  {dialog?.kind==='object'&&<ModalDialog title="添加对象类型" subtitle="对象类型会成为结构图节点，并可被关系类型与动作引用。" onClose={()=>setDialog(null)}>
   <ObjectForm error={dialogError} onSubmit={(name,id,key,description)=>{const error=addObjectType(name,id,key,description);if(error)setDialogError(error);else setDialog(null);}}/>
  </ModalDialog>}
  {dialog?.kind==='interface'&&<ModalDialog title="添加接口" subtitle="接口描述一组可被多个对象类型实现的共享属性约定。" onClose={()=>setDialog(null)}>
   <InterfaceForm error={dialogError} onSubmit={(name,description)=>{const error=addInterface(name,description);if(error)setDialogError(error);else setDialog(null);}}/>
  </ModalDialog>}
  {dialog?.kind==='relation'&&<ModalDialog title="添加关系类型" subtitle="关系连接两个对象类型，并在结构图上生成一条连线。" onClose={()=>setDialog(null)}>
   <RelationForm objects={objects} error={dialogError} onSubmit={(name,from,to,cardinality,description)=>{const error=addRelation(name,from,to,cardinality,description);if(error)setDialogError(error);else setDialog(null);}}/>
  </ModalDialog>}
  {dialog?.kind==='action'&&<ModalDialog title="添加动作类型" subtitle="动作绑定到一个对象类型，供后续应用编排与智能体调用。" onClose={()=>setDialog(null)}>
   <ActionForm objects={objects} error={dialogError} onSubmit={(name,objectId,description)=>{const error=addAction(name,objectId,description);if(error)setDialogError(error);else setDialog(null);}}/>
  </ModalDialog>}
  {dialog?.kind==='version'&&<ModalDialog title="创建新版本" subtitle={`将基于当前本体「${modelName}」${versionLabel(editor?.key.version??'')} 复制内容，创建一个新的草稿版本。`} onClose={()=>setDialog(null)}>
   <VersionForm current={editor?.key.version??'1.0'} error={dialogError} onSubmit={submitVersion}/>
  </ModalDialog>}
  {dialog?.kind==='rule'&&model&&<ModalDialog title="新建规则" subtitle="规则归属于一个对象类型，保存到草稿后随整模型校验与发布。" onClose={()=>setDialog(null)}>
   <RuleForm model={model} objects={objects} onCancel={()=>setDialog(null)} onSubmit={input=>{const error=addRule(input);if(error)setDialogError(error);else setDialog(null);return error;}}/>
  </ModalDialog>}
  {dialog?.kind==='function'&&<ModalDialog title="添加函数" subtitle="函数定义可复用的派生计算，归属于一个对象类型。" onClose={()=>setDialog(null)}>
   <FunctionForm objects={objects} onCancel={()=>setDialog(null)} onSubmit={input=>{const error=addFunction(input);if(error)setDialogError(error);else setDialog(null);return error;}}/>
  </ModalDialog>}
  {dialog?.kind==='semantic'&&<ModalDialog title="添加语义口径" subtitle="统一指标、术语、枚举、概念、单位或时间的业务定义。" onClose={()=>setDialog(null)}>
   <SemanticForm objects={objects} onCancel={()=>setDialog(null)} onSubmit={input=>{const error=addSemantic(input);if(error)setDialogError(error);else setDialog(null);return error;}}/>
  </ModalDialog>}
  {dialog?.kind==='binding'&&model&&<ModalDialog title="添加数据源绑定" subtitle="把对象属性映射到来源系统的实体字段；有目录时按目录校验来源与实体。" onClose={()=>setDialog(null)}>
   <BindingForm model={model} objects={objects} onCancel={()=>setDialog(null)} onSubmit={input=>{const error=addBinding(input);if(error)setDialogError(error);else setDialog(null);return error;}}/>
  </ModalDialog>}
  {dialog?.kind==='activate'&&<ModalDialog title="切换生效版本" subtitle={`将当前生效版本切换到 ${versionLabel(dialog.version)}。`} onClose={()=>{if(!busy)setDialog(null);}}>
   <form className="ols-dialog-form" onSubmit={event=>{event.preventDefault();void submitActivation(dialog.version,dialog.activeRevision);}}>
    <p className="ols-hint">此操作只移动生效指针，不会修改或删除任何已发布版本；切换后仍可随时切回其它已发布版本。</p>
    {dialogError&&<div className="ols-alert ols-alert--error" role="alert" data-ols="activate-error">{dialogError}</div>}
    <footer><button type="button" className="ols-btn ols-btn--ghost" disabled={busy} onClick={()=>setDialog(null)}>取消</button><button type="submit" className="ols-btn ols-btn--primary" data-ols="confirm-activate" disabled={busy||!canWrite}>{busy?'正在切换…':'确认设为生效版本'}</button></footer>
   </form>
  </ModalDialog>}
  {confirm&&<ModalDialog title={confirm.title} subtitle={confirm.message} onClose={()=>setConfirm(null)}>
   <div className="ols-dialog-form" data-ols="confirm-dialog">
    <div className="ols-confirm-summary"><strong>此操作尚未保存到服务器</strong><span>确认后写入当前草稿；保存前可使用「撤销」恢复到操作前状态，已保存的服务器草稿不会受影响。</span></div>
    <footer><button type="button" className="ols-btn" data-ols="confirm-cancel" onClick={()=>setConfirm(null)}>取消</button><button type="button" className={`ols-btn ${confirm.danger?'ols-btn--danger-solid':'ols-btn--primary'}`} data-ols="confirm-accept" onClick={()=>{const accept=confirm.onConfirm;setConfirm(null);accept();}}>{confirm.confirmLabel}</button></footer>
   </div>
  </ModalDialog>}
 </div>;
}

function ModalDialog(
{title,subtitle,onClose,children}:{title:string;subtitle:string;onClose:()=>void;children:React.ReactNode}){
 useEffect(()=>{const onKey=(event:Event)=>{if((event as KeyboardEvent).key==='Escape')onClose();};const target:EventTarget=typeof document!=='undefined'?document:window;target.addEventListener('keydown',onKey);return()=>target.removeEventListener('keydown',onKey);},[onClose]);
 return <div className="ols-dialog-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget)onClose();}}><div className="ols-dialog" role="dialog" aria-modal="true" aria-label={title}><header><div><h2>{title}</h2><p>{subtitle}</p></div><button type="button" className="ols-dialog-close" aria-label="关闭" onClick={onClose}>×</button></header>{children}</div></div>;
}

function OntologyCard({summary,onOpen}:{summary:CatalogSummary;onOpen:(row:TypeDirectoryRow)=>void}){
 const pending=!summary.loaded;
 const failed=pending&&summary.failed===true;
 return <button type="button" className={`ols-ontology-card${pending?' is-loading':''}`} data-ols="ontology-card" data-model-id={summary.row.modelId} data-loaded={pending?'false':'true'} data-summary-state={summary.loaded?'ready':failed?'unavailable':'loading'} onClick={()=>onOpen(summary.row)}>
  <span className="ols-card-top"><strong>{summary.name}</strong><span className={`ols-badge ols-badge--${summary.status==='published'?'published':'draft'}`}>{statusLabel(summary.status)}</span></span>
  <span className="ols-card-desc">{summary.description||(failed?'暂时无法读取本体说明。':pending?'正在读取本体说明…':'尚未填写本体说明。')}</span>
  <span className="ols-card-meta"><span>{versionLabel(summary.version)}</span>{pending?<span className="ols-card-pending">{failed?'暂时无法读取对象结构':'读取对象结构…'}</span>:<><span>{summary.objectCount} 对象类型</span><span>{summary.relationCount} 关系</span><span>{summary.interfaceCount} 接口</span></>}</span>
  <span className="ols-card-foot"><code>{summary.row.modelId}</code><span>进入本体 →</span></span>
 </button>;
}

function OntologyForm({rows,error,onSubmit}:{rows:TypeDirectoryRow[];error:string;onSubmit:(values:{name:string;modelId:string;domain:string;description:string;objectName:string})=>void}){
 const [name,setName]=useState('');const [modelId,setModelId]=useState(()=>`ontology-${Date.now().toString(36)}`);const [domain,setDomain]=useState<string>(OTHER_DOMAIN);const [description,setDescription]=useState('');const [objectName,setObjectName]=useState('');
 void rows;
 return <form className="ols-dialog-form" onSubmit={event=>{event.preventDefault();onSubmit({name,modelId,domain,description,objectName});}}>
  <label>本体名称<input autoFocus value={name} onChange={event=>setName(event.target.value)} placeholder="例如：设备运维本体"/></label>
  <div className="ols-form-grid"><label>本体标识<input value={modelId} onChange={event=>setModelId(event.target.value)} placeholder="ontology-equipment-ops"/><small>以 ontology- 开头，ASCII 标识，创建后不可更换。</small></label><label>所属业务领域<input list="ols-domain-options" value={domain} onChange={event=>setDomain(event.target.value)}/><datalist id="ols-domain-options">{DOMAIN_DEFS.map(item=><option key={item.id} value={item.name}/>)}</datalist></label></div>
  <label>本体说明<textarea rows={2} value={description} onChange={event=>setDescription(event.target.value)} placeholder="这个本体管理哪些业务对象与关系？"/></label>
  <label>初始对象类型<input value={objectName} onChange={event=>setObjectName(event.target.value)} placeholder={name.trim()?`${name.trim()}核心对象`:'例如：设备'}/><small>创建后可在工作室继续添加更多对象类型。</small></label>
  {error&&<div className="ols-alert ols-alert--error" role="alert">{error}</div>}
  <footer><button type="button" className="ols-btn" onClick={()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))}>取消</button><button type="submit" className="ols-btn ols-btn--primary" data-ols="create-ontology-submit">创建并进入工作室</button></footer>
 </form>;
}

function ObjectForm({error,onSubmit}:{error:string;onSubmit:(name:string,id:string,key:string,description:string)=>void}){
 const [name,setName]=useState('');const [id,setId]=useState('');const [key,setKey]=useState('');const [description,setDescription]=useState('');
 return <form className="ols-dialog-form" onSubmit={event=>{event.preventDefault();onSubmit(name,id,key,description);}}>
  <label>对象类型名称<input autoFocus value={name} onChange={event=>setName(event.target.value)} placeholder="例如：设备、工单、技术员"/></label>
  <div className="ols-form-grid"><label>对象标识（可选）<input value={id} onChange={event=>setId(event.target.value)} placeholder="留空自动生成 obj-…"/></label><label>英文 key（可选）<input value={key} onChange={event=>setKey(event.target.value)} placeholder="留空自动生成"/></label></div>
  <label>说明<textarea rows={2} value={description} onChange={event=>setDescription(event.target.value)} placeholder="该对象类型代表什么业务实体？"/></label>
  {error&&<div className="ols-alert ols-alert--error" role="alert">{error}</div>}
  <footer><button type="button" className="ols-btn" onClick={()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))}>取消</button><button type="submit" className="ols-btn ols-btn--primary" data-ols="create-object-submit">添加对象类型</button></footer>
 </form>;
}

function InterfaceForm({error,onSubmit}:{error:string;onSubmit:(name:string,description:string)=>void}){
 const [name,setName]=useState('');const [description,setDescription]=useState('');
 return <form className="ols-dialog-form" onSubmit={event=>{event.preventDefault();onSubmit(name,description);}}>
  <label>接口名称<input autoFocus value={name} onChange={event=>setName(event.target.value)} placeholder="例如：可维护、可调度"/></label>
  <label>接口说明<textarea rows={2} value={description} onChange={event=>setDescription(event.target.value)} placeholder="实现该接口的对象需要具备哪些共同属性？"/></label>
  {error&&<div className="ols-alert ols-alert--error" role="alert">{error}</div>}
  <footer><button type="button" className="ols-btn" onClick={()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))}>取消</button><button type="submit" className="ols-btn ols-btn--primary" data-ols="create-interface-submit">添加接口</button></footer>
 </form>;
}

function RelationForm({objects,error,onSubmit}:{objects:OntologyObject[];error:string;onSubmit:(name:string,from:string,to:string,cardinality:string,description:string)=>void}){
 const [name,setName]=useState('');const [from,setFrom]=useState(objects[0]?.id??'');const [to,setTo]=useState(objects[1]?.id??objects[0]?.id??'');const [cardinality,setCardinality]=useState('1:n');const [description,setDescription]=useState('');
 return <form className="ols-dialog-form" onSubmit={event=>{event.preventDefault();onSubmit(name,from,to,cardinality,description);}}>
  <label>关系名称<input autoFocus value={name} onChange={event=>setName(event.target.value)} placeholder="例如：包含工单、由…负责"/></label>
  <div className="ols-form-grid"><label>起点对象<select value={from} onChange={event=>setFrom(event.target.value)}>{objects.map(object=><option key={object.id} value={object.id}>{object.name}</option>)}</select></label><label>终点对象<select value={to} onChange={event=>setTo(event.target.value)}>{objects.map(object=><option key={object.id} value={object.id}>{object.name}</option>)}</select></label><label>基数<select value={cardinality} onChange={event=>setCardinality(event.target.value)}>{['1:1','1:n','n:1','n:n'].map(value=><option key={value} value={value}>{value}</option>)}</select></label></div>
  <label>说明<textarea rows={2} value={description} onChange={event=>setDescription(event.target.value)} placeholder="关系在业务中的含义。"/></label>
  {error&&<div className="ols-alert ols-alert--error" role="alert">{error}</div>}
  <footer><button type="button" className="ols-btn" onClick={()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))}>取消</button><button type="submit" className="ols-btn ols-btn--primary" data-ols="create-relation-submit">添加关系类型</button></footer>
 </form>;
}

function ActionForm({objects,error,onSubmit}:{objects:OntologyObject[];error:string;onSubmit:(name:string,objectId:string,description:string)=>void}){
 const [name,setName]=useState('');const [objectId,setObjectId]=useState(objects[0]?.id??'');const [description,setDescription]=useState('');
 return <form className="ols-dialog-form" onSubmit={event=>{event.preventDefault();onSubmit(name,objectId,description);}}>
  <label>动作名称<input autoFocus value={name} onChange={event=>setName(event.target.value)} placeholder="例如：报修、指派技术员"/></label>
  <label>绑定对象类型<select value={objectId} onChange={event=>setObjectId(event.target.value)}>{objects.map(object=><option key={object.id} value={object.id}>{object.name}</option>)}</select></label>
  <label>说明<textarea rows={2} value={description} onChange={event=>setDescription(event.target.value)} placeholder="这个动作对对象做了什么？"/></label>
  {error&&<div className="ols-alert ols-alert--error" role="alert">{error}</div>}
  <footer><button type="button" className="ols-btn" onClick={()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))}>取消</button><button type="submit" className="ols-btn ols-btn--primary" data-ols="create-action-submit">添加动作</button></footer>
 </form>;
}

function VersionForm({current,error,onSubmit}:{current:string;error:string;onSubmit:(version:string)=>void}){
 const [version,setVersion]=useState(()=>{const match=/^v?(\d+)\.(\d+)/i.exec(current);return match?`${match[1]}.${Number(match[2])+1}`:'1.1';});
 return <form className="ols-dialog-form" onSubmit={event=>{event.preventDefault();onSubmit(version);}}>
  <label>新版本号<input autoFocus value={version} onChange={event=>setVersion(event.target.value)} placeholder="1.1"/><small>须与当前版本 {versionLabel(current)} 不同；新版本初始为未保存草稿。</small></label>
  {error&&<div className="ols-alert ols-alert--error" role="alert">{error}</div>}
  <footer><button type="button" className="ols-btn" onClick={()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))}>取消</button><button type="submit" className="ols-btn ols-btn--primary" data-ols="create-version-submit">创建版本</button></footer>
 </form>;
}
