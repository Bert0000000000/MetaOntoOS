import {login,makeClient,save,mask} from './data9-lib.mjs';

const auth=await login();
const client=makeClient({cookie:auth.cookie});
const g=async p=>{const e=await client.call('GET',p);return {status:e.status,json:e.json};};

const out={startedAt:new Date().toISOString()};
const pick=(items,fields)=>items.map(item=>{const o={};for(const f of fields)if(item[f]!==undefined)o[f]=item[f];return o;});

const connectors=await g('/metaontoos-platform/data-api/integration/connectors');
out.connectors=connectors.json;
const pgSources=await g('/metaontoos-platform/data-api/integration/connectors/postgresql/sources');
out.pgSources={status:pgSources.status,canManage:pgSources.json?.canManage,credentials:pgSources.json?.credentials,allowedTargets:pgSources.json?.allowedTargets,items:pick(pgSources.json?.items??[],['id','name','kind','status','host','database','updatedAt','revision','connectorId','target']).map(i=>({...i,id:mask(i.id)}))};
const sources=await g('/metaontoos-platform/data-api/integration/sources');
out.sources={status:sources.status,canManage:sources.json?.canManage,credentials:sources.json?.credentials,allowedOrigins:sources.json?.allowedOrigins,connectors:sources.json?.connectors,allowedPostgresTargets:sources.json?.allowedPostgresTargets,items:(sources.json?.items??[]).map(i=>({id:mask(i.id),name:i.name,kind:i.kind,status:i.status,updatedAt:i.updatedAt,revision:i.revision,operationCount:i.operations?.length,keys:Object.keys(i)}))};

const datasets=await g('/metaontoos-platform/data-api/integration/datasets');
out.datasets={status:datasets.status,canManage:datasets.json?.canManage,items:datasets.json?.items};

const runs=await g('/metaontoos-platform/data-api/integration/runs?pageSize=50');
out.runs={status:runs.status,total:runs.json?.total,items:pick(runs.json?.items??[],['id','datasetId','sourceId','status','startedAt','finishedAt','createdAt','mode','kind','rowCount','rowsWritten','trigger'])};

const schedules=await g('/metaontoos-platform/data-api/integration/schedules');
out.schedules={status:schedules.status,now:schedules.json?.now,items:schedules.json?.items};
const dispatches=await g('/metaontoos-platform/data-api/integration/schedules/dispatches');
out.dispatches={status:dispatches.status,total:dispatches.json?.total,worker:dispatches.json?.worker,items:dispatches.json?.items};

const backfills=await g('/metaontoos-platform/data-api/integration/backfills');
out.backfills={status:backfills.status,total:backfills.json?.total,items:backfills.json?.items};

const events=await g('/metaontoos-platform/data-api/integration/events');
out.events={status:events.status,relay:events.json?.relay,nextCursor:events.json?.nextCursor,count:events.json?.items?.length,first:events.json?.items?.[0]};
const eventsExport=await g('/metaontoos-platform/data-api/integration/events/export');
out.eventsExport={status:eventsExport.status,nextCursor:eventsExport.json?.nextCursor,count:eventsExport.json?.events?.length};

const assets=await g('/metaontoos-platform/data-api/assets?pageSize=50');
out.assets={status:assets.status,pagination:assets.json?.pagination,summary:assets.json?.summary,categories:assets.json?.categories,items:pick(assets.json?.items??[],['id','name','kind','status','typeId','rowCount','sheet','updatedAt','sourceId']).map(i=>({...i,id:i.id?mask(i.id):i.id,sourceId:i.sourceId?mask(i.sourceId):i.sourceId}))};

const governance=await g('/metaontoos-platform/data-api/governance');
out.governance={status:governance.status,body:governance.json};

const operations=await g('/metaontoos-platform/data-api/operations');
out.operations={status:operations.status,limit:operations.json?.limit,count:operations.json?.items?.length,items:operations.json?.items};

const serviceCalls=await g('/metaontoos-platform/data-api/service-calls');
out.serviceCalls={status:serviceCalls.status,limit:serviceCalls.json?.limit,count:serviceCalls.json?.items?.length,first:serviceCalls.json?.items?.[0]};

const services=await g('/metaontoos-platform/data-api/services');
out.services={status:services.status,items:services.json?.items?.map(s=>({id:mask(s.id),name:s.name,status:s.status,revision:s.revision,sourceKind:s.sourceKind,typeId:s.typeId,invocationCount:s.invocationCount,keys:Object.keys(s)}))};

const computeDefs=await g('/metaontoos-platform/data-api/compute/definitions');
out.computeDefinitions={status:computeDefs.status,items:computeDefs.json?.items};
const computeRuns=await g('/metaontoos-platform/data-api/compute/runs');
out.computeRuns={status:computeRuns.status,items:computeRuns.json?.items?.map(r=>({id:mask(r.id),definitionId:r.definitionId?mask(r.definitionId):r.definitionId,status:r.status,createdAt:r.createdAt,finishedAt:r.finishedAt,keys:Object.keys(r)}))};

const metrics=await g('/metaontoos-platform/data-api/metrics');
out.metrics={status:metrics.status,items:metrics.json?.items};

const columnar=await g('/metaontoos-platform/data-api/columnar');
out.columnar={status:columnar.status,items:columnar.json?.items};

const notifications=await g('/metaontoos-platform/data-api/notifications');
out.notifications={status:notifications.status,unreadCount:notifications.json?.unreadCount,staleCheck:notifications.json?.staleCheck,nextCursor:notifications.json?.nextCursor,items:notifications.json?.items};

const proposals=await g('/metaontoos-platform/data-api/metadata-changes/proposals');
out.metadataProposals={status:proposals.status,items:proposals.json?.items};
const log=await g('/metaontoos-platform/data-api/metadata-changes/log');
out.metadataLog={status:log.status,nextCursor:log.json?.nextCursor,items:log.json?.items};
const projects=await g('/metaontoos-platform/data-api/metadata-changes/projects');
out.metadataProjects={status:projects.status,total:projects.json?.total,items:projects.json?.items};

const mappingContext=await g('/metaontoos-platform/semantic-data-api/mapping/context');
out.mappingContext={status:mappingContext.status,body:mappingContext.json};
const mappingRuns=await g('/metaontoos-platform/semantic-data-api/mapping/runs?pageSize=50');
out.mappingRuns={status:mappingRuns.status,total:mappingRuns.json?.total,items:pick(mappingRuns.json?.items??[],['id','datasetId','assetId','typeId','status','createdAt','revision','issueCount','committedAt','mode'])};

await save('02-shapes.json',out);
console.log(JSON.stringify(out,null,1).slice(0,26000));
