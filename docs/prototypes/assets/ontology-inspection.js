(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.OntologyInspection = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const list = value => Array.isArray(value) ? value : [];
  const text = value => String(value == null ? '' : value);
  const e = value => text(value).replace(/[&<>"']/g, char => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[char]));
  const working = store => store?.working || {};
  const object = (store, id, snapshot = working(store)) => list(snapshot.objects).find(item => item.id === id);
  const label = item => item?.name || item?.id || '引用不可用';
  const ruleLabel = (rules, id) => label(rules.find(rule => rule.id === id)) + ` (${text(id)})`;
  const note = message => `<p class="pending-choice">${e(message)}</p>`;
  const lines = messages => `<ul class="check-list">${messages.map(message => `<li>${e(message)}</li>`).join('')}</ul>`;
  const card = (title, body) => `<article class="reference-card"><h3>${e(title)}</h3>${body}</article>`;
  const table = (headers, rows) => `<div class="table-wrap"><table class="data-table"><thead><tr>${headers.map(header => `<th>${e(header)}</th>`).join('')}</tr></thead><tbody>${rows.length ? rows.map(row => `<tr>${row.map(cell => `<td>${e(cell)}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${headers.length}">暂无示例内容。</td></tr>`}</tbody></table></div>`;
  const release = (store, version) => list(store?.releases).find(item => text(item.version) === text(version));
  const consumerNames = {application: '应用', analysis: '分析', agent: 'Agent'};

  function consumers(store, objectId, version) {
    const declared = list(store?.consumers).filter(item => item.objectId === objectId || list(item.objectIds).includes(objectId));
    if (declared.length) return declared.map(item => [label(item), item.kind || item.type || '消费者', item.definitionVersion || item.modelVersion || version || '需核对', item.scope || '范围待核对', '原型内声明引用；不代表真实接入']);
    return Object.values(consumerNames).map(name => [`${name}消费者（固定演示）`, name, version || '待核对', '与对象契约适用范围一致', '独立展示样本；尚未连接消费者']);
  }

  function ruleCheck(store, objectId) {
    const w = working(store), current = object(store, objectId), allRules = list(w.rules);
    const rules = allRules.filter(rule => rule.objectId === objectId), errors = [], dependencyRows = [];
    if (!current) return {html: card('模拟规则核对', note('当前对象不存在，无法核对规则依赖。')), errors: ['当前对象不存在。']};
    for (const rule of rules) {
      const properties = list(current.properties), missingProperties = list(rule.propertyIds).filter(id => !properties.some(property => property.id === id));
      const missingRules = list(rule.dependsOnRuleIds).filter(id => !allRules.some(other => other.id === id));
      if (!text(rule.expression).trim()) errors.push(`${label(rule)}：规则含义尚未填写。`);
      if (missingProperties.length) errors.push(`${label(rule)}：依赖属性不存在：${missingProperties.join('、')}。`);
      if (missingRules.length) errors.push(`${label(rule)}：依赖规则不存在：${missingRules.join('、')}。`);
      dependencyRows.push([label(rule), list(rule.propertyIds).map(id => label(properties.find(property => property.id === id)) + ` (${text(id)})`).join('、') || '无显式属性依赖', list(rule.dependsOnRuleIds).map(id => ruleLabel(allRules, id)).join('、') || '无显式规则依赖', missingProperties.length || missingRules.length ? '引用缺失，先补齐或解除草稿依赖' : '显式引用可找到；业务条件仍需核对']);
    }
    const candidates = [];
    for (let i = 0; i < rules.length; i++) for (let j = i + 1; j < rules.length; j++) {
      const a = rules[i], b = rules[j];
      if (text(a.priority).trim() === text(b.priority).trim() && text(a.scope).trim() === text(b.scope).trim() && text(a.expression).trim() !== text(b.expression).trim()) {
        const message = `${label(a)} / ${label(b)}：同优先级、同适用范围，规则表达不同，列为候选冲突，需业务人员核对。`;
        errors.push(message); candidates.push(message);
      }
    }
    const states = new Map(), stack = [], cycles = [], cycleKeys = new Set();
    function visit(id) {
      if (states.get(id) === 'done') return;
      if (states.get(id) === 'visiting') {
        const path = stack.slice(stack.indexOf(id)).concat(id), key = path.slice(0, -1).map(text).sort().join('|');
        if (!cycleKeys.has(key)) { cycleKeys.add(key); cycles.push(path.map(ruleId => ruleLabel(allRules, ruleId)).join(' → ')); }
        return;
      }
      const rule = allRules.find(item => item.id === id);
      if (!rule) return;
      states.set(id, 'visiting'); stack.push(id);
      list(rule.dependsOnRuleIds).forEach(visit);
      stack.pop(); states.set(id, 'done');
    }
    rules.forEach(rule => visit(rule.id));
    cycles.forEach(path => errors.push(`规则依赖循环：${path}。先拆解依赖，再核对含义。`));
    const relatedActions = list(w.actions).filter(item => item.objectId === objectId);
    const relatedFlows = list(w.flows).filter(item => item.objectId === objectId);
    const impacts = [
      `对象“${label(current)}”有 ${rules.length} 条规则；${relatedActions.length} 个动作与 ${relatedFlows.length} 个流程需要核对业务前置条件和结果要求。`,
      '分析、应用与 Agent 需要核对采用的定义版本与范围；此处的固定消费者展示不代表已取得消费者确认。',
      '建议先修复缺失引用和循环，再逐项解释候选冲突、优先级及例外，查看消费者影响后重新核对草稿。'
    ];
    const uniqueErrors = [...new Set(errors)];
    return {html: card('模拟规则核对', note('只检查原型中的显式依赖与候选冲突，不运行真实业务计算；表达不同不是业务冲突的自动定论。') + table(['规则', '属性依赖', '规则依赖', '核对结果'], dependencyRows) + `<h4>候选冲突与依赖循环</h4>${lines([...candidates, ...cycles.map(path => '依赖循环：' + path), ...uniqueErrors.filter(message => !candidates.includes(message) && !message.startsWith('规则依赖循环：'))].length ? [...candidates, ...cycles.map(path => '依赖循环：' + path), ...uniqueErrors.filter(message => !candidates.includes(message) && !message.startsWith('规则依赖循环：'))] : ['未发现显式依赖缺失、循环或同级同范围候选冲突；仍需核对业务含义。'])}<h4>消费者影响与处理建议</h4>${lines(impacts)}${table(['消费者', '使用类型', '版本引用', '范围', '证据状态'], consumers(store, objectId, list(store?.releases).at(-1)?.version))}`), errors: uniqueErrors};
  }

  function identityReview(store, objectId, mode = 'merged') {
    const w = working(store), current = object(store, objectId), split = mode === 'split' || mode === 'separated';
    if (!current) return card('候选识别与影响核对', note('当前对象不存在。'));
    const bindings = list(w.bindings).filter(binding => binding.objectId === objectId), rows = [];
    for (const binding of bindings) {
      const source = list(store?.sources).find(item => item.id === binding.sourceId);
      const entity = list(source?.entities).find(item => item.id === binding.sourceEntity);
      if (!list(entity?.records).length) rows.push([label(source), binding.sourceEntity || '源结构缺失', binding.sourceKey || '未设置', '无源记录样本', '未形成候选', binding.maintenanceLocation || '维护位置待核对', '来源记录不可用，等待核对']);
      for (const record of list(entity?.records)) {
        const id = record[binding.sourceKey];
        const missingKey = id == null || text(id) === '';
        const ref = missingKey ? '源标识缺失，无法形成候选引用' : split ? `${text(objectId)}/候选分组/${text(source?.id)}/${text(id)}` : `${text(objectId)}/${text(id)}（候选统一引用）`;
        rows.push([label(source), binding.sourceEntity, binding.sourceKey, missingKey ? '源标识缺失' : id, ref, binding.maintenanceLocation || '维护位置待核对', [record.name ? `名称：${text(record.name)}` : '', record.status != null ? `状态：${text(record.status)}` : '', record.quantity != null ? `数量：${text(record.quantity)}` : '', record.updatedAt ? `时间：${text(record.updatedAt)}` : ''].filter(Boolean).join('；') || '保留原始记录样本']);
      }
    }
    const identities = list(w.identityRules).filter(rule => rule.objectId === objectId);
    const ruleCards = identities.map(rule => card(label(rule), `<p>识别属性：${e(list(rule.keys).map(id => label(list(current.properties).find(property => property.id === id)) + ` (${text(id)})`).join('、') || '尚未选择')}</p><p>识别方式：${e(rule.matchPolicy || '待核对')}</p><p>${e(rule.description)}</p><p>合并影响：${e(rule.mergeImpact || '需核对消费者与来源身份')}</p><p>拆分影响：${e(rule.splitImpact || '需核对绑定解除与对象引用')}</p>`)).join('') || note('尚无身份规则；以下仅供候选识别说明。');
    return card(split ? '拆分展示与绑定解除影响（模拟）' : '合并展示与候选统一引用（模拟）', note('读取固定源记录样本。下面的引用分组用于候选识别与影响核对，未运行真实识别算法，也未合并、覆盖或删除任何原始事实。') + table(['来源', '源实体', '源标识字段', '源记录标识', '统一对象候选引用', '维护位置', '原始事实样本'], rows) + `<h4>当前身份规则</h4>${ruleCards}<h4>影响核对</h4>${lines(split ? ['分开展示来源记录，候选分组不表示已执行对象拆分。', '解除绑定前核对统一对象引用、属性映射、身份与取值规则、消费者及历史版本。', '源记录及维护位置继续保留；本展示不实施解绑或业务记录写操作。'] : ['统一查看仍分别保留每个来源的标识、原值和维护位置。', '来源标识相同只是本演示的分组线索，不能作为真实业务对象同一性的结论。', '合并前需要核对身份规则、资料依据、属性差异及消费者引用。'])}`);
  }

  function contract(store, objectId, result, consumer = 'application', referenceId = 'contract-reference') {
    result = result || {};
    const published = release(store, result.definitionVersion), current = object(store, objectId, published?.snapshot || {});
    const selectedConsumer = consumerNames[consumer] || text(consumer);
    if (!published || !current) return card('统一对象契约预览', note('当前查询未取得有效的已发布对象定义，不能形成正式使用的对象契约。'));
    const semanticRefs = [...list(result.semanticRefs || current.semanticRefs)];
    for (const property of list(current.properties)) for (const key of ['semanticId', 'unitSemanticId', 'enumSemanticId']) {
      if (property[key]) semanticRefs.push({semanticId: property[key], version: property[key + 'Version'] || '1.0'});
    }
    const seen = new Set(), semantics = semanticRefs.filter(ref => { const key = text(ref.semanticId) + '/' + text(ref.version); if (seen.has(key)) return false; seen.add(key); return true; });
    const semanticRows = semantics.map(ref => {
      const item = list(store?.semantics?.items).find(item => item.id === ref.semanticId);
      const snapshot = list(item?.versions).find(version => text(version.version) === text(ref.version))?.snapshot;
      return [snapshot?.name || ref.semanticId, ref.version || '版本未明确', snapshot ? '已发布语义引用' : '引用版本不可用，需核对'];
    });
    const ruleVersions = [...new Set(list(result.values).map(value => value.ruleVersion).filter(Boolean))];
    const ruleVersion = ruleVersions.join('、') || published.version;
    const evidence = result.sourceEvidence || '未提供数据获取依据；仅供契约说明';
    const actions = list(published.snapshot.actions).filter(action => action.objectId === objectId);
    const reference = ['统一对象契约 · 模拟展示', `业务对象：${label(current)}`, `对象引用：${text(result.recordId || '未取得记录引用')}`, `模型版本：${text(published.version)}`, `语义版本：${semantics.map(ref => text(ref.semanticId) + ' / ' + text(ref.version)).join('；') || '无对象或属性语义引用'}`, `规则版本：${text(ruleVersion)}`, `适用范围：${text(published.scope || '待核对')}`, `数据依据：${text(evidence)}`, `操作引用：${actions.map(label).join('；') || '无可用动作引用'}`, '操作由应用中心统一组织，数据或领域能力实施；本预览不授予权限或执行操作。'].join('\n');
    return card('统一对象契约：应用、分析与 Agent 使用同一份业务含义', `<div class="metadata-line">当前视角：${e(selectedConsumer)} · 对象：${e(label(current))} · 查询状态：${e(result.status || '未明确')}</div>${note('切换消费者视角仅改变展示名称；对象引用、模型、语义、规则版本、事实依据与适用范围保持一致。没有连接真实消费者。')}<div class="definition-list"><span>对象引用：${e(result.recordId || '未取得记录引用')}</span><span>模型版本：${e(published.version)}</span><span>规则版本：${e(ruleVersion)}</span><span>适用范围：${e(published.scope || '待核对')}</span></div>${table(['语义或口径', '引用版本', '可用情况'], semanticRows)}<p>数据获取依据：${e(evidence)}</p><h4>可用操作只提供引用</h4>${lines(actions.length ? actions.map(action => `${label(action)}：${text(action.maintenanceTarget)}；${text(action.confirmation)}`) : ['当前发布定义没有动作引用。'])}${note('动作引用不是写权限或执行按钮。企业业务写由应用中心组织，数据或领域能力实施。')}<label for="${e(referenceId)}">可复制的业务契约说明</label><textarea id="${e(referenceId)}" class="textarea" readonly rows="10">${e(reference)}</textarea><button type="button" class="button small" data-action="copy-contract">复制契约说明（模拟）</button>`);
  }

  function instanceEvidence(store, objectId, result) {
    result = result || {};
    const published = release(store, result.definitionVersion), relations = list(result.relationships).length ? list(result.relationships) : list(published?.snapshot?.relations).filter(relation => relation.from === objectId || relation.to === objectId);
    const definitions = relations.map(relation => [label(relation), label(object(store, relation.from, published?.snapshot || working(store))), label(object(store, relation.to, published?.snapshot || working(store))), relation.direction || '方向待核对', relation.cardinality || '数量约束待核对', relation.condition || '关联条件待核对']);
    const samples = [{relationId: 'partner-work', from: 'partner-001', to: 'work-item-001', reason: '独立固定演示：业务伙伴参与业务事项'}, {relationId: 'work-resource', from: 'work-item-001', to: 'resource-001', reason: '独立固定演示：业务事项使用业务资源'}].filter(sample => relations.some(relation => relation.id === sample.relationId));
    return card('关系定义与关联实例证据', `<h4>已发布关系定义</h4>${table(['关系含义', '起点对象类型', '终点对象类型', '方向', '数量约束', '成立条件'], definitions)}${note('以上表示关系的业务定义，定义图不能充当记录之间已经存在关联的事实证据。')}<h4>固定关联实例展示样本</h4>${table(['关联定义引用', '起点业务记录标识', '终点业务记录标识', '展示说明', '样本来源'], samples.map(sample => [sample.relationId, sample.from, sample.to, sample.reason, '独立关系演示样本']))}${note(samples.length ? '固定样本并非来自企业系统，也不是根据定义图查询出的事实。实际关联实例须由数据中心提供记录与获取依据。' : '当前关系没有独立的固定演示样本，不根据关系定义自动捏造实例事实。')}`);
  }

  function retireImpact(store, version) {
    const historical = typeof version === 'object' && version ? version : release(store, version);
    if (!historical?.snapshot) return card('版本停用与回退影响预览', note('未找到该历史模型版本。'));
    const snapshot = historical.snapshot, current = working(store);
    const categories = {objects: '对象', relations: '关系', rules: '业务规则', identityRules: '身份规则', valueRules: '取值规则', actions: '动作', flows: '流程', bindings: '来源绑定'};
    const definitions = Object.entries(categories).flatMap(([key, name]) => list(snapshot[key]).map(item => [name, label(item), item.id, list(current[key]).some(other => other.id === item.id) ? '当前草稿仍有该定义；内容和依赖需要比较' : '当前草稿没有该定义；历史快照继续保留']));
    const references = list(snapshot.objects).flatMap(item => consumers(store, item.id, historical.version).map(row => [label(item), ...row]));
    const fieldNames = {parentId: '上级对象', name: '名称', key: '业务编码', description: '业务说明', examples: '业务示例', identifier: '统一身份说明', lifecycle: '生命周期', semanticRefs: '语义版本引用', type: '业务类型', origin: '来源类别', required: '必填要求', semanticId: '语义引用', semanticIdVersion: '语义版本', unitSemanticId: '单位引用', unitSemanticIdVersion: '单位版本', enumSemanticId: '枚举引用', enumSemanticIdVersion: '枚举版本', formula: '推导含义', propertyIds: '依赖属性', dependsOnRuleIds: '依赖规则', expression: '规则表达', priority: '优先级', scope: '适用范围', exceptionCondition: '例外条件', goal: '业务目标', parameters: '动作参数', precondition: '业务前置条件', expectedResult: '结果核对要求', providerId: '实施能力引用', maintenanceTarget: '维护位置', confirmation: '确认要求', failureMeaning: '失败含义', unknownMeaning: '结果未知说明', compensationMeaning: '补偿说明', sourceId: '来源引用', sourceEntity: '源结构引用', sourceKey: '源记录标识', maintenanceLocation: '维护位置', mappings: '属性对应', objectId: '所属对象', from: '起点对象', to: '终点对象', direction: '关系方向', cardinality: '数量约束', condition: '业务条件', keys: '识别属性', matchPolicy: '识别方式', mergeImpact: '合并核对说明', splitImpact: '拆分核对说明', propertyId: '取值属性', authoritativeSourceId: '权威来源', prioritySources: '来源优先顺序', exceptionHandling: '例外处理说明', trigger: '触发条件', participants: '参与者说明', endCondition: '结束条件', exceptionPath: '异常路径', steps: '流程步骤与分支'};
    const same = (before, after) => JSON.stringify(before) === JSON.stringify(after);
    function changedFields(before, after, ignored = []) {
      return [...new Set([...Object.keys(before || {}), ...Object.keys(after || {})])].filter(key => key !== 'id' && !ignored.includes(key) && !same(before?.[key], after?.[key])).map(key => fieldNames[key] || '其他定义内容');
    }
    function objectChanges(beforeModel, afterModel, objectId) {
      const before = object(store, objectId, beforeModel), after = object(store, objectId, afterModel), changes = [];
      if (!before && after) changes.push('新增对象定义：' + label(after));
      else if (before && !after) changes.push('从当前草稿移除对象：' + label(before) + '；历史定义保留');
      else if (before && after) {
        const fields = changedFields(before, after, ['properties']);
        if (fields.length) changes.push('对象“' + label(after) + '”改变：' + fields.join('、'));
      }
      function compareItems(beforeItems, afterItems, category) {
        for (const id of new Set([...beforeItems, ...afterItems].map(item => item.id))) {
          const old = beforeItems.find(item => item.id === id), next = afterItems.find(item => item.id === id);
          if (!old) changes.push('新增' + category + '：' + label(next));
          else if (!next) changes.push('移除草稿' + category + '：' + label(old));
          else {
            const fields = changedFields(old, next);
            if (fields.length) changes.push(category + '“' + label(next) + '”改变：' + fields.join('、'));
          }
        }
      }
      compareItems(list(before?.properties), list(after?.properties), '属性');
      for (const [collection, category] of Object.entries(categories)) if (collection !== 'objects') {
        const belongs = item => collection === 'relations' ? item.from === objectId || item.to === objectId : item.objectId === objectId;
        compareItems(list(beforeModel[collection]).filter(belongs), list(afterModel[collection]).filter(belongs), category);
      }
      return changes;
    }
    const objectIds = [...new Set([...list(snapshot.objects), ...list(current.objects)].map(item => item.id))];
    const changesByObject = new Map(objectIds.map(id => [id, objectChanges(snapshot, current, id)]));
    const objectLabel = id => label(object(store, id, current) || object(store, id, snapshot));
    const impactState = changes => changes.length ? '有定义变化；实际业务影响不明，需核对' : '定义无变化；停用或回退仍需核对引用有效性';
    const changeRows = objectIds.map(id => [objectLabel(id), changesByObject.get(id).join('；') || '所选历史定义与当前草稿一致', impactState(changesByObject.get(id))]);
    const recordRows = objectIds.flatMap(id => {
      const bindings = list(snapshot.bindings).filter(binding => binding.objectId === id), changes = changesByObject.get(id), rows = [];
      for (const source of list(store?.sources)) for (const entity of list(source.entities)) {
        const binding = bindings.find(item => item.sourceId === source.id && item.sourceEntity === entity.id);
        if (entity.id !== id && !binding) continue;
        for (const record of list(entity.records)) rows.push([objectLabel(id), `${label(source)} / ${label(entity)}（固定来源记录样本）`, record[binding?.sourceKey || entity.keyField || 'id'] ?? '标识缺失', changes.join('；') || '相关定义无变化', impactState(changes), changes.length ? '原始事实未改变；核对属性含义、校验、来源绑定及维护位置，不自动改写或迁移记录' : '不提出定义变更迁移；若停用仍需保留历史解释及查询依据']);
      }
      return rows.length ? rows : [[objectLabel(id), '无已有固定记录样本', '无样本引用', changes.join('；') || '相关定义无变化', changes.length ? '缺少实例依据，影响不明需核对' : '无可核对的记录样本', '先取得授权记录与来源依据；不捏造记录或批量迁移']];
    });
    const analysisRows = objectIds.map(id => {
      const changes = changesByObject.get(id), old = object(store, id, snapshot);
      return [objectLabel(id), '固定分析引用样本 / ' + objectLabel(id), old ? `模型 ${text(historical.version)}；属性 ${list(old.properties).map(label).join('、') || '无属性引用'}` : '所选历史版本未包含此对象，无历史分析引用样本', changes.join('；') || '相关定义无变化', changes.length ? '解释或计算口径的业务影响不明，需核对' : '定义无变化；样本不代表分析结果已经核验', changes.length ? '对照旧新口径与语义版本后决定是否重算；历史分析引用不自动更新' : '不自动重算；保留明确的版本、范围与获取依据'];
    });
    const initial = list(store?.releases)[0], startupVersion = initial?.version || '未取得启动历史版本';
    const taskRows = objectIds.map(id => {
      const initialObject = object(store, id, initial?.snapshot || {}), startupChanges = initialObject ? objectChanges(initial.snapshot, current, id) : [];
      const flows = list(initial?.snapshot?.flows).filter(flow => flow.objectId === id);
      return [objectLabel(id), initialObject ? `固定任务样本 / ${text(id)} / 001（未真实启动）` : '无启动历史任务样本', `固定启动模型参考：${text(startupVersion)}；${flows.length ? '流程：' + flows.map(label).join('、') : '无流程引用，仅演示模型版本核对要求'}`, initialObject ? startupChanges.join('；') || '相对启动历史定义无变化' : '新增对象未在启动历史版本中出现', initialObject && startupChanges.length ? '启动定义与当前草稿有变化；任务业务影响不明需核对' : '未发现启动定义变化或没有任务样本', initialObject && startupChanges.length ? '保持启动版本与已完成动作；先核对目标版本、步骤衔接、条件和消费者，再由应用中心明确组织迁移' : '不自动更新、停止或迁移任务；如需停用引用仍须单独核对'];
    });
    return card(`历史版本 ${text(historical.version)}：停用与回退影响核对`, `<p>发布范围：${e(historical.scope || '待核对')} · 版本说明：${e(historical.note)}</p><h4>历史模型定义</h4>${table(['定义类型', '定义名称', '定义引用', '当前草稿关联'], definitions)}<h4>逐对象定义变化</h4>${table(['对象', '与当前草稿的具体变化', '影响核对状态'], changeRows)}<h4>固定示例已有记录：变化与迁移核对</h4>${table(['对象', '样本来源', '记录引用', '相关定义变化', '影响核对状态', '迁移建议'], recordRows)}${note('记录内容只读取 sources 中的固定样本，定义变化不代表记录事实已经改变；此处没有访问企业系统。')}<h4>固定分析引用：变化与迁移核对</h4>${table(['对象', '分析引用样本', '固定历史定义引用', '相关定义变化', '影响核对状态', '迁移建议'], analysisRows)}${note('分析行为与结果未连接真实服务，表中为明确的固定引用样本；不能作为消费者已确认影响或已重算的证据。')}<h4>固定运行任务样本：启动版本与迁移建议</h4>${table(['对象', '任务演示样本', '固定启动历史版本', '相对启动定义的变化', '影响核对状态', '迁移建议'], taskRows)}${note('任务样本仅演示运行中任务保持启动版本的要求，启动模型参考固定为原型初始发布版本，不随所选历史版本或当前草稿改变；没有真实启动任务。')}<h4>消费者引用与需核对项</h4>${table(['对象', '消费者', '使用类型', '版本引用', '范围', '证据状态'], references)}<div class="impact-card"><h4>停用影响（模拟建议）</h4>${lines(['需核对哪些新引用需要改用可用版本，以及哪些历史查询需要继续解释旧定义。', '被消费者引用的定义不能因当前草稿删除而从历史快照消失。', '运行任务保持启动时的流程版本；停用核对不自动停止、更新或迁移任务。'])}</div><div class="impact-card"><h4>回退与迁移建议（模拟）</h4>${lines(['回退只可形成待核对草稿，重新比较对象、规则、绑定、语义版本与消费者影响。', '已有记录、分析与运行任务逐项核对影响范围；需要迁移时由应用中心明确组织并核对结果。', '语义版本、取值规则兼容与迁移细则尚未确定，不因选择历史模型而自动回退语义。', '本预览不实际停用版本或任务，不修改源记录，不撤销已执行动作。'])}</div>${note('此处仅展示核对信息。消费者行未接入真实应用时明确标为固定演示，不能作为已有消费者确认或真实影响清单。')}`);
  }

  return {ruleCheck, identityReview, contract, instanceEvidence, retireImpact};
});
