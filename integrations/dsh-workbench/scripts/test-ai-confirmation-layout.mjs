// Pure UI fixture: real MethodActions + the installed native Modal DOM/CSS contract, no API/account/database writes.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../../../',import.meta.url));
const require=createRequire(import.meta.url),{build}=require('esbuild');
const {chromium}=require('../../../docs/prototypes/tests/browser-runtime.cjs');
const source=`import React from 'react';import {createRoot} from 'react-dom/client';
import {createPortal} from 'react-dom';import css from './integrations/dsh-workbench/.local/node_modules/@deepseek-ai/dsh-client-ui-primitives/lib/Modal.module.css';
// Native header/content/body/footer structure; full native focus trapping is covered by the parent host acceptance.
function Modal({open,onClose,title,closeLabel,children,footer,className,contentClassName}){return open?createPortal(<div className={css.root}><div role="dialog" aria-label={title} className={[css.dialog,className].join(' ')}><div className={[css.content,contentClassName].join(' ')}><div className={css.header}><h2 className={css.title}>{title}</h2><button className={css.close} aria-label={closeLabel} onClick={onClose}>×</button></div><div className={css.body}>{children}</div></div><div className={css.footer}>{footer}</div></div></div>,document.body):null;}
function Button({variant,...props}){return <button {...props}/>;}
import {MethodActions} from './frontend/packages/workbench/src/features/ai/MethodActions.tsx';
import {WorkbenchUIProvider} from './frontend/packages/workbench/src/ui/WorkbenchUI.tsx';
import {parseMethodConfig} from './frontend/packages/workbench/src/contracts/method-config.ts';import {parseModelConfig} from './frontend/packages/workbench/src/contracts/model-config.ts';
const model={description:'完整模型配置核对。'.repeat(150),mode:'external',protocol:'openai-completions',modelId:'deepseek-chat',endpoint:'https://api.deepseek.com',credentialRef:'fixture-only',capabilities:['text'],contextLimit:8192,maxOutputTokens:1024,parameters:{},taskTypes:['conversation','analysis','extraction','generation'],timeoutMs:30000,retries:2,allowBackup:false,backup:null};
const method={description:'完整方法核对。'.repeat(150),goal:'保留全部核对内容',situations:['前提'.repeat(300)],assumptions:['已确认前提'],steps:Array.from({length:20},(_,i)=>({id:'s'+i,title:'步骤'+i,instructions:'内容'.repeat(300)})),input:'',output:'',criteria:[],cases:[],restrictions:[]};
if(!parseMethodConfig(method)||!parseModelConfig(model))throw Error('invalid long configuration fixture');
window.publishCalls=0;const service={publish:async()=>{window.publishCalls++;throw Error('fixture must not publish');}};
window.mount=(kind)=>{window.expected=JSON.stringify(kind==='model'?model:method,null,2);root.render(<WorkbenchUIProvider value={{Modal,Button}}><MethodActions key={kind} resource={{id:kind,key:kind,kind,name:'长内容核对',status:'active',revision:3,publishedVersion:null,draft:kind==='model'?model:method}} service={service} canPublish canManage onChanged={()=>{}} onBusy={()=>{}}/></WorkbenchUIProvider>)};
const root=createRoot(document.getElementById('root'));window.mount('model');`;
const bundle=await build({stdin:{contents:source,resolveDir:root,loader:'tsx'},bundle:true,format:'iife',platform:'browser',write:false,outfile:'fixture.js',loader:{'.css':'local-css'},alias:{react:root+'frontend/node_modules/react','react-dom':root+'frontend/node_modules/react-dom'},nodePaths:[root+'integrations/dsh-workbench/.local/node_modules']});
const css=await readFile(new URL('../../../frontend/packages/workbench/src/features/ai/ai.css',import.meta.url),'utf8');
const browser=await chromium.launch({headless:true});
try{
 const page=await browser.newPage();await page.setContent('<style>*{box-sizing:border-box}body{margin:0;font:14px/1.6 system-ui}button{min-height:36px}</style><div id="root"></div>');
 await page.addStyleTag({content:bundle.outputFiles.find(f=>f.path.endsWith('.css')).text+'\n'+css});await page.addScriptTag({content:bundle.outputFiles.find(f=>f.path.endsWith('.js')).text});
 for(const viewport of [{width:1280,height:900},{width:390,height:844}])for(const theme of ['light','dark'])for(const kind of ['model','method']){
  await page.setViewportSize(viewport);await page.emulateMedia({colorScheme:theme});await page.evaluate(({kind,theme})=>{document.documentElement.style.setProperty('--dsw-alias-bg-layer-2',theme==='dark'?'#202124':'#fff');window.mount(kind);},{kind,theme});
  await page.getByRole('button',{name:'核对并发布',exact:true}).click();const dialog=page.getByRole('dialog'),confirm=dialog.getByRole('button',{name:'确认发布此草稿',exact:true});
  const box=await dialog.boundingBox(),button=await confirm.boundingBox();assert.ok(box.y>=0&&box.y+box.height<=viewport.height,JSON.stringify({viewport,theme,kind,box}));assert.ok(button.y>=0&&button.y+button.height<=viewport.height);
  assert.equal(await page.getByTestId('ai-publish-review').textContent(),await page.evaluate(()=>window.expected));
  if(kind==='model'){assert.ok(!(await dialog.textContent()).includes('实际检查和调用尚未开放'));assert.ok((await dialog.textContent()).includes('真实检查'));}
  const scroll=page.locator('.moo-ai-confirmation-content');assert.ok(await scroll.evaluate(e=>e.scrollHeight>e.clientHeight&&e.scrollWidth<=e.clientWidth));
  await scroll.hover();await page.mouse.wheel(0,100000);await page.waitForTimeout(80);assert.ok(await scroll.evaluate(e=>e.scrollTop>0));
  const reviewBox=await page.getByTestId('ai-publish-review').boundingBox(),scrollBox=await scroll.boundingBox();assert.ok(reviewBox.y+reviewBox.height<=scrollBox.y+scrollBox.height,'JSON end is visible after normal scrolling');
  const after=await confirm.boundingBox();assert.ok(after.y+after.height<=viewport.height);await confirm.focus();assert.equal(await confirm.evaluate(e=>e===document.activeElement),true);
  await dialog.getByRole('button',{name:'取消',exact:true}).last().click();await dialog.waitFor({state:'detached'});assert.equal(await page.evaluate(()=>window.publishCalls),0);
  console.log(`PASS ${kind} ${viewport.width}x${viewport.height} ${theme}: full review, bounded modal, scroll, focus, normal cancel`);
 }
}finally{await browser.close();}
