import {createRequire} from 'node:module';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {privateRoot} from './environment.mjs';
import {dismissNativeSetup} from '../../integrations/dsh-workbench/scripts/browser-support.mjs';
const {chromium}=createRequire('C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json')('playwright');
const credentials=JSON.parse(await readFile(resolve(privateRoot,'accounts.private.json'),'utf8'));
const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage();
const failures=[];page.on('response',async response=>{if(response.status()>=400){const body=await response.json().catch(()=>null);failures.push({path:new URL(response.url()).pathname,status:response.status(),code:body?.code??body?.error?.code,message:body?.message??body?.error?.message});}});
try{
 await page.goto('http://127.0.0.1:56653/login');await page.getByLabel('工作邮箱',{exact:true}).fill(credentials.adminEmail);await page.getByLabel('密码',{exact:true}).fill(credentials.password);await page.getByRole('button',{name:'登录并进入工作台',exact:true}).click();await page.waitForURL(url=>url.pathname==='/workbench');await page.waitForTimeout(10000);
 await dismissNativeSetup(page,3000);await page.getByText('新会话',{exact:true}).first().click();await page.waitForTimeout(3000);await page.getByTestId('metaontoos-center-DATA').click();await page.getByRole('button',{name:'本体数据',exact:true}).click();await page.locator('select[name="semantic-model"]').waitFor();
 const info={url:page.url(),failures,text:await page.locator('body').innerText(),modelSelect:{exactLabelCount:await page.getByLabel('已发布模型／版本',{exact:true}).count(),selectCount:await page.locator('select[name="semantic-model"]').count(),labels:await page.locator('label').allTextContents(),options:await page.locator('select[name="semantic-model"] option').allTextContents()},testIds:await page.locator('[data-testid]').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('data-testid')))};const suffix=new Date().toISOString().replace(/[:.]/g,'-');await writeFile(resolve(privateRoot,'browser-diagnose-'+suffix+'.json'),JSON.stringify(info,null,2));await page.screenshot({path:resolve(privateRoot,'browser-diagnose-'+suffix+'.png'),fullPage:true});console.log(JSON.stringify(info));
}finally{await browser.close();}
