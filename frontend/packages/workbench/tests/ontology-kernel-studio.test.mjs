import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {compileFunction, createContext, runInNewContext} from 'node:vm';
import React from 'react';

// Regression coverage for the formal kernel-backed studio. These tests exercise the generated
// document (boot payload escaping + read-only guard), the bridge coordinator and the React shell.
const require = createRequire(import.meta.url);
const integrationRequire = createRequire(new URL('../../../../integrations/dsh-workbench/package.json', import.meta.url));
const bundle = integrationRequire('esbuild').buildSync({
  stdin: {
    contents: "export {OntologyKernelStudio} from './features/ontology/kernel/OntologyKernelStudio.tsx';export {buildStudioDocument,STUDIO_READ_ONLY_GUARD} from './features/ontology/kernel/studio/studio-document.ts';export {StudioKernelStore,StudioKernelError,serializeBoot,kernelCoreFromOntology,definitionFromOntology,seedState} from './features/ontology/kernel/studio/demo-bridge.ts';",
    resolveDir: fileURLToPath(new URL('../src', import.meta.url)),
    loader: 'tsx',
  },
  bundle: true, platform: 'node', format: 'cjs', write: false, external: ['react'], loader: {'.css': 'empty'},
});
let activeHooks;
const reactFacade = {
  ...React,
  useState: (...args) => activeHooks.useState(...args),
  useRef: (...args) => activeHooks.useRef(...args),
  useEffect: (...args) => activeHooks.useEffect(...args),
  useLayoutEffect: (...args) => activeHooks.useEffect(...args),
  useMemo: (factory, deps) => activeHooks.useMemo(factory, deps),
  useCallback: (fn, deps) => activeHooks.useMemo(() => fn, deps),
};
const compiled = {exports: {}};
compileFunction(bundle.outputFiles[0].text, ['require', 'module', 'exports'])(name => name === 'react' ? reactFacade : require(name), compiled, compiled.exports);
const {OntologyKernelStudio, buildStudioDocument, serializeBoot, StudioKernelStore, StudioKernelError, kernelCoreFromOntology, definitionFromOntology, seedState} = compiled.exports;

function mount(component, initialProps) {
  const slots = []; let cursor = 0, dirty = true, tree, props = initialProps, effects = [], mounted = true;
  const hooks = {
    useState(initial) {
      const i = cursor++;
      if (!slots[i]) slots[i] = {value: typeof initial === 'function' ? initial() : initial};
      const slot = slots[i];
      return [slot.value, next => { const value = typeof next === 'function' ? next(slot.value) : next; if (mounted && !Object.is(slot.value, value)) { slot.value = value; dirty = true; } }];
    },
    useRef(initial) { const i = cursor++; if (!slots[i]) slots[i] = {value: {current: initial}}; return slots[i].value; },
    useEffect(run, deps) { const i = cursor++, old = slots[i]; if (!old || !deps || deps.some((value, index) => !Object.is(value, old.deps[index]))) { const slot = {deps, cleanup: old?.cleanup}; slots[i] = slot; effects.push(() => { slot.cleanup?.(); slot.cleanup = run(); }); } },
    useMemo(factory, deps) { const i = cursor++, old = slots[i]; if (!old || !deps || deps.some((value, index) => !Object.is(value, old.deps[index]))) slots[i] = {deps, value: factory()}; return slots[i].value; },
  };
  function render() {
    dirty = false; cursor = 0; activeHooks = hooks;
    try { tree = component(props); } finally { activeHooks = undefined; }
    const pending = effects; effects = [];
    for (const effect of pending) effect();
    return tree;
  }
  render();
  async function waitFor(condition, {timeoutMs = 5000, label = 'component condition'} = {}) {
    const deadline = performance.now() + timeoutMs;
    while (mounted) {
      if (dirty) render();
      const result = condition(tree);
      if (result) return result;
      const remaining = deadline - performance.now();
      if (remaining <= 0) throw Error('Timed out waiting for ' + label);
      await new Promise(resolve => setTimeout(resolve, Math.min(5, remaining)));
    }
    throw Error('Component unmounted while waiting for ' + label);
  }
  return {get tree() { return tree; }, render, waitFor, unmount() { mounted = false; for (const slot of slots) slot?.cleanup?.(); }};
}
const elements = (tree, predicate, out = []) => {
  if (Array.isArray(tree)) { for (const item of tree) elements(item, predicate, out); return out; }
  if (!React.isValidElement(tree)) return out;
  if (predicate(tree)) out.push(tree);
  elements(tree.props.children, predicate, out);
  return out;
};
const findElement = (tree, predicate) => elements(tree, predicate)[0];
const textOf = tree => {
  if (typeof tree === 'string' || typeof tree === 'number') return String(tree);
  if (Array.isArray(tree)) return tree.map(textOf).join('');
  if (!React.isValidElement(tree)) return '';
  return textOf(tree.props.children);
};
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

