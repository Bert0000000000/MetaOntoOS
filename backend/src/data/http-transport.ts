import http from 'node:http';
import https from 'node:https';
import type {LookupFunction} from 'node:net';
import type {DataHttpConfig} from '../../../frontend/packages/workbench/src/contracts/data-integration.ts';
import {DomainError} from '../ontology/domain.ts';
import {dataPointer,validateHttpConfig} from './http-domain.ts';
import {dataPostTemplateFingerprint,resolveDataDestination,type DataNetworkPolicy} from './http-network.ts';

const MAX_BYTES=2*1024*1024,TIMEOUT_MS=10000;
type Page={records:unknown[];nextCursor:string|null;done:boolean;bytes:number};
const failure=(code:string,message:string,status=502)=>new DomainError(message,status,code);
const cancelled=()=>failure('DATA_HTTP_CANCELLED','数据源请求已取消。',409);

function untilAbort<T>(operation:Promise<T>,signal:AbortSignal):Promise<T>{
  return new Promise<T>((resolve,reject)=>{
    const abort=()=>reject(cancelled());
    if(signal.aborted){reject(cancelled());return;}
    signal.addEventListener('abort',abort,{once:true});
    operation.then(value=>{signal.removeEventListener('abort',abort);resolve(value);},error=>{signal.removeEventListener('abort',abort);reject(error);});
  });
}
function credential(config:DataHttpConfig,secret:unknown):string|undefined{
  if(config.auth.kind==='none')return undefined;
  if(typeof secret!=='string'||!secret||Buffer.byteLength(secret)>16*1024||/[\u0000-\u001f\u007f-\u009f\u0100-\uffff]/.test(secret))throw failure('DATA_HTTP_CREDENTIAL_UNAVAILABLE','数据源凭据不可用于此请求。',422);
  return secret;
}
function echoes(value:unknown,secret:string):boolean{
  const pending=[value];
  while(pending.length){
    const item=pending.pop();
    if(typeof item==='string'&&item.includes(secret))return true;
    if(item&&typeof item==='object')for(const [key,child] of Object.entries(item)){if(key.includes(secret))return true;pending.push(child);}
  }
  return false;
}
/** Compare decimal values without expanding an exponent or rounding through Number. */
function decimalValue(source:string):string|null{
  const match=/^(-?)([0-9]+)(?:\.([0-9]+))?(?:[eE]([+-]?[0-9]+))?$/.exec(source);
  if(!match)return null;
  const fraction=match[3]??'',significant=(match[2]!+fraction).replace(/^0+/,'');
  if(!significant)return '0';
  const exponent=Number(match[4]??'0');
  if(!Number.isSafeInteger(exponent))return null;
  const digits=significant.replace(/0+$/,''),shift=exponent-fraction.length+significant.length-digits.length;
  if(!Number.isSafeInteger(shift))return null;
  return match[1]+digits+'e'+shift;
}
function parsePage(raw:Buffer,config:DataHttpConfig,currentCursor:string|null,secret:string|undefined):Page{
  let text:string;try{text=new TextDecoder('utf-8',{fatal:true}).decode(raw);}catch{throw failure('DATA_HTTP_INVALID_JSON','数据源未返回有效 UTF-8 JSON。');}
  if(secret&&text.includes(secret))throw failure('DATA_HTTP_SECRET_ECHO','数据源响应回显了认证值，结果未保存。');
  let value:unknown;try{
    value=JSON.parse(text,(_key,item:unknown,context?:{source?:string})=>{
      if(typeof item==='number'&&(!Number.isFinite(item)||typeof context?.source!=='string'||decimalValue(context.source)!==decimalValue(String(item))))throw failure('DATA_HTTP_INVALID_JSON','数据源 JSON 包含不能完整保留的数值。');
      return item;
    });
  }catch{throw failure('DATA_HTTP_INVALID_JSON','数据源未返回有效 JSON。');}
  if(secret&&echoes(value,secret))throw failure('DATA_HTTP_SECRET_ECHO','数据源响应回显了认证值，结果未保存。');
  const records=dataPointer(value,config.recordsPath);
  if(!Array.isArray(records))throw failure('DATA_HTTP_INVALID_RECORDS','记录路径未指向 JSON 数组。');
  const pagination=config.pagination;
  if(pagination.kind==='none')return {records,nextCursor:null,done:true,bytes:raw.length};
  if(pagination.kind!=='cursor')return {records,nextCursor:null,done:records.length<pagination.size,bytes:raw.length};
  const next=dataPointer(value,pagination.nextCursorPath);
  if(next===undefined||next===null||next==='')return {records,nextCursor:null,done:true,bytes:raw.length};
  if(typeof next!=='string'||next.length>2048||/[\u0000-\u001f\u007f]/.test(next))throw failure('DATA_HTTP_INVALID_CURSOR','数据源下一游标格式无效。');
  if(next===currentCursor)throw failure('DATA_HTTP_CURSOR_LOOP','数据源返回了重复游标。');
  return {records,nextCursor:next,done:false,bytes:raw.length};
}
function responseError(status:number):DomainError{
  if(status>=300&&status<400)return failure('DATA_HTTP_REDIRECT','数据源重定向不受支持。');
  if(status===401||status===403)return failure('DATA_HTTP_AUTH_REJECTED','数据源拒绝了认证或访问授权。');
  if(status===429)return failure('DATA_HTTP_RATE_LIMITED','数据源请求频率超过限制。');
  if(status>=500)return failure('DATA_HTTP_UNAVAILABLE','数据源暂时不可用。');
  return failure('DATA_HTTP_STATUS','数据源返回了不支持的响应状态。');
}

