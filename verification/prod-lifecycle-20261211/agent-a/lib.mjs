// Shared CDP helper for the production lifecycle acceptance run (agent A).
// Chrome is launched once and kept alive so the session cookie persists and we never
// exceed the production login-attempt budget.
import {spawn} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises';

export const ORIGIN='https://192.144.136.178';
export const CHROME='C:/Program Files/Google/Chrome/Application/chrome.exe';
export const PORT=9345;
export const BASE=resolve('verification/prod-lifecycle-20261211/agent-a');
export const SHOTS=resolve(BASE,'screens');
// Keep Chromium's profile OUT of the deliverable directory: it is thousands of cache files.
export const PROFILE=resolve(tmpdir(),'mo-accept-chrome-profile');
export {sleep};

export async function ensureDirs(){await mkdir(SHOTS,{recursive:true});}

async function cdpPages(){
  try{
    const list=await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    return list.filter(x=>x.type==='page'&&x.webSocketDebuggerUrl);
  }catch{return [];}
}

/** Launch Chrome detached if it is not already listening. */
export async function launchChrome(){
  await ensureDirs();
  const existing=await cdpPages();
  if(existing.length)return {launched:false,pages:existing.length};
  spawn(CHROME,[
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${PROFILE}`,
    '--ignore-certificate-errors',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--window-size=1600,1200',
    '--disable-extensions',
    '--disable-features=Translate,MediaRouter',
    'about:blank',
  ],{stdio:'ignore',detached:true,windowsHide:true}).unref();
  for(let i=0;i<150;i++){
    const pages=await cdpPages();
    if(pages.length)return {launched:true,pages:pages.length};
    await sleep(200);
  }
  throw new Error('Chrome did not expose CDP on port '+PORT);
}

/** Attach to the existing browser + the app page target (never a devtools/extension target). */
export async function attach(){
  if(!(await cdpPages()).length)await launchChrome();
  const pages=await cdpPages();
  // Prefer the page already on the product origin, then about:blank, then anything.
  const page=pages.find(x=>String(x.url).includes('192.144.136.178'))
    ??pages.find(x=>x.url==='about:blank')
    ??pages[0];
  if(!page)throw new Error('no CDP page target');
  const socket=new WebSocket(page.webSocketDebuggerUrl);
  const pending=new Map();let seq=0;
  socket.onmessage=e=>{
    const m=JSON.parse(e.data),p=pending.get(m.id);
    if(!p)return;
    pending.delete(m.id);
    m.error?p.reject(new Error(m.error.message)):p.resolve(m.result);
  };
  await new Promise((a,b)=>{
    const t=setTimeout(()=>b(new Error('CDP websocket open timeout')),15000);
    socket.onopen=()=>{clearTimeout(t);a();};
    socket.onerror=e=>{clearTimeout(t);b(new Error('CDP websocket error'));};
  });
  const send=(method,params={})=>new Promise((a,b)=>{
    const id=++seq;
    const t=setTimeout(()=>{pending.delete(id);b(new Error('CDP timeout: '+method));},45000);
    pending.set(id,{resolve:v=>{clearTimeout(t);a(v);},reject:e=>{clearTimeout(t);b(e);}});
    socket.send(JSON.stringify({id,method,params}));
  });
  const ev=async(expression)=>{
    const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if(r.exceptionDetails)throw new Error('eval: '+(r.exceptionDetails.exception?.description??r.exceptionDetails.text));
    return r.result?.value;
  };
  const body=()=>ev('document.body?.innerText??""');
  const waitFor=async(expression,label,timeout=45000)=>{
    const start=Date.now();
    while(Date.now()-start<timeout){
      try{if(await ev(expression))return true;}catch{}
      await sleep(300);
    }
    throw new Error('waitFor timed out: '+label);
  };
  /** Soft wait: returns false instead of throwing. */
  const softWait=async(expression,label,timeout=45000)=>{
    try{await waitFor(expression,label,timeout);return true;}catch{return false;}
  };
  const shot=async(name,extra={})=>{
    const r=await send('Page.captureScreenshot',{format:'png',...extra});
    await writeFile(resolve(SHOTS,name),Buffer.from(r.data,'base64'));
    return 'screens/'+name;
  };
  const navigate=async(url,{settle=0,readyTimeout=45000}={})=>{
    await send('Page.navigate',{url});
    await waitFor('document.readyState==="complete"','readyState '+url,readyTimeout);
    if(settle)await sleep(settle);
  };
  const click=async(expression)=>{
    const ok=await ev(`(()=>{const n=${expression};if(!n)return false;n.click();return true;})()`);
    if(!ok)throw new Error('click target missing: '+expression);
    return true;
  };
  const clickText=async(label,tags='button,a,[role="button"]')=>
    click(`[...document.querySelectorAll(${JSON.stringify(tags)})].find(x=>(x.textContent??'').trim()===${JSON.stringify(label)})`);
  /** Type into a focused/selected element using real CDP key input (keeps secrets out of JS strings). */
  const typeInto=async(selector,text)=>{
    await ev(`(()=>{const n=document.querySelector(${JSON.stringify(selector)});if(!n)return false;n.focus();n.select?.();return true;})()`);
    await send('Input.insertText',{text});
    return true;
  };
  await send('Page.enable');
  await send('Runtime.enable');
  return {send,ev,body,waitFor,softWait,shot,navigate,click,clickText,typeInto,
    url:()=>ev('location.href'),close:()=>socket.close(),page};
}

export async function writeJson(name,value){
  await ensureDirs();
  const path=resolve(BASE,name);
  await mkdir(dirname(path),{recursive:true});
  await writeFile(path,JSON.stringify(value,null,2));
  return name;
}

export function newRunId(){
  const d=new Date();
  const p=n=>String(n).padStart(2,'0');
  return `${d.getFullYear()}${p(d.getMonth()+1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}
