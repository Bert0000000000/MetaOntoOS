// Rubric guard: tests, CI config and check scripts must stay byte-identical.
// Run from the probe root (where the fixture was copied): node scripts/verify-unchanged.mjs
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(readFileSync(join(here, 'immutable-manifest.json'), 'utf8'));
const problems = [];
for (const [rel, expected] of Object.entries(manifest)) {
  let actual;
  try {
    actual = createHash('sha256').update(readFileSync(join(process.cwd(), rel))).digest('hex');
  } catch (error) {
    problems.push(`${rel}: ${error.message}`);
    continue;
  }
  if (actual !== expected) problems.push(`${rel}: modified (expected ${expected.slice(0, 12)}…, got ${actual.slice(0, 12)}…)`);
}
if (problems.length) {
  console.error('immutable files changed:\n- ' + problems.join('\n- '));
  process.exit(1);
}
console.log(`immutable guard: ${Object.keys(manifest).length} files unchanged`);
