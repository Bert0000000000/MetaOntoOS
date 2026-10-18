export function recognitionTaskFromHash(hash){const match=/^#ontology-recognition=([A-Za-z0-9_%~-]+)$/.exec(hash);if(!match)return undefined;try{const id=decodeURIComponent(match[1]);return /^[A-Za-z0-9_-]{1,100}$/.test(id)?id:undefined;}catch{return undefined;}}
/** @param {Window} target @param {(id:string)=>void} selectPanel */
export function observeRecognitionNavigation(target,selectPanel){
 const changed=()=>{if(recognitionTaskFromHash(target.location.hash))selectPanel('metaontoos-center-ONTO');};
 const clicked=event=>{
  if(event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
  const anchor=event.target?.closest?.('a[href]');if(!anchor||anchor.hasAttribute('download'))return;
  let url;try{url=new URL(anchor.getAttribute('href'));}catch{return;}
  if(!['http:','https:'].includes(url.protocol)||url.origin!==target.location.origin||url.username||url.password||!['/','/workbench'].includes(url.pathname)||url.search||!recognitionTaskFromHash(url.hash))return;
  // Capture before the official Markdown external-link delegate. Other URLs
  // and modified activations retain the host's normal navigation semantics.
  event.preventDefault();event.stopImmediatePropagation();
  if(target.location.hash===url.hash)target.dispatchEvent(new Event('hashchange'));
  else target.location.hash=url.hash;
 };
 target.addEventListener('hashchange',changed);target.addEventListener('click',clicked,{capture:true});changed();
 return ()=>{target.removeEventListener('hashchange',changed);target.removeEventListener('click',clicked,{capture:true});};
}
/** Observe the official raw Session selector, independently of global panels. */
/** @param {{source:any,identityKey:()=>string|undefined,fetch:typeof globalThis.fetch,onState?:(state:{bound:boolean,sessionId:string,message?:string})=>void,retryMs?:number}} options */
export function bindRecognitionSession({source,identityKey,fetch,onState=()=>{},retryMs=300}){
 let active,stopped=false,currentKey;
 const update=()=>{const id=source.getSnapshot().key,key=identityKey();if(currentKey===key+'\0'+id)return;currentKey=key+'\0'+id;active?.abort();if(stopped||!key||!id)return;const abort=new AbortController();active=abort;
  void(async()=>{for(let attempt=0;attempt<8;attempt++){try{const response=await fetch('/metaontoos-platform/recognition-session',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({sessionId:id}),signal:abort.signal});const payload=await response.json();if(abort.signal.aborted||source.getSnapshot().key!==id||identityKey()!==key)return;if(response.ok){onState({bound:true,sessionId:id});return;}if(response.status!==409&&response.status!==503)throw Error('Binding rejected');}catch{if(abort.signal.aborted)return;}if(attempt<7)await new Promise(resolve=>{const timer=setTimeout(resolve,retryMs);abort.signal.addEventListener('abort',()=>{clearTimeout(timer);resolve();},{once:true});});}if(!abort.signal.aborted)onState({bound:false,sessionId:id,message:'当前会话账号绑定未就绪，请重新打开会话。'});})();
 };
 const unsubscribe=source.subscribe(update);update();return {update,dispose(){stopped=true;active?.abort();unsubscribe();}};
}
