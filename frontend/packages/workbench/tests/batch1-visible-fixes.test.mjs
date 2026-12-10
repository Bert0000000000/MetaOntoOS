import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {compileFunction} from 'node:vm';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {modelComponentDriver,dataText,dataButton} from './model-workspace-component-driver.mjs';

const appBuild=()=>{
 const require=createRequire(import.meta.url);
 const build=createRequire(new URL('../../../../integrations/dsh-workbench/package.json',import.meta.url))('esbuild').buildSync;
 const result=build({stdin:{contents:"export {remainingText,minuteText,beforeDisplay,identityValue,principalLabel,proposalSubject,ProposalDetail} from './features/application/AppPage.tsx';",resolveDir:fileURLToPath(new URL('../src',import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,external:['react']});
 const module={exports:{}};compileFunction(result.outputFiles[0].text,['require','module','exports'])(require,module,module.exports);
 return module.exports;
};

test('proposal cards use business time and never print a bare null before-value',()=>{
 const m=appBuild();
 assert.equal(m.minuteText('2026-12-02T06:05:53+08:00'),'2026/12/2 06:05');
 assert.equal(m.remainingText('2026-12-02T06:05:00+08:00',Date.parse('2026-12-02T04:05:00+08:00')),'剩余 2 小时');
 assert.equal(m.remainingText('2026-12-02T04:00:00+08:00',Date.parse('2026-12-02T04:05:00+08:00')),'已到期');
 assert.equal(m.identityValue('[["property-poc-inv-id","string","INV-0003"]]'),'INV-0003');
 assert.equal(m.principalLabel('demo-planner@metaontoos.demo'),'计划员');
 assert.deepEqual(m.beforeDisplay({},'available'),{text:'—',missing:true});
 assert.deepEqual(m.beforeDisplay({available:22},'available'),{text:'22',missing:false});
 const proposal={id:'11111111-1111-4111-8111-111111111111',status:'pending',revision:0,digest:'a'.repeat(64),request:{objectId:'object-poc-inventory',version:'1.0',actionId:'adjust',flowId:'flow',filters:[],parameters:{},idempotencyKey:'key'},proposer:{accountId:'account',principalId:'demo-planner',invocation:'human'},createdAt:'2026-12-02T04:00:00+08:00',expiresAt:'2099-01-01T00:00:00+08:00',amount:'0',targets:[{businessIdentityKey:'[["property-poc-inv-id","string","INV-0003"]]',canonicalRowId:'row',revision:0,before:{},after:{available:25},relevant:{},definitionFingerprint:'a'.repeat(64),identitySchemaFingerprint:'b'.repeat(64),platformSchemaFingerprint:'c'.repeat(64)}],pins:{definition:'a'.repeat(64),sources:'b'.repeat(64),provider:'platform-property-update@1',policy:'c'.repeat(64),policyId:'policy',policyVersion:2},confirmation:null,result:null};
 const view={proposal,audit:[],eligibility:{canConfirm:true,canExecute:false,code:'HUMAN_CONFIRMATION_REQUIRED',confirmGroupId:'demo-operations'}};
 const html=renderToStaticMarkup(React.createElement(m.ProposalDetail,{definitions:{fields:{'property-poc-inv-id':'库存编号',available:'可用库存'},preconditions:[]},state:{id:proposal.id,view,busy:false,unknown:false,error:null},onConfirm(){},onExecute(){},onRefresh(){}}));
 assert.match(html,/对比字段：可用库存/);
 assert.match(html,/库存编号：INV-0003/);
 assert.match(html,/未读取/);
 assert.match(html,/计划员/);
 assert.match(html,/剩余 \d+ 天/);
 assert.equal(html.includes('>null<'),false,'a missing before-value must not render as the literal null');
});

test('the data tab renders one heading when the preview component owns it',()=>{
 const driver=modelComponentDriver();
 const model={working:{objects:[{id:'material',name:'物料',key:'material',parentId:'',description:'',lifecycle:[],properties:[],semanticRefs:[]}],relations:[],actions:[],flows:[],bindings:[],rules:[],identityRules:[],valueRules:[],measures:[]},semantics:{items:[]},releases:[]};
 const props={model,revision:1,selectedId:'material',tab:'data',query:'',readonly:false,busy:false,draftCount:0,onSelect(){},onTab(){},onQuery(){},onCreate(){},onOpenInbox(){},onBeginObject(){},onBeginProperty(){},onRequestDelete(){},onCreateRecord(){},onEditRecord(){},onDeleteRecord(){},onOpenReleases(){},dataPreview:React.createElement('div',null,'预览组件')};
 const view=driver.mount(driver.ObjectDirectoryPage,props);
 // The tab label and the object header action both contain 数据摘要; a third
 // copy meant the outer heading and the preview header both rendered.
 assert.equal((dataText(view.tree).match(/数据摘要/g)||[]).length,2);
 view.unmount();
 const placeholder=driver.mount(driver.ObjectDirectoryPage,{...props,dataPreview:undefined});
 assert.equal((dataText(placeholder.tree).match(/数据摘要/g)||[]).length,3,'tab label, object action and the not-connected placeholder heading');
 placeholder.unmount();
});

test('a read-only identity sees no upload/new entry on the ontology landing',async()=>{
 const driver=modelComponentDriver();
 const directory={items:[],nextCursor:null,pagination:{page:1,pageSize:20,total:0,totalPages:0},dataRevision:'r1'};
 const service={models:async()=>directory,activeModel:async()=>null};
  const base={service,identityKey:'viewer-test',session:undefined,initialPage:'本体目录',initialTab:'overview'};
 const readOnly=driver.mount(driver.OntologyModelWorkspace,{...base,canWrite:false});
 await readOnly.flush();
 const readOnlyText=dataText(readOnly.tree);
 assert.match(readOnlyText,/只读身份/);
 assert.equal(dataButton(readOnly.tree,'上传文档识别'),null);
  assert.equal(dataButton(readOnly.tree,'新建 / 编辑本体'),null);
 readOnly.unmount();
 const writable=driver.mount(driver.OntologyModelWorkspace,base);
 await writable.flush();
 assert.ok(dataButton(writable.tree,'上传文档识别'));
  assert.ok(dataButton(writable.tree,'新建 / 编辑本体'));
 assert.equal(dataText(writable.tree).includes('只读身份'),false);
 writable.unmount();
});

test('instance headlines prefer a business code over the technical uuid',()=>{
 const require=createRequire(import.meta.url);
 const build=createRequire(new URL('../../../../integrations/dsh-workbench/package.json',import.meta.url))('esbuild').buildSync;
 const result=build({stdin:{contents:"export {recordTitle,fieldLabel} from './features/data/OntologyObjectDataPreview.tsx';",resolveDir:fileURLToPath(new URL('../src',import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,external:['react']});
 const module={exports:{}};compileFunction(result.outputFiles[0].text,['require','module','exports'])(require,module,module.exports);
 assert.equal(module.exports.recordTitle({'property-poc-material-code':'MAT-3004','property-poc-material-name':'精密行星减速机'},'demo-material-092378518b1e'),'MAT-3004');
 assert.equal(module.exports.recordTitle({'property-poc-material-name':'精密行星减速机'},'demo-material-092378518b1e'),'精密行星减速机');
 assert.equal(module.exports.recordTitle({},'demo-material-092378518b1e'),'demo-material-092378518b1e');
 assert.equal(module.exports.fieldLabel('property-poc-material-code'),'编码');
 assert.equal(module.exports.fieldLabel('property-poc-material-safety-stock'),'安全库存');
 assert.equal(module.exports.fieldLabel('unknown-field'),'unknown-field');
});
