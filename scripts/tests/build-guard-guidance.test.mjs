import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

// 防复发锚点：RSI r20261215-recurrence-guard 采纳的会话守则不能被静默删除或抽掉关键约束。
const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..');
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');

test('build-guard skill exists with valid frontmatter and every required rule anchor', () => {
  const rel = '.agents/skills/build-guard/SKILL.md';
  assert.equal(existsSync(join(ROOT, rel)), true, `${rel} missing`);
  const text = read(rel);
  assert.match(text, /^---\nname: build-guard\ndescription: .+\n---\n/, 'SKILL.md must start with YAML frontmatter naming build-guard');
  for (const anchor of [
    '权威门禁',
    '逐条真实执行',
    '未验证',
    '先读后改',
    '不绕过失败',
    '防复发',
    'test/regression.test.mjs',
    'recurrence-register.md',
    'node scripts/quality-gate.mjs',
    '已修复待生产验证',
  ]) {
    assert.ok(text.includes(anchor), `build-guard skill must keep anchor: ${anchor}`);
  }
});

test('workspace AGENTS.md points to the build-guard skill and keeps hard rules', () => {
  const text = read('AGENTS.md');
  assert.ok(text.includes('.agents/skills/build-guard/SKILL.md'), 'AGENTS.md must point at the build-guard skill');
  assert.ok(text.includes('docs/quality/2026-12-15-rsi-build-guard.md'), 'AGENTS.md must link the RSI round record');
  for (const anchor of ['权威门禁', '未验证', '先读后改', '防复发', 'node scripts/quality-gate.mjs']) {
    assert.ok(text.includes(anchor), `AGENTS.md must keep anchor: ${anchor}`);
  }
  assert.ok(Buffer.byteLength(text, 'utf8') <= 8192, 'AGENTS.md must stay concise for the instruction budget');
});
