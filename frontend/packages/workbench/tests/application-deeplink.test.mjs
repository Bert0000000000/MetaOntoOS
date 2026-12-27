import test from 'node:test';
import assert from 'node:assert/strict';
import {copyRuntimeDeepLink,removeRuntimeDeepLink,runtimeAppIdFromSearch,runtimeDeepLink} from '../src/contracts/application-link.mjs';

const appId='6e9c1a4e-4f8d-4a4d-8b7d-67c2fd8e3a11';
const workbench='http://127.0.0.1:3103/workbench?panel=metaontoos-center-DATA&object=orders#model';

test('runtime links accept only a well-formed application id from the URL',()=>{
 assert.equal(runtimeAppIdFromSearch(`?app=${appId}`),appId);
 assert.equal(runtimeAppIdFromSearch(`?panel=metaontoos-center-DATA&app=${appId}`),appId);
 assert.equal(runtimeAppIdFromSearch('?app=../../shared-policies'),null);
 assert.equal(runtimeAppIdFromSearch('?app=6e9c1a4e'),null);
 assert.equal(runtimeAppIdFromSearch(''),null);
});

test('a copied runtime link selects the application center and keeps the app independent of session storage',()=>{
 const link=runtimeDeepLink(workbench,appId);
 assert.equal(link,`http://127.0.0.1:3103/workbench?panel=metaontoos-center-APP&app=${appId}`);
 assert.equal(runtimeAppIdFromSearch(new URL(link).search),appId);
 assert.throws(()=>runtimeDeepLink(workbench,'bad-id'),/APPLICATION_LINK_INVALID_APP_ID/);
});

test('leaving direct mode removes only the runtime marker and preserves unrelated query and hash',()=>{
 assert.equal(removeRuntimeDeepLink(`http://127.0.0.1:3103/workbench?panel=metaontoos-center-APP&app=${appId}&tab=notes#keep`),'/workbench?tab=notes#keep');
 assert.equal(removeRuntimeDeepLink(`http://127.0.0.1:3103/workbench?panel=metaontoos-center-DATA&app=${appId}#model`),'/workbench?panel=metaontoos-center-DATA#model');
});

test('copy uses the clipboard when available and falls back without claiming success on failure',async()=>{
 const copied=[];
 const link=await copyRuntimeDeepLink(workbench,appId,{writeText:async text=>{copied.push(text);}});
 assert.deepEqual(copied,[runtimeDeepLink(workbench,appId)]);
 assert.equal(link,copied[0]);
 let fallbackText='';
 const fallbackLink=await copyRuntimeDeepLink(workbench,appId,undefined,async text=>{fallbackText=text;return true;});
 assert.equal(fallbackText,fallbackLink);
 await assert.rejects(copyRuntimeDeepLink(workbench,appId,{writeText:async()=>{throw Error('denied');}},async()=>false),/denied/);
 await assert.rejects(copyRuntimeDeepLink(workbench,appId,undefined,async()=>false),/CLIPBOARD_UNAVAILABLE/);
});
