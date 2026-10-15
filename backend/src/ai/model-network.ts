import {lookup} from 'node:dns/promises';
import {isIP} from 'node:net';
import {DomainError} from '../ontology/domain.ts';
export interface ModelNetworkPolicy {allowedOrigins:{origin:string;addresses?:string[]}[]}
type Address={address:string;family:number};
export function isPublicAddress(address:string):boolean{
 if(address==='168.63.129.16')return false;
 if(isIP(address)===4){const [a,b]=address.split('.').map(Number) as [number,number];return !(a===0||a===10||a===127||a>=224||a===169&&b===254||a===172&&b>=16&&b<=31||a===192&&(b===168||b===0||b===2||b===88)||a===100&&b>=64&&b<=127||a===198&&(b===18||b===19||b===51)||a===203&&b===0);}
 // Only global-unicast IPv6; exclude transition/tunnel, documentation and special allocations.
 if(isIP(address)===6){const normalized=new URL('http://['+address+']/').hostname.slice(1,-1).toLowerCase(),[first,second]=normalized.split(':');return /^[23][0-9a-f]{3}:/.test(normalized)&&first!=='2002'&&first!=='3fff'&&!(first==='2001'&&(parseInt(second||'0',16)<0x200||second==='db8'));}
 return false;
}
function safePinnedAddress(address:string):boolean{
 if(isPublicAddress(address))return true;
 if(isIP(address)===4){const [a,b]=address.split('.').map(Number) as [number,number];return a===127||a===10||a===172&&b>=16&&b<=31||a===192&&b===168;}
 if(isIP(address)===6){const normalized=new URL('http://['+address+']/').hostname.slice(1,-1).toLowerCase();return normalized==='::1'||/^f[cd][0-9a-f]{2}:/.test(normalized);}
 return false;
}
export function validateModelNetworkPolicy(value:ModelNetworkPolicy):void{
 if(!value||Object.keys(value).join(',')!=='allowedOrigins'||!Array.isArray(value.allowedOrigins)||value.allowedOrigins.length>32)throw Error('Invalid trusted model network policy');
 for(const item of value.allowedOrigins){const url=new URL(item.origin);if(url.origin!==item.origin||!['https:','http:'].includes(url.protocol)||url.username||url.password||Object.keys(item).some(k=>!['origin','addresses'].includes(k))||item.addresses!==undefined&&(!Array.isArray(item.addresses)||!item.addresses.length||item.addresses.length>16||item.addresses.some(a=>!isIP(a))))throw Error('Invalid trusted model origin');if(url.protocol==='http:'&&!item.addresses)throw Error('HTTP model origin requires explicit pinned addresses');}
}
export async function resolveModelDestination(endpoint:string,protocol:'openai-completions'|'openai-responses',policy?:ModelNetworkPolicy,resolver:(host:string)=>Promise<Address[]>=host=>lookup(host,{all:true,verbatim:true})){
 const url=new URL(endpoint);if(url.username||url.password||url.search||url.hash||!['http:','https:'].includes(url.protocol))throw new DomainError('模型服务基址无效。',422,'MODEL_DESTINATION_BLOCKED');
 if(policy)validateModelNetworkPolicy(policy);
 const approved=(policy?.allowedOrigins??[{origin:'https://api.deepseek.com'}]).find(entry=>entry.origin===url.origin);
 if(!approved)throw new DomainError('服务源尚未由运行环境管理员批准。',422,'MODEL_ORIGIN_NOT_APPROVED');
 if(!approved.addresses&&(url.protocol!=='https:'||url.port&&url.port!=='443'))throw new DomainError('模型端口或网络范围未获批准。',422,'MODEL_DESTINATION_BLOCKED');
 const host=url.hostname.replace(/^\[|\]$/g,''),addresses=isIP(host)?[{address:host,family:isIP(host)}]:await resolver(host);
 if(!addresses.length||addresses.length>32||addresses.some(a=>approved.addresses?!approved.addresses.includes(a.address)||!safePinnedAddress(a.address):!isPublicAddress(a.address)))throw new DomainError('模型解析地址不在获准网络范围。',422,'MODEL_DESTINATION_BLOCKED');
 url.pathname=url.pathname.replace(/\/+$/,'')+'/'+(protocol==='openai-completions'?'chat/completions':'responses');
 return {url,address:addresses[0]!};
}
