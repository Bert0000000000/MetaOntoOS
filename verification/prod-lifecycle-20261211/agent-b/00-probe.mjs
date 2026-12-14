// Read-only probe: what does the production entry show before authentication?
import {ORIGIN,OUT,launch} from './cdp.mjs';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const page=await launch({port:9352});
const dump=async label=>{
  const url=await page.url();
  const text=await page.body();
  const inputs=await page.ev(`JSON.stringify([...document.querySelectorAll('input,select,button')].slice(0,40).map(el=>({tag:el.tagName,type:el.type,name:el.name,label:(el.getAttribute('aria-label')||el.placeholder||el.textContent||'').replace(/\\s+/g,' ').trim().slice(0,40),disabled:el.disabled})))`);
  await writeFile(resolve(OUT,`probe-${label}.txt`),`URL: ${url}\n\nINPUTS:\n${inputs}\n\nTEXT:\n${text.slice(0,6000)}`);
  await page.shot(`probe-${label}.png`);
  console.log(`--- ${label} :: ${url}`);
  console.log(text.slice(0,900));
  console.log('INPUTS:',inputs.slice(0,1500));
};
try{
  await page.goto(ORIGIN+'/workbench',{settle:4000});
  await dump('workbench');
  await page.goto(ORIGIN+'/login',{settle:4000});
  await dump('login');
}finally{
  await page.close();
}