function createMemoryKernel() {
  const records = new Map();
  const active = new Map();
  const commands = [];
  const events = [];
  const hooks = {onCommand: null};
  const key = (modelId, version) => `${modelId}\u0000${version}`;
  const clone = value => JSON.parse(JSON.stringify(value));
  const api = {
    models: async query => {
      events.push(['models', query.modelId]);
      const items = [...records.values()].filter(record => record.modelId === query.modelId).map(record => ({
        modelId: record.modelId, version: record.version, digest: record.digest, revision: record.revision, status: record.status,
        activeInModel: active.get(record.modelId) === record.version,
      }));
      return {engine: 'neo4j', dataRevision: '1', authorizationRevision: '1', items, pagination: {page: 1, pageSize: query.pageSize ?? 50, total: items.length, totalPages: 1}};
    },
    model: async (modelId, version, revision) => {
      const record = records.get(key(modelId, version));
      if (!record || (revision !== undefined && record.revision !== revision)) return null;
      return clone(record);
    },
    command: async command => {
      commands.push(clone(command));
      events.push(['command', command.kind, command.payload?.modelId, command.payload?.version]);
      if (hooks.onCommand) await hooks.onCommand(command);
      if (command.kind === 'saveModel') {
        const payload = command.payload;
        const existing = records.get(key(payload.modelId, payload.version));
        if ((existing && existing.revision !== command.expectedRevision) || (!existing && command.expectedRevision !== 0)) return {state: 'conflict', code: 'REVISION_CONFLICT'};
        const revision = (existing?.revision ?? 0) + 1;
        records.set(key(payload.modelId, payload.version), {modelId: payload.modelId, version: payload.version, revision, status: 'draft', definition: clone(payload), digest: 'a'.repeat(64)});
        events.push(['saved', payload.modelId, payload.version, revision]);
        return {state: 'committed', receipt: {revision, operationId: command.operationId}};
      }
      if (command.kind === 'publishModel') {
        const {modelId, version} = command.payload;
        const record = records.get(key(modelId, version));
        if (!record) return {state: 'rejected', code: 'MODEL_NOT_FOUND'};
        if (record.revision !== command.expectedRevision) return {state: 'conflict', code: 'REVISION_CONFLICT'};
        if (record.status !== 'draft') return {state: 'rejected', code: 'MODEL_IMMUTABLE'};
        record.status = 'published'; record.revision += 1; active.set(modelId, version);
        events.push(['published', modelId, version, record.revision]);
        return {state: 'committed', receipt: {revision: record.revision, operationId: command.operationId}};
      }
      return {state: 'rejected', code: 'UNSUPPORTED'};
    },
    operation: async () => null,
  };
  return {api, records, commands, events, hooks};
}

function createWindowStub() {
  const listeners = new Map();
  return {
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    emit(type, event) { for (const fn of listeners.get(type) ?? []) fn(event); },
  };
}

async function mountStudio(kernel, canWrite) {
  const view = mount(OntologyKernelStudio, {service: kernel.api, identityKey: `studio-test-${Math.random()}`, canWrite});
  const iframe = await view.waitFor(tree => findElement(tree, element => element.type === 'iframe'), {label: 'studio iframe'});
  return {view, iframe};
}
function attachWindow(view, iframe) {
  const fakeWindow = globalThis.window;
  iframe.ref.current = {contentWindow: fakeWindow};
  return message => fakeWindow.emit('message', {source: fakeWindow, data: message});
}
function stateFromFrame(frame) {
  const html = frame.props.srcDoc;
  const prefix = 'window.__METAONTO_BOOT__ = ';
  const start = html.indexOf(prefix) + prefix.length;
  const end = html.indexOf(';\n(function', start);
  assert.ok(start >= prefix.length && end > start, 'studio boot payload is embedded');
  return JSON.parse(JSON.parse(html.slice(start, end)).savedRaw);
}

test('studio boot payload keeps replacement patterns literal and is inserted once', () => {
  const raw = JSON.stringify({...seedState(), previewQuery: "价格 $& 优惠 $` 结束 $' $1 $$"});
  const html = buildStudioDocument(raw, false);
  assert.ok(!html.includes('__METAONTO_BOOT_JSON__'));
  assert.ok(html.includes(serializeBoot(raw, false)), 'the serialized boot JSON must not be expanded as a replacement pattern');
  assert.ok(!html.includes('id="oks-readonly-guard"'));
});

