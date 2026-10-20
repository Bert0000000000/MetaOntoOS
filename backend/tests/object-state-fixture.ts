import {emptyModel} from '../src/ontology/domain.ts';
import type {OntologySnapshot} from '../../frontend/packages/workbench/src/contracts/ontology.ts';
export function stateFixture():OntologySnapshot {
 const model=emptyModel();
 model.working.objects=[{id:'orders',name:'订单',key:'orders',parentId:'',description:'',identifier:'订单身份说明',lifecycle:[],semanticRefs:[],properties:[
  {id:'id',name:'编号',key:'id',type:'string',origin:'source',required:true,description:''},
  {id:'amount',name:'金额',key:'amount',type:'number',origin:'source',required:true,description:''},
  {id:'payment',name:'付款',key:'payment',type:'string',origin:'source',required:true,description:''},
  {id:'review',name:'复核',key:'review',type:'string',origin:'platform',required:true,description:'',defaultRule:{kind:'literal',value:'未复核'}},
 ]}];
 model.working.identityRules=[{id:'identity',name:'订单身份',objectId:'orders',keys:['id'],runtime:{kind:'exact-tuple',version:1}}];
 model.sources=[{id:'source',name:'订单',status:'available',entities:[{id:'rows',fields:['id','amount','payment'],records:[
  {id:'001',amount:120000,payment:'未付款'},{id:'002',amount:80000,payment:'未付款'},{id:'003',amount:150000,payment:'已付款'},{id:'004',amount:100000,payment:'未付款'},{id:'005',amount:100001,payment:'未付款'},
 ]}]}];
 model.working.bindings=[{id:'binding',name:'订单绑定',objectId:'orders',sourceId:'source',sourceEntity:'rows',sourceKey:'id',mappings:['id','amount','payment'].map(id=>({propertyId:id,sourceField:id}))}];
 return {schemaVersion:1,source:'database',revision:0,updatedAt:new Date().toISOString(),model};
}
