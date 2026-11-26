// Round 6 ontology acceptance — shared helpers for the A1/A3/B2/F1/G6 probes.
// Login and all product traffic stay on the fixed instances (3103 web / 3104 backend);
// nothing here restarts, migrates, switches branches or merges.
import {createRequire} from 'node:module';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const require=createRequire('C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json');
export const {chromium}=require('playwright');

export const here=dirname(fileURLToPath(import.meta.url));
export const outDir=resolve(here,'..','acceptance','round6-probes','ontology');
export const accountPath='D:/Hermes/Runtime/MetaOntoOS/development/local-account.json';
export const backendConfigPath='D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json';

export const delay=ms=>new Promise(r=>setTimeout(r,ms));

export async function ensureOut(){await mkdir(outDir,{recursive:true});return outDir;}

export async function readAccount(){
 return JSON.parse(await readFile(accountPath,'utf8'));
}

export async function readBackendConfig(){
 const raw=JSON.parse(await readFile(backendConfigPath,'utf8'));
 return {origin:raw.webOrigin||'http://127.0.0.1:3103',backendOrigin:`http://127.0.0.1:${raw.port||3104}`,apiToken:raw.apiToken,workspaceId:raw.workspaceId,operatorId:raw.operatorId};
}

export function redact(value){
 const text=typeof value==='string'?value:JSON.stringify(value);
 return text
  .replace(/(authorization"\s*:\s*")[^"]*/gi,'$1<redacted>')
  .replace(/(cookie"\s*:\s*")[^"]*/gi,'$1<redacted>')
  .replace(/(apiToken"\s*:\s*")[^"]*/gi,'$1<redacted>')
  .replace(/metaontoos_session=[A-Za-z0-9_-]+/g,'metaontoos_session=<redacted>');
}

export async function writeJson(name,data){
 const path=resolve(outDir,name);
 await writeFile(path,redact(JSON.stringify(data,null,2))+'\n','utf8');
 return path;
}

export async function launch({viewport={width:1480,height:960}}={}){
 const browser=await chromium.launch({headless:true});
 const context=await browser.newContext({viewport,acceptDownloads:false});
 const page=await context.newPage();
 return {browser,context,page};
}

export function netLog(page,limit=200){
 const net=[];
 page.on('response',r=>{const u=r.url();if(net.length<limit&&(u.includes('/metaontoos-platform/')||u.includes('/api/')||u.includes(':3104/')))net.push({status:r.status(),method:r.request().method(),url:u.slice(0,220)});});
 return net;
}

export async function shot(page,name){
 const path=resolve(outDir,name);
 await page.screenshot({path,fullPage:false});
 return 'acceptance/round6-probes/ontology/'+name;
}

export async function login(page,account){
 await page.goto((account.origin||'http://127.0.0.1:3103')+'/login',{waitUntil:'domcontentloaded',timeout:60000});
 await page.getByLabel('工作邮箱').fill(account.email);
 await page.getByLabel('密码').fill(account.password);
 await page.getByRole('button',{name:'登录并进入工作台'}).click();
 await page.waitForURL('**/workbench',{timeout:60000});
 await delay(1200);
 return page.url();
}

export async function openOntologyCenter(page){
 await page.locator('button[aria-label="本体中心"]').first().waitFor({state:'visible',timeout:60000});
 await page.locator('button[aria-label="本体中心"]').first().click({timeout:30000});
 await page.locator('[aria-label="本体列表"]').waitFor({state:'visible',timeout:60000});
 await delay(1200);
 return true;
}

export async function openNewModelEditor(page){
 const current=page.locator('[data-testid="ontology-kernel-workbench"]');
 if(await current.isVisible().catch(()=>false))return false;
 const newButton=page.getByRole('button',{name:'新建本体'});
 await newButton.waitFor({state:'visible',timeout:30000});
 await newButton.click({timeout:30000});
 await page.locator('[data-testid="ontology-kernel-workbench"]').waitFor({state:'visible',timeout:60000});
 await delay(900);
 return true;
}

export async function gotoWorkbenchNav(page,name){
 await page.locator('nav[aria-label="本体业务导航"]').getByRole('button',{name}).click({timeout:30000});
 await delay(900);
}

export async function setModelIdentity(page,modelId,version){
 await gotoWorkbenchNav(page,'版本与发布');
 const idInput=page.locator('input[name="model-id"]');
 await idInput.waitFor({state:'visible',timeout:30000});
 const initialVersion=(await page.locator('input[name="model-version"]').inputValue().catch(()=>null));
 if((await idInput.inputValue())!==modelId)await idInput.fill(modelId);
 // `identityLocked={Boolean(saved)||Boolean(key.modelId)}` hides both identity inputs as soon as
 // the model id is non-empty, so the version stays at the value it had before the fill.
 await delay(400);
 const identityVisible=await idInput.isVisible().catch(()=>false);
 const versionInput=page.locator('input[name="model-version"]');
 if(await versionInput.isVisible().catch(()=>false))await versionInput.fill(version);
 const summary=(await page.locator('body').innerText()).replace(/\s+/g,' ').match(/版本\s*([^·\s]+)\s*·\s*(草稿|已发布|历史修订)[^·]*/);
 return {modelId,requestedVersion:version,versionBeforeLock:initialVersion,identityVisibleAfterFill:identityVisible,versionEditable:await versionInput.isVisible().catch(()=>false),summary:summary?.[0]||null};
}

export async function createObjectViaWizard(page,{name,key,description='',identifier,lifecycle='有效'}){
 await gotoWorkbenchNav(page,'对象目录');
 const dialog=page.locator('[data-testid="object-creation"]');
 if(!(await dialog.isVisible().catch(()=>false))){
  const create=page.getByRole('button',{name:'创建对象'}).first();
  if(await create.isVisible().catch(()=>false))await create.click({timeout:30000});
  else await page.getByRole('button',{name:'+ 创建'}).first().click({timeout:30000});
 }
 await dialog.waitFor({state:'visible',timeout:30000});
 await dialog.locator('input[name="name"]').fill(name);
 await dialog.locator('input[name="key"]').fill(key);
 if(description)await dialog.locator('textarea[name="description"]').fill(description);
 await dialog.getByRole('button',{name:'下一步'}).click({timeout:30000});
 await dialog.locator('textarea[name="identifier"]').fill(identifier);
 await dialog.getByRole('button',{name:'下一步'}).click({timeout:30000});
 await dialog.locator('input[name="lifecycle"]').fill(lifecycle);
 await dialog.getByRole('button',{name:'下一步'}).click({timeout:30000});
 await dialog.getByRole('button',{name:'保存对象草稿并进入目录'}).click({timeout:30000});
 await dialog.waitFor({state:'hidden',timeout:30000});
 await delay(800);
 return {name,key,identifier,lifecycle};
}

export async function selectObjectRow(page,label){
 const row=page.locator('.moo-object-row, .model-object-row, li, button').filter({hasText:label}).first();
 await row.waitFor({state:'visible',timeout:30000});
 await row.click({timeout:30000});
 await delay(700);
}

export async function saveDraft(page){
 const button=page.getByRole('button',{name:'保存草稿'});
 await button.waitFor({state:'visible',timeout:30000});
 const disabled=await button.isDisabled();
 if(disabled)return {clicked:false,disabled};
 await button.click({timeout:30000});
 await page.getByText('本体草稿已保存，尚未发布。').waitFor({state:'visible',timeout:60000}).catch(()=>{});
 await delay(900);
 const body=(await page.locator('body').innerText()).replace(/\s+/g,' ');
 return {clicked:true,disabled,state:body.match(/版本\s*[^·]+\s*·\s*(草稿|历史修订|已发布)[^·]*·[^·]*/)?.[0]||null,notice:body.includes('本体草稿已保存，尚未发布。')};
}

export async function runPublishCheck(page){
 const button=page.getByRole('button',{name:'发布校验'});
 await button.waitFor({state:'visible',timeout:30000});
 await button.click({timeout:30000});
 await delay(2000);
 const body=(await page.locator('body').innerText()).replace(/\s+/g,' ');
 return {snippet:body.slice(0,1400)};
}

export async function publishVersion(page){
 const button=page.getByRole('button',{name:'发布版本'});
 await button.waitFor({state:'visible',timeout:30000});
 const disabled=await button.isDisabled();
 if(disabled)return {clicked:false,disabled};
 await button.click({timeout:30000});
 const dialog=page.getByRole('dialog').filter({hasText:'确认发布本体版本'});
 await dialog.waitFor({state:'visible',timeout:30000});
 await dialog.getByRole('button',{name:'确认发布'}).click({timeout:30000});
 await page.getByText('本体版本已发布为语义内核当前生效版本。').waitFor({state:'visible',timeout:90000}).catch(()=>{});
 await delay(1500);
 const body=(await page.locator('body').innerText()).replace(/\s+/g,' ');
 return {clicked:true,disabled,notice:body.includes('本体版本已发布为语义内核当前生效版本。'),snippet:body.slice(0,1200)};
}

/** Page-context read through the dsh host proxy (same origin, session cookie). */
export async function hostGet(page,path){
 return await page.evaluate(async path=>{
  try{
   const r=await fetch(path,{credentials:'same-origin',headers:{accept:'application/json'}});
   const body=await r.text();
   let json=null;try{json=JSON.parse(body);}catch{}
   return {status:r.status,json,body:body.slice(0,8000)};
  }catch(e){return {error:String(e)};}
 },path);
}

export async function kernelGet(page,path){return hostGet(page,'/metaontoos-platform/ontology-kernel-api'+path);}
export async function catalogGet(page){return hostGet(page,'/metaontoos-platform/semantic-data-api/catalog');}

export async function kernelCommand(page,envelope){
 return await page.evaluate(async envelope=>{
  try{
   const r=await fetch('/metaontoos-platform/ontology-kernel-api/commands',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json',accept:'application/json'},body:JSON.stringify(envelope)});
   const body=await r.text();
   let json=null;try{json=JSON.parse(body);}catch{}
   return {status:r.status,json,body:body.slice(0,4000)};
  }catch(e){return {error:String(e)};}
 },envelope);
}

/** Direct backend HTTP (3104) with the runtime API token and the logged-in session cookie. */
export async function backendCall(context,config,path,{method='GET',body,headers={}}={}){
 const url=config.backendOrigin+path;
 const response=await context.request.fetch(url,{method,headers:{authorization:`Bearer ${config.apiToken}`,origin:config.origin,accept:'application/json',...(body!==undefined?{'content-type':'application/json'}:{}),...headers},data:body===undefined?undefined:JSON.stringify(body),failOnStatusCode:false});
 const text=await response.text();
 let json=null;try{json=JSON.parse(text);}catch{}
 return {request:{method,url},status:response.status(),json,body:text.slice(0,4000)};
}

export function cookieNames(cookies){return cookies.map(c=>c.name);}

export function definitionView(record){
 const d=record?.definition||{};
 return {modelId:record?.modelId??d.modelId,version:record?.version??d.version,status:record?.status,revision:record?.revision,digest:record?.digest,objectTypes:(d.objectTypes||[]).map(t=>({id:t.id,name:t.name,key:t.key,properties:(t.properties||[]).length,required:t.required===true})),relationTypes:(d.relationTypes||[]).map(r=>({id:r.id,name:r.name,key:r.key,from:r.from,to:r.to,cardinality:r.cardinality}))};
}

export function pickCatalogModel(catalog,modelId){
 const models=catalog?.json?.models||[];
 const entries=models.filter(m=>m?.model?.modelId===modelId);
 return {count:entries.length,entries,active:catalog?.json?.active??null,dataRevision:catalog?.json?.dataRevision??null,rawActive:catalog?.json?.model??null};
}
