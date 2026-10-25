import {createServer} from 'node:http';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadEnvironment,privateRoot} from './environment.mjs';
export function fixtureRecords(stage){if(!['bad','good','next'].includes(stage))throw Error('FIXTURE_STAGE_REJECTED');return [{code:'SYNTHETIC-A',name:'合成产品 A',price:stage==='next'?'13.5':'12.5'},{code:'SYNTHETIC-B',name:'合成产品 B',price:stage==='bad'?'invalid-number':'25.5'}];}
export async function setFixtureStage(stage){fixtureRecords(stage);await loadEnvironment();await writeFile(resolve(privateRoot,'fixture-stage.json'),JSON.stringify({stage}));}
export async function startFixture(){await loadEnvironment();const server=createServer(async(req,res)=>{if(req.method!=='GET'||req.url!=='/products'){res.writeHead(404);res.end();return;}try{const {stage}=JSON.parse(await readFile(resolve(privateRoot,'fixture-stage.json'),'utf8'));res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify({items:fixtureRecords(stage)}));}catch{res.writeHead(503);res.end('{}');}});await new Promise((ok,no)=>server.once('error',no).listen(56658,'127.0.0.1',ok));console.log('Owned synthetic source listening 127.0.0.1:56658');return server;}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await startFixture();
