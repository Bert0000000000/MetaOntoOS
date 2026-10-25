/** Diagnostic only: identical fetch arguments/results, no header/body/token recording. */
import {appendFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const output=process.env.MAPPING_GATE_TRACE_FILE;
if(output&&resolve(dirname(output))===resolve(root,'.local/ontology-mapping-acceptance')&&/^gate-trace-[A-Za-z0-9-]+\.jsonl$/.test(output.split(/[\\/]/).at(-1))){
 const original=globalThis.fetch;let active=0,sequence=0;
 const record=value=>{try{appendFileSync(output,JSON.stringify({at:new Date().toISOString(),pid:process.pid,...value})+'\n');}catch{/* Diagnostics never alter request behavior. */}};
 record({event:'preload-ready'});
 globalThis.fetch=async function(input,options){
  let url;try{url=new URL(input instanceof Request?input.url:String(input));}catch{return Reflect.apply(original,this,[input,options]);}
  if(url.origin!=='http://127.0.0.1:56657'||url.pathname!=='/api/auth/accounts')return Reflect.apply(original,this,[input,options]);
  const id=++sequence,started=performance.now();active++;record({event:'start',id,path:url.pathname,inflight:active});
  try{const response=await Reflect.apply(original,this,[input,options]);record({event:'response',id,path:url.pathname,status:response.status,ms:Math.round(performance.now()-started),inflight:active});return response;}
  catch(error){record({event:'error',id,path:url.pathname,errorName:error?.name??'Error',ms:Math.round(performance.now()-started),inflight:active});throw error;}
  finally{active--;}
 };
}
