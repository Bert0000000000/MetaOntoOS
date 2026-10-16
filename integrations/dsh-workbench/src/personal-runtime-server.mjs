import {createServer} from 'node:http';
import {createRuntimeBroker} from './personal-runtime-broker.mjs';
import {createPersonalGateway} from './personal-runtime-gateway.mjs';
import {createPersonalRuntimePool} from './personal-runtime-pool.mjs';
import {runtimePublicOrigin} from './runtime-public-origin.mjs';
const listen=(server,port,host)=>new Promise((done,reject)=>{server.once('error',reject);server.listen(port,host,()=>{server.off('error',reject);done();});});
const closeServer=async server=>{server.closeAllConnections();await new Promise(resolve=>server.close(()=>resolve()));};

export async function startPersonalRuntime({config,workspaceId,port=3103,host='127.0.0.1',publicOrigin,runtimeRoot,image='metaontoos-personal-dsh:0.2.1-alpha.2',websiteRoot,brokerPort=0,brokerPublicHost='host.docker.internal',poolFactory=createPersonalRuntimePool,inferenceToken,verify,recheckMs}){
 if(host!=='127.0.0.1'||!Number.isInteger(port)||port<0||port>65535)throw new Error('Personal gateway requires a loopback port.');
 runtimePublicOrigin(publicOrigin,`http://${host}:${port}`);
 let gateway,pool,broker;const server=createServer((req,res)=>{if(gateway)return void gateway.handler(req,res);res.writeHead(503,{'Cache-Control':'no-store'});res.end();});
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
  gateway=await createPersonalGateway({config,workspaceId,origin,websiteRoot,pool,broker,inferenceToken,recheckMs});
  server.on('upgrade',gateway.upgrade);
  let closing;
  return {origin,localOrigin,brokerOrigin,server,async close(){return closing??=Promise.resolve().then(async()=>{await gateway.close();await broker.close();await Promise.all([closeServer(server),closeServer(brokerServer)]);});}};
 }catch(error){await gateway?.close().catch(()=>{});await pool?.close().catch(()=>{});await broker?.close().catch(()=>{});await Promise.all([closeServer(server),closeServer(brokerServer)]);throw error;}
}
