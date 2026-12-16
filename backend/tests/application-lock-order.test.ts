import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readAfterSharedAssetLock} from '../src/data/asset-lock.ts';

test('an application reads the active model only after the shared asset lock succeeds', async () => {
  const events: string[] = [];
  const tx = {
    execute: async () => {
      events.push('lock');
      return [];
    },
  } as never;
  const result = await readAfterSharedAssetLock(tx, 'workspace-a', async () => {
    events.push('read');
    return 'published-snapshot';
  });
  assert.equal(result, 'published-snapshot');
  assert.deepEqual(events, ['lock', 'read']);
});

test('a failed shared asset lock never reads a stale active-model snapshot', async () => {
  const events: string[] = [];
  const tx = {
    execute: async () => {
      events.push('lock-attempt');
      throw new Error('advisory lock unavailable');
    },
  } as never;
  await assert.rejects(readAfterSharedAssetLock(tx, 'workspace-a', async () => {
    events.push('read');
    return 'stale-snapshot';
  }), /advisory lock unavailable/);
  assert.deepEqual(events, ['lock-attempt']);
});
