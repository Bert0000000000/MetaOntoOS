import {login,makeClient,save,brief,gateway} from './data9-lib.mjs';

const startedAt=new Date().toISOString();
const stamp=Date.now();
const origin='http://127.0.0.1:3103';
const auth=await login();
const client=makeClient({cookie:auth.cookie});
const raw={};
const results=[];
const mutating=new Set(['POST','PUT','PATCH','DELETE']);

const ACTIVE_DATASET='d73f0ef9cd74eccddd4b386df2caedaa2c864a23dbde0700486eb8af96d7f87d';
const DISABLED_DATASET='5e42af9e1997fa8732733005f07911ffb8220529c2e77198157d3539a8d7b933';
const FILE_SOURCE='845c2318-e314-41ba-9fe9-5504e24360ff';
const RANDOM_UUID='11111111-2222-4333-8444-555555555555';
const ASSET='9cf9aed86f8ddfcf4c817ca1f2ff7bc193b3dca5cd4580ae8a4977cdb96ad5ad.t.5ryU56S66K6-5aSH5Y-w6LSm';
const DEF='c9d0a542-0e27-48f4-b950-77befbabfd85';
const COL='823839cf-1a71-4b29-ab47-651a7ebc101d';
const EVT='07cf73b4-b909-4ffe-8704-2980f257c1e3';
const LOG_ENTRY='7088742d-bbc7-4302-85bd-d2850e8852f5';

const consumerA=`r9-data-${stamp}-life`;
const consumerB=`r9-data-${stamp}-quota`;

async function probe({id,area,title,method='GET',path,body,expect=200,base=gateway,headers={},pick,keepFull=false,note}){
  const h={...(mutating.has(method)?{Origin:origin}:{}),...headers};
  const entry=await client.call(method,path,{body,base,headers:h});
  const okStatus=[].concat(expect).includes(entry.status);
  const issues=[];
  if(!okStatus)issues.push(`status ${entry.status} expected ${[].concat(expect).join('/')}`);
  if(okStatus&&pick)try{const extra=pick(entry.json,entry);if(extra&&extra.__issues)issues.push(...extra.__issues);}catch(err){issues.push('pick failed: '+String(err?.message??err));}
  const record={id,area,title,method,path,status:entry.status,ms:entry.durationMs,ok:issues.length===0&&okStatus,issues,
    code:entry.json?.code??null,message:entry.json?.message??null,note:note??null};
  if(keepFull||!record.ok){raw[id]={request:{method,path,body:body??null},status:entry.status,body:entry.json===null?entry.text?.slice(0,4000):entry.json};}
  results.push(record);
  return {record,json:entry.json,entry};
}

// ---------- integration ----------
const dataset=await probe({id:'I01',area:'integration',title:'数据集详情（活动数据集）',path:`/metaontoos-platform/data-api/integration/datasets/${ACTIVE_DATASET}`,keepFull:true,
  pick:j=>{const issues=[];if(!j?.dataset)issues.push('missing dataset');if(!Array.isArray(j?.runs))issues.push('runs not array');if(j?.dataset&&j.dataset.id!==ACTIVE_DATASET)issues.push('dataset.id mismatch');return {...brief(j),__issues:issues};}});
const ds=dataset.json;
const dsRuns=Array.isArray(ds?.runs)?ds.runs:[];
const runId=dsRuns.find(r=>r.status==='succeeded')?.id??'2433ffb1-1cd4-4c82-ad19-fa736a0b25ef';
await probe({id:'I02',area:'integration',title:'数据集详情（停用数据集）',path:`/metaontoos-platform/data-api/integration/datasets/${DISABLED_DATASET}`,keepFull:true,
  pick:j=>{const issues=[];if(j?.dataset?.id!==DISABLED_DATASET)issues.push('dataset.id mismatch');return {...brief(j),__issues:issues};}});
await probe({id:'I03',area:'integration',title:'数据集行预览 pageSize=5',path:`/metaontoos-platform/data-api/integration/datasets/${ACTIVE_DATASET}/rows?pageSize=5`,keepFull:true,
  pick:j=>{const rows=j?.rows??j?.items??[];const issues=[];if(!Array.isArray(rows))issues.push('rows not array');else if(rows.length>5)issues.push(`row count ${rows.length} exceeds pageSize 5`);if(!j?.pagination&&!j?.total)issues.push('no pagination/total');return {...brief(j),rowCount:rows.length,__issues:issues};}});
await probe({id:'I03b',area:'integration',title:'数据集行预览拒绝 limit 参数',path:`/metaontoos-platform/data-api/integration/datasets/${ACTIVE_DATASET}/rows?limit=5`,expect:[400,422],keepFull:true});
await probe({id:'I04',area:'integration',title:'分区列表 pageSize=100',path:`/metaontoos-platform/data-api/integration/datasets/${ACTIVE_DATASET}/partitions?pageSize=100`,keepFull:true});
await probe({id:'I05',area:'integration',title:'分区列表 pageSize=101 超上限',path:`/metaontoos-platform/data-api/integration/datasets/${ACTIVE_DATASET}/partitions?pageSize=101`,expect:[400,422],keepFull:true});
await probe({id:'I06',area:'integration',title:'数据集回填列表',path:`/metaontoos-platform/data-api/integration/datasets/${ACTIVE_DATASET}/backfills`,keepFull:true});
await probe({id:'I07',area:'integration',title:'数据集最近质量检查',path:`/metaontoos-platform/data-api/integration/datasets/${ACTIVE_DATASET}/quality-checks`,keepFull:true,
  pick:j=>{const issues=[];if(!j||typeof j!=='object')issues.push('empty body');return {...brief(j),__issues:issues};}});
