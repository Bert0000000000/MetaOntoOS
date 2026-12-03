import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assertObjectQueryVisible,maskObjectQueryResult,projectionHiddenFields} from '../src/data/object-query-mask.ts';

const hidden=['property-poc-material-safety-stock'];
const page={
 filters:[{propertyId:'property-poc-material-code'}],
 fields:[{id:'property-poc-material-code'},{id:'property-poc-material-safety-stock'}],
 rows:[{values:{'property-poc-material-code':'MAT-1001','property-poc-material-safety-stock':'500'},rawValues:{'property-poc-material-code':'MAT-1001','property-poc-material-safety-stock':'500'},missingFields:['property-poc-material-safety-stock']}],
 sums:{'property-poc-material-safety-stock':'500'},
 aggregates:{'sum:property-poc-material-safety-stock':'500','count:property-poc-material-code':'24'},
};

test('hidden fields are removed from columns, values, aggregates and provenance',()=>{
 const masked=maskObjectQueryResult(structuredClone(page),hidden);
 assert.deepEqual(masked.fields.map(field=>field.id),['property-poc-material-code']);
 assert.deepEqual(masked.rows[0].values,{'property-poc-material-code':'MAT-1001'});
 assert.deepEqual(masked.rows[0].rawValues,{'property-poc-material-code':'MAT-1001'});
 assert.deepEqual(masked.rows[0].missingFields,[]);
 assert.deepEqual(masked.sums,{});
 assert.deepEqual(masked.aggregates,{'count:property-poc-material-code':'24'});
 assert.deepEqual(masked.hiddenFields,['property-poc-material-safety-stock']);
});

test('admin (no hidden fields) receives an explicit empty mask signal',()=>{
 const masked=maskObjectQueryResult(structuredClone(page),[]);
 assert.deepEqual(masked.hiddenFields,[]);
 assert.equal(masked.fields.length,2);
});

test('viewer receives the authoritative hidden-field signal and never the value',()=>{
 const masked=maskObjectQueryResult(structuredClone(page),hidden);
 assert.deepEqual(masked.hiddenFields,['property-poc-material-safety-stock']);
 assert.equal(Object.hasOwn(masked.rows[0].values,'property-poc-material-safety-stock'),false);
 assert.equal(Object.hasOwn(masked.rows[0].rawValues,'property-poc-material-safety-stock'),false);
});

test('no hidden fields means the same page plus an empty mask signal',()=>{
 const original=structuredClone(page);
 assert.deepEqual(maskObjectQueryResult(structuredClone(page),[]),{...original,hiddenFields:[]});
});

test('filters and aggregates on hidden fields are refused instead of evaluated',()=>{
 assert.throws(()=>assertObjectQueryVisible({filters:[{propertyId:'property-poc-material-safety-stock'}]},hidden),{code:'QUERY_FIELD_FORBIDDEN',status:403});
 assert.throws(()=>assertObjectQueryVisible({aggregates:[{propertyId:'property-poc-material-safety-stock'}]},hidden),{code:'QUERY_FIELD_FORBIDDEN',status:403});
 assert.doesNotThrow(()=>assertObjectQueryVisible({filters:[{propertyId:'property-poc-material-code'}]},hidden));
 assert.doesNotThrow(()=>assertObjectQueryVisible({filters:[{propertyId:'property-poc-material-safety-stock'}]},[]));
});

test('authorization tokens normalize to the projection field ids and exact field difference',()=>{
 const fields=[
  {id:'property-poc-material-code',name:'物料编码'},
  {id:'property-poc-material-safety-stock',name:'安全库存量'},
 ];
 assert.deepEqual(projectionHiddenFields(fields,['property-poc-material-safety-stock','安全库存量']),['property-poc-material-safety-stock']);
 assert.deepEqual(projectionHiddenFields(fields,['安全库存量']),['property-poc-material-safety-stock']);
 assert.deepEqual(projectionHiddenFields(fields,[]),[]);
 assert.deepEqual(projectionHiddenFields(fields,['property-poc-material-safety-stock','安全库存量','unknown-column']),['property-poc-material-safety-stock']);
 const masked=maskObjectQueryResult({...structuredClone(page),fields,rows:[]},projectionHiddenFields(fields,['property-poc-material-safety-stock','安全库存量']));
 assert.deepEqual(masked.hiddenFields,['property-poc-material-safety-stock']);
 assert.deepEqual(fields.map(field=>field.id).filter(id=>!masked.fields.some(field=>field.id===id)),masked.hiddenFields);
 assert.deepEqual(masked.rows,[]);
});

test('empty result pages keep an explicit viewer/admin mask signal',()=>{
 const fields=[
  {id:'property-poc-material-code',name:'物料编码'},
  {id:'property-poc-material-safety-stock',name:'安全库存量'},
 ];
 const empty={fields,rows:[],sums:{},aggregates:{}};
 const viewer=maskObjectQueryResult(structuredClone(empty),projectionHiddenFields(fields,['property-poc-material-safety-stock','安全库存量']));
 assert.deepEqual(viewer.hiddenFields,['property-poc-material-safety-stock']);
 assert.deepEqual(viewer.fields.map(field=>field.id),['property-poc-material-code']);
 const admin=maskObjectQueryResult(structuredClone(empty),projectionHiddenFields(fields,[]));
 assert.deepEqual(admin.hiddenFields,[]);
 assert.deepEqual(admin.fields.map(field=>field.id),['property-poc-material-code','property-poc-material-safety-stock']);
});

test('a name-only authorization mask maps through the definition and projected field union',()=>{
 const definitionFields=[{id:'property-poc-material-safety-stock'}]; // no name
 const projectedFields=[{id:'property-poc-material-safety-stock',name:'安全库存量'}];
 const rawHidden=['安全库存量'];
 const hiddenIds=projectionHiddenFields([...definitionFields,...projectedFields],rawHidden);
 assert.deepEqual(hiddenIds,['property-poc-material-safety-stock']);
 const masked=maskObjectQueryResult({...structuredClone(page),fields:projectedFields},hiddenIds,rawHidden);
 assert.deepEqual(masked.hiddenFields,['property-poc-material-safety-stock']);
 assert.equal(Object.hasOwn(masked.rows[0].values,'property-poc-material-safety-stock'),false);
 assert.equal(Object.hasOwn(masked.rows[0].rawValues,'property-poc-material-safety-stock'),false);
});

test('an unresolved name-only mask fails closed instead of returning the original page',()=>{
 const fields=[{id:'property-poc-material-safety-stock'}]; // no name on either side
 const rawHidden=['安全库存量'];
 assert.deepEqual(projectionHiddenFields(fields,rawHidden),[]);
 assert.throws(()=>maskObjectQueryResult(structuredClone(page),[],rawHidden),{code:'MASK_SIGNAL_UNRESOLVED',status:503});
});
