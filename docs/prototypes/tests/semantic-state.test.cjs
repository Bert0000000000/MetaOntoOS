/* Run with: node --test docs/prototypes/tests/semantic-state.test.cjs */
const test = require('node:test');
const assert = require('node:assert/strict');
const SemanticState = require('../assets/semantic-state.js');

const clone = value => JSON.parse(JSON.stringify(value));

function draft(overrides = {}) {
  return {
    name: '合作方',
    key: 'partner',
    kind: 'concept',
    definition: '与企业有业务往来的组织或个人。',
    synonyms: ['业务伙伴'],
    description: '用于表达组织在业务往来中的统一含义。',
    scope: '集团采购及销售',
    source: {
      title: '示例业务术语手册',
      version: '2026.1',
      location: '第 2 章',
      excerpt: '合作方包含客户和供应商。',
      available: true
    },
    examples: '示例企业 A',
    changeNote: '明确合作方适用范围。',
    settings: {},
    mappings: [{
      id: 'mapping-erp',
      sourceType: 'system',
      sourceName: '示例 ERP',
      sourceVersion: '2026.1',
      sourceTerm: '往来单位',
      targetRef: 'partner',
      targetVersion: '1.0',
      note: '按业务含义映射。',
      status: 'confirmed',
      available: true
    }],
    ...overrides
  };
}

function storeWithPublishedItems() {
  return {
    schemaVersion: 1,
    items: [
      {
        id: 'partner',
        versions: [{ version: '1.0', snapshot: draft(), publishedAt: '2026-10-01T08:00:00.000Z' }],
        draft: null,
        review: null,
        deprecated: false
      },
      {
        id: 'customer',
        versions: [{
          version: '1.0',
          snapshot: draft({ name: '客户', key: 'customer', mappings: [] }),
          publishedAt: '2026-10-01T08:00:00.000Z'
        }],
        draft: null,
        review: null,
        deprecated: false
      }
    ]
  };
}

function expectBlocked(result) {
  assert.equal(result.ok, false);
  assert.ok(Array.isArray(result.errors) && result.errors.length > 0, 'Blocked operation provides actionable validation errors.');
}

test('demo contains published partner and every specialized semantic kind', () => {
  const store = SemanticState.createDemo();
  assert.equal(store.schemaVersion, 1);
  const partner = store.items.find(item => item.id === 'partner');
  assert.ok(partner);
  assert.ok(partner.versions.some(version => version.version === '1.0'));
  const kinds = new Set(store.items.flatMap(item => [
    ...item.versions.map(version => version.snapshot.kind),
    ...(item.draft ? [item.draft.kind] : [])
  ]));
  for (const kind of ['unit', 'enum', 'time', 'metric']) assert.ok(kinds.has(kind), `Missing ${kind} sample.`);
});

test('valid complete concept passes validation', () => {
  assert.deepEqual(SemanticState.validateDraft(draft(), [], null), []);
});

for (const field of ['name', 'key', 'definition']) {
  test(`missing concept ${field} cannot pass validation`, () => {
    assert.ok(SemanticState.validateDraft(draft({ [field]: ' ' }), [], null).length > 0);
  });
}

test('semantic key already used by another item is rejected', () => {
  const store = storeWithPublishedItems();
  assert.ok(SemanticState.validateDraft(draft({ key: 'customer' }), store.items, 'partner').length > 0);
  assert.deepEqual(SemanticState.validateDraft(draft(), store.items, 'partner'), []);
});

test('saving a draft preserves the published snapshot', () => {
  const store = storeWithPublishedItems();
  const before = clone(store.items[0].versions);
  const next = draft({ definition: '修订后的合作方定义。' });
  const result = SemanticState.saveDraft(store, 'partner', next);
  assert.equal(result.ok, true);
  assert.equal(store.items[0].draft.definition, '修订后的合作方定义。');
  assert.deepEqual(store.items[0].versions, before);
});

