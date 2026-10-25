import {useEffect,useRef} from 'react';
import type {DataMappingService} from '../../contracts/data-mapping.ts';
export const mappingError=(error:unknown)=>{const e=error as {message?:string;code?:string;status?:number};return [e?.message??'对象映射请求失败。',e?.status,e?.code].filter(Boolean).join(' · ');};
/** Abort synchronously during identity render; effects and late transports share the same owner. */
export function useMappingOwner(service:DataMappingService,identityKey?:string,selectionKey?:string){
 const ref=useRef({service,identityKey,selectionKey,abort:new AbortController()});
 if(ref.current.service!==service||ref.current.identityKey!==identityKey||ref.current.selectionKey!==selectionKey){ref.current.abort.abort();ref.current={service,identityKey,selectionKey,abort:new AbortController()};}
 const owner=ref.current;
 useEffect(()=>()=>owner.abort.abort(),[owner]);
 return owner;
}
