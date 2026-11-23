import test from 'node:test';
import assert from 'node:assert/strict';
import {installConnectionCompatibility} from '../src/connection-compat.mjs';

/** Build a host-like context with lazily resolved services and event capture. */
function host({connection,webServer,listeners=[]}={}){
  const services={connection,webServer:webServer??{port:3103}};
  return {
    get:name=>services[name],
    emit(target,event,...args){
      const entries=args[1];
      for(const listener of listeners)if(listener.wantsEntries)entries.push(...listener.entries);
      return entries;
    }
  };
}

test('request rejection reads the 0.2.3 admission result',()=>{
  const connection={admit:request=>request.authorized?{peer:{}}:{rejection:401}};
  installConnectionCompatibility(host({connection}));
  assert.equal(connection.requestRejection({authorized:true}),undefined);
  assert.equal(connection.requestRejection({}),401);
});

test('request rejection reports 503 when the connection cannot adjudicate',()=>{
  const connection={};
  installConnectionCompatibility(host({connection}));
  assert.equal(connection.requestRejection({}),503);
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
