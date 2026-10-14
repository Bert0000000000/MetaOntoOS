(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SemanticState = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const clone = value => JSON.parse(JSON.stringify(value));
  const text = value => String(value == null ? '' : value).trim();
  const current = item => item.draft || item.versions.at(-1)?.snapshot;
  const find = (store, id) => store.items.find(item => item.id === id);
  const blocked = (...errors) => ({ok: false, errors: errors.flat()});
  const signature = draft => JSON.stringify(draft);
  const kinds = ['concept', 'term', 'unit', 'enum', 'time', 'metric'];

  function validateDraft(draft, items = [], exceptId = null) {
    const errors = [];
    if (!draft || typeof draft !== 'object') return ['请填写语义定义。'];
    for (const [field, label] of [['name', '规范名称'], ['key', '语义标识'], ['definition', '概念定义']]) {
      if (!text(draft[field])) errors.push(`请填写${label}。`);
    }
    if (text(draft.key) && !/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(draft.key)) errors.push('示例语义标识需以字母开头，仅使用字母、数字、下划线或短横线。');
    if (!kinds.includes(draft.kind)) errors.push('请选择语义类别。');
    if (items.some(item => item.id !== exceptId && [item.draft, ...item.versions.map(v => v.snapshot)].some(s => s?.key === draft.key))) errors.push('语义标识已被其他条目使用，请换一个标识。');
    const synonyms = (draft.synonyms || []).map(text).filter(Boolean);
    if (new Set(synonyms).size !== synonyms.length) errors.push('同义词重复，请保留唯一表述。');
    const s = draft.settings || {};
    if (draft.kind === 'unit') {
      if (!text(s.symbol)) errors.push('请填写单位符号。');
      if (!text(s.meaning)) errors.push('请填写单位的业务含义。');
    }
    if (draft.kind === 'enum') {
      const values = s.values || [];
      if (!values.length) errors.push('请至少添加一个枚举项。');
      if (values.some(v => !text(v.value) || !text(v.label))) errors.push('枚举项需填写示例值与规范含义。');
      if (new Set(values.map(v => text(v.value))).size !== values.length) errors.push('枚举示例值重复。');
    }
    if (draft.kind === 'time') {
      if (!text(s.timezone) || !text(s.period)) errors.push('请填写时间口径的时区与周期。');
      if (!s.start || !s.end || !Number.isFinite(Date.parse(s.start)) || !Number.isFinite(Date.parse(s.end))) errors.push('请选择有效的示例开始与结束日期。');
      else if (Date.parse(s.end) < Date.parse(s.start)) errors.push('结束日期不能早于开始日期。');
    }
    if (draft.kind === 'metric') {
      for (const [field, label] of [['formula', '计算含义'], ['grain', '统计粒度'], ['timeScope', '时间范围'], ['include', '纳入条件'], ['exclude', '排除条件'], ['unit', '指标单位'], ['inputConcept', '输入概念']]) {
        if (!text(s[field])) errors.push(`请填写指标的${label}。`);
      }
    }
    return errors;
  }

  function releaseErrors(store, item) {
    if (!item?.draft) return ['当前条目没有待发布草稿。'];
    const draft = item.draft;
    const errors = validateDraft(draft, store.items, item.id);
    if (!text(draft.scope)) errors.push('发布前请明确适用范围。');
    if (!text(draft.changeNote)) errors.push('发布前请填写变更说明。');
    if (!text(draft.source?.title) || !text(draft.source?.version)) errors.push('发布前请补充依据名称与来源版本。');
    if (draft.source?.available === false) errors.push('依据来源不可用，请重新核对出处。');
    for (const mapping of draft.mappings || []) {
      if (!text(mapping.sourceName) || !text(mapping.sourceTerm) || !text(mapping.sourceVersion) || !text(mapping.targetRef) || !text(mapping.targetVersion)) errors.push('映射需明确来源词汇、来源版本、目标引用与版本。');
      if (mapping.status !== 'confirmed') errors.push(`映射“${mapping.sourceTerm || '未命名'}”仍待核对。`);
      if (mapping.available === false) errors.push(`映射来源“${mapping.sourceName || '未命名'}”不可用。`);
    }
    return errors;
  }

  function saveDraft(store, id, draft, role = 'editor') {
    if (role === 'viewer') return blocked('模拟只读身份没有编辑权限。');
    const item = find(store, id);
    if (!item) return blocked('未找到该语义条目。');
    const errors = validateDraft(draft, store.items, id);
    if (errors.length) return blocked(errors);
    item.draft = clone(draft);
    item.review = null;
    return {ok: true, errors: []};
  }

  function createItem(store, draft, role = 'editor') {
    if (role === 'viewer') return blocked('模拟只读身份没有新建权限。');
    const errors = validateDraft(draft, store.items);
    if (errors.length) return blocked(errors);
    const id = `${draft.key}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    store.items.push({id, versions: [], draft: clone(draft), review: null, deprecated: false});
    return {ok: true, errors: [], id};
  }

  function reviewItem(store, id, role = 'editor') {
    if (role === 'viewer') return blocked('模拟只读身份没有核对权限。');
    const item = find(store, id);
    const errors = releaseErrors(store, item);
    if (errors.length) return blocked(errors);
    item.review = {checked: true, signature: signature(item.draft), checkedAt: new Date().toISOString()};
    return {ok: true, errors: []};
  }

  function publishItem(store, id, role = 'editor') {
    if (role !== 'editor') return blocked('当前模拟身份没有发布权限。');
    const item = find(store, id);
    const errors = releaseErrors(store, item);
    if (errors.length) return blocked(errors);
    if (!item.review?.checked || item.review.signature !== signature(item.draft)) return blocked('请先核对当前草稿；修改后需要重新核对。');
    const previous = item.versions.at(-1)?.version;
    const version = previous ? `${Number(previous.split('.')[0])}.${Number(previous.split('.')[1] || 0) + 1}` : '1.0';
    item.versions.push({version, snapshot: clone(item.draft), publishedAt: new Date().toISOString()});
    item.draft = null;
    item.review = null;
    return {ok: true, errors: [], version};
  }

  function createDemo() {
    const base = {
      name: '业务伙伴', key: 'business_partner', kind: 'concept',
      definition: '与企业存在明确业务往来的组织或个人，是客户、供应方等角色共同引用的业务概念。',
      synonyms: ['合作方', '往来单位'], description: '描述业务含义，不等同于某个系统中的单一记录。',
      scope: '示例企业的业务协作领域', examples: '正例：示例合作组织 A。反例：尚未建立业务往来的匿名访问者。',
      source: {title: '示范术语说明', version: 'v1', location: '第 2 节 · 业务参与者', excerpt: '业务伙伴用于描述存在业务往来的组织或个人，各系统可使用不同名称。', available: true},
      changeNote: '建立统一业务含义。', settings: {},
      mappings: [
        {id: 'map-a', sourceType: 'system', sourceName: '示例 A 系统', sourceVersion: 'v1', sourceTerm: '合作方', targetRef: '业务伙伴', targetVersion: '1.0', note: '业务含义一致；来源结构由数据中心获取。', status: 'confirmed', available: true},
        {id: 'map-concept', sourceType: 'ontology', sourceName: '示例对象目录', sourceVersion: 'v1', sourceTerm: '业务参与对象', targetRef: '业务伙伴', targetVersion: '1.0', note: 'ONTO-02 示例概念引用，尚未制作该模块。', status: 'confirmed', available: true},
        {id: 'map-knowledge', sourceType: 'knowledge', sourceName: '示范术语说明', sourceVersion: 'v1', sourceTerm: '业务往来主体', targetRef: '业务伙伴', targetVersion: '1.0', note: '引用 AI 知识库资料的示例片段，原文与规范定义分别保留。', status: 'confirmed', available: true}
      ]
    };
    const published = (id, overrides) => ({id, versions: [{version: '1.0', snapshot: {...clone(base), mappings: [], ...overrides}, publishedAt: '2026-10-12T02:00:00.000Z'}], draft: null, review: null, deprecated: false});
    const partner = published('partner', base);
    const status = published('status', {name: '业务状态', key: 'business_status', kind: 'enum', synonyms: ['启用状态'], definition: '表明业务对象在当前业务范围内是否处于有效使用状态。', settings: {values: [{value: 'active', label: '有效', description: '纳入当前业务使用范围。'}, {value: 'inactive', label: '停用', description: '保留历史含义，停止新增使用。'}]}});
    const unit = published('quantity-unit', {name: '数量单位：件', key: 'quantity_unit', kind: 'unit', synonyms: ['件数'], definition: '按独立业务单元计量数量的规范单位。', settings: {symbol: '件', meaning: '一个可独立识别的业务单元。', referenceUnit: '单元', attributes: '示例数量属性'}});
    const time = published('natural-month', {name: '自然月', key: 'calendar_month', kind: 'time', synonyms: ['月度周期'], definition: '以指定时区的日历月为统计周期，起始日期包含，结束日期按当日结束计入。', settings: {timezone: 'Asia/Shanghai', period: 'month', start: '2026-10-01', end: '2026-10-31'}});
    const metric = published('active-count', {name: '有效业务对象数', key: 'active_object_count', kind: 'metric', synonyms: ['有效对象数量'], definition: '在明确范围与时间口径内，按统一对象标识去重后处于有效状态的对象数量。', settings: {formula: 'COUNT DISTINCT（统一对象标识）', grain: '按业务领域 / 自然月', timeScope: '自然月，Asia/Shanghai', include: '业务状态为有效的对象', exclude: '停用对象和重复来源记录', unit: '件', inputConcept: '业务伙伴 / 业务状态'}});
    metric.draft = {...clone(metric.versions[0].snapshot), description: '示例修订：补充重复来源记录的排除说明。', changeNote: '补充指标排除范围，等待口径核对。'};
    const term = published('entity-key', {name: '统一对象标识', key: 'unified_object_key', kind: 'term', definition: '跨来源引用同一真实业务对象的业务标识。', synonyms: ['统一业务身份'], description: '格式、唯一性与识别机制仍待进一步讨论。'});
    const candidate = {id: 'candidate', versions: [], draft: {...clone(base), name: '合作方（候选）', key: 'partner_candidate', definition: '示例候选定义，待澄清是否只包含组织。', changeNote: '来自示例 B 系统的业务词汇，需要核对范围。', mappings: [{id: 'map-b', sourceType: 'system', sourceName: '示例 B 系统', sourceVersion: 'v2', sourceTerm: '伙伴', targetRef: '业务伙伴', targetVersion: '1.0', note: '含义可能仅覆盖组织，与当前定义存在范围差异。', status: 'pending', available: true}]}, review: null, deprecated: false};
    return {schemaVersion: 1, items: [partner, status, unit, time, metric, term, candidate]};
  }
  return {clone, current, find, createDemo, validateDraft, releaseErrors, saveDraft, createItem, reviewItem, publishItem};
});
