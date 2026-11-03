import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decimal,addDecimal,compareDecimal,formatDecimal,divideDecimal,validateObjectQuery,compilePredicates,matchesPredicates,queryBoundObject} from '../src/ontology/object-query.ts';

test('decimal arithmetic uses exact bounded lexical values including exponent notation',()=>{
 assert.equal(formatDecimal(addDecimal(decimal('0.1'),decimal('0.2'))),'0.3');
 assert.equal(formatDecimal(addDecimal(decimal('9007199254740993.01'),decimal('0.09'))),'9007199254740993.1');
 assert.equal(formatDecimal(decimal('-1.2300e-2')),'-0.0123');
 assert.equal(formatDecimal(decimal('-0')),'0');
 assert.equal(compareDecimal(decimal('100000.000000000000000001'),decimal('100000')),1);
 assert.throws(()=>addDecimal({coefficient:BigInt('9'.repeat(110)),scale:0},decimal(1)),(e:any)=>e.code==='QUERY_DECIMAL_OVERFLOW');
 for(const value of ['NaN','Infinity','0x10','','1e1000','0.'+'0'.repeat(101)+'1','1'.repeat(101)])assert.throws(()=>decimal(value));
});
test('query grammar rejects unknown identities, unsupported expressions and excessive work',()=>{
 const input={objectId:'orders',mode:'draft',filters:[{propertyId:'amount',op:'gt',value:'100000'}],aggregates:[{op:'sum',propertyId:'amount'}]};
 assert.equal(validateObjectQuery(input).pageSize,50);
 for(const patch of [{accountId:'other'},{pageSize:101},{page:0},{page:50001},{mode:'local'},{version:'1'},{filters:Array(11).fill(input.filters[0])},{filters:[{propertyId:'amount',op:'sql',value:1}]},{aggregates:[{op:'eval',propertyId:'amount'}]}])assert.throws(()=>validateObjectQuery({...input,...patch}));
});
test('typed predicates use property IDs, exact decimals, AND and reject missing platform state',()=>{
 const properties:any[]=[{id:'a',key:'amount',name:'金额',type:'number'},{id:'p',type:'string'},{id:'b',type:'boolean'}];
 const predicates=compilePredicates(properties,[{propertyId:'a',op:'gt',value:'100000'},{propertyId:'p',op:'eq',value:'未付款'}]);
 assert.equal(matchesPredicates({values:{a:100000,p:'未付款'},rawValues:{a:'100000.000000000000001',p:'未付款'}},predicates),true);
 assert.equal(matchesPredicates({values:{a:100001,p:'已付款'},rawValues:{a:'100001',p:'已付款'}},predicates),false);
 for(const filter of [{propertyId:'amount',op:'eq',value:1},{propertyId:'p',op:'gt',value:'a'},{propertyId:'a',op:'eq',value:true},{propertyId:'b',op:'eq',value:'true'}])assert.throws(()=>compilePredicates(properties,[filter as any]));
 assert.throws(()=>matchesPredicates({values:{p:'未付款'},rawValues:{p:'未付款'}},predicates));
 assert.throws(()=>compilePredicates(properties,[{propertyId:'a',op:'ne',value:1} as any]));
});
test('query refuses unmapped empty fields and waits for complete scan before exposing totals',async()=>{
 const reader:any={selection:{objectId:'orders',mode:'draft'},revision:1,modelVersion:null,fields:[{id:'a',type:'number'}],sources:[{mappedPropertyIds:[]}],scan:async()=>({complete:true,totalRows:0,scannedRows:0,duplicateRecordIds:[],missingIdentityRows:0})};
 await assert.rejects(queryBoundObject(reader,{objectId:'orders',mode:'draft',aggregates:[{op:'sum',propertyId:'a'}]}));
 reader.sources[0].mappedPropertyIds=['a'];
 reader.scan=async(options:any,consume:any)=>{assert.equal(options.maxRows,50000);await consume([{values:{a:1},rawValues:{a:'1'}}]);throw Error('late source ambiguity');};
 await assert.rejects(queryBoundObject(reader,{objectId:'orders',mode:'draft',aggregates:[{op:'sum',propertyId:'a'}]}),/late source ambiguity/);
});
test('division rounds to a bounded scale and grammar accepts the five aggregations',()=>{
 assert.equal(formatDecimal(divideDecimal(decimal('550001'),5n)),'110000.2');
 assert.equal(formatDecimal(divideDecimal(decimal('1'),3n)),'0.'+'3'.repeat(100));
 assert.equal(formatDecimal(divideDecimal(decimal('1'),0n)),'0');
 const input={objectId:'orders',mode:'draft',aggregates:[{op:'avg',propertyId:'a'},{op:'count',propertyId:'a'},{op:'min',propertyId:'a'},{op:'max',propertyId:'a'}]};
 assert.equal(validateObjectQuery(input).aggregates.length,4);
 assert.throws(()=>validateObjectQuery({...input,aggregates:[{op:'median',propertyId:'a'}]}));
});
test('query computes sum, avg, min, max and count over matching rows',async()=>{
 const rows=[{values:{a:80000},rawValues:{a:'80000'}},{values:{a:100000},rawValues:{a:'100000'}},{values:{a:120000},rawValues:{a:'120000'}},{values:{a:150000},rawValues:{a:'150000'}},{values:{a:100001},rawValues:{a:'100001'}}];
 const reader:any={selection:{objectId:'orders',mode:'draft'},revision:1,modelVersion:null,fields:[{id:'a',type:'number'}],sources:[{mappedPropertyIds:['a']}],scan:async(_o:any,consume:any)=>{await consume(rows);return {complete:true,totalRows:5,scannedRows:5,duplicateRecordIds:[],missingIdentityRows:0};}};
 const result=await queryBoundObject(reader,{objectId:'orders',mode:'draft',aggregates:[{op:'sum',propertyId:'a'},{op:'avg',propertyId:'a'},{op:'min',propertyId:'a'},{op:'max',propertyId:'a'},{op:'count',propertyId:'a'}]});
 assert.equal(result.sums.a,'550001');
 assert.equal(result.aggregates['sum:a'],'550001');
 assert.equal(result.aggregates['avg:a'],'110000.2');
 assert.equal(result.aggregates['min:a'],'80000');
 assert.equal(result.aggregates['max:a'],'150000');
 assert.equal(result.aggregates['count:a'],'5');
});
