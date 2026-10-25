import {createServer} from 'node:http';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadEnvironment} from './environment.mjs';
export const records=Object.freeze({products:[{code:'MODEL-P1',name:'验收产品甲',price:'12.5'},{code:'MODEL-P2',name:'验收产品乙',price:'25.5'}],suppliers:[{code:'MODEL-S1',name:'验收供应商甲'},{code:'MODEL-S2',name:'验收供应商乙'}]});
export async function startFixture(){await loadEnvironment();const server=createServer((req,res)=>{const rows=records[req.url?.slice(1)];if(req.method!=='GET'||!rows){res.writeHead(404);res.end();return;}res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify({items:rows}));});await new Promise((ok,no)=>server.once('error',no).listen(56662,'127.0.0.1',ok));console.log('Owned synthetic source listening 127.0.0.1:56662');return server;}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await startFixture();