await probe({id:'I08',area:'integration',title:'数据集 SLO 评估',path:`/metaontoos-platform/data-api/integration/datasets/${ACTIVE_DATASET}/slo-evaluations`,keepFull:true});
await probe({id:'I09',area:'integration',title:'运行详情（成功运行）',path:`/metaontoos-platform/data-api/integration/runs/${runId}`,keepFull:true,
  pick:j=>{const issues=[];if(!j?.id)issues.push('missing run id');else if(j.id!==runId)issues.push('run id mismatch');return {...brief(j),__issues:issues};}});
await probe({id:'I10',area:'integration',title:'运行证据',path:`/metaontoos-platform/data-api/integration/runs/${runId}/evidence`,keepFull:true});
await probe({id:'I11',area:'integration',title:'运行详情（历史取消运行）',path:'/metaontoos-platform/data-api/integration/runs/e0171667-c627-4b28-a3e5-67527ec733e7',keepFull:true});
await probe({id:'I12',area:'integration',title:'运行列表 status=failed pageSize=5',path:'/metaontoos-platform/data-api/integration/runs?status=failed&pageSize=5',keepFull:true,
  pick:j=>{const rows=j?.items??[];const issues=[];if(rows.length>5)issues.push('pageSize ignored');if(rows.some(r=>r.status!=='failed'))issues.push('status filter ignored');return {...brief(j),__issues:issues};}});
await probe({id:'I12b',area:'integration',title:'运行列表 status=bogus 校验',path:'/metaontoos-platform/data-api/integration/runs?status=bogus',expect:[400,422],keepFull:true});
await probe({id:'I12c',area:'integration',title:'运行列表 pageSize=101 超上限',path:'/metaontoos-platform/data-api/integration/runs?pageSize=101',expect:[400,422],keepFull:true});
await probe({id:'I13',area:'integration',title:'未知运行 404 契约',path:`/metaontoos-platform/data-api/integration/runs/${RANDOM_UUID}`,expect:404,keepFull:true});
await probe({id:'I14',area:'integration',title:'调度列表',path:'/metaontoos-platform/data-api/integration/schedules',keepFull:true});
await probe({id:'I15',area:'integration',title:'调度 dispatch 列表 pageSize=5',path:'/metaontoos-platform/data-api/integration/schedules/dispatches?pageSize=5',keepFull:true});
await probe({id:'I16',area:'integration',title:'调度触发空体校验',method:'POST',path:'/metaontoos-platform/data-api/integration/schedules/run',body:{},expect:[400,422],keepFull:true});
await probe({id:'I16b',area:'integration',title:'调度触发未知数据集 4xx 契约',method:'POST',path:'/metaontoos-platform/data-api/integration/schedules/run',body:{datasetId:ACTIVE_DATASET},expect:[404,409,422],keepFull:true});
await probe({id:'I17',area:'integration',title:'dispatch 重试空体校验',method:'POST',path:'/metaontoos-platform/data-api/integration/schedules/dispatches/retry',body:{},expect:[400,422],keepFull:true});
await probe({id:'I18',area:'integration',title:'全量回填列表',path:'/metaontoos-platform/data-api/integration/backfills',keepFull:true});
await probe({id:'I19',area:'integration',title:'未知回填 404 契约',path:`/metaontoos-platform/data-api/integration/backfills/${RANDOM_UUID}`,expect:404,keepFull:true});
await probe({id:'I20',area:'integration',title:'回填创建空体校验',method:'POST',path:`/metaontoos-platform/data-api/integration/datasets/${ACTIVE_DATASET}/backfills`,body:{},expect:[400,422],keepFull:true});
await probe({id:'I21',area:'integration',title:'事件列表 limit=3 status=pending',path:'/metaontoos-platform/data-api/integration/events?limit=3&status=pending',keepFull:true,
  pick:j=>{const rows=j?.items??[];const issues=[];if(rows.length>3)issues.push('limit ignored');if(rows.some(r=>r.status!=='pending'))issues.push('status filter ignored');return {...brief(j),__issues:issues};}});
const exp1=await probe({id:'I22',area:'integration',title:'事件导出 limit=2',path:'/metaontoos-platform/data-api/integration/events/export?limit=2',keepFull:true});
const cursor=exp1.json?.nextCursor;
await probe({id:'I22b',area:'integration',title:'事件导出 cursor 翻页',path:`/metaontoos-platform/data-api/integration/events/export?limit=2${cursor?`&cursor=${encodeURIComponent(cursor)}`:''}`,keepFull:true,
  pick:j=>{const issues=[];if(!Array.isArray(j?.events))issues.push('events not array');return {...brief(j),__issues:issues};}});
await probe({id:'I23',area:'integration',title:'事件详情',path:`/metaontoos-platform/data-api/integration/events/${EVT}`,keepFull:true,
  pick:j=>{const issues=[];if(j?.id!==EVT)issues.push('event id mismatch');return {...brief(j),__issues:issues};}});
