import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveObjectSelection } from '../src/features/ontology/object-selection.ts';
const objects = [{ id: 'partner' }, { id: 'work' }, { id: 'resource' }];
test('first import selects its first saved object when empty workspace had no selection', () => {
  assert.equal(resolveObjectSelection(objects, ''), 'partner');
});
test('reload or recovery replaces obsolete object selection with first saved object', () => {
  assert.equal(resolveObjectSelection(objects, 'removed-object'), 'partner');
});
test('fresh snapshots preserve valid current selection instead of forcing the first object', () => {
  assert.equal(resolveObjectSelection(objects, 'resource'), 'resource');
});
test('empty saved models clear obsolete selection and remain genuinely empty', () => {
  assert.equal(resolveObjectSelection([], 'removed-object'), '');
});
