// Local static prototype preview. Never changes the running dsh instances.
const http=require('node:http');
const fs=require('node:fs/promises');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const index=process.argv.indexOf('--port');
const port=index<0?8770:Number(process.argv[index+1]);
if(!Number.isInteger(port)||port<1024||port>65535)throw new Error('Preview port must be between 1024 and 65535');
const types={'.html':'text/html','.css':'text/css','.js':'text/javascript','.json':'application/json','.md':'text/plain','.png':'image/png','.svg':'image/svg+xml'};
const server=http.createServer(async(req,res)=>{
  if(!['GET','HEAD'].includes(req.method)){res.writeHead(405,{allow:'GET, HEAD'});res.end();return;}
  let requested;
  try{requested=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);if(/[\0\\]/.test(requested))throw new Error('Invalid path');}catch{res.writeHead(400);res.end('Invalid path');return;}
  if(requested==='/favicon.ico'){res.writeHead(204);res.end();return;}
  const file=path.resolve(root,'.'+(requested==='/'?'/shared-center.html':requested));
  if(!file.startsWith(root+path.sep)||!types[path.extname(file)]){res.writeHead(403);res.end('Not allowed');return;}
  try{const real=await fs.realpath(file);if(!real.startsWith(root+path.sep)){res.writeHead(403);res.end('Not allowed');return;}const data=await fs.readFile(real);res.writeHead(200,{'content-type':types[path.extname(file)]+'; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});res.end(req.method==='HEAD'?undefined:data);}
  catch{res.writeHead(404);res.end('Not found');}
});
server.on('error',error=>{process.stderr.write(error.message+'\n');process.exitCode=1;});
server.listen(port,'127.0.0.1',()=>process.stdout.write(`Shared configuration prototype: http://127.0.0.1:${port}/shared-center.html\n`));
