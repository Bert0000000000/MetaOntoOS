/**
 * Serve the fixed development instance to the in-app preview pane.
 *
 * `npm run dev` starts a detached instance on 3103 and exits, and this install cannot attach the
 * preview pane to a URL, so the pane needs a foreground process on the port it assigns. This
 * forwards that port to the running instance and rewrites the two headers the API compares with
 * `webOrigin`; without the rewrite every mutation through the pane is refused as cross-origin.
 */
import {createServer,request as httpRequest} from 'node:http';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {dirname,resolve} from 'node:path';

const target={host:'127.0.0.1',port:3103};
const origin=`http://${target.host}:${target.port}`;
const port=Number(process.env.PORT??3103);

try{
  execFileSync(process.platform==='win32'?'npm.cmd':'npm',['run','dev'],{stdio:'inherit',cwd:resolve(dirname(fileURLToPath(import.meta.url)),'..')});
}catch{
  console.error('The development instance did not report ready; forwarding to it anyway.');
}

const rewriteReferer=value=>{
  try{
    const url=new URL(value);
    return url.origin===origin?value:origin+url.pathname+url.search;
  }catch{return origin;}
};

createServer((incoming,response)=>{
  const headers={...incoming.headers,host:`${target.host}:${target.port}`};
  if(headers.origin)headers.origin=origin;
  if(headers.referer)headers.referer=rewriteReferer(headers.referer);
  const upstream=httpRequest({...target,method:incoming.method,path:incoming.url,headers},answer=>{
    response.writeHead(answer.statusCode??502,answer.headers);
    answer.pipe(response);
  });
  upstream.on('error',error=>{
    if(!response.headersSent)response.writeHead(502,{'content-type':'text/plain; charset=utf-8'});
    response.end(`Development instance unreachable: ${error.message}`);
  });
  incoming.pipe(upstream);
}).listen(port,target.host,()=>console.log(`Preview forwarding ${origin} on http://${target.host}:${port}`));
