import {mkdir,mkdtemp,readFile,writeFile,rm,stat,realpath,chmod} from 'node:fs/promises';
import {resolve,dirname,relative,sep} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {verifyActiveSnapshot} from '../src/snapshot.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
const pages=new Set(['index.html','ai-center.html','application-center.html','data-center.html','semantic-library-v0.1.html','shared-center.html','orbit/index.html','orbit/orbit.css','orbit/orbit.js']);
export function approvedPrototypePath(path){return typeof path==='string'&&!path.split('/').some(part=>part==='..'||part==='.'||part.startsWith('.'))&&(pages.has(path)||/^assets\/[a-zA-Z0-9_/-]+\.(?:js|css|svg|png|jpg|webp|woff2)$/.test(path));}
/** Construct a fresh digest directory from exact approved inputs. Never send the checkout as a Docker context. */
export async function curatePersonalRuntime({contextRoot=resolve(root,'../../.local/personal-runtime-builds'),clientFile=process.env.METAONTOOS_PERSONAL_CLIENT_FILE??'.local/platform/plugin/client.js'}={}) {
 const selectedClient=resolve(root,clientFile),clientRelative=relative(root,selectedClient).split(sep).join('/');
 if(!/^\.local\/[A-Za-z0-9_-]+\/plugin\/client\.js$/.test(clientRelative))throw new Error('Client artifact must be an integration-local staged plugin/client.js.');
 const snapshot=await verifyActiveSnapshot({localRoot:resolve(root,'.local')});
 const sources=[['package.json','package.json'],['package-lock.json','package-lock.json'],['personal-runtime/Dockerfile','Dockerfile'],...['package.json','entrypoint.mjs','host.mjs','credentials.mjs','profile-migration.mjs'].map(file=>[`personal-runtime/${file}`,`runtime/${file}`]),['src/static.mjs','runtime/static.mjs'],[clientRelative,'runtime/client.js']];
 // Keep the source's relative layout for its shared public JSON contract imports.
  sources.push(...['context-root.mjs','connection-compat.mjs','workbench-deep-link.mjs','recognition-host.mjs','recognition-native.mjs','recognition-inference.mjs','recognition-sources.mjs','recognition-revocation.mjs','recognition-body.mjs','ontology-api-host.mjs','account-auth-host.mjs','bootstrap-grant.mjs','dsh-runtime-host.mjs','dsh-runtime-config.mjs','dsh-runtime-patch.mjs','account-webserver-patch.mjs','personal-runtime-key-policy.mjs','metaontoos-agent-preset.mjs','metaontoos-chart-host.mjs','metaontoos-object-query-host.mjs','metaontoos-application-host.mjs','application-navigation.mjs','brand-host.mjs'].map(file=>[`src/${file}`,`runtime/integrations/dsh-workbench/src/${file}`]),...['recognition-policy.json','metaontoos-agent.json','agent-chart.mjs','agent-path.mjs','object-query.mjs','application.mjs','application-response.mjs','application-link.mjs'].map(file=>[`../../frontend/packages/workbench/src/contracts/${file}`,`runtime/frontend/packages/workbench/src/contracts/${file}`]),['host/tool-inventory.mjs','runtime/host/tool-inventory.mjs'],['host/tool-inventory.mjs','runtime/integrations/dsh-workbench/host/tool-inventory.mjs'],['host/employee-team/adapter.mjs','runtime/host/employee-team/adapter.mjs'],['host/employee-team/config-client.mjs','runtime/host/employee-team/config-client.mjs'],['host/feature-policy/index.mjs','runtime/host/feature-policy/index.mjs'],['host/feature-policy/package.json','runtime/host/feature-policy/package.json'],['skills/ontology-recognition/SKILL.md','runtime/skills/ontology-recognition/SKILL.md']);
 sources.push(['src/recognition-binding-state.mjs','runtime/integrations/dsh-workbench/src/recognition-binding-state.mjs']);
 const files=[];
 for(const [source,target] of sources){
  const path=resolve(root,source);if((await realpath(path)).toLowerCase()!==path.toLowerCase()||!(await stat(path)).isFile())throw new Error('Image input must be a regular approved file.');
  const original=await readFile(path);
  // Only this explicit first-party source whitelist is EOL-equivalent. Retain
  // the verified npm dependency-layer CRLF recipe; other source text uses LF.
  // The staged client and approved prototype snapshot remain exact bytes.
  const bytes=source===clientRelative?original:Buffer.from(original.toString('utf8').replace(/\r?\n/g,['package.json','package-lock.json'].includes(source)?'\r\n':'\n'));
  files.push({target,bytes});
 }
 const prototypes=[];
 for(const file of snapshot.manifest.files.filter(file=>approvedPrototypePath(file.path))){const bytes=await readFile(resolve(snapshot.root,file.path));if(sha256(bytes)!==file.sha256)throw new Error('Prototype changed during image curation.');files.push({target:`runtime/prototype/${file.path}`,bytes});prototypes.push(file);}
 files.push({target:'runtime/prototype-manifest.json',bytes:Buffer.from(JSON.stringify({schemaVersion:1,digest:sha256(JSON.stringify(prototypes)),files:prototypes}))});
 const entries=files.map(({target,bytes})=>({path:target,sha256:sha256(bytes),size:bytes.length})).sort((a,b)=>a.path.localeCompare(b.path));
 const digest=sha256(JSON.stringify(entries));await mkdir(contextRoot,{recursive:true});const context=await mkdtemp(resolve(contextRoot,`${digest}-`));
 const part=relative(resolve(contextRoot),context);if(!part||part.startsWith('..')||part.includes(sep))throw new Error('Invalid image context.');
 await mkdir(context,{recursive:true});
 // Docker COPY retains host modes. A private release umask must not make
 // root-owned image inputs unreadable to USER 1000; only approved code/assets
 // are published here. Keep the outer host context private (mkdtemp: 0700).
 const directories=new Set();
 for(const file of [...files,{target:'context-manifest.json',bytes:JSON.stringify({digest,files:entries},null,2)},{target:'.dockerignore',bytes:'context-manifest.json\n'}]){
  const path=resolve(context,file.target);await mkdir(dirname(path),{recursive:true});await writeFile(path,file.bytes);await chmod(path,0o644);
  for(let directory=dirname(path);directory!==context;directory=dirname(directory))directories.add(directory);
 }
 for(const directory of directories)await chmod(directory,0o755);
 return {context,digest,clientSha:entries.find(entry=>entry.path==='runtime/client.js').sha256,files:entries};
}
const defaultDebianMirror='http://deb.debian.org/debian';
const approvedDebianMirrors=new Set([defaultDebianMirror,'http://mirrors.cloud.tencent.com/debian']);
export function personalRuntimeDockerBuild(image,context,debianMirror=defaultDebianMirror){
 if(!approvedDebianMirrors.has(debianMirror))throw new Error('Unsupported Debian mirror.');
 const args=['build','--tag',image,'--target','runtime'];
 if(debianMirror!==defaultDebianMirror)args.push('--build-arg',`METAONTOOS_DEBIAN_MIRROR=${debianMirror}`);
 args.push(context);
 return {args,buildOptions:{debianMirror}};
}
export async function buildPersonalRuntime({image,debianMirror=defaultDebianMirror,...options}={}){
 // Reject unsupported inputs before acquiring a lock, curating files or invoking Docker.
 personalRuntimeDockerBuild(image,'',debianMirror);
 const manifest=JSON.parse(await readFile(resolve(root,'package.json'),'utf8')),version=manifest.dependencies?.['@deepseek-ai/dsh'];
 if(!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version??''))throw new Error('Pinned dsh version is invalid.');
 image??=`metaontoos-personal-dsh:${version}`;
 const lock=resolve(root,'../../.local/personal-runtime-build.lock');await mkdir(dirname(lock),{recursive:true});
 try{await mkdir(lock);}catch{throw new Error('Another personal runtime image build owns the build lock.');}
 try{
   await writeFile(resolve(lock,'pid'),String(process.pid));
   const curated=await curatePersonalRuntime(options);
   const {args,buildOptions}=personalRuntimeDockerBuild(image,curated.context,debianMirror);
   await new Promise((resolveBuild,reject)=>{const child=execFile('docker',args,{windowsHide:true,maxBuffer:32*1024*1024},error=>error?reject(new Error('Personal runtime image build failed.')):resolveBuild());child.stdout?.pipe(process.stdout);child.stderr?.pipe(process.stderr);});
   const imageId=await new Promise((resolveId,reject)=>execFile('docker',['image','inspect','--format','{{.Id}}',image],{windowsHide:true},(error,stdout)=>error?reject(new Error('Personal runtime image inspection failed.')):resolveId(stdout.trim())));
   const receipt={digest:curated.digest,clientSha:curated.clientSha,imageId,image,buildOptions,builtAt:new Date().toISOString()};
   await writeFile(resolve(root,'.local/personal-runtime-image.json'),JSON.stringify(receipt,null,2));
   return {...curated,image,imageId,buildOptions};
 }finally{await rm(lock,{recursive:true,force:true});}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){const {files,...result}=process.argv.includes('--curate-only')?await curatePersonalRuntime():await buildPersonalRuntime();console.log(JSON.stringify(result));}
