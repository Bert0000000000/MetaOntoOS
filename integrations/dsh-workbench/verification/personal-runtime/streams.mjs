import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
const {WebSocket}=createRequire(new URL('../../.local/package.json',import.meta.url))('ws');
export function connectStream(origin,owner,match=owner.accountId){
 return new Promise((resolve,reject)=>{const socket=new WebSocket(origin.replace('http:','ws:')+'/api/remote.mux?accountMatch='+encodeURIComponent(match),{headers:{Cookie:owner.cookie,Origin:origin}});const timer=setTimeout(()=>{socket.terminate();reject(Error('Native WS handshake timeout'));},15000);socket.once('open',()=>{clearTimeout(timer);resolve(socket);});socket.once('error',error=>{clearTimeout(timer);reject(error);});});
}
export async function followSnapshot(origin,owner,sessionId){
 const socket=await connectStream(origin,owner),streamId=randomUUID(),frames=[];
 try{return await new Promise((resolve,reject)=>{
  const timeout=setTimeout(()=>reject(Error('Native follow snapshot timeout')),15000);
  socket.on('message',raw=>{try{const frame=JSON.parse(raw.toString());frames.push(frame);if(frame.type==='error'||frame.type==='end'){clearTimeout(timeout);resolve(frames);}else if(frame.type==='item'){clearTimeout(timeout);resolve(frames);}}catch{clearTimeout(timeout);reject(Error('Native WS frame invalid'));}});
  socket.send(JSON.stringify({type:'open',streamId,endpoint:'session/follow',payload:{args:{request:{address:{kind:'session',sessionId},assistantStream:true,maxMessages:100}}}}));
 });}finally{socket.close();}
}
export async function verifyStreamIsolation(origin,owners){
 const [a,b]=owners;
 const own=await followSnapshot(origin,a,a.sessionId),ownText=JSON.stringify(own);assert.ok(ownText.includes(a.answer),'Own native follow includes own history');assert.ok(!ownText.includes(b.answer));
 const guessed=await followSnapshot(origin,b,a.sessionId),guessedText=JSON.stringify(guessed);assert.ok(!guessedText.includes(a.answer));assert.ok(guessed.some(frame=>frame.type==='error'||frame.type==='end'),'Other owner follow must reject guessed session');
 for(const owner of owners)assert.equal((ownText+guessedText).includes(owner.key),false,'Native follow frames must never contain saved credentials');assert.equal((ownText+guessedText).includes('dsh-auth-'),false,'Native admission cookie must not appear in frames');
 await assert.rejects(connectStream(origin,b,a.accountId));
 return {ownSnapshot:true,crossOwnerRejected:true,staleHandshakeRejected:true,noCredentialInFrames:true};
}
