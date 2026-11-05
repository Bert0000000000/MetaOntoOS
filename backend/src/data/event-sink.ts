import http from 'node:http';
import https from 'node:https';
import type {LookupFunction} from 'node:net';
import {DomainError} from '../ontology/domain.ts';
import {resolveDataDestination,type DataNetworkPolicy} from './http-network.ts';
import type {EventOutboxClaim} from './event-store.ts';

export interface EventSink {deliver(event:EventOutboxClaim):Promise<void>}

/**
 * Controlled HTTP sink. The origin must be approved by the data network policy (the same policy
 * used for HTTP sources), the resolved address is pinned for the socket, redirects are rejected,
 * and the event id is sent as `Idempotency-Key`. No credential is ever part of the payload.
 */
export function createHttpEventSink(options:{url:string;policy?:DataNetworkPolicy;timeoutMs?:number}):EventSink{
  const timeoutMs=Math.max(1000,Math.min(60000,options.timeoutMs??10000));
  return {async deliver(event){
    const destination=await resolveDataDestination(options.url,options.policy),url=new URL(destination.url),body=JSON.stringify(event.payload);
    return new Promise<void>((resolve,reject)=>{
      let settled=false,request:http.ClientRequest|undefined;
      const finish=(error?:Error)=>{if(settled)return;settled=true;if(error){request?.destroy();reject(error);}else resolve();};
      const pinnedLookup:LookupFunction=(_host,_lookupOptions,callback)=>callback(null,_lookupOptions.all?[destination.address]:destination.address.address,destination.address.family);
      try{
        request=(url.protocol==='https:'?https:http).request(url,{
          method:'POST',agent:false,lookup:pinnedLookup,timeout:timeoutMs,
          headers:{'content-type':'application/json',accept:'application/json','accept-encoding':'identity','content-length':Buffer.byteLength(body,'utf8'),'idempotency-key':event.id},
        },response=>{
          const status=response.statusCode??0;let bytes=0;
          response.on('data',(chunk:Buffer)=>{
            bytes+=chunk.length;
            if(bytes>64*1024){finish(new DomainError('事件接收方响应超过上限。',502,'EVENT_SINK_RESPONSE_TOO_LARGE'));}
          });
          response.on('error',()=>finish(new DomainError('事件接收方连接失败。',502,'EVENT_SINK_NETWORK_ERROR')));
          response.on('aborted',()=>finish(new DomainError('事件接收方连接中断。',502,'EVENT_SINK_NETWORK_ERROR')));
          response.on('end',()=>{
            if(status>=200&&status<300)finish();
            else if(status>=300&&status<400)finish(new DomainError('事件接收方重定向不受支持。',502,'EVENT_SINK_REDIRECT'));
            else finish(new DomainError(`事件接收方返回 ${status}。`,502,'EVENT_SINK_STATUS'));
          });
        });
        request.on('timeout',()=>finish(new DomainError('事件接收方响应超时。',504,'EVENT_SINK_TIMEOUT')));
        request.on('error',()=>finish(new DomainError('事件接收方连接失败。',502,'EVENT_SINK_NETWORK_ERROR')));
        request.end(body);
      }catch(error){finish(error instanceof Error?error:new DomainError('事件接收方连接失败。',502,'EVENT_SINK_NETWORK_ERROR'));}
    });
  }};
}
