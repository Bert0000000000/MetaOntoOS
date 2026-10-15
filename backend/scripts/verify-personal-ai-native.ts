/** Native settings placement against an owned dsh home and the actual account/API fixture. */
import assert from 'node:assert/strict';
import {createServer} from 'node:net';
import {spawn, type ChildProcess} from 'node:child_process';
import {mkdir, readFile, writeFile, copyFile, unlink} from 'node:fs/promises';
import {randomUUID, createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import type {RuntimeConfig} from '../src/config.ts';
import {createApp} from '../src/app.ts';
// @ts-ignore official host adapter boundaries
import {accountWebserverPatch,accountWebserverEntry} from '../../integrations/dsh-workbench/src/account-webserver-patch.mjs';
// @ts-ignore official host adapter boundary
import {dshRuntimePatch} from '../../integrations/dsh-workbench/src/dsh-runtime-patch.mjs';
// @ts-ignore native onboarding controls
import {dismissNativeSetup} from '../../integrations/dsh-workbench/scripts/browser-support.mjs';

export async function verifyPersonalAiNative({root,config,browser,password,output,check}:{root:string;config:RuntimeConfig;browser:any;password:string;output:string;check:(name:string,run:()=>Promise<void>)=>Promise<void>}) {
  const integration=resolve(root,'integrations/dsh-workbench');
  assert.equal(JSON.parse(await readFile(resolve(integration,'.local/node_modules/@deepseek-ai/dsh/package.json'),'utf8')).version,'0.2.1-alpha.2');
  const caseName='personal-settings-'+randomUUID(),platformDir='.local/'+caseName;
  const caseRoot=resolve(integration,platformDir),privateFile=resolve(caseRoot,'api.json');
  await mkdir(resolve(caseRoot,'plugin'),{recursive:true});
  const port=await new Promise<number>((accept,reject)=>{const s=createServer();s.on('error',reject);s.listen(0,'127.0.0.1',()=>{const value=(s.address() as {port:number}).port;s.close(()=>accept(value));});});
  assert.ok(port>=1024&&![3103,3104].includes(port),'Use an isolated ephemeral native port');
  const origin='http://127.0.0.1:'+port,api=await createApp({...config,webOrigin:origin});
  let child:ChildProcess|undefined,context:any,page:any;
  const errors:string[]=[],modelRequests:string[]=[];
  const privateValues=[password,config.apiToken];
  const newKey=()=>{const value=randomUUID();privateValues.push(value);return value;};
  try {
    await api.listen(0,'127.0.0.1');
    await writeFile(privateFile,JSON.stringify({port:Number(new URL(await api.getUrl()).port),apiToken:config.apiToken,workspaceId:config.workspaceId,operatorId:config.operatorId,auth:{}}),{mode:0o600});
    for(const name of ['client.js','host.mjs','package.json'])await copyFile(resolve(integration,'.local/platform/plugin',name),resolve(caseRoot,'plugin',name));
    const client=await readFile(resolve(caseRoot,'plugin/client.js'));
    const patch=resolve(caseRoot,'workbench.patch.yml');
    // This fixture exercises personal persistence without configuring a native model credential.
    const onboarding='- id: ui-settings-models\n  config:\n    credentialOnboarding: false\n';
    await writeFile(patch,`${accountWebserverPatch(accountWebserverEntry)}${dshRuntimePatch()}${onboarding}- id: web-runtime\n  config:\n    openBrowser: false\n    printUrl: false\n    surfaceContext: false\n- id: workspace-controller\n  config:\n    documentsDirectory: ${JSON.stringify(resolve(caseRoot,'documents'))}\n- insert:\n    - id: metaontoos-workbench\n      name: ${JSON.stringify(pathToFileURL(resolve(caseRoot,'plugin/host.mjs')).href)}\n`);
    // Start a clean fixture home without inheriting model credentials from this terminal.
    const env:NodeJS.ProcessEnv={};
    for(const [key,value]of Object.entries(process.env))if(/^(?:path|systemroot|windir|temp|tmp|comspec|pathext|userprofile|appdata|localappdata|home)$/i.test(key))env[key]=value;
    Object.assign(env,{DSH_HOME:resolve(caseRoot,'home'),METAONTOOS_PLATFORM_INSTANCE:'true',METAONTOOS_PLATFORM_DIR:platformDir,METAONTOOS_ONTOLOGY_CONFIG:privateFile,METAONTOOS_WEBSITE_ROOT:resolve(root,'frontend/apps/website/dist')});
    child=spawn(process.execPath,[resolve(integration,'.local/node_modules/@deepseek-ai/dsh/lib/bin.js'),'--profile','web','--patch',patch,'--host','127.0.0.1','--port',String(port),'--no-open'],{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});
    let log='';child.stdout?.on('data',data=>{log+=data.toString();});child.stderr?.on('data',data=>{log+=data.toString();});
    child.on('error',()=>errors.push('Owned native runtime failed to start'));
    let ready=false;
    for(let attempt=0;attempt<180;attempt++){
      if(child.exitCode!==null||child.signalCode!==null)break;
      try{ready=(await fetch(origin+'/metaontoos-platform/auth/config',{signal:AbortSignal.timeout(1000)})).ok;}catch{/* Waiting only for this owned runtime. */}
      if(ready)break;await delay(250);
    }
    if(!ready){await writeFile(resolve(caseRoot,'startup.log'),log);throw Error('Owned native settings runtime did not become ready; private diagnostic retained');}
    context=await browser.newContext({viewport:{width:1440,height:1000},locale:'zh-CN',colorScheme:'light'});
    page=await context.newPage();page.setDefaultTimeout(10000);
    let delivered=false;
    page.on('pageerror',()=>errors.push('Native page runtime error'));
    page.on('request',(request:any)=>{if(request.method()==='POST'&&/\b(?:prompt|send-message|chat\/completions|responses)\b/.test(new URL(request.url()).pathname))modelRequests.push(new URL(request.url()).pathname);});
    page.on('response',async(response:any)=>{if(new URL(response.url()).pathname==='/plugins/')delivered||=(await response.body()).includes(client);});
    await page.goto(origin+'/website/login');
    await page.getByLabel('工作邮箱',{exact:true}).fill(config.auth!.bootstrapEmail);
    await page.getByLabel('密码',{exact:true}).fill(password);
    await page.getByRole('button',{name:'登录并进入工作台',exact:true}).click();
    await page.waitForURL((url:URL)=>url.pathname==='/');
    await page.getByTestId('platform-home').waitFor();await dismissNativeSetup(page,10000);
    await page.getByRole('button',{name:'设置',exact:true}).click();
    await page.getByRole('dialog',{name:'设置',exact:true}).waitFor();
    await check('native personal settings contains the AI configuration section',async()=>{
      await page.getByRole('button',{name:'AI 配置',exact:true}).click();
      await page.locator('.personal-ai--embedded').waitFor();
      await page.getByText(config.auth!.bootstrapEmail,{exact:true}).waitFor();
      assert.equal(await page.getByRole('link',{name:'个人 AI 设置',exact:true}).count(),0);
      assert.equal(new URL(page.url()).pathname,'/');
      assert.equal(delivered,true,'Native runtime must serve the tested compiled client');
    });
    const key=newKey(),name='原生个人配置验收';
    await check('native settings saves and reads back the current account Key through PostgreSQL',async()=>{
      await page.getByLabel('名称',{exact:true}).fill(name);await page.getByLabel('API Key',{exact:true}).fill(key);
      await page.getByRole('button',{name:'保存提供商',exact:true}).click();await page.getByRole('status').filter({hasText:'配置已保存。'}).waitFor();
      await page.getByRole('button',{name:'重新读取',exact:true}).click();await page.getByRole('button',{name:'编辑 '+name,exact:true}).waitFor();
      assert.equal(await page.getByLabel('API Key',{exact:true}).inputValue(),'');
      assert.equal((await page.content()).includes(key),false);
      assert.equal(await page.evaluate(()=>JSON.stringify({local:{...localStorage},session:{...sessionStorage}})).then((value:string)=>value.includes(key)),false);
    });
    await check('changing native settings sections discards an unsaved Key and preserves saved configuration',async()=>{
      await page.getByLabel('API Key',{exact:true}).fill(newKey());
      await page.getByRole('button',{name:'通用设置',exact:true}).click();
      await page.getByRole('button',{name:'AI 配置',exact:true}).click();
      await page.getByRole('button',{name:'编辑 '+name,exact:true}).waitFor();
      assert.equal(await page.getByLabel('API Key',{exact:true}).inputValue(),'');
      await page.screenshot({path:resolve(output,'personal-settings-desktop.png')});
    });
    await check('native AI configuration follows light and dark themes and fits mobile',async()=>{
      const panel=page.locator('.personal-ai--embedded'),light=await panel.evaluate((node:Element)=>getComputedStyle(node).color);
      const select=page.getByLabel('默认模型 '+name,{exact:true});
      const lightSelect=await select.evaluate((node:Element)=>({background:getComputedStyle(node).backgroundColor,surface:getComputedStyle(node).getPropertyValue('--moo-color-surface'),color:getComputedStyle(node).color,appearance:getComputedStyle(node).appearance}));
      await page.emulateMedia({colorScheme:'dark'});
      await page.waitForFunction((before:string)=>getComputedStyle(document.querySelector('.personal-ai--embedded')!).color!==before,light);
      await select.evaluate(async(node:Element)=>{await Promise.all(node.getAnimations().map(animation=>animation.finished.catch(()=>{})));});
      const darkSelect=await select.evaluate((node:Element)=>({background:getComputedStyle(node).backgroundColor,surface:getComputedStyle(node).getPropertyValue('--moo-color-surface'),color:getComputedStyle(node).color,appearance:getComputedStyle(node).appearance}));
      await writeFile(resolve(caseRoot,'theme.json'),JSON.stringify({lightSelect,darkSelect}));
      assert.notEqual(darkSelect.background,lightSelect.background,'Select background must follow the native theme');
      await page.screenshot({path:resolve(output,'personal-settings-dark.png')});
      await page.setViewportSize({width:390,height:844});
      assert.equal(await panel.evaluate((node:Element)=>node.scrollWidth<=node.clientWidth+1),true);
      const active=await page.getByRole('button',{name:'AI 配置',exact:true}).boundingBox();assert.ok(active&&active.x>=0&&active.x+active.width<=390,'Active AI settings navigation must remain visible');
      await page.screenshot({path:resolve(output,'personal-settings-mobile.png')});
    });
    assert.deepEqual(errors,[]);assert.deepEqual(modelRequests,[]);
    return {scope:'Official dsh 0.2.1-alpha.2 + actual API/PostgreSQL, controlled identity fixture; credentialOnboarding:false in the owned fixture only',clientSha256:createHash('sha256').update(client).digest('hex'),servedClientMatches:delivered,checks:4,modelRequests,errors};
  }catch(error){
    if(page){
      await page.screenshot({path:resolve(caseRoot,'ui-failure.png'),mask:[page.locator('input'),page.locator('textarea')]}).catch(()=>{});
      await writeFile(resolve(caseRoot,'ui-failure.json'),JSON.stringify({error:privateValues.reduce((text,value)=>text.split(value).join('[redacted]'),String(error)),buttons:await page.getByRole('button').allTextContents(),headings:await page.getByRole('heading').allTextContents()},null,2));
    }
    throw error;
  }finally{
    await context?.close();
    if(child&&child.exitCode===null&&child.signalCode===null){child.kill();for(let attempt=0;attempt<80&&child.exitCode===null&&child.signalCode===null;attempt++)await delay(100);assert.ok(child.exitCode!==null||child.signalCode!==null,'Owned native runtime must stop');}
    await api.close();await unlink(privateFile).catch((error:NodeJS.ErrnoException)=>{if(error.code!=='ENOENT')throw error;});
  }
}
