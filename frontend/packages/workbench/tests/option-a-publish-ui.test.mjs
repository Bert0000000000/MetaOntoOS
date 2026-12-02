import test from 'node:test';
import assert from 'node:assert/strict';
import {dataComponentDriver,dataButton,dataText} from './data-component-driver.mjs';
import {modelComponentDriver} from './model-workspace-component-driver.mjs';
import {semanticComponentDriver} from './semantic-component-driver.mjs';
import {dataAsset,dataCatalog,dataDetail,dataRows} from './data-fixtures.mjs';

const dataDriver=dataComponentDriver();
const dataService=()=>({list:async()=>dataCatalog,get:async()=>dataDetail,rows:async()=>dataRows,save:async()=>dataDetail});

test('read-only data center hides the upload and mapping write entries but keeps the read-only catalog',async()=>{
 const page=dataDriver.mount(dataDriver.DataPage,{service:dataService(),recognition:{},registrationContext:{},onOpenMapping:()=>{},readOnly:true});await page.flush();
 assert.equal(dataButton(page.tree,'上传与登记'),null,'viewer must not see the registration entry');
 assert.equal(dataButton(page.tree,'关联业务对象'),null,'viewer must not see the mapping write entry');
 assert.equal(dataButton(page.tree,'刷新目录')!==null,true,'read-only catalog stays usable');
 page.unmount();
 const writable=dataDriver.mount(dataDriver.DataPage,{service:dataService(),recognition:{},registrationContext:{},onOpenMapping:()=>{}});await writable.flush();
 assert.ok(dataButton(writable.tree,'上传与登记'),'writable identity keeps the registration entry');
 writable.unmount();
});

test('the data center navigation hides 添加数据 for a read-only identity',async()=>{
 const driver=semanticComponentDriver();
 const base={service:dataService(),integration:{}};
 const readOnly=driver.mount(driver.DataCenterPage,{...base,readOnly:true});await readOnly.flush();
 assert.equal(dataButton(readOnly.tree,'添加数据'),null);
 assert.ok(dataButton(readOnly.tree,'数据目录'),'read-only navigation remains available');
 readOnly.unmount();
 const writable=driver.mount(driver.DataCenterPage,base);await writable.flush();
 assert.ok(dataButton(writable.tree,'添加数据'));
 writable.unmount();
});

test('release-page issue codes use the shared 中文（CODE） presentation',()=>{
 const driver=modelComponentDriver();
 const model={schemaVersion:2,working:{objects:[],relations:[],actions:[],flows:[],bindings:[],rules:[],identityRules:[],valueRules:[],measures:[]},semantics:{items:[]},releases:[]};
 const session={snapshot:{editor:{key:{modelId:'供应模型',version:'1'},definition:{modelId:'供应模型',version:'1',objectTypes:[],relationTypes:[]}}},readVersion:async()=>null};
 const view=driver.mount(driver.ReleasesPage,{session,model,directory:undefined,directoryBusy:false,check:{valid:false,revision:3,issues:[{code:'EMPTY_MODEL'}]},busy:false,identityLocked:true,history:'',onHistory(){},onReadHistory(){},copyVersion:'',onCopyVersionChange(){},onCopyVersion(){},onOpenDirectory(){},onPageDirectory(){},onRefreshDirectory(){}});
 const text=dataText(view.tree);
 assert.match(text,/至少需要一个对象类型。/);
 assert.match(text,/EMPTY_MODEL/);
 assert.equal(text.includes('>EMPTY_MODEL<'),false,'the raw code must not be the only label');
 view.unmount();
});
