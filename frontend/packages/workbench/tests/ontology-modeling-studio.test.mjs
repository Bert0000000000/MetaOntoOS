import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {compileFunction} from 'node:vm';
import React from 'react';
import {dataText, findDataElement} from './data-component-driver.mjs';
import {canonicalModelDigest} from '../src/services/model-contract-validation.ts';

/* Component-level coverage for the formal modeling surfaces added to the lifecycle studio.
 * The renderer mirrors React per-instance hooks so multiple dialogs/panels can stay mounted. */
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
    useId() { const inst = current, index = inst.index++; if (!(index in inst.hooks)) inst.hooks[index] = {value: 'modeling-test-' + (++idSeq)}; return inst.hooks[index].value; },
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
    for (let pass = 0; pass < 80; pass++) {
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
    unmount() { mounted = false; for (const inst of instances.values()) for (const slot of inst.hooks) { if (typeof slot?.cleanup === 'function') { try { slot.cleanup(); } catch {} } } },
  };
}

class FakeTarget {
  constructor(parent = null) { this.parent = parent; this.listeners = new Map(); }
  addEventListener(type, fn) { if (!this.listeners.has(type)) this.listeners.set(type, new Set()); this.listeners.get(type).add(fn); }
  removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); }
  dispatchEvent() { return true; }
}
const win = new FakeTarget(), doc = new FakeTarget(win);
const previousGlobals = {window: globalThis.window, document: globalThis.document};
Object.defineProperty(globalThis, 'window', {value: win, configurable: true, writable: true});
Object.defineProperty(globalThis, 'document', {value: doc, configurable: true, writable: true});
test.after(() => {
  if (previousGlobals.window === undefined) delete globalThis.window; else globalThis.window = previousGlobals.window;
  if (previousGlobals.document === undefined) delete globalThis.document; else globalThis.document = previousGlobals.document;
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
const allData = (view, name) => collect(view.tree, element => element.props?.['data-ols'] === name);
const tabButton = (view, name) => collect(view.tree, element => element.props?.['data-ols-tab'] === name)[0];
const dialogOf = view => collect(view.tree, element => element.props?.role === 'dialog')[0];
const inputByAria = (view, label) => collect(view.tree, element => (element.type === 'input' || element.type === 'textarea' || element.type === 'select') && element.props?.['aria-label'] === label)[0];
const byId = (scope, id) => collect(scope, element => element.props?.id === id)[0];
const formWith = (view, dataOl) => collect(view.tree, element => element.type === 'form').find(form => form.props?.['data-ols'] === dataOl || contains(form.props.children, node => node.props?.['data-ols'] === dataOl));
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
const mountStudio = async () => {
  const {service, sent} = makeService();
  const view = createStudioRenderer();
  view.render({service, identityKey: 'account-a'});
  await view.waitFor(() => !!firstData(view, 'new-ontology'), {label: 'catalog rendered'});
  firstData(view, 'new-ontology').props.onClick();
  view.render();
  const dialog = dialogOf(view);
  assert.ok(dialog, 'new ontology dialog opens');
  const inputs = collect(dialog, element => element.type === 'input' || element.type === 'textbox' || element.type === 'textarea');
  const byPlaceholder = placeholder => inputs.find(input => input.props?.placeholder === placeholder);
  const change = (element, value) => { element.props.onChange({target: {value}}); view.render(); };
  change(byPlaceholder('例如：设备运维本体'), '建模工作台回归本体');
  change(byPlaceholder('ontology-equipment-ops'), 'ontology-modeling-ui');
  change(byPlaceholder('例如：设备'), '工单');
  const form = formWith(view, 'create-ontology-submit');
  assert.ok(form, 'dialog exposes the create form');
  form.props.onSubmit({preventDefault() {}});
  await view.waitFor(() => !!firstData(view, 'workspace') && !!tabButton(view, 'objects'), {label: 'new ontology workspace opened'});
  return {view, sent};
};

test('modeling studio edits typed properties with confirmations, history and real save payloads', async () => {
  const {view, sent} = await mountStudio();
  try {
    const change = (element, value) => { assert.ok(element, 'field exists'); element.props.onChange({target: {value}}); view.render(); };
    const toggle = (scope, text) => {
      const label = collect(scope, element => element.type === 'label' && dataText(element).includes(text)).find(element => collect(element, node => node.type === 'input' && node.props?.type === 'checkbox').length > 0);
      assert.ok(label, `checkbox label ${text}; present labels: ${collect(scope, element => element.type === 'label').map(dataText).join(' | ')}`);
      const box = collect(label, element => element.type === 'input' && element.props?.type === 'checkbox')[0];
      assert.ok(box, `checkbox ${text}`);
      box.props.onChange({target: {checked: !box.props.checked}}); view.render();
    };
    const openTab = name => { tabButton(view, name).props.onClick(); view.render(); };
    const rows = (dataOl = 'property-row') => collect(view.tree, element => element.type === 'tr' && element.props?.['data-ols'] === dataOl);
    const rowWith = (text, dataOl = 'property-row') => rows(dataOl).find(row => dataText(row).includes(text));
    const submit = dataOl => {
      const form = formWith(view, dataOl); assert.ok(form, `form ${dataOl} present`);
      form.props.onSubmit({preventDefault() {}}); view.render();
    };
    openTab('objects');

    // 1. Typed enum + business primary key is independent from the identifier key.
    firstData(view, 'add-property').props.onClick(); view.render();
    let dialog = dialogOf(view);
    assert.ok(dialog, 'add property dialog opens');
    assert.equal(byId(dialog, 'add-property-new-name').props.disabled, false);
    change(byId(dialog, 'add-property-new-name'), '客户等级');
    change(byId(dialog, 'add-property-new-key'), 'customerLevel');
    change(byId(dialog, 'add-property-new-type'), 'enum');
    dialog = dialogOf(view);
    change(byId(dialog, 'add-property-new-enum'), '普通, VIP, 普通');
    toggle(dialog, '主键');
    dialog = dialogOf(view);
    assert.equal(byId(dialog, 'add-property-new-key').props.value, 'customerLevel', 'primary key flag never rewrites the field identifier string');
    assert.equal(collect(dialog, element => element.type === 'input' && element.props?.type === 'checkbox')[0].props.checked, true, 'primary key implies required');
    submit('add-property');
    assert.equal(dialogOf(view), undefined, 'successful add closes the dialog');
    let row = rowWith('客户等级');
    assert.ok(row, 'typed property row renders');
    assert.match(dataText(row), /customerLevel/);
    assert.match(dataText(row), /enums?|枚举/i);
    assert.match(dataText(row), /主键/);
    assert.match(dataText(row), /普通 \/ VIP/);

    // 2. Reference property points at another real object in this ontology.
    firstData(view, 'add-object').props.onClick(); view.render();
    dialog = dialogOf(view);
    assert.ok(dialog, 'add object dialog opens');
    const objectInputs = collect(dialog, element => element.type === 'input');
    change(objectInputs.find(input => input.props?.placeholder === '例如：工单') ?? objectInputs[0], '客户');
    submit('create-object-submit');
    assert.equal(rows().length, 0, 'new object has no property rows yet');
    // Select the first object again (工单) to continue editing its properties.
    const navButtons = collect(view.tree, element => element.type === 'button' && element.props?.['aria-pressed'] !== undefined && dataText(element).includes('工单'));
    assert.ok(navButtons[0], 'object list exposes 工单');
    navButtons[0].props.onClick(); view.render();
    assert.ok(rowWith('客户等级'), 'selected object shows its typed property');
    firstData(view, 'add-property').props.onClick(); view.render();
    dialog = dialogOf(view);
    change(byId(dialog, 'add-property-new-name'), '所属客户');
    change(byId(dialog, 'add-property-new-key'), 'customerRef');
    change(byId(dialog, 'add-property-new-type'), 'reference');
    dialog = dialogOf(view);
    const targetSelect = byId(dialog, 'add-property-new-target');
    assert.ok(targetSelect, 'reference target selector renders');
    // The option list is plain markup inside select; pick the target id from it.
    const options = collect(targetSelect, element => element.type === 'option');
    const customerOption = options.find(option => String(option.props?.value ?? '') !== '' && dataText(option).includes('客户'));
    assert.ok(customerOption, 'other object appears as a reference target: ' + options.map(option => `${option.props?.value}:${dataText(option)}`).join(' | ') + ' ; nav=' + collect(view.tree, element => element.type === 'button' && element.props?.['aria-pressed'] !== undefined).map(dataText).join(' | '));
    change(byId(dialog, 'add-property-new-target'), customerOption.props.value);
    submit('add-property');
    row = rowWith('所属客户');
    assert.ok(row, 'reference type can be added without warnings');
    const targetName = '客户';
    assert.match(dataText(row), new RegExp('→ ' + targetName));
    // Switching a reference to invalid target is rejected by validation before closing.
    firstData(view, 'add-property').props.onClick(); view.render();
    dialog = dialogOf(view);
    change(byId(dialog, 'add-property-new-name'), '无效引用');
    change(byId(dialog, 'add-property-new-type'), 'reference');
    dialog = dialogOf(view);
    submit('add-property');
    assert.ok(dialogOf(view), 'missing reference target keeps the dialog open');
    assert.match(dataText(dialogOf(view)), /引用目标|目标对象/);
    dialogOf(view).props.children; // dialog still present; close through its cancel button
    collect(dialogOf(view), element => element.type === 'button' && dataText(element) === '取消')[0].props.onClick(); view.render();
    assert.equal(dialogOf(view), undefined);

    // 3. Edit + undo/redo without corrupting key / primaryKey.
    collect(rowWith('客户等级'), element => element.props?.['data-ols'] === 'edit-property')[0].props.onClick(); view.render();
    dialog = dialogOf(view);
    const editName = collect(dialog, element => element.type === 'input' && String(element.props?.id ?? '').endsWith('-name'))[0];
    const editKey = collect(dialog, element => element.type === 'input' && String(element.props?.id ?? '').endsWith('-key'))[0];
    assert.ok(editName && editKey, 'edit dialog renders identified fields');
    assert.equal(editKey.props.value, 'customerLevel');
    change(editName, '客户分级');
    submit('add-property');
    assert.ok(rowWith('客户分级'), 'edited property name renders');
    assert.equal(rowWith('客户等级'), undefined);
    firstData(view, 'undo').props.onClick(); view.render();
    assert.ok(rowWith('客户等级'), 'undo restores previous property name');
    assert.equal(rowWith('客户分级'), undefined);
    firstData(view, 'redo').props.onClick(); view.render();
    assert.ok(rowWith('客户分级'), 'redo reapplies property edit');
    firstData(view, 'undo').props.onClick(); view.render();
    assert.ok(rowWith('客户等级'));

    // 4. Every remove is intercepted by a confirmation; cancel keeps, accept removes, undo restores.
    collect(rowWith('客户等级'), element => element.props?.['data-ols'] === 'remove-property')[0].props.onClick(); view.render();
    assert.ok(dialogOf(view) && firstData(view, 'confirm-dialog'), 'remove opens confirmation dialog');
    assert.ok(rowWith('客户等级'), 'row remains while confirmation is open');
    firstData(view, 'confirm-cancel').props.onClick(); view.render();
    assert.equal(dialogOf(view), undefined);
    assert.ok(rowWith('客户等级'), 'cancel keeps the property');
    collect(rowWith('客户等级'), element => element.props?.['data-ols'] === 'remove-property')[0].props.onClick(); view.render();
    assert.ok(firstData(view, 'confirm-accept'));
    firstData(view, 'confirm-accept').props.onClick(); view.render();
    assert.equal(rowWith('客户等级'), undefined, 'confirm removes the property');
    assert.equal(rowWith('客户分级'), undefined);
    firstData(view, 'undo').props.onClick(); view.render();
    assert.ok(rowWith('客户等级'), 'undo restores removed property');
    assert.ok(rowWith('所属客户'));

    // 5. Save emits the formal property contract shape expected by the kernel.
    assert.equal(firstData(view, 'save').props.disabled, false);
    firstData(view, 'save').props.onClick(); view.render();
    await view.waitFor(() => sent.length === 1 && !!firstData(view, 'notice'), {label: 'draft saved'});
    assert.equal(sent[0].kind, 'saveModel');
    const definition = sent[0].payload;
    const source = definition.sections.source;
    const object = source.working.objects.find(item => item.name === '工单');
    assert.ok(object, 'saved payload contains the edited object');
    const level = object.properties.find(item => item.name === '客户等级');
    assert.ok(level, 'saved payload contains the restored enum property');
    assert.equal(level.key, 'customerLevel', 'key stays an identifier string');
    assert.equal(level.primaryKey, true);
    assert.equal(level.required, true);
    assert.equal(level.type, 'enum');
    assert.deepEqual(level.enumValues, ['普通', 'VIP']);
    assert.equal(level.targetObjectId, undefined);
    const ref = object.properties.find(item => item.name === '所属客户');
    assert.ok(ref);
    assert.equal(ref.type, 'reference');
    assert.equal(ref.primaryKey, undefined, 'non-key properties do not emit an empty primaryKey constraint');
    const customer = source.working.objects.find(item => item.name === '客户');
    assert.ok(customer);
    assert.equal(ref.targetObjectId, customer.id);
    assert.equal(ref.key, 'customerRef');
    // The canonical typed core mirrors the same constraints the workbench will read back.
    const typedObject = definition.objectTypes.find(item => item.id === object.id);
    const typedLevel = typedObject.properties.find(item => item.id === level.id);
    assert.equal(typedLevel.kind, 'enum');
    assert.equal(typedLevel.primaryKey, true);
    assert.deepEqual(typedLevel.enumValues, ['普通', 'VIP']);
    assert.equal(typedLevel.targetObjectId, undefined);
    const typedRef = typedObject.properties.find(item => item.id === ref.id);
    assert.equal(typedRef.kind, 'reference');
    assert.equal(typedRef.primaryKey, undefined);
    assert.equal(typedRef.targetObjectId, customer.id);
  } finally { view.unmount(); }
});

test('modeling studio edits relation role contracts and action parameters, confirms destructive changes and saves both representations', async () => {
  const {view, sent} = await mountStudio();
  try {
    const change = (element, value) => { assert.ok(element, 'field exists'); element.props.onChange({target: {value}}); view.render(); };
    const check = (element, checked) => { assert.ok(element, 'checkbox exists'); element.props.onChange({target: {checked}}); view.render(); };
    const openTab = name => { tabButton(view, name).props.onClick(); view.render(); };
    const rows = () => collect(view.tree, element => element.type === 'tr' && element.props?.['data-ols'] === 'property-row');
    const rowWith = text => rows().find(row => dataText(row).includes(text));
    const submitForm = dataOl => {
      const form = formWith(view, dataOl); assert.ok(form, `form ${dataOl} present`);
      form.props.onSubmit({preventDefault() {}}); view.render();
    };
    const dialogButton = label => {
      const button = collect(dialogOf(view), element => element.type === 'button' && dataText(element) === label)[0];
      assert.ok(button, `dialog button ${label}`); button.props.onClick(); view.render();
    };
    openTab('objects');

    // A typed enum property on 工单 gives the action parameter a real bindable property.
    firstData(view, 'add-property').props.onClick(); view.render();
    let dialog = dialogOf(view);
    change(byId(dialog, 'add-property-new-name'), '状态');
    change(byId(dialog, 'add-property-new-key'), 'status');
    change(byId(dialog, 'add-property-new-type'), 'enum');
    dialog = dialogOf(view);
    change(byId(dialog, 'add-property-new-enum'), '待处理, 处理中');
    submitForm('add-property');
    assert.ok(rowWith('状态'));

    // Second object type: gives the relation a real target.
    firstData(view, 'add-object').props.onClick(); view.render();
    dialog = dialogOf(view);
    const objectInputs = collect(dialog, element => element.type === 'input');
    change(objectInputs.find(input => input.props?.placeholder === '例如：工单') ?? objectInputs[0], '客户');
    submitForm('create-object-submit');

    openTab('relations');
    firstData(view, 'add-relation').props.onClick(); view.render();
    dialog = dialogOf(view);
    const relationName = collect(dialog, element => element.type === 'input' && String(element.props?.placeholder ?? '').startsWith('例如：包含工单'))[0];
    change(relationName, '归属客户');
    submitForm('create-relation-submit');
    let relationRow = collect(view.tree, element => element.type === 'tr' && element.props?.['data-ols'] === 'relation-row')[0];
    assert.ok(relationRow, 'relation row renders');
    let summary = firstData(view, 'role-summary');
    assert.match(dataText(summary), /默认推导/);

    // 1. Configure the role contract: rename roles, adjust a bound and allow two target types on the source role.
    collect(firstData(view, 'role-summary'), element => element.props?.['data-ols'] === 'edit-role-contract')[0].props.onClick(); view.render();
    dialog = dialogOf(view);
    assert.ok(dialog, 'role contract dialog opens');
    change(inputByAria(view, '角色 1 名称'), '来源工单');
    change(inputByAria(view, '角色 2 名称'), '关联客户');
    change(inputByAria(view, '角色 2 最大基数'), '3');
    const role1Customer = collect(dialogOf(view), element => element.type === 'input' && element.props?.['aria-label'] === '角色 1 目标 客户')[0];
    assert.ok(role1Customer, 'role target checkbox exists');
    check(role1Customer, true);
    submitForm('role-contract-form');
    assert.equal(dialogOf(view), undefined, 'saving a valid role contract closes the dialog');
    summary = firstData(view, 'role-summary');
    assert.match(dataText(summary), /已配置/);
    assert.match(dataText(summary), /来源工单/);
    assert.match(dataText(summary), /关联客户/);
    assert.match(dataText(summary), /0\.\.3/);

    // 2. Changing cardinality is an overwrite: cancel keeps the contract, accept resets it, undo restores it.
    const cardSelect = () => collect(collect(view.tree, element => element.type === 'tr' && element.props?.['data-ols'] === 'relation-row')[0], element => element.type === 'select' && element.props?.['aria-label'] === '关系基数')[0];
    change(cardSelect(), 'n:n');
    assert.ok(firstData(view, 'confirm-dialog'), 'changing cardinality opens a confirmation');
    firstData(view, 'confirm-cancel').props.onClick(); view.render();
    assert.equal(cardSelect().props.value, '1:n');
    assert.match(dataText(firstData(view, 'role-summary')), /已配置/);
    change(cardSelect(), 'n:n');
    firstData(view, 'confirm-accept').props.onClick(); view.render();
    assert.equal(cardSelect().props.value, 'n:n');
    assert.match(dataText(firstData(view, 'role-summary')), /默认推导/);
    assert.doesNotMatch(dataText(firstData(view, 'role-summary')), /来源工单/);
    firstData(view, 'undo').props.onClick(); view.render();
    assert.equal(cardSelect().props.value, '1:n');
    assert.match(dataText(firstData(view, 'role-summary')), /已配置/);
    assert.match(dataText(firstData(view, 'role-summary')), /关联客户/);

    // 3. Relation properties use the same typed contract editor, never minting a primary key.
    firstData(view, 'add-relation-property').props.onClick(); view.render();
    dialog = dialogOf(view);
    assert.equal(byId(dialog, 'add-relation-property-new-primaryKey'), undefined);
    change(byId(dialog, 'add-relation-property-new-name'), '关系权重');
    change(byId(dialog, 'add-relation-property-new-key'), 'weight');
    change(byId(dialog, 'add-relation-property-new-type'), 'number');
    submitForm('add-relation-property');
    const relationPropertyRow = rowWith('关系权重');
    assert.ok(relationPropertyRow);
    assert.doesNotMatch(dataText(relationPropertyRow), /主键/);

    // 4. Relation deletion requires confirmation; cancel keeps it, accept removes it, undo restores contract + property.
    collect(relationRow, element => element.props?.['data-ols'] === 'delete-relation')[0].props.onClick(); view.render();
    assert.ok(firstData(view, 'confirm-dialog'));
    firstData(view, 'confirm-cancel').props.onClick(); view.render();
    assert.ok(collect(view.tree, element => element.type === 'tr' && element.props?.['data-ols'] === 'relation-row')[0]);
    collect(collect(view.tree, element => element.type === 'tr' && element.props?.['data-ols'] === 'relation-row')[0], element => element.props?.['data-ols'] === 'delete-relation')[0].props.onClick(); view.render();
    firstData(view, 'confirm-accept').props.onClick(); view.render();
    assert.equal(collect(view.tree, element => element.type === 'tr' && element.props?.['data-ols'] === 'relation-row').length, 0);
    firstData(view, 'undo').props.onClick(); view.render();
    assert.equal(collect(view.tree, element => element.type === 'tr' && element.props?.['data-ols'] === 'relation-row').length, 1);
    assert.match(dataText(firstData(view, 'role-summary')), /已配置/);
    assert.ok(rowWith('关系权重'));

    // 5. Actions expose the declared execution provider and formal parameter fields bound to the current object's property.
    openTab('actions');
    firstData(view, 'add-action').props.onClick(); view.render();
    dialog = dialogOf(view);
    const actionName = collect(dialog, element => element.type === 'input' && String(element.props?.placeholder ?? '').startsWith('例如：报修'))[0];
    change(actionName, '更新状态');
    submitForm('create-action-submit');
    const actionCard = () => allData(view, 'action-card')[0];
    assert.ok(actionCard(), 'action card renders');
    change(inputByAria(view, '动作提供方'), 'platform-property-update@1');
    assert.equal(inputByAria(view, '动作提供方').props.value, 'platform-property-update@1');
    const actionContract = {
      '动作目标': '把工单推进到下一业务状态',
      '动作前置条件': '当前状态允许流转且操作者具有处置权限',
      '动作期望结果': '工单状态与审计记录一致',
      '动作失败含义': '状态未改变，保留原因供核对',
      '动作确认要求': '跨状态回退必须人工确认',
      '动作补偿说明': '失败时不自动回滚，由应用中心登记补偿',
    };
    for (const [label, value] of Object.entries(actionContract)) {
      change(inputByAria(view, label), value);
      assert.equal(inputByAria(view, label).props.value, value, `${label} remains editable in the action card`);
    }

    const openAddParameter = () => {
      collect(actionCard(), element => element.props?.['data-ols'] === 'add-action-parameter')[0].props.onClick(); view.render();
      assert.ok(dialogOf(view), 'parameter dialog opens');
    };
    openAddParameter();
    change(inputByAria(view, '参数名称'), '下一状态');
    change(inputByAria(view, '参数 key'), 'nextStatus');
    change(inputByAria(view, '参数类型'), 'enum');
    check(inputByAria(view, '参数必填'), true);
    change(inputByAria(view, '参数说明'), '状态流转目标');
    const boundProperty = inputByAria(view, '绑定属性');
    const propertyOptions = collect(boundProperty, element => element.type === 'option').filter(option => option.props?.value);
    assert.equal(propertyOptions.length, 1, 'only the action object property is offered for binding');
    change(boundProperty, propertyOptions[0].props.value);
    submitForm('parameter-form');
    assert.equal(dialogOf(view), undefined, 'valid parameter closes the dialog');
    const parameterRow = () => allData(view, 'action-parameter-row')[0];
    assert.ok(parameterRow());
    assert.match(dataText(parameterRow()), /下一状态/);
    assert.match(dataText(parameterRow()), /nextStatus/);
    assert.match(dataText(parameterRow()), /必填/);
    assert.match(dataText(parameterRow()), /绑定：状态（status）/);

    // Bound property kind must match the parameter type; the error stays in the dialog instead of corrupting the draft.
    openAddParameter();
    change(inputByAria(view, '参数名称'), '错误绑定');
    const mismatchOption = collect(inputByAria(view, '绑定属性'), element => element.type === 'option').filter(option => option.props?.value)[0];
    change(inputByAria(view, '绑定属性'), mismatchOption.props.value);
    submitForm('parameter-form');
    assert.ok(dialogOf(view));
    assert.match(dataText(dialogOf(view)), /类型（enum）须与参数类型（string）一致/);
    dialogButton('取消');
    assert.equal(dialogOf(view), undefined);
    assert.equal(allData(view, 'action-parameter-row').length, 1);

    // 6. Parameter deletion routes through the shared confirmation, then supports undo.
    collect(parameterRow(), element => element.props?.['data-ols'] === 'delete-parameter')[0].props.onClick(); view.render();
    assert.ok(firstData(view, 'confirm-dialog'));
    assert.equal(allData(view, 'action-parameter-row').length, 1);
    firstData(view, 'confirm-cancel').props.onClick(); view.render();
    assert.equal(allData(view, 'action-parameter-row').length, 1);
    collect(parameterRow(), element => element.props?.['data-ols'] === 'delete-parameter')[0].props.onClick(); view.render();
    firstData(view, 'confirm-accept').props.onClick(); view.render();
    assert.equal(allData(view, 'action-parameter-row').length, 0);
    firstData(view, 'undo').props.onClick(); view.render();
    assert.equal(allData(view, 'action-parameter-row').length, 1);

    // 7. Save emits the editable working contract and the matching canonical typed projection.
    firstData(view, 'save').props.onClick(); view.render();
    await view.waitFor(() => sent.length === 1 && !!firstData(view, 'notice'), {label: 'relation and action draft saved'});
    const definition = sent[0].payload;
    const source = definition.sections.source;
    const ticket = source.working.objects.find(item => item.name === '工单');
    const customer = source.working.objects.find(item => item.name === '客户');
    assert.ok(ticket && customer);
    const relation = source.working.relations.find(item => item.name === '归属客户');
    assert.ok(relation);
    assert.equal(relation.cardinality, '1:n');
    assert.equal(relation.roleContract.from, ticket.id);
    assert.equal(relation.roleContract.to, customer.id);
    assert.equal(relation.roleContract.cardinality, '1:n');
    assert.deepEqual(relation.roleContract.roles.map(role => ({id: role.id, name: role.name, min: role.min, max: role.max, objectTypeIds: role.objectTypeIds})), [
      {id: 'from', name: '来源工单', min: 1, max: 1, objectTypeIds: [ticket.id, customer.id]},
      {id: 'to', name: '关联客户', min: 0, max: 3, objectTypeIds: [customer.id]},
    ]);
    const weight = relation.properties.find(item => item.key === 'weight');
    assert.ok(weight);
    assert.equal(weight.type, 'number');
    assert.equal(weight.primaryKey, undefined);
    const typedRelation = definition.relationTypes.find(item => item.id === relation.id);
    assert.ok(typedRelation);
    assert.deepEqual(typedRelation.roles, [
      {id: 'from', objectTypeIds: [ticket.id, customer.id], min: 1, max: 1},
      {id: 'to', objectTypeIds: [customer.id], min: 0, max: 3},
    ]);
    assert.equal(typedRelation.properties.find(item => item.key === 'weight').kind, 'number');
    const action = source.working.actions.find(item => item.name === '更新状态');
    assert.ok(action);
    assert.equal(action.provider, 'platform-property-update@1');
    assert.equal(action.providerId, undefined, 'execution provider declaration is never written into the data-source reference field');
    assert.deepEqual({
      goal: action.goal,
      precondition: action.precondition,
      expectedResult: action.expectedResult,
      failureMeaning: action.failureMeaning,
      confirmation: action.confirmation,
      compensation: action.compensation,
    }, {
      goal: '把工单推进到下一业务状态',
      precondition: '当前状态允许流转且操作者具有处置权限',
      expectedResult: '工单状态与审计记录一致',
      failureMeaning: '状态未改变，保留原因供核对',
      confirmation: '跨状态回退必须人工确认',
      compensation: '失败时不自动回滚，由应用中心登记补偿',
    }, 'all six declarative action contract fields survive the real save payload');
    assert.equal(action.parameters.length, 1);
    const statusProperty = ticket.properties.find(item => item.key === 'status');
    assert.ok(statusProperty);
    assert.deepEqual({...action.parameters[0], id: 'parameter-id'}, {
      id: 'parameter-id', name: '下一状态', key: 'nextStatus', type: 'enum', required: true, description: '状态流转目标', propertyId: statusProperty.id,
    });
    assert.equal(definition.objectTypes.find(item => item.id === ticket.id).properties.find(item => item.id === statusProperty.id).enumValues[1], '处理中');
  } finally { view.unmount(); }
});