await probe({id:'I24',area:'integration',title:'未知事件 404 契约',path:`/metaontoos-platform/data-api/integration/events/${RANDOM_UUID}`,expect:404,keepFull:true});
await probe({id:'I26',area:'integration',title:'file 来源 inspect 连接器不匹配',method:'POST',path:`/metaontoos-platform/data-api/integration/sources/${FILE_SOURCE}/inspect`,body:{revision:1},expect:[400,409,422],keepFull:true});
await probe({id:'I27',area:'integration',title:'来源列表拒绝未知查询参数',path:'/metaontoos-platform/data-api/integration/sources?foo=1',expect:[400,422],keepFull:true});
await probe({id:'I28',area:'integration',title:'数据集列表拒绝查询参数',path:'/metaontoos-platform/data-api/integration/datasets?page=1',expect:[400,422],keepFull:true});
await probe({id:'I29',area:'integration',title:'原始 /sources 未暴露（宿主白名单）',path:'/metaontoos-platform/data-api/sources',expect:404,keepFull:true});
await probe({id:'I30',area:'integration',title:'未知宿主后缀 404',path:'/metaontoos-platform/data-api/nope',expect:404,keepFull:true});
await probe({id:'I31',area:'integration',title:'PG spec 空体校验',method:'POST',path:'/metaontoos-platform/data-api/integration/connectors/postgresql/spec',body:{},expect:[400,422],keepFull:true});
await probe({id:'I32',area:'integration',title:'PG 来源 check 未知 404 契约',method:'POST',path:`/metaontoos-platform/data-api/integration/connectors/postgresql/sources/${RANDOM_UUID}/check`,body:{},expect:[404,422],keepFull:true});
await probe({id:'I33',area:'integration',title:'未知来源 operation 回执列表',path:`/metaontoos-platform/data-api/integration/sources/${FILE_SOURCE}/operations/data.query/receipts`,expect:[200,404,422],keepFull:true});

// ---------- governance ----------
await probe({id:'G01',area:'governance',title:'映射上下文',path:'/metaontoos-platform/semantic-data-api/mapping/context',keepFull:true});
await probe({id:'G02',area:'governance',title:'映射覆盖 coverage（单资产）',path:`/metaontoos-platform/semantic-data-api/mapping/coverage?assetIds=${encodeURIComponent(ASSET)}`,keepFull:true,
  pick:j=>{const issues=[];if(!Array.isArray(j?.items))issues.push('items not array');return {...brief(j),__issues:issues};}});
await probe({id:'G03',area:'governance',title:'coverage 缺少 assetIds 校验',path:'/metaontoos-platform/semantic-data-api/mapping/coverage',expect:[400,422],keepFull:true});
await probe({id:'G04',area:'governance',title:'coverage 非法 assetId 校验',path:'/metaontoos-platform/semantic-data-api/mapping/coverage?assetIds=not-an-asset',expect:[400,422],keepFull:true});
await probe({id:'G05',area:'governance',title:'映射运行列表 status=conflict pageSize=5',path:'/metaontoos-platform/semantic-data-api/mapping/runs?status=conflict&pageSize=5',keepFull:true,
  pick:j=>{const rows=j?.items??[];const issues=[];if(rows.length>5)issues.push('pageSize ignored');if(rows.some(r=>r.status!=='conflict'))issues.push('status filter ignored');return {...brief(j),__issues:issues};}});
const committed=await probe({id:'G06',area:'governance',title:'映射运行列表 status=committed pageSize=3',path:'/metaontoos-platform/semantic-data-api/mapping/runs?status=committed&pageSize=3',keepFull:true});
const committedId=committed.json?.items?.[0]?.id;
await probe({id:'G07',area:'governance',title:'映射运行详情（committed）',path:`/metaontoos-platform/semantic-data-api/mapping/runs/${committedId}`,keepFull:true,
  pick:j=>{const issues=[];if(!j?.plan)issues.push('missing plan');if(!j?.outcome)issues.push('missing outcome');return {...brief(j),__issues:issues};}});
await probe({id:'G08',area:'governance',title:'映射运行详情（blocked）',path:'/metaontoos-platform/semantic-data-api/mapping/runs/f8849f99-eca7-4f63-961c-ff1e0b36d0f2',keepFull:true,
  pick:j=>{const issues=[];if(j?.status!=='blocked')issues.push(`status ${j?.status} expected blocked`);if(!j?.issues?.length)issues.push('no issues');return {...brief(j),__issues:issues};}});
await probe({id:'G09',area:'governance',title:'未知映射运行 404 契约',path:`/metaontoos-platform/semantic-data-api/mapping/runs/${RANDOM_UUID}`,expect:404,keepFull:true});
await probe({id:'G10',area:'governance',title:'映射运行 datasetId 过滤',path:`/metaontoos-platform/semantic-data-api/mapping/runs?datasetId=${ACTIVE_DATASET}&pageSize=5`,keepFull:true,
  pick:j=>{const rows=j?.items??[];const issues=[];if(rows.some(r=>r.plan?.datasetId&&r.plan.datasetId!==ACTIVE_DATASET))issues.push('datasetId filter ignored');return {...brief(j),__issues:issues};}});
await probe({id:'G11',area:'governance',title:'mapping checks 空体校验',method:'POST',path:'/metaontoos-platform/semantic-data-api/mapping/checks',body:{},expect:[400,422],keepFull:true});
await probe({id:'G12',area:'governance',title:'mapping checks 非法 plan 校验',method:'POST',path:'/metaontoos-platform/semantic-data-api/mapping/checks',body:{requestId:RANDOM_UUID,plan:{}},expect:[400,422],keepFull:true});
await probe({id:'G13',area:'governance',title:'mapping apply 未知运行 404 契约',method:'POST',path:`/metaontoos-platform/semantic-data-api/mapping/runs/${RANDOM_UUID}/apply`,body:{revision:1},expect:404,keepFull:true});
await probe({id:'G14',area:'governance',title:'操作列表 limit=5',path:'/metaontoos-platform/data-api/operations?limit=5',keepFull:true,
  pick:j=>{const issues=[];if(!Array.isArray(j?.items))issues.push('items not array');else if(j.items.length>5)issues.push('limit ignored');return {...brief(j),__issues:issues};}});
