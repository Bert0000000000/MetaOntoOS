import test from 'node:test';
import assert from 'node:assert/strict';
import {readdir, readFile} from 'node:fs/promises';
import {extname, join} from 'node:path';
import {fileURLToPath} from 'node:url';

/** ADR 0020: host user-visible errors are about ontology versions, not model versions. */
const sourceRoot = fileURLToPath(new URL('../src', import.meta.url));
async function walk(directory) {
  const files = [];
  for (const entry of await readdir(directory, {withFileTypes: true})) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await walk(path));
    else if (['.mjs', '.ts', '.tsx'].includes(extname(entry.name))) files.push(path);
  }
  return files;
}

test('host user-visible source never says model version', async () => {
  const offenders = [];
  for (const file of await walk(sourceRoot)) {
    const text = await readFile(file, 'utf8');
    if (text.includes('模型版本')) offenders.push(file.slice(sourceRoot.length));
  }
  assert.deepEqual(offenders, [], '禁止把本体版本写成模型版本：' + offenders.join(', '));
});
