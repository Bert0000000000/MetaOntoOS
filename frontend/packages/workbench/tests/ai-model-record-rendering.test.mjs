import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {compileFunction} from 'node:vm';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
const require=createRequire(import.meta.url),integrationRequire=createRequire(new URL('../../../../integrations/dsh-workbench/package.json',import.meta.url));
const bundle=integrationRequire('esbuild').buildSync({stdin:{contents:`export * from './features/ai/ModelCheckPanel.tsx';`,resolveDir:fileURLToPath(new URL('../src',import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,external:['react']});
const compiled={exports:{}};compileFunction(bundle.outputFiles[0].text,['require','module','exports'])(require,compiled,compiled.exports);
test('readers can inspect all actual attempt configurations, safe diagnostics, measured latency and unknown usage',()=>{
 const Record=compiled.exports.ModelCallRecord;assert.equal(typeof Record,'function');
 const config={modelId:'primary-model',protocol:'openai-completions',credentialRef:'primary-ref'},snapshot={resourceId:'primary-resource',selection:{kind:'version',version:3,revision:7},config};
 const first={number:1,snapshot,credentialVersion:2,startedAt:'2026-10-16T00:00:00.000Z',finishedAt:'2026-10-16T00:00:00.123Z',state:'failed',errorCode:'PROVIDER_UNAVAILABLE',requestId:'safe-rejected-id',usage:null};
 const second={...first,number:2,snapshot:{resourceId:'backup-resource',selection:{kind:'version',version:9,revision:12},config:{modelId:'backup-model',protocol:'openai-responses',credentialRef:'backup-ref'}},credentialVersion:4,state:'succeeded',errorCode:null,requestId:'safe-success-id',usage:{inputTokens:17,outputTokens:5}};
 const call={id:'safe-call-id',createdAt:first.startedAt,finishedAt:second.finishedAt,resourceId:'primary-resource',snapshot,status:'succeeded',errorCode:null,output:'actual output',attempts:[first,second]};
 const html=renderToStaticMarkup(React.createElement(Record,{call}));
 for(const value of ['primary-resource','backup-resource','primary-model','backup-model','openai-completions','openai-responses','primary-ref','backup-ref','safe-rejected-id','safe-success-id','PROVIDER_UNAVAILABLE','123 ms','用量未知','输入 17','输出 5','凭据版本 2','凭据版本 4','发布版本 3 · 调用时资源修订 7','发布版本 9 · 调用时资源修订 12','safe-call-id','actual output'])assert.ok(html.includes(value),value);
 assert.equal((html.match(/data-testid="ai-model-attempt-/g)||[]).length,2);assert.equal(html.includes('<button'),false,'record inspection needs no write controls');
 const legacy=renderToStaticMarkup(React.createElement(Record,{call:{...call,attempts:[{number:1,snapshot,state:'unknown',errorCode:'WORKER_INTERRUPTED_UNKNOWN'}]}}));
 assert.ok(legacy.includes('耗时未知'));assert.ok(legacy.includes('凭据版本未知'));assert.equal(legacy.includes('0 ms'),false);
});
test('calling an old published version after saving a new draft labels CAS revision as call-time resource revision',()=>{
 const Record=compiled.exports.ModelCallRecord,old={resourceId:'model',selection:{kind:'version',version:1,revision:2},config:{modelId:'published-original',protocol:'openai-completions',credentialRef:'ref'}},call={id:'call-old-published',createdAt:'2026-10-16T00:00:00Z',finishedAt:null,resourceId:'model',snapshot:old,status:'running',errorCode:null,output:null,attempts:[{number:1,snapshot:old,state:'running',errorCode:null}]};
 const html=renderToStaticMarkup(React.createElement(Record,{call}));assert.ok(html.includes('发布版本 1 · 调用时资源修订 2'));assert.equal(html.includes('发布版本 1 · 保存修订 2'),false);assert.ok(html.includes('published-original'));
});
