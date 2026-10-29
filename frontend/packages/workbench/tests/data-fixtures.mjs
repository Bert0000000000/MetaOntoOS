export const dataAsset = {
  id:'asset-one',datasetId:'dataset-one',kind:'table',sheet:'设备清单',name:'设备',description:'已保存的设备记录',
  sourceName:'设备台账.xlsx',rowCount:3,columnCount:3,status:'active',revision:0,
  createdAt:'2026-10-20T01:00:00Z',updatedAt:null,scope:'original',category:'设备与生产',owner:'林晓',favorite:false,
};
export const dataColumns = [
  {id:'column-two',column:2,name:'设备编码',types:{string:3}},
  {id:'column-five',column:5,name:'位置',types:{string:2,empty:1}},
];
export const dataDetail = {
  asset:dataAsset,columns:dataColumns,hiddenColumnCount:1,canEdit:false,
  sources:[{taskId:'task-one',fileId:'file-one',name:'设备台账.xlsx',entry:'upload',taskStatus:'completed',fileStatus:'completed',createdAt:'2026-10-20T01:00:00Z',originalAvailable:true}],
  omittedSources:0,consumers:[{objectId:'object-one',name:'设备对象',version:'1.0.0',bindingCount:1}],consumersRestricted:false,omittedConsumers:0,
  indexBuilds:[{status:'completed',count:1}],
};
export const editableDataDetail = {...dataDetail,asset:{...dataAsset,columnCount:2},hiddenColumnCount:0,canEdit:true};
export const dataCatalog = {items:[dataAsset],pagination:{page:1,pageSize:25,total:1,totalPages:1},summary:{datasets:1,assets:1,storedRows:3},categories:['设备与生产']};
export const dataRows = {assetId:'asset-one',columns:dataColumns,rows:[{row:7,values:['EQ-01','仓库']},{row:12,values:['EQ-02','']}],pagination:{page:1,pageSize:2,total:3,totalPages:2},scope:'original'};
export function deferredDataResult(){let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};}
