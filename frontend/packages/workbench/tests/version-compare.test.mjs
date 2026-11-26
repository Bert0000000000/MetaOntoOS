import test from 'node:test';
import assert from 'node:assert/strict';
import {compareModelVersions,describeRoles} from '../src/features/ontology/kernel/version-compare.ts';

/**
 * Pure tests for the read-only version diff. They pin the comparison contract directly, without
 * mounting the panel: identity by `id`, nested properties attributed to their owner, relation
 * roles compared as stable text, and added/removed owners still reporting their properties.
 */

const record=(definition,revision=1,status='published',digest='a'.repeat(64))=>({definition:structuredClone(definition),revision,status,digest});

const role=(id,objectTypeIds,min=1,max=1)=>({id,objectTypeIds,min,max});

const baseDefinition={
 modelId:'供应模型',
 version:'1',
 objectTypes:[
  {id:'产品',name:'产品',key:'product',description:'旧说明',properties:[
   {id:'名称',kind:'string',required:true,name:'名称'},
   {id:'停用属性',kind:'string',required:false,name:'停用属性'},
  ]},
  {id:'供应商',name:'供应商',properties:[]},
 ],
 relationTypes:[
  {id:'供货',name:'供货',from:'供应商',to:'产品',cardinality:'1:1',roles:[role('from',['供应商'],1,1),role('to',['产品'],1,1)],properties:[]},
  {id:'旧关系',name:'旧关系',from:'产品',to:'供应商',cardinality:'1:n',roles:[role('from',['产品'],1,1),role('to',['供应商'],0,1)],properties:[]},
 ],
};

const targetDefinition={
 modelId:'供应模型',
 version:'2',
 objectTypes:[
  {id:'产品',name:'产品',key:'product',description:'新说明',properties:[
   {id:'名称',kind:'string',required:false,name:'名称'},
   {id:'新增属性',kind:'number',required:true,name:'新增属性'},
  ]},
  {id:'仓库',name:'仓库',properties:[{id:'编码',kind:'string',required:true,name:'编码'}]},
 ],
 relationTypes:[
  {id:'供货',name:'供货',from:'供应商',to:'产品',cardinality:'1:n',roles:[role('from',['供应商'],1,1),role('to',['产品'],1,2)],properties:[]},
  {id:'新关系',name:'新关系',from:'产品',to:'仓库',cardinality:'n:n',roles:[role('from',['产品'],0,1),role('to',['仓库'],0,1)]},
 ],
};

const ids=changes=>changes.map(change=>change.id);
const fields=change=>change.fields.map(field=>field.field);

test('compares object types, nested properties and relations by id with explicit added/removed/modified rows',()=>{
 const diff=compareModelVersions(record(baseDefinition,1,'published','base-digest'),record(targetDefinition,2,'draft','target-digest'));
 assert.deepEqual(diff.base,{modelId:'供应模型',version:'1',digest:'base-digest',revision:1,status:'published'});
 assert.deepEqual(diff.target,{modelId:'供应模型',version:'2',digest:'target-digest',revision:2,status:'draft'});

 assert.deepEqual(ids(diff.objectTypes.added),['仓库']);
 assert.deepEqual(ids(diff.objectTypes.removed),['供应商']);
 assert.deepEqual(ids(diff.objectTypes.modified),['产品']);
 const product=diff.objectTypes.modified[0];
 assert.deepEqual(fields(product),['description']);
 assert.deepEqual(product.fields[0],{field:'description',before:'旧说明',after:'新说明'});
 assert.equal(product.propertyCount,2,'the modified row reports the target revision property count');

 assert.deepEqual(ids(diff.properties.added),['新增属性','编码']);
 assert.deepEqual(ids(diff.properties.removed),['停用属性']);
 assert.deepEqual(ids(diff.properties.modified),['名称']);
 const required=diff.properties.modified[0];
 assert.deepEqual({ownerKind:required.ownerKind,ownerId:required.ownerId,ownerName:required.ownerName},{ownerKind:'objectType',ownerId:'产品',ownerName:'产品'});
 assert.deepEqual(required.fields,[{field:'required',before:'true',after:'false'}]);
 assert.equal(diff.properties.added.find(change=>change.id==='编码').ownerId,'仓库','new properties are attributed to their added object type');
 assert.equal(diff.properties.removed[0].ownerId,'产品');

 assert.deepEqual(ids(diff.relations.added),['新关系']);
 assert.deepEqual(ids(diff.relations.removed),['旧关系']);
 assert.deepEqual(ids(diff.relations.modified),['供货']);
 assert.deepEqual(fields(diff.relations.modified[0]),['cardinality','roles'],'role changes surface as one synthetic roles field');
 assert.match(diff.relations.modified[0].fields.find(field=>field.field==='roles').after,/to: 产品，1\.\.2/);

 assert.deepEqual(diff.summary,{objectTypes:{added:1,removed:1,modified:1},properties:{added:2,removed:1,modified:1},relations:{added:1,removed:1,modified:1},total:10});
 assert.equal(diff.identical,false);
});

