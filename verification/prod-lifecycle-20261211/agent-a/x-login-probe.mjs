// Exploration: what does /login actually render? No credentials used.
import {attach,launchChrome,writeJson} from './lib.mjs';

console.log('launch:',JSON.stringify(await launchChrome()));
const p=await attach();
await p.navigate('https://192.144.136.178/login',{settle:6000});
const info=await p.ev(`(()=>{
  const inputs=[...document.querySelectorAll('input')].map(i=>({type:i.type,name:i.name,id:i.id,placeholder:i.placeholder,autocomplete:i.autocomplete}));
  const buttons=[...document.querySelectorAll('button,[role="button"]')].map(b=>({text:(b.textContent??'').trim().slice(0,40),type:b.type,testid:b.getAttribute('data-testid')}));
  const links=[...document.querySelectorAll('a')].map(a=>({text:(a.textContent??'').trim().slice(0,40),href:a.getAttribute('href')})).slice(0,40);
  return {url:location.href,title:document.title,text:(document.body?.innerText??'').slice(0,2500),inputs,buttons,links};
})()`);
console.log(JSON.stringify(info,null,2));
await p.shot('00-login-page.png');
await writeJson('explore-login.json',info);
p.close();
