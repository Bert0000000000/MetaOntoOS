import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {compileFunction} from 'node:vm';
import React from 'react';
import {dataText, findDataElement} from './data-component-driver.mjs';
import {canonicalModelDigest} from '../src/services/model-contract-validation.ts';

/**
 * Lifecycle studio regression tests for defects found by the real-browser full-lifecycle E2E
 * (integrations/dsh-workbench/scripts/test-ontology-full-lifecycle-browser.mjs):
 *
 * R1 (dialog cancel): every studio dialog's “取消” button dispatches a non-bubbling keydown named
 *     Escape on `document`. ModalDialog only listened on `window`, so the event never reached the
 *     handler and every cancel button was dead. (Reproduced in browser by probe-cancel.mjs.)
 * R2 (interface inheritance): Chinese property names normalize to an empty ASCII key, so the
 *     automatic fallback key is `property_<list length + 1>` in BOTH the object and the interface
 *     scope. `toggleInterface` skipped any interface property whose key already existed on the
 *     object, so ticking “implement interface” recorded `implements` but silently inherited zero
 *     properties (checkbox checked, object list “3 属性 · 1 接口”, property table 3 rows).
 * R3 (key reuse after removal): fallback keys derived from `properties.length + 1` collide again
 *     after a middle property is removed, so adding a differently named property was rejected as
 *     “同名或同 key”.
 */
const STAMP = '2026-12-22T00:00:00.000Z';

/* Minimal hook-preserving renderer for the lifecycle studio.
 * model-workspace-component-driver keeps ONE flat hook-slot array for the whole tree, so when a dialog
 * unmounts its leftover slots shift into the next child component (state from the closed “新建本体” dialog
 * bled into the property form's `type` slot, turning the ontology name into a property type). React keeps
 * hooks per component instance; this renderer keys instances by tree path and mirrors the driver's
 * synchronous setState + waitFor + effect scheduling so dialogs, forms and panels keep independent state. */
