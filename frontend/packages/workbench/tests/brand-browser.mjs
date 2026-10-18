import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';

const frontend=fileURLToPath(new URL('../../../',import.meta.url));
const repo=resolve(frontend,'..');
const {build}=createRequire(new URL('../../../package.json',import.meta.url))('esbuild');
const {chromium}=createRequire(process.env.METAONTOOS_PLAYWRIGHT_PACKAGE||'C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json')('playwright');
const brand={platformName:'HuntianOS',headline:'探索未至之境',badge:'预览版',iconSvg:'',wordmarkSvg:''};
let current={state:{schemaVersion:1,revision:1,updatedAt:'2026-10-18T00:00:00Z',members:[],groups:[],resources:[],roles:[],policies:[],credentials:[],retiredCredentialIds:[],identity:{draft:{sessionMinutes:60},effective:{sessionMinutes:60},version:1},settings:{draft:{},effective:{},version:1,overrides:[],draftOverrides:[]},brand:{draft:brand,effective:brand,version:1},dsh:{draft:{},effective:{},version:1}},operatorId:'test',canManage:true,runtime:{dsh:'not-connected',identity:'host-bound'}};
const script=(await build({absWorkingDir:frontend,stdin:{contents:`import React from 'react';import{createRoot}from'react-dom/client';import{SharedPage}from'./packages/workbench/src/features/shared/SharedPage';import{WorkbenchUIProvider}from'./packages/workbench/src/ui/WorkbenchUI';import{createHttpSharedService}from'./packages/workbench/src/services/http-shared-service';import{HeroBrand}from'../integrations/dsh-workbench/src/framework/Brand';import{setBrand}from'../integrations/dsh-workbench/src/framework/brand-store';import{applyBrandToDocument,brandFromSnapshot}from'../integrations/dsh-workbench/src/framework/brand-runtime.mjs';const ui={Icon:()=>null,Button:({variant,size,icon,children,...props})=><button {...props}>{icon}{children}</button>,Input:({icon,...props})=><input {...props}/>,Modal:({open,title,children,footer,onClose,closeLabel})=>open?<div role="dialog" aria-label={title}><h2>{title}</h2><button onClick={onClose}>{closeLabel}</button>{children}{footer}</div>:null};const service=createHttpSharedService({fetch:(url,options)=>fetch(url,options)});window.addEventListener('metaontoos:shared-state',event=>{const next=brandFromSnapshot(event.detail);setBrand(next);applyBrandToDocument(next);});createRoot(document.getElementById('root')).render(<WorkbenchUIProvider value={ui}><SharedPage service={service}/></WorkbenchUIProvider>);createRoot(document.getElementById('slot')).render(<HeroBrand/>);`,resolveDir:frontend,loader:'tsx'},bundle:true,write:false,format:'iife',define:{'process.env.NODE_ENV':'"test"'},nodePaths:[resolve(frontend,'node_modules'),resolve(repo,'integrations/dsh-workbench/node_modules')]})).outputFiles[0].text;
const css=await readFile(new URL('../src/features/shared/shared.css',import.meta.url),'utf8')+'\n'+await readFile(new URL('../../../../integrations/dsh-workbench/src/framework/brand.css',import.meta.url),'utf8');

test('brand settings save as draft, publish to the live workbench and replace the official hero title group',async t=>{
  const browser=await chromium.launch({headless:true});t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1440,height:1000}});page.setDefaultTimeout(12000);
  const errors=[];page.on('pageerror',error=>errors.push(error.message));const commands=[];
  await page.route('https://brand.test/**',async route=>{
    const path=new URL(route.request().url()).pathname;
    if(path==='/'){
      await route.fulfill({contentType:'text/html',body:`<style>html,body,#root{height:100%;margin:0}${css}</style><div id="root"></div><div id="hero-host"><div class="headline"><span class="fishHitbox" id="slot"></span><span class="titleGroup"><span>探索未至之境</span><span>预览版</span></span></div></div><script>${script.replaceAll('</script','<\\/script')}</script>`});
      return;
    }
    if(path.endsWith('/commands')){
      const command=route.request().postDataJSON();commands.push(command.action);
      if(command.action==='brand-save')current.state.brand.draft=command.payload;
      if(command.action==='brand-publish'){current.state.brand.effective=structuredClone(current.state.brand.draft);current.state.brand.version++;current.state.revision++;}
      await route.fulfill({json:current});return;
    }
    await route.fulfill({json:current});
  });
  await page.goto('https://brand.test/');
  await page.getByRole('button',{name:'品牌与外观',exact:true}).click();
  await page.getByRole('heading',{name:'工作台品牌',exact:true}).waitFor();
  await page.getByRole('button',{name:'编辑品牌草稿',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'编辑品牌与外观'});
  await dialog.getByLabel('工作台名称',{exact:true}).fill('验收工作台');
  await dialog.getByLabel('起始页标题',{exact:true}).fill('新的起点');
  await dialog.getByLabel('徽标文案',{exact:true}).fill('自定义');
  await dialog.getByLabel('上传图标 SVG',{exact:true}).setInputFiles(resolve(repo,'frontend/apps/website/public/brand/huntian-icon.svg'));
  await dialog.getByLabel('上传文字标 SVG',{exact:true}).setInputFiles(resolve(repo,'frontend/apps/website/public/brand/huntian-wordmark.svg'));
  await dialog.getByRole('button',{name:'保存草稿与修改',exact:true}).click();
  await dialog.waitFor({state:'hidden'});
  assert.equal(commands.at(-1),'brand-save');
  assert.ok(current.state.brand.draft.iconSvg.length>1000);
  assert.equal(current.state.brand.effective.headline,'探索未至之境');
  await page.getByRole('button',{name:'核对并发布品牌',exact:true}).click();
  const confirmation=page.getByRole('dialog',{name:'发布品牌与外观？'});
  await confirmation.getByRole('button',{name:'确认',exact:true}).click();
  await confirmation.waitFor({state:'hidden'});
  await page.waitForFunction(()=>document.title==='验收工作台');
  assert.equal(commands.at(-1),'brand-publish');
  assert.equal(current.state.brand.effective.headline,'新的起点');
  assert.equal(current.state.brand.effective.badge,'自定义');
  assert.match(await page.locator('link[rel~="icon"]').getAttribute('href'),/^data:image\/svg\+xml;charset=utf-8,/);
  const hero=page.getByTestId('metaontoos-hero-brand');
  assert.match(await hero.innerText(),/新的起点/);
  assert.match(await hero.innerText(),/自定义/);
  assert.match(await page.locator('.moo-hero-brand__wordmark').getAttribute('src'),/^data:image\/svg\+xml;charset=utf-8,/);
  assert.equal(await page.locator('.titleGroup').evaluate(node=>getComputedStyle(node).display),'none');
  assert.equal(await page.locator('[data-metaontoos-hero-host="true"]').count(),1);
  assert.deepEqual(errors,[]);
});
