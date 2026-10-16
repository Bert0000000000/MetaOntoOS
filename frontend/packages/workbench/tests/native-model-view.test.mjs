import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {compileFunction} from 'node:vm';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
const require=createRequire(import.meta.url),integrationRequire=createRequire(new URL('../../../../integrations/dsh-workbench/package.json',import.meta.url));
const {buildSync}=integrationRequire('esbuild');
function load(exports){
 const bundle=buildSync({stdin:{contents:exports,resolveDir:fileURLToPath(new URL('../src',import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,external:['react']});
 const compiled={exports:{}};compileFunction(bundle.outputFiles[0].text,['require','module','exports'])(require,compiled,compiled.exports);return compiled.exports;
}
const app=load(`export {AiPage} from './features/ai/AiPage.tsx';export {NativeModelCatalogView} from './features/ai/NativeModelCatalog.tsx';export {methodEditStore} from './features/ai/edit-session.ts';export {WorkbenchUIProvider} from './ui/WorkbenchUI.tsx';`);
const ui={Button:({variant,size,icon,...props})=>React.createElement('button',props),Input:props=>React.createElement('input',props),Modal:({children,footer})=>React.createElement('div',null,children,footer)};
const render=element=>renderToStaticMarkup(React.createElement(app.WorkbenchUIProvider,{value:ui},element));
test('reopening Models never exposes retained duplicate-registration controls and explains original settings',()=>{
 const service={};app.methodEditStore.set(service,{resource:null,kind:'model',edit:{key:'old',name:'legacy'}});
 const html=render(React.createElement(app.AiPage,{service,nativeModels:{load:async()=>({groups:[],default:null})}}));
 assert.ok(html.includes('原生设置菜单'));assert.ok(html.includes('数字员工与团队'));assert.ok(html.includes('未开放'));
 for(const control of ['新建模型','共享凭据引用','外部 API 与内部推理配置','保存模型','发起真实检查'])assert.equal(html.includes(control),false,control);
});
test('native model view renders matching default and stable provider/model references without employee saves',()=>{
 const {NativeModelCatalogView}=app;
 const catalog={groups:[{id:'personal-provider',name:'个人提供方',models:[{id:'model-a',name:'模型 A'}]}],default:{provider:'personal-provider',model:'model-a'}};
 const html=render(React.createElement(NativeModelCatalogView,{catalog,loading:false,error:'',onRefresh(){}}));
 for(const value of ['个人提供方','模型 A','personal-provider','model-a','默认模型','刷新目录','有效凭据'])assert.ok(html.includes(value),value);
 for(const control of ['保存','新建模型','API Key','endpoint','credentialRef'])assert.equal(html.includes(control),false,control);
 const empty=render(React.createElement(NativeModelCatalogView,{catalog:{groups:[],default:null},loading:false,error:'',onRefresh(){}}));assert.ok(empty.includes('暂无可路由模型'));
});
