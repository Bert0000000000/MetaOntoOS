// Real-browser smoke for ADR 0024 type-first ontology/data center on the fixed instance.
// Drives a headless Chrome over CDP (no Playwright dependency). Read-only: it opens panels and
// reads text; it never clicks save/publish.
import {spawn} from 'node:child_process';
import {mkdir,rm,writeFile} from 'node:fs/promises';
import {setTimeout as sleep} from 'node:timers/promises';
import {resolve} from 'node:path';

const ORIGIN='http://127.0.0.1:3103';
const CHROME='C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT=9333;
const out=resolve('verification/browser-smoke-20261211');
const profile=resolve(out,'chrome-profile-'+Date.now());
await mkdir(out,{recursive:true});

const browser=spawn(CHROME,[
 '--headless=new',`--remote-debugging-port=${PORT}`,`--user-data-dir=${profile}`,
 '--no-first-run','--no-default-browser-check','--disable-gpu','--window-size=1440,1000',
 '--disable-extensions','about:blank'
],{stdio:'ignore',windowsHide:true});
process.on('exit',()=>{try{browser.kill();}catch{}});

let page=null;
for(let attempt=0;attempt<100&&!page;attempt++){
 try{
  const response=await fetch(`http://127.0.0.1:${PORT}/json/list`);
  const list=await response.json();
  page=list.find(item=>item.type==='page'&&item.webSocketDebuggerUrl)??null;
 }catch{}
 if(!page)await sleep(200);
}
if(!page)throw new Error('Chrome page target did not appear');

const socket=new WebSocket(page.webSocketDebuggerUrl);
const pending=new Map();let sequence=0;
socket.onmessage=event=>{const message=JSON.parse(event.data);const entry=pending.get(message.id);if(!entry)return;pending.delete(message.id);message.error?entry.reject(new Error(message.error.message)):entry.resolve(message.result);};
await new Promise((accept,reject)=>{socket.onopen=accept;socket.onerror=reject;});
const send=(method,params={})=>new Promise((accept,reject)=>{const id=++sequence;pending.set(id,{resolve:accept,reject});socket.send(JSON.stringify({id,method,params}));});
const evaluate=async expression=>{const result=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw new Error(result.exceptionDetails.text||'evaluate failed');return result.result?.value;};
const text=()=>evaluate('document.body?.innerText??""');
const title=()=>evaluate('document.title');
const screenshot=async name=>{const result=await send('Page.captureScreenshot',{format:'png'});await writeFile(resolve(out,name),Buffer.from(result.data,'base64'));};
const waitFor=async (expression,label,timeout=30000)=>{const started=Date.now();while(Date.now()-started<timeout){try{if(await evaluate(expression))return;}catch{}await sleep(250);}throw new Error(label+' timed out');};
const click=async selector=>{const clicked=await evaluate(`(()=>{const node=document.querySelector(${JSON.stringify(selector)});if(!node)return false;node.click();return true;})()`);if(!clicked)throw new Error('missing '+selector);};
const clickText=async label=>{const clicked=await evaluate(`(()=>{const node=[...document.querySelectorAll('button,a')].find(item=>(item.textContent??'').trim()===${JSON.stringify(label)});if(!node)return false;node.click();return true;})()`);if(!clicked)throw new Error('missing text '+label);};
const checks=[];
const check=async(name,fn)=>{try{await fn();checks.push({name,passed:true});console.log('PASS '+name);}catch(error){checks.push({name,passed:false,error:error.message});console.log('FAIL '+name+' :: '+error.message);}};

await send('Page.enable');await send('Runtime.enable');
await send('Page.navigate',{url:ORIGIN+'/metaontoos-platform/auth/dev-login'});
await waitFor('document.readyState==="complete"','dev login load');
await sleep(1500);
await send('Page.navigate',{url:ORIGIN+'/'});
await waitFor('document.readyState==="complete"','app load');
await sleep(2500);
await screenshot('01-entry.png');
const entryText=await text();
console.log('ENTRY TITLE:',await title());
console.log('ENTRY TEXT:',entryText.slice(0,400).replaceAll('\n',' | '));

