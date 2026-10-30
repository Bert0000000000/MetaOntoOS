import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {canonical,canonicalJson,contentKey,digest} from '../src/shared/identity.ts';

const sha = (source: string) => createHash('sha256').update(source).digest('hex');

test('keys order by UTF-16 code unit, never by collation', () => {
  assert.equal(canonicalJson({b: 1, A: 2, _x: 3, a: 4}), '{"A":2,"_x":3,"a":4,"b":1}');
  // The retired localeCompare form ordered the same object differently, which is the whole reason
  // this module exists: two orderings meant one payload could carry two digests.
  const collated = Object.fromEntries(Object.entries({b: 1, A: 2, _x: 3, a: 4}).sort(([left], [right]) => left.localeCompare(right)));
  assert.notEqual(JSON.stringify(collated), canonicalJson({b: 1, A: 2, _x: 3, a: 4}));
});

test('serialisation ignores member order at every depth', () => {
  assert.equal(canonicalJson({z: {b: 1, a: 2}, a: [{d: 1, c: 2}]}), canonicalJson({a: [{c: 2, d: 1}], z: {a: 2, b: 1}}));
  assert.deepEqual(canonical({list: [{y: 1, x: 2}]}), {list: [{x: 2, y: 1}]});
});

test('arrays keep their order because order is data, not formatting', () => {
  assert.notEqual(canonicalJson([1, 2]), canonicalJson([2, 1]));
});

test('digest is the sha256 of the canonical text', () => {
  assert.equal(digest({b: 1, a: 2}), sha('{"a":2,"b":1}'));
});

test('contentKey hashes bytes, so it must change when a single byte changes', () => {
  assert.equal(contentKey(Buffer.from('abc')), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.notEqual(contentKey(Buffer.from('abc')), contentKey(Buffer.from('abd')));
});

test('the persisted fingerprint contract is pinned', () => {
  // These three digests are stored and compared on replay: application.receipts.fingerprint,
  // ai.model_calls.fingerprint and recognition_adoptions.payload_hash. Any change to the ordering
  // rule or to the serialisation shape invalidates every row written before it, so the expectation
  // below may only be updated together with a migration that rewrites those rows.
  const pinned = {url: 'http://127.0.0.1:8080/api', method: 'POST', query: {limit: 10, offset: 0}, body: {b: 2, a: 1}, auth: null, pagination: null};
  assert.equal(canonicalJson(pinned), '{"auth":null,"body":{"a":1,"b":2},"method":"POST","pagination":null,"query":{"limit":10,"offset":0},"url":"http://127.0.0.1:8080/api"}');
  assert.equal(digest(pinned), '44641853dff436afdb63cf2c558c43b408608873cd123dd1d0f99f2277c9b4a3');
});