test('read-only studio guard blocks every storage mutation, keeps reads and shows a visible notice', () => {
  const html = buildStudioDocument(JSON.stringify(seedState()), true);
  const marker = '<script id="oks-readonly-guard">';
  const start = html.indexOf(marker);
  assert.ok(start >= 0);
  const bodyStart = start + marker.length;
  const script = html.slice(bodyStart, html.indexOf('</script>', bodyStart));
  const real = {data: {key: 'original'}, getItem(key) { return this.data[key] ?? null; }, setItem(key, value) { this.data[key] = String(value); }, removeItem(key) { delete this.data[key]; }, key(index) { return Object.keys(this.data)[index] ?? null; }, get length() { return Object.keys(this.data).length; }};
  const appended = [];
  const context = {
    window: {localStorage: real},
    document: {
      readyState: 'complete', documentElement: {dataset: {}}, body: {appendChild(element) { appended.push(element); }}, getElementById() { return null; },
      createElement(tag) { return {tagName: tag, style: {}, attributes: {}, setAttribute(name, value) { this.attributes[name] = value; }, textContent: ''}; },
    },
  };
  runInNewContext(script, createContext(context));
  assert.equal(context.window.__METAONTO_READONLY__, true);
  assert.equal(context.window.localStorage.getItem('key'), 'original');
  context.window.localStorage.setItem('key', 'changed');
  context.window.localStorage.removeItem('key');
  context.window.localStorage.clear();
  assert.deepEqual(real.data, {key: 'original'});
  assert.equal(context.window.localStorage.length, 1);
  assert.equal(context.document.documentElement.dataset.oksReadOnly, 'true');
  assert.equal(appended.length, 1);
  assert.equal(appended[0].id, 'oks-readonly-banner');
  assert.equal(appended[0].attributes.role, 'status');
  assert.match(appended[0].textContent, /只读模式/);
});

test('kernel projection keeps typed properties and losslessly preserves the studio snapshot', () => {
  const ontology = {
    id: 'ontology-sample', displayName: '示例本体', versionState: {active: 'v1.0.0', draft: 'v1.1.0-draft'},
    objectTypes: [{id: 'ot-device', apiName: 'Device', displayName: '设备', description: '设备对象', properties: [
      {id: 'p-status', apiName: 'status', displayName: '状态', dataType: 'enum', required: true, description: '运行状态', enumValues: ['运行中', '故障'], targetObjectId: null},
      {id: 'p-line', apiName: 'line', displayName: '产线', dataType: 'reference', required: false, description: '所属产线', enumValues: [], targetObjectId: 'ot-line'},
    ]}],
    relations: [{id: 'r-line', displayName: '所属产线', sourceObjectId: 'ot-device', targetObjectId: 'ot-line', cardinality: 'many-to-one', description: '设备归属产线'}],
  };
  const core = kernelCoreFromOntology(ontology);
  assert.equal(core.objectTypes[0].key, 'Device');
  assert.equal(core.objectTypes[0].properties[0].kind, 'enum');
  assert.equal(core.objectTypes[0].properties[0].required, true);
  assert.equal(core.objectTypes[0].properties[1].kind, 'reference');
  assert.deepEqual(core.relationTypes[0].roles.map(role => role.max), [1_000_000, 1]);
  const definition = definitionFromOntology(ontology, 'v1.1.0-draft', 'v1.0.0', 'v1.1.0-draft');
  assert.equal(definition.version, 'v1.1.0-draft');
  assert.deepEqual(definition.sections.demoOntology.objectTypes[0].properties[0].enumValues, ['运行中', '故障']);
  assert.equal(definition.sections.demoOntology.objectTypes[0].properties[1].targetObjectId, 'ot-line');
  assert.equal(definition.sections.demoStudio.displayActiveVersion, 'v1.0.0');
});

function bridgeSession() {
  const ontology = {id: 'ontology-a', displayName: 'A', objectTypes: [{id: 'ot-a', displayName: 'A', properties: []}], relations: [], versionState: {active: 'v1.0.0', draft: 'v1.1.0-draft'}};
  return {
    ontology,
    session: {state: {schemaVersion: 4, view: 'catalog', activeOntologyId: null, activeTab: 'overview', activeObjectId: null, activeObjectTab: 'properties', expandedDomains: [], expandedOntologies: [], previewQuery: '', ontologies: [ontology]}, meta: {'ontology-a': {modelId: 'ontology-a', activeVersion: 'v1.0.0', activeRevision: 1, draftVersion: 'v1.1.0-draft', draftRevision: 2, displayActive: 'v1.0.0', displayDraft: 'v1.1.0-draft'}}},
  };
}