// The preview auth layer may gate the app. Enter preview if present, then wait for the sidebar.
if(entryText.includes('进入本地预览')){await clickText('进入本地预览').catch(()=>{});await sleep(1500);}
// The root route serves the public site; "进入工作台" opens the actual dsh workbench.
if(!entryText.includes('进入工作台')||!/metaontoos-center-ONTO/.test(await evaluate('document.body?.innerHTML??""'))){
 await clickText('进入工作台').catch(()=>{});
 await sleep(3500);
 await screenshot('02a-workbench-link.png');
 console.log('AFTER ENTER TEXT:',(await text()).slice(0,300).replaceAll('\n',' | '));
}
if((await text()).includes('进入本地预览')){await clickText('进入本地预览').catch(()=>{});await sleep(2000);}
await waitFor(`Boolean(document.querySelector('[data-testid="metaontoos-center-ONTO"]'))`,'ontology nav',30000);
await screenshot('02-shell.png');

await click('[data-testid="metaontoos-center-ONTO"]');
await sleep(2000);
// Without a workspace-wide active model the landing first resolves a 404 (it scans the bounded
// directory), then renders the type list. Give the real request time instead of a fixed sleep.
try{await waitFor(`/(个版本 · 本页|当前工作区按对象类型读取)/.test(document.body?.innerText??'')`,'type list',30000);}catch{}
await sleep(1500);
await screenshot('03-ontology-landing.png');
const ontologyText=await text();
console.log('ONTOLOGY TEXT:',ontologyText.slice(0,500).replaceAll('\n',' | '));

await check('ontology landing lists object types without batch wording',async()=>{
 if(!/本体列表/.test(ontologyText))throw new Error('missing 本体列表');
 if(!/对象类型/.test(ontologyText))throw new Error('missing 对象类型 list');
 if(/发布批次|整库快照/.test(ontologyText))throw new Error('batch wording is still rendered');
});

// Open the first listed type row (button that contains a version line).
let opened=null;
for(let attempt=0;attempt<30&&!opened;attempt++){
 opened=await evaluate(`(()=>{const buttons=[...document.querySelectorAll('button')];const row=buttons.find(node=>/版本\\s*\\d+\\.\\d+/.test(node.textContent??'')&&/内核修订/.test(node.textContent??''));if(!row)return null;row.click();return row.textContent.slice(0,60);})()`);
 if(!opened)await sleep(500);
}
console.log('OPENED TYPE:',opened);
await sleep(3000);
await screenshot('04-type-workbench.png');
const workbenchText=await text();
console.log('WORKBENCH TEXT:',workbenchText.slice(0,600).replaceAll('\n',' | '));

await check('type workbench opens with 本体版本 and no batch wording',async()=>{
 if(!opened)throw new Error('no type row was opened');
 if(!/本体版本/.test(workbenchText))throw new Error('missing 本体版本');
 if(/发布批次|整库快照/.test(workbenchText))throw new Error('batch wording is still rendered');
});

// Back to the shell: the center nav stays mounted; open the data center.
await click('[data-testid="metaontoos-center-DATA"]');
await sleep(2000);
// The data center opens on 数据目录; the semantic type selector lives in 业务对象.
await clickText('业务对象').catch(()=>{});
await waitFor(`/对象类型/.test(document.body?.innerText??'')`,'type selector',30000).catch(()=>{});
await waitFor(`/(共\\s*\\d+\\s*项|条记录|记录\\s*\\d+)/.test(document.body?.innerText??'')`,'record count',30000).catch(()=>{});
await sleep(1500);
await screenshot('05-data-center.png');
const dataText=await text();
console.log('DATA TEXT:',dataText.slice(0,700).replaceAll('\n',' | '));

await check('data center reads a type and shows records',async()=>{
 if(!/对象类型/.test(dataText))throw new Error('missing 对象类型 selector');
 if(!/制造 · 0001/.test(dataText))throw new Error('type label is not readable');
 if(!/ot-mfg-0001-\d+/.test(dataText))throw new Error('no record rows rendered');
 if(!/数据修订\s*\d+/.test(dataText))throw new Error('no data revision rendered');
 if(/发布批次|整库快照/.test(dataText))throw new Error('batch wording is still rendered');
});

const evidence={origin:ORIGIN,at:new Date().toISOString(),checks,screenshots:['01-entry.png','02-shell.png','03-ontology-landing.png','04-type-workbench.png','05-data-center.png'],entryText:entryText.slice(0,2000),ontologyText:ontologyText.slice(0,4000),workbenchText:workbenchText.slice(0,4000),dataText:dataText.slice(0,6000)};
await writeFile(resolve(out,'evidence.json'),JSON.stringify(evidence,null,2));
console.log('CHECKS',JSON.stringify(checks));
browser.kill();
socket.close();
process.exit(checks.every(item=>item.passed)?0:1);
