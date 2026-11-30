import {login,makeClient,save,gateway} from './data9-lib.mjs';

const stamp=Date.now();
const origin='http://127.0.0.1:3103';
const auth=await login();
const client=makeClient({cookie:auth.cookie});
const raw={};const results=[];
const mutating=new Set(['POST','PUT','PATCH','DELETE']);
const ASSET='9cf9aed86f8ddfcf4c817ca1f2ff7bc193b3dca5cd4580ae8a4977cdb96ad5ad.t.5ryU56S66K6-5aSH5Y-w6LSm';
const ASSET2='b4b7e5e6d0dfcf4c817ca1f2ff7bc193b3dca5cd4580ae8a4977cdb96ad5ad.t.5ryU56S66K6-5aSH5Y-w6LSm';
const DATASET='d73f0ef9cd74eccddd4b386df2caedaa2c864a23dbde0700486eb8af96d7f87d';
const SVC='d25a8606-717d-4b94-8cbc-09cd178eaf8f';
const DEF='c9d0a542-0e27-48f4-b950-77befbabfd85';
const COL='823839cf-1a71-4b29-ab47-651a7ebc101d';
const RANDOM='11111111-2222-4333-8444-555555555555';

async function probe({id,area,title,method='GET',path,body,expect=200,pick,note}){
  const h=mutating.has(method)?{Origin:origin}:{};
  const entry=await client.call(method,path,{body,headers:h});
  const okStatus=[].concat(expect).includes(entry.status);
  const issues=[];
  if(!okStatus)issues.push(`status ${entry.status} expected ${[].concat(expect).join('/')}`);
  if(okStatus&&pick)try{const extra=pick(entry.json,entry);if(extra&&extra.__issues)issues.push(...extra.__issues);}catch(err){issues.push('pick failed: '+String(err?.message??err));}
  const record={id,area,title,method,path,status:entry.status,ms:entry.durationMs,ok:issues.length===0,issues,code:entry.json?.code??null,message:entry.json?.message??null,note:note??null};
  if(!record.ok)raw[id]={request:{method,path,body:body??null},status:entry.status,body:entry.json===null?entry.text?.slice(0,3000):entry.json};
  results.push(record);
  return entry.json;
}

