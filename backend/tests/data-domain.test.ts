import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assetIdentity,decodeAssetIdentity,catalogQuery,rowsQuery,dataQuery,assetUpdate,visibleColumns,projectRows,dataPermission,searchText,escapeLike} from '../src/data/domain.ts';
import {initialSharedState,normalizeSharedState,applySharedCommand} from '../src/shared/domain.ts';
import {includesLegacyData} from '../src/data/legacy-access.ts';
const dataset='a'.repeat(64);
test('asset identity retains exact Unicode sheets and rejects alternate or malformed encodings',()=>{
 const id=assetIdentity(dataset,'table','物料 / 甲');
 assert.deepEqual(decodeAssetIdentity(id),{datasetId:dataset,kind:'table',sheet:'物料 / 甲'});
 assert.deepEqual(decodeAssetIdentity(dataset+'.d'),{datasetId:dataset,kind:'document',sheet:''});
 for(const invalid of [dataset+'.t.',dataset+'.t.5rWp==','../'+id,id+'=',dataset+'.t._w',dataset+'.d.extra'])assert.throws(()=>decodeAssetIdentity(invalid));
});
test('catalog and row query reject unbounded, duplicate, foreign-scope and ambiguous inputs',()=>{
 assert.deepEqual(catalogQuery({}),{page:1,pageSize:25,search:'',kind:undefined,status:undefined,category:undefined,favorite:undefined,history:'current',recent:undefined,mine:undefined});
 assert.deepEqual(catalogQuery({category:'设备与生产',favorite:true,history:'all'}),{page:1,pageSize:25,search:'',kind:undefined,status:undefined,category:'设备与生产',favorite:true,history:'all',recent:undefined,mine:undefined});
 assert.deepEqual(catalogQuery({recent:'true',mine:false}),{page:1,pageSize:25,search:'',kind:undefined,status:undefined,category:undefined,favorite:undefined,history:'current',recent:true,mine:false});
 assert.throws(()=>catalogQuery({history:'old'}));assert.throws(()=>catalogQuery({category:'x'.repeat(61)}));
 for(const query of [{page:0},{page:'1e2'},{page:['1','2']},{pageSize:51},{workspaceId:'other'},{kind:'database'},{search:'a'.repeat(201)}])assert.throws(()=>catalogQuery(query));
 assert.deepEqual(rowsQuery({page:'2',pageSize:'50'}),{page:2,pageSize:50,search:''});
 assert.deepEqual(rowsQuery({search:'  A25  '}),{page:1,pageSize:20,search:'A25'});
 assert.equal(searchText(undefined),'');
 for(const query of [{pageSize:101},{page:-1},{sort:'secret'},{page:'01'},{search:'a'.repeat(201)},{search:'bad\u0001'}])assert.throws(()=>rowsQuery(query));
 assert.equal(escapeLike('50%_off\\'),'50\\%\\_off\\\\');
 assert.deepEqual(dataQuery({}),{filters:[],sort:undefined,aggregate:undefined,page:1,pageSize:20});
 assert.deepEqual(dataQuery({filters:[{columnId:'column-1',op:'contains',value:'A'}],sort:{columnId:'column-2',direction:'desc'},aggregate:{kind:'sum',columnId:'column-2'},page:2,pageSize:50}),{filters:[{columnId:'column-1',op:'contains',value:'A'}],sort:{columnId:'column-2',direction:'desc'},aggregate:{kind:'sum',columnId:'column-2'},page:2,pageSize:50});
 assert.deepEqual(dataQuery({filters:[{columnId:'column-1',op:'notEmpty'}]}).filters,[{columnId:'column-1',op:'notEmpty'}]);
 for(const query of [{filters:{}},{filters:[{columnId:'c',op:'like',value:'x'}]},{filters:[{columnId:'c',op:'gt',value:'abc'}]},{filters:[{columnId:'c',op:'eq'}]},{sort:{columnId:'c',direction:'up'}},{aggregate:{kind:'sum'}},{aggregate:{kind:'median',columnId:'c'}},{pageSize:101},{extra:true}])assert.throws(()=>dataQuery(query));
});
test('hidden fields and a nonfirst source column never shift row values or leak column statistics',()=>{
 const table:{columns:{column:number;name:string;types:Record<string,number>}[]}={columns:[{column:3,name:'物料',types:{text:2}},{column:4,name:'成本',types:{number:2}},{column:5,name:'库存',types:{number:2}}]};
 const columns=visibleColumns(table,['成本']);
 assert.deepEqual(columns.map(c=>c.name),['物料','库存']);
 assert.deepEqual(projectRows([{row:12,values:['ignored','ignored','A001','999','0']}],columns),[{row:12,values:['A001','0']}]);
 assert.deepEqual(visibleColumns(table,['column-3','成本','库存']),[]);
});
test('viewer mask removes the source header token as well as the property id',()=>{
 const table:{columns:{column:number;name:string;types:Record<string,number>}[]}={columns:[
  {column:1,name:'物料编码',types:{text:2}},
  {column:2,name:'安全库存量',types:{number:2}},
  {column:3,name:'物料名称',types:{text:2}},
 ]};
 assert.deepEqual(visibleColumns(table,['安全库存量']).map(column=>column.name),['物料编码','物料名称']);
 assert.deepEqual(visibleColumns(table,['property-poc-material-safety-stock']).map(column=>column.name),['物料编码','安全库存量','物料名称']);
});
test('asset settings validate CAS and reject attempts to change data identity',()=>{
 assert.deepEqual(assetUpdate({revision:0,name:' 采购订单 ',description:'说明',status:'active'}),{revision:0,name:'采购订单',description:'说明',status:'active',category:''});
 assert.deepEqual(assetUpdate({revision:0,name:'物料',description:'',status:'active',category:' 设备 '}),{revision:0,name:'物料',description:'',status:'active',category:'设备'});
 for(const value of [{revision:0,name:'',description:'',status:'active'},{revision:-1,name:'物料',description:'',status:'active'},{revision:0,name:'物料',description:'',status:'active',datasetId:'other'},{revision:0,name:'物料',description:'',status:'active',category:'x'.repeat(61)}])assert.throws(()=>assetUpdate(value));
});
test('large original buffers and arrays are recognized without overflowing the DTO guard',()=>{
 assert.equal(includesLegacyData([{fileId:'source',name:'large.xlsx',bytes:Buffer.alloc(250000)}]),true);
 assert.equal(includesLegacyData(Array.from({length:150000},()=>0)),false);
 assert.equal(includesLegacyData({model:{sources:[{entities:[{records:[{成本:'999'}]}]}]}}),true);
 assert.equal(includesLegacyData({model:{working:{objects:[{name:'设备'}]}}}),false);
});
test('data authorization is protected, does not auto-grant users, and honors own/deny and field restrictions',()=>{
 let state=initialSharedState('owner');
 const legacy={...state,resources:state.resources.filter(r=>r.id!=='data')};
 assert.ok(normalizeSharedState(legacy).resources.some(r=>r.id==='data'&&r.centre==='DATA'));
 assert.equal(legacy.resources.some(r=>r.id==='data'),false);
 const scope={operatorId:'owner'};
 assert.equal(dataPermission(state,scope).scope,'all');
 assert.throws(()=>applySharedCommand(state,'owner',{revision:state.revision,action:'resource-save',payload:{id:'data',name:'伪造',centre:'AI',kind:'configuration'}}));
 state.members.push({id:'reader',name:'读取者',kind:'human',email:'',status:'active',roleIds:['reader'],delegateId:''});
 assert.throws(()=>dataPermission(state,{...scope,principalId:'reader'}));
 state.roles.push({id:'reader',name:'读取',status:'active',builtin:false,version:1,draft:{grants:[]},effective:{grants:[{resourceId:'data',actions:['read'],effect:'allow',recordScope:'all',hiddenFields:['成本']}]}});
 assert.deepEqual(dataPermission(state,{...scope,principalId:'reader'}).hiddenFields,['成本']);
 assert.throws(()=>dataPermission(state,{...scope,principalId:'reader'},'write'));
 state.roles.at(-1)!.effective!.grants[0]!.recordScope='own';
 assert.throws(()=>dataPermission(state,{...scope,principalId:'reader'}));
 state.roles.at(-1)!.effective!.grants[0]!.recordScope='all';
 state.roles.at(-1)!.effective!.grants.push({resourceId:'data',actions:['read'],effect:'deny',recordScope:'all',hiddenFields:[]});
 assert.throws(()=>dataPermission(state,{...scope,principalId:'reader'}));
});