test('bridge rejects incomplete, duplicate, unknown or malformed snapshots before touching the kernel', async () => {
  const {session, ontology} = bridgeSession();
  const calls = [];
  const service = {command: async command => { calls.push(command); return {state: 'committed', receipt: {revision: 3}}; }};
  const store = new StudioKernelStore(session);
  const attempt = raw => store.accept(typeof raw === 'string' ? raw : JSON.stringify(raw), service);
  const invalidJson = await attempt('{').catch(error => error);
  assert.equal(invalidJson.code, 'INVALID_STATE');
  const nullPayload = await attempt('null').catch(error => error);
  assert.equal(nullPayload.code, 'INVALID_STATE');
  const missing = await attempt({...session.state, ontologies: []}).catch(error => error);
  assert.equal(missing.code, 'INVALID_STATE'); assert.match(missing.message, /缺少本体/);
  const duplicate = await attempt({...session.state, ontologies: [ontology, ontology]}).catch(error => error);
  assert.equal(duplicate.code, 'INVALID_STATE'); assert.match(duplicate.message, /重复出现/);
  const unknown = await attempt({...session.state, ontologies: [...session.state.ontologies, {...ontology, id: 'ontology-unknown'}]}).catch(error => error);
  assert.equal(unknown.code, 'UNKNOWN_ONTOLOGY');
  const noVersions = await attempt({...session.state, ontologies: [{...ontology, versionState: {}}]}).catch(error => error);
  assert.equal(noVersions.code, 'INVALID_VERSION');
  assert.equal(calls.length, 0);
  assert.equal(store.current.state.ontologies.length, 1);
});

test('bridge saves drafts, publishes continuous versions and keeps view-only changes in memory', async () => {
  const {session, ontology} = bridgeSession();
  const commands = [];
  let revision = 2;
  const service = {command: async command => { commands.push(command); return {state: 'committed', receipt: {revision: ++revision, operationId: command.operationId}}; }};
  const store = new StudioKernelStore(session);
  const viewOnly = await store.accept(JSON.stringify({...session.state, view: 'guide'}), service);
  assert.deepEqual(viewOnly, {changed: false, published: false});
  assert.equal(commands.length, 0);
  assert.equal(store.current.state.view, 'guide');
  const edited = {...ontology, displayName: 'A2'};
  const saved = await store.accept(JSON.stringify({...session.state, ontologies: [edited]}), service);
  assert.deepEqual(saved, {changed: true, published: false});
  assert.equal(commands.length, 1);
  assert.equal(commands[0].kind, 'saveModel');
  assert.equal(commands[0].expectedRevision, 2);
  assert.equal(commands[0].payload.version, 'v1.1.0-draft');
  assert.equal(commands[0].payload.sections.demoOntology.displayName, 'A2');
  assert.equal(store.current.meta['ontology-a'].draftRevision, 3);
  const publishedOntology = {...edited, displayName: 'A3', versionState: {active: 'v1.1.0', draft: 'v1.2.0-draft'}};
  const published = await store.accept(JSON.stringify({...session.state, ontologies: [publishedOntology]}), service);
  assert.deepEqual(published, {changed: true, published: true});
  assert.deepEqual(commands.slice(1).map(command => command.kind), ['publishModel', 'saveModel']);
  assert.equal(commands[1].expectedRevision, 3);
  assert.equal(commands[1].payload.version, 'v1.1.0-draft');
  assert.equal(commands[2].expectedRevision, 0);
  assert.equal(commands[2].payload.version, 'v1.2.0-draft');
  assert.equal(store.current.meta['ontology-a'].activeRevision, 4);
  assert.equal(store.current.meta['ontology-a'].displayActive, 'v1.1.0');
  assert.equal(store.current.meta['ontology-a'].draftVersion, 'v1.2.0-draft');
  assert.equal(store.current.meta['ontology-a'].draftRevision, 5);
  assert.equal(store.current.state.ontologies[0].versionState.active, 'v1.1.0');
  assert.equal(store.current.state.ontologies[0].versionState.draft, 'v1.2.0-draft');
  const discontinuous = await store.accept(JSON.stringify({...session.state, ontologies: [{...publishedOntology, versionState: {active: 'v1.2.0', draft: 'v2.0.0-draft'}}]}), service).catch(error => error);
  assert.equal(discontinuous.code, 'INVALID_VERSION');
  assert.equal(commands.length, 3);
});

