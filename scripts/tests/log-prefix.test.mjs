import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import logPrefix from '../log-prefix.cjs';

const preload = fileURLToPath(new URL('../log-prefix.cjs', import.meta.url));

test('stamp prefixes every non-empty line', () => {
  assert.equal(logPrefix.stamp('one\ntwo\n', () => 'T'), '[T] one\n[T] two\n');
  assert.equal(logPrefix.stamp('\n', () => 'T'), '\n');
});

test('preload stamps child stdout and stderr', () => {
  const child = spawnSync(process.execPath, ['--require', preload, '-e', "console.log('out');console.error('err')"], {
    encoding: 'utf8',
    env: {...process.env, METAONTOOS_LOG_PREFIX: '1'},
  });
  assert.equal(child.status, 0, child.stderr);
  assert.match(child.stdout, /^\[\d{4}-\d{2}-\d{2}T[^\]]+\] out\n$/m);
  assert.match(child.stderr, /^\[\d{4}-\d{2}-\d{2}T[^\]]+\] err\n$/m);
});
