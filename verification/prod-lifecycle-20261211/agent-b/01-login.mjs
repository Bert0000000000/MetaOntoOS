// Step 1: log in through the real login form and record what the workbench shows afterwards.
import {ORIGIN,OUT,readCredentials,launch,writeJson,sleep} from './cdp.mjs';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const evidence={runId:process.env.RUN_ID??'b-'+Date.now(),startedAt:new Date().toISOString(),steps:[],screenshots:[]};
const record=(step,expected,actual,passed,extra={})=>{evidence.steps.push({step,expected,actual,passed,...extra});console.log((passed?'PASS ':'FAIL ')+step+' :: '+String(actual).slice(0,300));};

const page=await launch({port:9351});
try{
  await page.goto(ORIGIN+'/workbench',{settle:3000});
  const landingUrl=await page.url();
  const landingText=(await page.body()).slice(0,2000);
  evidence.screenshots.push(await page.shot('01-landing.png'));
  await writeFile(resolve(OUT,'01-landing.txt'),`URL: ${landingUrl}\n\n${landingText}`);
  console.log('LANDING URL:',landingUrl);
  console.log('LANDING TEXT:\n'+landingText.slice(0,1200));

  const needsLogin=/登录|密码|工作邮箱/.test(landingText)&&!/本体列表/.test(landingText);
  if(needsLogin||/\/login/.test(landingUrl)){
    const creds=await readCredentials();
    // Fill the real form the way a user would.
    const hasEmail=await page.ev(`Boolean(document.querySelector('input[name="email"],input[type="email"]'))`);
    if(!hasEmail){
      await page.goto(ORIGIN+'/login',{settle:2500});
    }
    await page.waitFor(`Boolean(document.querySelector('input[name="email"],input[type="email"]'))`,'email input',30000);
    await page.setValue('input[name="email"],input[type="email"]',creds.email);
    await page.setValue('input[name="password"],input[type="password"]',creds.password);
    evidence.screenshots.push(await page.shot('02-login-filled.png'));
    const submitted=await page.ev(`(()=>{const form=document.querySelector('form');const btn=[...document.querySelectorAll('button[type="submit"],button')].find(b=>/登录|进入工作台/.test(b.textContent??'')&&!b.disabled);if(btn){btn.click();return btn.textContent.trim();}if(form){form.requestSubmit();return 'form.requestSubmit';}return '';})()`);
    console.log('SUBMIT:',submitted);
    // Wait for either the workbench shell or an error alert.
    const outcome=await page.waitFor(`(()=>{const t=document.body?.innerText??'';if(/本体列表|工作台|数据中心|本体中心/.test(t))return 'workbench';if(document.querySelector('[role="alert"]'))return 'alert';return '';})()`,'post-login',60000).catch(e=>'timeout:'+e.message);
    await sleep(3000);
    const afterUrl=await page.url();
    const afterText=(await page.body()).slice(0,2500);
    evidence.screenshots.push(await page.shot('03-after-login.png'));
    await writeFile(resolve(OUT,'03-after-login.txt'),`URL: ${afterUrl}\nOUTCOME: ${outcome}\n\n${afterText}`);
    console.log('AFTER LOGIN:',outcome,afterUrl);
    console.log(afterText.slice(0,1500));
    const alertText=await page.ev(`(()=>{const a=document.querySelector('[role="alert"]');return a?a.textContent.trim():'';})()`);
    if(alertText)console.log('ALERT:',alertText);
    record('login','登录后进入工作台',`outcome=${outcome} url=${afterUrl}${alertText?' alert='+alertText:''}`,!/login/i.test(afterUrl)&&outcome==='workbench');
    evidence.login={ok:!/login/i.test(afterUrl)&&outcome==='workbench',url:afterUrl,outcome,alert:alertText||null};
  }else{
    evidence.login={ok:true,note:'already authenticated (no login form)'};
    record('login','已登录会话',landingUrl,true);
  }
}catch(error){
  evidence.error=String(error?.message??error);
  evidence.screenshots.push(await page.shot('99-error.png').catch(()=>'screens/99-error.png'));
  console.error('ERROR',evidence.error);
  await writeFile(resolve(OUT,'01-login.txt'),String(error?.stack??error));
}finally{
  evidence.finishedAt=new Date().toISOString();
  await writeJson(resolve(OUT,'01-login-evidence.json'),evidence);
  await page.close();
}
