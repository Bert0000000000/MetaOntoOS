import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {definition, prepareModelCommand, canonicalModelDigest, modelRecord} from '../src/services/model-contract-validation.ts';

// Synthetic projection-shaped fixture: it deliberately carries the old workbench partitions inside
// `sections.source` so the browser contract can be tested without any real business data.
const fixture = JSON.parse(readFileSync(new URL('./fixtures/legacy-mirror-model.json', import.meta.url), 'utf8'));
const core = () => { const {sections: _sections, ...rest} = fixture; return rest; };
const command = payload => ({operationId: 'sections-command-1', expectedRevision: 0, kind: 'saveModel', payload});

test('a definition with sections is accepted (legacy-origin model can open in the kernel workspace)', () => {
  assert.equal(definition(fixture), true);
  assert.equal(definition(core()), true);
  assert.deepEqual(Object.keys(fixture.sections).sort(), ['snapshot', 'source']);
});

test('sections must be a plain object when present, while the typed core rules stay strict', () => {
  assert.equal(definition({...core(), sections: []}), false);
  assert.equal(definition({...core(), sections: 'snapshot'}), false);
  assert.equal(definition({...core(), sections: null}), false);
  const unknownField = {...core(), unexpected: true};
  assert.equal(definition(unknownField), false);
});

test('the saveModel preflight accepts a ~150 KB and a ~480 KB model, but refuses over 4 MiB', () => {
  const large = structuredClone(fixture);
  large.sections.source.logs = Array.from({length: 2200}, (_, index) => `revision-log-${index}-${'x'.repeat(48)}`);
  const accepted = command(large);
  assert.doesNotThrow(() => prepareModelCommand(accepted));
  const frozen = prepareModelCommand(accepted);
  assert.deepEqual(frozen.payload.sections.source.logs, large.sections.source.logs);

  const stillAccepted = structuredClone(large);
  stillAccepted.sections.source.logs.push(...Array.from({length: 6000}, (_, index) => `oversized-${index}-${'y'.repeat(60)}`));
  assert.doesNotThrow(() => prepareModelCommand(command(stillAccepted)));

  const oversized = structuredClone(large);
  oversized.sections.source.logs.push(...Array.from({length: 70000}, (_, index) => `oversized-${index}-${'y'.repeat(60)}`));
  assert.throws(() => prepareModelCommand(command(oversized)), /4 MiB/);
});

test('a model record digest covers sections, so folding a legacy model in cannot hide changes', async () => {
  const digest = await canonicalModelDigest(fixture);
  assert.match(digest, /^[a-f0-9]{64}$/);
  assert.equal(digest, await canonicalModelDigest(structuredClone(fixture)));
  assert.equal(await modelRecord({definition: fixture, revision: 1, status: 'draft', digest}, {modelId: 'local-ontology', version: '22'}), true);
  const changed = structuredClone(fixture);
  changed.sections.source.working.actions[0].name = '被篡改的动作';
  assert.equal(await modelRecord({definition: changed, revision: 1, status: 'draft', digest}, {modelId: 'local-ontology', version: '22'}), false);
});
