import {readOntologyApiConfig,sessionCookieHeader} from './ontology-api-host.mjs';
import {readRequestBody,closeIncompleteRequest,finishOversizedRequest} from './recognition-body.mjs';

const prefix='/metaontoos-platform/data-api';
const requestBytes=16*1024,metadataProposalBytes=24*1024,importBytes=24*1024*1024,operationBytes=64*1024,platformRecordBytes=64*1024,modelImpactBytes=512*1024,responseBytes=2*1024*1024;
const requestJsonDepth=32,responseJsonDepth=requestJsonDepth+8;
const identityHeader=/^(?:x-(?:account|user|workspace|operator|principal|tenant|role)(?:-|$)|x-forwarded-|forwarded$)/i;
const identityFields=new Set(['workspace','workspaceid','account','accountid','user','userid','operator','operatorid','principal','principalid','tenant','tenantid','role','roles','identity','capabilities']);
const uuid='[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
const operation='op_[a-z0-9]{4,32}';
const uuidValue=new RegExp('^'+uuid+'$');
const integrationRoutes=[
 [/^\/integration\/connectors$/,['GET']],
 [/^\/integration\/connectors\/postgresql\/spec$/,['POST']],
 [/^\/integration\/connectors\/postgresql\/sources$/,['GET','POST']],
 [new RegExp('^/integration/connectors/postgresql/sources/'+uuid+'$'),['PUT']],
 [new RegExp('^/integration/connectors/postgresql/sources/'+uuid+'/(?:check|discover)$'),['POST']],
 [/^\/integration\/sources$/,['GET','POST']],
 [new RegExp('^/integration/sources/'+uuid+'$'),['PUT']],
 [new RegExp('^/integration/sources/'+uuid+'/inspect$'),['POST']],
 [new RegExp('^/integration/sources/'+uuid+'/operations/'+operation+'/invoke$'),['POST'],'sourceOperationInvoke'],
 [new RegExp('^/integration/sources/'+uuid+'/operations/'+operation+'/receipts$'),['GET'],'sourceOperationReceipts'],
 [new RegExp('^/integration/sources/'+uuid+'/operations/'+operation+'/receipts/'+uuid+'$'),['GET'],'sourceOperationReceipt'],
 [new RegExp('^/integration/sources/'+uuid+'/operations/'+operation+'/reconcile$'),['POST'],'sourceOperationReconcile'],
 [/^\/integration\/datasets$/,['GET','POST']],
 [/^\/integration\/schedules$/,['GET']],
 [/^\/integration\/schedules\/run$/,['POST']],
 [/^\/integration\/schedules\/dispatches$/,['GET'],'integrationDispatches'],
 [/^\/integration\/schedules\/dispatches\/retry$/,['POST'],'integrationDispatchRetry'],
 [new RegExp('^/integration/schedules/[a-f0-9]{64}/cancel$'),['POST'],'integrationScheduleCancel'],
 [/^\/integration\/datasets\/[a-f0-9]{64}$/,['GET','PUT']],
 [/^\/integration\/datasets\/[a-f0-9]{64}\/runs$/,['POST']],
 [/^\/integration\/datasets\/[a-f0-9]{64}\/rows$/,['GET'],'integrationRows'],
 [/^\/integration\/datasets\/[a-f0-9]{64}\/partitions$/,['GET'],'integrationPartitions'],
 [/^\/integration\/datasets\/[a-f0-9]{64}\/backfills$/,['GET','POST'],'integrationBackfills'],
 [/^\/integration\/backfills$/,['GET'],'integrationBackfills'],
 [new RegExp('^/integration/backfills/'+uuid+'$'),['GET']],
 [new RegExp('^/integration/backfills/'+uuid+'/(?:retry|cancel)$'),['POST'],'integrationBackfillAction'],
 [/^\/integration\/datasets\/[a-f0-9]{64}\/quality-checks$/,['GET','POST']],
 [/^\/integration\/datasets\/[a-f0-9]{64}\/slo-evaluations$/,['GET','POST']],
 [/^\/integration\/runs$/,['GET'],'integrationRuns'],
 [new RegExp('^/integration/runs/'+uuid+'/evidence$'),['GET']],
 [new RegExp('^/integration/runs/'+uuid+'$'),['GET']],
 [new RegExp('^/integration/runs/'+uuid+'/(?:cancel|resume)$'),['POST']],
 // OpenLineage outbox: bounded list/export and one fixed replay action. Export is matched before
 // the id route so the literal path never falls through to a detail read.
 [/^\/integration\/events$/,['GET'],'integrationEvents'],
 [/^\/integration\/events\/export$/,['GET'],'integrationEventExport'],
 [new RegExp('^/integration/events/'+uuid+'$'),['GET'],'integrationEvent'],
 [new RegExp('^/integration/events/'+uuid+'/replay$'),['POST'],'integrationEventReplay'],
 [/^\/integration\/imports$/,['POST'],'integrationImport'],
 // Metadata change governance: proposals plus the append-only log and derived projection.
 [/^\/metadata-changes\/proposals$/,['GET','POST'],'metadataProposals'],
 [new RegExp('^/metadata-changes/proposals/'+uuid+'$'),['GET'],'metadataProposal'],
 [new RegExp('^/metadata-changes/proposals/'+uuid+'/(?:approve|reject|apply)$'),['POST'],'metadataProposalAction'],
 [/^\/metadata-changes\/rebuild$/,['POST'],'metadataRebuild'],
 [/^\/metadata-changes\/log$/,['GET'],'metadataLog'],
 [new RegExp('^/metadata-changes/log/'+uuid+'/replay$'),['POST'],'metadataLogReplay'],
 [/^\/metadata-changes\/projects$/,['GET'],'metadataProjects'],
];
const utf8=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});