await probe({id:'G15',area:'governance',title:'操作列表拒绝 status 参数',path:'/metaontoos-platform/data-api/operations?status=blocked',expect:[400,422],keepFull:true});
await probe({id:'G16',area:'governance',title:'治理报告 staleAfterHours=48',path:'/metaontoos-platform/data-api/governance?staleAfterHours=48',keepFull:true,
  pick:j=>{const issues=[];if(j?.freshness&&j.freshness.staleAfterHours!==48)issues.push(`staleAfterHours ${j.freshness.staleAfterHours} ignored`);return {...brief(j),__issues:issues};}});
await probe({id:'G16b',area:'governance',title:'治理报告 staleAfterHours=1 越界',path:'/metaontoos-platform/data-api/governance?staleAfterHours=1',expect:[400,422],keepFull:true});
await probe({id:'G17',area:'governance',title:'元数据变更提案列表',path:'/metaontoos-platform/data-api/metadata-changes/proposals',keepFull:true});
await probe({id:'G18',area:'governance',title:'元数据变更提案 404 契约',path:`/metaontoos-platform/data-api/metadata-changes/proposals/${RANDOM_UUID}`,expect:404,keepFull:true});
await probe({id:'G19',area:'governance',title:'元数据变更日志 limit=2',path:'/metaontoos-platform/data-api/metadata-changes/log?limit=2',keepFull:true,
  pick:j=>{const issues=[];if(!Array.isArray(j?.items))issues.push('items not array');return {...brief(j),__issues:issues};}});
await probe({id:'G20',area:'governance',title:'日志无详情路由（契约未定义）',path:`/metaontoos-platform/data-api/metadata-changes/log/${LOG_ENTRY}`,expect:[404,405],keepFull:true,note:'backend 与宿主白名单都没有 GET log/:id，只有 list 与 replay'});
await probe({id:'G21',area:'governance',title:'元数据变更投影',path:'/metaontoos-platform/data-api/metadata-changes/projects',keepFull:true});
await probe({id:'G22',area:'governance',title:'日志 replay 未知 404 契约',method:'POST',path:`/metaontoos-platform/data-api/metadata-changes/log/${RANDOM_UUID}/replay`,body:{},expect:404,keepFull:true});
await probe({id:'G23',area:'governance',title:'提案非法状态过滤',path:'/metaontoos-platform/data-api/metadata-changes/proposals?status=bogus',expect:[400,422],keepFull:true});
await probe({id:'G24',area:'governance',title:'提案创建空体校验',method:'POST',path:'/metaontoos-platform/data-api/metadata-changes/proposals',body:{},expect:[400,422],keepFull:true});

// ---------- compute ----------
await probe({id:'C01',area:'compute',title:'计算定义详情',path:`/metaontoos-platform/data-api/compute/definitions/${DEF}`,keepFull:true,
  pick:j=>{const issues=[];if(!j?.definition)issues.push('missing definition');if(!j?.digest)issues.push('missing digest');return {...brief(j),__issues:issues};}});
await probe({id:'C02',area:'compute',title:'未知计算定义 404 契约',path:`/metaontoos-platform/data-api/compute/definitions/${RANDOM_UUID}`,expect:404,keepFull:true});
const computeReq=`r9-data-${stamp}-compute-1`;
const computeRun=await probe({id:'C03',area:'compute',title:'执行计算定义',method:'POST',path:`/metaontoos-platform/data-api/compute/definitions/${DEF}/runs`,body:{requestId:computeReq},keepFull:true,
  pick:j=>{const issues=[];if(!j?.id)issues.push('missing run id');if(j?.status!=='succeeded')issues.push(`status ${j?.status} expected succeeded`);if(j?.resultRowCount!==3)issues.push(`resultRowCount ${j?.resultRowCount} expected 3`);return {...brief(j),__issues:issues};}});
const newRunId=computeRun.json?.id;
await probe({id:'C04',area:'compute',title:'计算运行详情（新运行）',path:`/metaontoos-platform/data-api/compute/runs/${newRunId}`,keepFull:true,
  pick:j=>{const issues=[];if(j?.id!==newRunId)issues.push('run id mismatch');if(!j?.evidence)issues.push('missing evidence');return {...brief(j),__issues:issues};}});
await probe({id:'C05',area:'compute',title:'计算执行幂等（同 requestId）',method:'POST',path:`/metaontoos-platform/data-api/compute/definitions/${DEF}/runs`,body:{requestId:computeReq},keepFull:true,
  pick:j=>{const issues=[];if(j?.id!==newRunId)issues.push(`replay run ${j?.id} != ${newRunId}`);return {...brief(j),__issues:issues};}});
await probe({id:'C06',area:'compute',title:'未知计算运行 404 契约',path:`/metaontoos-platform/data-api/compute/runs/${RANDOM_UUID}`,expect:404,keepFull:true});
await probe({id:'C07',area:'compute',title:'columnar 详情无 GET（方法不允许）',path:`/metaontoos-platform/data-api/columnar/${COL}`,expect:[404,405],keepFull:true,note:'宿主只代理 columnar 的 GET/POST 集合、POST verify/query、DELETE :id'});
await probe({id:'C08',area:'compute',title:'列式快照校验',method:'POST',path:`/metaontoos-platform/data-api/columnar/${COL}/verify`,body:{},keepFull:true,
  pick:j=>{const issues=[];if(!j?.verifiedSha256)issues.push('missing verifiedSha256');return {...brief(j),__issues:issues};}});
