/** Consume an HTTP body with an interruptible wait for every next chunk. */
export function readRequestBody(req,limit,signal){
 return new Promise((resolve,reject)=>{
  const chunks=[];let bytes=0,settled=false;
  const cleanup=()=>{
   req.off('data',data);req.off('end',end);req.off('error',error);req.off('aborted',aborted);
   signal?.removeEventListener('abort',cancel);
  };
  const fail=cause=>{
   if(settled)return;settled=true;req.pause();cleanup();chunks.length=0;reject(cause);
  };
  const data=chunk=>{
   bytes+=chunk.length;
   if(bytes>limit)return fail(Object.assign(new Error('Request body exceeds limit.'),{status:413,code:'BODY_LIMIT'}));
   chunks.push(chunk);
  };
  const end=()=>{if(settled)return;settled=true;cleanup();resolve(Buffer.concat(chunks));};
  const error=cause=>fail(cause);
  const aborted=()=>fail(Object.assign(new Error('Request body was aborted.'),{code:'BODY_ABORTED'}));
  const cancel=()=>fail(signal.reason??Object.assign(new Error('Request body deadline expired.'),{code:'BODY_ABORTED'}));
  req.on('data',data);req.once('end',end);req.once('error',error);req.once('aborted',aborted);
  signal?.addEventListener('abort',cancel,{once:true});
  if(signal?.aborted)cancel();
  else if(req.aborted||req.destroyed)aborted();
  else if(req.readableEnded)end();
 });
}

/** Stop a refused/incomplete upload after its error response has flushed. */
export function closeIncompleteRequest(req,res){
 if(req.complete||req.destroyed)return;
 req.pause();
 if(!res.headersSent)res.setHeader('Connection','close');
 const ignored=()=>{};let timer;
 const closed=()=>{clearTimeout(timer);req.off('error',ignored);};
 req.once('error',ignored);req.once('close',closed);
 const stop=()=>{
  res.off('finish',stop);res.off('close',stop);
  if(req.destroyed)return;
  if(res.destroyed&&!res.writableFinished){req.destroy();return;}
  // Drain without retaining bytes while flushing FIN. An immediate destroy can
  // reset a concurrent upload before the client receives its 413/415 response.
  req.resume();req.socket.end();
  timer=setTimeout(()=>req.destroy(),100);timer.unref?.();
 };
 if(res.writableFinished||res.destroyed)stop();
 else {res.once('finish',stop);res.once('close',stop);}
}

/**
 * Answer a declared oversized upload only after its body has arrived (within a short grace).
 * Ending the response while fetch is still writing resets the connection before it can read 413;
 * incomplete or stalled uploads still get the error response and are closed by closeIncompleteRequest.
 */
export function finishOversizedRequest(req,reply,graceMs=150){
 let timer,settled=false;
 const ignore=()=>{};
 const finish=()=>{
  if(settled)return;settled=true;clearTimeout(timer);
  req.off('data',ignore);req.off('end',finish);req.off('error',finish);req.off('aborted',finish);
  reply();
 };
 if(req.complete||req.readableEnded||req.destroyed)return reply();
 req.on('data',ignore);req.once('end',finish);req.once('error',finish);req.once('aborted',finish);
 timer=setTimeout(finish,graceMs);timer.unref?.();
 req.resume();
}
