// Minimal CDP client used by the B-lane user-view acceptance for the production site.
// It launches a real Chrome, logs in through the real login form and exposes small helpers.
import {spawn} from 'node:child_process';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises';

export const ORIGIN='https://192.144.136.178';
export const CHROME='C:/Program Files/Google/Chrome/Application/chrome.exe';
export const OUT=resolve('verification/prod-lifecycle-20261211/agent-b');
export const SHOTS=resolve(OUT,'screens');

export async function readCredentials(){
  const file=resolve('.local/prod-admin.json');
  // The operator-written file may start with a UTF-8 BOM; JSON.parse rejects that.
  const raw=(await readFile(file,'utf8')).replace(/^\uFEFF/,'');
  const parsed=JSON.parse(raw);
  if(!parsed.email||!parsed.password)throw new Error('prod-admin.json is missing email/password');
  return {email:String(parsed.email),password:String(parsed.password)};
}

export async function launch({port=9351,width=1600,height=1200,profile}){
  await mkdir(SHOTS,{recursive:true});
  // Chrome's profile is a ~100MB temp artifact: keep it out of the evidence directory.
  const userDataDir=resolve(tmpdir(),'moo-agent-b',profile??('chrome-profile-'+Date.now()));
  const browser=spawn(CHROME,[
    '--headless=new',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    '--ignore-certificate-errors',
    '--no-first-run','--no-default-browser-check','--disable-gpu',
    `--window-size=${width},${height}`,
    '--disable-extensions','--disable-features=Translate,MediaRouter',
    'about:blank',
  ],{stdio:'ignore',windowsHide:true});
  let page=null;
  for(let i=0;i<150&&!page;i++){
    try{
      const list=await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      page=list.find(x=>x.type==='page'&&x.webSocketDebuggerUrl)??null;
    }catch{}
    if(!page)await sleep(200);
  }
  if(!page)throw new Error('no CDP page');
  const socket=new WebSocket(page.webSocketDebuggerUrl);
  const pending=new Map();let seq=0;
  socket.onmessage=e=>{const m=JSON.parse(e.data),p=pending.get(m.id);if(!p)return;pending.delete(m.id);m.error?p.reject(new Error(m.error.message)):p.resolve(m.result);};
  await new Promise((a,b)=>{socket.onopen=a;socket.onerror=b;});
  const send=(method,params={})=>new Promise((a,b)=>{const id=++seq;pending.set(id,{resolve:a,reject:b});socket.send(JSON.stringify({id,method,params}));});
  await send('Page.enable');await send('Runtime.enable');await send('DOM.enable');
  const api={
    send,browser,
    async ev(expression){
      const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
      if(r.exceptionDetails)throw new Error('eval failed: '+(r.exceptionDetails.exception?.description??r.exceptionDetails.text));
      return r.result?.value;
    },
    async body(){return api.ev('document.body?.innerText??""');},
    async url(){return api.ev('location.href');},
    async waitFor(expression,label,timeout=45000){
      const start=Date.now();
      let last;
      while(Date.now()-start<timeout){
        try{const v=await api.ev(expression);if(v)return v;}catch(error){last=error;}
        await sleep(250);
      }
      throw new Error(`waitFor timed out: ${label}${last?' ('+last.message+')':''}`);
    },
    async goto(url,{settle=2500}={}){
      await send('Page.navigate',{url});
      await api.waitFor('document.readyState==="complete"','load '+url,60000);
      if(settle)await sleep(settle);
    },
    async shot(name,{full=false}={}){
      const params={format:'png'};
      if(full){const m=await send('Page.getLayoutMetrics');const size=m.cssContentSize??m.contentSize;params.captureBeyondViewport=true;params.clip={x:0,y:0,width:Math.min(size.width,1600),height:Math.min(size.height,6000),scale:1};}
      const r=await send('Page.captureScreenshot',params);
      await mkdir(SHOTS,{recursive:true});
      await writeFile(resolve(SHOTS,name),Buffer.from(r.data,'base64'));
      return 'screens/'+name;
    },
    async clickText(label,{exact=false,scope='document'}={}){
      const ok=await api.ev(`(()=>{const root=${scope};const nodes=[...root.querySelectorAll('button,a,[role="button"],summary')];
        const match=nodes.find(x=>{const t=(x.textContent??'').replace(/\\s+/g,' ').trim();return ${exact}?t===${JSON.stringify(label)}:t.includes(${JSON.stringify(label)});});
        if(!match)return false;match.scrollIntoView({block:'center'});match.click();return true;})()`);
      if(!ok)throw new Error('clickText not found: '+label);
      return true;
    },
    async setFileInput(selector,absolutePath){
      const doc=await send('DOM.getDocument',{depth:-1,pierce:true});
      const {nodeId}=await send('DOM.querySelector',{nodeId:doc.root.nodeId,selector});
      if(!nodeId)throw new Error('file input not found: '+selector);
      await send('DOM.setFileInputFiles',{nodeId,files:[absolutePath]});
      return true;
    },
    async setValue(selector,value){
      const ok=await api.ev(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)return false;
        const proto=el instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;
        const setter=Object.getOwnPropertyDescriptor(proto,'value')?.set;
        setter?setter.call(el,${JSON.stringify(value)}):(el.value=${JSON.stringify(value)});
        el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`);
      if(!ok)throw new Error('setValue target missing: '+selector);
    },
    async selectByLabel(selector,{value,text}={}){
      const result=await api.ev(`(()=>{const s=document.querySelector(${JSON.stringify(selector)});if(!s)return {ok:false,why:'no-select'};
        const option=[...s.options].find(o=>(${JSON.stringify(value)}!==null&&o.value===${JSON.stringify(value)})||(${JSON.stringify(text)}!==null&&o.textContent.trim()===${JSON.stringify(text)})||(${JSON.stringify(text)}!==null&&o.textContent.includes(${JSON.stringify(text)})));
        if(!option)return {ok:false,why:'no-option',options:[...s.options].map(o=>o.textContent.trim()).slice(0,60)};
        const setter=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set;setter.call(s,option.value);
        s.dispatchEvent(new Event('change',{bubbles:true}));return {ok:true,value:option.value,text:option.textContent.trim()};})()`);
      return result;
    },
    async close(){try{socket.close();}catch{}try{browser.kill();}catch{}}
  };
  return api;
}

export function writeJson(path,value){return writeFile(resolve(path),JSON.stringify(value,null,2));}

/**
 * Log in through the real form when the session is gone. Reuses a live session otherwise, so a
 * retest run does not spend another login attempt on the rate-limited endpoint.
 */
export async function ensureLogin(page,{origin=ORIGIN}={}){
  const startUrl=page.url?await page.url():'';
  if(!/\/login/i.test(startUrl))return {ok:true,reusedSession:true,url:startUrl};
  const creds=await readCredentials();
  await page.waitFor(`Boolean(document.querySelector('input[name="email"]'))`,'email input',30000);
  await page.setValue('input[name="email"]',creds.email);
  await page.setValue('input[name="password"]',creds.password);
  await page.shot('login-filled.png').catch(()=>{});
  await page.ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/登录并进入工作台/.test(x.textContent??'')&&!x.disabled);if(!b)return false;b.click();return true;})()`);
  const outcome=await page.waitFor(`(()=>{if(!/\\/login/.test(location.href))return 'left-login';const a=document.querySelector('[role="alert"]');return a?'alert':'';})()`,'login',90000).catch(()=>'timeout');
  await sleep(4000);
  const url=await page.url();
  const alert=await page.ev(`(()=>{const a=document.querySelector('[role="alert"]');return a?a.textContent.trim():'';})()`).catch(()=>'');
  await page.shot('after-login.png').catch(()=>{});
  return {ok:outcome==='left-login',outcome,url,alert,reusedSession:false};
}

/** Click a center entry and wait until its landing really rendered; retries the click once. */
export async function openCenter(page,centerId,landingPattern,label='center landing'){
  await page.waitFor(`Boolean(document.querySelector('[data-testid="metaontoos-center-${centerId}"]'))`,'center nav',90000);
  for(let attempt=0;attempt<2;attempt++){
    await page.ev(`(()=>{const el=document.querySelector('[data-testid="metaontoos-center-${centerId}"]');if(!el)return false;el.click();return true;})()`);
    const ok=await page.waitFor(`${landingPattern}`,'<'+label+'>',25000).then(()=>true).catch(()=>false);
    if(ok)return true;
    await sleep(1500);
  }
  return false;
}

export {sleep};
