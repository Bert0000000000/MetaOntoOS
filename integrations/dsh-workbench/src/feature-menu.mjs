/**
 * MetaOntoOS feature navigation, independent of DSH's sidebar implementation.
 *
 * The six platform centers stay in the top navigation. These entries are the
 * personal and delivery-oriented shortcuts shown in the native sidebar.
 * `order` values leave room for DSH-owned rows (Plugin manager = 0, Schedule = 10).
 */

export const FEATURE_PANEL_PREFIX = 'metaontoos-feature-';

/** @param {string} id */
export function featurePanelId(id) {
  return FEATURE_PANEL_PREFIX + id;
}

/** Shared vocabulary for destinations that already exist in the workbench. */
const AI = (/** @type {'employees' | 'knowledge' | 'tasks'} */ area) => Object.freeze({ kind: 'ai', area });
const PAGE = Object.freeze({ kind: 'page' });

export const FEATURE_GROUPS = Object.freeze([
  Object.freeze({
    id: 'develop',
    label: '开发',
  }),
  Object.freeze({
    id: 'release',
    label: '发布',
  }),
  Object.freeze({
    id: 'insights',
    label: '洞察',
  }),
  Object.freeze({
    id: 'agent',
    label: 'Agent 管理',
  }),
]);

export const SIDEBAR_FEATURES = Object.freeze([
  Object.freeze({
    id: 'my-tasks', label: '我的任务', icon: 'user', order: 100, group: null,
    summary: '指派给您的待办、审批与处理进度。',
    destination: PAGE,
  }),
  Object.freeze({
    id: 'my-sessions', label: '我的会话', icon: 'sparkles', order: 110, group: null,
    summary: '继续最近的对话，或打开原生工作区开始新会话。',
    destination: Object.freeze({ kind: 'sessions' }),
  }),
  Object.freeze({
    id: 'tasks', label: '任务', icon: 'list', order: 130, group: 'develop',
    summary: '查看 AI 任务与测评记录。',
    destination: AI('tasks'),
  }),
  Object.freeze({
    id: 'quality', label: '质量', icon: 'flask', order: 140, group: 'develop',
    summary: '处理数据质量问题与待处理事项。',
    destination: Object.freeze({ kind: 'data', area: 'issues' }),
  }),
  Object.freeze({
    id: 'projects', label: '项目', icon: 'folder', order: 150, group: 'develop',
    summary: '按项目查看工作线索与交付物。',
    destination: PAGE,
  }),
  Object.freeze({
    id: 'knowledge', label: '知识库', icon: 'book', order: 160, group: 'develop',
    summary: '管理组织的知识资产与检索内容。',
    destination: AI('knowledge'),
  }),
  Object.freeze({
    id: 'project-memory', label: '项目记忆', icon: 'brain', order: 170, group: 'develop',
    summary: '沉淀项目上下文、决策与经验。',
    destination: PAGE,
  }),
  Object.freeze({
    id: 'release', label: '发布', icon: 'rocket', order: 190, group: 'release',
    summary: '统一查看和管理交付物的发布。',
    destination: PAGE,
  }),
  Object.freeze({
    id: 'hosting-env', label: '托管环境', icon: 'server', order: 200, group: 'release',
    summary: '查看托管环境、实例与运行状态。',
    destination: PAGE,
  }),
  Object.freeze({
    id: 'delivery', label: '交付效率', icon: 'gauge', order: 220, group: 'insights',
    summary: '查看交付周期、吞吐与效率趋势。',
    destination: PAGE,
  }),
  Object.freeze({
    id: 'usage', label: '用量', icon: 'bar-chart', order: 230, group: 'insights',
    summary: '查看模型调用、Token 与资源用量。',
    destination: PAGE,
  }),
  Object.freeze({
    id: 'agents', label: 'Agent', icon: 'bot', order: 250, group: 'agent',
    summary: '管理数字员工与 Agent 配置。',
    destination: AI('employees'),
  }),
  Object.freeze({
    id: 'runtime', label: '运行环境', icon: 'terminal', order: 260, group: 'agent',
    summary: '管理 Agent 的运行配置与执行环境。',
    destination: PAGE,
  }),
  Object.freeze({
    id: 'skills', label: '技能', icon: 'puzzle', order: 270, group: 'agent',
    summary: '管理可复用的技能与工具能力。',
    destination: PAGE,
  }),
]);

/**
 * The exact native sidebar row order. DSH 0.3.0-rc.4 accepts one flat
 * labeled-row list and has no section primitive. Group captions are therefore
 * painted by CSS before the first row of each group; only these 14 feature
 * rows are real, clickable panels.
 */
export const SIDEBAR_ENTRIES = Object.freeze(
  [...SIDEBAR_FEATURES].sort((left, right) => left.order - right.order),
);

