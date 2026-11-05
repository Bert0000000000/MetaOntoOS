import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {readRequestBody,closeIncompleteRequest} from './recognition-body.mjs';
import recognitionPolicy from '../../../frontend/packages/workbench/src/contracts/recognition-policy.json' with {type:'json'};
import {OBJECT_QUERY_LIMITS,validateObjectQueryEnvelope} from '../../../frontend/packages/workbench/src/contracts/object-query.mjs';

const prefix = '/metaontoos-platform/ontology-api';
const METHODS = [
  [/^\/objects\/query$/, ['POST']],
  [/^\/measures\/query$/, ['POST']],
  [/^\/lineage$/, ['POST']],
  [/^\/recognition\/tasks$/, ['GET','POST']],
  [/^\/recognition\/tasks\/[A-Za-z0-9_-]{1,100}$/, ['GET']],
  [/^\/recognition\/tasks\/[A-Za-z0-9_-]{1,100}\/(?:draft|prepare|start|analyze|candidates|cancel|adopt)$/, ['POST']],
  [/^\/modeling\/(?:command|check|preview)$/, ['POST']],
  [/^\/modeling\/local-sources(?:\/[A-Za-z0-9_-]{1,200})?$/, ['GET']],
  [/^\/model$/, ['GET','PUT']], [/^\/mirror$/, ['GET']], [/^\/model\/publish$/, ['POST']],
  [/^\/import$/, ['POST']], [/^\/drafts$/, ['GET','POST']],
  [/^\/drafts\/copy$/, ['POST']], [/^\/drafts\/[A-Za-z0-9_-]+$/, ['PUT']],
  [/^\/drafts\/[A-Za-z0-9_-]+\/(?:remove|restore|complete)$/, ['POST']],
];
function localSourceQuery(path,parameters,method) {
  const entries=[...parameters.entries()];
  return method==='GET'&&path==='/modeling/local-sources'&&entries.length===1&&entries[0][0]==='objectId'&&Boolean(entries[0][1].trim())&&entries[0][1].length<=200;
}
export async function readOntologyApiConfig(packageRoot) {
  const file = process.env.METAONTOOS_ONTOLOGY_CONFIG || resolve(packageRoot, '../../backend/.local/runtime-config.json');
  let config;
  try { config = JSON.parse(await readFile(file,'utf8')); } catch(error) { if(error.code==='ENOENT') return null; throw new Error('Ontology service private configuration is unreadable.'); }
  if (!config || !Number.isInteger(config.port) || config.port < 1024 || config.port > 65535 || typeof config.apiToken !== 'string' || config.apiToken.length < 32 || !/^[A-Za-z0-9_-]{1,100}$/.test(config.workspaceId) || !/^[A-Za-z0-9_-]{1,100}$/.test(config.operatorId)) throw new Error('Business service private configuration does not identify a bound operator workspace.');
  if (config.auth !== undefined && (!config.auth || typeof config.auth !== 'object' || Array.isArray(config.auth))) throw new Error('Account service private configuration is invalid.');
  return {origin:`http://127.0.0.1:${config.port}`,token:config.apiToken,workspaceId:config.workspaceId,...(config.auth === undefined ? {} : {authMode:'account',...(/^[a-f0-9]{64}$/.test(config.auth.bootstrapTokenHash??'')?{bootstrapTokenHash:config.auth.bootstrapTokenHash}:{})})};
}
/** Forward one application session, never the official dsh or caller identity cookies. */
export function sessionCookieHeader(req) {
  const raw = req.headers.cookie;
  if (typeof raw !== 'string') return undefined;
  const matches = raw.split(';').map(part => part.trim()).filter(part => part.split('=', 1)[0] === 'metaontoos_session');
  return matches.length === 1 && /^metaontoos_session=[A-Za-z0-9_-]{1,512}$/.test(matches[0]) ? matches[0] : undefined;
}
export function createOntologyApiHandler({config, authorize, origin, maxBytes = 1024*1024, responseBytes, queryParameters=localSourceQuery, pathPrefix=prefix, methods=METHODS, upstreamPrefix='/api/ontology',timeoutMs=15000,analyzeTimeoutMs=recognitionPolicy.analysisTimeoutMs+15000}) {
  return async (req,res) => {
    const finish = (status,message) => { closeIncompleteRequest(req,res);if(res.destroyed||res.writableEnded||res.headersSent)return;res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify({message})); };
    const rejection=authorize(req);
    if(rejection!==undefined) return finish(rejection,'需要当前工作台的操作员访问授权。');
    if(!config) return finish(503,'本体业务服务尚未配置，请启动本地业务后端；当前输入仍保留。');
    const callerOrigin=typeof origin==='function'?origin():origin;
    if(req.headers.origin && req.headers.origin!==callerOrigin || !['GET','HEAD'].includes(req.method) && req.headers.origin!==callerOrigin) return finish(403,'仅允许当前工作台的同源操作。');
    const rawPath=(req.url||'').slice(pathPrefix.length),separator=rawPath.indexOf('?'),path=separator<0?rawPath:rawPath.slice(0,separator);
    if(path.includes('%') || path.includes('..') || !req.url?.startsWith(pathPrefix)||(separator>=0&&(!queryParameters||!queryParameters(path,new URLSearchParams(rawPath.slice(separator+1)),req.method)))) return finish(400,'请求路径无效。');
    const match=methods.find(([pattern])=>pattern.test(path));
    if(!match) return finish(404,'本体接口不存在。');
    if(!match[1].includes(req.method)) return finish(405,'该接口不支持此操作。');
    const recognition=path.startsWith('/recognition/');
    const objectQuery=path==='/objects/query';
    const bodyLimit=objectQuery?OBJECT_QUERY_LIMITS.requestBytes:path==='/recognition/tasks'&&req.method==='POST'?24*1024*1024:recognition&&/\/(?:candidates|adopt)$/.test(path)?2*1024*1024:maxBytes;
    const localSources=path==='/modeling/local-sources'||path.startsWith('/modeling/local-sources/');
    const responseLimit=objectQuery?OBJECT_QUERY_LIMITS.responseBytes:recognition?24*1024*1024:responseBytes??(localSources?8*1024*1024:maxBytes*2);
    const abort=new AbortController();
    const disconnected=()=>{if(!res.writableEnded)abort.abort();};
    req.once('aborted',disconnected);res.once('close',disconnected);
    const signal=AbortSignal.any([abort.signal,AbortSignal.timeout(path.endsWith('/analyze')?analyzeTimeoutMs:timeoutMs)]);
    try {
      let body;
      if(req.method!=='GET') {
        if(String(req.headers['content-type']||'').split(';',1)[0].trim().toLowerCase()!=='application/json') return finish(415,'请使用JSON业务请求。');
        if(Number(req.headers['content-length'])>bodyLimit) return finish(413,'提交内容超过允许大小，当前输入仍保留。');
        try { body=await readRequestBody(req,bodyLimit,signal); }
        catch(error) { return finish(signal.aborted?503:error.status??400,'请求读取失败或超时，当前输入仍保留。'); }
      }
      if(objectQuery){
        try{validateObjectQueryEnvelope(JSON.parse(body));}catch{return finish(422,'对象查询格式无效。');}
        const rejected=authorize(req);if(rejected!==undefined)return finish(rejected,'当前工作台授权已失效。');
      }
      // Local preview may reparse up to four saved originals, each bounded to 20s.
      // Keep request-body and ordinary mapped-preview deadlines unchanged.
      let localPreview=false;
      if(req.method==='POST'&&path==='/modeling/preview')try{localPreview=JSON.parse(body)?.request?.mode==='local';}catch{}
      const upstreamSignal=localPreview?AbortSignal.any([abort.signal,AbortSignal.timeout(90000)]):signal;
      const cookie=config.authMode==='account'?sessionCookieHeader(req):undefined;
      const response=await fetch(config.origin+upstreamPrefix+rawPath,{method:req.method,headers:{Authorization:`Bearer ${config.token}`,Accept:'application/json',...(cookie?{Cookie:cookie}:{}),...(config.authMode==='account' && !['GET','HEAD'].includes(req.method)?{Origin:callerOrigin}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body,redirect:'error',signal:upstreamSignal});
      const parts=[];let bytes=0;for await(const part of response.body??[]){bytes+=part.length;if(bytes>responseLimit){abort.abort();return finish(502,'业务服务响应无效，请重试。');}parts.push(part);}
      const payload=Buffer.concat(parts).toString('utf8');
      if(objectQuery){const rejected=authorize(req);if(rejected!==undefined)return finish(rejected,'当前工作台授权已失效。');}
      if(!response.headers.get('content-type')?.includes('application/json')) return finish(502,'业务服务响应无效，请重试。');
      JSON.parse(payload);
      res.writeHead(response.status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(payload);
    } catch { if(!res.destroyed)finish(503,'本体业务服务暂不可用，请重试；当前输入仍保留。'); }
    finally {req.off('aborted',disconnected);res.off('close',disconnected);}
  };
}
export async function registerOntologyApiHost(ctx,{packageRoot,config:providedConfig}) {
  const config=providedConfig === undefined ? await readOntologyApiConfig(packageRoot) : providedConfig;
  const handler=createOntologyApiHandler({config,authorize:req=>ctx.connection.requestRejection(req),origin:`http://127.0.0.1:${ctx.webServer.port}`});
  ctx.effect(()=>ctx.webServer.register({kind:'prefix',path:prefix,handler}));
  return Boolean(config);
}
