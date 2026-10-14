(() => {
  'use strict';
  const S = window.SemanticState;
  const catalog = window.ModuleCatalog;
  const $ = id => document.getElementById(id);
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const kinds = {concept: '概念', term: '术语', unit: '单位', enum: '枚举', time: '时间口径', metric: '指标口径'};
  const sourceTypes = {system: '系统词汇', knowledge: '知识资料', ontology: '本体概念'};
  const storageKey = 'metaontoos-prototype-onto01-v1';
  let store = S.createDemo();
  let storageMessage = '';
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
    if (saved?.schemaVersion === 1 && Array.isArray(saved.items) && saved.items.every(i => typeof i.id === 'string' && Array.isArray(i.versions))) store = saved;
  } catch (_) { storageMessage = '本地示例无法恢复，已载入初始示例。'; }
  const ui = {center: 'ONTO', module: 'ONTO-01', page: 'catalog', search: '', kind: '', status: '', role: 'editor', scenario: 'normal', saveFailure: false, open: false, id: null, view: 'detail', tab: 'definition', version: null, previewSnapshot: null, form: null, original: '', errors: [], returnFocus: null, reviewOpen: false};
  let toastTimer;

  function persist() {
    try { localStorage.setItem(storageKey, JSON.stringify(store)); return true; }
    catch (_) { toast('浏览器本地保存不可用；当前页仍可演示，刷新可能丢失变更。'); return false; }
  }
  function toast(message) {
    clearTimeout(toastTimer); $('toast').textContent = message; $('toast').hidden = false;
    toastTimer = setTimeout(() => { $('toast').hidden = true; }, 6000);
  }
  const button = (label, action, extra = '', cls = '') => `<button type="button" class="button ${cls}" data-action="${action}" ${extra}>${label}</button>`;
  const badge = (label, cls = 'neutral') => `<span class="badge ${cls}">${escape(label)}</span>`;
  const currentItem = () => S.find(store, ui.id);
  const display = item => item.versions.at(-1)?.snapshot || item.draft;
  const latest = item => item.versions.at(-1);
  const fmtDate = value => new Date(value).toLocaleString('zh-CN', {timeZone: 'Asia/Shanghai', hour12: false});
  const disabledEdit = () => ui.role === 'viewer' ? 'disabled title="模拟只读身份没有编辑权限"' : '';

  function renderShell() {
    const order = ['ONTO', 'DATA', 'AI', 'APP', 'SHARED'];
    $('center-nav').innerHTML = order.map(id => catalog.find(c => c.id === id)).filter(Boolean).map(c => `<button class="center-button ${ui.center === c.id ? 'active' : ''}" data-center="${c.id}" ${ui.center === c.id ? 'aria-current="page"' : ''}>${escape(c.name)}</button>`).join('');
    const center = catalog.find(c => c.id === ui.center);
    $('sidebar-heading').innerHTML = `<span class="eyebrow">${ui.center === 'ONTO' ? '业务含义的核心' : '能力与模块'}</span><strong>${escape(center.name)}</strong>`;
    $('module-nav').innerHTML = center.modules.map(m => `<button class="module-button ${ui.module === m.id ? 'active' : ''}" data-module="${m.id}" ${ui.module === m.id ? 'aria-current="page"' : ''}><span class="module-number">${m.id.split('-')[1]}</span><span>${escape(m.name)}</span>${m.id === 'ONTO-01' ? '<span class="badge draft">原型</span>' : ''}</button>`).join('');
  }

  function reviewPanel() {
    return `<details class="review-panel" id="review-panel" ${ui.reviewOpen ? 'open' : ''}><summary>原型评审与状态演示 <span class="muted">覆盖 4 项功能 · 所有交互为模拟</span></summary>
      <div class="status-controls"><label class="filter-field">模拟身份<select class="select" id="demo-role"><option value="editor" ${ui.role === 'editor' ? 'selected' : ''}>可编辑与发布</option><option value="no-publish" ${ui.role === 'no-publish' ? 'selected' : ''}>可编辑，无发布权限</option><option value="viewer" ${ui.role === 'viewer' ? 'selected' : ''}>只读</option></select></label>
      <label class="filter-field">页面情境<select class="select" id="demo-scenario"><option value="normal" ${ui.scenario === 'normal' ? 'selected' : ''}>正常数据</option><option value="empty" ${ui.scenario === 'empty' ? 'selected' : ''}>空目录</option><option value="error" ${ui.scenario === 'error' ? 'selected' : ''}>加载失败</option><option value="denied" ${ui.scenario === 'denied' ? 'selected' : ''}>无查看权限</option></select></label>
      <label class="radio-row"><input type="checkbox" id="save-failure" ${ui.saveFailure ? 'checked' : ''}>模拟保存失败</label>${button('导出示例状态', 'export', '', 'small')}${button('重置示例', 'reset', '', 'small')}</div>
      <div class="review-grid">${[['01', '术语、概念、同义词与说明'], ['02', '单位、枚举、时间与指标口径'], ['03', '系统词汇、资料与本体概念映射'], ['04', '依据、范围与独立发布版本']].map(([n, t]) => `<div class="coverage-item"><span class="mono">ONTO-01.${n}</span><strong>${t}</strong><span class="muted">已提供模拟交互，等待评审反馈</span></div>`).join('')}</div>
      <p class="footer-note">架构共识与原型完成状态分别记录。发布核对方式、权限情境和停用处理是本次页面建议。<a href="status.md" target="_blank" rel="noopener">查看状态台账</a></p></details>`;
  }

  function renderMain() {
    renderShell();
    const center = catalog.find(c => c.id === ui.center);
    const module = center.modules.find(m => m.id === ui.module);
    if (ui.module !== 'ONTO-01') {
      $('main-content').innerHTML = `<div class="breadcrumb">MetaOntoOS / ${escape(center.name)}</div><div class="page-heading"><div><span class="eyebrow">模块范围预览</span><h1>${escape(module.name)}</h1><p class="page-description">${escape(module.scope)}</p></div>${badge('原型未开始')}</div><section class="panel center-placeholder"><h2>下一步逐模块完善</h2><p class="muted">当前提供 ONTO-01 语义库。此页展示架构清单范围，功能细化仍为讨论稿。</p><ul class="check-list">${module.functions.map((f, i) => `<li class="check-item"><span class="mono">${module.id}.${String(i + 1).padStart(2, '0')}</span><span>${escape(f)}</span></li>`).join('')}</ul><div class="alert warning">职责边界：${escape(module.boundary)}</div>${button('返回语义库原型', 'home', '', 'primary')}</section>`;
      return;
    }
    const published = store.items.filter(i => i.versions.length).length;
    const drafts = store.items.filter(i => i.draft).length;
    const mappings = store.items.reduce((n, i) => n + (S.current(i)?.mappings?.length || 0), 0);
    $('main-content').innerHTML = `<div class="breadcrumb">本体中心 / 业务语义</div>
      <div class="page-heading"><div><span class="eyebrow">SEMANTIC LIBRARY</span><h1>语义库</h1><p class="page-description">让业务词汇、系统表述与分析口径拥有共同的含义。</p></div><div class="heading-actions">${button('新建语义', 'new', `id="new-semantic" ${disabledEdit()}`, 'primary')}</div></div>
      <div class="stats-grid">${[[store.items.length, '语义条目', '业务语言的共同基础'], [published, '已发布', '逐条维护独立版本'], [drafts, '修改草稿', '核对后再正式生效'], [mappings, '语义关联', '保留词汇与资料依据']].map(([n, t, d]) => `<div class="stat-card"><span class="stat-label">${t}</span><strong class="stat-number">${n.toString().padStart(2, '0')}</strong><span class="stat-note">${d}</span></div>`).join('')}</div>
      <div class="tabs" role="tablist" aria-label="语义库页面">${[['catalog', '语义目录'], ['dictionaries', '口径与字典'], ['mappings', '语义映射']].map(([p, t]) => `<button class="tab ${ui.page === p ? 'active' : ''}" role="tab" aria-selected="${ui.page === p}" data-page="${p}">${t}</button>`).join('')}</div>
      <div class="toolbar"><label class="search-field"><span class="sr-only">搜索语义</span><input id="semantic-search" class="input" type="search" placeholder="搜索名称、同义词或系统词汇…" value="${escape(ui.search)}" aria-label="搜索语义"></label><select class="select" id="kind-filter" aria-label="语义类别"><option value="">全部类别</option>${Object.entries(kinds).map(([k, t]) => `<option value="${k}" ${ui.kind === k ? 'selected' : ''}>${t}</option>`).join('')}</select><select class="select" id="status-filter" aria-label="定义状态"><option value="">全部状态</option><option value="published" ${ui.status === 'published' ? 'selected' : ''}>已发布</option><option value="draft" ${ui.status === 'draft' ? 'selected' : ''}>有草稿</option><option value="pending" ${ui.status === 'pending' ? 'selected' : ''}>待核对映射</option></select><span class="result-count" id="result-count"></span></div>
      ${ui.role !== 'editor' ? `<div class="status-notice">${ui.role === 'viewer' ? '当前为模拟只读身份，可浏览已发布定义与历史，编辑和发布不可用。' : '当前模拟身份可编辑与核对，没有发布权限。'}</div>` : ''}<div id="page-data"></div>
      <p class="footer-note">语义库维护规范含义；资料原文由 AI 知识库管理，实际记录获取由数据中心负责。</p>${reviewPanel()}`;
    $('semantic-search').addEventListener('input', event => { ui.search = event.target.value; renderData(); });
    $('kind-filter').addEventListener('change', event => { ui.kind = event.target.value; renderData(); });
    $('status-filter').addEventListener('change', event => { ui.status = event.target.value; renderData(); });
    $('demo-role').addEventListener('change', event => { ui.role = event.target.value; renderMain(); });
    $('demo-scenario').addEventListener('change', event => { ui.scenario = event.target.value; renderMain(); });
    $('save-failure').addEventListener('change', event => { ui.saveFailure = event.target.checked; });
    $('review-panel').addEventListener('toggle', event => { ui.reviewOpen = event.target.open; });
    renderData();
  }

  function filteredItems() {
    const query = ui.search.toLocaleLowerCase();
    return store.items.filter(item => {
      const d = S.current(item), p = display(item);
      const terms = [d.name, d.key, d.definition, ...(d.synonyms || []), ...(d.mappings || []).map(m => m.sourceTerm), p.name];
      return (!query || terms.join(' ').toLocaleLowerCase().includes(query)) && (!ui.kind || d.kind === ui.kind) &&
        (!ui.status || (ui.status === 'published' && item.versions.length) || (ui.status === 'draft' && item.draft) || (ui.status === 'pending' && d.mappings.some(m => m.status !== 'confirmed')));
    }).filter(i => ui.page !== 'dictionaries' || ['unit', 'enum', 'time', 'metric'].includes(S.current(i).kind));
  }
  function empty(title, text, action = '') { return `<div class="empty-state"><div class="empty-icon" aria-hidden="true">◇</div><h2>${title}</h2><p>${text}</p>${action}</div>`; }
  function renderData() {
    const items = filteredItems();
    $('result-count').textContent = `${items.length} 个条目`;
    const target = $('page-data');
    if (ui.scenario === 'error') { target.innerHTML = empty('模拟加载失败', '无法读取示例目录。点击重试恢复正常情境。', button('重试加载', 'retry', '', 'primary')); return; }
    if (ui.scenario === 'denied') { target.innerHTML = empty('模拟无查看权限', '当前情境无法查看目录内容，可在评审面板切回正常数据。'); return; }
    if (ui.scenario === 'empty') { target.innerHTML = empty('语义库还没有内容', '这是空目录演示。新建一个语义草稿，或恢复示例数据。', button('新建语义', 'new', disabledEdit(), 'primary') + button('恢复示例展示', 'retry')); return; }
    if (!items.length) { target.innerHTML = empty('没有找到匹配的语义', '试试其他名称、同义词或筛选条件。', button('清除筛选', 'clear')); return; }
    if (ui.page === 'mappings') {
      target.innerHTML = `<div class="status-notice">业务含义的对应在这里核对。源结构、技术转换与知识原文保持各中心归属。</div><div class="section-stack">${items.map(item => {
        const d = S.current(item);
        return `<section class="mapping-card"><div class="panel-heading"><div><strong>${escape(d.name)}</strong> ${badge(item.draft ? '草稿映射' : '已发布映射', item.draft ? 'draft' : 'published')}</div>${button('维护映射', 'edit-mappings', `data-id="${item.id}" ${disabledEdit()}`, 'small')}</div>${(d.mappings || []).length ? d.mappings.map(m => `<div class="mapping-grid"><div><span class="muted">${sourceTypes[m.sourceType]} · 示例引用</span><strong>${escape(m.sourceTerm)}</strong><small>${escape(m.sourceName)} · ${escape(m.sourceVersion)}</small></div><span aria-hidden="true">→</span><div><strong>${escape(m.targetRef)}</strong><small>明确引用 v${escape(m.targetVersion)}</small></div><div>${badge(m.status === 'confirmed' ? '已核对' : '待核对', m.status === 'confirmed' ? 'published' : 'warning')}${m.available === false ? badge('来源不可用', 'warning') : ''}</div><p class="muted">${escape(m.note)}</p></div>`).join('') : '<p class="muted">尚无映射，可在草稿中添加系统词汇、资料或本体概念引用。</p>'}</section>`;
      }).join('')}</div>`;
      return;
    }
    const cards = ui.page === 'dictionaries' ? `<div class="mapping-grid">${[['unit', '单位', '统一计量含义'], ['enum', '枚举', '说明每个业务值'], ['time', '时间口径', '明确周期与边界'], ['metric', '指标口径', '解释计算与范围']].map(([k, t, d]) => `<button class="panel reference-card" data-action="kind" data-kind="${k}"><strong>${t}</strong><span class="muted">${d}</span></button>`).join('')}</div>` : '';
    target.innerHTML = cards + `<div class="table-wrap"><table class="data-table"><thead><tr><th>规范语义</th><th>类别</th><th>适用范围</th><th>发布 / 草稿</th><th>依据</th><th><span class="sr-only">操作</span></th></tr></thead><tbody>${items.map(item => {
      const d = display(item), v = latest(item), changes = item.draft;
      return `<tr data-testid="semantic-row-${item.id}"><td><button class="link-button semantic-name" data-action="detail" data-id="${item.id}"><span class="name-symbol" aria-hidden="true">${{concept: '◇', term: 'T', unit: '#', enum: '≡', time: '◷', metric: '∑'}[d.kind]}</span><span><strong>${escape(d.name)}</strong><small class="mono">${escape(d.key)}</small></span></button></td><td>${kinds[d.kind]}</td><td><span class="muted">${escape(d.scope)}</span></td><td>${v ? badge('v' + v.version, item.deprecated ? 'neutral' : 'published') : badge('未发布', 'neutral')} ${changes ? badge('有草稿', 'draft') : ''}${item.deprecated ? badge('已停用', 'warning') : ''}</td><td><span>${escape(d.source?.title || '待补充')}</span><small class="muted">${escape(d.source?.version || '来源未明确')}</small></td><td>${button(ui.page === 'dictionaries' ? '示例预览' : '查看', ui.page === 'dictionaries' ? 'preview' : 'detail', `data-id="${item.id}"`, 'small quiet')}</td></tr>`;
    }).join('')}</tbody></table></div>`;
  }

  function sourceMarkup(source) {
    return `<article class="reference-card"><div class="panel-heading"><strong>${escape(source?.title || '尚未填写依据')}</strong>${badge(source?.available === false ? '来源不可用' : '示例资料引用', source?.available === false ? 'warning' : 'neutral')}</div><p class="muted">${escape(source?.version || '版本未明确')} · ${escape(source?.location || '位置未明确')}</p><blockquote>${escape(source?.excerpt || '未填写引用片段')}</blockquote><p class="field-help">此处展示虚构资料的引用。规范定义与资料原文分别保留，资料不自动成为已发布语义。</p></article>`;
  }
  function settingsMarkup(d) {
    const s = d.settings || {};
    if (d.kind === 'enum') return `<div class="table-wrap"><table class="data-table"><thead><tr><th>示例值</th><th>规范含义</th><th>业务说明</th></tr></thead><tbody>${(s.values || []).map(v => `<tr><td class="mono">${escape(v.value)}</td><td>${escape(v.label)}</td><td>${escape(v.description)}</td></tr>`).join('')}</tbody></table></div>`;
    const labels = d.kind === 'unit' ? {symbol: '符号', meaning: '业务含义', referenceUnit: '参考单位', attributes: '适用属性'} : d.kind === 'time' ? {timezone: '时区', period: '周期', start: '示例开始（包含）', end: '示例结束（当天计入）'} : d.kind === 'metric' ? {inputConcept: '输入概念', formula: '计算含义', grain: '统计粒度', timeScope: '时间范围', unit: '单位', include: '纳入条件', exclude: '排除条件'} : {};
    return `<div class="field-grid">${Object.entries(labels).map(([k, t]) => `<div class="field"><span class="field-label">${t}</span><p>${escape(s[k] || '未填写')}</p></div>`).join('')}</div>`;
  }
  function detailContent() {
    const item = currentItem();
    const version = ui.version === 'draft' ? null : item.versions.find(v => v.version === ui.version) || latest(item);
    const d = ui.version === 'draft' ? item.draft : version?.snapshot || item.draft;
    if (!d) return empty('版本不可用', '请重新选择已发布版本或草稿。');
    const header = `<div class="detail-heading"><span class="mono">${escape(d.key)}</span><div>${badge(kinds[d.kind])} ${badge(version ? '已发布 v' + version.version : '修改草稿', version ? 'published' : 'draft')}${item.deprecated ? badge('已停用', 'warning') : ''}</div></div>`;
    const tabs = `<div class="detail-tabs" role="tablist" aria-label="语义详情">${[['definition', '业务含义'], ['mappings', '关联与映射'], ['source', '来源与范围'], ['versions', '版本历史']].map(([t, n]) => `<button class="detail-tab ${ui.tab === t ? 'active' : ''}" data-action="detail-tab" data-tab="${t}" role="tab" aria-selected="${ui.tab === t}">${n}</button>`).join('')}</div>`;
    let content = '';
    if (ui.tab === 'definition') content = `<section class="detail-section"><h3>规范定义</h3><p>${escape(d.definition)}</p><h3>同义词</h3><div class="chip-row">${(d.synonyms || []).map(t => `<span class="chip">${escape(t)}</span>`).join('') || '<span class="muted">暂无同义词</span>'}</div><h3>业务说明</h3><p>${escape(d.description || '暂无补充说明')}</p><h3>正反示例</h3><p>${escape(d.examples || '暂无示例')}</p>${['unit', 'enum', 'time', 'metric'].includes(d.kind) ? '<h3>规范口径</h3>' + settingsMarkup(d) + button('查看固定示例预览', 'preview', `data-id="${item.id}"`, 'small') : ''}</section>`;
    if (ui.tab === 'mappings') content = `<section class="detail-section"><p class="muted">来源业务表述 → 规范语义。引用包含来源和明确版本。</p>${(d.mappings || []).map(m => `<article class="reference-card"><div class="panel-heading"><strong>${escape(m.sourceTerm)} → ${escape(m.targetRef)}</strong>${badge(m.status === 'confirmed' ? '已核对' : '含义待核对', m.status === 'confirmed' ? 'published' : 'warning')}</div><p>${sourceTypes[m.sourceType]} · ${escape(m.sourceName)} / ${escape(m.sourceVersion)} · 目标 v${escape(m.targetVersion)}</p><p class="muted">${escape(m.note)}</p>${m.available === false ? '<div class="alert warning">示例引用不可用或不可访问，发布前需要核对。</div>' : ''}<small class="muted">示例引用，相关模块尚未制作</small></article>`).join('') || empty('尚无语义映射', '可以在草稿中添加不同系统词汇、知识资料或本体概念的对应。')}${button('编辑草稿映射', 'edit-mappings', `data-id="${item.id}" ${disabledEdit()}`)}</section>`;
    if (ui.tab === 'source') content = `<section class="detail-section"><h3>适用范围</h3><p>${escape(d.scope || '范围尚未明确')}</p><h3>来源依据</h3>${sourceMarkup(d.source)}<h3>示例消费者与影响</h3>${impactMarkup(d)}${button('维护来源与范围', 'edit-source', `data-id="${item.id}" ${disabledEdit()}`)}</section>`;
    if (ui.tab === 'versions') content = `<section class="detail-section"><div class="status-notice">每个语义条目独立发布；已发布历史保持只读，消费者引用明确版本。</div>${item.draft ? `<article class="version-card"><div class="version-head"><strong>修改草稿</strong>${button('查看草稿', 'view-version', 'data-version="draft"', 'small')}</div><p>${escape(item.draft.changeNote || '变更说明待补充')}</p></article>` : ''}${[...item.versions].reverse().map(v => `<article class="version-card"><div class="version-head"><strong>v${escape(v.version)}</strong>${badge('已发布', 'published')}${button('查看此版本', 'view-version', `data-version="${v.version}"`, 'small')}</div><p>${escape(v.snapshot.changeNote)}</p><small class="muted">模拟发布时间 ${fmtDate(v.publishedAt)}</small></article>`).join('')}${item.versions.length + Number(Boolean(item.draft)) >= 2 ? comparisonMarkup(item) : '<p class="muted">已有两个版本或存在修订草稿时可比较差异。</p>'}</section>`;
    return header + tabs + content;
  }

  function impactMarkup(d) {
    return `<div class="impact-card"><strong>示例引用 · 影响待核对</strong><p>对象属性、规则、指标、数据映射、AI 资源及应用可能引用“${escape(d.name)}”。这里展示示例依赖，不更新其他条目或运行中的任务。</p><ul><li>ONTO-02 示例属性：业务含义引用</li><li>DATA-02 示例映射：业务对应需保持兼容</li><li>APP-04 示例分析：明确适用语义版本</li></ul></div>`;
  }
  function comparisonMarkup(item) {
    const options = item.versions.map(v => [v.version, 'v' + v.version]);
    if (item.draft) options.push(['draft', '修改草稿']);
    const option = selected => options.map(([v, n]) => `<option value="${v}" ${selected === v ? 'selected' : ''}>${n}</option>`).join('');
    const before = options[Math.max(0, options.length - 2)][0], after = options.at(-1)[0];
    return `<h3>版本比较</h3><div class="field-grid"><label class="field">比较基准<select class="select" id="compare-before">${option(before)}</select></label><label class="field">比较目标<select class="select" id="compare-after">${option(after)}</select></label></div><div id="version-diff">${diffMarkup(snapshot(item, before), snapshot(item, after))}</div>`;
  }
  const snapshot = (item, version) => version === 'draft' ? item.draft : item.versions.find(v => v.version === version)?.snapshot;
  function diffMarkup(before, after) {
    if (!before || !after) return '<p>比较版本不存在。</p>';
    const fields = {name: '规范名称', key: '语义标识', kind: '语义类别', definition: '概念定义', synonyms: '同义词', description: '业务说明', examples: '正反示例', scope: '适用范围', source: '来源依据', settings: '口径配置', mappings: '映射与引用', changeNote: '变更说明'};
    const changes = Object.entries(fields).filter(([k]) => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
    const readable = value => Array.isArray(value) && value.every(v => typeof v === 'string') ? value.join('、') : typeof value === 'object' ? JSON.stringify(value, null, 2) : String(value || '未填写');
    return changes.length ? changes.map(([k, label]) => `<h4>${label}</h4><div class="comparison-grid"><div class="comparison-card"><span class="muted">比较基准</span><pre>${escape(readable(before[k]))}</pre></div><div class="comparison-card changed"><span class="muted">比较目标</span><pre>${escape(readable(after[k]))}</pre></div></div>`).join('') : '<div class="alert success">选定版本的定义内容一致。</div>';
  }

  function field(label, name, value, type = 'text', help = '') {
    const control = type === 'textarea' ? `<textarea class="textarea" name="${name}" rows="3">${escape(value)}</textarea>` : `<input class="input" name="${name}" type="${type}" value="${escape(value)}">`;
    return `<label class="field ${type === 'textarea' ? 'full' : ''}"><span class="field-label">${label}</span>${control}${help ? `<span class="field-help">${help}</span>` : ''}</label>`;
  }
  function selectField(label, name, value, choices) {
    return `<label class="field"><span class="field-label">${label}</span><select class="select" name="${name}">${Object.entries(choices).map(([v, n]) => `<option value="${v}" ${String(value) === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label>`;
  }
  function settingsEditor(d) {
    const s = d.settings || {};
    if (d.kind === 'unit') return field('单位符号', 'setting.symbol', s.symbol) + field('单位业务含义', 'setting.meaning', s.meaning) + field('语义参考单位', 'setting.referenceUnit', s.referenceUnit) + field('适用属性（示例引用）', 'setting.attributes', s.attributes);
    if (d.kind === 'enum') return `<div class="field full"><h3>枚举项与规范含义</h3>${(s.values || []).map((v, i) => `<div class="enum-row"><div class="field-grid">${field('示例值', `enum.${i}.value`, v.value)}${field('规范含义', `enum.${i}.label`, v.label)}${field('业务说明', `enum.${i}.description`, v.description)}</div><div class="form-actions">${button('上移', 'enum-up', `data-index="${i}" ${i === 0 ? 'disabled' : ''}`, 'small')}${button('下移', 'enum-down', `data-index="${i}" ${i === s.values.length - 1 ? 'disabled' : ''}`, 'small')}${button('移除枚举项', 'enum-remove', `data-index="${i}"`, 'small quiet')}</div></div>`).join('')}${button('添加枚举项', 'enum-add', '', 'small')}</div>`;
    if (d.kind === 'time') return field('时区', 'setting.timezone', s.timezone) + selectField('周期', 'setting.period', s.period, {month: '自然月', day: '自然日', year: '自然年', custom: '自定义范围'}) + field('示例开始日期（包含）', 'setting.start', s.start, 'date') + field('示例结束日期（当天计入）', 'setting.end', s.end, 'date');
    if (d.kind === 'metric') return field('输入概念', 'setting.inputConcept', s.inputConcept) + field('指标单位', 'setting.unit', s.unit) + field('计算含义', 'setting.formula', s.formula, 'textarea', '维护业务含义；可执行计算由数据中心实施。') + field('统计粒度', 'setting.grain', s.grain) + field('时间范围', 'setting.timeScope', s.timeScope) + field('纳入条件', 'setting.include', s.include, 'textarea') + field('排除条件', 'setting.exclude', s.exclude, 'textarea');
    return '';
  }
  function editorContent() {
    const d = ui.form;
    const tabs = `<div class="detail-tabs">${[['definition', '定义与口径'], ['source', '来源与范围'], ['mappings', '词汇与引用映射']].map(([t, n]) => `<button class="detail-tab ${ui.tab === t ? 'active' : ''}" data-action="editor-tab" data-tab="${t}">${n}</button>`).join('')}</div>`;
    let fields = '';
    if (ui.tab === 'definition') fields = `<div class="field-grid">${field('规范名称', 'name', d.name)}${field('语义标识', 'key', d.key, 'text', '示例格式与唯一性范围，后续仍可讨论。')}${selectField('语义类别', 'kind', d.kind, kinds)}${field('同义词', 'synonyms', d.synonyms.join('、'), 'text', '以顿号、逗号或换行分隔；保存后可单独移除。')}${field('概念定义', 'definition', d.definition, 'textarea')}${field('业务说明', 'description', d.description, 'textarea')}${field('正反示例', 'examples', d.examples, 'textarea')}${settingsEditor(d)}${field('变更说明', 'changeNote', d.changeNote, 'textarea')}</div>${['unit', 'enum', 'time', 'metric'].includes(d.kind) ? button('预览当前口径（示例）', 'editor-preview', '', 'small') + '<div id="editor-preview"></div>' : ''}`;
    if (ui.tab === 'source') fields = `<div class="field-grid">${field('适用范围', 'scope', d.scope, 'textarea')}${field('依据名称', 'sourceTitle', d.source.title)}${field('来源版本', 'sourceVersion', d.source.version)}${field('资料位置', 'sourceLocation', d.source.location)}${selectField('来源可用性（模拟）', 'sourceAvailable', d.source.available !== false, {true: '可访问', false: '不可访问或已失效'})}${field('引用片段', 'sourceExcerpt', d.source.excerpt, 'textarea')}</div><div class="status-notice">原文管理仍归 AI 知识库；此处维护规范定义采用的依据引用。</div>`;
    if (ui.tab === 'mappings') fields = `<p class="muted">系统词汇、知识资料和本体概念都通过引用关联，明确目标语义及版本。</p>${d.mappings.map((m, i) => `<section class="reference-card"><div class="panel-heading"><strong>语义映射 ${i + 1}</strong>${button('移除映射', 'mapping-remove', `data-index="${i}"`, 'small quiet')}</div><div class="field-grid">${selectField('来源类别', `map.${i}.sourceType`, m.sourceType, sourceTypes)}${field('来源资源（示例）', `map.${i}.sourceName`, m.sourceName)}${field('来源版本', `map.${i}.sourceVersion`, m.sourceVersion)}${field('原始表述', `map.${i}.sourceTerm`, m.sourceTerm)}${field('目标语义 / 概念引用', `map.${i}.targetRef`, m.targetRef)}${field('目标版本', `map.${i}.targetVersion`, m.targetVersion)}${selectField('含义核对状态', `map.${i}.status`, m.status, {pending: '待核对或有歧义', confirmed: '已核对含义'})}${selectField('引用可用性（模拟）', `map.${i}.available`, m.available !== false, {true: '可访问', false: '不可访问或已失效'})}${field('对应说明与差异', `map.${i}.note`, m.note, 'textarea')}</div></section>`).join('')}${button('添加语义映射', 'mapping-add')}`;
    return `<div class="status-notice">修改先保存草稿，已发布版本保持原样。语义条目可独立核对发布。</div>${tabs}<div id="form-errors" role="alert">${ui.errors.length ? `<div class="alert error"><strong>请核对以下内容</strong><ul>${ui.errors.map(e => `<li>${escape(e)}</li>`).join('')}</ul></div>` : ''}</div><form id="semantic-form" class="editor-form" novalidate>${fields}</form>`;
  }

  function gatherForm() {
    if (!ui.open || ui.view !== 'edit' || !ui.form || !$('semantic-form')) return ui.form;
    const d = S.clone(ui.form);
    for (const [name, value] of new FormData($('semantic-form'))) {
      if (name === 'synonyms') d.synonyms = String(value).split(/[、,，\n]/).map(v => v.trim()).filter(Boolean);
      else if (name.startsWith('setting.')) d.settings[name.slice(8)] = value;
      else if (name.startsWith('enum.')) { const [, index, key] = name.split('.'); d.settings.values[Number(index)][key] = value; }
      else if (name.startsWith('map.')) { const [, index, key] = name.split('.'); d.mappings[Number(index)][key] = key === 'available' ? value === 'true' : value; }
      else if (name.startsWith('source')) { const map = {sourceTitle: 'title', sourceVersion: 'version', sourceLocation: 'location', sourceExcerpt: 'excerpt', sourceAvailable: 'available'}; d.source[map[name]] = name === 'sourceAvailable' ? value === 'true' : value; }
      else d[name] = value;
    }
    ui.form = d;
    return d;
  }

  function previewMarkup(d) {
    const s = d.settings || {};
    if (d.kind === 'time') return `<div class="metric-preview"><span class="eyebrow">固定日期示例 · ${escape(s.timezone)}</span><h3>${escape(s.start)} 至 ${escape(s.end)}</h3><p>开始日期包含，结束日期按当日结束计入。这是口径预览，没有查询原系统。</p></div>`;
    if (d.kind === 'metric') return `<div class="metric-preview"><span class="eyebrow">固定示例计算 · 无外部查询</span><strong class="stat-number">02</strong><p>5 条固定来源示例 → 排除 2 条停用记录 → 去除 1 条重复来源 → 2 个有效业务对象。</p><p class="muted">业务口径：${escape(s.formula)}；${escape(s.include)}；排除 ${escape(s.exclude)}。数值仅为固定说明样本，不执行输入公式。</p></div>`;
    if (d.kind === 'unit') return `<div class="metric-preview"><span class="eyebrow">单位含义示例</span><h3>3 ${escape(s.symbol)}</h3><p>${escape(s.meaning)}</p><p class="muted">这里只说明规范含义，源字段的技术换算由数据中心实施。</p></div>`;
    if (d.kind === 'enum') return `<div class="metric-preview"><h3>业务值与规范含义</h3>${settingsMarkup(d)}<p class="muted">示例显示枚举解释，不修改企业记录。</p></div>`;
    return sourceMarkup(d.source);
  }

  function publishContent() {
    const item = currentItem(), draft = item.draft;
    const errors = S.releaseErrors(store, item);
    return `<div class="alert ${errors.length ? 'warning' : 'success'}"><strong>${errors.length ? '存在需要核对的内容' : item.review?.checked ? '当前草稿已完成模拟内容核对' : '内容完整，可以开始模拟核对'}</strong><p>本次只发布“${escape(draft.name)}”，其他条目、历史版本和业务记录保持当前内容。</p></div><ul class="check-list">${[['定义完整', !S.validateDraft(draft, store.items, item.id).length], ['来源与适用范围已明确', Boolean(draft.scope && draft.source.title && draft.source.version && draft.source.available !== false)], ['映射含义与引用可用性已核对', draft.mappings.every(m => m.status === 'confirmed' && m.available !== false)], ['当前草稿内容已核对', Boolean(item.review?.checked)]].map(([t, ok]) => `<li class="check-item"><span>${ok ? '✓' : '○'}</span><span>${t}</span></li>`).join('')}</ul>${errors.length ? `<div class="alert error"><ul>${errors.map(e => `<li>${escape(e)}</li>`).join('')}</ul></div>` : ''}${ui.role !== 'editor' ? '<div class="alert warning">当前模拟身份没有发布权限。内容核对不授予发布权限。</div>' : ''}<h3>生效范围</h3><p>${escape(draft.scope || '尚未明确')}</p><h3>来源依据</h3>${sourceMarkup(draft.source)}<h3>变更与历史对照</h3>${latest(item) ? diffMarkup(latest(item).snapshot, draft) : '<p>这是该条目的首次发布。</p>'}${impactMarkup(draft)}<p class="footer-note">这里演示内容核对，不预设必须由另一人审批。依赖兼容策略的细节仍待架构讨论。</p>`;
  }

  function renderDrawer() {
    const item = currentItem();
    $('drawer-backdrop').hidden = false;
    document.body.style.overflow = 'hidden';
    const d = ui.view === 'preview' ? ui.previewSnapshot : ui.form || (item && (snapshot(item, ui.version) || S.current(item)));
    $('drawer-title').textContent = ui.view === 'edit' ? (item ? '编辑语义草稿' : '新建语义') : ui.view === 'publish' ? '独立发布核对' : ui.view === 'preview' ? '口径示例预览' : d.name;
    $('drawer-eyebrow').textContent = ui.view === 'edit' ? '保存草稿后再正式生效' : ui.view === 'publish' ? '只发布当前语义条目 · 模拟' : 'SEMANTIC DEFINITION';
    const oldScroll = $('drawer-body').scrollTop;
    $('drawer-body').innerHTML = ui.view === 'edit' ? editorContent() : ui.view === 'publish' ? publishContent() : ui.view === 'preview' ? `<h3>${escape(d.name)}</h3>${badge(ui.version === 'draft' ? '修改草稿预览' : '已发布 v' + ui.version, ui.version === 'draft' ? 'draft' : 'published')}${previewMarkup(d)}` : detailContent();
    $('drawer-body').scrollTop = oldScroll;
    if (ui.view === 'edit') $('drawer-footer').innerHTML = `<span class="save-state" id="save-state">草稿编辑 · 尚未保存</span><div class="form-actions">${button('撤销未保存修改', 'undo', '', 'quiet')}${button('保存草稿', 'save', 'id="save-draft"', 'primary')}</div>`;
    else if (ui.view === 'publish') $('drawer-footer').innerHTML = `${button('返回编辑', 'edit', `data-id="${item.id}"`)}<div class="form-actions">${button('核对当前草稿（模拟）', 'review', 'id="review-definition"')}${button('发布当前条目（模拟）', 'publish', `id="publish-definition" ${!item.review?.checked || ui.role !== 'editor' ? 'disabled' : ''}`, 'primary')}</div>`;
    else if (ui.view === 'preview') $('drawer-footer').innerHTML = button('返回语义详情', 'detail', `data-id="${item.id}"`);
    else $('drawer-footer').innerHTML = `<div class="form-actions">${item.draft ? button(ui.version === 'draft' ? '查看已发布定义' : '查看草稿', 'view-version', `data-version="${ui.version === 'draft' && item.versions.length ? latest(item).version : 'draft'}" ${!item.versions.length && ui.version === 'draft' ? 'disabled' : ''}`) : ''}${item.versions.length ? button(item.deprecated ? '查看停用影响' : '停用影响', 'deprecate', disabledEdit(), 'quiet small') : ''}</div><div class="form-actions">${button('编辑草稿', 'edit', `data-id="${item.id}" id="edit-draft" ${disabledEdit()}`)}${item.draft ? button('核对与独立发布', 'release', `data-id="${item.id}" ${disabledEdit()}`, 'primary') : ''}</div>`;
    for (const select of [$('compare-before'), $('compare-after')].filter(Boolean)) select.addEventListener('change', () => { $('version-diff').innerHTML = diffMarkup(snapshot(item, $('compare-before').value), snapshot(item, $('compare-after').value)); });
    if ($('semantic-form')) {
      $('semantic-form').addEventListener('submit', async event => { event.preventDefault(); if (await saveCurrent()) showDrawer(ui.id); });
      $('semantic-form').addEventListener('input', () => { $('save-state').textContent = '内容已修改 · 尚未保存'; });
      for (const control of $('semantic-form').querySelectorAll('input,textarea,select')) {
        const label = control.closest('label')?.querySelector('.field-label')?.textContent || '';
        const error = ui.errors.find(message => label && (message.includes(label) || (control.name.startsWith('enum.') && message.includes('枚举')) || (control.name.startsWith('setting.') && message.includes(label.replace('示例', '')))));
        if (error) {
          control.setAttribute('aria-invalid', 'true');
          const hint = document.createElement('span'); hint.className = 'field-error'; hint.textContent = error;
          hint.id = 'error-' + control.name.replaceAll('.', '-');
          control.setAttribute('aria-describedby', hint.id); control.closest('label').append(hint);
        }
      }
      const kind = $('semantic-form').elements.namedItem('kind');
      if (kind) kind.addEventListener('change', () => { gatherForm(); ui.form.settings = defaultSettings(ui.form.kind); ui.errors = []; renderDrawer(); });
    }
  }

  const defaultSettings = kind => ({unit: {symbol: '', meaning: '', referenceUnit: '', attributes: ''}, enum: {values: [{value: '', label: '', description: ''}]}, time: {timezone: 'Asia/Shanghai', period: 'month', start: '2026-10-01', end: '2026-10-31'}, metric: {formula: '', grain: '', timeScope: '', include: '', exclude: '', unit: '', inputConcept: ''}}[kind] || {});
  function blankDraft() { return {name: '', key: '', kind: 'concept', definition: '', synonyms: [], description: '', scope: '', examples: '', source: {title: '', version: '', location: '', excerpt: '', available: true}, changeNote: '', settings: {}, mappings: []}; }
  function showDrawer(id, view = 'detail', tab = 'definition', selectedVersion = null) {
    if (!ui.open) ui.returnFocus = document.activeElement;
    ui.open = true; ui.id = id; ui.view = view; ui.tab = tab; ui.errors = []; ui.form = null;
    const item = id ? S.find(store, id) : null;
    ui.version = selectedVersion || (item?.versions.length ? latest(item).version : 'draft');
    ui.previewSnapshot = view === 'preview' ? S.clone(snapshot(item, ui.version) || S.current(item)) : null;
    if (view === 'edit') { ui.form = item ? S.clone(S.current(item)) : blankDraft(); ui.original = JSON.stringify(ui.form); }
    renderDrawer(); $('drawer').focus();
  }
  function confirm(title, message, choices = [['continue', '继续'], ['cancel', '取消']]) {
    return new Promise(resolve => {
      $('confirm-title').textContent = title; $('confirm-text').textContent = message;
      $('confirm-actions').innerHTML = choices.map(([id, label], i) => `<button class="button ${i === 0 ? 'primary' : ''}" data-choice="${id}">${label}</button>`).join('');
      const dialog = $('confirm-dialog');
      const cleanup = value => { dialog.close(); dialog.removeEventListener('click', click); dialog.removeEventListener('cancel', cancel); resolve(value); };
      const click = event => { const selected = event.target.closest('[data-choice]'); if (selected) cleanup(selected.dataset.choice); };
      const cancel = event => { event.preventDefault(); cleanup('cancel'); };
      dialog.addEventListener('click', click); dialog.addEventListener('cancel', cancel); dialog.showModal();
    });
  }
  async function saveCurrent() {
    gatherForm();
    if (ui.saveFailure) { ui.errors = ['模拟保存失败：本次草稿未写入。关闭“模拟保存失败”后可重试。']; renderDrawer(); return false; }
    const result = ui.id ? S.saveDraft(store, ui.id, ui.form, ui.role) : S.createItem(store, ui.form, ui.role);
    if (!result.ok) { ui.errors = result.errors; renderDrawer(); $('form-errors').scrollIntoView({block: 'start'}); return false; }
    if (result.id) ui.id = result.id;
    ui.original = JSON.stringify(ui.form); const saved = persist(); ui.scenario = 'normal'; renderMain(); toast(saved ? '模拟草稿已保存；已发布版本保持原样。' : '草稿仅保留在当前页面：本地保存不可用，刷新可能丢失修改。'); return true;
  }
  async function leaveEditor() {
    if (!ui.open || ui.view !== 'edit') return true;
    gatherForm();
    if (JSON.stringify(ui.form) === ui.original) return true;
    const choice = await confirm('还有未保存的修改', '可以保存草稿后离开，或放弃本次修改。', [['save', '保存并离开'], ['discard', '放弃修改'], ['cancel', '继续编辑']]);
    if (choice === 'cancel') return false;
    return choice === 'save' ? saveCurrent() : true;
  }
  async function closeDrawer(force = false) {
    if (!force && !await leaveEditor()) return false;
    ui.open = false; ui.view = 'detail'; ui.form = null; ui.errors = []; $('drawer-backdrop').hidden = true; $('drawer-body').replaceChildren(); $('drawer-footer').replaceChildren(); document.body.style.overflow = '';
    if (ui.returnFocus?.isConnected) ui.returnFocus.focus();
    return true;
  }
  async function navigate(center, module) {
    if (!await closeDrawer()) return;
    ui.center = center; ui.module = module; ui.search = ''; ui.kind = ''; ui.status = ''; ui.page = 'catalog';
    history.replaceState(null, '', `#${center}/${module}`); renderMain();
  }

  async function action(event) {
    const target = event.target.closest('[data-action]'); if (!target) return;
    const {action: a, id, tab, index, version, kind} = target.dataset;
    if (a === 'home') return navigate('ONTO', 'ONTO-01');
    if (a === 'retry') { ui.scenario = 'normal'; renderMain(); return; }
    if (a === 'clear') { ui.search = ''; ui.kind = ''; ui.status = ''; renderMain(); return; }
    if (a === 'kind') { ui.kind = kind; renderMain(); return; }
    if (a === 'reset') {
      if (await confirm('重置原型示例', '只清除此语义库原型的本地修改，恢复初始示例；不涉及企业数据。') !== 'continue') return;
      store = S.createDemo(); ui.scenario = 'normal'; ui.search = ''; ui.kind = ''; ui.status = ''; ui.saveFailure = false; persist(); renderMain(); toast('原型示例已重置。'); return;
    }
    if (a === 'export') {
      const url = URL.createObjectURL(new Blob([JSON.stringify({label: 'MetaOntoOS ONTO-01 示例状态；不构成架构共识', data: store}, null, 2)], {type: 'application/json'}));
      const link = document.createElement('a'); link.href = url; link.download = 'metaontoos-semantic-demo.json'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); toast('已导出本地示例状态。'); return;
    }
    if (a === 'detail' || a === 'preview' || a === 'new' || ['edit', 'edit-source', 'edit-mappings'].includes(a)) {
      if (!await leaveEditor()) return;
      const view = a === 'new' || a.startsWith('edit') ? 'edit' : a === 'preview' ? 'preview' : 'detail';
      if (view === 'edit' && ui.role === 'viewer') return toast('模拟只读身份没有编辑权限。');
      const selectedVersion = ui.open && (ui.view === 'detail' || ui.view === 'preview') && ui.id === id ? ui.version : null;
      showDrawer(id || (a === 'new' ? null : ui.id), view, a === 'edit-source' ? 'source' : a === 'edit-mappings' ? 'mappings' : 'definition', selectedVersion); return;
    }
    if (a === 'detail-tab') { ui.tab = tab; renderDrawer(); return; }
    if (a === 'view-version') { ui.version = version; ui.tab = 'definition'; renderDrawer(); return; }
    if (a === 'editor-tab') { gatherForm(); ui.tab = tab; ui.errors = []; renderDrawer(); return; }
    if (a === 'undo') { ui.form = JSON.parse(ui.original); ui.errors = []; renderDrawer(); toast('已撤销本次未保存修改。'); return; }
    if (a === 'save') { if (await saveCurrent()) showDrawer(ui.id); return; }
    if (a === 'editor-preview') {
      gatherForm(); const errors = S.validateDraft(ui.form, store.items, ui.id);
      $('editor-preview').innerHTML = errors.length ? `<div class="alert error">${errors.map(escape).join('<br>')}</div>` : previewMarkup(ui.form); return;
    }
    if (a.startsWith('enum-')) {
      gatherForm(); const values = ui.form.settings.values, i = Number(index);
      if (a === 'enum-add') values.push({value: '', label: '', description: ''});
      if (a === 'enum-remove') values.splice(i, 1);
      if (a === 'enum-up' && i > 0) [values[i - 1], values[i]] = [values[i], values[i - 1]];
      if (a === 'enum-down' && i < values.length - 1) [values[i + 1], values[i]] = [values[i], values[i + 1]];
      renderDrawer(); return;
    }
    if (a === 'mapping-add') { gatherForm(); ui.form.mappings.push({id: 'map-' + Date.now().toString(36), sourceType: 'system', sourceName: '', sourceVersion: 'v1', sourceTerm: '', targetRef: ui.form.name, targetVersion: latest(currentItem() || {versions: []})?.version || '1.0', note: '', status: 'pending', available: true}); renderDrawer(); return; }
    if (a === 'mapping-remove') {
      gatherForm(); if (await confirm('移除草稿映射', '发布后使用这一映射的消费者需要核对影响。此操作仅移除草稿中的引用，历史版本保留。') === 'continue') { ui.form.mappings.splice(Number(index), 1); renderDrawer(); } return;
    }
    if (a === 'release') { ui.view = 'publish'; ui.form = null; renderDrawer(); return; }
    if (a === 'review') {
      const result = S.reviewItem(store, ui.id, ui.role); const saved = result.ok ? persist() : true; renderDrawer(); toast(result.ok ? (saved ? '当前草稿已完成模拟内容核对。' : '核对仅保留在当前页面：本地保存不可用，刷新可能丢失。') : result.errors.join(' ')); return;
    }
    if (a === 'publish') {
      if (await confirm('独立发布当前语义（模拟）', '仅新增当前条目的已发布版本，生效范围按草稿说明。其他条目和历史版本保留。', [['continue', '确定发布（模拟）'], ['cancel', '取消']]) !== 'continue') return;
      const result = S.publishItem(store, ui.id, ui.role);
      if (result.ok) { const saved = persist(); renderMain(); showDrawer(ui.id, 'detail', 'versions'); toast(saved ? `模拟独立发布完成 · v${result.version}，其他条目未改变。` : `当前页面已生成模拟 v${result.version}，本地保存不可用，刷新可能丢失。`); }
      else { renderDrawer(); toast(result.errors.join(' ')); } return;
    }
    if (a === 'deprecate') {
      const item = currentItem();
      if (await confirm('停用影响核对（模拟）', '示例对象、映射与分析可能引用此条目。停用仅标记本条目，保留已发布历史；不会自动变更消费者或业务任务。', [['continue', '已核对影响，模拟停用'], ['cancel', '取消']]) !== 'continue') return;
      item.deprecated = true; persist(); renderMain(); renderDrawer(); toast('已模拟停用；历史版本与引用保留。');
    }
  }

  $('main-content').addEventListener('click', event => {
    const page = event.target.closest('[data-page]');
    if (page) { ui.page = page.dataset.page; ui.kind = ''; renderMain(); return; }
    action(event);
  });
  $('drawer').addEventListener('click', action);
  $('drawer-close').addEventListener('click', () => closeDrawer());
  $('drawer-backdrop').addEventListener('click', event => { if (event.target === $('drawer-backdrop')) closeDrawer(); });
  $('center-nav').addEventListener('click', event => { const b = event.target.closest('[data-center]'); if (b) navigate(b.dataset.center, catalog.find(c => c.id === b.dataset.center).modules[0].id); });
  $('module-nav').addEventListener('click', event => { const b = event.target.closest('[data-module]'); if (b) navigate(ui.center, b.dataset.module); });
  document.querySelector('.brand').addEventListener('click', event => { event.preventDefault(); navigate('ONTO', 'ONTO-01'); });
  window.addEventListener('beforeunload', event => { if (ui.open && ui.view === 'edit' && JSON.stringify(gatherForm()) !== ui.original) { event.preventDefault(); event.returnValue = ''; } });
  document.addEventListener('keydown', event => {
    if (!ui.open || $('confirm-dialog').open) return;
    if (event.key === 'Escape') { event.preventDefault(); closeDrawer(); }
    if (event.key === 'Tab') {
      const nodes = [...$('drawer').querySelectorAll('button:not(:disabled),input,select,textarea,a[href]')].filter(n => n.offsetParent !== null);
      if (!nodes.length) return;
      if (event.shiftKey && document.activeElement === nodes[0]) { event.preventDefault(); nodes.at(-1).focus(); }
      else if (!event.shiftKey && document.activeElement === nodes.at(-1)) { event.preventDefault(); nodes[0].focus(); }
    }
  });
  const initial = location.hash.slice(1).split('/');
  if (catalog.some(c => c.id === initial[0] && c.modules.some(m => m.id === initial[1]))) [ui.center, ui.module] = initial;
  renderMain();
  if (storageMessage) toast(storageMessage);
})();
