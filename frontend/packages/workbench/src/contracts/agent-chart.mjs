/**
 * @typedef {{kind:'ontology-object',objectId:string}|{kind:'object-instance',objectId:string,typeId:string}} ChartTarget
 * @typedef {{label:string,value:number,target?:ChartTarget}} ChartPoint
 * @typedef {{kind:'ontology-model',label:string,revision:number,readAt:string}|{kind:'provided',label:string}|{kind:'object-type',label:string,typeId:string,typeVersion:string,digest:string,revision:number,readAt:string,totalRows:number,scannedRows:number,complete:boolean}} ChartSource
 * @typedef {{schemaVersion:1,kind:'metaontoos-chart',chart:'bar'|'line'|'pie',title:string,unit:string,points:ChartPoint[],source:ChartSource}} AgentChart
 */
const chartKinds=new Set(['bar','line','pie']);
export const chartToolNames=Object.freeze(['metaontoos_ontology_chart','metaontoos_show_chart','metaontoos_object_chart']);
const fail=()=>{throw new Error('图表数据格式无效、超出限制或包含不支持的字段。');};
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
function keys(value,required,optional=[]){if(!record(value)||Reflect.ownKeys(value).length!==Object.keys(value).length||required.some(key=>!Object.hasOwn(value,key))||Object.keys(value).some(key=>!required.includes(key)&&!optional.includes(key)))fail();}
function text(value,max,empty=false){if(typeof value!=='string'||value.length>max||(!empty&&!value.trim())||/[\x00-\x1f\x7f]/.test(value))fail();return value;}
export const validChartObjectId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(value);
const validTypeVersion=value=>typeof value==='string'&&/^[A-Za-z0-9_.-]{1,128}$/.test(value);
const safeCount=value=>Number.isSafeInteger(value)&&value>=0&&value<=10000000;

/** Validate both live output and persisted replay; never return the caller's mutable graph. @returns {AgentChart} */
export function validateAgentChart(value){
 keys(value,['schemaVersion','kind','chart','title','unit','points','source']);
 if(value.schemaVersion!==1||value.kind!=='metaontoos-chart'||!chartKinds.has(value.chart))fail();
 text(value.title,200);text(value.unit,40,true);
 if(!Array.isArray(value.points)||value.points.length>50)fail();
 const source=value.source;
 if(source?.kind==='ontology-model'){
  keys(source,['kind','label','revision','readAt']);
  if(!Number.isSafeInteger(source.revision)||source.revision<0||typeof source.readAt!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(source.readAt)||!Number.isFinite(Date.parse(source.readAt))||new Date(source.readAt).toISOString()!==source.readAt)fail();
 }else if(source?.kind==='provided')keys(source,['kind','label']);
 else if(source?.kind==='object-type'){
  // A verified entity chart is bound to one object type version and states exactly how much of the
  // authorized instance set it covered. A partial scan must never present itself as the full set.
  keys(source,['kind','label','typeId','typeVersion','digest','revision','readAt','totalRows','scannedRows','complete']);
  if(!validChartObjectId(source.typeId)||!validTypeVersion(source.typeVersion)||typeof source.digest!=='string'||!/^[a-f0-9]{64}$/.test(source.digest))fail();
  if(!Number.isSafeInteger(source.revision)||source.revision<0||typeof source.readAt!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(source.readAt)||!Number.isFinite(Date.parse(source.readAt))||new Date(source.readAt).toISOString()!==source.readAt)fail();
  if(!safeCount(source.totalRows)||!safeCount(source.scannedRows)||source.scannedRows>source.totalRows||typeof source.complete!=='boolean'||source.complete&&source.scannedRows!==source.totalRows)fail();
 }else fail();
 text(source.label,500);
 for(const point of value.points){
  keys(point,['label','value'],['target']);text(point.label,120);
  if(typeof point.value!=='number'||!Number.isFinite(point.value)||Math.abs(point.value)>1e15||value.chart==='pie'&&point.value<0)fail();
  if(Object.hasOwn(point,'target')){
   if(source.kind==='ontology-model'){keys(point.target,['kind','objectId']);if(point.target.kind!=='ontology-object'||!validChartObjectId(point.target.objectId))fail();}
   else if(source.kind==='object-type'){keys(point.target,['kind','objectId','typeId']);if(point.target.kind!=='object-instance'||!validChartObjectId(point.target.objectId)||point.target.typeId!==source.typeId)fail();}
   else fail();
  }
 }
 if(new TextEncoder().encode(JSON.stringify(value)).byteLength>24*1024)fail();
 return JSON.parse(JSON.stringify(value));
}

