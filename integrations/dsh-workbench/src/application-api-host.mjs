import {readOntologyApiConfig,sessionCookieHeader} from './ontology-api-host.mjs';
import {readRequestBody,closeIncompleteRequest} from './recognition-body.mjs';
import {APPLICATION_INGRESS_HEADER,APPLICATION_LIMITS,validateApplicationRequest} from '../../../frontend/packages/workbench/src/contracts/application.mjs';
export const applicationApiPrefix='/metaontoos-platform/application-api';
const routes=[[/^\/capability$/,'POST','capability'],[/^\/proposals$/,'POST','create'],[/^\/proposals\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/,'GET',null],[/^\/proposals\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\/confirm$/,'POST','confirm'],[/^\/proposals\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\/execute$/,'POST','execute']];
routes.push([/^\/proposals\/list$/,'POST','list']);
routes.push([/^\/proposals\/[a-f0-9-]{36}\/compensate$/,'POST','compensate']);
routes.push([/^\/apps\/list$/,'POST','apps-list']);
routes.push([/^\/apps\/save$/,'POST','app-save']);
routes.push([/^\/authoring\/catalog$/,'POST','authoring-catalog']);
routes.push([/^\/apps\/generate$/,'POST','app-generate']);
routes.push([/^\/apps\/[a-f0-9-]{36}$/,'GET',null]);
routes.push([/^\/apps\/[a-f0-9-]{36}\/publish$/,'POST','app-publish']);
routes.push([/^\/apps\/[a-f0-9-]{36}\/retire$/,'POST','app-retire']);
routes.push([/^\/apps\/[a-f0-9-]{36}\/versions$/,'GET',null]);
// Version identifiers are integers in 1..2147483647; out-of-range numbers are rejected before any upstream call.
const applicationVersion='(?:[1-9][0-9]{0,8}|1[0-9]{9}|20[0-9]{8}|21[0-3][0-9]{7}|214[0-6][0-9]{6}|2147[0-3][0-9]{5}|21474[0-7][0-9]{4}|214748[0-2][0-9]{3}|2147483[0-5][0-9]{2}|21474836[0-3][0-9]|214748364[0-7])';
routes.push([new RegExp(`^\\/apps\\/[a-f0-9-]{36}\\/versions\\/${applicationVersion}$`),'GET',null]);
routes.push([/^\/runs\/start$/,'POST','run-start']);
routes.push([/^\/runs\/list$/,'POST','run-list']);
routes.push([/^\/runs\/[a-f0-9-]{36}$/,'GET',null]);
routes.push([/^\/runs\/[a-f0-9-]{36}\/events$/,'POST','run-event']);
routes.push([/^\/runs\/[a-f0-9-]{36}\/close$/,'POST','run-close']);
/** Declared parameterized templates; the runtime regexes above enforce concrete UUID/action ids. */
export const applicationRouteTemplates=[/^\/proposals\/:id\/compensate$/,/^\/apps\/:id$/,/^\/apps\/:id\/publish$/,/^\/apps\/:id\/retire$/,/^\/apps\/:id\/versions$/,/^\/apps\/:id\/versions\/:version$/,/^\/runs\/:id$/,/^\/runs\/:id\/events$/,/^\/runs\/:id\/close$/];
/** Browser gateway only. The host sets the channel; caller markers never cross this boundary. */
export function createApplicationApiHandler({config,authorize,origin}){
 return async(req,res)=>{
  const finish=(status,value)=>{closeIncompleteRequest(req,res);if(res.destroyed||res.writableEnded||res.headersSent)return;res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(value));};
  // Each refusal names its actual cause: the proposal/authorization wording used to be attached to
  // path-shape mistakes (e.g. a query string), which misdirected callers to look for a proposal.
  const messages={APPLICATION_UNAVAILABLE:'应用服务尚未配置或暂不可用。',CALLER_IDENTITY_FORBIDDEN:'应用接口不接受调用方身份标记。',UNTRUSTED_ORIGIN:'仅允许当前工作台的同源应用请求。',UNAUTHORIZED:'请重新登录工作台。',FORBIDDEN:'当前工作台授权不足。',INVALID_PATH:'应用接口路径无效；应用接口不接受查询参数。',NOT_FOUND:'应用接口不存在。',METHOD_NOT_ALLOWED:'该应用接口不支持此请求方法。',JSON_REQUIRED:'应用请求必须使用 JSON。',INVALID_APPLICATION_REQUEST:'应用请求格式无效。',APPLICATION_RESPONSE_LIMIT:'应用服务响应超过上限。',APPLICATION_RESPONSE_INVALID:'应用服务响应无效。',APPLICATION_REQUEST_UNAVAILABLE:'应用服务暂不可用，请重试。'};
  const deny=(status,code)=>finish(status,{code,message:messages[code]??'应用请求未完成，请稍后重试。'});
  const admitted=()=>{const rejected=authorize(req);if(rejected!==undefined)throw Object.assign(Error(),{status:rejected,code:rejected===401?'UNAUTHORIZED':'FORBIDDEN'});};
  const abort=new AbortController(),signal=AbortSignal.any([abort.signal,AbortSignal.timeout(20000)]),disconnected=()=>{if(!res.writableEnded)abort.abort();};
  req.once('aborted',disconnected);res.once('close',disconnected);
  try{
   admitted();if(!config)return deny(503,'APPLICATION_UNAVAILABLE');
   if(Object.keys(req.headers).some(k=>k===APPLICATION_INGRESS_HEADER||/^x-(?:account|identity|workspace|user|operator|principal|tenant|role|channel)(?:-|$)/i.test(k)))return deny(422,'CALLER_IDENTITY_FORBIDDEN');
   const expected=typeof origin==='function'?origin():origin;
   if(req.headers.origin&&req.headers.origin!==expected||req.method!=='GET'&&req.headers.origin!==expected)return deny(403,'UNTRUSTED_ORIGIN');
   const path=(req.url??'').slice(applicationApiPrefix.length);
   if(!req.url?.startsWith(applicationApiPrefix)||/[?%#]/.test(path)||path.includes('..'))return deny(400,'INVALID_PATH');
   const route=routes.find(([pattern])=>pattern.test(path));if(!route)return deny(404,'NOT_FOUND');if(req.method!==route[1])return deny(405,'METHOD_NOT_ALLOWED');
   let body;
   if(req.method==='POST'){
    if(String(req.headers['content-type']??'').split(';')[0]!=='application/json')return deny(415,'JSON_REQUIRED');
    body=await readRequestBody(req,route[2]==='app-save'?APPLICATION_LIMITS.authoringRequestBytes:APPLICATION_LIMITS.requestBytes,signal);
    try{validateApplicationRequest(route[2],JSON.parse(body));}catch{return deny(422,'INVALID_APPLICATION_REQUEST');}
   }
   admitted();const cookie=sessionCookieHeader(req);
   const response=await fetch(config.origin+'/api/application'+path,{method:req.method,headers:{Authorization:`Bearer ${config.token}`,Origin:expected,Accept:'application/json',[APPLICATION_INGRESS_HEADER]:'human',...(cookie?{Cookie:cookie}:{}),...(body?{'Content-Type':'application/json'}:{})},body,signal,redirect:'error'});
   const chunks=[];let bytes=0;for await(const chunk of response.body??[]){bytes+=chunk.length;if(bytes>APPLICATION_LIMITS.responseBytes)return deny(502,'APPLICATION_RESPONSE_LIMIT');chunks.push(chunk);}
   admitted();if(!response.headers.get('content-type')?.includes('application/json'))return deny(502,'APPLICATION_RESPONSE_INVALID');
   finish(response.status,JSON.parse(Buffer.concat(chunks).toString('utf8')));
  }catch(error){deny(error.status??503,typeof error.code==='string'?error.code:'APPLICATION_REQUEST_UNAVAILABLE');}
  finally{req.off('aborted',disconnected);res.off('close',disconnected);}
 };
}
export async function registerApplicationApiHost(ctx,{packageRoot,config:providedConfig}){
 const config=providedConfig===undefined?await readOntologyApiConfig(packageRoot):providedConfig;
 const handler=createApplicationApiHandler({config,authorize:req=>ctx.connection.requestRejection(req),origin:`http://127.0.0.1:${ctx.webServer.port}`});
 ctx.effect(()=>ctx.webServer.register({kind:'prefix',path:applicationApiPrefix,handler}));return Boolean(config);
}
