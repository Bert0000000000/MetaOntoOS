import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const frontend=fileURLToPath(new URL('../../../',import.meta.url));
const {build}=createRequire(new URL('../../../package.json',import.meta.url))('esbuild');
const {chromium}=createRequire(process.env.METAONTOOS_PLAYWRIGHT_PACKAGE||'C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json')('playwright');
const flags={plan:true,goal:false,subagents:true,agentTeams:false,mcp:true,webSearch:true,webFetch:false,fileEditing:true,shell:true,backgroundJobs:false,sessionLog:false};
const runtime={status:'applied',publishedVersion:2,appliedVersion:2,checkedAt:'2026-10-15T00:00:00Z',appliedAt:'2026-10-15T00:00:00Z',scope:'new-sessions',message:'已验证预设读回',flags,features:Object.keys(flags).map(id=>({id,availableIn:id==='plan'?['standard','ptc','cordis']:['standard'],detail:id==='mcp'?'允许 MCP；尚未配置服务器':'新会话使用此策略'}))};
const snapshot={state:{schemaVersion:1,revision:1,updatedAt:'2026-10-15T00:00:00Z',members:[],groups:[],resources:[],roles:[],policies:[],credentials:[],retiredCredentialIds:[],identity:{draft:{sessionMinutes:60},effective:{sessionMinutes:60},version:1},settings:{draft:{},effective:{},version:1,overrides:[],draftOverrides:[]},dsh:{draft:{...flags,plan:false},effective:{...flags},version:3}},operatorId:'test',canManage:true,runtime:{dsh:'not-connected',identity:'host-bound'}};
const script=(await build({absWorkingDir:frontend,stdin:{contents:`import React from 'react';import{createRoot}from'react-dom/client';import{SharedPage}from'./packages/workbench/src/features/shared/SharedPage';import{WorkbenchUIProvider}from'./packages/workbench/src/ui/WorkbenchUI';import{createHttpSharedService}from'./packages/workbench/src/services/http-shared-service';const ui={Icon:()=>null,Button:({variant,size,icon,children,...props})=><button {...props}>{icon}{children}</button>,Input:({icon,...props})=><input {...props}/>,Modal:({open,title,children,footer,onClose,closeLabel})=>open?<div role="dialog" aria-label={title}><h2>{title}</h2><button onClick={onClose}>{closeLabel}</button>{children}{footer}</div>:null};window.runtimeSignals=[];const transport=(url,options)=>{if(url==='/metaontoos-platform/dsh-runtime'){window.runtimeSignals.push(options.signal);if(window.ignoreRuntimeAbort){const {signal,...rest}=options;return fetch(url,rest);}}return fetch(url,options);};const service=createHttpSharedService({fetch:transport});if(window.omitRuntime)delete service.dshRuntime;window.unmount=()=>root.unmount();const root=createRoot(document.getElementById('root'));root.render(<WorkbenchUIProvider value={ui}><SharedPage service={service}/></WorkbenchUIProvider>);`,resolveDir:frontend,loader:'tsx'},bundle:true,write:false,format:'iife',define:{'process.env.NODE_ENV':'"test"'}})).outputFiles[0].text;
const css=await readFile(new URL('../src/features/shared/shared.css',import.meta.url),'utf8');
test('shared dsh page distinguishes draft/published/applied, clears failed readback, publishes new-session scope and stops polling off-tab',async t=>{
  const browser=await chromium.launch({headless:true});t.after(()=>browser.close());const page=await browser.newPage({viewport:{width:1440,height:1000}});page.setDefaultTimeout(8000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));let current=structuredClone(snapshot),response=structuredClone(runtime),status=200,calls=0;
  await page.route('https://dsh.test/**',async route=>{const path=new URL(route.request().url()).pathname;if(path==='/'){await route.fulfill({contentType:'text/html',body:`<style>html,body,#root{height:100%;margin:0}${css}</style><div id="root"></div><script>${script.replaceAll('</script','<\\/script')}</script>`});return;}if(path==='/metaontoos-platform/dsh-runtime'){calls++;await route.fulfill({status,contentType:'application/json',body:JSON.stringify(response)});return;}if(path.endsWith('/commands')){const command=route.request().postDataJSON();assert.equal(command.action,'dsh-publish');current.state.dsh.effective={...current.state.dsh.draft};current.state.dsh.version++;current.state.revision++;await route.fulfill({json:current});return;}await route.fulfill({json:current});});
  await page.goto('https://dsh.test/');await page.getByRole('button',{name:'dsh 功能开关',exact:true}).click();
  await page.getByRole('heading',{name:'实例应用状态',exact:true}).waitFor();
  await page.getByText('草稿尚未发布',{exact:true}).waitFor();
  assert.match(await page.getByTestId('dsh-runtime-panel').innerText(),/已发布版本[\s\S]*v3/);assert.match(await page.getByTestId('dsh-runtime-panel').innerText(),/实例应用版本[\s\S]*v2/);
  await page.getByText('等待应用最新发布',{exact:true}).waitFor();
  const row=page.getByRole('row').filter({has:page.getByText('规划模式',{exact:true})});assert.match(await row.innerText(),/允许/);assert.match(await row.innerText(),/standard.*ptc.*cordis/);
  assert.match(await page.getByTestId('dsh-runtime-panel').innerText(),/运行中的会话与任务保留原配置/);
  await page.getByText('允许 MCP；尚未配置服务器',{exact:true}).waitFor();
  status=503;response={message:'运行实例暂时不可读'};
  await page.getByRole('alert').filter({hasText:'运行实例暂时不可读'}).waitFor({timeout:9000});
  assert.match(await row.innerText(),/待核验/);assert.equal(await page.getByText('已验证预设读回',{exact:true}).count(),0);
  assert.equal(await page.getByRole('switch',{name:'规划模式',exact:true}).getAttribute('aria-checked'),'false');
  await page.getByRole('button',{name:'核对并发布开关',exact:true}).click();const dialog=page.getByRole('dialog',{name:'发布 dsh 功能配置？'});assert.match(await dialog.innerText(),/新会话/);assert.match(await dialog.innerText(),/后续模型请求/);await dialog.getByRole('button',{name:'确认',exact:true}).click();await dialog.waitFor({state:'hidden'});
  status=200;response={...structuredClone(runtime),publishedVersion:4,appliedVersion:4,flags:{...current.state.dsh.effective}};
  await page.getByText('已应用',{exact:true}).waitFor({timeout:9000});assert.match(await row.innerText(),/禁用/);
  for(const width of [1440,390]){await page.setViewportSize({width,height:844});assert.equal(await page.getByTestId('shared-frontend').evaluate(n=>n.scrollWidth<=n.clientWidth+1),true);}
  await mkdir(new URL('../../../.local/dsh-runtime-frontend/',import.meta.url),{recursive:true});await page.screenshot({path:fileURLToPath(new URL('../../../.local/dsh-runtime-frontend/mobile.png',import.meta.url))});
  await page.getByRole('button',{name:'成员与身份',exact:true}).click();const count=calls;await page.waitForTimeout(5300);assert.equal(calls,count);assert.deepEqual(errors,[]);
});