function validSemanticId(value){
 if(typeof value!=='string'||!value||value.length>128||value.trim()!==value||value==='.'||value==='..'||/[\p{Cc}\p{Cs}%\\]/u.test(value))return false;
 return true;
}
function validAssetId(id){
 if(id.length>1500)return false;
 if(/^[a-f0-9]{64}\.d$/.test(id))return true;
 const match=/^[a-f0-9]{64}\.t\.([A-Za-z0-9_-]+)$/.exec(id);
 if(!match)return false;
 try{
  const bytes=Buffer.from(match[1],'base64url'),sheet=utf8.decode(bytes);
  return sheet.length>0&&sheet.length<=200&&!sheet.includes('\0')&&Buffer.from(sheet,'utf8').toString('base64url')===match[1];
 }catch{return false;}
}
function route(path){
 for(const [pattern,methods,kind='integration']of integrationRoutes)if(pattern.test(path))return {kind,methods};
 // Platform record maintenance is a fixed data-center surface: type/object identity only, and the
 // kernel write path behind it. Unknown shapes fall through to 404 instead of a generic proxy.
 const recordHistory=/^\/records\/([^/]+)\/([^/]+)\/history$/.exec(path);
 if(recordHistory&&validSemanticId(recordHistory[1])&&validSemanticId(recordHistory[2]))return {kind:'platformRecordHistory',methods:['GET']};
 const record=/^\/records\/([^/]+)\/([^/]+)$/.exec(path);
 if(record&&validSemanticId(record[1])&&validSemanticId(record[2]))return {kind:'platformRecord',methods:['GET','DELETE']};
 const recordWrite=/^\/records\/([^/]+)$/.exec(path);
 if(recordWrite&&validSemanticId(recordWrite[1]))return {kind:'platformRecordWrite',methods:['POST']};
 // In-app notification inbox: bounded list and fixed acknowledgement actions only.
 if(path==='/notifications')return {kind:'notifications',methods:['GET']};
 if(path==='/notifications/read-all')return {kind:'notificationReadAll',methods:['POST']};
 const notificationAction=new RegExp('^/notifications/'+uuid+'/(?:read|dismiss)$').exec(path);
 if(notificationAction)return {kind:'notificationAction',methods:['POST']};
 if(path==='/registrations')return {kind:'registration',methods:['POST']};
 if(path==='/assets')return {kind:'catalog',methods:['GET']};
 if(path==='/operations')return {kind:'operations',methods:['GET']};
 if(path==='/governance')return {kind:'governance',methods:['GET']};
 if(path==='/service-calls')return {kind:'service-calls',methods:['GET']};
 // Model-level publish impact: read-only comparison of a candidate definition against existing runs.
 if(path==='/impact/model')return {kind:'modelImpact',methods:['POST']};
 if(path==='/columnar')return {kind:'columnar',methods:['GET','POST']};
 if(path==='/compute/definitions')return {kind:'computeDefinitions',methods:['GET','POST']};
 const computeDefinitionRun=new RegExp('^/compute/definitions/'+uuid+'/runs$').exec(path);
 if(computeDefinitionRun)return {kind:'computeRunCreate',methods:['POST']};
 const computeDefinition=new RegExp('^/compute/definitions/'+uuid+'$').exec(path);
 if(computeDefinition)return {kind:'computeDefinition',methods:['GET','PUT','DELETE']};
 if(path==='/compute/runs')return {kind:'computeRuns',methods:['GET']};
 const computeRun=new RegExp('^/compute/runs/'+uuid+'$').exec(path);
 if(computeRun)return {kind:'computeRunDetail',methods:['GET']};
 if(path==='/services')return {kind:'dataServices',methods:['GET','POST']};
 const serviceAction=new RegExp('^/services/'+uuid+'/(?:publish|retire)$').exec(path);
 if(serviceAction)return {kind:'serviceAction',methods:['POST']};
 const serviceConsumers=new RegExp('^/services/'+uuid+'/consumers$').exec(path);
 if(serviceConsumers)return {kind:'serviceConsumers',methods:['GET','POST']};
 const serviceConsumerAction=new RegExp('^/services/'+uuid+'/consumers/[A-Za-z0-9][A-Za-z0-9._@-]{0,199}/(?:approve|revoke)$').exec(path);
 if(serviceConsumerAction)return {kind:'serviceConsumerAction',methods:['POST']};
 const serviceInvoke=new RegExp('^/services/'+uuid+'/invoke$').exec(path);
 if(serviceInvoke)return {kind:'serviceInvoke',methods:['POST']};
 const serviceInvocations=new RegExp('^/services/'+uuid+'/invocations$').exec(path);
 if(serviceInvocations)return {kind:'serviceInvocations',methods:['GET']};
 const service=new RegExp('^/services/'+uuid+'$').exec(path);
 if(service)return {kind:'dataService',methods:['GET','PUT']};
 if(path==='/metrics')return {kind:'metricDefinitions',methods:['GET','POST']};
 const metricDiff=new RegExp('^/metrics/'+uuid+'/versions/([1-9][0-9]{0,5})/diff/([1-9][0-9]{0,5})$').exec(path);
 if(metricDiff)return {kind:'metricDiff',methods:['GET']};
 const metricVersions=new RegExp('^/metrics/'+uuid+'/versions$').exec(path);
 if(metricVersions)return {kind:'metricVersions',methods:['GET']};
 const metricVersion=new RegExp('^/metrics/'+uuid+'/versions/([1-9][0-9]{0,5})$').exec(path);
 if(metricVersion)return {kind:'metricVersion',methods:['GET']};
 const metricQuery=new RegExp('^/metrics/'+uuid+'/query$').exec(path);
 if(metricQuery)return {kind:'metricQuery',methods:['POST']};
 const metricConsistency=new RegExp('^/metrics/'+uuid+'/consistency$').exec(path);
 if(metricConsistency)return {kind:'metricConsistency',methods:['POST']};
 const metric=new RegExp('^/metrics/'+uuid+'$').exec(path);
 if(metric)return {kind:'metricDefinition',methods:['GET','PUT']};
 const columnarVerify=/^\/columnar\/([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\/verify$/.exec(path);
 if(columnarVerify)return {kind:'columnarVerify',methods:['POST']};
 const columnarDelete=/^\/columnar\/([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/.exec(path);
 if(columnarDelete)return {kind:'columnarDelete',methods:['DELETE']};
 const columnarQuery=/^\/columnar\/([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\/query$/.exec(path);
 if(columnarQuery)return {kind:'columnarQuery',methods:['POST']};
 const match=/^\/assets\/([^/]+)(\/rows|\/query|\/favorite|\/versions|\/columnar|\/impact)?$/.exec(path);
 if(!match)return undefined;
 // Impact analysis also accepts a 64-hex integration dataset id; every other asset route needs the full identity.
 if(match[2]==='/impact'&&/^[a-f0-9]{64}$/.test(match[1]))return {kind:'impact',methods:['GET']};
 if(!validAssetId(match[1]))return undefined;
 if(match[2]==='/favorite')return {kind:'favorite',methods:['POST']};
 if(match[2]==='/query')return {kind:'query',methods:['POST']};
 if(match[2]==='/columnar')return {kind:'columnarExport',methods:['POST']};
 if(match[2]==='/versions')return {kind:'asset',methods:['GET']};
 if(match[2]==='/impact')return {kind:'impact',methods:['GET']};
 return match[2]?{kind:'rows',methods:['GET']}:{kind:'asset',methods:['GET','PUT']};
}
function validQuery(kind,raw,method){
 if(kind==='platformRecord'||kind==='platformRecordHistory')return !raw;
 if(kind==='metadataProposals'||kind==='metadataLog'||kind==='metadataProjects'){
  if(!raw)return true;
  const query=new URLSearchParams(raw),allowed=kind==='metadataProposals'?['limit','cursor','targetKind','targetId','status']:kind==='metadataLog'?['limit','cursor','targetKind','targetId']:['limit','targetKind','targetId'];
  const max=kind==='metadataProjects'?1000:kind==='metadataProposals'?100:100;
  if(query.toString()!==raw||query.size<1||query.size>allowed.length)return false;
  for(const [key,value]of query){
   if(!allowed.includes(key)||query.getAll(key).length!==1)return false;
   if(key==='limit'&&(!/^[1-9][0-9]*$/.test(value)||!Number.isSafeInteger(Number(value))||Number(value)>max))return false;
   if(key==='cursor'&&!/^[A-Za-z0-9_-]{1,200}$/.test(value))return false;
   if(key==='targetKind'&&value!=='dataset')return false;
   if(key==='targetId'&&!/^[a-f0-9]{64}$/.test(value))return false;
   if(key==='status'&&!['draft','submitted','approved','rejected','applied'].includes(value))return false;
  }
  return !(query.has('targetKind')!==query.has('targetId'));
 }
 if(method!=='GET'||kind==='asset'||kind==='favorite'||kind==='integration'||kind==='integrationImport'||kind==='columnarVerify'||kind==='columnarDelete'
  ||kind==='computeDefinitions'||kind==='computeDefinition'||kind==='computeRunDetail'||kind==='sourceOperationReceipt'
  ||kind==='metricDefinitions'||kind==='metricDefinition'||kind==='metricVersions'||kind==='metricVersion'||kind==='metricDiff'
  ||kind==='dataServices'||kind==='dataService'||kind==='serviceConsumers'||kind==='integrationEvent'||kind==='metadataProposal')return false;
 if(kind==='notifications'){
  if(!raw)return true;
  const query=new URLSearchParams(raw);
  if(query.toString()!==raw||query.size<1||query.size>4)return false;
  for(const [key,value]of query){
   if(!['limit','status','kind','cursor'].includes(key)||query.getAll(key).length!==1)return false;
   if(key==='limit'&&(!/^[1-9][0-9]*$/.test(value)||!Number.isSafeInteger(Number(value))||Number(value)>100))return false;
   if(key==='status'&&!['unread','read','dismissed'].includes(value))return false;
   if(key==='kind'&&!['run-failed','dataset-stale','quality-failed'].includes(value))return false;
   if(key==='cursor'&&!/^[A-Za-z0-9_-]{1,200}$/.test(value))return false;
  }
  return true;
 }
 if(kind==='integrationEvents'||kind==='integrationEventExport'){
  if(!raw)return true;
  const query=new URLSearchParams(raw),max=kind==='integrationEvents'?100:500;
  if(query.toString()!==raw||query.size<1||query.size>5)return false;
  for(const [key,value]of query){
   if(!['limit','type','aggregateKind','status','cursor'].includes(key)||query.getAll(key).length!==1)return false;
   if(key==='limit'&&(!/^[1-9][0-9]*$/.test(value)||!Number.isSafeInteger(Number(value))||Number(value)>max))return false;
   if(key==='type'&&!['START','RUNNING','COMPLETE','FAIL','ABORT','DATASET'].includes(value))return false;
   if(key==='aggregateKind'&&!['run','dataset','backfill'].includes(value))return false;
   if(key==='status'&&!['pending','delivered','failed'].includes(value))return false;
   if(key==='cursor'&&!/^[A-Za-z0-9_-]{1,200}$/.test(value))return false;
  }
  return true;
 }
 if(kind==='serviceInvocations'){
  if(!raw)return true;
  const query=new URLSearchParams(raw);
  if(query.toString()!==raw||query.size<1||query.size>6)return false;
  for(const [key,value]of query){
   if(!['page','pageSize','from','to','consumerId','status'].includes(key)||query.getAll(key).length!==1)return false;
   if(['page','pageSize'].includes(key)&&(!/^[1-9][0-9]*$/.test(value)||!Number.isSafeInteger(Number(value))||Number(value)>(key==='page'?1000000:100)))return false;
   if(['from','to'].includes(key)&&!Number.isFinite(Date.parse(value)))return false;
   if(key==='consumerId'&&!/^[A-Za-z0-9][A-Za-z0-9._@-]{0,199}$/.test(value))return false;
   if(key==='status'&&!['succeeded','failed','denied','quota_exceeded'].includes(value))return false;
  }
  return true;
 }
 if(kind==='integrationDispatches'){
  if(!raw)return true;
  const query=new URLSearchParams(raw);
  if(query.toString()!==raw||query.size<1||query.size>4)return false;
  for(const [key,value]of query){
   if(!['page','pageSize','datasetId','state'].includes(key)||query.getAll(key).length!==1)return false;
   if(['page','pageSize'].includes(key)&&(!/^[1-9][0-9]*$/.test(value)||!Number.isSafeInteger(Number(value))||Number(value)>(key==='page'?1000000:50)))return false;
   if(key==='datasetId'&&!/^[a-f0-9]{64}$/.test(value))return false;
   if(key==='state'&&!['pending','leased','running','succeeded','failed','cancelled'].includes(value))return false;
  }
  return true;
 }
 if(kind==='integrationPartitions'||kind==='integrationBackfills'){
  if(!raw)return true;
  const query=new URLSearchParams(raw),max=kind==='integrationPartitions'?100:50;
  if(query.toString()!==raw||query.size<1||query.size>2)return false;
  for(const [key,value]of query){
   if(!['page','pageSize'].includes(key)||query.getAll(key).length!==1)return false;
   if(!/^[1-9][0-9]*$/.test(value)||!Number.isSafeInteger(Number(value))||Number(value)>(key==='page'?1000000:max))return false;
  }
  return true;
 }
 if(kind==='computeRuns'){
  if(!raw)return true;
  const query=new URLSearchParams(raw);
  if(query.toString()!==raw||query.size<1||query.size>2)return false;
  for(const [key,value]of query){
   if(!['definitionId','limit'].includes(key)||query.getAll(key).length!==1)return false;
   if(key==='definitionId'&&!uuidValue.test(value))return false;
   if(key==='limit'&&(!/^[1-9][0-9]*$/.test(value)||Number(value)<1||Number(value)>50))return false;
  }
  return true;
 }
 if(kind==='columnar'){
  if(!raw)return true;
  const query=new URLSearchParams(raw);
  return query.toString()===raw&&query.size===1&&query.has('sourceKind')&&['asset','dataset','mapping-result','compute-result'].includes(query.get('sourceKind'));
 }
 if(kind==='columnarExport'||kind==='columnarQuery')return false;
 if(kind==='operations'){
  if(!raw)return true;
  const query=new URLSearchParams(raw);
  if(query.toString()!==raw||query.size!==1||!query.has('limit'))return false;
  const value=query.get('limit');
  return /^[1-9][0-9]*$/.test(value)&&Number(value)>=1&&Number(value)<=50;
 }
 if(kind==='sourceOperationReceipts'){
  if(!raw)return true;
  const query=new URLSearchParams(raw);
  if(query.toString()!==raw||query.size<1||query.size>2)return false;
  for(const [key,value]of query){
   if(!['page','pageSize'].includes(key)||query.getAll(key).length!==1)return false;
   if(!/^[1-9][0-9]*$/.test(value)||!Number.isSafeInteger(Number(value))||Number(value)>(key==='page'?1000000:20))return false;
  }
  return true;
 }
 if(kind==='service-calls'){
  if(!raw)return true;
  const query=new URLSearchParams(raw);
  if(query.toString()!==raw||query.size!==1||!query.has('limit'))return false;
  const value=query.get('limit');
  return /^[1-9][0-9]*$/.test(value)&&Number(value)>=1&&Number(value)<=100;
 }
 if(kind==='governance'){
  if(!raw)return true;
  const query=new URLSearchParams(raw);
  if(query.toString()!==raw||query.size!==1||!query.has('staleAfterHours'))return false;
  const value=query.get('staleAfterHours');
  return /^[1-9][0-9]*$/.test(value)&&Number(value)>=1&&Number(value)<=720;
 }
 if(kind==='impact'){
  if(!raw)return true;
  const query=new URLSearchParams(raw);
  if(query.toString()!==raw||query.size<1||query.size>2)return false;
  for(const [key,value]of query){
   if(!['modelId','version'].includes(key)||query.getAll(key).length!==1)return false;
   if(!validSemanticId(value))return false;
  }
  return !query.has('version')||query.has('modelId');
 }
 try{decodeURIComponent(raw.replaceAll('+',' '));}catch{return false;}
 const query=new URLSearchParams(raw);
 if(kind==='integrationRuns'){
  for(const [key,value]of query){
   if(!['page','pageSize','datasetId','status'].includes(key)||query.getAll(key).length!==1)return false;
   if(['page','pageSize'].includes(key)&&(!/^[1-9][0-9]*$/.test(value)||!Number.isSafeInteger(Number(value))||Number(value)>(key==='page'?1000000:50)))return false;
   if(key==='datasetId'&&!/^[a-f0-9]{64}$/.test(value))return false;
   if(key==='status'&&!['pending','running','succeeded','failed','cancelled','interrupted'].includes(value))return false;
  }
  return true;
 }
 const allowed=kind==='catalog'?['page','pageSize','search','kind','status','category','favorite','history','recent','mine']:kind==='integrationRows'?['runId','partition','page','pageSize']:['page','pageSize'];
 const maxPage=kind==='integrationRows'?Number.MAX_SAFE_INTEGER:1000000,maxSize=kind==='catalog'?50:100;
 for(const [key,value]of query){
  if(!allowed.includes(key)||query.getAll(key).length!==1)return false;
  if(['page','pageSize'].includes(key)&&(!/^[1-9][0-9]*$/.test(value)||!Number.isSafeInteger(Number(value))||Number(value)>(key==='page'?maxPage:maxSize)))return false;
  if(key==='runId'&&!uuidValue.test(value))return false;
  if(key==='partition'&&!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  if(key==='search'&&value.trim().length>200)return false;
  if(key==='kind'&&!['table','document'].includes(value))return false;
  if(key==='status'&&!['active','disabled'].includes(value))return false;
  if(key==='category'&&value.length>60)return false;
  if(key==='favorite'&&!['true','false'].includes(value))return false;
  if(key==='history'&&!['current','all'].includes(value))return false;
  if(['recent','mine'].includes(key)&&!['true','false'].includes(value))return false;
 }
 return true;
}
function validUpdate(value){
 return !!value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===4&&Object.keys(value).every(key=>['revision','name','description','status'].includes(key))
  &&Number.isSafeInteger(value.revision)&&value.revision>=0&&typeof value.name==='string'&&value.name.trim().length>0&&value.name.trim().length<=120
  &&typeof value.description==='string'&&value.description.length<=2000&&['active','disabled'].includes(value.status);
}
function finiteJson(value,maxDepth=requestJsonDepth,depth=0){
 if(depth>maxDepth)return false;
 if(value===null||typeof value==='string'||typeof value==='boolean')return true;
 if(typeof value==='number')return Number.isFinite(value);
 if(Array.isArray(value))return value.every(item=>finiteJson(item,maxDepth,depth+1));
 return !!value&&typeof value==='object'&&Object.values(value).every(item=>finiteJson(item,maxDepth,depth+1));
}
function validEnvelope(value){
 // Nested source request bodies and filters carry business data, not host authority.
 return !!value&&typeof value==='object'&&!Array.isArray(value)&&finiteJson(value)
  &&Object.keys(value).every(key=>!identityFields.has(key.replaceAll(/[-_]/g,'').toLowerCase()));
}

function validFavorite(value){
 return !!value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===1&&typeof value.favorite==='boolean';
}
function validRegistration(value){
 const object=v=>!!v&&typeof v==='object'&&!Array.isArray(v),text=v=>typeof v==='string'&&v.trim().length>0&&v.length<=100,revision=v=>Number.isSafeInteger(v)&&v>=0;
 // Additive Slice 3B fields: `modelDigest` is the kernel head digest and `workspaceRevision` the
 // explicit PostgreSQL counter. Both stay optional so old workbench clients keep working.
 return object(value)&&Object.keys(value).length>=5&&Object.keys(value).length<=9&&Object.keys(value).every(k=>['requestId','taskId','taskRevision','modelRevision','modelDigest','typeId','workspaceRevision','files','previousAssetId'].includes(k))&&text(value.requestId)&&text(value.taskId)&&revision(value.taskRevision)&&revision(value.modelRevision)
  &&(value.typeId===undefined||(typeof value.typeId==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value.typeId)))
  &&(value.modelDigest===undefined||(typeof value.modelDigest==='string'&&/^[a-f0-9]{64}$/.test(value.modelDigest)))
  &&(value.workspaceRevision===undefined||revision(value.workspaceRevision))
  &&(value.previousAssetId===undefined||(typeof value.previousAssetId==='string'&&value.previousAssetId.length>0&&value.previousAssetId.length<=1500))
  &&Array.isArray(value.files)&&value.files.length>0&&value.files.length<=4&&new Set(value.files.map(f=>f?.fileId)).size===value.files.length&&value.files.every(f=>object(f)&&Object.keys(f).length===3&&Object.keys(f).every(k=>['fileId','sheets','includeDocument'].includes(k))&&text(f.fileId)&&typeof f.includeDocument==='boolean'&&Array.isArray(f.sheets)&&f.sheets.length<=100&&new Set(f.sheets).size===f.sheets.length&&f.sheets.every(s=>typeof s==='string'&&s.length>0&&s.length<=200&&!s.includes('\0'))&&(f.sheets.length>0||f.includeDocument));
}
/** A bounded business transport; authority always comes from the host and platform session. */
export function createDataApiHandler({config,authorize,origin,timeoutMs=15000}){
 return async(req,res)=>{
  const finish=(status,message)=>{
   closeIncompleteRequest(req,res);if(res.destroyed||res.writableEnded||res.headersSent)return;
   res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify({message}));
  };
  const rejection=authorize(req);
  if(rejection!==undefined)return finish(rejection,'需要当前工作台的操作员访问授权。');
  if(!config)return finish(503,'数据业务服务尚未配置，当前输入仍保留。');
  const callerOrigin=typeof origin==='function'?origin():origin;
  // A same-origin DELETE may omit Origin while still carrying Sec-Fetch-Site.
  // The upstream guard requires Origin for every non-GET, so the host synthesizes
  // callerOrigin below; rejecting the absent header here would block every delete.
  if(req.headers['sec-fetch-site']==='cross-site'||req.headers.origin&&req.headers.origin!==callerOrigin||!['GET','DELETE'].includes(req.method??'GET')&&req.headers.origin!==callerOrigin)return finish(403,'仅允许当前工作台的同源操作。');
  if(Object.keys(req.headers).some(name=>identityHeader.test(name)))return finish(400,'调用者不能指定工作区或人员身份。');
  const raw=req.url;
  if(typeof raw!=='string'||raw.length>8192||!raw.startsWith(prefix+'/')||/[\\\u0000-\u0020\u007f#]/.test(raw))return finish(400,'请求路径无效。');
  const suffix=raw.slice(prefix.length),separator=suffix.indexOf('?'),path=separator<0?suffix:suffix.slice(0,separator);
  if(path.includes('%')||path.split('/').some(part=>part==='.'||part==='..'))return finish(400,'请求路径无效。');
  const target=route(path);
  if(!target)return finish(404,'数据接口不存在。');
  if(!target.methods.includes(req.method))return finish(405,'该接口不支持此操作。');
  if(separator>=0&&!validQuery(target.kind,suffix.slice(separator+1),req.method))return finish(400,'查询参数无效。');
  const abort=new AbortController(),disconnected=()=>{if(!res.writableEnded)abort.abort();};
  req.once('aborted',disconnected);res.once('close',disconnected);
 // Kernel-first registration reads the kernel head and may scan a large typed catalog on the
 // first write; give it the same bounded budget as an upload rather than the read timeout.
 const signal=AbortSignal.any([abort.signal,AbortSignal.timeout(target.kind==='registration'?120000:timeoutMs)]);
  try{
   let body;
   if(req.method==='PUT'||req.method==='POST'){
    const limit=target.kind==='integrationImport'?importBytes:target.kind==='metadataProposals'?metadataProposalBytes:target.kind==='modelImpact'?modelImpactBytes:target.kind==='sourceOperationInvoke'?operationBytes:target.kind==='platformRecordWrite'?platformRecordBytes:requestBytes;
    if(String(req.headers['content-type']??'').split(';',1)[0].trim().toLowerCase()!=='application/json')return finish(415,'请使用 JSON 业务请求。');
    // Answer declared oversized uploads after a short bounded drain: fetch sends 413 reliably
    // instead of seeing a reset while its body is still in flight. Nothing is retained or forwarded.
    if(Number(req.headers['content-length'])>limit)return finishOversizedRequest(req,()=>finish(413,'提交内容超过允许大小，当前输入仍保留。'));
    try{body=await readRequestBody(req,limit,signal);}
    catch(error){return finish(signal.aborted?503:error.status??400,'请求读取失败或超时，当前输入仍保留。');}
    let value;try{value=JSON.parse(utf8.decode(body));}catch{return finish(400,'数据配置请求无效，当前输入仍保留。');}
    const valid=target.kind==='registration'?validRegistration(value):target.kind==='favorite'?validFavorite(value):target.kind==='asset'?validUpdate(value):validEnvelope(value);
    if(!valid)return finish(400,'数据配置字段无效，当前输入仍保留。');
   }
   const cookie=config.authMode==='account'?sessionCookieHeader(req):undefined;
   // The backend's same-origin guard applies to every non-GET command, including
   // bodyless DELETEs. Forwarding Origin only when a body exists made all delete
   // actions fail with 403 after the gateway had already authenticated them.
   const mutation=!['GET','HEAD'].includes(req.method??'GET');
   const response=await fetch(config.origin+'/api/data'+suffix,{method:req.method,headers:{Authorization:`Bearer ${config.token}`,Accept:'application/json',...(cookie?{Cookie:cookie}:{}),...(body===undefined?{}:{'Content-Type':'application/json'}),...(mutation&&config.authMode==='account'?{Origin:callerOrigin}:{})},body,redirect:'error',signal});
   const parts=[];let bytes=0;
   for await(const part of response.body??[]){
    bytes+=part.length;
    if(bytes>responseBytes){abort.abort();return finish(502,'数据响应超过 2 MiB，请缩小页面后重试。');}
    parts.push(part);
   }
   if(response.headers.get('content-type')?.split(';',1)[0].trim().toLowerCase()!=='application/json')return finish(502,'数据业务服务响应无效，请重试。');
   // List/detail envelopes add nesting around source configurations already validated on write.
   let payload;try{payload=utf8.decode(Buffer.concat(parts));if(!finiteJson(JSON.parse(payload),responseJsonDepth))throw Error('Invalid JSON values.');}catch{return finish(502,'数据业务服务响应无效，请重试。');}
   if(res.destroyed||res.writableEnded)return;
   const retryAfter=response.headers.get('retry-after'),retryHeaders=typeof retryAfter==='string'&&/^[0-9]{1,6}$/.test(retryAfter)?{'Retry-After':retryAfter}:{};res.writeHead(response.status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...retryHeaders});res.end(payload);
  }catch{if(!res.destroyed)finish(503,'数据业务服务暂不可用，请重试；当前输入仍保留。');}
  finally{req.off('aborted',disconnected);res.off('close',disconnected);}
 };
}
export async function registerDataApiHost(ctx,{packageRoot,config:providedConfig}){
 const config=providedConfig===undefined?await readOntologyApiConfig(packageRoot):providedConfig;
 const handler=createDataApiHandler({config,authorize:req=>ctx.connection.requestRejection(req),origin:`http://127.0.0.1:${ctx.webServer.port}`});
 ctx.effect(()=>ctx.webServer.register({kind:'prefix',path:prefix,handler}));
 return Boolean(config);
}