test('an unreviewed draft cannot be published', () => {
  const store = storeWithPublishedItems();
  store.items[0].draft = draft({ definition: '修订后的合作方定义。' });
  const before = clone(store);
  expectBlocked(SemanticState.publishItem(store, 'partner'));
  assert.deepEqual(store, before);
});

test('independent publication changes only the selected item', () => {
  const store = storeWithPublishedItems();
  store.items[0].draft = draft({ definition: '修订后的合作方定义。' });
  store.items[1].draft = draft({ name: '客户', key: 'customer', definition: '客户的未完成修订。', mappings: [] });
  const otherBefore = clone(store.items[1]);
  const oldVersion = clone(store.items[0].versions[0]);
  assert.equal(SemanticState.reviewItem(store, 'partner').ok, true);
  const result = SemanticState.publishItem(store, 'partner');
  assert.equal(result.ok, true);
  assert.ok(result.version);
  assert.notEqual(result.version, '1.0');
  assert.equal(store.items[0].versions.length, 2);
  assert.equal(store.items[0].versions[1].version, result.version);
  assert.equal(store.items[0].versions[1].snapshot.definition, '修订后的合作方定义。');
  assert.equal(store.items[0].draft, null);
  assert.deepEqual(store.items[0].versions[0], oldVersion);
  assert.deepEqual(store.items[1], otherBefore);
});

test('published version captures a detached snapshot', () => {
  const store = storeWithPublishedItems();
  const next = draft({ definition: '发布时的定义。' });
  assert.equal(SemanticState.saveDraft(store, 'partner', next).ok, true);
  assert.equal(SemanticState.reviewItem(store, 'partner').ok, true);
  assert.equal(SemanticState.publishItem(store, 'partner').ok, true);
  next.definition = '外部修改后的定义。';
  next.source.title = '外部修改后的来源';
  next.mappings[0].sourceTerm = '外部修改后的词汇';
  const published = store.items[0].versions[1].snapshot;
  assert.equal(published.definition, '发布时的定义。');
  assert.equal(published.source.title, '示例业务术语手册');
  assert.equal(published.mappings[0].sourceTerm, '往来单位');
});

test('saving changes after review requires another review', () => {
  const store = storeWithPublishedItems();
  store.items[0].draft = draft();
  assert.equal(SemanticState.reviewItem(store, 'partner').ok, true);
  assert.ok(store.items[0].review);
  assert.equal(SemanticState.saveDraft(store, 'partner', draft({ definition: '核对后的追加修改。' })).ok, true);
  assert.equal(store.items[0].review, null);
  expectBlocked(SemanticState.publishItem(store, 'partner'));
  assert.equal(SemanticState.reviewItem(store, 'partner').ok, true);
  assert.equal(SemanticState.publishItem(store, 'partner').ok, true);
});

for (const [name, change] of [
  ['missing scope', { scope: '' }],
  ['missing source', { source: { title: '', version: '', location: '', excerpt: '', available: true } }],
  ['unavailable source', { source: { title: '示例业务术语手册', version: '2026.1', location: '第 2 章', excerpt: '来源正文', available: false } }],
  ['missing change note', { changeNote: '' }],
  ['mapping missing source version', { mappings: [{ ...draft().mappings[0], sourceVersion: '' }] }],
  ['pending mapping', { mappings: [{ ...draft().mappings[0], status: 'pending' }] }],
  ['unavailable mapping', { mappings: [{ ...draft().mappings[0], available: false }] }]
]) {
  test(`${name} blocks review and publication`, () => {
    const store = storeWithPublishedItems();
    store.items[0].draft = draft(change);
    const versionsBefore = clone(store.items[0].versions);
    expectBlocked(SemanticState.reviewItem(store, 'partner'));
    expectBlocked(SemanticState.publishItem(store, 'partner'));
    assert.deepEqual(store.items[0].versions, versionsBefore);
  });
}

