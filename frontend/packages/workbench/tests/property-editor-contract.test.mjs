import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { compileFunction } from 'node:vm';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createOntologySeed, createOntologyService, validateOntologyModel } from '../src/services/ontology-service.ts';

const require = createRequire(import.meta.url);
const integrationRequire = createRequire(new URL('../../../../integrations/dsh-workbench/package.json', import.meta.url));
const { buildSync } = integrationRequire('esbuild');
// Render the real TSX and exercise the actual backend transition validator,
// without starting a host or touching its database.
const bundle = buildSync({
  stdin: { contents: `export { PropertyEditor } from './features/ontology/PropertyEditor.tsx';
    export { WorkbenchUIProvider } from './ui/WorkbenchUI.tsx';
    export { validateTransition } from '../../../../backend/src/ontology/domain.ts';`,
  resolveDir: fileURLToPath(new URL('../src', import.meta.url)), loader: 'tsx' },
  bundle: true, platform: 'node', format: 'cjs', write: false, external: ['react'],
});
const compiled = { exports: {} };
compileFunction(bundle.outputFiles[0].text, ['require', 'module', 'exports'])(require, compiled, compiled.exports);
const { PropertyEditor, WorkbenchUIProvider, validateTransition } = compiled.exports;
const ui = {
  Button: ({ variant, size, icon, ...props }) => React.createElement('button', props),
  Input: props => React.createElement('input', props),
  Modal: ({ children }) => React.createElement('div', null, children),
};
function property(type = 'string') {
  return { id: 'contract-property', name: '契约属性', key: 'contract_property', type, origin: 'platform', required: false, description: '未提交说明' };
}
function typeOptions(value, onChange = () => {}) {
  const html = renderToStaticMarkup(React.createElement(WorkbenchUIProvider, { value: ui },
    React.createElement(PropertyEditor, { value, model: createOntologySeed(), isNew: true, error: '', busy: false, onChange, onSave() {}, onCancel() {} })));
  const select = html.match(/<label[^>]*>业务类型<\/label><select[^>]*>(.*?)<\/select>/s);
  assert.ok(select, 'real property editor renders the business type selector');
  return [...select[1].matchAll(/<option value="([^"]*)"([^>]*)>(.*?)<\/option>/gs)]
    .map(([, value, attributes, label]) => ({ value, label, selected: attributes.includes('selected=""') }));
}
function storage() {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
}
test('an existing deprecated semantic pin remains visibly selected while new deprecated choices stay excluded',()=>{
  const model=createOntologySeed(),item=model.semantics.items.find(i=>i.versions.length);
  item.deprecated=true;
  const version=item.versions[0],value={...property(),semanticId:item.id,semanticIdVersion:version.version};
  const html=renderToStaticMarkup(React.createElement(WorkbenchUIProvider,{value:ui},React.createElement(PropertyEditor,{value,model,isNew:false,error:'',busy:false,onChange(){},onSave(){},onCancel(){}})));
  const retained=[...html.matchAll(/<option value="([^"]*)"([^>]*)>/g)].find(([,pin])=>pin===`${item.id}@${version.version}`);
  assert.ok(retained?.[2].includes('selected=""'),'the retained historical pin must be a selected option, rather than visually showing unlinked');
  const fresh=renderToStaticMarkup(React.createElement(WorkbenchUIProvider,{value:ui},React.createElement(PropertyEditor,{value:property(),model,isNew:true,error:'',busy:false,onChange(){},onSave(){},onCancel(){}})));
  assert.equal(fresh.includes(`value="${item.id}@${version.version}"`),false,'new selector must not offer a deprecated semantic');
});

test('every type offered by the property editor validates, saves and reads back unchanged', async t => {
  for (const option of typeOptions(property())) await t.test(option.value, async () => {
    const model = createOntologySeed(), before = structuredClone(model), value = property(option.value);
    if (value.type === 'enum') Object.assign(value, { enumSemanticId: 'status', enumSemanticIdVersion: '1.0' });
    if (value.type === 'reference') value.referenceObjectId = 'resource';
    model.working.objects[0].properties.push(value);
    let backendError;
    try { validateTransition(before, model); } catch (error) { backendError = { status: error.status, message: error.message }; }
    assert.deepEqual({ sharedErrors: validateOntologyModel(model), backendError }, { sharedErrors: [], backendError: undefined },
      `${option.value}: shared and backend save validation accept the offered type`);
    const store = storage(), saved = await createOntologyService(store).save(model, 0);
    assert.deepEqual(saved.model.working.objects[0].properties.at(-1), value);
    assert.deepEqual(await createOntologyService(store).load(), saved);
  });
});

test('unsupported legacy input remains visibly selected until the user replaces it', () => {
  for (const type of ['integer', 'datetime', 'custom-legacy-type', 'toString']) {
    const value = property(type), before = structuredClone(value);
    let changes = 0;
    const options = typeOptions(value, () => { changes++; });
    assert.deepEqual(options.filter(option => option.selected), [{ value: type, label: `${type}（原定义类型）`, selected: true }]);
    assert.deepEqual(value, before);
    assert.equal(changes, 0);
    const model = createOntologySeed();
    model.working.objects[0].properties.push(value);
    assert.throws(() => validateTransition(createOntologySeed(), model), /属性业务类型无效/);
  }
});

test('offered enum and reference types still enforce their declared dependencies', () => {
  for (const [type, fields] of [['enum', { enumSemanticId: 'status', enumSemanticIdVersion: 'missing-version' }], ['reference', { referenceObjectId: 'missing-object' }]]) {
    const model = createOntologySeed();
    model.working.objects[0].properties.push({ ...property(type), ...fields });
    assert.throws(() => validateTransition(createOntologySeed(), model), /版本不存在|定义不存在/);
  }
});
