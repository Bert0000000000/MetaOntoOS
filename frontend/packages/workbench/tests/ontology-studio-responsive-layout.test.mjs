import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import React from 'react';
import {modelComponentDriver,dataText} from './model-workspace-component-driver.mjs';

/**
 * Regression coverage for the 1280/1366-wide formal studio layout:
 *  - property contracts keep their action column reachable and stop breaking identifiers/names mid-word;
 *  - all nine tabs stay visible and clickable by wrapping instead of clipping;
 *  - overview stat copy and its add-object action never truncate or wrap into an unreadable stub;
 *  - action cards share the available row width instead of leaving half the panel empty at 1600.
 */
const driver=modelComponentDriver();
const {PropertyContractPanel}=driver;
const css=readFileSync(new URL('../src/features/ontology/kernel/ontology-lifecycle-studio.css',import.meta.url),'utf8');
const rule=(selector)=>{
 const start=css.indexOf(`${selector}{`);
 assert.ok(start>=0,`stylesheet must define ${selector}`);
 return css.slice(start, css.indexOf('}',start)+1);
};
const collect=(tree,predicate,out=[])=>{
 if(Array.isArray(tree)){for(const item of tree)collect(item,predicate,out);return out;}
 if(!React.isValidElement(tree))return out;
 if(predicate(tree))out.push(tree);
 collect(tree.props.children,predicate,out);collect(tree.props.footer,predicate,out);
 return out;
};

test('responsive layout rules wrap the nine tabs, widen action cards and keep overview copy readable',()=>{
 const tabs=rule('.ols-tabs');
 assert.match(tabs,/flex-wrap:wrap/);
 assert.match(tabs,/overflow-x:visible/);
 assert.doesNotMatch(tabs,/overflow-x:auto/,'tabs must not hide their tail behind a silent horizontal scroll');
 assert.match(rule('.ols-tabs button'),/white-space:nowrap/);
 assert.match(rule('.ols-action-grid'),/repeat\(auto-fit,minmax\(300px,1fr\)\)/);
 assert.match(css,/@media \(max-width:1560px\)\{\s*\.ols-demo-stats\{grid-template-columns:repeat\(4,minmax\(0,1fr\)\)\}/,'1280/1366 overview uses four readable stat columns');
 const statCopy=rule('.ols-demo-stat-copy small');
 assert.match(statCopy,/white-space:normal/);
 assert.doesNotMatch(statCopy,/text-overflow:ellipsis|overflow:hidden/,'stat subtext must never be silently truncated');
 const addMember=rule('.ols-demo-members>header .ols-link');
 assert.match(addMember,/flex:none/);
 assert.match(addMember,/white-space:nowrap/);
});

test('property tables use a wide scrollable contract with a pinned action column',()=>{
 assert.match(rule('.ols-table-scroll .ols-property-table'),/min-width:900px/);
 assert.match(rule('.ols-property-table td:first-child,.ols-property-table th:first-child'),/min-width:112px;white-space:nowrap/);
 assert.match(rule('.ols-property-table td:nth-child(2),.ols-property-table th:nth-child(2)'),/min-width:148px/);
 assert.match(rule('.ols-property-table td code'),/white-space:nowrap/,'keys must stay whole instead of breaking character-by-character');
 const actions=rule('.ols-property-table .ols-row-actions-head,.ols-property-table td.ols-row-actions');
 assert.match(actions,/position:sticky;right:0/);
 assert.match(actions,/min-width:92px/);
 assert.match(rule('.ols-property-table .ols-row-actions-head'),/z-index:2;background:var\(--ols-soft\)/);
});

for(const [scopeLabel,scope] of [['对象','object'],['接口','interface']]){
 test(`${scopeLabel} property contract renders an addressable pinned action column only when editable`,()=>{
  const properties=[
   {id:'p-1',name:'设备编号',key:'equipmentId',type:'string',required:true,primaryKey:true,origin:'source',description:'唯一编号'},
   {id:'p-2',name:'点检周期（天）',key:'inspectionCycleDays',type:'number',required:false,origin:'source',description:'两次点检间隔天数'},
   {id:'p-3',name:'状态',key:'status',type:'enum',required:true,origin:'source',enumValues:['运行中','待机'],description:''},
   {id:'p-4',name:'所属产线',key:'productionLineId',type:'reference',required:false,origin:'source',targetObjectId:'ot-line',description:''},
  ];
  const removed=[];
  const base={scopeLabel,properties,objects:[{id:'ot-line',name:'产线',key:'line',properties:[]}],allowPrimaryKey:scope==='object',addLabel:'＋ 添加属性',addData:'add-property',onAdd:()=>undefined,onUpdate:()=>undefined,onRemove:id=>removed.push(id)};
  const editable=driver.mount(PropertyContractPanel,{...base,editable:true});
  try{
   const table=collect(editable.tree,el=>el.type==='table'&&String(el.props.className).includes('ols-property-table'));
   assert.equal(table.length,1);
   const headers=collect(table[0],el=>el.type==='th');
   assert.equal(headers.length,8);
   const actionHeader=headers.find(el=>dataText(el)==='操作');
   assert.equal(actionHeader?.props.className,'ols-row-actions-head');
   const rows=collect(table[0],el=>el.type==='tr'&&el.props['data-ols']==='property-row');
   assert.equal(rows.length,4);
   for(const row of rows){
    const actions=collect(row,el=>el.type==='td'&&el.props.className==='ols-row-actions');
    assert.equal(actions.length,1);
    assert.equal(collect(actions[0],el=>el.type==='button'&&dataText(el)==='编辑').length,1);
    const remove=collect(actions[0],el=>el.type==='button'&&dataText(el)==='移除')[0];
    assert.ok(remove);
    remove.props.onClick();
   }
   assert.deepEqual(removed,['p-1','p-2','p-3','p-4']);
   assert.ok(collect(editable.tree,el=>el.props.className==='ols-table-scroll').length===1,'wide contract is wrapped in a horizontal scroll container');
  }finally{editable.unmount();}
  const readonly=driver.mount(PropertyContractPanel,{...base,editable:false});
  try{
   assert.equal(collect(readonly.tree,el=>el.props.className==='ols-row-actions-head').length,0,'readonly tables never pin a non-existent action column');
   assert.equal(collect(readonly.tree,el=>el.type==='th').length,7);
   assert.equal(collect(readonly.tree,el=>el.type==='td'&&el.props.className==='ols-row-actions').length,0);
  }finally{readonly.unmount();}
 });
}