test('read-only studio iframe is guarded and the shell drops its save messages', async t => {
  const previousWindow = globalThis.window;
  const fakeWindow = createWindowStub();
  globalThis.window = fakeWindow;
  t.after(() => { if (previousWindow === undefined) delete globalThis.window; else globalThis.window = previousWindow; });
  const kernel = createMemoryKernel();
  const {view, iframe} = await mountStudio(kernel, false);
  try {
    const emit = attachWindow(view, iframe);
    assert.ok(iframe.props.srcDoc.includes('id="oks-readonly-guard"'));
    const before = kernel.commands.length;
    emit({source: 'metaonto-studio', type: 'save', payload: '{"schemaVersion":4,"ontologies":[]}'});
    await delay(30); view.render();
    assert.equal(kernel.commands.length, before);
    assert.equal(elements(view.tree, element => String(element.props?.className).includes('oks-error')).length, 0);
  } finally { view.unmount(); }
});

test('studio shows a saving notice immediately, then the persisted draft notice', async t => {
  const previousWindow = globalThis.window;
  const fakeWindow = createWindowStub();
  globalThis.window = fakeWindow;
  t.after(() => { if (previousWindow === undefined) delete globalThis.window; else globalThis.window = previousWindow; });
  const kernel = createMemoryKernel();
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const {view, iframe} = await mountStudio(kernel, true);
  try {
    const emit = attachWindow(view, iframe);
    kernel.hooks.onCommand = async command => { if (command.kind === 'saveModel') await gate; };
    const raw = stateFromFrame(iframe); raw.ontologies[0].displayName = '设备运营本体·已保存';
    emit({source: 'metaonto-studio', type: 'save', payload: JSON.stringify(raw)});
    await view.waitFor(tree => textOf(tree).includes('正在保存到本体内核'), {label: 'saving notice while first save is pending'});
    release();
    await view.waitFor(tree => textOf(tree).includes('草稿已保存到本体内核'), {label: 'saved notice after kernel commit'});
    assert.equal(kernel.commands.at(-1).kind, 'saveModel');
    assert.equal(kernel.commands.at(-1).payload.sections.demoOntology.displayName, '设备运营本体·已保存');
  } finally { kernel.hooks.onCommand = null; view.unmount(); }
});

test('manual reload waits for an in-flight save and renders the committed kernel state', async t => {
  const previousWindow = globalThis.window;
  const fakeWindow = createWindowStub();
  globalThis.window = fakeWindow;
  t.after(() => { if (previousWindow === undefined) delete globalThis.window; else globalThis.window = previousWindow; });
  const kernel = createMemoryKernel();
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const {view, iframe} = await mountStudio(kernel, true);
  try {
    const emit = attachWindow(view, iframe);
    kernel.commands.length = 0; kernel.events.length = 0;
    kernel.hooks.onCommand = async command => { if (command.kind === 'saveModel') await gate; };
    const raw = stateFromFrame(iframe); raw.ontologies[0].displayName = '设备运营本体·并发保存';
    emit({source: 'metaonto-studio', type: 'save', payload: JSON.stringify(raw)});
    await view.waitFor(() => kernel.commands.length === 1, {label: 'in-flight save command'});
    emit({source: 'metaonto-studio', type: 'reset'});
    await delay(40); view.render();
    assert.equal(kernel.events.filter(event => event[0] === 'models').length, 0, 'reload must not read the kernel while a save is still in flight');
    release();
    const nextFrame = await view.waitFor(tree => {
      const frame = findElement(tree, element => element.type === 'iframe');
      return frame && frame.props.srcDoc.includes('设备运营本体·并发保存') ? frame : null;
    }, {label: 'reloaded iframe with saved definition'});
    assert.ok(nextFrame);
    assert.deepEqual(kernel.commands.map(command => command.kind), ['saveModel']);
    const savedAt = kernel.events.findIndex(event => event[0] === 'saved');
    assert.ok(savedAt > 0, 'the save must commit before the reload reads');
    assert.equal(kernel.events.slice(0, savedAt).filter(event => event[0] === 'models').length, 0);
    assert.ok(kernel.events.slice(savedAt + 1).some(event => event[0] === 'models'));
    assert.equal(elements(view.tree, element => String(element.props?.className).includes('oks-error')).length, 0);
  } finally { kernel.hooks.onCommand = null; view.unmount(); }
});
