import test from 'node:test';
import assert from 'node:assert/strict';
import {installConnectionCompatibility} from '../src/connection-compat.mjs';

/** Build a host-like context with lazily resolved services and event capture. */
function host({connection,webServer,admission,listeners=[]}={}){
  const services={connection,webServer:webServer??{port:3103}};
  return {
    get:name=>services[name],
    bail(target,event,...args){
      assert.equal(target,services.webServer);
      return event==='webserver/authorize'?admission?.(...args):undefined;
    },
    emit(target,event,...args){
      const entries=args[1];
      for(const listener of listeners)if(listener.wantsEntries)entries.push(...listener.entries);
      return entries;
    }
  };
}

test('request rejection asks official admission listeners and admits a returned peer',()=>{
  const request={headers:{cookie:'dsh_session=admitted',host:'127.0.0.1:3103'},method:'GET',url:'/metaontoos-platform/ontology-api/recognition/tasks'};
  let admitted,policy,eventTarget,eventName;
  const webServer={port:3103,authorize(){throw new Error('must bypass the account-aware public wrapper');}};
  const connection={};
  installConnectionCompatibility(host({connection,webServer,admission(actual,requested){
    admitted=actual;policy=requested;
    return {kind:'allow',peer:{id:'owner'}};
  }}));
  assert.equal(connection.requestRejection(request),undefined);
  assert.equal(policy,'required');
  assert.equal(admitted.method,'GET');
  assert.equal(admitted.headers,request.headers);
  assert.ok(admitted.url instanceof URL);
  assert.equal(admitted.url.pathname,request.url);
});

test('request rejection preserves web server denial for preview business gateways',()=>{
  for(const status of [401,403,503]){
    const connection={};
    installConnectionCompatibility(host({connection,admission(){return {kind:'deny',status};}}));
    assert.equal(connection.requestRejection({}),status,'official carrier deny status must survive the shim');
  }
  const connection={};
  installConnectionCompatibility(host({connection,admission(){return {kind:'allow'};}}));
  assert.equal(connection.requestRejection({}),503,'allow without an admitted peer is not proof of admission');
});

test('request rejection fails closed when official admission throws or is malformed',()=>{
  for(const admission of [()=>{throw new Error('carrier unavailable');},()=>undefined,()=>({}),()=>({kind:'deny',status:418})]){
    const connection={};
    installConnectionCompatibility(host({connection,admission}));
    assert.equal(connection.requestRejection({}),503);
  }
  const invalid={headers:{},method:'GET',url:'http://[::1'};
  const connection={};
  installConnectionCompatibility(host({connection,admission(){return {kind:'allow',peer:{}};}}));
  assert.equal(connection.requestRejection(invalid),503);
});

test('request rejection reports 503 when the connection cannot adjudicate',()=>{
  const connection={};
  installConnectionCompatibility(host({connection}));
  assert.equal(connection.requestRejection({}),503);
});

test('account-mode delegated gateways keep their own application session checks',()=>{
  const connection={};
  let called=false;
  const webServer={port:3103,accountGuarded:true,accountGate:{accountMode:true},authorize(){called=true;return {kind:'allow'};}};
  installConnectionCompatibility(host({connection,webServer,admission(){called=true;return {kind:'deny',status:401};}}));
  assert.equal(connection.requestRejection({headers:{cookie:'metaontoos_session=owned'},method:'GET',url:'/metaontoos-platform/ontology-api/recognition/tasks'}),undefined);
  assert.equal(called,false);
  const preview={};
  installConnectionCompatibility(host({connection:preview,webServer:{port:3103,accountGuarded:true,accountGate:{accountMode:false}},admission(){return {kind:'deny',status:401};}}));
  assert.equal(preview.requestRejection({url:'/metaontoos-platform/ontology-api/recognition/tasks'}),401);
});

test('existing official helpers are left untouched',()=>{
  const requestRejection=()=>418,authenticatedUrl=()=>'kept';
  const connection={requestRejection,authenticatedUrl};
  installConnectionCompatibility(host({connection}));
  assert.equal(connection.requestRejection,requestRejection);
  assert.equal(connection.authenticatedUrl,authenticatedUrl);
});

test('authenticated URL returns the contributed entry carrying admission',()=>{
  const connection={};
  installConnectionCompatibility(host({connection,listeners:[{wantsEntries:true,entries:[{label:'dsh web',url:'http://127.0.0.1:3103/?token=abc',open:true}]}]}));
  assert.equal(connection.authenticatedUrl('http://127.0.0.1:3103/'),'http://127.0.0.1:3103/?token=abc');
});

test('authenticated URL falls back to the plain base URL without contributors',()=>{
  const connection={};
  installConnectionCompatibility(host({connection}));
  assert.equal(connection.authenticatedUrl('http://127.0.0.1:3103/'),'http://127.0.0.1:3103/');
});

test('a context without a connection service is tolerated',()=>{
  assert.doesNotThrow(()=>installConnectionCompatibility({get:()=>undefined}));
});
