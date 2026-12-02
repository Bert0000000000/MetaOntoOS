import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assertObjectQueryVisible,maskObjectQueryResult} from '../src/data/object-query-mask.ts';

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
});

test('no hidden fields means the page is returned unchanged',()=>{
 const original=structuredClone(page);
 assert.deepEqual(maskObjectQueryResult(structuredClone(page),[]),original);
});

test('filters and aggregates on hidden fields are refused instead of evaluated',()=>{
 assert.throws(()=>assertObjectQueryVisible({filters:[{propertyId:'property-poc-material-safety-stock'}]},hidden),{code:'QUERY_FIELD_FORBIDDEN',status:403});
 assert.throws(()=>assertObjectQueryVisible({aggregates:[{propertyId:'property-poc-material-safety-stock'}]},hidden),{code:'QUERY_FIELD_FORBIDDEN',status:403});
 assert.doesNotThrow(()=>assertObjectQueryVisible({filters:[{propertyId:'property-poc-material-code'}]},hidden));
 assert.doesNotThrow(()=>assertObjectQueryVisible({filters:[{propertyId:'property-poc-material-safety-stock'}]},[]));
});