/** Platform-model values and targets are calculated from this one authorized read. @returns {AgentChart} */
export function ontologyChart(snapshot,args,readAt=new Date().toISOString()){
 keys(args,['chart','metric'],['objectIds']);
 if(!chartKinds.has(args.chart)||!['properties','relations'].includes(args.metric))fail();
 if(snapshot?.source!=='database'||snapshot?.schemaVersion!==1||!Number.isSafeInteger(snapshot.revision)||snapshot.revision<0||!Array.isArray(snapshot.model?.working?.objects)||!Array.isArray(snapshot.model.working.relations))fail();
 const {objects,relations}=snapshot.model.working,ids=new Set();
 for(const object of objects){if(!validChartObjectId(object?.id)||ids.has(object.id)||!Array.isArray(object.properties))fail();text(object.name,120);ids.add(object.id);}
 for(const relation of relations)if(!record(relation)||!validChartObjectId(relation.from)||!validChartObjectId(relation.to))fail();
  if(args.objectIds!==undefined&&(!Array.isArray(args.objectIds)||!args.objectIds.length||args.objectIds.length>50||new Set(args.objectIds).size!==args.objectIds.length||args.objectIds.some(id=>!validChartObjectId(id)||!ids.has(id))))throw new Error('请选择当前有权查看且仍存在的本体。');
 const selected=args.objectIds?objects.filter(object=>args.objectIds.includes(object.id)):objects;
 const label=args.metric==='properties'?'属性数量':'关系数量',limited=selected.length>50;
 return validateAgentChart({schemaVersion:1,kind:'metaontoos-chart',chart:args.chart,title:`各对象${label}${limited?`（前50个 / 共${selected.length}个）`:''}`,unit:'个',
  points:selected.slice(0,50).map(object=>({label:object.name,value:args.metric==='properties'?object.properties.length:relations.filter(relation=>relation.from===object.id||relation.to===object.id).length,target:{kind:'ontology-object',objectId:object.id}})),
  source:{kind:'ontology-model',label:`本体草稿 · ${label}`,revision:snapshot.revision,readAt}});
}

/** User/Agent data carries no authority to navigate to a business object. @returns {AgentChart} */
export function providedChart(args){
 keys(args,['chart','title','unit','source','points']);
 if(!Array.isArray(args.points))fail();
 for(const point of args.points)keys(point,['label','value']);
 return validateAgentChart({schemaVersion:1,kind:'metaontoos-chart',chart:args.chart,title:args.title,unit:args.unit,points:args.points,source:{kind:'provided',label:args.source}});
}

/** Read only our completed tool records, including PTC descendants, never model prose. @returns {{callId:string,chart:AgentChart}[]} */
export function chartsFromToolData(data){
 const result=[],seen=new Set();let visited=0;
 function visit(block,depth){
  if(!record(block)||depth>12||++visited>2000)return;
  if(block.kind==='tool-result'&&block.isError===false&&chartToolNames.includes(block.name)&&typeof block.callId==='string'&&!seen.has(block.callId)){
   try{const chart=validateAgentChart(block.meta?.metaontoosChart);const expected=block.name==='metaontoos_ontology_chart'?'ontology-model':block.name==='metaontoos_show_chart'?'provided':block.name==='metaontoos_object_chart'?'object-type':null;if(chart.source.kind!==expected)return;seen.add(block.callId);result.push({callId:block.callId,chart});}catch{/* Other or malformed tools keep the official fallback. */}
  }
  if(Array.isArray(block.subCalls))for(const child of block.subCalls)visit(child,depth+1);
 }
 if(Array.isArray(data))for(const item of data)visit(item?.root,0);
 return result;
}
export function ontologyObjectHash(objectId){if(!validChartObjectId(objectId))fail();return '#ontology-object='+encodeURIComponent(objectId);}
export function ontologyObjectFromHash(hash){if(typeof hash!=='string'||!hash.startsWith('#ontology-object='))return undefined;try{const id=decodeURIComponent(hash.slice('#ontology-object='.length));return validChartObjectId(id)?id:undefined;}catch{return undefined;}}
/** Phase 3 deep link into the data center's business-object page (read-only object instances). */
export function businessObjectHash(objectId){if(!validChartObjectId(objectId))fail();return '#data-object='+encodeURIComponent(objectId);}
export function businessObjectFromHash(hash){if(typeof hash!=='string'||!hash.startsWith('#data-object='))return undefined;try{const id=decodeURIComponent(hash.slice('#data-object='.length));return validChartObjectId(id)?id:undefined;}catch{return undefined;}}
