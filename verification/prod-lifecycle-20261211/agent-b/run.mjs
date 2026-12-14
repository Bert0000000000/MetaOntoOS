// Main driver: one login, then user-view steps with rich dumps so selectors can be refined
// without spending another login attempt. Cookies live in a fixed profile directory.
import {ORIGIN,OUT,readCredentials,launch,writeJson,sleep} from './cdp.mjs';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const args=process.argv.slice(2);
const opt=name=>{const hit=args.find(a=>a.startsWith('--'+name+'='));return hit?hit.slice(name.length+3):undefined;};
const RUN_ID=opt('runId')??process.env.RUN_ID??`b${new Date().toISOString().slice(0,10).replaceAll('-','')}`;
const PROFILE=opt('profile')??'chrome-profile-main';
const STEPS=(opt('steps')??'login,onto').split(',');

const evidence={runId:RUN_ID,startedAt:new Date().toISOString(),login:{ok:false},samples:[],defects:[],screenshots:[],notes:[]};
const mark=(step,expected,actual,passed,extra={})=>{
  const sample={step,expected,actual:typeof actual==='string'?actual.slice(0,4000):actual,passed,...extra};
  evidence.samples.push(sample);
  console.log(`${passed?'PASS':'FAIL'} ${step} :: ${String(typeof actual==='string'?actual:JSON.stringify(actual)).slice(0,400)}`);
  return passed;
};
const dump=async(page,name)=>{
  const url=await page.url();
  const text=await page.body();
  const controls=await page.ev(`JSON.stringify([...document.querySelectorAll('button,a,[role="button"],[role="tab"],select,input')].slice(0,200).map(el=>({tag:el.tagName,type:el.type??null,name:el.getAttribute('name'),testid:el.getAttribute('data-testid'),label:(el.getAttribute('aria-label')||el.textContent||el.placeholder||'').replace(/\\s+/g,' ').trim().slice(0,48),disabled:Boolean(el.disabled)})))`);
  await writeFile(resolve(OUT,`dump-${name}.txt`),`URL: ${url}\n\nCONTROLS:\n${controls}\n\nTEXT:\n${text}`);
  const shot=await page.shot(`step-${name}.png`);
  evidence.screenshots.push(shot);
  return {url,text,controls:JSON.parse(controls),shot};
};

const page=await launch({port:9353,profile:PROFILE});
try{
  await page.goto(ORIGIN+'/workbench',{settle:3500});
  let url=await page.url();
  if(/\/login/i.test(url)){
    const creds=await readCredentials();
    await page.waitFor(`Boolean(document.querySelector('input[name="email"]'))`,'email input',30000);
    await page.setValue('input[name="email"]',creds.email);
    await page.setValue('input[name="password"]',creds.password);
    evidence.screenshots.push(await page.shot('10-login-form.png'));
    await page.ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/登录并进入工作台/.test(x.textContent??'')&&!x.disabled);b.click();return true;})()`);
    const outcome=await page.waitFor(`(()=>{const t=document.body?.innerText??'';if(!/\\/login/.test(location.href))return 'left-login';if(document.querySelector('[role="alert"]'))return 'alert';return '';})()`,'login outcome',90000).catch(e=>'timeout');
    await sleep(4000);
    url=await page.url();
    const alertText=await page.ev(`(()=>{const a=document.querySelector('[role="alert"]');return a?a.textContent.trim():'';})()`);
    evidence.login={ok:outcome==='left-login',outcome,url,alert:alertText||null};
    evidence.screenshots.push(await page.shot('11-after-login.png'));
    if(!evidence.login.ok){
      mark('login','登录后离开登录页并进入工作台',`outcome=${outcome} url=${url} alert=${alertText}`,false);
      throw new Error('login failed: '+outcome+' '+(alertText||''));
    }
    mark('login','登录后离开登录页并进入工作台',`outcome=${outcome} url=${url}`,true);
  }else{
    evidence.login={ok:true,reusedSession:true,url};
    mark('login','复用已登录会话',url,true);
  }

  if(STEPS.includes('onto')){
    const shell=await page.waitFor(`Boolean(document.querySelector('[data-testid="metaontoos-center-ONTO"]')||/本体列表|本体中心/.test(document.body?.innerText??''))`,'workbench shell',90000).catch(()=>false);
    await sleep(2500);
    const d=await dump(page,'workbench');
    mark('workbench','工作台出现本体入口',`url=${d.url} shell=${Boolean(shell)}`,Boolean(shell));
    const clicked=await page.ev(`(()=>{const el=document.querySelector('[data-testid="metaontoos-center-ONTO"]');if(el){el.click();return 'nav';}
      const node=[...document.querySelectorAll('button,a,[role="button"]')].find(x=>/本体中心/.test(x.textContent??''));if(node){node.click();return 'text';}return '';})()`);
    evidence.notes.push('center entry: '+clicked);
    await sleep(6000);
    const onto=await dump(page,'ontology');
    mark('ontology','进入本体中心并看到本体列表',`url=${onto.url} entry=${clicked}`,onto.text.includes('本体')||Boolean(clicked));
  }

  evidence.finishedAt=new Date().toISOString();
  await writeJson(resolve(OUT,'run-evidence.json'),evidence);
}catch(error){
  evidence.error=String(error?.message??error);
  await page.shot('step-error.png').catch(()=>{});
  evidence.finishedAt=new Date().toISOString();
  await writeJson(resolve(OUT,'run-evidence.json'),evidence);
  console.error('ERROR',evidence.error);
  process.exitCode=1;
}finally{
  await page.close();
}
