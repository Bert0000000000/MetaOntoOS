import {login,makeClient,save,gateway} from './data9-lib.mjs';
import {readFileSync} from 'node:fs';

const origin='http://127.0.0.1:3103';
const auth=await login();
const client=makeClient({cookie:auth.cookie});
const raw={};const results=[];
const RANDOM='11111111-2222-4333-8444-555555555555';
const COL='823839cf-1a71-4b29-ab47-651a7ebc101d';
const DEF='c9d0a542-0e27-48f4-b950-77befbabfd85';

const assets=await client.call('GET','/metaontoos-platform/data-api/assets?pageSize=3');
const ids=(assets.json?.items??[]).map(a=>a.id).slice(0,2);
const canonical=encodeURIComponent(ids.join(','));

async function gatewayProbe({id,title,method='GET',path,expect,pick}){
  const entry=await client.call(method,path,{headers:method==='GET'?{}:{Origin:origin}});
  const ok=[].concat(expect).includes(entry.status);
  const issues=[];if(!ok)issues.push(`status ${entry.status} expected ${[].concat(expect).join('/')}`);
  if(ok&&pick){const extra=pick(entry.json,entry);if(extra&&extra.__issues)issues.push(...extra.__issues);}
  const rec={id,title,method,path,status:entry.status,ok:issues.length===0,issues,code:entry.json?.code??null,message:entry.json?.message??null};
  if(!rec.ok)raw[id]={status:entry.status,body:entry.json};
  results.push(rec);return entry.json;
}

await gatewayProbe({id:'Y01',title:'coverage 规范化编码（%2C）两个真实资产',path:`/metaontoos-platform/semantic-data-api/mapping/coverage?assetIds=${canonical}`,expect:200,
  pick:j=>{const items=j?.items??[];return {__issues:items.length===2?[]:[`items ${items.length} expected 2`]};}});
await gatewayProbe({id:'Y02',title:'coverage 未编码逗号（非规范形式）',path:`/metaontoos-platform/semantic-data-api/mapping/coverage?assetIds=${ids.join(',')}`,expect:[400,422]});
await gatewayProbe({id:'Y03',title:'coverage 单个真实资产仍可用',path:`/metaontoos-platform/semantic-data-api/mapping/coverage?assetIds=${encodeURIComponent(ids[0])}`,expect:200});
await gatewayProbe({id:'Y04',title:'columnar 列表 compute-result 过滤',path:'/metaontoos-platform/data-api/columnar?sourceKind=compute-result',expect:[200,400]});
await gatewayProbe({id:'Y05',title:'columnar 列表 asset 过滤',path:'/metaontoos-platform/data-api/columnar?sourceKind=asset',expect:200});
await gatewayProbe({id:'Y06',title:'DELETE 计算定义（宿主路径）',method:'DELETE',path:`/metaontoos-platform/data-api/compute/definitions/${RANDOM}`,expect:[403,404]});
await gatewayProbe({id:'Y07',title:'DELETE 列式快照（宿主路径）',method:'DELETE',path:`/metaontoos-platform/data-api/columnar/${RANDOM}`,expect:[403,404]});

