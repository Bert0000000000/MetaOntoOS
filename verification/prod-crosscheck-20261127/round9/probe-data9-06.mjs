import {login,makeClient,save,gateway} from './data9-lib.mjs';
import {readFileSync} from 'node:fs';

const stamp=Date.now();
const origin='http://127.0.0.1:3103';
const auth=await login();
const client=makeClient({cookie:auth.cookie});
const raw={};const results=[];
const mutating=new Set(['POST','PUT','PATCH','DELETE']);
const DATASET='d73f0ef9cd74eccddd4b386df2caedaa2c864a23dbde0700486eb8af96d7f87d';
const SVC='d25a8606-717d-4b94-8cbc-09cd178eaf8f';
const COL='823839cf-1a71-4b29-ab47-651a7ebc101d';
const DEF='c9d0a542-0e27-48f4-b950-77befbabfd85';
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

const assets=await client.call('GET','/metaontoos-platform/data-api/assets?pageSize=3');
const ids=(assets.json?.items??[]).map(a=>a.id);
const twoReal=ids.slice(0,2);
raw['assets-sample']={count:ids.length,ids};
await probe({id:'W01',area:'governance',title:'coverage 两个真实资产',path:`/metaontoos-platform/semantic-data-api/mapping/coverage?assetIds=${twoReal.map(encodeURIComponent).join(',')}`,expect:200,
  pick:j=>{const items=j?.items??[];const issues=[];if(items.length!==2)issues.push(`items ${items.length} expected 2`);return {__issues:issues};}});
await probe({id:'W02',area:'governance',title:'coverage 未知但格式合法资产',path:`/metaontoos-platform/semantic-data-api/mapping/coverage?assetIds=${'a'.repeat(64)}.d`,expect:[200,404,422],note:'观察未知资产在 coverage 中的契约'});
await probe({id:'W03',area:'integration',title:'未知运行取消需 revision',method:'POST',path:`/metaontoos-platform/data-api/integration/runs/${RANDOM}/cancel`,body:{revision:1},expect:[404,409,422]});
await probe({id:'W04',area:'services',title:'未知服务更新（带 revision）',method:'PUT',path:`/metaontoos-platform/data-api/services/${RANDOM}`,body:{revision:1,name:'r9-x'},expect:[404,422]});
await probe({id:'W05',area:'compute',title:'列式列表 sourceKind=compute-result',path:'/metaontoos-platform/data-api/columnar?sourceKind=compute-result',expect:200});
await probe({id:'W06',area:'records',title:'平台记录 DELETE 未知对象',method:'DELETE',path:'/metaontoos-platform/data-api/records/unknown-type/unknown-object',expect:[400,404,422],note:'观察 DELETE 是否被同源守卫拦截'});
await probe({id:'W07',area:'compute',title:'DELETE 未知计算定义（带 Origin）',method:'DELETE',path:`/metaontoos-platform/data-api/compute/definitions/${RANDOM}`,expect:[403,404]});
await probe({id:'W08',area:'compute',title:'DELETE 未知列式快照',method:'DELETE',path:`/metaontoos-platform/data-api/columnar/${RANDOM}`,expect:[403,404]});

let cfgToken=null;
try{const cfg=JSON.parse(readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json','utf8'));cfgToken=cfg.apiToken??cfg.token??null;raw['config-keys']=Object.keys(cfg);}catch(err){raw['config-error']=String(err.message);}
async function backendCall(method,path,{origin:o,token,body}={}){
  const headers={Accept:'application/json',...(token?{Authorization:`Bearer ${token}`}:{}),...(body===undefined?{}:{'Content-Type':'application/json'}),...(o?{Origin:o}:{})};
  const response=await fetch('http://127.0.0.1:3104'+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),redirect:'error'});
  const text=await response.text();let json=null;try{json=JSON.parse(text);}catch{}
  return {status:response.status,json};
}
if(cfgToken){
  const withOrigin=await backendCall('DELETE',`/api/data/columnar/${RANDOM}`,{origin,token:cfgToken});
  raw['B01']=withOrigin;
  results.push({id:'B01',area:'auth-root-cause',title:'直连后端 DELETE+Origin 走通到处理层',method:'DELETE',path:'http://127.0.0.1:3104/api/data/columnar/:id',status:withOrigin.status,ok:withOrigin.status===404,issues:withOrigin.status===404?[]:[`status ${withOrigin.status}`],code:withOrigin.json?.code??null,message:withOrigin.json?.message??null,note:'证明 endpoint 可用，缺 Origin 才 403'});
  const noOrigin=await backendCall('DELETE',`/api/data/columnar/${RANDOM}`,{token:cfgToken});
  raw['B02']=noOrigin;
  results.push({id:'B02',area:'auth-root-cause',title:'直连后端 DELETE 无 Origin 被 403',method:'DELETE',path:'http://127.0.0.1:3104/api/data/columnar/:id',status:noOrigin.status,ok:noOrigin.status===403,issues:noOrigin.status===403?[]:[`status ${noOrigin.status}`],code:noOrigin.json?.code??null,message:noOrigin.json?.message??null});
  const postNoOrigin=await backendCall('POST',`/api/data/compute/definitions/${RANDOM}/runs`,{token:cfgToken,body:{requestId:'r9-probe-no-origin'}});
  raw['B03']=postNoOrigin;
  results.push({id:'B03',area:'auth-root-cause',title:'直连后端 POST 无 Origin 也被 403',method:'POST',path:'http://127.0.0.1:3104/api/data/compute/definitions/:id/runs',status:postNoOrigin.status,ok:postNoOrigin.status===403,issues:postNoOrigin.status===403?[]:[`status ${postNoOrigin.status}`],code:postNoOrigin.json?.code??null,message:postNoOrigin.json?.message??null});
  const getNoOrigin=await backendCall('GET','/api/data/services',{token:cfgToken});
  raw['B04']={status:getNoOrigin.status};
  results.push({id:'B04',area:'auth-root-cause',title:'直连后端 GET 无 Origin 正常',method:'GET',path:'http://127.0.0.1:3104/api/data/services',status:getNoOrigin.status,ok:getNoOrigin.status===200,issues:getNoOrigin.status===200?[]:[`status ${getNoOrigin.status}`],code:null,message:null});
}else{
  results.push({id:'B01',area:'auth-root-cause',title:'未取得本地 apiToken，跳过直连归因',method:'GET',path:'config',status:0,ok:false,issues:['apiToken missing'],code:null,message:null});
}

const ok=results.filter(r=>r.ok).length;
const out={finishedAt:new Date().toISOString(),stamp,summary:{total:results.length,pass:ok,fail:results.length-ok},results};
await save('06-probe-results.json',out);
await save('06-raw-bodies.json',raw);
console.log(JSON.stringify({total:results.length,pass:ok,fail:results.length-ok,failed:results.filter(r=>!r.ok).map(f=>({id:f.id,status:f.status,issues:f.issues,code:f.code,message:f.message})),observations:results.map(r=>({id:r.id,status:r.status,code:r.code,msg:r.message}))},null,1));
