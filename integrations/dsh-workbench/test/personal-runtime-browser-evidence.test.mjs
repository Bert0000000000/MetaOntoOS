import test from 'node:test';
import assert from 'node:assert/strict';
import {loginOwner,waitForNativeWorkspace,isKnownOfficialShellDenial,nativeChat} from '../verification/personal-runtime/browser.mjs';

test('only the official shell remoteConnection loginUrl probe is classified as known 403 noise',()=>{
 const probe={path:'/api/remoteConnection/loginUrl',method:'POST',status:403};
 assert.equal(isKnownOfficialShellDenial(probe),true);
 for(const other of [
  {...probe,status:401},
  {...probe,status:400},
  {...probe,status:404},
  {...probe,status:500},
  {...probe,method:'GET'},
  {...probe,path:'/api/remoteConnection/status'},
  {...probe,path:'/api/remoteConnection/loginUrl/extra'},
  {...probe,path:'/api/session/create'},
  {},
 ])assert.equal(isKnownOfficialShellDenial(other),false,JSON.stringify(other));
});

test('native workspace readiness uses explicit session and document barriers instead of networkidle',async()=>{
 const calls=[];
 const page={
  locator(selector){assert.equal(selector,'[data-conversation-session]');return {async waitFor(options){calls.push(['session',options.timeout]);}};},
  async waitForFunction(fn,arg,options){assert.equal(arg,null);assert.equal(options.timeout,4321);assert.match(String(fn),/document\.readyState\s*===\s*['"]complete['"]/);calls.push(['document-complete',options.timeout]);},
  async waitForLoadState(){throw new Error('networkidle must not gate native workspace readiness');},
 };
 await waitForNativeWorkspace(page,{timeout:4321});
 assert.deepEqual(calls,[['session',4321],['document-complete',4321]]);
});

test('loginOwner verifies the owner session and waits for mounted native UI without networkidle',async()=>{
 const calls=[],origin='https://acceptance.test';
 function locator(kind,arg){
  return {
   first(){return this;},
   async waitFor(options={}){
    if(kind==='testid'&&arg==='platform-home'){calls.push(['platform-home']);return;}
    if(kind==='account'){calls.push(['account-home']);return;}
    if(kind==='conversation'){calls.push(['conversation',options.timeout]);return;}
    if(kind==='optional-button'||kind==='welcome'){const error=new Error('not shown in this fixture');error.name='TimeoutError';throw error;}
    throw new Error('unexpected waitFor '+kind+' '+String(arg));
   },
   async fill(value){calls.push(['fill',String(arg),value]);},
   async click(){calls.push(['click',kind,String(arg)]);},
   async count(){assert.equal(kind,'testid');assert.equal(arg,'metaontoos-home');return 0;},
   // The grouped sidebar has no platform-home row, so the home is not visible yet, the
   // center-frame breadcrumb is absent, and only the sidebar account row is visible.
   async isVisible(){if(kind==='account')return true;if(kind==='testid'&&(arg==='platform-home'||arg==='metaontoos-home'))return false;throw new Error('locator must not report visible '+kind+' '+String(arg));},
  };
 }
 const page={
  async goto(url){assert.equal(url,origin+'/login');calls.push(['goto','/login']);},
  getByLabel(name,options){assert.equal(options?.exact,true);assert.ok(['工作邮箱','密码'].includes(name));return locator('field',name);},
  getByRole(role,options){
   assert.equal(role,'button');
   if(typeof options.name==='string'){assert.equal(options.name,'登录并进入工作台');assert.equal(options.exact,true);return locator('login-button',options.name);}
   return locator('optional-button',String(options.name));
  },
  getByText(text,options){assert.equal(text,'开始使用');assert.equal(options?.exact,true);return locator('welcome',text);},
  getByTestId(id){return locator('testid',id);},
  locator(selector){
   if(selector==='[data-conversation-session]')return locator('conversation',selector);
   assert.equal(selector,'[aria-label="返回平台首页与账户"]');
   return locator('account',selector);
  },
  async waitForURL(predicate,options){
   assert.equal(options.waitUntil,'domcontentloaded');assert.equal(options.timeout,100000);
   assert.equal(predicate(new URL(origin+'/workbench')),true);assert.equal(predicate(new URL(origin+'/login')),false);
   calls.push(['waitForURL','/workbench']);
  },
  async waitForFunction(fn,arg,options){assert.equal(arg,null);assert.equal(options.timeout,30000);assert.match(String(fn),/document\.readyState\s*===\s*['"]complete['"]/);calls.push(['document-complete',options.timeout]);},
  async waitForLoadState(...args){throw new Error('loginOwner must not call waitForLoadState: '+args.join(' '));},
  request:{
   async get(url,options){
    assert.equal(url,origin+'/metaontoos-platform/auth/session');assert.equal(options.headers.Origin,origin);
    calls.push(['session-probe']);return {status(){return 200;},async json(){return {user:{id:'acct-a'}};}};
   },
  },
 };
 await loginOwner(page,origin,{accountId:'acct-a',email:'a@example.test'},'correct horse');
 assert.deepEqual(calls.filter(entry=>entry[0]==='fill'),[['fill','工作邮箱','a@example.test'],['fill','密码','correct horse']]);
  assert.ok(calls.some(entry=>entry[0]==='click'&&entry[1]==='login-button'));
  const names=calls.map(entry=>entry[0]);
  assert.ok(names.indexOf('account-home')<names.indexOf('platform-home'),'home opens through the visible account row, not a duplicate sidebar row');
  assert.ok(names.indexOf('platform-home')<names.indexOf('conversation'),'home is ready before the native session barrier');
  assert.ok(names.indexOf('session-probe')<names.indexOf('conversation'));
  assert.ok(names.indexOf('conversation')<names.indexOf('document-complete'));
});

test('native image chat waits for the official upload-ready state before pressing Enter',async()=>{
 const pageMock=overrides=>({...overrides});
 let uploading=false,ready=false,draft='',enteredBeforeReady=0,sentRequest=null;
 let settleUpload;
 const uploadResponse=new Promise(resolve=>{settleUpload=resolve;});
 let settleSent;
 const sentRequestPromise=new Promise(resolve=>{settleSent=resolve;});
 const owner={id:'a',accountId:'acct-a',channels:[{model:'controlled-model-a-primary',answer:'CONTROLLED_NATIVE_ANSWER_A_PRIMARY'}]};
 const channel=owner.channels[0],attachment={name:'private-a.png',mimeType:'image/png',buffer:Buffer.from([1,2,3])};
 const marker='NATIVE_ACCEPTANCE:regression';
 const preview=pageMock({waitFor:async options=>{if(!uploading&&!ready)throw new Error('preview is not mounted');if(options?.state==='hidden')throw new Error('preview cannot become hidden');}});
 const busy=pageMock();
 busy.waitFor=async options=>{
  assert.equal(options?.state,'detached');
  const deadline=Date.now()+500;
  while(uploading){if(Date.now()>deadline)throw new Error('upload stayed busy');await new Promise(resolve=>setTimeout(resolve,2));}
 };
 preview.and=other=>{assert.equal(other,busy);return busy;};
 const file=pageMock();
 file.setInputFiles=async()=>{
  uploading=true;
  // Mirror the official rail: the preview is mounted while upload is still
  // busy, then the HTTP response settles before React clears aria-busy.
  setTimeout(()=>settleUpload({status:()=>200,json:async()=>({ok:true,value:{receiptId:'r1',image:{attachmentId:'sha256:abc',mediaType:'image/webp',bytes:44,width:1,height:1,name:attachment.name}}})}),10);
  setTimeout(()=>{uploading=false;ready=true;},45);
 };
 const composer=pageMock();
 composer.fill=async value=>{draft=value;};
 composer.press=async key=>{
  assert.equal(key,'Enter');assert.equal(draft,marker+' Return the controlled acceptance answer for my selected channel.');
  if(uploading){enteredBeforeReady++;return;}
  assert.equal(ready,true);
  const request={sessionId:'session-a',requestId:'request-a',content:draft};
  const sent={postDataJSON:()=>({payload:{args:{request}}})};
  sentRequest=sent;settleSent(sent);
 };
 const trigger=pageMock({click:async()=>{}});
 const menuItem=pageMock({click:async()=>{}});
 const rootModel=pageMock({waitFor:async()=>{},count:async()=>0,or:()=>pageMock({first:()=>rootModel})});
 rootModel.first=()=>rootModel;
 const modelMenu=pageMock({waitFor:async()=>{}});
 const role=(name,options)=>{
  if(name instanceof RegExp){
   if(name.test('继续'))return pageMock({first(){return this;},waitFor:async()=>{throw new Error('setup absent');}});
   if(name.test('请选择模型'))return trigger;
   if(name.test('模型'))return rootModel;
  }
  if(name==='选择模型，当前 '+channel.model)return pageMock({waitFor:async()=>{}});
  if(name==='移除图片 '+attachment.name)return pageMock({waitFor:async()=>{assert.equal(uploading||ready,true);}});
  if(name===attachment.name&&options?.exact===true)return preview;
  throw new Error('unexpected button '+String(name));
 };
 const page={
  getByRole(roleName,options){
   if(roleName==='button')return role(options?.name,options);
   if(roleName==='menuitem')return rootModel;
   if(roleName==='menu')return modelMenu;
   if(roleName==='menuitemradio')return menuItem;
   throw new Error('unexpected role '+roleName);
  },
  getByText(text,options){
   if(text==='开始使用'&&options?.exact===true)return {waitFor:async()=>{throw new Error('welcome absent');}};
   assert.equal(options?.exact,false);
   const answer=pageMock({waitFor:async()=>{assert.ok(sentRequest,'answer cannot appear before the composer sends');}});
   answer.first=()=>answer;
   return answer;
  },
  locator(selector){
   if(selector==='[aria-busy="true"]')return busy;
   if(selector==='input[type="file"]')return Object.assign(file,{first:()=>file});
   if(selector.startsWith('[contenteditable="true"]'))return Object.assign(composer,{first:()=>composer,filter(){return composer;}});
   throw new Error('unexpected selector '+selector);
  },
  waitForResponse(predicate){
   const url=new URL('https://acceptance.test/api/session/uploadFileBinary?sessionId=session-a');
   assert.equal(predicate({url:()=>url.href,request:()=>({method:()=>'POST'})}),true);
   return uploadResponse;
  },
  waitForRequest(predicate){
   const check=request=>{const value=request.postDataJSON();return predicate({url:()=> 'https://acceptance.test/api/session/prompt',method:()=> 'POST',postDataJSON:()=>value});};
   const pending=sentRequestPromise.then(request=>{assert.equal(check(request),true);return request;});
   return pending;
  },
 };
 menuItem.filter=()=>menuItem;
 let timer;
 try{
  const result=await Promise.race([
   nativeChat(page,owner,{channel,newSession:false,marker,attachment}),
   new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('composer never sent after upload completed')),1000);}),
  ]);
  assert.equal(result.marker,marker);assert.equal(result.sessionId,'session-a');assert.equal(result.requestId,'request-a');
  assert.equal(enteredBeforeReady,0,'Enter must not be pressed while the official upload state is busy');
 }finally{clearTimeout(timer);}
});