// governance boundary
await probe({id:'V01',area:'governance',title:'governance staleAfterHours=721 越上限',path:'/metaontoos-platform/data-api/governance?staleAfterHours=721',expect:[400,422]});
await probe({id:'V02',area:'governance',title:'governance staleAfterHours=0 非法',path:'/metaontoos-platform/data-api/governance?staleAfterHours=0',expect:[400,422]});
await probe({id:'V02b',area:'governance',title:'governance staleAfterHours=720 边界内',path:'/metaontoos-platform/data-api/governance?staleAfterHours=720',expect:200,pick:j=>({__issues:j?.freshness?.staleAfterHours===720?[]:[`echo ${j?.freshness?.staleAfterHours}`]})});
// pagination validation
await probe({id:'V03',area:'assets',title:'资产列表 page=0 非法',path:'/metaontoos-platform/data-api/assets?page=0',expect:[400,422]});
await probe({id:'V04',area:'assets',title:'资产列表 pageSize=abc 非法',path:'/metaontoos-platform/data-api/assets?pageSize=abc',expect:[400,422]});
await probe({id:'V05',area:'integration',title:'运行列表 pageSize=0 非法',path:'/metaontoos-platform/data-api/integration/runs?pageSize=0',expect:[400,422]});
await probe({id:'V06',area:'integration',title:'运行列表 page=1000001 超上限',path:'/metaontoos-platform/data-api/integration/runs?page=1000001',expect:[400,422]});
// mapping batch coverage + limits
await probe({id:'V07',area:'governance',title:'coverage 批量两个资产',path:`/metaontoos-platform/semantic-data-api/mapping/coverage?assetIds=${encodeURIComponent(ASSET+','+ASSET2)}`,expect:200,pick:j=>({__issues:Array.isArray(j?.items)?[]:['items not array']})});
const many=Array.from({length:51},(_,i)=>`${String(i).padStart(64,'0')}.d`).join(',');
await probe({id:'V08',area:'governance',title:'coverage 51 个资产超上限',path:`/metaontoos-platform/semantic-data-api/mapping/coverage?assetIds=${encodeURIComponent(many)}`,expect:[400,422]});
await probe({id:'V09',area:'governance',title:'映射运行 pageSize=51 超上限',path:'/metaontoos-platform/semantic-data-api/mapping/runs?pageSize=51',expect:[400,422]});
await probe({id:'V10',area:'governance',title:'映射运行 page=abc 非法',path:'/metaontoos-platform/semantic-data-api/mapping/runs?page=abc',expect:[400,422]});
// unknown / validation contracts on write surfaces (no state change)
await probe({id:'V11',area:'integration',title:'回填重试未知 404',method:'POST',path:`/metaontoos-platform/data-api/integration/backfills/${RANDOM}/retry`,body:{},expect:404});
await probe({id:'V12',area:'integration',title:'回填取消未知 404',method:'POST',path:`/metaontoos-platform/data-api/integration/backfills/${RANDOM}/cancel`,body:{},expect:404});
await probe({id:'V13',area:'integration',title:'未知数据集取消 404',method:'POST',path:`/metaontoos-platform/data-api/integration/schedules/${RANDOM}/cancel`,body:{},expect:[404,422]});
await probe({id:'V14',area:'integration',title:'未知运行取消 404',method:'POST',path:`/metaontoos-platform/data-api/integration/runs/${RANDOM}/cancel`,body:{},expect:404});
await probe({id:'V15',area:'integration',title:'未知运行恢复 404',method:'POST',path:`/metaontoos-platform/data-api/integration/runs/${RANDOM}/resume`,body:{},expect:[404,409,422]});
await probe({id:'V16',area:'integration',title:'事件重放未知 404',method:'POST',path:`/metaontoos-platform/data-api/integration/events/${RANDOM}/replay`,body:{},expect:404});
await probe({id:'V17',area:'integration',title:'来源操作回执未知 404',path:`/metaontoos-platform/data-api/integration/sources/845c2318-e314-41ba-9fe9-5504e24360ff/operations/data.query/receipts/${RANDOM}`,expect:[404,422]});
await probe({id:'V18',area:'integration',title:'数据集创建空体 422',method:'POST',path:'/metaontoos-platform/data-api/integration/datasets',body:{},expect:[400,422]});
await probe({id:'V19',area:'integration',title:'来源创建空体 422',method:'POST',path:'/metaontoos-platform/data-api/integration/sources',body:{},expect:[400,422]});
await probe({id:'V20',area:'compute',title:'计算定义 PUT 空体 422',method:'PUT',path:`/metaontoos-platform/data-api/compute/definitions/${DEF}`,body:{},expect:[400,422]});
await probe({id:'V21',area:'compute',title:'未知计算定义 DELETE 404',method:'DELETE',path:`/metaontoos-platform/data-api/compute/definitions/${RANDOM}`,expect:404});
await probe({id:'V22',area:'compute',title:'未知指标 consistency 404',method:'POST',path:`/metaontoos-platform/data-api/metrics/${RANDOM}/consistency`,body:{},expect:404});
await probe({id:'V23',area:'compute',title:'未知指标版本读取 404',path:`/metaontoos-platform/data-api/metrics/${RANDOM}/versions/1`,expect:404});
await probe({id:'V24',area:'compute',title:'列式删除未知 404',method:'DELETE',path:`/metaontoos-platform/data-api/columnar/${RANDOM}`,expect:404});
await probe({id:'V25',area:'compute',title:'列式导出未知资产 4xx',method:'POST',path:`/metaontoos-platform/data-api/assets/${ASSET2}/columnar`,body:{},expect:[400,404,422]});
await probe({id:'V26',area:'assets',title:'未知资产更新 404',method:'PUT',path:`/metaontoos-platform/data-api/assets/${'0'.repeat(64)}.t.bm9uZQ`,body:{name:'x'},expect:[400,404,422]});
await probe({id:'V27',area:'assets',title:'未知资产收藏 404',method:'POST',path:`/metaontoos-platform/data-api/assets/${'0'.repeat(64)}.t.bm9uZQ/favorite`,body:{favorite:true},expect:[400,404,422]});
await probe({id:'V28',area:'services',title:'服务创建空体 422',method:'POST',path:'/metaontoos-platform/data-api/services',body:{},expect:[400,422]});
await probe({id:'V29',area:'services',title:'未知服务更新 404',method:'PUT',path:`/metaontoos-platform/data-api/services/${RANDOM}`,body:{},expect:404});
await probe({id:'V30',area:'services',title:'未知消费方审批 404',method:'POST',path:`/metaontoos-platform/data-api/services/${SVC}/consumers/${RANDOM}/approve`,body:{},expect:[404,422]});
await probe({id:'V31',area:'services',title:'非法消费方 id 校验',method:'POST',path:`/metaontoos-platform/data-api/services/${SVC}/consumers/${encodeURIComponent('bad id!')}/approve`,body:{},expect:[400,404,422]});
await probe({id:'V32',area:'services',title:'调用非法 consumerId 格式 422',method:'POST',path:`/metaontoos-platform/data-api/services/${SVC}/invoke`,body:{requestId:`r9-data-${stamp}-badcid`,consumerId:'bad id!',limit:1},expect:[400,422]});
await probe({id:'V33',area:'governance',title:'提案审批未知 404',method:'POST',path:`/metaontoos-platform/data-api/metadata-changes/proposals/${RANDOM}/approve`,body:{},expect:404});
await probe({id:'V34',area:'governance',title:'提案 apply 未知 404',method:'POST',path:`/metaontoos-platform/data-api/metadata-changes/proposals/${RANDOM}/apply`,body:{},expect:404});
await probe({id:'V35',area:'notifications',title:'通知 limit=0 非法',path:'/metaontoos-platform/data-api/notifications?limit=0',expect:[400,422]});
await probe({id:'V36',area:'services',title:'调用记录 pageSize=4 低于下限',path:`/metaontoos-platform/data-api/services/${SVC}/invocations?pageSize=4`,expect:[400,422]});
await probe({id:'V37',area:'services',title:'调用记录 pageSize=100 上限内',path:`/metaontoos-platform/data-api/services/${SVC}/invocations?pageSize=100`,expect:200});
await probe({id:'V38',area:'compute',title:'列式列表 sourceKind=bogus 校验',path:'/metaontoos-platform/data-api/columnar?sourceKind=bogus',expect:[400,422]});
await probe({id:'V39',area:'compute',title:'列式列表 sourceKind=compute',path:'/metaontoos-platform/data-api/columnar?sourceKind=compute',expect:200});
await probe({id:'V40',area:'governance',title:'元数据日志 replay 未知条目 404',method:'POST',path:`/metaontoos-platform/data-api/metadata-changes/log/${RANDOM}/replay`,body:{force:true},expect:404});

const ok=results.filter(r=>r.ok).length;
const out={finishedAt:new Date().toISOString(),stamp,summary:{total:results.length,pass:ok,fail:results.length-ok},results};
await save('05-probe-results.json',out);
await save('05-raw-bodies.json',raw);
console.log(JSON.stringify({total:results.length,pass:ok,fail:results.length-ok,failed:results.filter(r=>!r.ok).map(f=>({id:f.id,title:f.title,status:f.status,issues:f.issues,code:f.code,message:f.message}))},null,1));
