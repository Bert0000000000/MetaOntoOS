import {isIP} from 'node:net';
/** Pure trusted-runtime configuration boundary, compatible with native Node type stripping. */
export interface ModelNetworkPolicy {allowedOrigins:{origin:string;addresses?:string[]}[]}
export function validateModelNetworkPolicy(value:ModelNetworkPolicy):void{
 if(!value||Object.keys(value).join(',')!=='allowedOrigins'||!Array.isArray(value.allowedOrigins)||value.allowedOrigins.length>32)throw Error('Invalid trusted model network policy');
 for(const item of value.allowedOrigins){const url=new URL(item.origin);if(url.origin!==item.origin||!['https:','http:'].includes(url.protocol)||url.username||url.password||Object.keys(item).some(k=>!['origin','addresses'].includes(k))||item.addresses!==undefined&&(!Array.isArray(item.addresses)||!item.addresses.length||item.addresses.length>16||item.addresses.some(a=>!isIP(a))))throw Error('Invalid trusted model origin');if(url.protocol==='http:'&&!item.addresses)throw Error('HTTP model origin requires explicit pinned addresses');}
}