test('viewer cannot edit, review, publish, or create semantic entries', () => {
  const store = storeWithPublishedItems();
  store.items[0].draft = draft();
  const before = clone(store);
  expectBlocked(SemanticState.saveDraft(store, 'partner', draft({ name: '只读修改' }), 'viewer'));
  expectBlocked(SemanticState.reviewItem(store, 'partner', 'viewer'));
  expectBlocked(SemanticState.publishItem(store, 'partner', 'viewer'));
  expectBlocked(SemanticState.createItem(store, draft({ name: '新概念', key: 'new_concept', mappings: [] }), 'viewer'));
  assert.deepEqual(store, before);
});

test('editor without publish permission can save and review but cannot publish', () => {
  const store = storeWithPublishedItems();
  assert.equal(SemanticState.saveDraft(store, 'partner', draft(), 'no-publish').ok, true);
  assert.equal(SemanticState.reviewItem(store, 'partner', 'no-publish').ok, true);
  const before = clone(store);
  expectBlocked(SemanticState.publishItem(store, 'partner', 'no-publish'));
  assert.deepEqual(store, before);
});

test('creating a semantic entry begins as an unpublished draft', () => {
  const store = storeWithPublishedItems();
  const result = SemanticState.createItem(store, draft({ name: '供应商', key: 'supplier', mappings: [] }));
  assert.equal(result.ok, true);
  const item = store.items.find(entry => entry.id === result.id);
  assert.ok(item);
  assert.equal(item.draft.key, 'supplier');
  assert.deepEqual(item.versions, []);
  assert.equal(item.review, null);
});

test('duplicate key cannot create a second entry', () => {
  const store = storeWithPublishedItems();
  const before = clone(store);
  expectBlocked(SemanticState.createItem(store, draft()));
  assert.deepEqual(store, before);
});

test('enum rejects duplicate stored values', () => {
  const invalid = draft({ kind: 'enum', settings: { values: [{ value: 'active', label: '有效' }, { value: 'active', label: '启用' }] } });
  assert.ok(SemanticState.validateDraft(invalid, [], null).length > 0);
  const valid = draft({ kind: 'enum', settings: { values: [{ value: 'active', label: '有效' }, { value: 'inactive', label: '停用' }] } });
  assert.deepEqual(SemanticState.validateDraft(valid, [], null), []);
});

test('time period rejects an end before its start', () => {
  const settings = { timezone: 'Asia/Shanghai', period: 'month', start: '2026-10-01', end: '2026-09-30' };
  assert.ok(SemanticState.validateDraft(draft({ kind: 'time', settings }), [], null).length > 0);
  assert.deepEqual(SemanticState.validateDraft(draft({ kind: 'time', settings: { ...settings, end: '2026-10-31' } }), [], null), []);
});

test('unit requires both a symbol and a business meaning', () => {
  for (const settings of [{ symbol: '', meaning: '用于计量订单金额' }, { symbol: 'CNY', meaning: '' }]) {
    assert.ok(SemanticState.validateDraft(draft({ kind: 'unit', settings }), [], null).length > 0);
  }
  assert.deepEqual(SemanticState.validateDraft(draft({ kind: 'unit', settings: { symbol: 'CNY', meaning: '人民币，订单金额的计价单位' } }), [], null), []);
});

test('metric requires formula, grain, time scope, population, unit and input concept', () => {
  const settings = {
    formula: 'SUM(order.amount)',
    grain: '每月 / 合作方',
    timeScope: '订单确认时间，Asia/Shanghai',
    include: '已确认订单',
    exclude: '已取消订单',
    unit: 'CNY',
    inputConcept: '订单'
  };
  assert.deepEqual(SemanticState.validateDraft(draft({ kind: 'metric', settings }), [], null), []);
  for (const field of ['formula', 'grain', 'timeScope', 'include', 'exclude', 'unit', 'inputConcept']) {
    assert.ok(SemanticState.validateDraft(draft({ kind: 'metric', settings: { ...settings, [field]: '' } }), [], null).length > 0, `Missing ${field} must block validation.`);
  }
});