await probe({id:'C09',area:'compute',title:'列式快照查询 pageSize=3',method:'POST',path:`/metaontoos-platform/data-api/columnar/${COL}/query`,body:{pageSize:3},keepFull:true,
  pick:j=>{const rows=j?.rows??[];const issues=[];if(!Array.isArray(rows))issues.push('rows not array');else if(rows.length>3)issues.push('pageSize ignored');return {...brief(j),rowCount:rows.length,__issues:issues};}});
await probe({id:'C10',area:'compute',title:'列式查询非法 sort 校验',method:'POST',path:`/metaontoos-platform/data-api/columnar/${COL}/query`,body:{sort:{columnId:'column-1',direction:'sideways'}},expect:[400,422],keepFull:true});
await probe({id:'C11',area:'compute',title:'未知列式快照 verify 404 契约',method:'POST',path:`/metaontoos-platform/data-api/columnar/${RANDOM_UUID}/verify`,body:{},expect:404,keepFull:true});
await probe({id:'C12',area:'compute',title:'指标定义列表（空库）',path:'/metaontoos-platform/data-api/metrics',keepFull:true,
  pick:j=>{const issues=[];if(!Array.isArray(j?.items))issues.push('items not array');return {...brief(j),__issues:issues};}});
await probe({id:'C13',area:'compute',title:'未知指标 404 契约',path:`/metaontoos-platform/data-api/metrics/${RANDOM_UUID}`,expect:404,keepFull:true});
await probe({id:'C14',area:'compute',title:'未知指标查询 404 契约',method:'POST',path:`/metaontoos-platform/data-api/metrics/${RANDOM_UUID}/query`,body:{},expect:404,keepFull:true});
await probe({id:'C15',area:'compute',title:'未知指标版本列表 404 契约',path:`/metaontoos-platform/data-api/metrics/${RANDOM_UUID}/versions`,expect:404,keepFull:true});
await probe({id:'C16',area:'compute',title:'未知指标版本 diff 404 契约',path:`/metaontoos-platform/data-api/metrics/${RANDOM_UUID}/versions/1/diff/2`,expect:404,keepFull:true});
await probe({id:'C17',area:'compute',title:'指标创建空体校验',method:'POST',path:'/metaontoos-platform/data-api/metrics',body:{},expect:[400,422],keepFull:true});
await probe({id:'C18',area:'compute',title:'计算定义创建空体校验',method:'POST',path:'/metaontoos-platform/data-api/compute/definitions',body:{},expect:[400,422],keepFull:true});

// ---------- services ----------
const servicesList=await probe({id:'S01',area:'services',title:'数据服务列表',path:'/metaontoos-platform/data-api/services',keepFull:true,
  pick:j=>{const issues=[];if(!Array.isArray(j?.items))issues.push('items not array');return {...brief(j),count:j?.items?.length,__issues:issues};}});
const services=servicesList.json?.items??[];
const published=services.find(s=>s.status==='published'&&s.name.includes('演示设备台账'))??services.find(s=>s.status==='published');
const retired=services.find(s=>s.status==='retired');
const publishedId=published?.id, retiredId=retired?.id;
await probe({id:'S02',area:'services',title:'数据服务详情（published）',path:`/metaontoos-platform/data-api/services/${publishedId}`,keepFull:true,
  pick:j=>{const issues=[];if(!j?.definition)issues.push('missing definition');if(j?.status!=='published')issues.push('status not published');if(!('maxRows' in (j?.definition??{})))issues.push('definition.maxRows missing');return {...brief(j),__issues:issues};}});
await probe({id:'S03',area:'services',title:'数据服务详情（retired）',path:`/metaontoos-platform/data-api/services/${retiredId}`,keepFull:true});
await probe({id:'S04',area:'services',title:'未知数据服务 404 契约',path:`/metaontoos-platform/data-api/services/${RANDOM_UUID}`,expect:404,keepFull:true});
const consumers=await probe({id:'S05',area:'services',title:'消费方列表（quota/usedLastHour）',path:`/metaontoos-platform/data-api/services/${publishedId}/consumers`,keepFull:true,
  pick:j=>{const rows=j?.items??[];const issues=[];if(rows.some(c=>!('quotaPerHour' in c)||!('usedLastHour' in c)))issues.push('missing quota fields');return {...brief(j),count:rows.length,__issues:issues};}});
const selfConsumer=(consumers.json?.items??[]).find(c=>c.consumerId==='local-operator');
const selfApproved=selfConsumer?.status==='active';
await probe({id:'S06',area:'services',title:'调用记录列表 pageSize=5',path:`/metaontoos-platform/data-api/services/${publishedId}/invocations?pageSize=5`,keepFull:true});
if(!selfApproved){
  await probe({id:'S06a',area:'services',title:'注册自身消费方（前置，用于调用）',method:'POST',path:`/metaontoos-platform/data-api/services/${publishedId}/consumers`,body:{consumerId:'local-operator',label:'round9 验收'},keepFull:true});
  await probe({id:'S06b',area:'services',title:'审批自身消费方',method:'POST',path:`/metaontoos-platform/data-api/services/${publishedId}/consumers/local-operator/approve`,body:{},keepFull:true});
}
const invReq=`r9-data-${stamp}-invoke-1`;
const invoke=await probe({id:'S07',area:'services',title:'调用已发布服务',method:'POST',path:`/metaontoos-platform/data-api/services/${publishedId}/invoke`,body:{requestId:invReq,limit:3},keepFull:true,
  pick:j=>{const issues=[];if(!j?.invocation)issues.push('missing invocation');if(j?.replayed)issues.push('unexpected replay');if(!Array.isArray(j?.rows))issues.push('rows not array');return {...brief(j),rowCount:j?.rows?.length,__issues:issues};}});
