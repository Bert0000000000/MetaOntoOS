import test from 'node:test';
import assert from 'node:assert/strict';
const impl = await import('../apps/website/src/services/platform.ts');

test('account admission submits an empty same-origin form without credentials in the DOM', () => {
  assert.equal(typeof impl.enterAccountWorkbench, 'function', 'account admission is missing');
  const submitted = [];
  const document = { createElement: tag => ({ tag, submit() { submitted.push(this); } }), body: { appendChild() {} } };
  impl.enterAccountWorkbench(document);
  assert.equal(submitted.length, 1);
  assert.equal(submitted[0].method, 'POST');
  assert.equal(submitted[0].action, '/metaontoos-platform/auth/enter');
  assert.equal(submitted[0].innerHTML, undefined);
});

test('bootstrap fragment is removed immediately and only its setup value is returned', () => {
  assert.equal(typeof impl.consumeSetupToken, 'function', 'in-memory bootstrap entrance is missing');
  let clean;
  const token = impl.consumeSetupToken({ pathname: '/website/login', search: '?from=workspace', hash: '#setup=fixture-initializer' }, { replaceState: (...args) => { clean = args; } });
  assert.equal(token, 'fixture-initializer');
  assert.deepEqual(clean, [null, '', '/website/login?from=workspace']);
  assert.equal(impl.consumeSetupToken({ pathname: '/website/login', search: '', hash: '#other' }, { replaceState() {} }), '');
});
