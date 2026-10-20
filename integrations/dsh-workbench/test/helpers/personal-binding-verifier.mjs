import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
// Capture the actual adapter passed to registration; account transport and
// failure creation remain real. Unrelated runtime startup services are inert.
export async function loadPersonalBindingVerifier(brokerOrigin,capability){
 let verify;
 const path=new URL('../../personal-runtime/host.mjs',import.meta.url),source=await readFile(path,'utf8');
 const {code}=require('esbuild').transformSync(source,{format:'cjs',define:{'import.meta.url':JSON.stringify(path.href)}});
 const module={exports:{}};
 new Function('require','module','exports',code)(name=>{
  if(name.startsWith('node:'))return require(name);
  if(name.endsWith('recognition-host.mjs'))return {registerRecognitionHost:async(_ctx,options)=>{verify=options.verifyBinding;return {bindings:{}};}};
  if(name.endsWith('account-auth-host.mjs'))return require('../../src/account-auth-host.mjs');
  if(name.endsWith('recognition-inference.mjs'))return require('../../src/recognition-inference.mjs');
  return new Proxy({},{get:()=>()=>{}});
 },module,module.exports);
 await module.exports.registerPersonalFeatures({on(){}},{packageRoot:'fixture',brokerOrigin,capability});
 return verify;
}
