import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {compileFunction} from 'node:vm';
import {bindingReadinessIssues} from '../src/features/application/application-builder.ts';

const require=createRequire(import.meta.url);
const build=createRequire(new URL('../../../../integrations/dsh-workbench/package.json',import.meta.url))('esbuild').buildSync;
function load(contents){
 const result=build({stdin:{contents,resolveDir:fileURLToPath(new URL('../src',import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,external:['react']});
 const module={exports:{}};compileFunction(result.outputFiles[0].text,['require','module','exports'])(require,module,module.exports);return module.exports;
}

test('application center direct-link errors distinguish unpublished, published-without-builder and retired apps',()=>{
 const {directLinkUnavailableMessage,appendUniqueApps}=load("export {directLinkUnavailableMessage,appendUniqueApps} from './features/application/ApplicationCenter.tsx';");
 const draft=directLinkUnavailableMessage('draft');
 const published=directLinkUnavailableMessage('published');
 const retired=directLinkUnavailableMessage('retired');
 assert.match(draft,/尚未发布/);
 assert.match(published,/已发布，但尚未保存可运行的应用定义/);
 assert.match(retired,/已退役/);
 assert.notEqual(published,draft);
 assert.notEqual(published,retired);
 const first={id:'a'},second={id:'b'},duplicate={id:'a'};
  assert.deepEqual(appendUniqueApps([first], [first,duplicate,second]).map(item=>item.id), ['a','b'], 'load-more appends new cards once and keeps existing order');
});

test('application center resumes retired apps only when an active run exists',async()=>{
 const {resolveRuntimeResume}=load("export {resolveRuntimeResume} from './features/application/ApplicationCenter.tsx';");
 const starts=[];
 const service={runStart:async input=>{starts.push(input);}};
 const base={id:'11111111-1111-4111-8111-111111111111',builder:{version:2}};
 assert.equal(await resolveRuntimeResume(service,{...base,status:'published'}),'runtime');
 assert.equal(starts.length,0,'published builder apps open directly without probing runStart');
 assert.equal(await resolveRuntimeResume(service,{...base,status:'published',builder:undefined}),'unavailable');
 assert.equal(await resolveRuntimeResume(service,{...base,status:'draft'}),'unavailable');
 const retired={...base,status:'retired'};
 assert.equal(await resolveRuntimeResume(service,retired),'runtime');
 assert.deepEqual(starts,[{appId:base.id}],'retired apps probe runStart to recover an existing active run');
 const retiredError=Object.assign(new Error('revoked'),{code:'APPLICATION_APP_RETIRED'});
 assert.equal(await resolveRuntimeResume({runStart:async()=>{throw retiredError;}},retired),'unavailable');
 await assert.rejects(()=>resolveRuntimeResume({runStart:async()=>{throw new Error('network down');}},retired),/network down/,'unexpected probe failures still surface to the caller');
});

test('authoring errors map contract codes from error.code and describe per-binding publish completeness',()=>{
 const {authoringErrorText}=load("export {authoringErrorText} from './features/application/ApplicationAuthoringPanel.tsx';");
 const builderError=Object.assign(new Error('request failed'),{code:'APPLICATION_APP_BUILDER_INVALID'});
 assert.match(authoringErrorText(builderError),/应用定义未通过校验/);
 const formError=Object.assign(new Error('request failed'),{code:'APPLICATION_APP_FORM_INVALID'});
 assert.match(authoringErrorText(formError),/应用表单未通过校验/);
 assert.equal(authoringErrorText(new Error('保留的服务端原因')),'保留的服务端原因');
 assert.match(authoringErrorText('plain'),/应用编排请求未完成/);
 const form={id:'form-1',bindingId:'binding-a'};
 const builder={version:2,bindings:[{id:'binding-a'},{id:'binding-b'}],pages:[{id:'page-a',bindingId:'binding-a'}],actions:[{id:'action-a',formId:'form-1'}],events:[],theme:'graphite'};
 assert.deepEqual(bindingReadinessIssues(builder,[form]),[{bindingId:'binding-b',missing:'pages'},{bindingId:'binding-b',missing:'actions'}]);
 const v1={version:1,pages:[],actions:[],events:[],theme:'graphite'};
 assert.deepEqual(bindingReadinessIssues(v1,[]),[{bindingId:'primary',missing:'pages'},{bindingId:'primary',missing:'actions'}]);
});
