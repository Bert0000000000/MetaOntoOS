import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const require=createRequire(import.meta.url);
/** Execute the actual private host callsite; only unrelated startup and binding discovery are fixtures. */
export async function personalApplicationTools({brokerOrigin,capability,bindings,hostUrl=new URL('../../personal-runtime/host.mjs',import.meta.url)}){
 const source=await readFile(hostUrl,'utf8');
 const {code}=require('esbuild').transformSync(source,{format:'cjs',define:{'import.meta.url':JSON.stringify(hostUrl.href)}});
 const module={exports:{}},tools=new Map();
 new Function('require','module','exports',code)(name=>{
  if(name.startsWith('node:'))return require(name);
  if(name.endsWith('recognition-host.mjs'))return {registerRecognitionHost:async()=>({bindings})};
  if(name.endsWith('metaontoos-chart-host.mjs')){
   // The source host uses packaged paths; when unstaged use the same actual source module.
   const path=hostUrl.href.includes('/personal-runtime/')?new URL('../../src/metaontoos-chart-host.mjs',import.meta.url):new URL(name,hostUrl);
   return require(fileURLToPath(path));
  }
  return new Proxy({},{get:()=>()=>{}});
 },module,module.exports);
 await module.exports.registerPersonalFeatures({on(){},effect:f=>f(),tools:{register:tool=>{tools.set(tool.name,tool);return()=>{};}}},{packageRoot:'fixture',brokerOrigin,capability});
 return tools;
}