function requestPage(config:DataHttpConfig,destination:Awaited<ReturnType<typeof resolveDataDestination>>,position:{index:number;cursor:string|null},secret:string|undefined,signal:AbortSignal):Promise<Page>{
  const url=new URL(destination.url);for(const [name,value] of Object.entries(config.query))url.searchParams.set(name,value);
  const pagination=config.pagination;
  if(pagination.kind!=='none'){
    if(pagination.kind==='page')url.searchParams.set(pagination.parameter,String(pagination.start+position.index));
    else if(pagination.kind==='offset')url.searchParams.set(pagination.parameter,String(position.index*pagination.size));
    else if(position.cursor!==null)url.searchParams.set(pagination.parameter,position.cursor);
    url.searchParams.set(pagination.sizeParameter,String(pagination.size));
  }
  const body=config.method==='POST'?JSON.stringify(config.body):undefined;
  const headers:Record<string,string|number>={accept:'application/json','accept-encoding':'identity'};
  if(body!==undefined){headers['content-type']='application/json';headers['content-length']=Buffer.byteLength(body);}
  if(config.auth.kind==='bearer')headers.authorization='Bearer '+secret;
  if(config.auth.kind==='header')headers[config.auth.headerName]=secret!;
  return new Promise<Page>((resolve,reject)=>{
    let settled=false,request:http.ClientRequest|undefined;
    const finish=(error?:Error,result?:Page)=>{
      if(settled)return;settled=true;signal.removeEventListener('abort',abort);
      if(error){reject(error);request?.destroy();}else resolve(result!);
    };
    const abort=()=>finish(cancelled());
    if(signal.aborted){finish(cancelled());return;}
    signal.addEventListener('abort',abort,{once:true});
    const pinnedLookup:LookupFunction=(_host,options,callback)=>callback(null,options.all?[destination.address]:destination.address.address,destination.address.family);
    try{
      request=(url.protocol==='https:'?https:http).request(url,{method:config.method,agent:false,headers,lookup:pinnedLookup},response=>{
        const status=response.statusCode??0;
        if(status<200||status>=300){finish(responseError(status));return;}
        if(!/^application\/(?:json|[a-z0-9!#$&^_.+-]+\+json)(?:\s*;|\s*$)/i.test(response.headers['content-type']??'')){finish(failure('DATA_HTTP_CONTENT_TYPE','数据源响应必须为 JSON。'));return;}
        const encoding=response.headers['content-encoding'];
        if(encoding!==undefined&&encoding.trim().toLowerCase()!=='identity'){finish(failure('DATA_HTTP_CONTENT_ENCODING','数据源返回了不支持的压缩编码。'));return;}
        const declared=response.headers['content-length'];
        if(declared!==undefined&&(!/^[0-9]+$/.test(declared)||Number(declared)>MAX_BYTES)){finish(failure('DATA_HTTP_RESPONSE_TOO_LARGE','数据源响应超过两 MiB。'));return;}
        let bytes=0;const chunks:Buffer[]=[];
        response.on('data',(chunk:Buffer)=>{
          if(settled)return;bytes+=chunk.length;
          if(bytes>MAX_BYTES){finish(failure('DATA_HTTP_RESPONSE_TOO_LARGE','数据源响应超过两 MiB。'));return;}
          chunks.push(chunk);
        });
        response.on('error',()=>finish(failure('DATA_HTTP_NETWORK_ERROR','数据源连接失败或响应中断。')));
        response.on('aborted',()=>finish(failure('DATA_HTTP_NETWORK_ERROR','数据源连接失败或响应中断。')));
        response.on('end',()=>{if(settled)return;try{finish(undefined,parsePage(Buffer.concat(chunks,bytes),config,position.cursor,secret));}catch(error){finish(error instanceof DomainError?error:failure('DATA_HTTP_INVALID_JSON','数据源未返回有效 JSON。'));}});
      });
      request.on('error',()=>finish(failure('DATA_HTTP_NETWORK_ERROR','数据源连接失败或响应中断。')));
      // An abort may arrive during a synchronous request constructor hook.
      if(signal.aborted){finish(cancelled());return;}
      request.end(body);
    }catch{finish(failure('DATA_HTTP_NETWORK_ERROR','数据源连接失败或响应中断。'));}
  });
}

/** One bounded page, including DNS and final admission; redirects are never followed. */
export async function readHttpPage(config:DataHttpConfig,input:{policy?:DataNetworkPolicy;position:{index:number;cursor:string|null};secret?:string;signal:AbortSignal;beforeSend?:()=>Promise<string|undefined>}):Promise<Page>{
  if(input.signal.aborted)throw cancelled();
  const checked=validateHttpConfig(config),position={...input.position};
  if(!Number.isSafeInteger(position.index)||position.index<0||position.cursor!==null&&(typeof position.cursor!=='string'||!position.cursor||position.cursor.length>2048||/[\u0000-\u001f\u007f]/.test(position.cursor))||checked.pagination.kind==='page'&&!Number.isSafeInteger(checked.pagination.start+position.index)||checked.pagination.kind==='offset'&&!Number.isSafeInteger(position.index*checked.pagination.size))throw failure('INVALID_DATA_HTTP_POSITION','数据源读取位置无效。',422);
  const controller=new AbortController();let timedOut=false;
  const abort=()=>controller.abort();input.signal.addEventListener('abort',abort,{once:true});
  const timer=setTimeout(()=>{timedOut=true;controller.abort();},TIMEOUT_MS);
  try{
    const destination=await untilAbort(resolveDataDestination(checked.url,input.policy),controller.signal);
    if(controller.signal.aborted)throw cancelled();
    if(checked.method==='POST'&&!destination.readOnlyPostTemplates.includes(dataPostTemplateFingerprint(checked)))throw failure('DATA_POST_TEMPLATE_NOT_APPROVED','此只读 POST 请求模板尚未由运行环境管理员批准。',422);
    const resolvedSecret=input.beforeSend?await untilAbort(input.beforeSend(),controller.signal):input.secret;
    if(controller.signal.aborted)throw cancelled();
    return await requestPage(checked,destination,position,credential(checked,resolvedSecret),controller.signal);
  }catch(error){
    if(timedOut)throw failure('DATA_HTTP_TIMEOUT','数据源请求超过十秒。',504);
    if(input.signal.aborted)throw cancelled();
    if(error instanceof DomainError)throw error;
    throw failure('DATA_HTTP_NETWORK_ERROR','数据源连接失败或响应中断。');
  }finally{clearTimeout(timer);input.signal.removeEventListener('abort',abort);}
}
