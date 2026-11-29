import {createServer} from 'node:http';
import {applySecurityHeaders} from './security-headers.mjs';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {dirname} from 'node:path';
import {createRuntimeBroker} from './personal-runtime-broker.mjs';
import {createPersonalGateway} from './personal-runtime-gateway.mjs';
import {createPersonalRuntimePool,dockerRun} from './personal-runtime-pool.mjs';
import {runtimePublicOrigin} from './runtime-public-origin.mjs';
const listen=(server,port,host)=>new Promise((done,reject)=>{server.once('error',reject);server.listen(port,host,()=>{server.off('error',reject);done();});});
const closeServer=async server=>{server.closeAllConnections();await new Promise(resolve=>server.close(()=>resolve()));};
const pinnedDshVersion=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8')).dependencies['@deepseek-ai/dsh'];
export function createRuntimeImageUpdater({pool,prefix=process.env.METAONTOOS_PERSONAL_RUNTIME_IMAGE_PREFIX||'metaontoos-personal-dsh',run=dockerRun,selectionFile}) {
  const versionPattern=/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
  async function inspect(version) {
    if(typeof version!=='string'||!versionPattern.test(version))throw Object.assign(new Error('版本格式无效。'),{status:422,code:'INVALID_VERSION'});
    const tag=`${prefix}:${version}`;
    try{const imageId=(await run(['image','inspect','--format','{{.Id}}',tag])).trim();return /^sha256:[a-f0-9]{64}$/.test(imageId)?{version,tag,imageId}:null;}catch{return null;}
  }
  async function select(value) {
    if(!selectionFile)return;
    await mkdir(dirname(selectionFile),{recursive:true,mode:0o700});
    await writeFile(selectionFile,JSON.stringify({schemaVersion:1,...value,selectedAt:new Date().toISOString()}),{mode:0o600});
  }
  return {
    async status(version) {
      const target=await inspect(version),currentImage=pool.imageId();
      const current=Boolean(target&&target.imageId===currentImage),available=Boolean(target&&!current);
      return {currentImage,target,available,current,message:target?(current?`当前已使用 ${target.tag}。`:`找到 ${target.tag}，可应用到当前个人运行时。`):`更新镜像 ${prefix}:${version} 尚未构建。`};
    },
    async apply(owner,version) {
      const target=await inspect(version);
      if(!target)throw Object.assign(new Error('更新镜像尚未构建，请先发布目标版本的运行时镜像。'),{status:409,code:'IMAGE_UNAVAILABLE'});
      if(target.imageId===pool.imageId())return {status:'current',...target};
      await pool.recreate(owner,target.imageId);
      try{await select(target);}
      catch{throw Object.assign(new Error('运行时已切换，但更新选择未能持久化，请重新执行更新。'),{status:503,code:'UPDATE_NOT_PERSISTED'});}
      return {status:'updated',...target};
    },
  };
}

export async function startPersonalRuntime({config,workspaceId,port=3103,host='127.0.0.1',publicOrigin,runtimeRoot,image=`metaontoos-personal-dsh:${pinnedDshVersion}`,websiteRoot,brokerPort=0,brokerPublicHost='host.docker.internal',poolFactory=createPersonalRuntimePool,inferenceToken,verify,recheckMs,selectionFile}){
 if(host!=='127.0.0.1'||!Number.isInteger(port)||port<0||port>65535)throw new Error('Personal gateway requires a loopback port.');
 runtimePublicOrigin(publicOrigin,`http://${host}:${port}`);
 let gateway,pool,broker;const server=createServer((req,res)=>{if(gateway)return void gateway.handler(req,res);applySecurityHeaders(res);res.writeHead(503,{'Cache-Control':'no-store'});res.end();});
 server.requestTimeout=30000;server.headersTimeout=15000;
 // Claim only our new listener. EADDRINUSE never stops the existing process.
 await listen(server,port,host);
 const localOrigin=`http://${host}:${server.address().port}`;
 const origin=runtimePublicOrigin(publicOrigin,localOrigin);
 const brokerServer=createServer((req,res)=>broker.handler(req,res));brokerServer.requestTimeout=30000;brokerServer.headersTimeout=15000;
 try{
  broker=createRuntimeBroker({config,workspaceId,origin,verify,onEmpty:async owner=>{gateway?.revokeOwner(owner.accountId);await pool?.stop(owner);}});
  await listen(brokerServer,brokerPort,'0.0.0.0');
  const brokerOrigin=`http://${brokerPublicHost}:${brokerServer.address().port}`;
  pool=poolFactory({runtimeRoot,image,brokerOrigin,publicOrigin:origin});
  gateway=await createPersonalGateway({config,workspaceId,origin,websiteRoot,pool,broker,inferenceToken,recheckMs,update:createRuntimeImageUpdater({pool,selectionFile})});
  server.on('upgrade',gateway.upgrade);
  let closing;
  return {origin,localOrigin,brokerOrigin,server,async close(){return closing??=Promise.resolve().then(async()=>{await gateway.close();await broker.close();await Promise.all([closeServer(server),closeServer(brokerServer)]);});}};
 }catch(error){await gateway?.close().catch(()=>{});await pool?.close().catch(()=>{});await broker?.close().catch(()=>{});await Promise.all([closeServer(server),closeServer(brokerServer)]);throw error;}
}
