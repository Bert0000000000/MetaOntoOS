import { test } from 'node:test';
import assert from 'node:assert/strict';
const impl = await import('../apps/website/src/features/leads/lead-store.ts').catch(() => ({}));
const input = { name: '测试访客', company: '测试企业', contact: 'visitor@example.test', focus: '业务建模', message: '希望了解平台', consent: true };
const memory = () => { const values = new Map(); return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) }; };
test('registration requires informed consent and valid contact before writing', () => {
  assert.equal(typeof impl.saveLead, 'function', 'local registration repository is missing');
  const storage = memory();
  assert.throws(() => impl.saveLead({ ...input, consent: false }, storage), /同意/);
  assert.throws(() => impl.saveLead({ ...input, contact: 'invalid' }, storage), /联系方式/);
  assert.equal(impl.readLead(storage), null);
});
test('saved local registration survives refresh and can be removed', () => {
  assert.equal(typeof impl.saveLead, 'function', 'local registration repository is missing');
  const storage = memory();
  const record = impl.saveLead(input, storage);
  assert.equal(record.company, input.company);
  assert.deepEqual(impl.readLead(storage), record);
  impl.removeLead(storage);
  assert.equal(impl.readLead(storage), null);
});
test('storage failure is reported without claiming a saved registration', () => {
  assert.equal(typeof impl.saveLead, 'function', 'local registration repository is missing');
  assert.throws(() => impl.saveLead(input, { getItem: () => null, setItem: () => { throw new Error('quota'); } }), /保存/);
});
test('corrupt and unconsented storage records are never restored', () => {
  assert.equal(typeof impl.readLead, 'function', 'local registration repository is missing');
  assert.equal(impl.readLead({ getItem: () => '{bad json' }), null);
  assert.equal(impl.readLead({ getItem: () => JSON.stringify(input) }), null);
  assert.throws(() => impl.saveLead({ ...input, name: 'x'.repeat(61) }, memory()), /姓名/);
});
test('telephone contacts require actual digits, not only punctuation',()=>{
  assert.throws(()=>impl.saveLead({...input,contact:'------'},memory()),/联系方式/);
  assert.throws(()=>impl.saveLead({...input,contact:'( ) - -'},memory()),/联系方式/);
  assert.equal(impl.saveLead({...input,contact:'+86 138 0013 8000'},memory()).contact,'+86 138 0013 8000');
});