test('array order is never a change and absent optional fields match empty strings',()=>{
 const reordered=structuredClone(targetDefinition);
 reordered.objectTypes.reverse();
 for(const type of reordered.objectTypes)type.properties.reverse();
 reordered.relationTypes.reverse();
 for(const relation of reordered.relationTypes)relation.roles.reverse();
 const diff=compareModelVersions(record(targetDefinition,2,'published','same'),record(reordered,2,'published','same'));
 assert.equal(diff.identical,true);
 assert.deepEqual(diff.summary,{objectTypes:{added:0,removed:0,modified:0},properties:{added:0,removed:0,modified:0},relations:{added:0,removed:0,modified:0},total:0});
 assert.deepEqual([diff.objectTypes,diff.properties,diff.relations].map(changes=>[changes.added.length,changes.removed.length,changes.modified.length]),[[0,0,0],[0,0,0],[0,0,0]]);

 const withoutName={modelId:'空白本体',version:'1',objectTypes:[{id:'对象',properties:[{id:'属性',kind:'string',required:true}]}],relationTypes:[]};
 const withEmptyName=structuredClone(withoutName);
 withEmptyName.objectTypes[0].properties[0].name='';
 const normalized=compareModelVersions(record(withoutName),record(withEmptyName));
 assert.equal(normalized.identical,true,'undefined and empty-string optional text compare equal');
});

test('empty versions compare as equal typed cores instead of throwing',()=>{
 const empty={modelId:'空本体',version:'3',objectTypes:[],relationTypes:[]};
 const diff=compareModelVersions(record(empty,1,'published','empty'),record({...empty,version:'4'},1,'published','empty'));
 assert.equal(diff.identical,true);
 assert.equal(diff.summary.total,0);
 assert.deepEqual(diff.base.modelId,'空本体');
});

test('properties owned by relation types are compared and attributed to the relation',()=>{
 const withProperty=structuredClone(baseDefinition);
 withProperty.relationTypes[0].properties=[{id:'运输时长',kind:'number',required:true,name:'运输时长'}];
 const diff=compareModelVersions(record(baseDefinition),record(withProperty));
 assert.deepEqual(ids(diff.properties.added),['运输时长']);
 assert.deepEqual(diff.properties.added[0],{kind:'added',id:'运输时长',name:'运输时长',ownerKind:'relationType',ownerId:'供货',ownerName:'供货',fields:[]});
 assert.equal(diff.relations.modified.length,0,'a nested property change must not duplicate the relation row');
 assert.equal(diff.identical,false);
});

test('rejects versions of different ontologies',()=>{
 assert.throws(()=>compareModelVersions(record({...baseDefinition,modelId:'甲'}),record({...targetDefinition,modelId:'乙'})),/不同本体/);
});

test('describeRoles is sorted by role id and allowed object type so role order is not a diff',()=>{
 assert.equal(describeRoles([role('to',['仓库','产品'],0,2),role('from',['供应商'],1,1)]),'from: 供应商，1..1；to: 产品 | 仓库，0..2');
 assert.equal(describeRoles([{id:'to',objectTypeIds:['产品'],min:0,max:2,maxRelationsPerObject:3}]),'to: 产品，0..2，每对象上限 3');
 assert.equal(describeRoles([]),'');
});