// direct backend attribution with host token + session cookie
const cfg=JSON.parse(readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json','utf8'));
const token=cfg.apiToken;
const cookie=auth.cookie;
const webOrigin=cfg.webOrigin??origin;
raw['config']={webOrigin,authMode:cfg.auth?.mode??null,hasToken:Boolean(token)};
async function backendCall(method,path,{withOrigin=false,withCookie=true,body,noAuth=false}={}){
  const headers={Accept:'application/json',...(noAuth?{}:{Authorization:`Bearer ${token}`}),...(withCookie?{Cookie:cookie}:{}),...(body===undefined?{}:{'Content-Type':'application/json'}),...(withOrigin?{Origin:webOrigin}:{})};
  const response=await fetch('http://127.0.0.1:3104'+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),redirect:'error'});
  const text=await response.text();let json=null;try{json=JSON.parse(text);}catch{}
  return {status:response.status,json};
}
const direct=[
  {id:'Z01',title:'直连 DELETE+Origin 到处理层（404）',method:'DELETE',path:`/api/data/columnar/${RANDOM}`,opts:{withOrigin:true},expect:404},
  {id:'Z02',title:'直连 DELETE 无 Origin（403 守卫）',method:'DELETE',path:`/api/data/columnar/${RANDOM}`,opts:{},expect:403},
  {id:'Z03',title:'直连 POST 无 Origin（403 守卫）',method:'POST',path:`/api/data/compute/definitions/${RANDOM}/runs`,opts:{body:{requestId:'r9-probe'}},expect:403},
  {id:'Z04',title:'直连 POST+Origin 到处理层（404）',method:'POST',path:`/api/data/compute/definitions/${RANDOM}/runs`,opts:{withOrigin:true,body:{requestId:'r9-probe'}},expect:404},
  {id:'Z05',title:'直连 GET 无 Origin 正常（200）',method:'GET',path:'/api/data/columnar?sourceKind=compute-result',opts:{},expect:200},
  {id:'Z06',title:'直连 DELETE 有 Origin 但无令牌（401）',method:'DELETE',path:`/api/data/columnar/${RANDOM}`,opts:{withOrigin:true,noAuth:true},expect:401}
];
for(const d of direct){
  const r=await backendCall(d.method,d.path,d.opts);
  const ok=r.status===d.expect;const issues=ok?[]:[`status ${r.status} expected ${d.expect}`];
  if(!ok)raw[d.id]={status:r.status,body:r.json};
  results.push({id:d.id,title:d.title,method:d.method,path:'3104'+d.path,status:r.status,ok:issues.length===0,issues,code:r.json?.code??null,message:r.json?.message??null});
}
// host behaviour replica: DELETE without any body never carries Origin; verify the gateway 403 body and confirm POST on same route family passes.
const delGateway=await client.call('DELETE',`/metaontoos-platform/data-api/compute/definitions/${RANDOM}`,{headers:{Origin:origin}});
raw['Y08']={status:delGateway.status,body:delGateway.json};
results.push({id:'Y08',title:'网关 DELETE 实际响应体',method:'DELETE',path:'/metaontoos-platform/data-api/compute/definitions/:id',status:delGateway.status,ok:delGateway.status===403&&delGateway.json?.code==='FORBIDDEN',issues:delGateway.status===403?[]:[`status ${delGateway.status}`],code:delGateway.json?.code??null,message:delGateway.json?.message??null});
const postGateway=await client.call('POST',`/metaontoos-platform/data-api/compute/definitions/${RANDOM}/runs`,{headers:{Origin:origin},body:{requestId:'r9-probe-gw'}});
raw['Y09']={status:postGateway.status,body:postGateway.json};
results.push({id:'Y09',title:'同族 POST 经网关可到处理层（404 定义不存在）',method:'POST',path:'/metaontoos-platform/data-api/compute/definitions/:id/runs',status:postGateway.status,ok:postGateway.status===404,issues:postGateway.status===404?[]:[`status ${postGateway.status}`],code:postGateway.json?.code??null,message:postGateway.json?.message??null});

const ok=results.filter(r=>r.ok).length;
const out={finishedAt:new Date().toISOString(),summary:{total:results.length,pass:ok,fail:results.length-ok},results};
await save('07-probe-results.json',out);
await save('07-raw-bodies.json',raw);
console.log(JSON.stringify({total:results.length,pass:ok,fail:results.length-ok,failed:results.filter(r=>!r.ok).map(f=>({id:f.id,status:f.status,issues:f.issues,code:f.code,message:f.message})),all:results.map(r=>({id:r.id,status:r.status,code:r.code,msg:r.message}))},null,1));
