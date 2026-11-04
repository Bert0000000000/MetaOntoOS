import {isIP} from 'node:net';
import {digest} from '../shared/identity.ts';
import type {DataHttpConfig} from '../../../frontend/packages/workbench/src/contracts/data-integration.ts';

export interface DataPostgresTarget {host:string;port:number;addresses?:string[]}
/** Pure trusted configuration; safe for launchers using native Node type stripping. */
export interface DataNetworkPolicy {
  allowedOrigins:{origin:string;addresses?:string[];readOnlyPostTemplates?:string[]}[];
  allowedPostgresTargets?:DataPostgresTarget[];
}
const canonicalAddress=(address:string):string=>isIP(address)===6?new URL('http://['+address+']/').hostname.slice(1,-1).toLowerCase():address;
const hostname=/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i;

export function validateDataNetworkPolicy(value:DataNetworkPolicy):void{
  try{
    if(!value||typeof value!=='object'||Array.isArray(value)||Reflect.ownKeys(value).some(key=>!['allowedOrigins','allowedPostgresTargets'].includes(String(key)))||!Object.hasOwn(value,'allowedOrigins')||!Array.isArray(value.allowedOrigins)||value.allowedOrigins.length>32)throw Error();
    const origins=new Set<string>();
    for(const entry of value.allowedOrigins){
      if(!entry||typeof entry!=='object'||Array.isArray(entry)||Reflect.ownKeys(entry).some(key=>!['origin','addresses','readOnlyPostTemplates'].includes(String(key)))||typeof entry.origin!=='string')throw Error();
      const url=new URL(entry.origin);
      if(!['http:','https:'].includes(url.protocol)||url.origin!==entry.origin||url.username||url.password||url.search||url.hash||origins.has(entry.origin))throw Error();
      origins.add(entry.origin);
      if(entry.addresses!==undefined&&(!Array.isArray(entry.addresses)||!entry.addresses.length||entry.addresses.length>16||entry.addresses.some(address=>typeof address!=='string'||!isIP(address))||new Set(entry.addresses.map(canonicalAddress)).size!==entry.addresses.length))throw Error();
      if(url.protocol==='http:'&&!entry.addresses)throw Error();
      const templates=entry.readOnlyPostTemplates;
      if(templates!==undefined&&(!Array.isArray(templates)||templates.length>32||templates.some(hash=>typeof hash!=='string'||!/^[a-f0-9]{64}$/.test(hash))||new Set(templates).size!==templates.length))throw Error();
    }
    if(value.allowedPostgresTargets!==undefined){
      if(!Array.isArray(value.allowedPostgresTargets)||value.allowedPostgresTargets.length>32)throw Error();
      const targets=new Set<string>();
      for(const target of value.allowedPostgresTargets){
        if(!target||typeof target!=='object'||Array.isArray(target)||Reflect.ownKeys(target).some(key=>!['host','port','addresses'].includes(String(key)))||typeof target.host!=='string')throw Error();
        if(!(isIP(target.host)||hostname.test(target.host))||target.host.length>253||/[\u0000- \u007f/\\@?#]/.test(target.host))throw Error();
        if(!Number.isSafeInteger(target.port)||target.port<1||target.port>65535)throw Error();
        if(target.addresses!==undefined&&(!Array.isArray(target.addresses)||!target.addresses.length||target.addresses.length>16||target.addresses.some(address=>typeof address!=='string'||!isIP(address))||new Set(target.addresses.map(canonicalAddress)).size!==target.addresses.length))throw Error();
        const key=target.host.toLowerCase()+':'+target.port;
        if(targets.has(key))throw Error();
        targets.add(key);
      }
    }
  }catch{throw Error('Invalid trusted data network policy');}
}

/** Runtime administrators approve the exact request, including its fixed body and pagination. */
export function dataPostTemplateFingerprint(config:DataHttpConfig):string{
  try{
    const request={url:new URL(config.url).href,method:config.method,query:config.query,body:config.body,auth:config.auth,pagination:config.pagination};
    return digest(request);
  }catch{throw Error('Invalid data POST template');}
}
