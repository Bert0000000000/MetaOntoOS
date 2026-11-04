import {lookup} from 'node:dns/promises';
import {isIP} from 'node:net';
import {DomainError} from '../ontology/domain.ts';
import {dataHttpUrl} from './http-domain.ts';
import {validateDataNetworkPolicy as validateTrustedDataNetworkPolicy,type DataNetworkPolicy} from './http-network-config.ts';
export {dataPostTemplateFingerprint,type DataNetworkPolicy} from './http-network-config.ts';

type Address={address:string;family:number};
const policyInvalid=():never=>{throw new DomainError('数据源网络批准配置无效。',422,'DATA_NETWORK_POLICY_INVALID');};
const blocked=():never=>{throw new DomainError('数据源地址不在获准网络范围。',422,'DATA_DESTINATION_BLOCKED');};
export const canonicalDataAddress=(address:string):string=>isIP(address)===6?new URL('http://['+address+']/').hostname.slice(1,-1).toLowerCase():address;
const canonicalAddress=canonicalDataAddress;

export function validateDataNetworkPolicy(value:DataNetworkPolicy):void{
  try{validateTrustedDataNetworkPolicy(value);}catch{policyInvalid();}
}

export function publicDataAddress(address:string):boolean{
  if(address==='168.63.129.16')return false;
  if(isIP(address)===4){
    const [a,b]=address.split('.').map(Number) as [number,number];
    return !(a===0||a===10||a===127||a>=224||a===169&&b===254||a===172&&b>=16&&b<=31||a===192&&(b===168||b===0||b===2||b===88)||a===100&&b>=64&&b<=127||a===198&&(b===18||b===19||b===51)||a===203&&b===0);
  }
  if(isIP(address)===6){
    const normalized=canonicalAddress(address),[first,second]=normalized.split(':');
    return /^[23][0-9a-f]{3}:/.test(normalized)&&first!=='2002'&&first!=='3fff'&&!(first==='2001'&&(parseInt(second||'0',16)<0x200||second==='db8'));
  }
  return false;
}
export function approvedDataAddress(address:string):boolean{
  if(publicDataAddress(address))return true;
  if(isIP(address)===4){
    const [a,b]=address.split('.').map(Number) as [number,number];
    return a===127||a===10||a===172&&b>=16&&b<=31||a===192&&b===168;
  }
  if(isIP(address)===6){const normalized=canonicalAddress(address);return normalized!=='fd00:ec2::254'&&(normalized==='::1'||/^f[cd][0-9a-f]{2}:/.test(normalized));}
  return false;
}

/** Resolve once; the transport supplies this exact address to Node's socket lookup. */
export async function resolveDataDestination(resource:string,policy?:DataNetworkPolicy,resolver:(host:string)=>Promise<Address[]>=host=>lookup(host,{all:true,verbatim:true})):Promise<{url:URL;address:Address;readOnlyPostTemplates:string[]}>{
  let url:URL;try{url=dataHttpUrl(resource);}catch{return blocked();}
  if(policy)validateDataNetworkPolicy(policy);
  const approved=policy?.allowedOrigins.find(entry=>entry.origin===url.origin);
  if(!approved)throw new DomainError('数据源尚未由运行环境管理员批准。',422,'DATA_ORIGIN_NOT_APPROVED');
  const readOnlyPostTemplates=[...(approved.readOnlyPostTemplates??[])];
  if(!approved.addresses&&(url.protocol!=='https:'||url.port&&url.port!=='443'))blocked();
  const host=url.hostname.replace(/^\[|\]$/g,'');
  if(/^(?:metadata|instance-data)$|(?:^|\.)(?:metadata\.google\.internal|metadata\.azure\.internal|instance-data\.ec2\.internal)$/i.test(host))blocked();
  let resolved:Address[];try{resolved=isIP(host)?[{address:host,family:isIP(host)}]:await resolver(host);}catch{return blocked();}
  const pinned=approved.addresses?.map(canonicalAddress);
  if(!Array.isArray(resolved)||!resolved.length||resolved.length>32||resolved.some(item=>{
    if(!item||!isIP(item.address)||isIP(item.address)!==item.family)return true;
    const address=canonicalAddress(item.address);
    return pinned?!pinned.includes(address)||!approvedDataAddress(address):!publicDataAddress(address);
  }))blocked();
  return {url,address:{address:canonicalAddress(resolved[0]!.address),family:resolved[0]!.family},readOnlyPostTemplates};
}
