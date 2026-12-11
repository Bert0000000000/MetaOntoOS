#!/usr/bin/env node
// Browser smoke for the type-first recognition panel: open the real upload/recognition dialog,
// load a ready task, select the acceptance target type and prove the new source-registration and
// adoption controls render. It does not perform the writes (the API E2E covers them).
import {spawn} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';

const ORIGIN='http://127.0.0.1:3103',CHROME='C:/Program Files/Google/Chrome/Application/chrome.exe',PORT=9337;
const out=resolve('verification/lifecycle-20261211'),shots=resolve(out,'screens');
await mkdir(shots,{recursive:true});
const target=process.env.TARGET_TYPE??process.argv[2];
if(!target)throw new Error('usage: TARGET_TYPE=ot-link-... ui-link-existing-smoke.mjs');
const evidence={origin:ORIGIN,target,checks:[],screenshots:[]};
const check=(name,ok,detail)=>{evidence.checks.push({name,passed:Boolean(ok),detail});console.log((ok?'PASS ':'FAIL ')+name+(detail?' :: '+detail:''));};
const browser=spawn(CHROME,['--headless=new',`--remote-debugging-port=${PORT}`,`--user-data-dir=${resolve(out,'chrome-profile-'+Date.now())}`,'--no-first-run','--no-default-browser-check','--disable-gpu','--window-size=1440,1100','--disable-extensions','about:blank'],{stdio:'ignore',windowsHide:true});
process.on('exit',()=>{try{browser.kill();}catch{}});
let page=null;for(let i=0;i<120&&!page;i++){try{const list=await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();page=list.find(x=>x.type==='page'&&x.webSocketDebuggerUrl)??null;}catch{}if(!page)await sleep(200);}
if(!page)throw new Error('no CDP page');
const socket=new WebSocket(page.webSocketDebuggerUrl),pending=new Map();let seq=0;
socket.onmessage=e=>{const m=JSON.parse(e.data),p=pending.get(m.id);if(!p)return;pending.delete(m.id);m.error?p.reject(new Error(m.error.message)):p.resolve(m.result);};
await new Promise((a,b)=>{socket.onopen=a;socket.onerror=b;});
const send=(method,params={})=>new Promise((a,b)=>{const id=++seq;pending.set(id,{resolve:a,reject:b});socket.send(JSON.stringify({id,method,params}));});
const ev=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.text);return r.result?.value;};
const body=()=>ev('document.body?.innerText??""');
const waitFor=async(expression,label,timeout=45000)=>{const start=Date.now();while(Date.now()-start<timeout){try{if(await ev(expression))return;}catch{}await sleep(300);}throw new Error(label+' timed out');};
const shot=async name=>{const r=await send('Page.captureScreenshot',{format:'png'});await writeFile(resolve(shots,name),Buffer.from(r.data,'base64'));evidence.screenshots.push('screens/'+name);};
const clickText=async label=>{const ok=await ev(`(()=>{const n=[...document.querySelectorAll('button,a,[role="button"]')].find(x=>(x.textContent??'').trim()===${JSON.stringify(label)});if(!n)return false;n.click();return true;})()`);if(!ok)throw new Error('missing '+label);};
await send('Page.enable');await send('Runtime.enable');
await send('Page.navigate',{url:ORIGIN+'/metaontoos-platform/auth/dev-login'});await waitFor('document.readyState==="complete"','login');await sleep(2500);
await send('Page.navigate',{url:ORIGIN+'/workbench'});await waitFor('document.readyState==="complete"','workbench');await sleep(4000);
await waitFor(`Boolean(document.querySelector('[data-testid="metaontoos-center-ONTO"]'))`,'shell',60000);
await ev(`document.querySelector('[data-testid="metaontoos-center-ONTO"]').click()`);
await waitFor(`/本体列表/.test(document.body?.innerText??"")`,'ontology landing');
await clickText('上传文档识别');
await waitFor(`Boolean(document.querySelector('[data-testid="ontology-recognition"]'))`,'recognition dialog',30000);
await sleep(2500);
const listText=(await body()).slice(0,1500);
check('recognition panel lists upload tasks',/recognition-equipment\.xlsx|任务/.test(listText),listText.replaceAll('\n',' | ').slice(0,300));
// Open the newest ready task by its file name or the first task button in the list.
const opened=await ev(`(()=>{const aside=document.querySelector('[data-testid="ontology-recognition"]');if(!aside)return false;const buttons=[...aside.querySelectorAll('button')].filter(b=>/recognition-equipment|设备表|已解析|待审核/.test(b.textContent??''));if(!buttons.length)return false;buttons[0].click();return true;})()`);
check('a ready recognition task opens in the panel',opened);
await sleep(3000);
await waitFor(`Boolean(document.querySelector('select[name="recognition-target-type"] option[value=${JSON.stringify(target)}]))`,'target type option',90000).catch(()=>{});
const selected=await ev(`(()=>{const s=document.querySelector('select[name="recognition-target-type"]');if(!s)return 'no-select';const option=[...s.options].find(o=>o.value===${JSON.stringify(target)});if(!option)return 'no-option';const setter=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set;setter.call(s,option.value);s.dispatchEvent(new Event('change',{bubbles:true}));return option.textContent;})()`);
check('the acceptance target type is selectable',selected!=='no-select'&&selected!=='no-option',String(selected));
await sleep(2500);
await waitFor(`/登记当前文件来源|关联已有对象/.test(document.body?.innerText??"")`,'type-first controls',30000);
const text=await body();
check('source registration control renders for the selected type',/登记当前文件来源/.test(text));
check('link-existing and adoption controls are available',/关联已有对象|采纳此候选/.test(text));
await shot('12-recognition-link-existing.png');
evidence.finishedAt=new Date().toISOString();evidence.passed=evidence.checks.every(item=>item.passed);
await writeFile(resolve(out,'evidence','ui-link-existing-'+target+'.json'),JSON.stringify(evidence,null,2));
console.log('SUMMARY',JSON.stringify({target,passed:evidence.passed,checks:evidence.checks}));
browser.kill();socket.close();process.exit(evidence.passed?0:1);
