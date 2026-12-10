#!/usr/bin/env node
// Real-browser lifecycle acceptance on the fixed instance (CDP, no third-party dependency).
// Phases: login -> create type-model ontology -> save -> check -> publish -> read back ->
//         data center -> open the real agent chart session and screenshot its rendered chart.
// The only writes are the UI save/publish of a new acceptance type; the agent chart came from the
// separate agent-session run and is opened read-only here.
import {spawn} from 'node:child_process';
import {mkdir,readdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';

const ORIGIN='http://127.0.0.1:3103';
const CHROME='C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT=9335;
const out=resolve('verification/lifecycle-20261211');
const shots=resolve(out,'screens');
await mkdir(shots,{recursive:true});
await mkdir(resolve(out,'evidence'),{recursive:true});
const run=(process.env.ACCEPTANCE_RUN??new Date().toISOString().replace(/[-:.TZ]/g,'').slice(4,12));
const typeId=('ot-ui-'+run).toLowerCase().slice(0,128);
const typeName='UI 验收本体 '+run;
const evidence={origin:ORIGIN,startedAt:new Date().toISOString(),typeId,typeName,checks:[],screenshots:[],errors:[]};
const check=async(name,fn)=>{try{await fn();evidence.checks.push({name,passed:true});console.log('PASS',name);}catch(error){evidence.checks.push({name,passed:false,error:String(error.message??error)});console.log('FAIL',name,'::',error.message);}};

const profile=resolve(out,'chrome-profile-'+Date.now());
const browser=spawn(CHROME,['--headless=new',`--remote-debugging-port=${PORT}`,`--user-data-dir=${profile}`,'--no-first-run','--no-default-browser-check','--disable-gpu','--window-size=1440,1100','--disable-extensions','about:blank'],{stdio:'ignore',windowsHide:true});
process.on('exit',()=>{try{browser.kill();}catch{}});
let page=null;
for(let attempt=0;attempt<120&&!page;attempt++){
 try{const list=await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();page=list.find(item=>item.type==='page'&&item.webSocketDebuggerUrl)??null;}catch{}
 if(!page)await sleep(200);
}
if(!page)throw new Error('Chrome page target did not appear');
const socket=new WebSocket(page.webSocketDebuggerUrl);
const pending=new Map();let sequence=0;
socket.onmessage=event=>{const message=JSON.parse(event.data);const entry=pending.get(message.id);if(!entry)return;pending.delete(message.id);message.error?entry.reject(new Error(message.error.message)):entry.resolve(message.result);};
await new Promise((accept,reject)=>{socket.onopen=accept;socket.onerror=reject;});
const send=(method,params={})=>new Promise((accept,reject)=>{const id=++sequence;pending.set(id,{resolve:accept,reject});socket.send(JSON.stringify({id,method,params}));});
const evaluate=async expression=>{const result=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw new Error(result.exceptionDetails.text||'evaluate failed');return result.result?.value;};
const bodyText=()=>evaluate('document.body?.innerText??""');
const waitFor=async(expression,label,timeout=45000)=>{const started=Date.now();while(Date.now()-started<timeout){try{if(await evaluate(expression))return;}catch{}await sleep(300);}throw new Error(label+' timed out');};
const clickText=async(label,{exact=true}={})=>{const clicked=await evaluate(`(()=>{const node=[...document.querySelectorAll('button,a,[role="button"]')].find(item=>{const value=(item.textContent??'').trim();return ${exact?'value==='+JSON.stringify(label):'value.includes('+JSON.stringify(label)+')'};});if(!node)return false;node.scrollIntoView({block:'center'});node.click();return true;})()`);if(!clicked)throw new Error('missing clickable text '+label);};
const click=async selector=>{const clicked=await evaluate(`(()=>{const node=document.querySelector(${JSON.stringify(selector)});if(!node)return false;node.scrollIntoView({block:'center'});node.click();return true;})()`);if(!clicked)throw new Error('missing '+selector);};
const fill=async(selector,value)=>{const filled=await evaluate(`(()=>{const node=document.querySelector(${JSON.stringify(selector)});if(!node)return false;const setter=Object.getOwnPropertyDescriptor(node.constructor.prototype,'value')?.set??Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;setter.call(node,${JSON.stringify(value)});node.dispatchEvent(new Event('input',{bubbles:true}));node.dispatchEvent(new Event('change',{bubbles:true}));return node.value;})()`);if(filled!==value)throw new Error('could not fill '+selector);};
const screenshot=async name=>{const result=await send('Page.captureScreenshot',{format:'png'});const file=resolve(shots,name);await writeFile(file,Buffer.from(result.data,'base64'));evidence.screenshots.push('screens/'+name);console.log('SHOT',name);};

await send('Page.enable');await send('Runtime.enable');
await send('Page.navigate',{url:ORIGIN+'/metaontoos-platform/auth/dev-login'});
await waitFor('document.readyState==="complete"','dev login');
await sleep(2500);

// 1. Workbench shell.
await send('Page.navigate',{url:ORIGIN+'/workbench'});
await waitFor('document.readyState==="complete"','workbench');
await sleep(4000);
await waitFor(`Boolean(document.querySelector('[data-testid="metaontoos-center-ONTO"]'))`,'shell',60000);
await screenshot('01-workbench.png');
await check('workbench shell renders the five centers',async()=>{
 const document=await bodyText();
 for(const label of ['本体中心','数据中心','AI 中心','应用中心','共享配置'])if(!document.includes(label))throw new Error('missing '+label);
});

// 2. Ontology center landing.
await click('[data-testid="metaontoos-center-ONTO"]');
await waitFor(`/本体列表/.test(document.body?.innerText??"")`,'ontology landing',45000);
await waitFor(`/个版本 · 本页/.test(document.body?.innerText??"")`,'ontology type list',60000);
await screenshot('02-ontology-landing.png');
await check('ontology landing lists type versions without batch wording',async()=>{
 const document=await bodyText();
 if(!/个版本 · 本页/.test(document))throw new Error('missing type-version count');
 if(/发布批次|整库快照/.test(document))throw new Error('batch wording still rendered');
});

// 3. Create a new type-model ontology through the real dialog.
await clickText('新建 / 编辑本体');
await waitFor(`Boolean(document.querySelector('input[name="type-model-id"]'))`,'create dialog',20000);
await screenshot('03-create-dialog.png');
await fill('input[name="type-model-id"]',typeId);
await fill('input[name="type-model-name"]',typeName);
await clickText('确认创建');
await waitFor(`/已创建对象类型草稿/.test(document.body?.innerText??"")||/本体版本/.test(document.body?.innerText??"")`,'type editor',30000);
await sleep(1500);
await screenshot('04-type-editor.png');
await check('new ontology opens as a single object-type draft',async()=>{
 const document=await bodyText();
 if(!document.includes(typeName))throw new Error('type name not rendered');
 if(!/本体版本|创建对象|添加属性/.test(document))throw new Error('editor not rendered');
 if(/批次标识/.test(document))throw new Error('批次标识 wording still rendered');
});

// 4. Save the draft.
await clickText('保存草稿');
await waitFor(`/草稿 · 已保存/.test(document.body?.innerText??"")`,'draft saved',60000);
await screenshot('05-draft-saved.png');
await check('saving the new type returns a saved draft revision',async()=>{
 if(!/草稿 · 已保存/.test(await bodyText()))throw new Error('no saved state');
});

// 5. Check and publish through the same hard gate the product uses.
await clickText('发布校验');
await waitFor(`/发布校验通过/.test(document.body?.innerText??"")`,'publish check',90000);
await screenshot('06-check-passed.png');
await clickText('发布本体版本');
await waitFor(`/确认发布/.test(document.body?.innerText??"")`,'publish dialog',20000);
await screenshot('07-publish-dialog.png');
await clickText('确认发布');
await waitFor(`/已发布 · 只读/.test(document.body?.innerText??"")`,'published readonly',90000);
await screenshot('08-published.png');
await check('publishing the new type makes it the read-only active version',async()=>{
 const document=await bodyText();
 if(!/已发布 · 只读/.test(document))throw new Error('published state missing');
 if(!/本体版本/.test(document))throw new Error('version tab missing');
});

// 6. Read the published type back through the same host routes the product uses.
await check('published type is readable through the type-first host contract',async()=>{
 const login=await fetch(ORIGIN+'/metaontoos-platform/auth/dev-login',{redirect:'manual'});
 const cookie=(login.headers.getSetCookie?.()??[]).map(c=>c.split(';')[0]).filter(c=>c.startsWith('metaontoos_session=')).join('; ');
 const account=(await (await fetch(ORIGIN+'/metaontoos-platform/auth/session',{headers:{cookie,accept:'application/json'}})).json()).user.id;
 const response=await fetch(ORIGIN+'/metaontoos-platform/ontology-kernel-api/models/active?typeId='+encodeURIComponent(typeId),{headers:{cookie,'x-metaontoos-account-match':account,accept:'application/json'}});
 if(response.status!==200)throw new Error('active read '+response.status);
 const record=await response.json();
 const definition=record.definition;
 if(!definition||definition.modelId!==typeId)throw new Error('modelId mismatch');
 if(definition.objectTypes?.length!==1||definition.objectTypes[0].id!==typeId)throw new Error('not a type model');
 if(record.status!=='published')throw new Error('not published');
 const objects=await fetch(ORIGIN+'/metaontoos-platform/semantic-data-api/objects?typeId='+encodeURIComponent(typeId)+'&page=1&pageSize=1',{headers:{cookie,'x-metaontoos-account-match':account,accept:'application/json'}});
 if(objects.status!==200)throw new Error('objects read '+objects.status);
 evidence.published={modelId:typeId,version:definition.version,revision:record.revision,objects:(await objects.json()).pagination};
});

// 7. Data center reads a published type.
await click('[data-testid="metaontoos-center-DATA"]');
await sleep(1500);
await clickText('业务对象').catch(()=>{});
await waitFor(`/对象类型/.test(document.body?.innerText??"")`,'data center type selector',45000);
// Pick a type that actually has published instances (the newly created acceptance type has none).
await evaluate(`(()=>{const node=document.querySelector('select[name="semantic-model"]');if(!node)return false;const option=[...node.options].find(item=>item.value==='ot-mfg-0001'||(item.textContent??'').includes('制造 · 0001')||(item.textContent??'').includes('设备台账'));if(!option)return false;const setter=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set;setter.call(node,option.value);node.dispatchEvent(new Event('change',{bubbles:true}));return option.value;})()`).catch(()=>{});
await waitFor(`/第\s*\d+\s*\/\s*\d+\s*页|共\s*\d+\s*项|条记录/.test(document.body?.innerText??"")`,'data center records',45000).catch(()=>{});
await sleep(1500);
await screenshot('09-data-center.png');
await check('data center renders the semantic object explorer with records',async()=>{
 const document=await bodyText();
 if(!/对象类型/.test(document))throw new Error('missing type selector');
 if(!/共\s*\d+\s*项|条记录|记录\s*\d+/.test(document))throw new Error('no record paging');
 if(/发布批次|整库快照/.test(document))throw new Error('batch wording still rendered');
});

// 8. Open the real agent chart session and screenshot its rendered message chart.
await clickText('平台首页').catch(()=>{});
await sleep(2500);
await screenshot('10-platform-home.png');
await check('platform home renders without a false active-model error',async()=>{
 const document=await bodyText();
 if(/内核已发布的 active 本体模型暂不可用/.test(document))throw new Error('home still reports the retired workspace model as unavailable');
});
// Sessions live under the workspace group. Its expanded state persists across reloads, so probe
// instead of blindly toggling: only click while the chart session is not visible (max twice).
const chartTitle=(process.env.CHART_SESSION_TITLE??'列出对象类型并生成柱状图');
const sessionVisible=()=>evaluate(`[...document.querySelectorAll('[role="treeitem"]')].some(node=>(node.textContent??'').includes(${JSON.stringify(chartTitle)}))`);
for(let attempt=0;attempt<2&&!(await sessionVisible());attempt++){
 await evaluate(`(()=>{const node=[...document.querySelectorAll('[role="treeitem"]')].find(item=>(item.textContent??'').trim()==='未分组');if(!node)return false;node.click();return true;})()`).catch(()=>{});
 await sleep(1500);
}
await check('agent chart session is listed in the workbench',async()=>{
 const listed=await evaluate(`[...document.querySelectorAll('[role="treeitem"]')].some(node=>(node.textContent??'').includes(${JSON.stringify(chartTitle)}))`);
 if(!listed)throw new Error('chart session title not in sidebar: '+chartTitle);
});
if(await evaluate(`[...document.querySelectorAll('[role="treeitem"]')].some(node=>(node.textContent??'').includes(${JSON.stringify(chartTitle)}))`)){
 await evaluate(`(()=>{const node=[...document.querySelectorAll('[role="treeitem"]')].find(item=>(item.textContent??'').includes(${JSON.stringify(chartTitle)}));if(node)node.click();})()`);
 await sleep(4000);
 await waitFor(`/已覆盖|覆盖/.test(document.body?.innerText??"")||Boolean(document.querySelector('svg'))`,'chart card',40000).catch(()=>{});
 await screenshot('11-chart-message.png');
 await check('message renders the verified entity bar chart with coverage',async()=>{
  const document=await bodyText();
  if(!/已覆盖\s*\d+\s*\/\s*\d+\s*条/.test(document))throw new Error('coverage footer missing');
  if(!/制造·设备台账|ot-mfg-0001/.test(document))throw new Error('type label missing');
  const bars=await evaluate('document.querySelectorAll("svg rect, svg path").length');
  if(bars<1)throw new Error('no chart marks rendered');
  // The detail table is collapsed by default; its presence proves the per-entity data is attached.
  if(!/查看数据表（\d+项）/.test(document))throw new Error('entity detail table entry missing');
 });
}

evidence.finishedAt=new Date().toISOString();
evidence.passed=evidence.checks.every(item=>item.passed);
await writeFile(resolve(out,'evidence','ui-lifecycle-'+run+'.json'),JSON.stringify(evidence,null,2));
console.log('SUMMARY',JSON.stringify({typeId,passed:evidence.passed,checks:evidence.checks}));
browser.kill();socket.close();
process.exit(evidence.passed?0:1);
