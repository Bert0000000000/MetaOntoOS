import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {readRequestBody,closeIncompleteRequest,finishOversizedRequest} from './recognition-body.mjs';
import recognitionPolicy from '../../../frontend/packages/workbench/src/contracts/recognition-policy.json' with {type:'json'};
import {OBJECT_QUERY_LIMITS,validateObjectQueryEnvelope} from '../../../frontend/packages/workbench/src/contracts/object-query.mjs';

const prefix = '/metaontoos-platform/ontology-api';
// Phase 5 Slice 4: the ordinary model read (`/model`) and every legacy modeling write route are no
// longer proxied. The read-only archive is the only consumer left: frozen model snapshot + drafts.
// Kernel/modeling writes go through the semantic kernel host, not this legacy proxy.
const METHODS = [
  [/^\/objects\/query$/, ['POST']],
  [/^\/measures\/query$/, ['POST']],
  [/^\/recognition\/tasks$/, ['GET','POST']],
  [/^\/recognition\/tasks\/[A-Za-z0-9_-]{1,100}$/, ['GET']],
  [/^\/recognition\/tasks\/[A-Za-z0-9_-]{1,100}\/(?:draft|prepare|start|analyze|candidates|cancel|adopt)$/, ['POST']],
  // Read-only registration head: internal auto-* draft first, else active published model.
  [/^\/modeling\/registration-context$/, ['GET']],
  // Explicit archive read: the frozen PostgreSQL snapshot, never the current model.
  [/^\/archive\/model$/, ['GET']],
  // The archive page's read-only draft list. No draft write route survives.
  [/^\/drafts$/, ['GET']],
];
// Mirrors the only documented filter on a read route: `GET /drafts?status=draft`. The backend answers
// the same read with or without it, so refusing the parameter here would be a host-only defect.
const archiveFilters = (path,params) => {
  // ADR 0024: the registration head may name one object type. The host forwards only this exact,
  // bounded identity; any other query on this route stays refused.
  if (path === '/modeling/registration-context') return params.size === 0 || ([...params.keys()].every(key => key === 'typeId')
    && params.getAll('typeId').length === 1
    && /^[A-Za-z0-9_-]{1,128}$/.test(params.get('typeId') ?? ''));
  return path === '/drafts'
    && [...params.keys()].every(key => key === 'status')
    && params.getAll('status').length === 1
    && /^[a-z][a-z-]{0,39}$/i.test(params.get('status') ?? '');
};
const ontologyConfigFile = packageRoot => process.env.METAONTOOS_ONTOLOGY_CONFIG || resolve(packageRoot, '../../backend/.local/runtime-config.json');
function parseOntologyApiConfig(config) {
  if (!config || !Number.isInteger(config.port) || config.port < 1024 || config.port > 65535 || typeof config.apiToken !== 'string' || config.apiToken.length < 32 || !/^[A-Za-z0-9_-]{1,100}$/.test(config.workspaceId) || !/^[A-Za-z0-9_-]{1,100}$/.test(config.operatorId)) throw new Error('Business service private configuration does not identify a bound operator workspace.');
  if (config.auth !== undefined && (!config.auth || typeof config.auth !== 'object' || Array.isArray(config.auth))) throw new Error('Account service private configuration is invalid.');
  return {origin:`http://127.0.0.1:${config.port}`,token:config.apiToken,workspaceId:config.workspaceId,...(config.auth === undefined ? {} : {authMode:'account',...(/^[a-f0-9]{64}$/.test(config.auth.bootstrapTokenHash??'')?{bootstrapTokenHash:config.auth.bootstrapTokenHash}:{})})};
}
export async function readOntologyApiConfig(packageRoot) {
  let config;
  try { config = JSON.parse(await readFile(ontologyConfigFile(packageRoot),'utf8')); } catch(error) { if(error.code==='ENOENT') return null; throw new Error('Ontology service private configuration is unreadable.'); }
  return parseOntologyApiConfig(config);
}
export function readOntologyApiConfigSync(packageRoot) {
  let config;
  try { config = JSON.parse(readFileSync(ontologyConfigFile(packageRoot),'utf8')); } catch(error) { if(error.code==='ENOENT') return null; throw new Error('Ontology service private configuration is unreadable.'); }
  return parseOntologyApiConfig(config);
}
/** Forward one application session, never the official dsh or caller identity cookies. */
export function sessionCookieHeader(req) {
  const raw = req.headers.cookie;
  if (typeof raw !== 'string') return undefined;
  const matches = raw.split(';').map(part => part.trim()).filter(part => part.split('=', 1)[0] === 'metaontoos_session');
  return matches.length === 1 && /^metaontoos_session=[A-Za-z0-9_-]{1,512}$/.test(matches[0]) ? matches[0] : undefined;
}
export function createOntologyApiHandler({config, authorize, origin, maxBytes = 1024*1024, responseBytes, queryParameters = archiveFilters, pathPrefix=prefix, methods=METHODS, upstreamPrefix='/api/ontology',timeoutMs=15000,uploadTimeoutMs=120000,analyzeTimeoutMs=recognitionPolicy.analysisTimeoutMs+15000}) {
  return async (req,res) => {
    const finish = (status,message,code) => { closeIncompleteRequest(req,res);if(res.destroyed||res.writableEnded||res.headersSent)return;res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(code===undefined?{message}:{message,code})); };
    const rejection=authorize(req);
    if(rejection!==undefined) return finish(rejection,'需要当前工作台的操作员访问授权。');
    if(!config) return finish(503,'本体业务服务尚未配置，请启动本地业务后端；当前输入仍保留。');
    const callerOrigin=typeof origin==='function'?origin():origin;
    if(req.headers.origin && req.headers.origin!==callerOrigin || !['GET','HEAD'].includes(req.method) && req.headers.origin!==callerOrigin) return finish(403,'仅允许当前工作台的同源操作。');
    const rawPath=(req.url||'').slice(pathPrefix.length),separator=rawPath.indexOf('?'),path=separator<0?rawPath:rawPath.slice(0,separator);
    if(path.includes('%') || path.includes('..') || !req.url?.startsWith(pathPrefix)) return finish(400,'请求路径无效。');
    // The ordinary model read is retired rather than absent: say so instead of pretending the route
    // never existed, matching `GET /api/ontology/model` on the backend (410, same code and message).
    if(path==='/model' && req.method==='GET') return finish(410,'旧模型读路径已退役，请使用本体内核当前模型或只读归档。','LEGACY_MODEL_READ_RETIRED');
    // Only the read-only archive draft list documents a filter (`GET /drafts?status=draft`); the
    // backend ignores unknown query parameters, so the host must forward this one instead of
    // refusing a read that the backend answers. Embedded proxies (e.g. the AI host) may still
    // supply their own bounded validator.
    if(separator>=0 && (!queryParameters || !queryParameters(path,new URLSearchParams(rawPath.slice(separator+1)),req.method))) return finish(400,'请求路径无效。');
    const match=methods.find(([pattern])=>pattern.test(path));
    if(!match) return finish(404,'本体接口不存在。');
    if(!match[1].includes(req.method)) return finish(405,'该接口不支持此操作。');
    const recognition=path.startsWith('/recognition/');
    const objectQuery=path==='/objects/query';
    const bodyLimit=objectQuery?OBJECT_QUERY_LIMITS.requestBytes:path==='/recognition/tasks'&&req.method==='POST'?24*1024*1024:recognition&&/\/(?:candidates|adopt)$/.test(path)?2*1024*1024:maxBytes;
    const responseLimit=objectQuery?OBJECT_QUERY_LIMITS.responseBytes:recognition?24*1024*1024:responseBytes??maxBytes*2;
    const abort=new AbortController();
    const disconnected=()=>{if(!res.writableEnded)abort.abort();};
    req.once('aborted',disconnected);res.once('close',disconnected);
    const slowRecognition=recognition&&req.method==='POST'&&(path==='/recognition/tasks'||path.endsWith('/prepare'));
    const signal=AbortSignal.any([abort.signal,AbortSignal.timeout(path.endsWith('/analyze')?analyzeTimeoutMs:slowRecognition?uploadTimeoutMs:timeoutMs)]);
    try {
      let body;
      if(req.method!=='GET') {
        if(String(req.headers['content-type']||'').split(';',1)[0].trim().toLowerCase()!=='application/json') return finish(415,'请使用JSON业务请求。');
        if(Number(req.headers['content-length'])>bodyLimit) return finishOversizedRequest(req,()=>finish(413,'提交内容超过允许大小，当前输入仍保留。'));
        try { body=await readRequestBody(req,bodyLimit,signal); }
        catch(error) { return finish(signal.aborted?503:error.status??400,'请求读取失败或超时，当前输入仍保留。'); }
      }
      if(objectQuery){
        try{validateObjectQueryEnvelope(JSON.parse(body));}catch{return finish(422,'对象查询格式无效。');}
        const rejected=authorize(req);if(rejected!==undefined)return finish(rejected,'当前工作台授权已失效。');
      }
      const cookie=config.authMode==='account'?sessionCookieHeader(req):undefined;
      const response=await fetch(config.origin+upstreamPrefix+rawPath,{method:req.method,headers:{Authorization:`Bearer ${config.token}`,Accept:'application/json',...(cookie?{Cookie:cookie}:{}),...(config.authMode==='account' && !['GET','HEAD'].includes(req.method)?{Origin:callerOrigin}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body,redirect:'error',signal});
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
