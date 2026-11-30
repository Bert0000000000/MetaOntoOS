import {mkdir,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';

export const here=dirname(fileURLToPath(import.meta.url));
export const evidence=join(here,'evidence-data9');
export const gateway='http://127.0.0.1:3103';
export const backend='http://127.0.0.1:3104';
export const accountId='0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e';
const email=process.env.METAONTOOS_ACCEPTANCE_EMAIL??'admin@metaontoos.com';
const password=process.env.METAONTOOS_ACCEPTANCE_PASSWORD??'';

export async function ensureDir(){await mkdir(evidence,{recursive:true});}

export function mask(value){
 if(typeof value!=='string')return value;
 return value.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,m=>`${m.slice(0,6)}***${m.slice(-2)}`).replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,'***@***');
}

export async function login(){
 const response=await fetch(gateway+'/metaontoos-platform/auth/login',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json',Origin:gateway},body:JSON.stringify({email,password}),redirect:'error'});
 const cookies=response.headers.getSetCookie().map(c=>c.split(';')[0]);
 const body=await response.json().catch(()=>null);
 if(response.status!==200)throw new Error('login failed '+response.status+' '+JSON.stringify(body));
 return {cookie:cookies.join('; '),status:response.status,body};
}

export function makeClient({cookie,session,cookieFor}={}){
 const log=[];
 async function call(method,path,{body,headers={},base=gateway,expectJson=true,timeoutMs=30000,raw=false}={}){
  const target=base+path;
  const started=Date.now();
  let response,text='',json=null,error=null;
  try{
   response=await fetch(target,{method,headers:{Accept:'application/json','x-metaontoos-account-match':accountId,...(cookie?{Cookie:typeof cookieFor==='function'?cookieFor():cookie}:{}),...(body===undefined?{}:{'Content-Type':'application/json'}),...headers},body:body===undefined?undefined:(typeof body==='string'?body:JSON.stringify(body)),redirect:'error',signal:AbortSignal.timeout(timeoutMs)});
   text=await response.text();
   if(expectJson&&text){try{json=JSON.parse(text);}catch{json=null;}}
  }catch(err){error=err?.name==='TimeoutError'?'timeout':String(err?.message??err);}
  const entry={method,path:path.split('?')[0],query:path.includes('?')?path.slice(path.indexOf('?')):undefined,status:response?.status??null,durationMs:Date.now()-started,bytes:text.length,error,json,text:raw?text:undefined};
  log.push(entry);
  return entry;
 }
 return {call,log};
}

export function brief(value,depth=0){
 if(value===null||value===undefined)return value;
 if(Array.isArray(value))return {__array:value.length,first:value.length&&depth<2?brief(value[0],depth+1):undefined};
 if(typeof value==='object'){
  if(depth>2)return {__keys:Object.keys(value).slice(0,8)};
  const out={};let n=0;
  for(const [key,item] of Object.entries(value)){
   if(n++>14){out['__more']=Object.keys(value).length-14;break;}
   out[key]=brief(item,depth+1);
  }
  return out;
 }
 if(typeof value==='string'&&value.length>120)return value.slice(0,117)+'...';
 return value;
}

export async function save(name,value){
 await ensureDir();
 const file=join(evidence,name);
 await writeFile(file,typeof value==='string'?value:JSON.stringify(value,null,2),'utf8');
 return file;
}

export function summarize(entry){
 const out={method:entry.method,path:entry.path,status:entry.status,durationMs:entry.durationMs,bytes:entry.bytes};
 if(entry.query)out.query=entry.query;
 if(entry.error)out.error=entry.error;
 if(entry.json!==null&&entry.json!==undefined){
  const body=entry.json;
  if(body&&typeof body==='object'&&!Array.isArray(body)){
   out.keys=Object.keys(body).slice(0,12);
   if(Array.isArray(body.items))out.items=body.items.length;
   if(Array.isArray(body.runs))out.runs=body.runs.length;
   if(Array.isArray(body.services))out.services=body.services.length;
   if(typeof body.total==='number')out.total=body.total;
   if(typeof body.code==='string')out.code=body.code;
   if(typeof body.message==='string')out.message=mask(body.message.slice(0,200));
  }else if(Array.isArray(body))out.array=body.length;
 }else if(entry.status===200){out.nonJson=true;}
 return out;
}
