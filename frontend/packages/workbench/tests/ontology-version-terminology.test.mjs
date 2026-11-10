import test from 'node:test';
import assert from 'node:assert/strict';
import {readdir, readFile} from 'node:fs/promises';
import {extname, join} from 'node:path';
import {fileURLToPath} from 'node:url';

/**
 * ADR 0020 terminology guard.
 *
 * Version belongs to the ontology version (本体版本); a model is the structure inside a version and
 * has no independent version. The internal ModelRecord/modelId/version names remain for kernel
 * compatibility, but user-visible source must not call that concept 模型版本.
 */
const sourceRoot = fileURLToPath(new URL('../src', import.meta.url));

async function walk(directory) {
  const files = [];
  for (const entry of await readdir(directory, {withFileTypes: true})) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await walk(path));
    else if (['.ts', '.tsx'].includes(extname(entry.name))) files.push(path);
  }
  return files;
}

test('user-visible source uses ontology-version terminology, never model-version', async () => {
  const offenders = [];
  for (const file of await walk(sourceRoot)) {
    const text = await readFile(file, 'utf8');
    // User-visible labels in this workbench are Chinese; the wrong phrase must not survive in source.
    if (text.includes('模型版本') || text.includes('整模型版本')) offenders.push(file.slice(sourceRoot.length));
  }
  assert.deepEqual(offenders, [], `禁止把本体版本写成模型版本：${offenders.join(', ')}`);
});
