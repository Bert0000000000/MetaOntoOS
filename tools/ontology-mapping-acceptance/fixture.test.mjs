import test from 'node:test';
import assert from 'node:assert/strict';
import {fixtureRecords} from './fixture.mjs';
test('synthetic fixture stages preserve identity and change only intended source fields',()=>{const bad=fixtureRecords('bad'),good=fixtureRecords('good'),next=fixtureRecords('next');assert.equal(bad.length,2);assert.equal(bad[1].price,'invalid-number');assert.equal(good[1].price,'25.5');assert.deepEqual(bad.map(r=>r.code),good.map(r=>r.code));assert.equal(next[0].price,'13.5');assert.throws(()=>fixtureRecords('arbitrary'),/REJECTED/);});
