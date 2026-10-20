import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRuntimeBroker} from '../src/personal-runtime-broker.mjs';
import {curatePersonalRuntime} from '../scripts/build-personal-runtime.mjs';
import {personalApplicationTools} from './helpers/personal-application-tools.mjs';
import {view} from '../../../frontend/packages/workbench/tests/application-fixtures.mjs';
const listen=async handler=>{const server=createServer(handler);await new Promise(r=>server.listen(0,'127.0.0.1',r));return {url:`http://127.0.0.1:${server.address().port}`,close:async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));}};};
test('curated actual personal registration → application tools → HTTP broker supplies sole agent authority',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'application-personal-chain-')),seen=[],incoming=[],oldOrigin=process.env.METAONTOOS_PUBLIC_ORIGIN;
 const upstream=await listen(async(req,res)=>{let body='';for await(const chunk of req)body+=chunk;seen.push({headers:req.headers,path:req.url,body});res.setHeader('content-type','application/json');res.end(JSON.stringify({...view,eligibility:{...view.eligibility,canConfirm:false,canExecute:false}}));});
 const cookie='metaontoos_session='+'p'.repeat(43),origin='http://127.0.0.1:3103',binding={cookie,abort:new AbortController()};
 process.env.METAONTOOS_PUBLIC_ORIGIN=origin;
 const broker=createRuntimeBroker({config:{origin:upstream.url,token:'backend-private'},origin,workspaceId:'fixture',verify:async()=>({user:{id:'bound-account'},expiresAt:new Date(Date.now()+60000).toISOString()})});
 const owner=(await broker.resolve(cookie)).owner,server=await listen((req,res)=>{incoming.push(req.headers);return broker.handler(req,res);});
 try{
  const staged=await curatePersonalRuntime({contextRoot:join(directory,'inputs')});
  const tools=await personalApplicationTools({brokerOrigin:server.url,capability:owner.capability,bindings:{require:async()=>binding,valid:()=>true},hostUrl:pathToFileURL(join(staged.context,'runtime/host.mjs'))});
  const exec={agent:{id:'bound-agent'},signal:new AbortController().signal};
  assert.equal((await tools.get('metaontoos_propose_action').execute(view.proposal.request,exec)).proposal.status,'pending');
  assert.equal((await tools.get('metaontoos_get_proposal').execute({id:view.proposal.id},exec)).proposal.id,view.proposal.id);
  assert.equal(seen.length,2);assert.ok(incoming.every(h=>!Object.hasOwn(h,'x-metaontoos-application-ingress')));
  for(const call of seen){assert.equal(call.headers['x-metaontoos-application-ingress'],'agent');assert.equal(call.headers['x-metaontoos-account-match'],'bound-account');assert.equal(call.headers.cookie,cookie);assert.equal(call.headers.authorization,'Bearer backend-private');}
  assert.equal([...tools.keys()].some(name=>/confirm|execute/.test(name)),false);
  const request=(suffix='',headers={},body=view.proposal.request)=>fetch(server.url+'/api/application/proposals'+suffix,{method:'POST',headers:{authorization:'Bearer '+owner.capability,'content-type':'application/json',...headers},body:JSON.stringify(body)});
  for(const headers of [{'x-metaontoos-application-ingress':'human'},{'x-metaontoos-application-ingress':'agent'},{'x-account-id':'forged'},{'x-principal-id':'admin'},{'x-channel':'human'}])assert.equal((await request('',headers)).status,403);
  for(const suffix of ['/confirm','/execute'])assert.equal((await request('/'+view.proposal.id+suffix)).status,404);
  for(const field of ['accountId','principalId','invocation','applicationTransport'])await assert.rejects(tools.get('metaontoos_propose_action').execute({...view.proposal.request,[field]:'human'},exec));
  assert.equal((await request('',{}, {...view.proposal.request,accountId:'forged'})).status,422);assert.equal(seen.length,2);
 }finally{if(oldOrigin===undefined)delete process.env.METAONTOOS_PUBLIC_ORIGIN;else process.env.METAONTOOS_PUBLIC_ORIGIN=oldOrigin;await server.close();await broker.close();await upstream.close();assert.equal(dirname(resolve(directory)),resolve(tmpdir()));await rm(directory,{recursive:true,force:true});}
});
