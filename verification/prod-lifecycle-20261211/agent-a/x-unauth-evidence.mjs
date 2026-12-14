// Unauthenticated reachability evidence: what a logged-out visitor actually sees.
// Uses the shared Chrome profile BEFORE any login, so the session jar is empty.
import {attach,launchChrome,ORIGIN,writeJson,sleep} from './lib.mjs';

// Production uses a self-signed certificate; only this verification process opts out.
process.env.NODE_TLS_REJECT_UNAUTHORIZED='0';

await launchChrome();
const p=await attach();
const out={capturedAt:new Date().toISOString(),origin:ORIGIN,observations:[]};

// 1) Root
await p.navigate(ORIGIN+'/',{settle:4000});
out.observations.push({step:'root',url:await p.url(),title:await p.ev('document.title'),text:(await p.body()).slice(0,600)});
await p.shot('10-unauth-root.png');

// 2) Website
await p.navigate(ORIGIN+'/website/',{settle:4000});
out.observations.push({step:'website',url:await p.url(),title:await p.ev('document.title')});
await p.shot('11-unauth-website.png');

// 3) Login page render (proof the login entry itself works when logged out)
await p.navigate(ORIGIN+'/login',{settle:5000});
const loginDom=await p.ev(`({
  hasEmailInput:Boolean(document.querySelector('input[name="email"]')),
  hasPasswordInput:Boolean(document.querySelector('input[name="password"]')),
  hasSubmit:Boolean([...document.querySelectorAll('button')].find(b=>/登录并进入工作台/.test(b.textContent??''))),
  text:(document.body?.innerText??'').slice(0,500)
})`);
out.observations.push({step:'login-page',url:await p.url(),...loginDom});
await p.shot('12-unauth-login-page.png');

// 4) /workbench while logged out: record the exact redirect/denial a normal user hits.
const t0=Date.now();
await p.send('Page.navigate',{url:ORIGIN+'/workbench'});
await sleep(4000);
const gate=await p.ev(`({url:location.href,title:document.title,text:(document.body?.innerText??'').slice(0,400),html:document.documentElement?.outerHTML?.slice(0,200)})`);
const elapsed=Date.now()-t0;
// Raw HTTP status proves whether the denial is a server gate or a client redirect.
const raw=await fetch(ORIGIN+'/workbench',{redirect:'manual'}).then(async r=>({status:r.status,location:r.headers.get('location'),contentType:r.headers.get('content-type'),body:(await r.text()).slice(0,300)})).catch(e=>({error:String(e)}));
out.observations.push({step:'workbench-logged-out',elapsedMs:elapsed,...gate,http:raw});
await p.shot('13-unauth-workbench.png');

// Also probe the kernel API while logged out: a normal user must not silently get data.
const api=await p.ev(`fetch('/metaontoos-platform/ontology-kernel-api/models',{credentials:'include'}).then(async r=>({status:r.status,ct:r.headers.get('content-type'),body:(await r.text()).slice(0,200)})).catch(e=>({error:String(e)}))`);
out.observations.push({step:'kernel-api-logged-out',...api});

out.finishedAt=new Date().toISOString();
await writeJson('unauth-evidence.json',out);
console.log(JSON.stringify(out,null,2));
p.close();
