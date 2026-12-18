import test from 'node:test';
import assert from 'node:assert/strict';
import {loginOwner,waitForNativeWorkspace,isKnownOfficialShellDenial} from '../verification/personal-runtime/browser.mjs';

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
    if(kind==='conversation'){calls.push(['conversation',options.timeout]);return;}
    if(kind==='optional-button'||kind==='welcome'){const error=new Error('not shown in this fixture');error.name='TimeoutError';throw error;}
    throw new Error('unexpected waitFor '+kind+' '+String(arg));
   },
   async fill(value){calls.push(['fill',String(arg),value]);},
   async click(){calls.push(['click',String(arg)]);},
   async count(){assert.equal(kind,'testid');assert.equal(arg,'metaontoos-home');return 0;},
   async isVisible(){throw new Error('absent locator must not report visible');},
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
  locator(selector){assert.equal(selector,'[data-conversation-session]');return locator('conversation',selector);},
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
 assert.ok(calls.some(entry=>entry[0]==='click'&&entry[1]==='登录并进入工作台'));
 const names=calls.map(entry=>entry[0]);
 assert.ok(names.indexOf('session-probe')<names.indexOf('conversation'));
 assert.ok(names.indexOf('conversation')<names.indexOf('document-complete'));
});