await probe({id:'S08',area:'services',title:'调用幂等重放（同 requestId）',method:'POST',path:`/metaontoos-platform/data-api/services/${publishedId}/invoke`,body:{requestId:invReq,limit:3},keepFull:true,
  pick:j=>{const issues=[];if(j?.replayed!==true)issues.push(`replayed=${j?.replayed} expected true`);return {...brief(j),__issues:issues};}});
await probe({id:'S09',area:'services',title:'调用记录回查',path:`/metaontoos-platform/data-api/services/${publishedId}/invocations?pageSize=5`,keepFull:true,
  pick:j=>{const rows=j?.items??[];const issues=[];if(!rows.some(r=>r.requestId===invReq))issues.push('invocation not found');return {...brief(j),__issues:issues};}});
await probe({id:'S10',area:'services',title:'已停用服务调用 410 契约',method:'POST',path:`/metaontoos-platform/data-api/services/${retiredId}/invoke`,body:{requestId:`r9-data-${stamp}-retired`},expect:[410],keepFull:true});
await probe({id:'S11',area:'services',title:'停用幂等（retired 再 retire）',method:'POST',path:`/metaontoos-platform/data-api/services/${retiredId}/retire`,body:{},keepFull:true,
  pick:j=>{const issues=[];if(j?.status!=='retired')issues.push(`status ${j?.status} expected retired`);return {...brief(j),__issues:issues};}});
await probe({id:'S12',area:'services',title:'调用缺 requestId 校验',method:'POST',path:`/metaontoos-platform/data-api/services/${publishedId}/invoke`,body:{limit:1},expect:[400,422],keepFull:true});
await probe({id:'S13',area:'services',title:'调用未知参数校验',method:'POST',path:`/metaontoos-platform/data-api/services/${publishedId}/invoke`,body:{requestId:`r9-data-${stamp}-bad`,bogus:1},expect:[400,422],keepFull:true});
await probe({id:'S14',area:'services',title:'调用 pageSize 超 maxRows 校验',method:'POST',path:`/metaontoos-platform/data-api/services/${publishedId}/invoke`,body:{requestId:`r9-data-${stamp}-big`,pageSize:100000},expect:[400,422],keepFull:true});
await probe({id:'S15',area:'services',title:'消费方列表拒绝未知参数',path:`/metaontoos-platform/data-api/services/${publishedId}/consumers?foo=1`,expect:[400,422],keepFull:true});
await probe({id:'S16',area:'services',title:'服务列表拒绝查询参数',path:'/metaontoos-platform/data-api/services?pageSize=500',expect:[400,422],keepFull:true});
const calls=await probe({id:'S17',area:'services',title:'数据中心调用记录',path:'/metaontoos-platform/data-api/service-calls',keepFull:true});
const callRows=calls.json?.items??[];
raw['S17-summary']={count:callRows.length,invokeCalls:callRows.filter(c=>c.path?.includes('/invoke')).slice(0,5),surfaces:[...new Set(callRows.map(c=>c.surface))]};

// consumer lifecycle + quota enforcement on published service
await probe({id:'S18',area:'services',title:'注册验收消费方（配额 1/小时）',method:'POST',path:`/metaontoos-platform/data-api/services/${publishedId}/consumers`,body:{consumerId:consumerA,label:'r9 生命周期验收',quotaPerHour:1},keepFull:true,
  pick:j=>{const issues=[];if(j?.status!=='pending')issues.push(`status ${j?.status} expected pending`);if(j?.quotaPerHour!==1)issues.push('quotaPerHour not stored');return {...brief(j),__issues:issues};}});
await probe({id:'S19',area:'services',title:'未审批消费方调用被拒 403',method:'POST',path:`/metaontoos-platform/data-api/services/${publishedId}/invoke`,body:{requestId:`r9-data-${stamp}-pending`,consumerId:consumerA,limit:1},expect:[403],keepFull:true,
  pick:j=>{const issues=[];return {...brief(j),__issues:issues};}});
await probe({id:'S20',area:'services',title:'审批验收消费方',method:'POST',path:`/metaontoos-platform/data-api/services/${publishedId}/consumers/${consumerA}/approve`,body:{},keepFull:true,
  pick:j=>{const issues=[];if(j?.status!=='active')issues.push(`status ${j?.status} expected active`);return {...brief(j),__issues:issues};}});
await probe({id:'S21',area:'services',title:'配额内调用成功',method:'POST',path:`/metaontoos-platform/data-api/services/${publishedId}/invoke`,body:{requestId:`r9-data-${stamp}-q1`,consumerId:consumerA,limit:1},keepFull:true,
  pick:j=>{const issues=[];if(!j?.invocation)issues.push('missing invocation');if(j?.invocation?.status!=='succeeded')issues.push(`status ${j?.invocation?.status}`);return {...brief(j),__issues:issues};}});
