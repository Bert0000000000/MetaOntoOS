import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {compileFunction} from 'node:vm';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
const require=createRequire(import.meta.url),integrationRequire=createRequire(new URL('../../../../integrations/dsh-workbench/package.json',import.meta.url));
const {buildSync}=integrationRequire('esbuild');
const bundle=buildSync({stdin:{contents:`export {ModelEditor} from './features/ai/ModelEditor.tsx';export {ModelDetail} from './features/ai/ModelDetail.tsx';export {WorkbenchUIProvider} from './ui/WorkbenchUI.tsx';`,resolveDir:fileURLToPath(new URL('../src',import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,external:['react']});
const compiled={exports:{}};compileFunction(bundle.outputFiles[0].text,['require','module','exports'])(require,compiled,compiled.exports);
const {ModelEditor,ModelDetail,WorkbenchUIProvider}=compiled.exports;
const ui={Button:({variant,size,icon,...props})=>React.createElement('button',props),Input:props=>React.createElement('input',props),Modal:({children,footer})=>React.createElement('div',null,children,footer)};
const render=element=>renderToStaticMarkup(React.createElement(WorkbenchUIProvider,{value:ui},element));
const legacy={description:'旧登记',mode:'external',protocol:'openai-completions',modelId:'deepseek-flash',endpoint:'https://api.deepseek.com',credentialRef:'provider',capabilities:['text']};
const configured={...legacy,contextLimit:8192,maxOutputTokens:1024,parameters:{temperature:0.3},taskTypes:['analysis','extraction']};
test('model editor exposes bounded execution policy and detail offers an explicit saved snapshot check',()=>{
 const edit=render(React.createElement(ModelEditor,{resource:null,service:{},onSaved(){},onClose(){},onDirty(){},onEdit(){}}));
 for(const label of ['超时（毫秒）','重试次数','启用固定版本备用','备用模型资源 ID','备用发布版本'])assert.ok(edit.includes(label),label);
 const detail=render(React.createElement(ModelDetail,{resource:{id:'test',key:'model',kind:'model',name:'模型',revision:2,status:'active',publishedVersion:1,updatedAt:'2026-10-15T00:00:00Z',draft:configured},service:{},catalog:{canWrite:true},loading:false,commandBusy:false,heading:{current:null},onEdit(){},onSaved(){},onBusy(){}}));
 for(const label of ['ai-model-check-panel','已保存草稿','指定发布版本','发起真实检查','尚未检查'])assert.ok(detail.includes(label),label);
});
test('model detail renders actual declared constraints and keeps legacy execution unconfigured',()=>{
 const props={resource:{id:'test',key:'model',kind:'model',name:'模型',revision:0,status:'active',publishedVersion:null,updatedAt:'2026-10-15T00:00:00Z',draft:configured},service:{},catalog:null,loading:false,commandBusy:false,heading:{current:null},onEdit(){},onSaved(){},onBusy(){}};
 const html=render(React.createElement(ModelDetail,props));
 for(const value of ['8192','1024','0.3','分析','信息提取','声明'])assert.ok(html.includes(value));
 const old=render(React.createElement(ModelDetail,{...props,resource:{...props.resource,draft:legacy}}));assert.ok(old.includes('尚未配置执行参数'));assert.equal(old.includes('8192'),false);
});
test('model editor exposes bounded budgets, optional temperature and nonempty task choices with labelled defaults',()=>{
 const html=render(React.createElement(ModelEditor,{resource:null,service:{},onSaved(){},onClose(){},onDirty(){},onEdit(){}}));
 for(const value of ['上下文上限（Token）','最大输出（Token）','Temperature（可选）','平台默认预算','并非提供方实测容量','对话','分析','信息提取','内容生成'])assert.ok(html.includes(value));
 assert.match(html,/type="number"[^>]*min="256"[^>]*max="2000000"/);assert.match(html,/type="number"[^>]*min="1"[^>]*max="8192"/);
});
test('shared model parsing preserves legacy publication shape and accepts or rejects whole constraints atomically',async()=>{
 const {parseModelConfig}=await import('../src/contracts/model-config.ts');
 assert.deepEqual(parseModelConfig(legacy),legacy);assert.deepEqual(parseModelConfig(configured),configured);
 assert.equal(parseModelConfig({...legacy,contextLimit:8192}),null);assert.equal(parseModelConfig({...configured,parameters:{temperature:0.3,top_p:1}}),null);
 const parsed=parseModelConfig(configured);parsed.parameters.temperature=1;parsed.taskTypes.push('generation');assert.equal(configured.parameters.temperature,0.3);assert.deepEqual(configured.taskTypes,['analysis','extraction']);
});
test('model parameter policy normalizes official DeepSeek hosts and tolerates unfinished editor URLs',async()=>{
 const {parseModelConfig,modelParameterIssue}=await import('../src/contracts/model-config.ts');
 for(const endpoint of ['https://api.deepseek.com','https://API.DeepSeek.COM/v1','HTTPS://api.deepseek.com/v1','https://api.deepseek.com./v1']){const parsed=parseModelConfig({...configured,endpoint});assert.ok(parsed);assert.match(modelParameterIssue(parsed),/清空/);}
 assert.equal(modelParameterIssue({...configured,endpoint:''}),null);assert.equal(modelParameterIssue({...configured,endpoint:'https://'}),null);
 assert.equal(modelParameterIssue({...configured,endpoint:'https://api.deepseek.com.evil.test'}),null);
 assert.equal(modelParameterIssue({...configured,protocol:'openai-responses'}),null);
 assert.equal(modelParameterIssue({...configured,parameters:{}}),null);
});
test('model editor explicitly proposes editable platform budgets for legacy drafts without rewriting their snapshots',async()=>{
 const {newModelEdit,modelEditFromResource,modelEditInput}=await import('../src/features/ai/model-editor-model.ts');
 const edit=modelEditFromResource({key:'legacy',name:'旧模型',revision:4,draft:legacy});
 assert.equal(edit.contextLimit,8192);assert.equal(edit.maxOutputTokens,1024);assert.deepEqual(edit.parameters,{});assert.deepEqual(edit.taskTypes,['conversation']);assert.deepEqual(legacy.capabilities,['text']);assert.equal(Object.hasOwn(legacy,'contextLimit'),false);
 const input=modelEditInput({...edit,parameters:{temperature:0},taskTypes:['generation']});assert.equal(input.revision,4);assert.equal(input.config.parameters.temperature,0);assert.deepEqual(input.config.taskTypes,['generation']);
 const empty=newModelEdit();assert.deepEqual(empty.parameters,{});assert.throws(()=>modelEditInput({...edit,maxOutputTokens:8193}));assert.throws(()=>modelEditInput({...edit,taskTypes:[]}));
});
test('model HTTP readback retains complete constraints and does not invent parameters on old versions',async()=>{
 const {createHttpAiService}=await import('../src/services/http-ai-service.ts');const id='78c6791a-8436-45ca-8043-3f177a34af20',at='2026-10-15T00:00:00Z';
 const record={id,key:'model',kind:'model',name:'模型',revision:3,status:'active',publishedVersion:2,draft:configured,createdAt:at,updatedAt:at,createdBy:'person',updatedBy:'person'};
 const service=createHttpAiService({fetch:async url=>Response.json(url.endsWith('/versions')?{versions:[legacy,configured].map((config,index)=>({resourceId:id,version:index+1,kind:'model',config,name:'模型',at,actorId:'person'})),nextCursor:null}:record)});
 assert.deepEqual((await service.get(id)).draft,configured);const versions=await service.versions(id);assert.deepEqual(versions.versions[0].config,legacy);assert.deepEqual(versions.versions[1].config,configured);
 await assert.rejects(createHttpAiService({fetch:async()=>Response.json({...record,draft:{...configured,contextLimit:1}})}).get(id),/响应/);
});
