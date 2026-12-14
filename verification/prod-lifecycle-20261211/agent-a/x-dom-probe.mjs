// Diagnostic: what does the live workbench DOM actually expose? Confirms which selectors hold
// on the deployed bundle (the working tree may be newer than production).
import {attach,launchChrome,writeJson,sleep} from './lib.mjs';

await launchChrome();
const p=await attach();
await p.navigate('https://192.144.136.178/workbench',{settle:6000});
await p.ev(`(()=>{const b=document.querySelector('[data-testid="metaontoos-center-ONTO"]');if(b)b.click();return Boolean(b);})()`);
await sleep(4000);
const landing=await p.ev(`(()=>({
  url:location.href,
  hasTypeList:Boolean(document.querySelector('.model-type-list')),
  hasDirectory:Boolean(document.querySelector('.model-object-directory')),
  heroButtons:Array.from(document.querySelectorAll('.model-landing-cta')).map(b=>(b.textContent||'').trim()),
  testids:Array.from(document.querySelectorAll('[data-testid]')).map(n=>n.getAttribute('data-testid')).slice(0,40)
}))()`);

const out={landing};
await writeJson('x-dom-probe.json',out);
console.log(JSON.stringify(out,null,2));
p.close();
