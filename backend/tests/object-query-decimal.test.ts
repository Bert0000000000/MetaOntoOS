import {test} from 'node:test';
import assert from 'node:assert/strict';
import {OBJECT_QUERY_LIMITS,decimal,divideDecimal,formatDecimal,queryBoundObject} from '../src/ontology/object-query.ts';

const significantDigits=(value:{coefficient:bigint})=>value.coefficient.toString().replace('-','').length;
const boundary=BigInt('9'.repeat(OBJECT_QUERY_LIMITS.sumDigits));
const boundaryText='9'.repeat(OBJECT_QUERY_LIMITS.sumDigits);

/** Bound reader stub: exact raw text, complete scan, no platform state outside the aggregate input. */
function inventoryReader(rawValues:string[]){
 const rows=rawValues.map(value=>({values:{qty:value},rawValues:{qty:value}}));
 return {
  selection:{objectId:'inventory',mode:'draft'},
  revision:1,
  modelVersion:null,
  fields:[{id:'qty',type:'number'}],
  sources:[{mappedPropertyIds:['qty']}],
  scan:async(_options:unknown,consume:(batch:unknown[])=>Promise<void>)=>{
   await consume(rows);
   return {complete:true,totalRows:rows.length,scannedRows:rows.length,duplicateRecordIds:[],missingIdentityRows:0};
  },
 } as any;
}

function aggregate(rawValues:string[],...ops:('sum'|'avg')[]){
 return queryBoundObject(inventoryReader(rawValues),{objectId:'inventory',mode:'draft',aggregates:ops.map(op=>({op,propertyId:'qty'}))});
}

test('division of large coefficients stays inside the sumDigits budget',()=>{
 // 11+ significant digits previously scaled to a 111-digit coefficient (11 + decimalScale 100 > sumDigits 110).
 assert.equal(formatDecimal(divideDecimal(decimal('12345678901'),1n)),'12345678901');
 assert.equal(formatDecimal(divideDecimal(decimal('12345678901'),3n)),'4115226300.'+'3'.repeat(99));
 assert.equal(formatDecimal(divideDecimal(decimal('9'.repeat(50)),3n)),'3'.repeat(50));
 // The whole budget is usable: a sumDigits-digit numerator divides for every row-count denominator.
 assert.equal(formatDecimal(divideDecimal({coefficient:boundary,scale:0},1n)),boundaryText);
 assert.equal(formatDecimal(divideDecimal({coefficient:boundary,scale:0},3n)),'3'.repeat(OBJECT_QUERY_LIMITS.sumDigits));
 assert.equal(formatDecimal(divideDecimal({coefficient:boundary,scale:0},2n)),'5'+'0'.repeat(OBJECT_QUERY_LIMITS.sumDigits-1));
 for(const denominator of [1n,2n,3n,7n,49999n,50000n]){
  assert.ok(significantDigits(divideDecimal({coefficient:boundary,scale:0},denominator))<=OBJECT_QUERY_LIMITS.sumDigits);
 }
});

test('overflow is reported only for an integer part that exceeds sumDigits',()=>{
 assert.throws(()=>divideDecimal({coefficient:BigInt('9'.repeat(OBJECT_QUERY_LIMITS.sumDigits+1)),scale:0},1n),
  (error:any)=>error.code==='QUERY_DECIMAL_OVERFLOW');
 // A fraction with a large source scale still divides without overflowing when the integer part is small.
 assert.ok(significantDigits(divideDecimal(decimal('1e-100'),3n))<=OBJECT_QUERY_LIMITS.sumDigits);
});

test('half-away-from-zero rounding reserves one carry digit',()=>{
 const tie=2n*10n**109n-1n;
 assert.equal(formatDecimal(divideDecimal({coefficient:tie,scale:0},2n)),'1'+'0'.repeat(109));
 assert.equal(formatDecimal(divideDecimal({coefficient:-tie,scale:0},2n)),'-1'+'0'.repeat(109));
 assert.equal(formatDecimal(divideDecimal(decimal('1'),2n*10n**100n)),'0.'+'0'.repeat(99)+'1');
 assert.equal(formatDecimal(divideDecimal(decimal('-1'),2n*10n**100n)),'-0.'+'0'.repeat(99)+'1');
 // 0.999... at the coefficient boundary rounds away from zero to 1.
 assert.equal(formatDecimal(divideDecimal({coefficient:3n*10n**109n-1n,scale:109},3n)),'1');
 // 999...9.5 / 2 carries into a new leading digit without passing sumDigits.
 assert.equal(formatDecimal(divideDecimal({coefficient:10n**110n-1n,scale:0},2n)),'5'+'0'.repeat(109));
});

test('negative, zero and denominator boundaries keep exact decimal semantics',()=>{
 assert.equal(formatDecimal(divideDecimal(decimal('-12345678901'),3n)),'-4115226300.'+'3'.repeat(99));
 assert.equal(formatDecimal(divideDecimal(decimal('-5'),2n)),'-2.5');
 assert.equal(formatDecimal(divideDecimal(decimal('0'),3n)),'0');
 assert.equal(formatDecimal(divideDecimal(decimal('-0.0000'),3n)),'0');
 assert.equal(formatDecimal(divideDecimal(decimal('1'),0n)),'0');
 assert.equal(formatDecimal(divideDecimal(decimal('123456789012345.6789'),1n)),'123456789012345.6789');
 assert.equal(formatDecimal(divideDecimal(decimal('-123456789012345.6789'),1n)),'-123456789012345.6789');
});

test('inventory avg over large raw values returns an exact decimal instead of a 422 overflow',async()=>{
 const result=await aggregate(['9007199254740993.01','9007199254740993.02'],'sum','avg');
 assert.equal(result.sums.qty,'18014398509481986.03');
 assert.equal(result.aggregates['sum:qty'],'18014398509481986.03');
 assert.equal(result.aggregates['avg:qty'],'9007199254740993.015');
 assert.equal(result.matchingCount,2);
});

test('avg with denominator one preserves a wide exact value',async()=>{
 const result=await aggregate(['123456789012345.6789'],'avg');
 assert.equal(result.aggregates['avg:qty'],'123456789012345.6789');
 assert.equal(result.matchingCount,1);
});

test('sum and avg cover zero, negative and hundred-digit boundaries',async()=>{
 const zero=await aggregate(['0','0.00'],'sum','avg');
 assert.equal(zero.sums.qty,'0');
 assert.equal(zero.aggregates['avg:qty'],'0');
 const negative=await aggregate(['-1','-2'],'sum','avg');
 assert.equal(negative.sums.qty,'-3');
 assert.equal(negative.aggregates['avg:qty'],'-1.5');
 const wide='9'.repeat(100);
 const hundredDigits=await aggregate([wide,wide],'sum','avg');
 assert.equal(hundredDigits.sums.qty,'1'+'9'.repeat(99)+'8');
 assert.equal(hundredDigits.aggregates['avg:qty'],wide);
});
