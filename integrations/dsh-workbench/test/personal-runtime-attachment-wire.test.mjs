import test from 'node:test';
import assert from 'node:assert/strict';
import {imageAttachmentReadRequest,isAttachmentAccessDeniedErrorCode} from '../verification/personal-runtime/assertions.mjs';

test('persisted image readback uses the official nested attachment wire contract',()=>{
 const reference={attachmentId:'sha256:abc',mediaType:'image/webp',bytes:44,width:1,height:1,name:'private-a.png',originalDimensions:{width:2,height:2},kind:'image',extra:'ignored'};
 const request=imageAttachmentReadRequest('session-a',reference);
 assert.deepEqual(request,{request:{sessionId:'session-a',attachment:{
  attachmentId:'sha256:abc',mediaType:'image/webp',bytes:44,width:1,height:1,name:'private-a.png',originalDimensions:{width:2,height:2},
 }}});
 assert.equal('attachmentId' in request.request,false,'the image reference must not be flattened into an untyped request root');
 assert.notDeepEqual(request,{request:{sessionId:'session-a',attachmentId:'sha256:abc'}});
 assert.equal('attachment' in reference,false,'the helper must not nest the input or mutate it');
 assert.equal(reference.extra,'ignored');
 assert.equal(imageAttachmentReadRequest('session-b',{...reference,name:undefined}).request.attachment.name,undefined);
 assert.throws(()=>imageAttachmentReadRequest('session-a',{...reference,mediaType:undefined}),/complete persisted image reference/);
 assert.throws(()=>imageAttachmentReadRequest('',reference),/session id/);
});

test('attachment cross-owner denial accepts only the official opaque lookup errors',()=>{
 assert.equal(isAttachmentAccessDeniedErrorCode('session/attachment-invalid'),true);
 assert.equal(isAttachmentAccessDeniedErrorCode('session/not-found'),true);
 for(const code of [undefined,null,'','session/internal-error','permission-denied',false]){
  assert.equal(isAttachmentAccessDeniedErrorCode(code),false,'unexpected attachment errors must fail the acceptance assertion');
 }
});
