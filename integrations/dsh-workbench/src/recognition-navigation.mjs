import {bindingFailure} from './recognition-binding-state.mjs';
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
/**
 * This state reports binding attempts only. Tools still revalidate live account
 * grants on every execution; a client-side success is never authorization.
 * @param {{source:any,identityKey:()=>string|undefined,fetch:typeof globalThis.fetch,onState?:(state:any)=>void,retryMs?:number,maxAttempts?:number,requestTimeoutMs?:number}} options
 */
export function bindRecognitionSession({source,identityKey,fetch,onState=()=>{},retryMs=300,maxAttempts=8,requestTimeoutMs=5000}){
 let active,stopped=false,currentKey;
 const attempts=Number.isFinite(maxAttempts)?Math.max(1,Math.min(8,Math.floor(maxAttempts))):8;
 const interval=Number.isFinite(retryMs)?Math.max(1,Math.min(1000,retryMs)):300;
 const timeout=Number.isFinite(requestTimeoutMs)?Math.max(1,Math.min(10000,requestTimeoutMs)):5000;
 const start=(force=false)=>{
  if(stopped)return;
  const id=source.getSnapshot().key,key=identityKey(),nextKey=JSON.stringify([key,id]);
  if(!force&&currentKey===nextKey)return;
  currentKey=nextKey;active?.abort();
  if(!key||!id){onState({bound:false,sessionId:id??'',status:'idle',retryable:false});return;}
  const abort=new AbortController();active=abort;
  const current=()=>!stopped&&!abort.signal.aborted&&active===abort&&source.getSnapshot().key===id&&identityKey()===key;
  const publish=state=>{if(current())onState({bound:false,sessionId:id,...state});};
  publish({status:'binding',retryable:false,attempt:1,maxAttempts:attempts,message:'正在绑定当前会话…'});
  void(async()=>{
   for(let attempt=1;attempt<=attempts&&current();attempt++){
    let failed;
    const request=new AbortController();
    const cancel=()=>request.abort();abort.signal.addEventListener('abort',cancel,{once:true});
    const timer=setTimeout(()=>request.abort(),timeout);
    let cancelled;
    try{
     // Race the whole response body as well as fetch. A stalled adapter or body
     // must not outlive the finite recovery budget or a replaced identity.
     const result=await Promise.race([
      (async()=>{const response=await fetch('/metaontoos-platform/recognition-session',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({sessionId:id}),signal:request.signal});let payload;try{payload=await response.json();}catch{/* Status still classifies non-JSON auth failures. */}return {response,payload};})(),
      new Promise((_,reject)=>{cancelled=()=>reject(new Error('Binding request aborted'));request.signal.addEventListener('abort',cancelled,{once:true});if(request.signal.aborted)cancelled();}),
     ]);
     if(!current())return;
     const {response,payload}=result;
     if(response.ok&&payload?.bound===true&&(!payload.sessionId||payload.sessionId===id)){publish({bound:true,status:'bound',retryable:false,attempt});return;}
     failed=bindingFailure(response.status,payload?.code);
    }catch{if(!current())return;failed=bindingFailure(undefined,'BINDING_UNAVAILABLE');}
    finally{clearTimeout(timer);abort.signal.removeEventListener('abort',cancel);if(cancelled)request.signal.removeEventListener('abort',cancelled);}
    const recoverable=failed.status==='not-ready'||failed.status==='unavailable'&&(failed.httpStatus===undefined||failed.httpStatus>=500);
    const again=recoverable&&attempt<attempts;
    publish({...failed,attempt,maxAttempts:attempts,retryable:!again,message:failed.message+(again?' 正在自动重试…':failed.status==='not-ready'||failed.status==='unavailable'?' 请重试绑定。':'')});
    if(!again)return;
    await new Promise(resolve=>{
     const done=()=>{clearTimeout(timer);abort.signal.removeEventListener('abort',done);resolve();};
     const timer=setTimeout(done,interval*Math.min(2**(attempt-1),16));abort.signal.addEventListener('abort',done,{once:true});
     if(abort.signal.aborted)done();
    });
   }
  })();
 };
 const update=()=>start(),unsubscribe=source.subscribe(update);update();
 return {update,retry:()=>start(true),dispose(){if(stopped)return;stopped=true;active?.abort();unsubscribe();}};
}
