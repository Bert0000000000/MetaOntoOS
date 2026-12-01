import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {compileFunction} from 'node:vm';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {semanticComponentDriver,dataText} from './semantic-component-driver.mjs';

const appBuild=()=>{
 const require=createRequire(import.meta.url);
 const build=createRequire(new URL('../../../../integrations/dsh-workbench/package.json',import.meta.url))('esbuild').buildSync;
 const result=build({stdin:{contents:"export {CapabilityNotice,capabilityGuidance} from './features/application/AppPage.tsx';",resolveDir:fileURLToPath(new URL('../src',import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,external:['react']});
 const module={exports:{}};compileFunction(result.outputFiles[0].text,['require','module','exports'])(require,module,module.exports);
 return module.exports;
};

test('a 403 application-list notice keeps the technical code behind details',()=>{
 const m=appBuild();
 const guidance=m.capabilityGuidance({status:'unavailable',code:'APPLICATION_WRITE_FORBIDDEN'});
 const collapsed=renderToStaticMarkup(React.createElement(m.CapabilityNotice,{guidance,detail:'当前身份没有查看应用中心的权限。',collapseCode:true}));
 assert.match(collapsed,/<details[^>]*class="moo-app-capability-code"/);
 assert.match(collapsed,/APPLICATION_WRITE_FORBIDDEN/);
 assert.match(collapsed,/当前身份没有查看应用中心的权限/);
 const visible=renderToStaticMarkup(React.createElement(m.CapabilityNotice,{guidance,detail:'detail'}));
 assert.equal(/<details[^>]*class="moo-app-capability-code"/.test(visible),false,'other failures keep the code visible for diagnosis');
});

test('the business-object page opens a business object first and maps headers to business names',async()=>{
 const driver=semanticComponentDriver();
 const model={modelId:'demo-ontology',version:'1.0',digest:'a'.repeat(64)};
 const typeIds=['object-poc-bom','object-poc-purchase-order-line','object-poc-purchase-order','object-poc-warehouse','object-poc-supplier','object-poc-inventory','object-poc-material'];
 const catalog={engine:'neo4j',dataRevision:'1',authorizationRevision:'auth',models:[{model,active:true,workspaceActive:true,objectTypes:typeIds.map(id=>({id,propertyCount:3})),relationTypes:[]}]};
 const page={items:[{objectId:'demo-material-1',typeId:'object-poc-material',model,revision:1,values:{'property-poc-material-code':'MAT-1','property-poc-material-name':'物料一','property-poc-material-type':'原材料'}}],model,dataRevision:'1',authorizationRevision:'auth',pagination:{page:1,pageSize:20,total:1,totalPages:1}};
 const calls=[];
 const service={status:async()=>({engine:'neo4j',state:'ready'}),catalog:async()=>catalog,objects:async query=>{calls.push(query);return page;}};
 const view=driver.mount(driver.SemanticDataExplorer,{service});await view.flush();
 assert.equal(calls.at(-1).typeId,'object-poc-material','the first screen prefers 物料 over BOM');
 const text=dataText(view.tree);
 for(const label of ['物料','编码','名称','类型'])assert.match(text,new RegExp(label));
 assert.equal(text.includes('property-poc-'),false,'no raw property id on the first screen');
 view.unmount();
});

test('preferred type and friendly type names do not depend on catalog order',async()=>{
 const require=createRequire(import.meta.url);
 const build=createRequire(new URL('../../../../integrations/dsh-workbench/package.json',import.meta.url))('esbuild').buildSync;
 const result=build({stdin:{contents:"export {preferredObjectType,friendlyTypeName} from './features/data/SemanticDataExplorer.tsx';",resolveDir:fileURLToPath(new URL('../src',import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,external:['react']});
 const module={exports:{}};compileFunction(result.outputFiles[0].text,['require','module','exports'])(require,module,module.exports);
 assert.equal(module.exports.preferredObjectType(['object-poc-bom','object-poc-inventory','object-poc-material']),'object-poc-material');
 assert.equal(module.exports.preferredObjectType(['object-poc-bom']),undefined);
 assert.equal(module.exports.friendlyTypeName('object-poc-material'),'物料');
 assert.equal(module.exports.friendlyTypeName('object-poc-purchase-order-line'),'采购订单明细');
});
