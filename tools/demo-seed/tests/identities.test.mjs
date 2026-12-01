import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {IDENTITIES, deriveIdentityPassword, resolveIdentityPasswords} from '../enrich.mjs';

const TOKEN = 'a'.repeat(64);
const strong = (value) => value.length >= 12 && value.length <= 128 && /[a-z]/.test(value) && /[A-Z]/.test(value) && /[0-9]/.test(value) && /[\W_]/.test(value);

test('demo identity passwords are derived deterministically from the private token', () => {
  const first = deriveIdentityPassword('demo-admin', TOKEN);
  assert.equal(first, deriveIdentityPassword('demo-admin', TOKEN));
  assert.notEqual(first, deriveIdentityPassword('demo-planner', TOKEN));
  assert.notEqual(first, deriveIdentityPassword('demo-admin', 'b'.repeat(64)));
  assert.ok(strong(first), first);
  assert.throws(() => deriveIdentityPassword('demo-admin', ''));
});

test('a fresh runtime derives and persists all five identities', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'demo-identities-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const configPath = join(dir, 'backend-config.json');
  const {passwords, credentialsPath} = resolveIdentityPasswords(configPath, TOKEN);
  assert.equal(Object.keys(passwords).length, IDENTITIES.length);
  const saved = JSON.parse(await readFile(credentialsPath, 'utf8'));
  for (const identity of IDENTITIES) {
    assert.equal(saved[identity.id].email, identity.email);
    assert.equal(saved[identity.id].password, passwords[identity.id]);
    assert.ok(strong(passwords[identity.id]), identity.id);
  }
});

test('an existing private credentials file is reused instead of rotated', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'demo-identities-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const configPath = join(dir, 'backend-config.json');
  const runtime = join(dir, 'seed');
  await writeFile(join(dir, 'placeholder'), '');
  const {mkdir} = await import('node:fs/promises');
  await mkdir(runtime, {recursive: true});
  const legacy = Object.fromEntries(IDENTITIES.map((identity) => [identity.id, {email: identity.email, password: `Legacy-${identity.id}-2026!`}]));
  await writeFile(join(runtime, 'identity-credentials.json'), `${JSON.stringify(legacy, null, 2)}\n`);
  const {passwords} = resolveIdentityPasswords(configPath, TOKEN);
  for (const identity of IDENTITIES) assert.equal(passwords[identity.id], legacy[identity.id].password);
});

test('a mismatched private credentials entry fails closed', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'demo-identities-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const configPath = join(dir, 'backend-config.json');
  const runtime = join(dir, 'seed');
  const {mkdir} = await import('node:fs/promises');
  await mkdir(runtime, {recursive: true});
  await writeFile(join(runtime, 'identity-credentials.json'), JSON.stringify({[IDENTITIES[0].id]: {email: 'someone-else@example.com', password: 'Legacy-Password-2026!'}}));
  assert.throws(() => resolveIdentityPasswords(configPath, TOKEN));
});
