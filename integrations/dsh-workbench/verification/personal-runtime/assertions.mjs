/** Only the explicit chat markers count; background/title requests cannot satisfy this proof. */
export function overlappingOwnerRequests(requests,markers){
 const selected=requests.filter(request=>request.stream&&request.modelMatches&&request.marker===markers[request.owner]&&Number.isFinite(request.startedAt)&&Number.isFinite(request.endedAt));
 return selected.some((left,i)=>selected.slice(i+1).some(right=>left.owner!==right.owner&&left.startedAt<right.endedAt&&right.startedAt<left.endedAt));
}
/** Bind an admitted request to its actual turn, including pre-step error closures. */
export function terminalTurnFor(records,requestId){
 let admitted=false,openTurn=null,targetTurn=null;
 for(const event of records.map(record=>record.event??record).sort((left,right)=>left.seq-right.seq)){
  if(event.type==='agent/inbox/spliced'&&event.data.inserted?.some(message=>message.source?.rpcId===requestId))admitted=true;
  if(event.type==='turn/start'){openTurn=event.data.turn;if(admitted&&targetTurn===null)targetTurn=openTurn;}
  if(event.type==='user/message'&&event.data.source?.rpcId===requestId){admitted=true;targetTurn=openTurn;}
  if(event.type==='turn/end'){if(admitted&&targetTurn===event.data.turn)return {turn:event.data.turn,seq:event.seq,reason:event.data.reason};openTurn=null;}
 }
 return null;
}
/** Locate the actual persisted upload, whose official image pipeline may transcode it. */
export function findUploadedImage(value,name){
 if(!value||typeof value!=='object')return;
 if(typeof value.attachmentId==='string'&&typeof value.mediaType==='string'&&value.mediaType.startsWith('image/')&&value.name===name)return value;
 for(const nested of Object.values(value)){const found=findUploadedImage(nested,name);if(found)return found;}
}
/**
 * Build the strictly typed read request for an already persisted image.
 * `session/attachment` reads `request.attachment`; passing only an id at the
 * request root is rejected by the native typert boundary before lookup.
 */
export function imageAttachmentReadRequest(sessionId,reference){
 if(typeof sessionId!=='string'||sessionId==='')throw new TypeError('attachment read requires a session id');
 if(!reference||typeof reference!=='object'||typeof reference.attachmentId!=='string'||!reference.attachmentId
  ||typeof reference.mediaType!=='string'||typeof reference.bytes!=='number'||typeof reference.width!=='number'||typeof reference.height!=='number'){
  throw new TypeError('attachment read requires a complete persisted image reference');
 }
 const attachment={
  attachmentId:reference.attachmentId,mediaType:reference.mediaType,bytes:reference.bytes,width:reference.width,height:reference.height,
  ...(typeof reference.name==='string'?{name:reference.name}:{}),
  ...(reference.originalDimensions?{originalDimensions:{width:reference.originalDimensions.width,height:reference.originalDimensions.height}}:{}),
 };
 return {request:{sessionId,attachment}};
}
/**
 * The official attachment RPC may collapse an invisible session or an attachment
 * outside the caller's session into the same opaque denial. Both prove that a
 * foreign reference was not served; do not require it to reveal which lookup failed.
 */
export function isAttachmentAccessDeniedErrorCode(code){
 return code==='session/attachment-invalid'||code==='session/not-found';
}