test('late runtime responses after leaving a tab cannot replace a new readback and pending requests abort on unmount',async t=>{
  const browser=await chromium.launch({headless:true});t.after(()=>browser.close());const page=await browser.newPage();page.setDefaultTimeout(8000);await page.addInitScript(()=>{window.ignoreRuntimeAbort=true;});
  let held,calls=0;const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('https://dsh.test/**',async route=>{const path=new URL(route.request().url()).pathname;if(path==='/'){await route.fulfill({contentType:'text/html',body:`<div id="root"></div><script>${script.replaceAll('</script','<\\/script')}</script>`});return;}if(path==='/metaontoos-platform/dsh-runtime'){calls++;if(calls===1||calls===3){held=route;return;}await route.fulfill({json:{...runtime,publishedVersion:3,appliedVersion:3}});return;}await route.fulfill({json:snapshot});});
  await page.goto('https://dsh.test/');await page.getByRole('button',{name:'dsh 功能开关',exact:true}).click();await page.waitForFunction(()=>window.runtimeSignals.length===1);
  await page.getByRole('button',{name:'成员与身份',exact:true}).click();assert.equal(await page.evaluate(()=>window.runtimeSignals[0].aborted),true);
  const first=held;await page.getByRole('button',{name:'dsh 功能开关',exact:true}).click();await page.getByText('已应用',{exact:true}).waitFor();
  const stale=page.waitForResponse(r=>new URL(r.url()).pathname==='/metaontoos-platform/dsh-runtime');await first.fulfill({json:{...runtime,status:'error',message:'旧请求失败'}});await stale;await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.equal(await page.getByText('旧请求失败',{exact:true}).count(),0);assert.match(await page.getByTestId('dsh-runtime-panel').innerText(),/实例应用版本[\s\S]*v3/);
  await page.getByRole('button',{name:'成员与身份',exact:true}).click();await page.getByRole('button',{name:'dsh 功能开关',exact:true}).click();await page.waitForFunction(()=>window.runtimeSignals.length===3);await page.evaluate(()=>window.unmount());assert.equal(await page.evaluate(()=>window.runtimeSignals[2].aborted),true);await held.fulfill({json:runtime});assert.deepEqual(errors,[]);
});
test('shared services without the optional runtime method remain editable and report unavailable readback',async t=>{
  const browser=await chromium.launch({headless:true});t.after(()=>browser.close());const page=await browser.newPage();await page.addInitScript(()=>{window.omitRuntime=true;});let runtimeCalls=0;
  await page.route('https://dsh.test/**',async route=>{const path=new URL(route.request().url()).pathname;if(path==='/'){await route.fulfill({contentType:'text/html',body:`<div id="root"></div><script>${script.replaceAll('</script','<\\/script')}</script>`});return;}if(path.endsWith('/dsh-runtime'))runtimeCalls++;await route.fulfill({json:snapshot});});
  await page.goto('https://dsh.test/');await page.getByRole('button',{name:'dsh 功能开关',exact:true}).click();await page.getByRole('alert').filter({hasText:'当前宿主未提供运行状态'}).waitFor();assert.equal(runtimeCalls,0);assert.equal(await page.getByRole('switch',{name:'规划模式',exact:true}).isEnabled(),true);assert.equal(await page.getByRole('switch',{name:'规划模式',exact:true}).getAttribute('aria-checked'),'false');
});
