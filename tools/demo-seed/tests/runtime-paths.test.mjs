import {test} from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {demoBaseOrigin,demoConfigPath,demoSeedDir,demoSeedPathFor,demoSessionCookie} from '../lib/runtime-paths.mjs';

test('METAONTOOS_DEMO_CONFIG selects config and seed directory (cloud root)', () => {
  const env = {METAONTOOS_DEMO_CONFIG: 'D:/srv/metaontoos-demo/backend-config.json'};
  assert.equal(demoConfigPath(env), resolve('D:/srv/metaontoos-demo/backend-config.json'));
  assert.equal(demoSeedDir(env), resolve('D:/srv/metaontoos-demo/seed'));
  assert.equal(demoSeedPathFor(env,'seed-manifest.json'), resolve('D:/srv/metaontoos-demo/seed/seed-manifest.json'));
});

test('METAONTOOS_DEMO_PUBLIC_ORIGIN and host session cookie are read without defaults leaking', () => {
  assert.equal(demoBaseOrigin({METAONTOOS_DEMO_PUBLIC_ORIGIN: 'https://demo.example.com'}), 'https://demo.example.com');
  assert.equal(demoBaseOrigin({}), 'http://127.0.0.1:3107');
  assert.equal(demoSessionCookie({METAONTOOS_SESSION_COOKIE: 'metaontoos_session=abc'}), 'metaontoos_session=abc');
  assert.equal(demoSessionCookie({}), '');
});
