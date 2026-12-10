import test from 'node:test';
import assert from 'node:assert/strict';
import {parseExactDecimal,compareExactDecimal,addExactDecimal,divideExactDecimal,formatExactDecimal} from '../src/metaontoos-object-query-host.mjs';

const codeOf=run=>{try{run();}catch(error){return error.code;}return undefined;};

test('exact decimals normalize without float arithmetic',()=>{
 assert.equal(formatExactDecimal(parseExactDecimal('100.10')),'100.1');
 assert.equal(formatExactDecimal(parseExactDecimal('+0.000')),'0');
 assert.equal(formatExactDecimal(parseExactDecimal('.5')),'0.5');
 assert.equal(formatExactDecimal(parseExactDecimal('5.')),'5');
 assert.equal(formatExactDecimal(parseExactDecimal('-0.25')),'-0.25');
 assert.equal(formatExactDecimal(parseExactDecimal('1e-3')),'0.001');
 assert.equal(formatExactDecimal(parseExactDecimal('2.5e2')),'250');
 assert.equal(compareExactDecimal(parseExactDecimal('100.10'),parseExactDecimal('100.1')),0);
 assert.equal(compareExactDecimal(parseExactDecimal('-2'),parseExactDecimal('-1.99')),-1);
 assert.equal(compareExactDecimal(parseExactDecimal('0.0000000000000000001'),parseExactDecimal('0')),1);
});

test('exact addition keeps decimal sums decimal-safe',()=>{
 let sum=parseExactDecimal('0');
 for(const value of ['0.1','0.2'])sum=addExactDecimal(sum,parseExactDecimal(value));
 assert.equal(formatExactDecimal(sum),'0.3');
 assert.equal(formatExactDecimal(addExactDecimal(parseExactDecimal('12345678901234567890.123456789'),parseExactDecimal('0.000000001'))),'12345678901234567890.12345679');
 assert.equal(formatExactDecimal(addExactDecimal(parseExactDecimal('-1.25'),parseExactDecimal('2'))),'0.75');
 assert.equal(formatExactDecimal(addExactDecimal(parseExactDecimal('1.2300'),parseExactDecimal('-1.23'))),'0');
});

test('exact averages round half away from zero and stay bounded',()=>{
 assert.equal(formatExactDecimal(divideExactDecimal(parseExactDecimal('7'),3n)),'2.'+'3'.repeat(100));
 assert.equal(formatExactDecimal(divideExactDecimal(parseExactDecimal('-7'),3n)),'-2.'+'3'.repeat(100));
 assert.equal(formatExactDecimal(divideExactDecimal(parseExactDecimal('1'),3n)),'0.'+'3'.repeat(100));
 assert.equal(formatExactDecimal(divideExactDecimal(parseExactDecimal('1'),2n)),'0.5');
 // Half away from zero: 0.5/2 = 0.25 exactly; 0.5/4 = 0.125.
 assert.equal(formatExactDecimal(divideExactDecimal(parseExactDecimal('0.5'),4n)),'0.125');
 assert.equal(formatExactDecimal(divideExactDecimal(parseExactDecimal('1'),0n)),'0');
});

test('decimal limits are enforced with stable codes',()=>{
 assert.equal(codeOf(()=>parseExactDecimal('1.2.3')),'QUERY_DECIMAL_INVALID');
 assert.equal(codeOf(()=>parseExactDecimal('abc')),'QUERY_DECIMAL_INVALID');
 assert.equal(codeOf(()=>parseExactDecimal(Number.NaN)),'QUERY_DECIMAL_INVALID');
 assert.equal(codeOf(()=>parseExactDecimal(Number.MAX_SAFE_INTEGER+1)),'QUERY_DECIMAL_INVALID');
 assert.equal(codeOf(()=>parseExactDecimal('9'.repeat(101)+'.1')),'QUERY_DECIMAL_OVERFLOW');
 assert.equal(codeOf(()=>parseExactDecimal('1e101')),'QUERY_DECIMAL_OVERFLOW');
 assert.equal(codeOf(()=>parseExactDecimal('0.'+'1'.repeat(101))),'QUERY_DECIMAL_OVERFLOW');
});