/** Copy for entries that do not yet have a real backend-backed destination. */
export const FEATURE_BOUNDARY_COPY = Object.freeze({
  'my-tasks': Object.freeze({
    state: '尚未接入',
    summary: '这里将集中显示指派给您的待办、审批与处理进度。',
    detail: '当前工作台还没有接入统一的个人任务来源，因此这个页面不汇总其他模块的任务，也不展示模拟待办。',
    actions: Object.freeze([
      Object.freeze({ label: '查看 AI 中心的任务与测评', destination: AI('tasks') }),
    ]),
  }),
  projects: Object.freeze({
    state: '尚未接入',
    summary: '这里将按项目汇集工作线索、成员与交付物。',
    detail: '当前版本还没有统一的项目台账页面。已有的项目工作区仍由原生工作区管理，可以继续进入项目和会话。',
    actions: Object.freeze([
      Object.freeze({ label: '打开原生工作区', destination: Object.freeze({ kind: 'native' }) }),
    ]),
  }),
  'project-memory': Object.freeze({
    state: '尚未接入',
    summary: '这里将沉淀每个项目的长期上下文、关键决策与经验。',
    detail: '当前平台尚未提供可按项目浏览的记忆目录，也没有接入独立的记忆管理接口。已有的知识内容可以在 AI 中心的知识库中查看。',
    actions: Object.freeze([
      Object.freeze({ label: '前往知识库', destination: AI('knowledge') }),
    ]),
  }),
  release: Object.freeze({
    state: '尚未接入',
    summary: '这里将统一管理交付物的发布记录、审批与回滚。',
    detail: '统一的发布中心尚未接入。当前发布相关动作分布在数据中心的数据服务，以及 AI 中心的数字员工与知识库中。',
    actions: Object.freeze([
      Object.freeze({ label: '前往数据中心', destination: Object.freeze({ kind: 'center', center: 'DATA' }) }),
      Object.freeze({ label: '前往 AI 中心', destination: Object.freeze({ kind: 'center', center: 'AI' }) }),
    ]),
  }),
  'hosting-env': Object.freeze({
    state: '尚未接入',
    summary: '这里将查看托管环境、实例与运行状态。',
    detail: '当前工作台尚未提供托管环境的实例清单与健康状态页面。为了避免误导，这里不会展示模拟的实例、节点或健康状态。',
    actions: Object.freeze([
      Object.freeze({ label: '查看 Agent 配置', destination: Object.freeze({ kind: 'feature', id: 'agents' }) }),
    ]),
  }),
  delivery: Object.freeze({
    state: '尚未接入',
    summary: '这里将展示交付周期、吞吐与效率变化。',
    detail: '交付效率需要真实的构建、发布与交付事件作为数据来源。当前工作台尚未接入这些事件和指标，因此不显示估算值或示例趋势。',
    actions: Object.freeze([]),
  }),
  usage: Object.freeze({
    state: '尚未接入',
    summary: '这里将展示模型调用、Token 与资源用量。',
    detail: '用量页面需要接入真实的模型调用与资源计量明细。当前工作台尚未提供用量查询接口，因此不显示估算值。',
    actions: Object.freeze([]),
  }),
  runtime: Object.freeze({
    state: '尚未接入',
    summary: '这里将管理 Agent 的运行配置、依赖与执行环境。',
    detail: '当前版本还没有独立的运行环境管理页面。数字员工的配置与运行入口位于 AI 中心；个人运行时的模型目录仍由原生工作台配置。',
    actions: Object.freeze([
      Object.freeze({ label: '前往 Agent 配置', destination: Object.freeze({ kind: 'feature', id: 'agents' }) }),
    ]),
  }),
  skills: Object.freeze({
    state: '尚未接入',
    summary: '这里将浏览、安装并复用技能。',
    detail: '当前版本还没有独立的技能库管理页面。已有技能随数字员工配置提供，尚不支持在工作台中单独浏览或安装技能。',
    actions: Object.freeze([
      Object.freeze({ label: '查看 Agent 配置', destination: Object.freeze({ kind: 'feature', id: 'agents' }) }),
    ]),
  }),
});

/** @param {string} id */
export function featureById(id) {
  return SIDEBAR_FEATURES.find(feature => feature.id === id);
}

/** @param {string} id */
export function groupById(id) {
  return FEATURE_GROUPS.find(group => group.id === id);
}

/** @param {string} groupId */
export function featuresInGroup(groupId) {
  return SIDEBAR_FEATURES.filter(feature => feature.group === groupId);
}

/** @param {string} featureId */
export function isFeatureGroupStart(featureId) {
  const feature = featureById(featureId);
  return Boolean(feature?.group && featuresInGroup(feature.group)[0]?.id === feature.id);
}

/**
 * Sidebar rows whose destination already lives in a platform center must
 * replace their native panel with that center instead of rendering the
 * "capability not connected" boundary. Only rows that own a real boundary
 * page render in place.
 *
 * @param {string} featureId
 */
export function featureRequiresRedirect(featureId) {
  const destination = featureById(featureId)?.destination;
  return Boolean(destination && destination.kind !== 'page' && destination.kind !== 'feature');
}
