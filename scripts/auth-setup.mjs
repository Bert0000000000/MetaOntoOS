import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {validateDevelopmentConfig} from './development-config.mjs';

try {
  const root=fileURLToPath(new URL('../',import.meta.url)),config=validateDevelopmentConfig(JSON.parse(await readFile(resolve(root,'development.json'),'utf8')),root);
  const privateConfig=JSON.parse(await readFile(resolve(config.runtimeRoot,'backend-config.json'),'utf8'));
  const bootstrap=JSON.parse(await readFile(resolve(config.runtimeRoot,'bootstrap.json'),'utf8'));
  if(!privateConfig.auth||bootstrap.email!==privateConfig.auth.bootstrapEmail||createHash('sha256').update(bootstrap.token).digest('hex')!==privateConfig.auth.bootstrapTokenHash)throw new Error();
  const origin=`http://${config.host}:${config.platformPort}`;
  const response=await fetch(origin+'/metaontoos-platform/auth/config',{signal:AbortSignal.timeout(5000)});
  if(!response.ok)throw new Error();
  const current=await response.json();
  if(current.mode!=='account')throw new Error();
  if(!current.bootstrapRequired){console.log('Administrator initialization is complete. Use the normal login page.');process.exit(0);}
  if(current.bootstrapEmail!==bootstrap.email)throw new Error();
  if(!process.argv.includes('--check')){
    if(process.platform!=='win32')throw new Error();
    const target=origin+'/website/login#setup='+encodeURIComponent(bootstrap.token);
    const script=`Start-Process -FilePath '${target.replaceAll("'","''")}'`;
    execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{windowsHide:true,stdio:'ignore'});
  }
  console.log(`Administrator initialization is ready for ${bootstrap.email}. Set the password in the opened form; no password or initialization token is printed.`);
}catch{console.error('Administrator initialization is unavailable. Check the fixed service and its private initialization configuration.');process.exitCode=1;}