await probe({id:'S22',area:'services',title:'超配额调用 429',method:'POST',path:`/metaontoos-platform/data-api/services/${publishedId}/invoke`,body:{requestId:`r9-data-${stamp}-q2`,consumerId:consumerA,limit:1},expect:[429],keepFull:true,
  pick:j=>{const issues=[];if(j?.code!=='QUOTA_EXCEEDED')issues.push(`code ${j?.code}`);return {...brief(j),__issues:issues};}});
await probe({id:'S23',area:'services',title:'消费方 usedLastHour 配额计数',path:`/metaontoos-platform/data-api/services/${publishedId}/consumers`,keepFull:true,
  pick:j=>{const row=(j?.items??[]).find(c=>c.consumerId===consumerA);const issues=[];if(!row)issues.push('consumer missing');else if(row.usedLastHour!==1)issues.push(`usedLastHour ${row.usedLastHour} expected 1`);return {...brief(j),__issues:issues};}});
await probe({id:'S24',area:'services',title:'撤销消费方',method:'POST',path:`/metaontoos-platform/data-api/services/${publishedId}/consumers/${consumerA}/revoke`,body:{},keepFull:true,
  pick:j=>{const issues=[];if(j?.status!=='revoked')issues.push(`status ${j?.status} expected revoked`);return {...brief(j),__issues:issues};}});
await probe({id:'S25',area:'services',title:'撤销后调用 403',method:'POST',path:`/metaontoos-platform/data-api/services/${publishedId}/invoke`,body:{requestId:`r9-data-${stamp}-revoked`,consumerId:consumerA,limit:1},expect:[403],keepFull:true,
  pick:j=>{const issues=[];if(j?.code!=='CONSUMER_NOT_APPROVED')issues.push(`code ${j?.code}`);return {...brief(j),__issues:issues};}});
await probe({id:'S26',area:'services',title:'清理未用消费方（注册即撤销）',method:'POST',path:`/metaontoos-platform/data-api/services/${publishedId}/consumers`,body:{consumerId:consumerB,label:'r9 清理'},keepFull:true});
await probe({id:'S27',area:'services',title:'撤销清理消费方',method:'POST',path:`/metaontoos-platform/data-api/services/${publishedId}/consumers/${consumerB}/revoke`,body:{},keepFull:true});

// ---------- assets / records / notifications ----------
await probe({id:'A01',area:'assets',title:'资产行预览 pageSize=2',path:`/metaontoos-platform/data-api/assets/${ASSET}/rows?pageSize=2`,keepFull:true,
  pick:j=>{const rows=j?.rows??[];const issues=[];if(!Array.isArray(rows))issues.push('rows not array');else if(rows.length>2)issues.push('pageSize ignored');return {...brief(j),rowCount:rows.length,__issues:issues};}});
await probe({id:'A01b',area:'assets',title:'资产行预览拒绝 limit 参数',path:`/metaontoos-platform/data-api/assets/${ASSET}/rows?limit=2`,expect:[400,422],keepFull:true});
await probe({id:'A02',area:'assets',title:'资产版本列表',path:`/metaontoos-platform/data-api/assets/${ASSET}/versions`,keepFull:true});
await probe({id:'A03',area:'assets',title:'资产影响分析',path:`/metaontoos-platform/data-api/assets/${ASSET}/impact`,keepFull:true});
await probe({id:'A04',area:'assets',title:'资产查询 pageSize=2',method:'POST',path:`/metaontoos-platform/data-api/assets/${ASSET}/query`,body:{pageSize:2},keepFull:true,
  pick:j=>{const rows=j?.rows??[];const issues=[];if(!Array.isArray(rows))issues.push('rows not array');else if(rows.length>2)issues.push('pageSize ignored');return {...brief(j),rowCount:rows.length,__issues:issues};}});
await probe({id:'A05',area:'assets',title:'未知资产 4xx 契约',path:`/metaontoos-platform/data-api/assets/${'0'.repeat(64)}.t.bm9uZQ`,expect:[400,404],keepFull:true});
await probe({id:'A06',area:'assets',title:'资产列表 pageSize=50',path:'/metaontoos-platform/data-api/assets?pageSize=50',keepFull:true,
  pick:j=>{const issues=[];if(!j?.pagination)issues.push('missing pagination');return {...brief(j),__issues:issues};}});
await probe({id:'A06b',area:'assets',title:'资产列表 pageSize=51 超上限',path:'/metaontoos-platform/data-api/assets?pageSize=51',expect:[400,422],keepFull:true});
await probe({id:'A06c',area:'assets',title:'资产列表 search=演示',path:'/metaontoos-platform/data-api/assets?search=%E6%BC%94%E7%A4%BA',keepFull:true,
  pick:j=>{const issues=[];if(!j?.pagination)issues.push('missing pagination');return {...brief(j),__issues:issues};}});
await probe({id:'A07',area:'records',title:'平台记录未知类型 4xx 契约',path:'/metaontoos-platform/data-api/records/unknown-type/x',expect:[400,404,422],keepFull:true});
await probe({id:'A08',area:'records',title:'模型影响 空体校验',method:'POST',path:'/metaontoos-platform/data-api/impact/model',body:{},expect:[400,422],keepFull:true});
await probe({id:'N01',area:'notifications',title:'通知列表 status=read limit=2',path:'/metaontoos-platform/data-api/notifications?status=read&limit=2',keepFull:true,
  pick:j=>{const rows=j?.items??[];const issues=[];if(rows.length>2)issues.push('limit ignored');if(rows.some(r=>r.status!=='read'))issues.push('status filter ignored');return {...brief(j),__issues:issues};}});
