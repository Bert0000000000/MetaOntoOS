import {isIP} from 'node:net';
import {digest} from '../shared/identity.ts';
import type {DataHttpConfig} from '../../../frontend/packages/workbench/src/contracts/data-integration.ts';

/** Pure trusted configuration; safe for launchers using native Node type stripping. */
export interface DataNetworkPolicy {allowedOrigins:{origin:string;addresses?:string[];readOnlyPostTemplates?:string[]}[]}
const canonicalAddress=(address:string):string=>isIP(address)===6?new URL('http://['+address+']/').hostname.slice(1,-1).toLowerCase():address;

export function validateDataNetworkPolicy(value:DataNetworkPolicy):void{
  try{
    if(!value||typeof value!=='object'||Array.isArray(value)||Reflect.ownKeys(value).length!==1||!Object.hasOwn(value,'allowedOrigins')||!Array.isArray(value.allowedOrigins)||value.allowedOrigins.length>32)throw Error();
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
  }catch{throw Error('Invalid trusted data network policy');}
}

/** Runtime administrators approve the exact request, including its fixed body and pagination. */
export function dataPostTemplateFingerprint(config:DataHttpConfig):string{
  try{
    const request={url:new URL(config.url).href,method:config.method,query:config.query,body:config.body,auth:config.auth,pagination:config.pagination};
    return digest(request);
  }catch{throw Error('Invalid data POST template');}
}