const integrationRequire = createRequire(new URL('../../../../integrations/dsh-workbench/package.json', import.meta.url));
const workbenchRequire = createRequire(new URL('../package.json', import.meta.url));
const studioBundle = integrationRequire('esbuild').buildSync({stdin:{contents:"export {OntologyLifecycleStudio} from './features/ontology/kernel/OntologyLifecycleStudio.tsx';",resolveDir:fileURLToPath(new URL('../src', import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,external:['react']});

function createStudioRenderer() {
  const instances = new Map();
  let current = null, dirty = true, mounted = true, lastTree = null, rootProps = null, idSeq = 0, pendingEffects = [];
  const fakeUI = {Button: 'button', Input: 'input', Modal: 'dialog', Icon: 'span'};
  const react = {...React,
    useState(initial) { const inst = current, index = inst.index++, hooks = inst.hooks; if (!(index in hooks)) hooks[index] = {value: typeof initial === 'function' ? initial() : initial}; const slot = hooks[index]; return [slot.value, next => { if (!mounted) return; const value = typeof next === 'function' ? next(slot.value) : next; if (!Object.is(slot.value, value)) { slot.value = value; dirty = true; } }]; },
    useRef(initial) { const inst = current, index = inst.index++; if (!(index in inst.hooks)) inst.hooks[index] = {value: {current: initial}}; return inst.hooks[index].value; },
    useEffect(run, deps) { const inst = current, index = inst.index++, old = inst.hooks[index]; if (!old || !deps || deps.some((value, i) => !Object.is(value, old.deps?.[i]))) { const slot = {deps, cleanup: old?.cleanup}; inst.hooks[index] = slot; pendingEffects.push({slot, run}); } },
    useMemo(factory, deps) { const inst = current, index = inst.index++, old = inst.hooks[index]; if (!old || !deps || deps.some((value, i) => !Object.is(value, old.deps?.[i]))) inst.hooks[index] = {deps, value: factory()}; return inst.hooks[index].value; },
    useCallback(fn, deps) { return react.useMemo(() => fn, deps); },
    useReducer(reducer, initial) { const [state, setState] = react.useState(initial); return [state, action => setState(previous => reducer(previous, action))]; },
    useId() { const inst = current, index = inst.index++; if (!(index in inst.hooks)) inst.hooks[index] = {value: 'studio-test-' + (++idSeq)}; return inst.hooks[index].value; },
    useContext() { return fakeUI; },
  };
  react.useLayoutEffect = react.useEffect;
  const compiledModule = {exports: {}};
  compileFunction(studioBundle.outputFiles[0].text, ['require', 'module', 'exports'])(name => name === 'react' ? react : workbenchRequire(name), compiledModule, compiledModule.exports);
  const Studio = compiledModule.exports.OntologyLifecycleStudio;
  const flatten = (children, out) => { if (Array.isArray(children)) { for (const child of children) flatten(child, out); } else if (children !== null && children !== undefined && typeof children !== 'boolean') out.push(children); return out; };
  function renderChildren(children, basePath, out) {
    const flat = flatten(children, []);
    flat.forEach((child, index) => {
      if (typeof child === 'string' || typeof child === 'number') { out.push(String(child)); return; }
      if (!child || typeof child !== 'object') return;
      if (!child.$$typeof) { out.push(child); return; }
      const path = basePath + '/' + (child.key !== null && child.key !== undefined ? 'k:' + String(child.key) : index);
      const rendered = renderElement(child, path);
      if (Array.isArray(rendered)) out.push(...rendered); else out.push(rendered);
    });
  }
  function renderElement(element, path) {
    if (typeof element.type === 'function') {
      let inst = instances.get(path);
      if (!inst || inst.type !== element.type) { inst = {type: element.type, hooks: [], index: 0}; instances.set(path, inst); }
      const saved = current; current = inst; inst.index = 0;
      let output;
      try { output = element.type(element.props); } finally { current = saved; }
      const out = []; renderChildren(output, path, out); return out;
    }
    if (element.type === React.Fragment || typeof element.type === 'symbol') { const out = []; renderChildren(element.props.children, path, out); return out; }
    const rendered = []; renderChildren(element.props.children, path, rendered);
    return React.cloneElement(element, {children: rendered});
  }
  function render() {
    for (let pass = 0; pass < 60; pass++) {
      dirty = false; pendingEffects = [];
      const out = []; renderChildren(React.createElement(Studio, rootProps), 'root', out);
      lastTree = out.length === 1 ? out[0] : out;
      const effects = pendingEffects; pendingEffects = [];
      for (const effect of effects) { effect.slot.cleanup?.(); effect.slot.cleanup = effect.run() ?? undefined; }
      if (!dirty) break;
    }
    return lastTree;
  }
  return {
    get tree() { return lastTree; },
    render(next = rootProps) { rootProps = next; return render(); },
    async waitFor(condition, {timeoutMs = 5000, label = 'component condition'} = {}) {
      const deadline = performance.now() + timeoutMs;
      while (mounted) {
        if (dirty) render();
        if (condition(lastTree)) return lastTree;
        const remaining = deadline - performance.now();
        if (remaining <= 0) throw Error('Timed out waiting for ' + label);
        await new Promise(resolve => setTimeout(resolve, Math.min(5, remaining)));
      }
      throw Error('Component unmounted while waiting for ' + label);
    },
    async flush() { for (let i = 0; i < 40; i++) { await new Promise(resolve => setImmediate(resolve)); if (dirty) render(); } return lastTree; },
    unmount() { mounted = false; for (const inst of instances.values()) for (const slot of inst.hooks) { if (typeof slot?.cleanup === 'function') { try { slot.cleanup(); } catch {} } } },
  };
}

/* ModalDialog subscribes to keydown on window (and its 取消 button dispatches Escape on document). A faithful
 * DOM-less event model is required: dispatching on document does NOT reach window unless `bubbles` is true. */
class FakeTarget {
  constructor(parent = null) { this.parent = parent; this.listeners = new Map(); this.log = []; }
  addEventListener(type, fn) { if (!this.listeners.has(type)) this.listeners.set(type, new Set()); this.listeners.get(type).add(fn); }
  removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); }
  dispatchEvent(event) {
    const hit = [];
    let node = this;
    while (node) {
      hit.push(node === doc ? 'document' : 'window');
      for (const fn of [...(node.listeners.get(event.type) ?? [])]) fn(event);
      if (!event.bubbles) break;
      node = node.parent;
    }
    this.log.push({type: event.type, key: event.key, bubbles: !!event.bubbles, hit});
    return true;
  }
}
class FakeKeyboardEvent { constructor(type, init = {}) { this.type = type; this.key = init.key; this.bubbles = !!init.bubbles; } }
const win = new FakeTarget(), doc = new FakeTarget(win);
const previousGlobals = {window: globalThis.window, document: globalThis.document, hadKeyboardEvent: 'KeyboardEvent' in globalThis, keyboardEvent: globalThis.KeyboardEvent};
Object.defineProperty(globalThis, 'window', {value: win, configurable: true, writable: true});
Object.defineProperty(globalThis, 'document', {value: doc, configurable: true, writable: true});
Object.defineProperty(globalThis, 'KeyboardEvent', {value: FakeKeyboardEvent, configurable: true, writable: true});
test.after(() => {
  if (previousGlobals.window === undefined) delete globalThis.window; else globalThis.window = previousGlobals.window;
  if (previousGlobals.document === undefined) delete globalThis.document; else globalThis.document = previousGlobals.document;
  if (previousGlobals.hadKeyboardEvent) globalThis.KeyboardEvent = previousGlobals.keyboardEvent; else delete globalThis.KeyboardEvent;
});
const collect = (tree, predicate, out = []) => {
  if (Array.isArray(tree)) { for (const item of tree) collect(item, predicate, out); return out; }
  if (!tree || typeof tree !== 'object' || !tree.props) return out;
  if (predicate(tree)) out.push(tree);
  collect(tree.props.children, predicate, out); collect(tree.props.footer, predicate, out);
  return out;
};
const contains = (node, predicate) => collect(node, predicate).length > 0;
const firstData = (view, name) => findDataElement(view.tree, element => element.props?.['data-ols'] === name);
const tabButton = (view, name) => collect(view.tree, element => element.props?.['data-ols-tab'] === name)[0];
const dialogOf = view => collect(view.tree, element => element.props?.role === 'dialog')[0];
const inputByAria = (view, label) => collect(view.tree, element => (element.type === 'input' || element.type === 'textarea' || element.type === 'select') && element.props?.['aria-label'] === label)[0];
const formWith = (view, dataOl) => collect(view.tree, element => element.type === 'form').find(form => contains(form.props.children, node => node.props?.['data-ols'] === dataOl));
const buttonByText = (view, label) => collect(view.tree, element => element.type === 'button' && dataText(element) === label)[0];
const pageDir = (all, query = {}) => {
  const page = query.page ?? 1, pageSize = query.pageSize ?? 20, start = (page - 1) * pageSize, items = all.slice(start, start + pageSize);
  return {engine: 'neo4j', dataRevision: '1', authorizationRevision: 'auth', items, pagination: {page, pageSize, total: all.length, totalPages: Math.max(1, Math.ceil(all.length / pageSize))}};
};
const makeService = ({items = [], records = {}} = {}) => {
  const store = new Map(Object.entries(records)), sent = [];
  const service = {
    models: async (query = {}) => pageDir(items.filter(item => !query.modelId || item.modelId === query.modelId), query),
    model: async (modelId, version, revision) => {
      const record = store.get(`${modelId}@${version}`);
      if (!record) return null;
      if (revision !== undefined && record.revision !== revision) return null;
      return structuredClone(record);
    },
    command: async command => {
      sent.push(structuredClone(command));
      if (command.kind !== 'saveModel') throw Error('unexpected command ' + command.kind);
      const definition = structuredClone(command.payload), revision = command.expectedRevision + 1;
      const record = {definition, revision, status: 'draft', digest: await canonicalModelDigest(definition)};
      store.set(`${definition.modelId}@${definition.version}`, record);
      return {state: 'committed', operationId: command.operationId, receipt: {kind: 'saveModel', entityId: definition.modelId, revision}};
    },
  };
  return {service, sent};
};
const mountStudio = service => { const view = createStudioRenderer(); view.render({service, identityKey: 'account-a'}); return view; };
const change = (view, element, value) => { element.props.onChange({target: {value}}); view.render(); };

/** Open the catalog from a clean fake service and create a new ontology through the real dialog. */
const createOntology = async (view, {name = '生命周期回归本体', modelId = 'ontology-lifecycle-regression', objectName = '研发项目'} = {}) => {
  await view.waitFor(() => !!firstData(view, 'new-ontology'), {label: 'catalog rendered'});
  firstData(view, 'new-ontology').props.onClick();
  view.render();
  const dialog = dialogOf(view);
  assert.ok(dialog, 'new ontology dialog opens');
  const inputs = collect(dialog, element => element.type === 'input' || element.type === 'textbox' || element.type === 'textarea');
  const byPlaceholder = placeholder => inputs.find(input => input.props?.placeholder === placeholder);
  assert.ok(byPlaceholder('例如：设备运维本体'), 'dialog renders the ontology name field');
  change(view, byPlaceholder('例如：设备运维本体'), name);
  change(view, byPlaceholder('ontology-equipment-ops'), modelId);
  change(view, byPlaceholder('例如：设备'), objectName);
  const form = formWith(view, 'create-ontology-submit');
  assert.ok(form, 'dialog exposes the create form');
  form.props.onSubmit({preventDefault() {}});
  await view.waitFor(() => !!firstData(view, 'workspace') && !!tabButton(view, 'objects'), {label: 'new ontology workspace opened'});
};
const openTab = (view, name) => { tabButton(view, name).props.onClick(); view.render(); };
const fieldById = (scope, id) => collect(scope, element => element.props?.id === id)[0];
const propertyForm = (view, dataOl) => collect(view.tree, element => element.type === 'form' && element.props?.['data-ols'] === dataOl)[0];
/** Add an object property through the real contract dialog. Since the modeling contract now requires
 * an explicit identifier, the key is supplied by the caller; the legacy fallback-collision scenarios
 * below use the same key values the old automatic fallback produced, so their business assertions stay intact. */
const addPropertyViaForm = (view, name, {required = false, key} = {}) => {
  firstData(view, 'add-property').props.onClick();
  view.render();
  assert.ok(dialogOf(view), 'object property dialog opens');
  const nameInput = fieldById(dialogOf(view), 'add-property-new-name');
  const keyInput = fieldById(dialogOf(view), 'add-property-new-key');
  assert.ok(nameInput && keyInput, 'object property dialog renders the name and key fields');
  change(view, nameInput, name);
  change(view, fieldById(dialogOf(view), 'add-property-new-key'), key);
  // The object property dialog owns 必填 and 主键 checkboxes; the legacy scenarios only vary 必填.
  const requiredBox = collect(dialogOf(view), element => element.type === 'input' && element.props?.type === 'checkbox')[0];
  assert.ok(requiredBox, 'property form exposes the 必填 checkbox');
  if (!!requiredBox.props.checked !== required) { requiredBox.props.onChange({target: {checked: required}}); view.render(); }
  const form = propertyForm(view, 'add-property');
  assert.ok(form, 'object property contract form renders');
  form.props.onSubmit({preventDefault() {}});
  view.render();
  assert.equal(dialogOf(view), undefined, 'a valid property closes the contract dialog');
};
const propertyRows = view => collect(view.tree, element => element.type === 'tr').map(row => dataText(row)).filter(text => text.trim().length > 0 && !text.startsWith('名称key类型'));

test('R1 studio dialog 取消 button closes the dialog through the same Escape path as a real key press', async () => {
  win.log.length = 0; doc.log.length = 0;
  const {service} = makeService();
  const view = mountStudio(service);
  try {
    await view.waitFor(() => !!firstData(view, 'new-ontology'), {label: 'catalog rendered'});
    firstData(view, 'new-ontology').props.onClick();
    view.render();
    assert.ok(dialogOf(view), 'dialog is open before pressing cancel');
    assert.equal(dialogOf(view).props['aria-label'], '新建本体容器');
    const cancel = buttonByText(view, '取消');
    assert.ok(cancel, 'dialog renders the cancel button');
    cancel.props.onClick();
    view.render();
    assert.equal(dialogOf(view), undefined, 'clicking 取消 must close the dialog (before the fix the non-bubbling document-dispatched Escape never reached the window listener)');
    // A real Escape keydown bubbles from the focused element through document to window; it must still close.
    firstData(view, 'new-ontology').props.onClick();
    view.render();
    assert.ok(dialogOf(view), 'dialog re-opens');
    doc.dispatchEvent(new FakeKeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
    view.render();
    assert.equal(dialogOf(view), undefined, 'a real bubbling Escape key press still closes the dialog');
  } finally {
    view.unmount();
  }
});

test('R2 implementing an interface inherits its Chinese-named property even when fallback keys collide with existing object properties', async () => {
  const {service, sent} = makeService();
  const view = mountStudio(service);
  try {
    await createOntology(view);
    openTab(view, 'objects');
    assert.ok(inputByAria(view, '对象类型名称'), 'initial object is selected');
    addPropertyViaForm(view, '项目编号', {required: true, key: 'property_1'});
    addPropertyViaForm(view, '项目预算', {key: 'property_2'});
    addPropertyViaForm(view, '项目阶段', {required: true, key: 'property_3'});
    let rows = propertyRows(view);
    assert.equal(rows.length, 3, 'three own properties are added: ' + JSON.stringify(rows));
    assert.match(rows[0], /property_1/);
    assert.match(rows[2], /property_3/);

    // Interface with one Chinese-named property whose explicit key is property_1, colliding with the own property key.
    openTab(view, 'interfaces');
    firstData(view, 'add-interface').props.onClick(); view.render();
    const ifaceDialog = dialogOf(view);
    assert.ok(ifaceDialog, 'interface dialog opens');
    const ifaceName = collect(ifaceDialog, element => element.type === 'input' && element.props?.placeholder === '例如：可维护、可调度')[0];
    const ifaceDesc = collect(ifaceDialog, element => element.type === 'textarea' && String(element.props?.placeholder || '').startsWith('实现该接口'))[0];
    assert.ok(ifaceName && ifaceDesc, 'interface dialog renders its wrapped-labelled fields');
    change(view, ifaceName, '可评审');
    change(view, ifaceDesc, '可评审对象共享的评审属性约定。');
    formWith(view, 'create-interface-submit').props.onSubmit({preventDefault() {}});
    await view.waitFor(() => !!firstData(view, 'add-interface-property'), {label: 'new interface selected'});
    firstData(view, 'add-interface-property').props.onClick(); view.render();
    const interfacePropertyDialog = dialogOf(view);
    assert.ok(interfacePropertyDialog, 'interface property dialog opens');
    change(view, fieldById(interfacePropertyDialog, 'add-interface-property-new-name'), '评审状态');
    change(view, fieldById(dialogOf(view), 'add-interface-property-new-key'), 'property_1');
    const interfaceRequired = collect(dialogOf(view), element => element.type === 'input' && element.props?.type === 'checkbox')[0];
    assert.ok(interfaceRequired, 'interface property dialog exposes 必填');
    interfaceRequired.props.onChange({target: {checked: true}});
    view.render();
    propertyForm(view, 'add-interface-property').props.onSubmit({preventDefault() {}});
    view.render();
    assert.ok(propertyRows(view).some(row => row.includes('评审状态')), 'interface owns 评审状态');

    // Back to the object: tick “implement interface”.
    openTab(view, 'objects');
    const ifaceLabel = () => collect(view.tree, element => element.props?.className === 'ols-check' && dataText(element).includes('可评审'))[0];
    assert.ok(ifaceLabel(), 'object detail lists the interface to implement');
    assert.match(dataText(ifaceLabel()), /可评审/);
    const checkbox = collect(ifaceLabel(), element => element.type === 'input' && element.props?.type === 'checkbox')[0];
    assert.equal(checkbox.props.checked, false, 'interface not yet implemented');
    checkbox.props.onChange({target: {checked: true}});
    view.render();

    rows = propertyRows(view);
    assert.equal(rows.length, 4, 'own 3 properties + 1 inherited property; before the fix the inherited row was silently dropped: ' + JSON.stringify(rows));
    const inherited = rows.find(row => row.includes('评审状态'));
    assert.ok(inherited, '评审状态 row is rendered');
    assert.match(inherited, /接口约定/, 'inherited property is marked as interface-origin');
    assert.match(inherited, /是/, 'inherited required flag comes from the interface');
    const implemented = ifaceLabel();
    assert.equal(collect(implemented, element => element.type === 'input' && element.props?.type === 'checkbox')[0].props.checked, true, 'implements stays recorded');

    // Save and inspect the exact payload that would be sent to the kernel.
    firstData(view, 'save').props.onClick();
    try {
      await view.waitFor(() => sent.length === 1 && !!firstData(view, 'notice') && dataText(firstData(view, 'notice')).includes('修订 1'), {label: 'draft saved'});
    } catch (error) {
      const err = firstData(view, 'error');
      throw new Error(error.message + ' | sent=' + sent.length + ' | notice=' + (firstData(view, 'notice') ? dataText(firstData(view, 'notice')) : 'none') + ' | error=' + (err ? dataText(err) : 'none') + ' | saveDisabled=' + firstData(view, 'save').props.disabled + ' | status=' + (firstData(view, 'status') ? dataText(firstData(view, 'status')) : 'none'));
    }
    const object = sent[0].payload.sections.source.working.objects[0];
    const iface = sent[0].payload.sections.source.working.interfaces[0];
    const keys = object.properties.map(property => property.key);
    assert.equal(new Set(keys).size, keys.length, 'object property keys must stay unique after inheritance: ' + JSON.stringify(keys));
    const savedInherited = object.properties.find(property => property.name === '评审状态');
    assert.ok(savedInherited, 'inherited property is part of the persisted working model');
    assert.equal(savedInherited.origin, `interface:${iface.id}`, 'inherited origin is persisted with its owning interface so it remains removable after readback');
    assert.equal(savedInherited.key, 'property_1_2', 'colliding inherited key is derived deterministically instead of overwriting the own property key');
    assert.equal(savedInherited.type, 'string', 'inherited type comes from the interface');
    assert.equal(savedInherited.required, true, 'inherited required flag comes from the interface');
    const ownFirst = object.properties.find(property => property.name === '项目编号');
    assert.equal(ownFirst.key, 'property_1', 'existing own property key is preserved');
    assert.equal(ownFirst.type, 'string', 'own property type comes from the property form default');
    assert.equal(iface.name, '可评审');
    assert.equal(iface.properties[0].key, 'property_1', 'interface keeps its own agreed key');
    assert.equal(iface.properties[0].name, '评审状态');

    // Un-ticking removes the inherited property but keeps own properties.
    openTab(view, 'objects');
    const checkAgain = () => collect(view.tree, element => element.props?.className === 'ols-check' && dataText(element).includes('可评审'))[0];
    collect(checkAgain(), element => element.type === 'input' && element.props?.type === 'checkbox')[0].props.onChange({target: {checked: false}});
    view.render();
    assert.ok(firstData(view, 'confirm-dialog'), 'removing interface implementations asks for confirmation');
    firstData(view, 'confirm-cancel').props.onClick();
    view.render();
    assert.equal(collect(checkAgain(), element => element.type === 'input' && element.props?.type === 'checkbox')[0].props.checked, true, 'cancelling keeps the interface implemented');
    rows = propertyRows(view);
    assert.equal(rows.length, 4, 'cancelling keeps inherited properties: ' + JSON.stringify(rows));
    collect(checkAgain(), element => element.type === 'input' && element.props?.type === 'checkbox')[0].props.onChange({target: {checked: false}});
    view.render();
    assert.ok(firstData(view, 'confirm-dialog'), 'second un-tick attempt asks for confirmation again');
    firstData(view, 'confirm-accept').props.onClick();
    view.render();
    assert.equal(dialogOf(view), undefined, 'confirming closes the confirmation dialog');
    rows = propertyRows(view);
    assert.equal(rows.length, 3, 'un-implementing removes inherited rows only');
    assert.equal(rows.some(row => row.includes('评审状态')), false);
  } finally { view.unmount(); }
});

test('R3 adding a differently named property after removing a middle property is not rejected as a key collision', async () => {
  const {service} = makeService();
  const view = mountStudio(service);
  try {
    await createOntology(view, {modelId: 'ontology-lifecycle-regression-key'});
    openTab(view, 'objects');
    addPropertyViaForm(view, '项目编号', {required: true, key: 'property_1'});
    addPropertyViaForm(view, '项目预算', {key: 'property_2'});
    addPropertyViaForm(view, '项目阶段', {required: true, key: 'property_3'});
    assert.equal(propertyRows(view).length, 3);
    // remove the middle property (key property_2)
    const middleRow = () => collect(view.tree, element => element.type === 'tr').find(row => dataText(row).includes('项目预算'));
    assert.ok(middleRow(), 'middle property row exists');
    const removeButton = collect(middleRow(), element => element.type === 'button' && dataText(element) === '移除')[0];
    assert.ok(removeButton, 'middle property exposes remove');
    removeButton.props.onClick();
    view.render();
    assert.ok(firstData(view, 'confirm-dialog'), 'removing a property asks for confirmation');
    firstData(view, 'confirm-cancel').props.onClick();
    view.render();
    assert.equal(propertyRows(view).length, 3, 'cancelling the confirmation keeps 项目预算: ' + JSON.stringify(propertyRows(view)));
    assert.ok(middleRow(), 'cancelled removal keeps the middle property row');
    collect(middleRow(), element => element.type === 'button' && dataText(element) === '移除')[0].props.onClick();
    view.render();
    assert.ok(firstData(view, 'confirm-dialog'), 'second remove attempt asks for confirmation again');
    firstData(view, 'confirm-accept').props.onClick();
    view.render();
    assert.equal(dialogOf(view), undefined, 'confirming closes the confirmation dialog');
    let rows = propertyRows(view);
    assert.equal(rows.length, 2, 'removing 项目预算 leaves two properties: ' + JSON.stringify(rows));
    assert.equal(middleRow(), undefined, 'confirmed removal drops 项目预算');
    // The removed key property_2 is free again; a differently named property may legitimately reuse it.
    addPropertyViaForm(view, '备注', {key: 'property_2'});
    rows = propertyRows(view);
    assert.equal(rows.length, 3, 'adding 备注 after removal must succeed, not be rejected as 同名或同 key: ' + JSON.stringify(rows));
    const added = rows.find(row => row.includes('备注'));
    assert.ok(added, '备注 row rendered');
    const keys = rows.map(row => /property_[A-Za-z0-9_]+/.exec(row)?.[0]).filter(Boolean);
    assert.equal(new Set(keys).size, keys.length, 'property keys stay unique after removal + add: ' + JSON.stringify(keys));
    assert.deepEqual([...keys].sort(), ['property_1', 'property_2', 'property_3'], 'the freed middle key is reused without collision');
    assert.equal(collect(view.tree, element => element.props?.role === 'alert').some(element => dataText(element).includes('同 key')), false, 'no false key-collision alert');
  } finally { view.unmount(); }
});

test('R4 version dialog title renders a single v prefix and the default next version parses a v-prefixed current version', async () => {
  const {service} = makeService();
  const modelId = 'ontology-lifecycle-regression-version';
  let view = mountStudio(service), seededView;
  try {
    await createOntology(view, {modelId});
    firstData(view, 'save').props.onClick();
    await view.waitFor(() => !!firstData(view, 'notice') && dataText(firstData(view, 'notice')).includes('修订 1'), {label: 'draft saved'});
    const saved = await service.model(modelId, '1.0');
    assert.ok(saved, 'fake kernel persisted the draft');
    // Repository data created by earlier tooling stores versions with a leading "v" ("v1.2", "v1.2-draft"). Re-open such a draft.
    const definition = structuredClone(saved.definition);
    definition.version = 'v1.2';
    const record = {definition, revision: 1, status: 'draft', digest: await canonicalModelDigest(definition)};
    const item = {modelId, version: 'v1.2', digest: record.digest, revision: 1, status: 'draft', active: false, objectTypeName: '研发项目'};
    const seeded = makeService({items: [item], records: {[`${modelId}@v1.2`]: record}});
    view.unmount();
    seededView = mountStudio(seeded.service);
    await seededView.waitFor(() => collect(seededView.tree, element => element.props?.['data-ols'] === 'domain-toggle').length > 0, {label: 'seeded domain toggle rendered'});
    collect(seededView.tree, element => element.props?.['data-ols'] === 'domain-toggle')[0].props.onClick();
    seededView.render();
    const cardOf = () => collect(seededView.tree, element => element.props?.['data-ols'] === 'ontology-card' && element.props?.['data-model-id'] === modelId)[0];
    try {
      await seededView.waitFor(() => { const card = cardOf(); return !!card && (card.props?.['data-loaded'] === 'true' || card.props?.['data-summary-state'] === 'unavailable'); }, {label: 'seeded v-prefixed draft card settled'});
    } catch (error) {
      throw new Error(error.message + ' | card=' + (cardOf() ? JSON.stringify({loaded: cardOf().props['data-loaded'], state: cardOf().props['data-summary-state']}) : 'missing') + ' | tree text=' + dataText(seededView.tree).slice(0, 400));
    }
    assert.equal(cardOf().props['data-summary-state'], 'ready', 'seeded draft card summary loads: ' + dataText(cardOf()));
    cardOf().props.onClick();
    await seededView.waitFor(() => !!firstData(seededView, 'workspace') && !!firstData(seededView, 'new-version'), {label: 'v-prefixed draft opened editable'});
    const newVersion = firstData(seededView, 'new-version');
    assert.equal(newVersion.props.disabled, false, '创建新版本 is enabled for a writable saved draft');
    newVersion.props.onClick(); seededView.render();
    const dialog = dialogOf(seededView);
    assert.ok(dialog, 'version dialog opens');
    assert.equal(dialog.props['aria-label'], '创建新版本');
    const subtitle = collect(dialog, element => element.type === 'p')[0];
    assert.ok(subtitle, 'version dialog renders its subtitle');
    assert.match(dataText(subtitle), /「.*」v1\.2 复制内容/, 'subtitle shows the current version once: ' + dataText(subtitle));
    assert.equal(dataText(subtitle).includes('vv'), false, 'subtitle must not render a doubled v prefix: ' + dataText(subtitle));
    const versionInput = collect(dialog, element => element.type === 'input')[0];
    assert.ok(versionInput, 'version input renders');
    assert.equal(versionInput.props.value, '1.3', 'default next version bumps minor from v1.2 instead of falling back to 1.1');
  } finally { seededView?.unmount?.(); view?.unmount?.(); }
});

test('R5 relation keys stay unique when a Chinese-named middle relation is removed and another is added', async () => {
  const {service, sent} = makeService();
  const view = mountStudio(service);
  try {
    await createOntology(view, {modelId: 'ontology-lifecycle-regression-relation-key'});
    openTab(view, 'relations');
    const addRelation = name => {
      firstData(view, 'add-relation').props.onClick(); view.render();
      const dialog = dialogOf(view);
      assert.ok(dialog, 'relation dialog opens');
      const input = collect(dialog, element => element.type === 'input' && String(element.props?.placeholder ?? '').startsWith('例如：包含工单'))[0];
      assert.ok(input, 'relation name input renders');
      change(view, input, name);
      const form = formWith(view, 'create-relation-submit');
      assert.ok(form, 'relation form renders');
      form.props.onSubmit({preventDefault() {}}); view.render();
    };
    addRelation('包含任务'); addRelation('负责任务');
    const firstRow = () => collect(view.tree, element => element.type === 'tr').find(row => collect(row, element => element.type === 'input' && element.props?.['aria-label'] === '关系名称' && element.props?.value === '包含任务').length > 0);
    assert.ok(firstRow(), 'first relation row rendered');
    const remove = collect(firstRow(), element => element.type === 'button' && dataText(element) === '删除')[0];
    assert.ok(remove, 'relation exposes remove');
    remove.props.onClick(); view.render();
    assert.ok(firstData(view, 'confirm-dialog'), 'deleting a relation asks for confirmation');
    firstData(view, 'confirm-cancel').props.onClick(); view.render();
    assert.equal(dialogOf(view), undefined, 'cancelling closes the delete confirmation');
    assert.ok(firstRow(), 'cancelling the confirmation keeps 包含任务');
    collect(firstRow(), element => element.type === 'button' && dataText(element) === '删除')[0].props.onClick(); view.render();
    assert.ok(firstData(view, 'confirm-dialog'), 'second delete attempt asks for confirmation again');
    firstData(view, 'confirm-accept').props.onClick(); view.render();
    assert.equal(firstRow(), undefined, 'confirmed deletion removes 包含任务');
    addRelation('关联文档');
    const savesBefore = sent.filter(command => command.kind === 'saveModel').length;
    firstData(view, 'save').props.onClick();
    await view.waitFor(() => sent.filter(command => command.kind === 'saveModel').length > savesBefore, {label: 'relation draft save sent'});
    const payload = sent.filter(command => command.kind === 'saveModel').at(-1).payload;
    const keys = payload.sections.source.working.relations.map(relation => relation.key);
    assert.equal(keys.length, 2, 'two relations remain');
    assert.equal(new Set(keys).size, keys.length, 'relation keys must stay unique after removal and add: ' + JSON.stringify(keys));
    assert.deepEqual(keys, ['relation_2', 'relation_2_2']);
  } finally { view.unmount(); }
});

test('R6 action keys stay unique when a Chinese-named middle action is removed and another is added', async () => {
  const {service, sent} = makeService();
  const view = mountStudio(service);
  try {
    await createOntology(view, {modelId: 'ontology-lifecycle-regression-action-key'});
    openTab(view, 'actions');
    const addAction = name => {
      firstData(view, 'add-action').props.onClick(); view.render();
      const dialog = dialogOf(view);
      assert.ok(dialog, 'action dialog opens');
      const input = collect(dialog, element => element.type === 'input' && String(element.props?.placeholder ?? '').startsWith('例如：报修'))[0];
      assert.ok(input, 'action name input renders');
      change(view, input, name);
      const form = formWith(view, 'create-action-submit');
      assert.ok(form, 'action form renders');
      form.props.onSubmit({preventDefault() {}}); view.render();
    };
    addAction('报修'); addAction('派工');
    const firstCard = () => collect(view.tree, element => element.type === 'article').find(card => collect(card, element => element.type === 'input' && element.props?.['aria-label'] === '动作名称' && element.props?.value === '报修').length > 0);
    assert.ok(firstCard(), 'first action card rendered');
    const remove = collect(firstCard(), element => element.type === 'button' && dataText(element) === '删除')[0];
    assert.ok(remove, 'action exposes remove');
    remove.props.onClick(); view.render();
    assert.ok(firstData(view, 'confirm-dialog'), 'deleting an action asks for confirmation');
    firstData(view, 'confirm-cancel').props.onClick(); view.render();
    assert.equal(dialogOf(view), undefined, 'cancelling closes the delete confirmation');
    assert.ok(firstCard(), 'cancelling the confirmation keeps 报修');
    collect(firstCard(), element => element.type === 'button' && dataText(element) === '删除')[0].props.onClick(); view.render();
    assert.ok(firstData(view, 'confirm-dialog'), 'second delete attempt asks for confirmation again');
    firstData(view, 'confirm-accept').props.onClick(); view.render();
    assert.equal(firstCard(), undefined, 'confirmed deletion removes 报修');
    addAction('归档');
    const savesBefore = sent.filter(command => command.kind === 'saveModel').length;
    firstData(view, 'save').props.onClick();
    await view.waitFor(() => sent.filter(command => command.kind === 'saveModel').length > savesBefore, {label: 'action draft save sent'});
    const payload = sent.filter(command => command.kind === 'saveModel').at(-1).payload;
    const keys = payload.sections.source.working.actions.map(action => action.key);
    assert.equal(keys.length, 2, 'two actions remain');
    assert.equal(new Set(keys).size, keys.length, 'action keys must stay unique after removal and add: ' + JSON.stringify(keys));
    assert.deepEqual(keys, ['action_2', 'action_2_2']);
  } finally { view.unmount(); }
});

/* R7 (pending recovery dead button): when save/publish commits on the server but the follow-up readback
 * fails (e.g. the kernel gateway answers 429 RATE_LIMITED), the studio freezes the editor and shows a
 * pending banner with “恢复读回” (phase=committed) or “核对原操作” (phase=unknown). `busy` is defined as
 * `!!snapshot.busy || !!snapshot.pending`, and the banner's recovery button used `disabled={busy}` — so the
 * button was ALWAYS disabled whenever the banner was visible. A user could never trigger the only legal
 * recovery path and stayed stuck until reload. The real-browser E2E hit this in S14 (publish committed,
 * readback 429, waited 150s: status stayed 草稿 and notice said 提交已确认，读回待恢复). */
test('R7 pending banner recovery buttons stay clickable while an operation waits for readback/reconciliation', async () => {
  const makeFlakyService = () => {
    const store = new Map(); const sent = []; const calls = [];
    const faults = {failReadback: false, loseCommandResponse: false};
    let pendingReceipt = null;
    const service = {
      models: async (query = {}) => pageDir([], query),
      model: async (modelId, version, revision) => {
        calls.push({op: 'model', modelId, version, revision, fail: faults.failReadback});
        if (faults.failReadback) { faults.failReadback = false; throw Error('请求过于频繁，请稍后重试。'); }
        const record = store.get(`${modelId}@${version}`);
        if (!record) return null;
        if (revision !== undefined && record.revision !== revision) return null;
        return structuredClone(record);
      },
      operation: async operationId => {
        const op = pendingReceipt && pendingReceipt.operationId === operationId ? pendingReceipt : null;
        if (!op) return null;
        return {operationId, principalId: 'account-a', digest: 'sha256:' + '0'.repeat(64), result: op.result};
      },
      command: async command => {
        sent.push(structuredClone(command));
        calls.push({op: 'command', kind: command.kind});
        if (command.kind !== 'saveModel') throw Error('unexpected command ' + command.kind);
        const definition = structuredClone(command.payload), revision = command.expectedRevision + 1;
        const record = {definition, revision, status: 'draft', digest: await canonicalModelDigest(definition)};
        store.set(`${definition.modelId}@${definition.version}`, record);
        const result = {state: 'committed', operationId: command.operationId, receipt: {kind: 'saveModel', entityId: definition.modelId, revision}};
        if (faults.loseCommandResponse) { faults.loseCommandResponse = false; pendingReceipt = {operationId: command.operationId, result}; throw Error('网络中断'); }
        return result;
      },
    };
    return {service, sent, faults, calls};
  };
  // (a) committed → readback fails once → “恢复读回” enabled → click → readback succeeds → editor unfreezes.
  const a = makeFlakyService(); const viewA = mountStudio(a.service);
  try {
    await createOntology(viewA, {modelId: 'ontology-lifecycle-regression-pending-readback'});
    a.faults.failReadback = true;
    firstData(viewA, 'save').props.onClick();
    // Wait for the settled pending state (phase=committed + readback failed), not the brief "sending" render
    // whose banner button has the same label but is a no-op.
    await viewA.waitFor(() => !!buttonByText(viewA, '恢复读回') && !!firstData(viewA, 'notice') && dataText(firstData(viewA, 'notice')).includes('读回待恢复'), {label: 'pending readback banner appears'});
    const recovery = buttonByText(viewA, '恢复读回');
    assert.equal(recovery.props.disabled, false, '恢复读回 must be clickable while pending.phase=committed (busy must not include pending)');
    recovery.props.onClick();
    try {
      await viewA.waitFor(() => {
        const notice = firstData(viewA, 'notice');
        return !buttonByText(viewA, '恢复读回') && !!notice && dataText(notice).includes('提交已确认并读回修订 1');
      }, {label: 'readback recovered after clicking 恢复读回'});
    } catch (e) {
      const err = firstData(viewA, 'error');
      throw new Error(e.message + ' | notice=' + (firstData(viewA, 'notice') ? dataText(firstData(viewA, 'notice')) : 'none') + ' | error=' + (err ? dataText(err) : 'none') + ' | status=' + dataText(firstData(viewA, 'status')) + ' | banner=' + (buttonByText(viewA, '恢复读回') ? 'visible' : 'gone') + ' | sent=' + a.sent.length + ' | calls=' + JSON.stringify(a.calls));
    }
    assert.equal(dataText(firstData(viewA, 'status')), '草稿', 'editor unfreezes to the saved draft after recovery');
    assert.equal(firstData(viewA, 'save').props.disabled, true, 'nothing left to save after recovery');
  } finally { viewA.unmount(); }
  // (b) response lost → phase=unknown → “核对原操作” enabled → click → reconcile confirms commit → readback → unfrozen.
  const b = makeFlakyService(); const viewB = mountStudio(b.service);
  try {
    await createOntology(viewB, {modelId: 'ontology-lifecycle-regression-pending-reconcile'});
    b.faults.loseCommandResponse = true;
    firstData(viewB, 'save').props.onClick();
    await viewB.waitFor(() => !!buttonByText(viewB, '核对原操作') && !!firstData(viewB, 'notice') && dataText(firstData(viewB, 'notice')).includes('结果尚未确认'), {label: 'pending reconcile banner appears'});
    const reconcileBtn = buttonByText(viewB, '核对原操作');
    assert.equal(reconcileBtn.props.disabled, false, '核对原操作 must be clickable while pending.phase=unknown');
    reconcileBtn.props.onClick();
    await viewB.waitFor(() => {
      const notice = firstData(viewB, 'notice');
      return !buttonByText(viewB, '核对原操作') && !!notice && dataText(notice).includes('提交已确认并读回修订 1');
    }, {label: 'reconcile recovered after clicking 核对原操作'});
    assert.equal(dataText(firstData(viewB, 'status')), '草稿', 'editor unfreezes after reconciliation');
  } finally { viewB.unmount(); }
});