await probe({id:'N02',area:'notifications',title:'通知未知 id 已读 404 契约',method:'POST',path:`/metaontoos-platform/data-api/notifications/${RANDOM_UUID}/read`,body:{},expect:404,keepFull:true});
await probe({id:'N03',area:'notifications',title:'通知未知 id 忽略 404 契约',method:'POST',path:`/metaontoos-platform/data-api/notifications/${RANDOM_UUID}/dismiss`,body:{},expect:404,keepFull:true});
await probe({id:'N04',area:'notifications',title:'通知列表未知参数校验',path:'/metaontoos-platform/data-api/notifications?foo=1',expect:[400,422],keepFull:true});

// ---------- auth boundary ----------
async function rawCall(method,url,{headers={},body}={}){
  const response=await fetch(url,{method,headers:{Accept:'application/json',...(body===undefined?{}:{'Content-Type':'application/json'}),...headers},body:body===undefined?undefined:JSON.stringify(body),redirect:'error'});
  const text=await response.text();let json=null;try{json=JSON.parse(text);}catch{}
  return {status:response.status,json,text:text.slice(0,800)};
}
const noMatch=await rawCall('GET',`${gateway}/metaontoos-platform/data-api/services`,{headers:{'Cookie':auth.cookie}});
raw['X01']=noMatch;
results.push({id:'X01',area:'auth',title:'缺少 account-match 头',method:'GET',path:'/data-api/services',status:noMatch.status,ok:noMatch.status===409&&noMatch.json?.code==='ACCOUNT_CHANGED',issues:noMatch.status===409?[]:[`status ${noMatch.status}`],code:noMatch.json?.code??null,message:noMatch.json?.message??null});
const wrongMatch=await rawCall('GET',`${gateway}/metaontoos-platform/data-api/services`,{headers:{'Cookie':auth.cookie,'x-metaontoos-account-match':'00000000-0000-4000-8000-000000000000'}});
raw['X02']=wrongMatch;
results.push({id:'X02',area:'auth',title:'错误 account-match',method:'GET',path:'/data-api/services',status:wrongMatch.status,ok:[403,409].includes(wrongMatch.status),issues:[403,409].includes(wrongMatch.status)?[]:[`status ${wrongMatch.status}`],code:wrongMatch.json?.code??null,message:wrongMatch.json?.message??null});
const noCookie=await rawCall('GET',`${gateway}/metaontoos-platform/data-api/services`,{headers:{'x-metaontoos-account-match':'0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e'}});
raw['X03']=noCookie;
results.push({id:'X03',area:'auth',title:'无会话 cookie',method:'GET',path:'/data-api/services',status:noCookie.status,ok:[401,403].includes(noCookie.status),issues:[401,403].includes(noCookie.status)?[]:[`status ${noCookie.status}`],code:noCookie.json?.code??null,message:noCookie.json?.message??null});
const direct=await rawCall('GET','http://127.0.0.1:3104/api/data/services');
raw['X04']=direct;
results.push({id:'X04',area:'auth',title:'直连后端无宿主令牌',method:'GET',path:'http://127.0.0.1:3104/api/data/services',status:direct.status,ok:[401,403].includes(direct.status),issues:[401,403].includes(direct.status)?[]:[`status ${direct.status}`],code:direct.json?.code??null,message:direct.json?.message??null});
const forgedHost=await rawCall('GET','http://127.0.0.1:3104/api/data/services',{headers:{'x-metaontoos-account-match':'0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e','x-metaontoos-principal':'local-operator'}});
raw['X05']=forgedHost;
results.push({id:'X05',area:'auth',title:'直连后端伪造身份头',method:'GET',path:'http://127.0.0.1:3104/api/data/services',status:forgedHost.status,ok:[401,403].includes(forgedHost.status),issues:[401,403].includes(forgedHost.status)?[]:[`status ${forgedHost.status}`],code:forgedHost.json?.code??null,message:forgedHost.json?.message??null});
const crossOrigin=await rawCall('POST',`${gateway}/metaontoos-platform/data-api/services/${publishedId}/retire`,{headers:{'Cookie':auth.cookie,'x-metaontoos-account-match':'0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e','Origin':'http://evil.example'},body:{}});
raw['X06']=crossOrigin;
results.push({id:'X06',area:'auth',title:'跨源 POST 被拒（CSRF）',method:'POST',path:'/data-api/services/:id/retire',status:crossOrigin.status,ok:crossOrigin.status===403,issues:crossOrigin.status===403?[]:[`status ${crossOrigin.status}`],code:crossOrigin.json?.code??null,message:crossOrigin.json?.message??null});

const ok=results.filter(r=>r.ok).length;
const out={startedAt,finishedAt:new Date().toISOString(),stamp,ids:{activeDataset:ACTIVE_DATASET,disabledDataset:DISABLED_DATASET,fileSource:FILE_SOURCE,runId,asset:ASSET,publishedService:publishedId,retiredService:retiredId,selfConsumer:selfConsumer??null,selfApproved,computeDefinition:DEF,computeRunId:newRunId,computeRequestId:computeReq,columnarId:COL,invokeRequestId:invReq,consumerA,consumerB},
 summary:{total:results.length,pass:ok,fail:results.length-ok},results};
await save('04-probe-results.json',out);
await save('04-raw-bodies.json',raw);
const failed=results.filter(r=>!r.ok);
console.log(JSON.stringify({total:results.length,pass:ok,fail:failed.length,failed:failed.map(f=>({id:f.id,title:f.title,status:f.status,issues:f.issues,code:f.code,message:f.message}))},null,1));
