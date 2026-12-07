import {mkdir,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';

export const here=dirname(fileURLToPath(import.meta.url));
export const evidence=join(here,'evidence-data10');
export const gateway='http://127.0.0.1:3103';
export const backend='http://127.0.0.1:3104';
export const accountId='0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e';
export const prefix='/metaontoos-platform';

export async function ensureDir(){await mkdir(evidence,{recursive:true});}

export function mask(value){
 if(typeof value!=='string')return value;
 return value.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,m=>`${m.slice(0,6)}***${m.slice(-2)}`).replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,'***@***');
}

/** dev-login: GET, do not follow the 303, harvest Set-Cookie. */
export async function devLogin(){
 const response=await fetch(gateway+prefix+'/auth/dev-login',{method:'GET',redirect:'manual',headers:{Accept:'application/json'}});
 const setCookies=response.headers.getSetCookie();
 const cookies=setCookies.map(c=>c.split(';')[0]);
 const text=await response.text().catch(()=>'');
 if(response.status!==303&&response.status!==302&&response.status!==200)throw new Error('dev-login failed '+response.status+' '+text.slice(0,200));
 if(!cookies.length||!cookies.some(c=>c.startsWith('metaontoos_session=')))throw new Error('dev-login returned no session cookie');
 return {cookie:cookies.join('; '),status:response.status,location:response.headers.get('location'),setCookieCount:setCookies.length,raw:text.slice(0,200)};
}

export function makeClient({cookie,headers:baseHeaders={}}={}){
 const log=[];
 async function call(method,path,{body,headers={},expectJson=true,timeoutMs=30000,raw=false,omitCookie=false,omitAccount=false,base=gateway}={}){
  const target=base+path;
  const started=Date.now();
  let response,text='',json=null,error=null;
  const h={Accept:'application/json'};
  if(!omitAccount)h['x-metaontoos-account-match']=accountId;
  if(!omitCookie&&cookie)h.Cookie=cookie;
  if(body!==undefined)h['Content-Type']='application/json';
  Object.assign(h,baseHeaders,headers);
  try{
   response=await fetch(target,{method,headers:h,body:body===undefined?undefined:(typeof body==='string'?body:JSON.stringify(body)),redirect:'manual',signal:AbortSignal.timeout(timeoutMs)});
   text=await response.text();
   if(expectJson&&text){try{json=JSON.parse(text);}catch{json=null;}}
  }catch(err){error=err?.name==='TimeoutError'?'timeout':String(err?.message??err);}
  const entry={method,path:path.split('?')[0],query:path.includes('?')?path.slice(path.indexOf('?')):undefined,status:response?.status??null,location:response?.headers.get('location')??undefined,durationMs:Date.now()-started,bytes:text.length,error,json,text:raw?text.slice(0,4000):undefined};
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
 if(entry.location)out.location=entry.location;
 if(entry.error)out.error=entry.error;
 if(entry.json!==null&&entry.json!==undefined){
  const body=entry.json;
  if(body&&typeof body==='object'&&!Array.isArray(body)){
   out.keys=Object.keys(body).slice(0,12);
   for(const key of ['items','runs','services','definitions','snapshots','notifications','metrics','assets']){
    if(Array.isArray(body[key]))out[key]=body[key].length;
   }
   if(typeof body.total==='number')out.total=body.total;
   if(typeof body.code==='string')out.code=body.code;
   if(typeof body.deleted==='boolean')out.deleted=body.deleted;
   if(typeof body.message==='string')out.message=mask(body.message.slice(0,240));
  }else if(Array.isArray(body))out.array=body.length;
 }else if(entry.status===200||entry.status===201){out.nonJson=true;}
 return out;
}

/** Write a JSON + a human.md evidence pair for one probe phase. */
export async function record(name,payload){
 await save(name+'.json',payload);
 const lines=[`# ${name}`,'',`generated: ${new Date().toISOString()}`,''];
 const checks=payload.checks??[];
 lines.push(`checks=${checks.length} pass=${checks.filter(c=>c.verdict==='pass').length} fail=${checks.filter(c=>c.verdict==='fail').length} blocked=${checks.filter(c=>c.verdict==='blocked').length}`,'');
 for(const c of checks){
  lines.push(`- [${c.verdict}] ${c.id} ${c.title}`);
  lines.push(`  - expected: ${c.expected}`);
  lines.push(`  - actual: ${c.actual}`);
  if(c.note)lines.push(`  - note: ${c.note}`);
 }
 if(payload.observations?.length)lines.push('','## observations','',...payload.observations.map(o=>'- '+o));
 await save(name+'.md',lines.join('\n'));
 return {json:name+'.json',md:name+'.md'};
}
