import test from 'node:test';
import assert from 'node:assert/strict';
import { visibleToolDefinitions, visibleToolNames } from '../host/tool-inventory.mjs';

test('tool inventory keeps the legacy schemas contract when available', () => {
  const calls = [];
  const tools = {
    schemas(scope) { calls.push(scope); return [{ name: 'read' }, { name: 'run_code' }]; },
    visible() { throw new Error('must not use the new view when legacy schemas exists'); },
  };
  assert.deepEqual(visibleToolNames(tools, 'agent-scope'), ['read', 'run_code']);
  assert.deepEqual(calls, ['agent-scope']);
});

test('tool inventory uses rc4 visible(scope) before PTC root collapse', () => {
  const calls = [];
  const tools = {
    visible(scope) {
      calls.push(scope);
      return new Map([
        ['read', { name: 'read' }],
        ['ambiguous', { definitions: [{ name: 'a' }, { name: 'b' }] }],
      ]);
    },
    // rc4 getAll() is root-specific and would hide every registered tool under PTC.
    getAll() { return [{ name: 'run_code' }]; },
  };
  assert.deepEqual(visibleToolNames(tools, 'preset-scope'), ['read', 'a', 'b']);
  assert.deepEqual(calls, ['preset-scope']);
});

test('tool inventory falls back to root entries only when no registered-definition view exists', () => {
  const tools = { getAll: scope => [{ name: `root:${scope}` }] };
  assert.deepEqual(visibleToolDefinitions(tools, 'scope'), [{ name: 'root:scope' }]);
});

test('tool inventory fails loudly for an unsupported registry instead of hiding every tool', () => {
  assert.throws(() => visibleToolNames({}, 'scope'), /registered-definition inventory/);
});
