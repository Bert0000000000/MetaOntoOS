(() => {
  'use strict';

  const appEl = document.getElementById('app');
  const modalEl = document.getElementById('modal-dialog');
  const contextEl = document.getElementById('context-dialog');
  const toastRoot = document.getElementById('toast-root');
  const BASE_TITLE = 'MetaOntoOS · 应用交付与运行原型';

  const esc = (value = '') => String(value).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const ICONS = {
    inbox: '<path d="M4 5h16v14H4z"/><path d="M4 13h4l2 2h4l2-2h4"/>',
    chat: '<path d="M5 5h14a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9l-5 3V6a1 1 0 0 1 1-1Z"/>',
    cube: '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z"/><path d="m4.2 7.6 7.8 4.5 7.8-4.5M12 12.1V21"/>',
    rocket: '<path d="M14 4c2.5-.5 5 0 6 1s1.5 3.5 1 6c-.5 2.2-2.6 4.3-5 5.5L12 18l-3-3-1-3.5c1.2-2.6 3.3-4.8 6-7.5Z"/><circle cx="15.5" cy="8.5" r="1.5"/><path d="M9 15c-1.5.3-2.7 1.5-3 3.5 2 .3 3.2-.5 4-2"/>',
    shield: '<path d="M12 3 5 6v5c0 4.3 2.8 7.8 7 10 4.2-2.2 7-5.7 7-10V6l-7-3Z"/><path d="m9 12 2 2 4-4"/>',
    sliders: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/>',
    chevron: '<path d="m7 10 5 5 5-5"/>',
    check: '<path d="m5 12 4.5 4.5L19 7"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    play: '<path d="m8 5 11 7-11 7V5Z"/>',
    spark: '<path d="M12 3c.5 4.6 2.4 6.5 7 7-4.6.5-6.5 2.4-7 7-.5-4.6-2.4-6.5-7-7 4.6-.5 6.5-2.4 7-7Z"/><path d="M19 16c.2 1.6.9 2.3 2.5 2.5-1.6.2-2.3.9-2.5 2.5-.2-1.6-.9-2.3-2.5-2.5 1.6-.2 2.3-.9 2.5-2.5Z"/>',
    arrow: '<path d="M5 12h14M14 7l5 5-5 5"/>',
    back: '<path d="M19 12H5M10 7l-5 5 5 5"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    alert: '<path d="M12 4 3 20h18L12 4Z"/><path d="M12 9v5M12 17.2v.2"/>',
    refresh: '<path d="M20 7v5h-5"/><path d="M19 12a7 7 0 1 0-2 5"/>',
    file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>',
    star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3Z"/>',
    flag: '<path d="M6 21V4M6 5h11l-2 4 2 4H6"/>',
    playCircle: '<circle cx="12" cy="12" r="9"/><path d="m10 8 6 4-6 4V8Z"/>',
    lock: '<rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
    user: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c.8-4 3.2-6 7-6s6.2 2 7 6"/>',
    swap: '<path d="M4 8h14M15 5l3 3-3 3M20 16H6M9 13l-3 3 3 3"/>',
    more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
    home: '<path d="m3 11 9-8 9 8"/><path d="M5 10v10h14V10M9 20v-6h6v6"/>',
    ontology: '<circle cx="12" cy="5" r="2.2"/><circle cx="5" cy="18" r="2.2"/><circle cx="19" cy="18" r="2.2"/><path d="M10.4 6.6 6.5 15.9M13.6 6.6l3.9 9.3M7.2 18h9.6"/>',
    data: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/>',
    apps: '<rect x="4" y="4" width="6" height="6" rx="1.5"/><rect x="14" y="4" width="6" height="6" rx="1.5"/><rect x="4" y="14" width="6" height="6" rx="1.5"/><rect x="14" y="14" width="6" height="6" rx="1.5"/>',
    plug: '<path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0V8ZM12 17v4"/>',
    tasks: '<path d="m4 6 1.7 1.7L9 4.5M11.5 6h8.5M4 12l1.7 1.7L9 10.5M11.5 12h8.5M4 18l1.7 1.7L9 16.5M11.5 18h8.5"/>',
    gear: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v2.4M12 18.8v2.4M21.2 12h-2.4M5.2 12H2.8M18.5 5.5l-1.7 1.7M7.2 16.8l-1.7 1.7M18.5 18.5l-1.7-1.7M7.2 7.2 5.5 5.5"/>',
    logout: '<path d="M10 4H5v16h5M14 8l4 4-4 4M18 12H9"/>',
    folder: '<path d="M3 6h7l2 2h9v11H3V6Z"/>',
    panel: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M9 4v16"/>',
    plusCircle: '<circle cx="12" cy="12" r="8.5"/><path d="M12 8v8M8 12h8"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    truck: '<path d="M3 6h11v10H3z"/><path d="M14 9h4l3 4v3h-7z"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
    branch: '<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="8" r="2"/><path d="M6 7v10M18 10c0 4-12 2-12 7"/>',
    activity: '<path d="M3 12h4l2.5-7 5 14 2.5-7h4"/>',
    server: '<rect x="4" y="4" width="16" height="7" rx="2"/><rect x="4" y="13" width="16" height="7" rx="2"/><path d="M8 7.5h.01M8 16.5h.01M12 7.5h4M12 16.5h4"/>',
    pause: '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>',
    send: '<path d="M12 19V5M6 11l6-6 6 6"/>',
    history: '<path d="M4 12a8 8 0 1 0 2.4-5.7L4 9M4 4v5h5"/><path d="M12 8v4l2.5 1.5"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 8-8M15 8l3 3M13 10l2 2"/>',
    external: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5H5V7h5"/>'
  };
  function icon(name, size = 18) {
    return `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
  }

  const CENTER_NAV = [
    { label: '平台首页', glyph: 'home' },
    { label: '本体中心', glyph: 'ontology' },
    { label: '数据中心', glyph: 'data' },
    { label: 'AI 中心', glyph: 'spark' },
    { label: 'FDE 工作台', glyph: 'rocket', route: 'fde' },
    { label: '应用中心', glyph: 'apps', route: 'center' },
    { label: '共享配置', glyph: 'sliders' },
    { label: '插件', glyph: 'plug' },
    { label: '自动化任务', glyph: 'tasks' }
  ];
  const APP_STATUS = {
    published: { label: '正式运行', tone: 'green' },
    pilot: { label: '试运行', tone: 'blue' }
  };
  const APP_FILTERS = [
    { key: 'all', label: '全部' },
    { key: 'published', label: '正式运行' },
    { key: 'pilot', label: '试运行' }
  ];
  const PROJECT_STATUS = {
    exploring: { label: '方案中', tone: 'slate' },
    building: { label: '建设中', tone: 'blue' },
    acceptance: { label: '待验收', tone: 'amber' },
    delivered: { label: '已交付', tone: 'green' }
  };
  const PROJECT_FILTERS = [
    { key: 'all', label: '全部' },
    { key: 'exploring', label: '方案中' },
    { key: 'building', label: '建设中' },
    { key: 'acceptance', label: '待验收' },
    { key: 'delivered', label: '已交付' }
  ];
  const SESSION_STAGES = {
    discovery: { label: '需求探索', glyph: 'chat', tone: 'slate' },
    blueprint: { label: '方案蓝图', glyph: 'file', tone: 'blue' },
    build: { label: '构建验证', glyph: 'gear', tone: 'violet' },
    validation: { label: '验收走查', glyph: 'shield', tone: 'amber' },
    delivery: { label: '交付归档', glyph: 'flag', tone: 'green' }
  };
  const AUDIT_KINDS = {
    all: { label: '全部' },
    business: { label: '业务操作' },
    access: { label: '访问与服务' },
    admin: { label: '管理操作' }
  };
  const ADMIN_SECTIONS = [
    { key: 'overview', label: '运行概览', glyph: 'activity' },
    { key: 'members', label: '已授权成员', glyph: 'user' },
    { key: 'agent', label: '应用 Agent', glyph: 'spark' },
    { key: 'data', label: '运行数据', glyph: 'data' },
    { key: 'audit', label: '审计记录', glyph: 'history' }
  ];
  const CHIP_TONES = { amber: 'warn', blue: 'info', green: 'success', red: 'danger', violet: 'violet', slate: 'neutral' };
  const chipTone = (tone) => CHIP_TONES[tone] || 'neutral';

  // Deliberate demo data: only delivered, runnable applications live in this catalog.
  let APPS = [
    {
      id: 'inspection', name: '设备巡检助手', category: '设备运维', glyph: 'shield', tone: 'green', status: 'published', version: 'v1.3.2', updated: '今天 09:18', owner: '设备运维组',
      description: '巡检员查看分配任务、填写巡检记录并上报异常；班组长复核并关闭异常，提交与复核均留下回执。',
      modules: ['巡检任务', '设备异常上报', '异常复核', '记录与回执'],
      roles: [
        { name: '巡检员', access: '填写' },
        { name: '班组长', access: '复核' },
        { name: '其他岗位', access: '只读' }
      ],
      metrics: [
        { label: '今日待巡检', value: '12', note: '覆盖 4 个班组' },
        { label: '待复核异常', value: '2', note: '最早一条已等待 26 分钟' },
        { label: '本周已完成', value: '83', note: '其中异常记录 6 条' }
      ],
      queueTitle: '待处理巡检', actionLabel: '新建巡检',
      queue: [
        { title: '冷库压缩机', meta: '冷链仓 · 异常高温 31.8 ℃ · 李娜已上报', badge: '待复核', tone: 'amber' },
        { title: '1# 空压机', meta: '动力车间 · 计划 10:40 · 巡检员 王磊', badge: '待巡检', tone: 'blue' },
        { title: '3# 循环水泵', meta: '动力车间 · 运行正常 · 王磊已提交', badge: '已完成', tone: 'green' }
      ],
      runtime: {
        environment: '生产环境', region: '华东 · 上海', address: 'inspection.runtime.metaontoos.local', deployedAt: '2026-12-19 18:40', uptime: '99.98%', requests: '1,284', successRate: '99.92%', latency: '218 ms', notice: '4 个班组 · 16 名授权成员正在使用', storage: '86 MB', syncLag: '1.2 s', backup: '今天 04:00 已完成',
        access: [
          { team: '设备运维组', role: '巡检员', count: 12, scope: '仅本人任务', last: '2 分钟前' },
          { team: '设备运维组', role: '班组长', count: 4, scope: '本班组记录', last: '刚刚' },
          { team: '安全环保部', role: '只读', count: 8, scope: '已发布结果', last: '12 分钟前' }
        ],
        data: [
          { label: '巡检任务', records: '1,286', trend: '今日 +34', updated: '14:21', state: '正常' },
          { label: '异常上报', records: '64', trend: '今日 +3', updated: '14:18', state: '正常' },
          { label: '复核回执', records: '61', trend: '今日 +2', updated: '14:12', state: '正常' }
        ],
        audit: [
          { time: '今天 14:12', actor: '王磊', kind: 'business', action: '提交异常上报', target: '冷库压缩机', result: '已生成回执 R-8A31', tone: 'green' },
          { time: '今天 14:05', actor: '李娜', kind: 'business', action: '提交异常上报', target: '冷库压缩机', result: '待班组长复核', tone: 'amber' },
          { time: '今天 13:48', actor: '陈敏', kind: 'business', action: '复核通过并关闭异常', target: '1# 空压机', result: '已生成复核回执 A-2612', tone: 'green' },
          { time: '今天 11:30', actor: '系统', kind: 'access', action: '只读用户访问台账', target: '巡检结果台账', result: '已授权 · 只读', tone: 'blue' },
          { time: '今天 09:03', actor: '系统', kind: 'access', action: '运行健康检查', target: 'prod-01 实例', result: '通过', tone: 'green' },
          { time: '12-19 18:40', actor: '发布值守', kind: 'admin', action: '发布新版本 v1.3.2', target: '设备巡检助手', result: '成功', tone: 'green' }
        ]
      }
    },
    {
      id: 'quality', name: '质量异常闭环', category: '质量管理', glyph: 'alert', tone: 'amber', status: 'pilot', version: 'v0.8.2', updated: '昨天 16:40', owner: '质量管理部',
      description: '从不合格发现、原因分析到纠正措施与效果验证，逐项跟踪，直到异常有依据地关闭。',
      modules: ['异常登记', '原因分析', '纠正措施', '关闭验证'],
      roles: [
        { name: '质检员', access: '填写' },
        { name: '责任部门', access: '整改' },
        { name: '质量负责人', access: '验证' },
        { name: '生产岗位', access: '只读' }
      ],
      metrics: [
        { label: '开放异常', value: '7', note: '较上周减少 2 条' },
        { label: '待验证', value: '3', note: '措施已提交，等待质量负责人确认' },
        { label: '本月关闭', value: '19', note: '一次验证通过率 84%' }
      ],
      queueTitle: '近期质量异常', actionLabel: '登记异常',
      queue: [
        { title: '来料批次 B-2612 尺寸超差', meta: '来料检验 · 抽检 20 件，3 件外径超差', badge: '待分析', tone: 'amber' },
        { title: '焊接工序气孔率偏高', meta: '制程检验 · 责任部门已提交整改措施', badge: '整改中', tone: 'blue' },
        { title: '成品抽检外观划痕', meta: '成品检验 · 连续两批验证达标', badge: '待验证', tone: 'green' }
      ],
      runtime: {
        environment: '试运行环境', region: '华东 · 上海', address: 'quality.runtime.metaontoos.local', deployedAt: '2026-12-20 11:05', uptime: '99.71%', requests: '376', successRate: '99.47%', latency: '264 ms', notice: '2 个试运行基地 · 9 名授权成员正在使用', storage: '42 MB', syncLag: '1.8 s', backup: '今天 04:10 已完成',
        access: [
          { team: '质量检验部', role: '质检员', count: 4, scope: '本人登记的异常', last: '8 分钟前' },
          { team: '责任部门协同人', role: '责任部门', count: 3, scope: '本部门整改事项', last: '21 分钟前' },
          { team: '质量管理部', role: '质量负责人', count: 2, scope: '验证与关闭', last: '刚刚' }
        ],
        data: [
          { label: '异常登记', records: '142', trend: '今日 +5', updated: '11:20', state: '正常' },
          { label: '原因分析', records: '36', trend: '今日 +2', updated: '10:48', state: '正常' },
          { label: '整改回执', records: '129', trend: '今日 +4', updated: '11:18', state: '正常' }
        ],
        audit: [
          { time: '今天 11:20', actor: '周岚', kind: 'business', action: '验证退回并补充要求', target: '焊接工序气孔率偏高', result: '已生成退回回执 Q-1042', tone: 'amber' },
          { time: '今天 10:52', actor: '责任部门协同人', kind: 'business', action: '提交纠正措施与证据', target: '焊接工序气孔率偏高', result: '已提交 · 待验证', tone: 'green' },
          { time: '今天 09:15', actor: '系统', kind: 'access', action: '试运行成员登录', target: '质量异常闭环', result: '已授权 · 试运行', tone: 'blue' },
          { time: '昨天 16:40', actor: '发布值守', kind: 'admin', action: '开放试运行版本 v0.8.2', target: '质量异常闭环', result: '成功', tone: 'green' }
        ]
      }
    },
    {
      id: 'ehs', name: 'EHS 隐患上报', category: '安全环保', glyph: 'flag', tone: 'red', status: 'published', version: 'v1.1.0', updated: '12-19 10:30', owner: '安全环保部',
      description: '员工随手上报现场隐患，责任部门确认并反馈整改结果，安全员复核关闭并留痕。',
      modules: ['隐患上报', '责任分派', '整改反馈', '复核关闭'],
      roles: [
        { name: '全体员工', access: '上报' },
        { name: '责任部门', access: '整改' },
        { name: '安全员', access: '复核' },
        { name: '管理层', access: '只读' }
      ],
      metrics: [
        { label: '待分派', value: '2', note: '均来自二车间' },
        { label: '整改中', value: '5', note: '1 条将在今天到期' },
        { label: '本月关闭', value: '27', note: '按期关闭率 93%' }
      ],
      queueTitle: '近期隐患', actionLabel: '上报隐患',
      queue: [
        { title: '二车间配电箱门未上锁', meta: '设备用电 · 巡检员 周强 上报', badge: '待分派', tone: 'amber' },
        { title: '危废暂存间标识脱落', meta: '危废管理 · 责任部门已反馈更换完成', badge: '整改中', tone: 'blue' },
        { title: '装卸区通道堆放杂物', meta: '消防安全 · 现场照片已补充，等待复核', badge: '待复核', tone: 'green' }
      ],
      runtime: {
        environment: '生产环境', region: '华南 · 广州', address: 'ehs.runtime.metaontoos.local', deployedAt: '2026-12-16 09:30', uptime: '99.95%', requests: '846', successRate: '99.88%', latency: '196 ms', notice: '3 个厂区 · 移动端上报入口已开放', storage: '61 MB', syncLag: '1.1 s', backup: '今天 03:50 已完成',
        access: [
          { team: '华东一厂', role: '全体员工', count: 318, scope: '上报入口与本人记录', last: '1 分钟前' },
          { team: '华东一厂 / 二厂', role: '责任部门', count: 26, scope: '本部门整改事项', last: '6 分钟前' },
          { team: '安全环保部', role: '安全员', count: 9, scope: '分派与复核关闭', last: '刚刚' }
        ],
        data: [
          { label: '隐患上报', records: '327', trend: '今日 +11', updated: '11:06', state: '正常' },
          { label: '整改反馈', records: '219', trend: '今日 +7', updated: '11:02', state: '正常' },
          { label: '复核回执', records: '207', trend: '今日 +6', updated: '10:58', state: '正常' }
        ],
        audit: [
          { time: '今天 11:02', actor: '周强', kind: 'business', action: '上报现场隐患', target: '二车间配电箱门未上锁', result: '已生成回执 H-2086', tone: 'green' },
          { time: '今天 10:41', actor: '安全员 赵峰', kind: 'business', action: '复核关闭隐患', target: '装卸区通道堆放杂物', result: '已关闭并归档', tone: 'green' },
          { time: '今天 08:55', actor: '系统', kind: 'access', action: '移动端入口健康检查', target: 'ehs-gateway', result: '通过', tone: 'blue' },
          { time: '12-19 10:30', actor: '发布值守', kind: 'admin', action: '发布运行配置更新', target: 'EHS 隐患上报 v1.1.0', result: '成功', tone: 'green' }
        ]
      }
    },
    {
      id: 'onboarding', name: '新员工入职办理', category: '人力资源', glyph: 'user', tone: 'violet', status: 'pilot', version: 'v0.7.0', updated: '12-18 15:22', owner: '人力资源部',
      description: '从资料收集、入职登记到账号与工位准备，逐项跟踪每位新员工的办理进度。',
      modules: ['入职登记', '资料收集', '账号与设备', '入职确认'],
      roles: [
        { name: '新员工', access: '填写' },
        { name: '招聘专员', access: '发起' },
        { name: '部门助理', access: '确认' },
        { name: '财务行政', access: '协同' }
      ],
      metrics: [
        { label: '本月入职', value: '9', note: '本周到岗 3 人' },
        { label: '待确认准备', value: '4', note: '工位、设备或账号尚未齐备' },
        { label: '待补资料', value: '2', note: '均为银行卡与学历证明' }
      ],
      queueTitle: '入职办理', actionLabel: '登记入职',
      queue: [
        { title: '周予安 · 产品设计', meta: '入职日 12-24 · 学历证明待补充', badge: '待补资料', tone: 'amber' },
        { title: '陈一帆 · 后端开发', meta: '入职日 12-23 · 账号与开发设备准备中', badge: '准备中', tone: 'blue' },
        { title: '林思齐 · 市场运营', meta: '入职日 12-22 · 已到岗，等待部门确认', badge: '待确认', tone: 'green' }
      ],
      runtime: {
        environment: '试运行环境', region: '华东 · 上海', address: 'onboarding.runtime.metaontoos.local', deployedAt: '2026-12-18 15:22', uptime: '99.89%', requests: '143', successRate: '100%', latency: '172 ms', notice: '总部与华东区域 · 7 名授权成员正在使用', storage: '24 MB', syncLag: '0.8 s', backup: '今天 04:05 已完成',
        access: [
          { team: '人力资源部', role: '招聘专员', count: 2, scope: '全部入职办理单', last: '18 分钟前' },
          { team: '用人部门', role: '部门助理', count: 3, scope: '本部门办理事项', last: '1 小时前' },
          { team: '财务行政部', role: '财务行政', count: 2, scope: '工牌、门禁与费用事项', last: '36 分钟前' }
        ],
        data: [
          { label: '入职办理单', records: '46', trend: '本周 +3', updated: '昨天 17:12', state: '正常' },
          { label: '资料收集项', records: '184', trend: '待补 2 项', updated: '昨天 17:10', state: '正常' },
          { label: '到岗确认', records: '41', trend: '已完成 89%', updated: '昨天 16:48', state: '正常' }
        ],
        audit: [
          { time: '昨天 17:12', actor: '招聘专员 许宁', kind: 'business', action: '登记入职办理', target: '周予安 · 产品设计', result: '已发送资料清单', tone: 'green' },
          { time: '昨天 16:48', actor: '部门助理', kind: 'business', action: '确认工位与设备', target: '陈一帆 · 后端开发', result: '等待账号开通', tone: 'amber' },
          { time: '昨天 15:30', actor: '系统', kind: 'access', action: '试运行成员登录', target: '新员工入职办理', result: '已授权 · 试运行', tone: 'blue' },
          { time: '12-18 15:22', actor: '发布值守', kind: 'admin', action: '开放试运行版本 v0.7.0', target: '新员工入职办理', result: '成功', tone: 'green' }
        ]
      }
    }
  ];
  const SEED_APPS = JSON.stringify(APPS);
  const DELIVERY_TARGETS = ['设备巡检助手', '质量异常闭环', '供应商准入', 'EHS 隐患上报', '新员工入职办理', '成品出库校验'];
  const DOMAINS = [
    { name: '设备运维', glyph: 'shield', tone: 'green' },
    { name: '质量管理', glyph: 'alert', tone: 'amber' },
    { name: '采购与供应链', glyph: 'cube', tone: 'blue' },
    { name: '安全环保', glyph: 'flag', tone: 'red' },
    { name: '人力资源', glyph: 'user', tone: 'violet' },
    { name: '仓储物流', glyph: 'truck', tone: 'slate' },
    { name: '其他领域', glyph: 'folder', tone: 'blue' }
  ];

  const INCUBATION_SUGGESTIONS = [
    '/创建应用 做一个仓库盘点差异追溯应用：扫码记录盘点结果，差异自动提醒，库管组长复核后调整，所有调整都要留回执。',
    '/创建应用 做一个设备点检异常闭环应用：点检员按计划检查并拍照，异常自动通知班组长复核和关闭。',
    '/创建应用 做一个客户投诉跟进应用：客服登记投诉，责任部门反馈处理进展，负责人回访确认后归档。'
  ];
  const DOMAIN_BLUEPRINTS = {
    '仓储物流': {
      appName: '盘点差异追溯', modules: ['盘点任务', '扫码登记', '差异复核', '调整回执'],
      roles: [{ name: '库管员', access: '填写' }, { name: '库管组长', access: '复核' }, { name: '财务与审计', access: '只读' }],
      queueTitle: '待处理盘点差异', actionLabel: '登记盘点差异',
      metrics: [{ label: '待处理差异', value: '3', note: '示例数据 · 其中 1 条待复核' }, { label: '今日已盘点货位', value: '28', note: '共 42 个计划货位' }, { label: '本周已复核', value: '46', note: '调整均有回执可核对' }],
      queue: [
        { title: 'A-03 货位 · 账面与实盘差 2 件', meta: 'SKU-8841 轴承 · 库管员 周宁已扫码登记', badge: '待复核', tone: 'amber' },
        { title: 'B-12 货位 · 批次号不一致', meta: 'SKU-3120 密封件 · 系统自动提示跨批次差异', badge: '待处理', tone: 'blue' },
        { title: 'C-07 货位 · 数量核对一致', meta: 'SKU-1096 紧固件 · 已复核并生成调整回执', badge: '已完成', tone: 'green' }
      ],
      flow: ['扫码登记盘点结果', '差异自动提醒并说明原因', '库管组长复核确认', '调整结果形成可核对回执']
    },
    '设备运维': {
      appName: '设备点检闭环', modules: ['点检计划', '点检打卡', '异常上报', '复核关闭'],
      roles: [{ name: '点检员', access: '填写' }, { name: '班组长', access: '复核' }, { name: '其他岗位', access: '只读' }],
      queueTitle: '待处理点检事项', actionLabel: '登记点检记录',
      metrics: [{ label: '今日待点检', value: '9', note: '示例数据 · 覆盖 3 条产线' }, { label: '待复核异常', value: '2', note: '最早一条已等待 18 分钟' }, { label: '本月已完成', value: '126', note: '其中异常闭环 7 条' }],
      queue: [
        { title: '2# 冷水机组 · 运行温度偏高', meta: '动力车间 · 点检员 赵峰已拍照上报', badge: '待复核', tone: 'amber' },
        { title: '空压机 A · 计划 10:30 点检', meta: '一号厂房 · 点检计划已到期', badge: '待点检', tone: 'blue' },
        { title: '配电柜 3# · 点检结果正常', meta: '二号厂房 · 已提交并生成记录', badge: '已完成', tone: 'green' }
      ],
      flow: ['按计划完成点检打卡', '异常上报并附现场说明', '班组长复核处置结果', '关闭异常并留回执']
    },
    '质量管理': {
      appName: '来料质量闭环', modules: ['到货检验', '不合格登记', '原因分析', '措施验证'],
      roles: [{ name: '质检员', access: '填写' }, { name: '责任部门', access: '整改' }, { name: '质量负责人', access: '验证' }, { name: '其他岗位', access: '只读' }],
      queueTitle: '待处理质量事项', actionLabel: '登记质量异常',
      metrics: [{ label: '开放异常', value: '6', note: '示例数据 · 其中 2 条即将超期' }, { label: '待验证措施', value: '3', note: '已由责任部门提交整改证据' }, { label: '本月已关闭', value: '18', note: '一次验证通过率 83%' }],
      queue: [
        { title: '来料批次 B-2612 · 尺寸超差', meta: '来料检验 · 抽检 20 件，3 件外径超差', badge: '待分析', tone: 'amber' },
        { title: '焊接工序 · 气孔率偏高', meta: '制程检验 · 责任部门已提交纠正措施', badge: '整改中', tone: 'blue' },
        { title: '成品抽检 · 外观划痕', meta: '成品检验 · 连续两批验证达标', badge: '待验证', tone: 'green' }
      ],
      flow: ['登记不合格事实与证据', '责任部门分析原因', '提交纠正措施并验证', '确认关闭并留回执']
    },
    '采购与供应链': {
      appName: '供应商准入协同', modules: ['准入申请', '资质审查', '样品评估', '准入审批'],
      roles: [{ name: '采购经办人', access: '填写' }, { name: '质量与合规', access: '审查' }, { name: '采购负责人', access: '审批' }, { name: '其他岗位', access: '只读' }],
      queueTitle: '待处理准入事项', actionLabel: '发起准入申请',
      metrics: [{ label: '待审查供应商', value: '4', note: '示例数据 · 其中 1 家资料待补' }, { label: '待审批准入', value: '2', note: '资质与样品评估已完成' }, { label: '本月已准入', value: '7', note: '均在有效期内' }],
      queue: [
        { title: '远航精密 · 资质文件待补', meta: '采购经办人 林凯已提交申请', badge: '待补件', tone: 'amber' },
        { title: '北辰包装 · 样品评估中', meta: '质量与合规 · 预计 1 个工作日内完成', badge: '审查中', tone: 'blue' },
        { title: '清源材料 · 准入审批已通过', meta: '采购负责人 · 已生成准入回执', badge: '已通过', tone: 'green' }
      ],
      flow: ['提交供应商准入申请', '核验资质与合规材料', '评估样品并记录结论', '审批通过后形成准入回执']
    },
    '安全环保': {
      appName: 'EHS 隐患闭环', modules: ['隐患上报', '责任分派', '整改反馈', '复核销项'],
      roles: [{ name: '现场员工', access: '上报' }, { name: '责任部门', access: '整改' }, { name: '安全员', access: '复核' }, { name: '其他岗位', access: '只读' }],
      queueTitle: '待处理安全隐患', actionLabel: '上报安全隐患',
      metrics: [{ label: '待分派隐患', value: '2', note: '示例数据 · 均来自现场随手报' }, { label: '整改中隐患', value: '3', note: '其中 1 条今日到期' }, { label: '本月已复核关闭', value: '24', note: '闭环率 92%' }],
      queue: [
        { title: '二号仓 · 消防通道被货物遮挡', meta: '现场员工 何晴已拍照上报', badge: '待分派', tone: 'amber' },
        { title: '危废暂存间 · 标识需更换', meta: '责任部门 设备保障组 · 整改中', badge: '整改中', tone: 'blue' },
        { title: '一号厂房 · 应急照明检查正常', meta: '安全员 蒋宁 · 已复核并销项', badge: '已关闭', tone: 'green' }
      ],
      flow: ['现场随手拍并登记隐患', '安全员分派责任部门', '责任部门提交整改反馈', '安全员复核后销项留痕']
    },
    '人力资源': {
      appName: '入职办理助手', modules: ['入职登记', '资料收集', '手续办理', '归档确认'],
      roles: [{ name: 'HR 专员', access: '填写' }, { name: '用人部门', access: '确认' }, { name: '新员工', access: '查看' }],
      queueTitle: '待处理入职事项', actionLabel: '登记新员工',
      metrics: [{ label: '今日入职', value: '3', note: '示例数据 · 覆盖 2 个部门' }, { label: '待收集资料', value: '2', note: '资料齐备后进入手续办理' }, { label: '本月已归档', value: '11', note: '全部完成确认' }],
      queue: [
        { title: '陈一诺 · 劳动合同待归档', meta: '研发中心 · HR 专员已核验入职材料', badge: '待归档', tone: 'amber' },
        { title: '周予安 · 身份证明待上传', meta: '市场中心 · 资料收集中', badge: '待补件', tone: 'blue' },
        { title: '顾星野 · 入职手续已完成', meta: '运营中心 · 工位与账号准备就绪', badge: '已完成', tone: 'green' }
      ],
      flow: ['登记新员工信息', '收集并核验入职资料', '逐项办理手续与确认', '归档并生成完成回执']
    },
    '其他领域': {
      appName: '业务协同助手', modules: ['事项登记', '进度跟踪', '负责人确认', '结果归档'],
      roles: [{ name: '经办人', access: '填写' }, { name: '负责人', access: '确认' }, { name: '相关人员', access: '只读' }],
      queueTitle: '待处理业务事项', actionLabel: '登记新事项',
      metrics: [{ label: '待处理事项', value: '3', note: '示例数据 · 按最新状态排序' }, { label: '等待负责人确认', value: '1', note: '已提交处理结果' }, { label: '本周已完成', value: '12', note: '记录可追溯' }],
      queue: [
        { title: '客户回访 · 等待负责人确认', meta: '客服组 王悦已登记回访结果', badge: '待确认', tone: 'amber' },
        { title: '需求登记 · 职责范围待明确', meta: '业务负责人 · 等待补充处理说明', badge: '处理中', tone: 'blue' },
        { title: '资料归档 · 已确认完成', meta: '综合组 刘欣 · 已生成登记回执', badge: '已完成', tone: 'green' }
      ],
      flow: ['登记事项与目标结果', '明确负责人和办理步骤', '经办人反馈处理进展', '负责人确认并归档']
    }
  };

  function cloneData(value) { return JSON.parse(JSON.stringify(value)); }
  function blueprintFor(project) { return DOMAIN_BLUEPRINTS[project.domain] || DOMAIN_BLUEPRINTS['其他领域']; }
  function currentCandidate(project) { return project && project.candidates && project.candidates.length ? project.candidates[project.candidates.length - 1] : null; }
  function detectDomain(text) {
    const value = String(text || '');
    if (/库存|仓储|仓库|盘点|货位|出入库|领料/.test(value)) return '仓储物流';
    if (/供应商|采购|招采|比价|合同准入/.test(value)) return '采购与供应链';
    if (/质量|来料|检验|不合格|纠正措施/.test(value)) return '质量管理';
    if (/安全|隐患|EHS|消防|危废|环保/i.test(value)) return '安全环保';
    if (/入职|招聘|员工|培训|考勤|人事|绩效/.test(value)) return '人力资源';
    if (/设备|点检|巡检|维修|故障|保养/.test(value)) return '设备运维';
    return '其他领域';
  }
  function stripCommand(text) {
    return String(text || '').trim().replace(/^\/创建应用\s*/,'').replace(/^\/迭代\s*/,'').trim();
  }
  function deriveAppName(text, domain) {
    const blueprint = DOMAIN_BLUEPRINTS[domain] || DOMAIN_BLUEPRINTS['其他领域'];
    const cleaned = stripCommand(text).split(/[：:，,。；;\n]/)[0].trim();
    const name = cleaned
      .replace(/^(?:请|帮我|帮忙|我想|想要|想做|我要|我需要|需要)?\s*(?:创建|新建|做一个|打造一个|开发一个|搭建一个|生成一个|实现一个|设计一个)\s*/, '')
      .replace(/(?:的)?(?:应用|系统|平台|工具|助手|原型)$/,'').trim();
    return name && name.length >= 2 && name.length <= 18 ? name.slice(0, 18) : blueprint.appName;
  }
  function uniqueProjectName(base) {
    const root = String(base || '新项目').slice(0, 18);
    let name = root;
    let i = 2;
    while (state.projects.some(p => p.name === name)) { name = `${root} ${String.fromCharCode(64 + i)}`; i += 1; }
    return name;
  }
  function createDefaultAgentConfig(app) {
    const blueprint = DOMAIN_BLUEPRINTS[app.category] || DOMAIN_BLUEPRINTS['其他领域'];
    const base = String(app.name || '应用').replace(/\s*(助手|应用)$/,'').trim() || '应用';
    return {
      name: `${base}助手`, model: 'deepseek-flash',
      greeting: `你好，我是「${app.name}」的应用助手。我可以帮你了解当前版本和待办示例，也可以整理一条办理草稿。`,
      systemPrompt: `你是「${app.name}」内的业务助手。仅依据当前生效版本和当前用户的可见范围回答，不绕过角色权限，不在本人确认前提交或写入。业务重点：${blueprint.flow.join('；')}。`,
      capabilities: { readSummary: true, draft: true, readKnowledge: true, handoff: true }, writePolicy: 'confirm', revision: 1, updatedAt: '初次发布时创建'
    };
  }
  function feedbackFeatures(text) {
    const features = [];
    if (/批量|导入|粘贴|多行/.test(text)) features.push('批量导入');
    if (/提醒|预警|通知|到期/.test(text)) features.push('自动提醒');
    if (/导出|台账|报表/.test(text)) features.push('台账导出');
    if (/回执|留痕|追踪|追溯/.test(text)) features.push('回执追踪');
    if (/只读|权限|角色/.test(text)) features.push('角色视图');
    if (/审批|复核|确认/.test(text)) features.push('确认节点');
    return features.length ? features : ['需求迭代'];
  }
  function createCandidate(project, version, feedback) {
    const blueprint = blueprintFor(project);
    const appName = project.targetName && project.targetName !== '待命名应用' ? project.targetName : blueprint.appName;
    const isRevision = Array.isArray(feedback) && feedback.length > 0;
    const changes = isRevision ? feedbackFeatures(feedback.join('；')) : ['生成业务首页、待办理队列和内嵌 Agent'];
    const spec = {
      name: appName,
      description: project.brief || `${appName}用于${blueprint.flow.join('、')}。`,
      category: project.domain, modules: [...new Set([...blueprint.modules, ...(isRevision ? changes.filter(x => x !== '需求迭代') : [])])],
      roles: cloneData(blueprint.roles), queueTitle: blueprint.queueTitle, actionLabel: blueprint.actionLabel,
      queue: cloneData(blueprint.queue),
      agent: createDefaultAgentConfig({ name: appName, category: project.domain })
    };
    if (isRevision) spec.agent.systemPrompt += ` 本版新增要求：${feedback.join('；')}。涉及写入或提交的动作必须由本人明确确认。`;
    const candidate = {
      version, generatedAt: '刚刚', changes, feedback: isRevision ? feedback.slice() : [],
      summary: isRevision ? '围绕本轮反馈生成的增量原型候选。上一版与已发布版本保持不变，先在项目工作区内走查。' : '把需求收敛为业务首页、待办理队列和内嵌业务助手；当前只在项目工作区内预览。',
      appSpec: spec,
      preview: { metrics: cloneData(blueprint.metrics), queue: cloneData(blueprint.queue), dynamicCount: 0, receipts: [], records: [] },
      published: false
    };
    return candidate;
  }
  function planArtifact(project, candidate) {
    const bp = blueprintFor(project);
    return {
      eyebrow: '建设产物 · 快速原型方案', title: `${candidate.appSpec.name} · 运行蓝图`, badge: candidate.version, icon: 'cube',
      summary: '先把需求表达成可走查的原型；页面、角色和受控动作来自同一份应用规格，后续迭代继续在项目工作区内完成。',
      rows: [
        { state: 'done', label: '业务目标', value: project.brief },
        { state: 'info', label: '参与角色', value: candidate.appSpec.roles.map(r => `${r.name}（${r.access}）`).join(' / ') },
        { state: 'info', label: '页面与能力', value: candidate.appSpec.modules.join(' / ') },
        { state: 'info', label: '办理路径', value: bp.flow.join(' → ') },
        { state: 'info', label: '内嵌 Agent', value: `${candidate.appSpec.agent.name} 负责引导、查询与草稿；写入前由本人确认` }
      ],
      files: ['快速原型方案.md', `应用规格_${candidate.version}.json`]
    };
  }
  function candidateArtifact(project, candidate) {
    return {
      eyebrow: '工作区产物 · 可运行候选', title: `${candidate.appSpec.name} · 候选 ${candidate.version}`, badge: candidate.version, icon: 'rocket', candidateVersion: candidate.version,
      summary: candidate.summary,
      rows: [
        { state: 'done', label: '快速原型', value: `${candidate.appSpec.modules.length} 项能力 · ${candidate.appSpec.roles.length} 类角色 · 工作区专用` },
        { state: 'done', label: '本轮变更', value: candidate.changes.join('；') },
        { state: 'done', label: '内嵌 Agent', value: `${candidate.appSpec.agent.name} · ${candidate.appSpec.agent.model}` },
        { state: candidate.published ? 'done' : 'active', label: '验收状态', value: candidate.published ? `已发布 ${candidate.version} 到应用中心 · 试运行` : '仅项目内可见 · 待预览与发布确认' }
      ],
      files: ['快速原型方案.md', `应用规格_${candidate.version}.json`],
      actions: [
        { label: `预览候选 ${candidate.version}`, action: 'preview-candidate', icon: 'playCircle', projectId: project.id, version: candidate.version },
        { label: candidate.published ? '已发布到应用中心' : '确认发布到应用中心', action: 'request-publish', icon: 'rocket', projectId: project.id, version: candidate.version, primary: true, disabled: candidate.published }
      ]
    };
  }
  function attachIncubation(project, requirement, source) {
    const bp = blueprintFor(project);
    const cleanRequirement = stripCommand(requirement) || project.brief;
    project.brief = cleanRequirement;
    project.source = source || 'dsh';
    project.incubation = { source: project.source, planVersion: 'v0.1', origin: project.targetName };
    if (!project.targetName || project.targetName === '待命名应用') project.targetName = bp.appName;
    const candidate = createCandidate(project, 'v0.1', []);
    project.candidates = [candidate];
    project.status = 'acceptance';
    project.progress = '候选 v0.1 已生成 · 待业务预览确认';
    project.targetVersion = 'v0.1 候选';
    project.targetState = '仅工作区可见 · 待确认发布';
    project.updated = '刚刚';
    project.artifacts = [{ name: '快速原型方案.md', meta: 'v0.1 · 刚刚' }, { name: `候选_${candidate.version}.md`, meta: '仅工作区可见 · 刚刚' }];
    const session = project.sessions[0];
    session.stage = 'validation';
    session.title = project.source === 'dsh' ? '需求共识与快速原型' : '启动与快速原型候选';
    session.messages.push({ role: 'user', text: cleanRequirement });
    session.messages.push({
      role: 'assistant', simulated: true,
      text: '已把需求收敛为快速原型方案，并生成可在项目工作区内直接预览的候选 v0.1。先看原型并反馈；确认发布到应用中心前，不会对外试用。',
      artifacts: [planArtifact(project, candidate), candidateArtifact(project, candidate)]
    });
    project.suggestions = ['预览这个候选原型', '发布到应用中心需要什么确认？', '帮我增加批量导入，生成下一版候选'];
    return project;
  }
  function createIncubatedProject({ name, domain, requirement, appName, source }) {
    const number = state.nextProjectNumber;
    state.nextProjectNumber = number + 1;
    const domainName = domain || detectDomain(requirement);
    const meta = DOMAINS.find(d => d.name === domainName) || DOMAINS[DOMAINS.length - 1];
    const finalName = uniqueProjectName(appName || deriveAppName(requirement, domainName));
    const targetName = deriveAppName(requirement, domainName) === '业务协同助手' && domainName === '其他领域' ? finalName : deriveAppName(requirement, domainName);
    const project = {
      id: `project-${number}`, code: `P-2026-${String(number).padStart(3, '0')}`, name: finalName, domain: domainName, glyph: meta.glyph, tone: meta.tone, status: 'exploring',
      brief: stripCommand(requirement), progress: '需求已登记 · 等待建设', updated: '刚刚', owner: '林澈 · FDE', appId: null,
      targetName: targetName || finalName, targetVersion: 'v0.1 候选', targetState: '仅工作区可见 · 待确认发布',
      workspaceId: `dsh-ws-${(0x7c00 + number * 37).toString(16).padStart(4, '0')}`, workspaceCreated: '刚刚',
      artifacts: [], suggestions: [],
      sessions: [{ id: `session-${number}-1`, title: '项目启动与需求澄清', stage: 'discovery', time: '刚刚', messages: [{ role: 'assistant', text: `项目「${finalName}」和它的 DSH 项目工作区已创建。这里的会话、需求产物、候选原型和走查记录只属于本项目。`, simulated: true }] }]
    };
    state.projects.unshift(project);
    return attachIncubation(project, requirement, source || 'dsh');
  }
  function isRevisionRequest(text) {
    const value = String(text || '').trim();
    if (!value || /[？?]$/.test(value) || /^(为什么|怎么|如何|什么|哪些|哪里|能否|是否|可以吗|还差|会不)/.test(value)) return false;
    return /^\/(迭代|改进)/.test(value) || /(生成|形成|做一个|给出|出新).{0,8}(下一版|新版|候选|版本)/.test(value) || /^(请|帮我|帮忙|麻烦)?\s*(增加|新增|调整|修改|改为|改成|去掉|删除|优化|支持|补充|完善)/.test(value);
  }
  function nextCandidateVersion(version) {
    const match = /^v(\d+)\.(\d+)$/.exec(version || 'v0.0');
    return match ? `v${match[1]}.${Number(match[2]) + 1}` : 'v0.2';
  }
  function reviseCandidate(project, text) {
    const previous = currentCandidate(project);
    const feedback = stripCommand(text);
    const version = nextCandidateVersion(previous.version);
    const candidate = createCandidate(project, version, [feedback]);
    project.candidates.push(candidate);
    project.status = 'acceptance';
    project.progress = `候选 ${candidate.version} 已生成 · 待业务预览确认`;
    project.targetVersion = `${candidate.version} 候选`;
    project.targetState = project.appId ? '当前线上版本保持运行 · 新候选仅工作区可见' : '仅工作区可见 · 待确认发布';
    project.updated = '刚刚';
    project.artifacts = [{ name: `候选 ${candidate.version} 变更说明.md`, meta: '待走查 · 刚刚' }, ...project.artifacts.filter(x => !/^候选 v/.test(x.name))];
    return {
      candidate, artifacts: [candidateArtifact(project, candidate)],
      text: `已将你的反馈纳入建设 Agent 的迭代：${feedback}。据此形成候选 ${candidate.version}，上一候选保留为历史；${project.appId ? '应用中心当前运行的版本不受影响。' : '应用中心不会出现未确认的候选。'} 你可以先预览新版并反馈，再决定是否发布。`
    };
  }

  function buildPublishedRuntime(app) {
    const spec = app;
    return {
      environment: '试运行环境', region: '本地 · 离线预览', address: `${app.id}.runtime.metaontoos.local`, deployedAt: '刚刚',
      uptime: '—', requests: '0', successRate: '—', latency: '—', notice: '新发布试运行版本 · 尚无真实访问量',
      storage: '0 MB', syncLag: '—', backup: '离线原型 · 未配置备份',
      access: spec.roles.map((role, index) => ({ team: index === 0 ? '试运行成员组' : index === 1 ? '业务协同组' : '相关岗位', role: role.name, count: index === 0 ? 2 : 1, scope: `${role.access}示例范围`, last: '尚未访问' })),
      data: spec.modules.map(name => ({ label: name, records: '0', trend: '等待业务样本', updated: '—', state: '正常' })),
      audit: [{ time: '刚刚', actor: '本地预览管理员', kind: 'admin', action: `发布试运行版本 ${app.version}`, target: app.name, result: '成功 · 离线演示', tone: 'green' }]
    };
  }

  function publishCandidate(projectId, version, appNameInput) {
    const project = state.projects.find(item => item.id === projectId);
    const candidate = project && project.candidates ? project.candidates.find(item => item.version === version) : null;
    const appNameError = document.getElementById('publish-app-error');
    const nameInput = document.getElementById('publish-app-name');
    const fail = (message) => {
      if (appNameError) { appNameError.textContent = message; appNameError.hidden = false; }
      if (nameInput) { nameInput.setAttribute('aria-invalid', 'true'); nameInput.focus(); }
      return null;
    };
    if (!project || !candidate) { closeModal(); showToast('未找到待发布候选，请回到项目工作区重试'); return null; }
    if (candidate.published) { closeModal(); showToast(`候选 ${candidate.version} 已发布到应用中心`); return null; }
    const existing = project.appId ? APPS.find(item => item.id === project.appId) : null;
    const name = existing ? existing.name : String(appNameInput ?? '').trim();
    if (!existing && name.length < 2) return fail('应用名称至少需要 2 个字符。');
    if (!existing && name.length > 24) return fail('应用名称最多 24 个字符。');
    if (!existing && APPS.some(item => item.name.toLowerCase() === name.toLowerCase())) return fail('应用中心已有同名应用，请换一个可区分的名称。');
    const spec = cloneData(candidate.appSpec);
    const runtimeTemplate = existing ? null : buildPublishedRuntime({ id: `app-${project.id}`, name, version: candidate.version, roles: spec.roles, modules: spec.modules });
    let app = existing;
    if (!app) {
      app = {
        id: `app-${project.id}`, name, category: project.domain, glyph: project.glyph || 'cube', tone: project.tone || 'blue', status: 'pilot', version: candidate.version, updated: '刚刚', owner: '林澈 · FDE',
        description: spec.description || project.brief, modules: spec.modules.slice(), roles: cloneData(spec.roles), metrics: cloneData(candidate.preview.metrics), queueTitle: spec.queueTitle, actionLabel: spec.actionLabel, queue: cloneData(spec.queue),
        runtime: runtimeTemplate,
        agent: { ...cloneData(spec.agent), updatedAt: '初次发布时创建', revision: 1 }
      };
      APPS.unshift(app);
      state.runtimeByApp[app.id] = { publicEnabled: true, audit: app.runtime.audit.map(entry => ({ ...entry })), demoRecords: [] };
    } else {
      Object.assign(app, { name, category: project.domain, glyph: project.glyph || app.glyph, tone: project.tone || app.tone, status: 'pilot', version: candidate.version, updated: '刚刚', description: spec.description || project.brief, modules: spec.modules.slice(), roles: cloneData(spec.roles), metrics: cloneData(candidate.preview.metrics), queueTitle: spec.queueTitle, actionLabel: spec.actionLabel, queue: cloneData(spec.queue) });
      app.runtime.deployedAt = '刚刚';
      app.runtime.notice = `已发布 ${candidate.version} 试运行版本 · 历史演示数据保留`;
      app.runtime.audit.unshift({ time: '刚刚', actor: '本地预览管理员', kind: 'admin', action: `发布新试运行版本 ${candidate.version}`, target: name, result: '成功 · 离线演示', tone: 'green' });
      if (!state.runtimeByApp[app.id]) state.runtimeByApp[app.id] = { publicEnabled: true, audit: [], demoRecords: [] };
    }
    candidate.published = true;
    candidate.publishedAt = '刚刚';
    project.appId = app.id;
    project.status = 'delivered';
    project.targetName = app.name;
    project.targetVersion = `${candidate.version} 已发布`;
    project.targetState = `已发布到应用中心 · ${app.status === 'pilot' ? '试运行' : '运行'}中`;
    project.progress = `已发布 ${candidate.version} · 应用中心试运行`;
    project.updated = '刚刚';
    if (!project.artifacts.some(item => item.name === `试运行发布回执_${candidate.version}.md`)) project.artifacts.unshift({ name: `试运行发布回执_${candidate.version}.md`, meta: '本地预览管理员确认 · 刚刚' });
    const session = project.sessions.find(item => item.id === state.activeSessionId) || project.sessions[0];
    if (session) {
      session.stage = 'delivery';
      session.messages.push({
        role: 'assistant', simulated: true,
        text: `已收到你对候选 ${candidate.version} 的发布确认。应用「${app.name}」已${existing ? '更新' : '创建'}为试运行应用并出现在应用中心；应用内 Agent「${app.agent.name}」也已在运行管理中独立生效。线上页面与工作区候选相互隔离，后续修改仍需从工作区反馈、预览并再次确认。`,
        artifact: {
          eyebrow: '发布回执 · 本地离线演示', title: `${app.name} · ${candidate.version} 试运行`, badge: '已确认', icon: 'rocket',
          rows: [
            { state: 'done', label: '发布来源', value: `${project.code} · ${project.workspaceId}` },
            { state: 'done', label: '确认结果', value: '本地预览管理员已确认发布；未修改真实服务或业务库' },
            { state: 'done', label: '应用内 Agent', value: `${app.agent.name} · 可在“运行管理 → 应用 Agent”独立配置` }
          ],
          actions: [{ label: '进入应用中心查看', action: 'nav-center', center: 'center', icon: 'apps', primary: true }]
        }
      });
    }
    return { app, existing: Boolean(existing) };
  }

  function finishPublish(projectId, version) {
    const nameInput = document.getElementById('publish-app-name');
    const result = publishCandidate(projectId, version, nameInput ? nameInput.value : '');
    if (!result) return;
    closeModal();
    state.preview = null;
    state.agentPanel = null;
    state.route = 'center';
    state.appFilter = 'all';
    state.appQuery = '';
    state.mobileNavOpen = false;
    render();
    focusElement(`#app-open-${result.app.id}`);
    showToast(`${result.existing ? '已更新' : '已发布'} ${result.app.name} ${result.app.version} · 试运行（离线演示）`);
  }

  function saveAgentConfig(form) {
    const app = getApp(state.runtimeAppId);
    const errorEl = document.getElementById('agent-config-error');
    const name = form.elements.name.value.trim();
    const greeting = form.elements.greeting.value.trim();
    const systemPrompt = form.elements.systemPrompt.value.trim();
    const fail = (message, fieldId) => {
      if (errorEl) { errorEl.textContent = message; errorEl.hidden = false; }
      const field = document.getElementById(fieldId);
      if (field) { field.setAttribute('aria-invalid', 'true'); field.focus(); }
    };
    if (name.length < 2 || name.length > 30) return fail('Agent 名称需要 2–30 个字符。', 'agent-name');
    if (greeting.length < 2) return fail('请填写开场问候，至少 2 个字符。', 'agent-greeting');
    if (systemPrompt.length < 10) return fail('系统提示词至少需要 10 个字符。', 'agent-prompt');
    const allowedModels = ['deepseek-flash', 'deepseek-pro', 'qwen-plus'];
    const model = allowedModels.includes(form.elements.model.value) ? form.elements.model.value : 'deepseek-flash';
    const capabilities = { readSummary: false, draft: false, readKnowledge: false, handoff: false };
    form.querySelectorAll('input[name="capability"]:checked').forEach(input => { if (Object.prototype.hasOwnProperty.call(capabilities, input.value)) capabilities[input.value] = true; });
    const writePolicy = form.elements.writePolicy.value === 'readonly' ? 'readonly' : 'confirm';
    app.agent = { ...(app.agent || createDefaultAgentConfig(app)), name, model, greeting, systemPrompt, capabilities, writePolicy, revision: (app.agent && app.agent.revision ? app.agent.revision : 1) + 1, updatedAt: '刚刚' };
    const rt = runtimeState(app);
    rt.audit.unshift({ time: '刚刚', actor: '本地预览管理员', kind: 'admin', action: '更新应用 Agent 配置', target: `${app.name} · ${name}`, result: `修订 r${app.agent.revision} 已生效`, tone: 'green' });
    state.agentSessions[app.id] = { messages: [{ role: 'assistant', text: greeting }], draft: null };
    state.agentDraft = '';
    state.agentInputError = '';
    if (errorEl) errorEl.hidden = true;
    render();
    focusElement('#agent-name');
    showToast(`应用 Agent 配置已保存 · 修订 r${app.agent.revision}（离线演示）`);
  }

  function openCandidatePreview(projectId, version) {
    const project = state.projects.find(item => item.id === projectId);
    const candidate = project && project.candidates ? project.candidates.find(item => item.version === version) : null;
    if (!project || !candidate) { showToast('未找到该候选版本，请返回 FDE 工作台重试'); return; }
    closeContextDialog();
    closeModal();
    if (state.activeProjectId !== project.id || !project.sessions.some(item => item.id === state.activeSessionId)) {
      state.activeProjectId = project.id;
      state.activeSessionId = project.sessions[0].id;
    }
    state.preview = { projectId: project.id, version: candidate.version };
    state.previewDynamicRecords = [];
    state.agentPanel = null;
    state.route = 'preview';
    state.runtimeAppId = null;
    state.mobileNavOpen = false;
    render();
    focusElement('#btn-exit-preview');
    window.scrollTo(0, 0);
  }

  function exitCandidatePreview() {
    const project = state.preview ? state.projects.find(item => item.id === state.preview.projectId) : null;
    state.preview = null;
    state.route = 'fde';
    state.composerError = '';
    render();
    focusElement(project && document.getElementById(`candidate-preview-btn-${project.id}`) ? `#candidate-preview-btn-${project.id}` : '#page-title');
  }

  function startDshIncubation(rawText) {
    const raw = String(rawText || '').trim();
    const requirement = stripCommand(raw);
    if (!/^\/创建应用(?:\s|$)/.test(raw) || requirement.length < 4) {
      const project = activeProject();
      const session = activeSession(project);
      if (project && session) {
        state.drafts[session.id] = raw;
        state.composerError = '请在 /创建应用 后用一句话描述要解决的问题（至少 4 个字符）。';
        render();
        focusElement('#composer-input');
      }
      return false;
    }
    const project = createIncubatedProject({ requirement: raw, source: 'dsh' });
    state.activeProjectId = project.id;
    state.activeSessionId = project.sessions[0].id;
    state.preview = null;
    state.agentPanel = null;
    state.composerError = '';
    state.route = 'workspace';
    state.runtimeAppId = null;
    state.mobileNavOpen = false;
    render();
    scrollThreadToBottom();
    focusElement('#composer-input');
    const candidate = currentCandidate(project);
    showToast(`已创建独立项目并生成候选 ${candidate.version} · ${project.domain}（离线演示）`);
    return true;
  }

  function closeAgentPanel() {
    const appId = state.runtimeAppId;
    state.agentPanel = null;
    state.agentInputError = '';
    state.agentDraft = '';
    render();
    focusElement(`#btn-open-agent-${appId}`);
  }

  // One project owns exactly one DSH workspace. Sessions and artifacts belong to that workspace only.
  function createProjects() {
    const projects = [
      {
        id: 'inspection', code: 'P-2026-014', name: '巡检异常上报与复核', domain: '设备运维', glyph: 'shield', tone: 'green', status: 'acceptance',
        brief: '在现有设备巡检助手里增加异常上报与班组长复核，提交和复核都要留下可核对的回执。',
        progress: '候选 v1.4.0 · 2 项待业务确认', updated: '今天 14:20', owner: '林澈 · FDE', appId: 'inspection',
        targetName: '设备巡检助手', targetVersion: 'v1.4.0 候选', targetState: '验收通过后进入应用中心', workspaceId: 'dsh-ws-7c41', workspaceCreated: '2026-12-08',
        artifacts: [
          { name: '增量交付蓝图.md', meta: 'v0.3 · 刚刚' },
          { name: '行为与权限清单.md', meta: 'v0.2 · 昨天' },
          { name: '验收清单.md', meta: '32 项 · 30 通过' },
          { name: '变更记录.md', meta: '3 次修订' }
        ],
        suggestions: ['还差什么才能验收？', '哪些能力复用了现有本体？', '验收通过后会立即上线吗？'],
        sessions: [
          {
            id: 'inspection-s1', title: '需求共识与验收边界', stage: 'validation', time: '14:20',
            messages: [
              { role: 'user', text: '巡检员发现设备异常时要能直接上报并交给负责人复核。异常说明必填；复核岗位以外只能查看；提交和复核都要生成回执。请只改现有设备巡检助手，不要另起应用。' },
              {
                role: 'assistant', text: '需求已收敛到本项目，并绑定到唯一的工作区。我会在现有设备巡检助手里增量建设，所有会话、产物和验收证据都留在这里。',
                artifact: {
                  eyebrow: '建设产物 · 增量交付蓝图', title: '异常上报与复核', badge: 'v0.3', icon: 'file',
                  summary: '在现有设备巡检助手上增量建设，不新建独立应用；候选变更留在工作区，验收通过前不替换线上版本。',
                  rows: [
                    { state: 'done', label: '需求共识', value: '3 条验收边界已确认' },
                    { state: 'done', label: '本体对齐', value: '复用设备巡检任务与既有岗位角色' },
                    { state: 'done', label: '数据准备', value: '新增异常说明字段，只读现有巡检数据' },
                    { state: 'done', label: '应用构建', value: '4 个视图 · 6 个受控动作 · 3 类角色' },
                    { state: 'active', label: '验收走查', value: '32 项自动校验通过，2 项待业务确认' }
                  ],
                  files: ['增量交付蓝图.md', '验收清单.md']
                },
                after: '当前候选版本 v1.4.0 还没有进入应用中心。应用中心继续运行 v1.3.2；待你确认剩余两项后，才会进入交付归档。'
              }
            ]
          },
          {
            id: 'inspection-s2', title: '异常上报与复核蓝图', stage: 'blueprint', time: '昨天 16:40',
            messages: [
              { role: 'user', text: '把异常上报、班组长复核、退回重检三条路径写进蓝图，回执要能对上操作人、对象和结果。' },
              {
                role: 'assistant', text: '三条路径和两类回执已写入应用蓝图，同时保留了既有正常巡检的提交路径。',
                artifact: {
                  eyebrow: '方案产物 · 应用蓝图', title: '巡检异常闭环', badge: 'v0.3', icon: 'cube',
                  rows: [
                    { state: 'info', label: '业务视图', value: '巡检工作台 / 异常上报 / 复核队列 / 回执记录' },
                    { state: 'info', label: '受控动作', value: '提交巡检、提交异常、退回重检、复核通过、关闭异常、重试回执' },
                    { state: 'info', label: '访问约束', value: '巡检员仅本人任务；班组长仅本班组；其他岗位只读' },
                    { state: 'info', label: '回执约束', value: '提交与复核各生成一条回执，可按业务编号核对' }
                  ]
                },
                after: '蓝图评审记录已归档在「方案蓝图」会话；所有条目都是工作区产物，不进入运行管理。'
              }
            ]
          },
          {
            id: 'inspection-s3', title: '角色走查与回退验证', stage: 'build', time: '昨天 11:15',
            messages: [
              { role: 'user', text: '按巡检员、班组长、其他岗位三种视角走查候选版本，重点看越权写入和复核退回。' },
              {
                role: 'assistant', text: '首轮走查发现两处问题：退回后备注未保留、只读视角可见重试按钮。两处都在工作区修复，并补充了独立回归用例。',
                artifact: {
                  eyebrow: '验证产物 · 走查记录', title: '候选构建 #18', badge: '32 / 32', icon: 'shield',
                  rows: [
                    { state: 'done', label: '只读边界', value: '其他岗位无写入入口，直接调用也被拒绝' },
                    { state: 'done', label: '退回路径', value: '退回原因保留，重检记录可追溯' },
                    { state: 'done', label: '回执核对', value: '失败重试不会生成重复业务记录' },
                    { state: 'done', label: '回归结果', value: '32 项自动校验全部通过，0 项运行期异常' }
                  ]
                },
                after: '自动校验通过只说明候选可进入业务验收，不代表已经上线。'
              }
            ]
          },
          {
            id: 'inspection-s4', title: '项目启动与范围澄清', stage: 'discovery', time: '12-08',
            messages: [
              { role: 'user', text: '我们要让巡检异常有闭环，但现在上报和复核都靠纸单。先帮我把范围理清。' },
              { role: 'assistant', text: '已创建项目与唯一的工作区，并记录初始目标：异常可上报、可复核、可核对。后续需求澄清、蓝图、构建验证和验收都在本工作区继续。', artifact: { eyebrow: '项目产物 · 立项记录', title: '项目章程', badge: 'v0.1', icon: 'flag', rows: [{ state: 'done', label: '项目名称', value: '巡检异常上报与复核' }, { state: 'done', label: '目标应用', value: '设备巡检助手（增量交付）' }, { state: 'done', label: '工作区绑定', value: 'dsh-ws-7c41 · 永久 1:1' }] } }
            ]
          }
        ]
      },
      {
        id: 'quality', code: 'P-2026-013', name: '质量异常闭环 · 试运行优化', domain: '质量管理', glyph: 'alert', tone: 'amber', status: 'building',
        brief: '针对试运行中整改证据漏填、退回原因不清晰的问题，收紧提交校验并补充退回提醒。',
        progress: '候选 v0.8.3 · 回归验证中', updated: '今天 11:22', owner: '沈言 · FDE', appId: 'quality',
        targetName: '质量异常闭环', targetVersion: 'v0.8.3 候选', targetState: '验证通过后更新试运行版本', workspaceId: 'dsh-ws-2b96', workspaceCreated: '2026-11-19',
        artifacts: [
          { name: '试运行问题清单.md', meta: '12 项已收敛' },
          { name: '修订说明.md', meta: 'v0.4 · 今天' },
          { name: '回归测试记录.md', meta: '进行中 · 28 / 31' }
        ],
        suggestions: ['当前验证进行到哪一步？', '会影响正在试运行的版本吗？', '整改证据校验是谁提出的？'],
        sessions: [
          {
            id: 'quality-s1', title: '试运行问题复盘与修订', stage: 'validation', time: '11:22',
            messages: [
              { role: 'user', text: '试运行里责任部门经常漏填整改证据，退回原因也常被忽略。请在现有质量异常闭环里收紧必填项，增加退回提醒。' },
              {
                role: 'assistant', text: '已把两条反馈合并为一次修订。改动在本项目工作区完成，候选 v0.8.3 仍在验证，不会直接替换应用中心里的 v0.8.2。',
                artifact: {
                  eyebrow: '验证产物 · 修订计划', title: '试运行问题修复', badge: 'v0.8.3', icon: 'gear',
                  rows: [
                    { state: 'done', label: '问题定位', value: '整改提交缺少证据校验；退回通知未展示原因' },
                    { state: 'done', label: '蓝图更新', value: '整改措施提交动作新增证据与有效期约束' },
                    { state: 'done', label: '候选构建', value: '校验、退回提醒与回执模板已更新' },
                    { state: 'active', label: '回归验证', value: '28 / 31 通过，剩余 3 项在复测' },
                    { state: 'pending', label: '试运行更新', value: '需验证全部通过并经业务确认' }
                  ]
                },
                after: '应用中心当前运行的是 v0.8.2。这里生成的是候选构建，运行态管理不会提供页面、规则或版本的编辑入口。'
              }
            ]
          },
          {
            id: 'quality-s2', title: '整改证据与退回规则', stage: 'blueprint', time: '昨天 15:10',
            messages: [
              { role: 'user', text: '责任部门提交整改时至少要有措施说明和一项完成证据；如果被退回，要在待办里看到原因。' },
              {
                role: 'assistant', text: '已将上述规则写入蓝图，并标记了退回后的状态流转，避免重复提交或覆盖旧证据。',
                artifact: { eyebrow: '方案产物 · 应用蓝图', title: '整改提交规则', badge: 'v0.2', icon: 'file', rows: [{ state: 'info', label: '整改提交', value: '措施说明与完成证据均为必填' }, { state: 'info', label: '退回提醒', value: '待办优先展示退回原因与重提期限' }, { state: 'info', label: '版本约束', value: '旧证据保留版本，不覆盖历史记录' }] }
              }
            ]
          }
        ]
      },
      {
        id: 'supplier', code: 'P-2026-012', name: '供应商准入 · 首版交付', domain: '采购与供应链', glyph: 'cube', tone: 'blue', status: 'acceptance',
        brief: '收集供应商资质并按品类评估审批，保留准入版本、评审意见与确认回执。',
        progress: '验收走查中 · 1 项待采购确认', updated: '今天 10:05', owner: '林澈 · FDE', appId: null,
        targetName: '供应商准入', targetVersion: 'v0.5.0 候选', targetState: '验收通过前不进入应用中心', workspaceId: 'dsh-ws-5a10', workspaceCreated: '2026-11-02',
        artifacts: [
          { name: '准入验收清单.md', meta: '24 项 · 23 通过' },
          { name: '试运行记录.md', meta: '2 个采购品类' },
          { name: '准入应用蓝图.md', meta: 'v0.5' }
        ],
        suggestions: ['还差哪一项才能验收？', '这个应用现在能进入吗？', '资质补全会体现在哪里？'],
        sessions: [
          {
            id: 'supplier-s1', title: '采购负责人验收走查', stage: 'validation', time: '10:05',
            messages: [
              { role: 'user', text: '我以采购负责人视角再走一遍审批退回，并核对其他岗位只读范围。' },
              {
                role: 'assistant', text: '走查已完成 23 / 24 项。仅剩一项需要您确认：资质到期前 30 天是否同时提醒供应商联系人。',
                artifact: {
                  eyebrow: '验收产物 · 走查清单', title: '候选 v0.5.0', badge: '23 / 24', icon: 'shield',
                  rows: [
                    { state: 'done', label: '准入审批', value: '通过、退回补件与重新提交均可追溯' },
                    { state: 'done', label: '只读范围', value: '其他岗位仅见已批准目录，不显示评审意见' },
                    { state: 'active', label: '到期提醒', value: '待确认是否同时通知供应商联系人' }
                  ]
                },
                after: '项目仍为待验收，所以供应商准入不会出现在应用中心。您确认并完成交付归档后，才会有可运行版本。'
              }
            ]
          },
          {
            id: 'supplier-s2', title: '评审意见与准入回执', stage: 'blueprint', time: '昨天 09:40',
            messages: [
              { role: 'user', text: '评估小组只应该看到自己负责品类，采购负责人需要看到完整评审意见。' },
              { role: 'assistant', text: '已按品类范围与审批角色更新蓝图，并补充准入审批回执。', artifact: { eyebrow: '方案产物 · 应用蓝图', title: '供应商准入蓝图', badge: 'v0.5', icon: 'cube', rows: [{ state: 'info', label: '评估小组', value: '仅所负责品类的资料与评审' }, { state: 'info', label: '采购负责人', value: '完整评审意见与审批动作' }, { state: 'info', label: '准入回执', value: '包含版本、评审结论与批准范围' }] } }
            ]
          }
        ]
      },
      {
        id: 'ehs', code: 'P-2026-011', name: 'EHS 隐患上报 · 移动端优化', domain: '安全环保', glyph: 'flag', tone: 'red', status: 'delivered',
        brief: '优化现场员工手机上报隐患的步骤与照片补充体验，并保留责任分派、整改反馈和复核关闭全链路。',
        progress: '已交付 v1.1.0 · 运行交接完成', updated: '12-19 10:30', owner: '顾南 · FDE', appId: 'ehs',
        targetName: 'EHS 隐患上报', targetVersion: 'v1.1.0 已交付', targetState: '已进入应用中心正式运行', workspaceId: 'dsh-ws-4e83', workspaceCreated: '2026-10-21',
        artifacts: [
          { name: '交付归档单.md', meta: '已签署 · 12-19' },
          { name: '验收证据索引.md', meta: '21 项' },
          { name: '运行交接说明.md', meta: 'v1.0' }
        ],
        suggestions: ['这个项目已经交付了吗？', '后续新需求应该在哪里提？', '运行数据和审计在哪里看？'],
        sessions: [
          {
            id: 'ehs-s1', title: '交付归档与运行交接', stage: 'delivery', time: '12-19 10:30',
            messages: [
              { role: 'user', text: '确认最终交付范围，并整理移交给运行团队的说明。' },
              {
                role: 'assistant', text: '最终交付已归档，运行交接说明已生成。应用中心现在可以进入 v1.1.0；后续运行情况不在建设会话里，而在应用中心的运行管理中查看。',
                artifact: {
                  eyebrow: '交付产物 · 归档单', title: 'EHS 隐患上报 v1.1.0', badge: '已交付', icon: 'flag',
                  rows: [
                    { state: 'done', label: '业务验收', value: '安全环保部确认通过，21 项验收证据归档' },
                    { state: 'done', label: '运行发布', value: 'v1.1.0 已进入应用中心，状态正常' },
                    { state: 'done', label: '运行交接', value: '可用性、授权名单、数据和审计由运行管理承接' },
                    { state: 'done', label: '工作区封存', value: '源码、蓝图和证据留在 dsh-ws-4e83，后续需求在此续接' }
                  ]
                },
                after: '项目交付不等于工作区消失：新需求仍从本项目工作区开启下一轮，不需要另建一套事项台账。'
              }
            ]
          },
          {
            id: 'ehs-s2', title: '移动端上报走查', stage: 'validation', time: '12-18 17:20',
            messages: [
              { role: 'user', text: '现场员工用手机上报时，照片补充和定位最容易卡住，再做一次走查。' },
              { role: 'assistant', text: '已在候选构建中修复照片重试导致的重复记录问题，并把必填错误提示移到对应字段下方。', artifact: { eyebrow: '验证产物 · 走查记录', title: '移动端上报', badge: '21 / 21', icon: 'shield', rows: [{ state: 'done', label: '弱网重试', value: '同一次上报重试不会生成重复记录' }, { state: 'done', label: '字段反馈', value: '必填错误就近展示，可被读屏朗读' }, { state: 'done', label: '走查结论', value: '21 项验收证据全部通过' }] } }
            ]
          }
        ]
      },
      {
        id: 'onboarding', code: 'P-2026-010', name: '新员工入职办理 · 首版交付', domain: '人力资源', glyph: 'user', tone: 'violet', status: 'delivered',
        brief: '从资料收集、入职登记到账号、工位与部门确认，按新员工逐项跟踪办理进度。',
        progress: '首版已交付 v0.7.0 · 试运行观察', updated: '12-18 15:22', owner: '沈言 · FDE', appId: 'onboarding',
        targetName: '新员工入职办理', targetVersion: 'v0.7.0 已交付', targetState: '已进入应用中心试运行', workspaceId: 'dsh-ws-1f27', workspaceCreated: '2026-10-30',
        artifacts: [
          { name: '首版交付清单.md', meta: '18 项' },
          { name: '试运行说明.md', meta: '总部与华东区域' },
          { name: '资料收集规则.md', meta: 'v0.7' }
        ],
        suggestions: ['这个项目已经交付了吗？', '试运行范围有多大？', '后续需求应该在哪里提？'],
        sessions: [
          {
            id: 'onboarding-s1', title: '首版交付与试运行交接', stage: 'delivery', time: '12-18 15:22',
            messages: [
              { role: 'user', text: '首版可以进入试运行了，请把交付范围和试运行边界写清楚。' },
              {
                role: 'assistant', text: '首版 v0.7.0 已交付到试运行环境，应用中心可以看到并进入。正式全量发布不在本轮范围。',
                artifact: {
                  eyebrow: '交付产物 · 交付清单', title: '新员工入职办理 v0.7.0', badge: '已交付', icon: 'flag',
                  rows: [
                    { state: 'done', label: '业务验收', value: '招聘、部门助理与财务行政三方确认' },
                    { state: 'done', label: '试运行范围', value: '总部与华东区域，共 7 名运行成员' },
                    { state: 'done', label: '交接内容', value: '使用说明、已知限制与运行反馈入口' },
                    { state: 'active', label: '观察事项', value: '资料补传与账号准备耗时的试运行反馈' }
                  ]
                },
                after: '应用中心把它标为「试运行」；后续调整仍在 dsh-ws-1f27 工作区进行，运行数据在应用中心查看。'
              }
            ]
          },
          {
            id: 'onboarding-s2', title: '入职资料与隐私范围', stage: 'blueprint', time: '12-16 14:05',
            messages: [
              { role: 'user', text: '入职资料涉及个人信息，只让招聘专员和对应新员工看到，别在列表里展示证件内容。' },
              { role: 'assistant', text: '已在蓝图中限定字段可见范围，列表只显示材料是否齐备，不展示证件原文。', artifact: { eyebrow: '方案产物 · 数据与权限', title: '入职资料约束', badge: 'v0.7', icon: 'file', rows: [{ state: 'info', label: '列表视图', value: '仅显示材料状态，不暴露证件信息' }, { state: 'info', label: '可读范围', value: '招聘专员与资料所属本人' }, { state: 'info', label: '留痕', value: '资料查看与补传写入运行审计' }] } }
            ]
          }
        ]
      },
      {
        id: 'outbound', code: 'P-2026-009', name: '成品出库校验 · 差异确认', domain: '仓储物流', glyph: 'truck', tone: 'slate', status: 'exploring',
        brief: '探索成品出库时批次、数量与包装差异如何登记、由谁确认，先澄清场景与边界。',
        progress: '问题空间梳理 · 尚未形成可运行版本', updated: '12-17 11:06', owner: '林澈 · FDE', appId: null,
        targetName: '成品出库校验', targetVersion: '尚未生成', targetState: '仍在工作区探索需求', workspaceId: 'dsh-ws-6d55', workspaceCreated: '2026-12-15',
        artifacts: [
          { name: '需求探索笔记.md', meta: 'v0.2 · 草稿' },
          { name: '待澄清问题.md', meta: '4 个问题' }
        ],
        suggestions: ['可以先讨论哪些问题？', '什么时候需要生成应用？', '这个项目为何不在应用中心？'],
        sessions: [
          {
            id: 'outbound-s1', title: '出库差异场景探索', stage: 'discovery', time: '12-17 11:06',
            messages: [
              { role: 'user', text: '先不急着定页面。想讨论成品出库发现批次或数量不一致时，怎么记录、谁来确认、什么情况下可以继续出库。' },
              {
                role: 'assistant', text: '我们先不生成页面或应用版本。已将您描述的三种差异和待确认问题记在项目工作区，等业务边界清楚后再决定蓝图。',
                artifact: {
                  eyebrow: '探索产物 · 需求笔记', title: '成品出库差异', badge: '草稿', icon: 'file',
                  rows: [
                    { state: 'active', label: '已记录场景', value: '批次不符、实发少于计划、包装异常' },
                    { state: 'pending', label: '待澄清', value: '谁有权放行差异？质检是否必须介入？' },
                    { state: 'pending', label: '下一产物', value: '业务范围共识后再讨论应用蓝图' }
                  ]
                },
                after: '目前只有项目与工作区，还没有可运行应用，所以应用中心不会展示它。这是正常边界，不是入口缺失。'
              }
            ]
          },
          {
            id: 'outbound-s2', title: '项目启动与初始想法', stage: 'discovery', time: '12-15',
            messages: [
              { role: 'user', text: '仓库出库复核还在用纸质记录，我想先看看哪些差异值得数字化。' },
              { role: 'assistant', text: '工作区已准备好记录这次探索。这里先沉淀场景与问题，不预设方案，也不会自动创建应用。' }
            ]
          }
        ]
      }
    ];
    // DSH 交付回来的候选版本挂到对应项目待验收；会话仍属于 DSH，本原型不复制会话界面。
    for (const project of projects) {
      if (project.id !== 'inspection' && project.id !== 'supplier') continue;
      const candidate = createCandidate(project, project.targetVersion.split(' ')[0], []);
      candidate.generatedAt = project.updated;
      candidate.summary = '由 DSH 工作区交付的候选取样；仅在此预览与验收，发布前不进入应用中心。';
      project.candidates = [candidate];
    }
    return projects;
  }

  let state;
  let toastTimer = null;
  let toastClearTimer = null;
  let modalReturnSelector = null;
  let contextTrigger = null;

  function freshRuntimeState() {
    return Object.fromEntries(APPS.map((app) => [app.id, { publicEnabled: true, audit: app.runtime.audit.map((entry) => ({ ...entry })), demoRecords: [] }]));
  }
  function freshState() {
    APPS = JSON.parse(SEED_APPS);
    for (const app of APPS) {
      if (!app.agent) app.agent = createDefaultAgentConfig(app);
    }
    return {
      route: 'fde', navCollapsed: false, mobileNavOpen: false,
      appFilter: 'all', appQuery: '', projectFilter: 'all', projectQuery: '',
      projects: createProjects(), nextProjectNumber: 15,
      activeProjectId: null, activeSessionId: null,
      runtimeByApp: freshRuntimeState(), runtimeAppId: null, runtimeMode: 'business', adminSection: 'overview', auditFilter: 'all',
      drafts: {}, composerError: '', modal: null, preview: null, agentPanel: null, agentQuery: '', agentDraft: '', agentQuestionId: null,
      agentSessions: {}, resetToken: 0
    };
  }

  function activeProject() {
    return state.projects.find((project) => project.id === state.activeProjectId) || null;
  }
  function activeSession(project = activeProject()) {
    if (!project) return null;
    return project.sessions.find((session) => session.id === state.activeSessionId) || project.sessions[0] || null;
  }
  function getApp(id) {
    return APPS.find((app) => app.id === id) || APPS[0];
  }
  function projectSummary(project) {
    const current = activeSession(project);
    return { project, session: current };
  }
  function runtimeState(app) {
    return state.runtimeByApp[app.id] || { publicEnabled: true, audit: [] };
  }
  function chip(tone, label) {
    return `<span class="chip ${chipTone(tone)}">${esc(label)}</span>`;
  }
  function visibleApps() {
    const query = state.appQuery.trim().toLowerCase();
    return APPS.filter((app) => {
      const matchesFilter = state.appFilter === 'all' || app.status === state.appFilter;
      const haystack = `${app.name} ${app.category} ${app.description} ${app.modules.join(' ')}`.toLowerCase();
      return matchesFilter && (!query || haystack.includes(query));
    });
  }
  function visibleProjects() {
    const query = state.projectQuery.trim().toLowerCase();
    return state.projects.filter((project) => {
      const matchesFilter = state.projectFilter === 'all' || project.status === state.projectFilter;
      const haystack = `${project.name} ${project.domain} ${project.brief} ${project.code} ${project.targetName} ${project.workspaceId}`.toLowerCase();
      return matchesFilter && (!query || haystack.includes(query));
    });
  }

  function showToast(message) {
    if (!toastRoot) return;
    window.clearTimeout(toastTimer);
    window.clearTimeout(toastClearTimer);
    toastRoot.textContent = message;
    toastRoot.classList.add('show');
    toastTimer = window.setTimeout(() => {
      toastRoot.classList.remove('show');
      toastClearTimer = window.setTimeout(() => { toastRoot.textContent = ''; }, 200);
    }, 3400);
  }
  function focusElement(selector) {
    if (!selector) return;
    const target = document.querySelector(selector);
    if (target && typeof target.focus === 'function') target.focus({ preventScroll: true });
  }
  function scrollThreadToBottom() {
    const scroller = document.getElementById('thread-scroll');
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  }

  function renderGlobalNav() {
    const activeRoute = state.route === 'workspace' ? 'fde' : state.route;
    const inWorkspace = state.route === 'workspace';
    const project = activeProject();
    const currentProject = project ? projectSummary(project).project : null;
    return `
      <aside class="global-nav" aria-label="平台主导航">
        <div class="global-nav-head">
          <div class="global-brand"><span class="brand-m">${icon('cube', 24)}</span><span class="nav-hide-label">MetaOntoOS</span></div>
          <button type="button" class="icon-btn navbar-collapse" id="btn-nav-collapse" data-action="toggle-sidebar" aria-label="${state.navCollapsed ? '展开主导航' : '收起主导航'}" aria-expanded="${String(!state.navCollapsed)}">${icon('panel', 17)}</button>
        </div>
        <button type="button" class="global-project-btn" id="global-cta" data-action="new-project">
          ${icon('plus', 17)}<span class="nav-hide-label">新建项目</span>
        </button>
        <nav class="center-nav" aria-label="能力中心">
          ${CENTER_NAV.map((item) => {
            const isActive = item.route && item.route === activeRoute;
            const attrs = item.route
              ? `data-action="nav-center" data-center="${item.route}" ${isActive ? 'aria-current="page"' : ''}`
              : `data-action="nav-unsupported" data-label="${esc(item.label)}"`;
            return `<button type="button" class="center-nav-item ${isActive ? 'active' : ''}" ${attrs}>${icon(item.glyph, 18)}<span class="nav-hide-label">${esc(item.label)}</span>${isActive ? '<span class="nav-current-dot" aria-hidden="true"></span>' : ''}</button>`;
          }).join('')}
        </nav>
        <div class="workspace-section">
          <div class="workspace-section-label nav-hide-label">项目工作区</div>
          ${currentProject
            ? `<button type="button" class="workspace-current ${inWorkspace ? 'active' : ''}" data-action="open-workspace-current" title="打开 ${esc(currentProject.name)} 的 DSH 工作区"><span class="workspace-dot" aria-hidden="true"></span><span class="workspace-section-copy nav-hide-label"><strong>${esc(currentProject.name)}</strong><small>${esc(currentProject.workspaceId)}</small></span></button>`
            : `<button type="button" class="workspace-empty" data-action="new-project" title="新建项目并创建工作区">${icon('plus', 14)}<span class="nav-hide-label">新建项目并创建工作区</span></button>`}
        </div>
        <div class="global-nav-foot">
          <div class="global-nav-foot-row">
            <span class="nav-foot-btn"><span class="local-mark">本</span><span class="nav-hide-label">本地预览</span></span>
            <span class="nav-foot-btn">${icon('logout', 15)}<span class="nav-hide-label">返回官网</span></span>
          </div>
          <span class="nav-foot-btn nav-settings">${icon('gear', 15)}<span class="nav-hide-label">设置</span></span>
        </div>
      </aside>`;
  }

  function renderTopbar() {
    let crumbs = '';
    if (state.route === 'center') {
      const appViewLabel = state.appFilter === 'all' ? '全部应用' : (APP_FILTERS.find((filter) => filter.key === state.appFilter)?.label || '全部应用');
      crumbs = `<span>工作台</span><span class="crumb-sep">/</span><span>应用中心</span><span class="crumb-sep">/</span><span class="crumb-current">${esc(appViewLabel)}</span>`;
    } else if (state.route === 'workspace' && activeProject()) {
      const project = activeProject();
      crumbs = `<span>工作台</span><span class="crumb-sep">/</span><button type="button" class="crumb-link" data-action="nav-center" data-center="fde">FDE 工作台</button><span class="crumb-sep">/</span><span class="crumb-current">${esc(project.name)}</span>`;
    } else {
      crumbs = '<span>工作台</span><span class="crumb-sep">/</span><span class="crumb-current">FDE 工作台</span>';
    }
    return `
      <header class="platform-topbar">
        <div class="topbar-left">
          <button type="button" class="icon-btn mobile-nav-toggle" id="btn-mobile-nav" data-action="open-mobile-nav" aria-label="打开主导航" aria-expanded="${String(state.mobileNavOpen)}">${icon('menu', 20)}</button>
          <nav class="breadcrumb" aria-label="面包屑">${crumbs}</nav>
        </div>
        <div class="env-switch"><span class="env-switch-mark">本</span><span>本地预览</span>${icon('chevron', 14)}</div>
      </header>`;
  }

  function offlineMeta() {
    return `<span class="local-note">${icon('shield', 13)}离线交互原型 · 不连接模型或真实业务</span>`;
  }

  function renderApplicationCenter() {
    const apps = visibleApps();
    const count = (key) => key === 'all' ? APPS.length : APPS.filter((app) => app.status === key).length;
    const cards = apps.map((app) => `
      <article class="app-card tone-${app.tone}" data-app-card="${app.id}">
        <div class="app-card-top">
          <span class="entity-icon lg tone-${app.tone}">${icon(app.glyph, 24)}</span>
          ${chip(app.status === 'published' ? 'green' : 'blue', APP_STATUS[app.status].label)}
        </div>
        <div class="app-cat">${esc(app.category)} · ${esc(app.version)}</div>
        <h2 class="app-title"><button type="button" class="stretched-link" id="app-open-${app.id}" data-action="open-app" data-app-id="${app.id}">${esc(app.name)}</button></h2>
        <p class="app-desc">${esc(app.description)}</p>
        <div class="app-foot">
          <span>${app.modules.length} 项业务能力 · ${app.roles.length} 类运行角色</span>
          <span class="app-enter">进入应用 ${icon('arrow', 15)}</span>
        </div>
      </article>`).join('');
    return `
      <div class="center-page">
        <div class="page-head">
          <div>
            <span class="page-kicker">APPLICATIONS</span>
            <h1 id="page-title" tabindex="-1">应用中心</h1>
            <p>运行已经交付的应用版本。进入应用即进入业务前台；建设与配置在对应的 DSH 项目工作区进行。</p>
          </div>
          <div class="page-actions">${offlineMeta()}<button type="button" class="reset-link" data-action="reset-demo">${icon('refresh', 14)}重置演示</button></div>
        </div>
        <div class="catalog-boundary">
          <span class="boundary-mark">${icon('shield', 17)}</span>
          <div><strong>这里只展示可运行的已交付版本</strong><span>方案中、建设中或待验收的项目不会出现在应用中心；它们仍在 FDE 工作台对应的工作区里继续建设。</span></div>
          <button type="button" class="btn quiet small" data-action="nav-center" data-center="fde">查看 FDE 项目 ${icon('arrow', 14)}</button>
        </div>
        <div class="center-tabs-row">
          <div class="filter-tabs" role="group" aria-label="按运行状态筛选应用">
            ${APP_FILTERS.map((filter) => `<button type="button" class="filter-tab ${state.appFilter === filter.key ? 'active' : ''}" id="app-filter-${filter.key}" data-action="filter-apps" data-filter="${filter.key}" aria-pressed="${String(state.appFilter === filter.key)}">${filter.label}<span class="filter-count">${count(filter.key)}</span></button>`).join('')}
          </div>
          <div class="search-box">
            ${icon('search', 16)}
            <input id="app-search" data-input="app-search" type="search" value="${esc(state.appQuery)}" placeholder="搜索应用、业务域或能力" aria-label="搜索应用" autocomplete="off">
            ${state.appQuery ? `<button type="button" class="search-clear" data-action="clear-app-query" aria-label="清空应用搜索">${icon('close', 13)}</button>` : ''}
          </div>
        </div>
        <div class="directory-meta"><span aria-live="polite">${state.appQuery || state.appFilter !== 'all' ? '找到' : '共'} <strong>${apps.length}</strong> 个可运行应用</span><span>每次进入默认展示业务前台，可切换至运行管理</span></div>
        ${apps.length
          ? `<div class="app-grid">${cards}</div>`
          : `<div class="empty-state">${icon('search', 28)}<h2>没有找到匹配的应用</h2><p>可以清除搜索或切换运行状态筛选。</p><button type="button" class="btn secondary" data-action="reset-app-filters">清除应用筛选</button></div>`}
      </div>`;
  }

  function projectCard(project) {
    const status = PROJECT_STATUS[project.status];
    const candidate = currentCandidate(project);
    const running = project.appId ? APPS.find((app) => app.id === project.appId) : null;
    let actions = `<button type="button" class="btn secondary small" id="dsh-open-${project.id}" data-action="open-project" data-project-id="${project.id}">${icon('branch', 14)}${project.status === 'exploring' ? '在 DSH 中开始建设' : '在 DSH 中打开'}</button>`;
    if (candidate && !candidate.published) {
      actions = `<button type="button" class="btn primary small" id="candidate-preview-btn-${project.id}" data-action="preview-candidate" data-project-id="${project.id}" data-version="${esc(candidate.version)}">${icon('playCircle', 14)}验收候选 ${esc(candidate.version)}</button>${actions}`;
    } else if (running && project.status === 'delivered') {
      actions = `<button type="button" class="btn primary small" id="project-run-${project.id}" data-action="open-app" data-app-id="${running.id}">${icon('external', 14)}打开运行应用</button>${actions}`;
    }
    return `
      <article class="project-card proto-project tone-${project.tone}" data-project-card="${project.id}">
        <div class="project-top">
          <span class="entity-icon lg tone-${project.tone}">${icon(project.glyph, 23)}</span>
          <div class="project-heading">
            <span class="project-code">${esc(project.code)} · ${esc(project.domain)}</span>
            <h2 class="project-title">${esc(project.name)}</h2>
          </div>
          ${chip(status.tone, status.label)}
        </div>
        <p class="project-desc">${esc(project.brief)}</p>
        <div class="project-target">
          <span class="target-label">目标应用</span>
          <strong>${esc(project.targetName)}</strong>
          <span class="target-version">${esc(project.targetVersion)}</span>
          <span class="target-state">${esc(project.targetState)}</span>
        </div>
        <div class="project-ws">
          <span class="project-ws-icon">${icon('branch', 17)}</span>
          <div class="project-ws-copy"><span>DSH 原生工作区 · 会话与产物由 DSH 托管</span><strong class="mono">${esc(project.workspaceId)}</strong></div>
          <span class="project-ws-time">${icon('clock', 13)}${esc(project.updated)}</span>
        </div>
        <div class="project-foot">
          <span class="project-progress"><span class="progress-dot" aria-hidden="true"></span>${esc(project.progress)}</span>
          <div class="proto-card-actions">
            ${actions}
          </div>
        </div>
      </article>`;
  }

  function renderProtoHeader(activeRoute) {
    const isCenter = activeRoute === 'center';
    return `
      <header class="proto-header">
        <div class="proto-brand">
          <span class="proto-brand-mark">${icon('cube', 22)}</span>
          <span class="proto-brand-name">MetaOntoOS</span>
          <span class="proto-brand-product">应用交付</span>
        </div>
        <nav class="proto-switcher" aria-label="工作台模块">
          <button type="button" class="proto-switch ${isCenter ? '' : 'active'}" id="proto-tab-fde" data-action="nav-center" data-center="fde" ${isCenter ? '' : 'aria-current="page"'}>${icon('branch', 15)}<span>FDE 工作台</span></button>
          <button type="button" class="proto-switch ${isCenter ? 'active' : ''}" id="proto-tab-center" data-action="nav-center" data-center="center" ${isCenter ? 'aria-current="page"' : ''}>${icon('apps', 15)}<span>应用中心</span><span class="proto-tab-count">${APPS.length}</span></button>
        </nav>
        <div class="proto-header-right">
          <span class="proto-offline">${icon('shield', 13)}<span>离线原型</span></span>
          <span class="proto-env"><span class="env-avatar">本</span><span>本地预览</span>${icon('chevron', 13)}</span>
        </div>
      </header>`;
  }

  function renderProtoShell(body, activeRoute) {
    return `
      <div class="proto-stage">
        <section class="proto-window" data-module="${activeRoute}" aria-label="MetaOntoOS 应用交付工作台原型">
          ${renderProtoHeader(activeRoute)}
          <main class="proto-scroll" id="main-content">${body}</main>
        </section>
        <p class="proto-stage-caption">MetaOntoOS · 应用交付模块原型 <span>有界的模块工作区，不复制 DSH 会话框架</span></p>
      </div>`;
  }

  function renderFde() {
    const projects = visibleProjects();
    const count = (key) => key === 'all' ? state.projects.length : state.projects.filter((project) => project.status === key).length;
    const pendingCandidates = state.projects.filter((project) => { const item = currentCandidate(project); return item && !item.published; }).length;
    return `
      <div class="fde-page">
        <div class="page-head">
          <div>
            <span class="page-kicker">FDE WORKBENCH</span>
            <h1 id="page-title" tabindex="-1">FDE 工作台</h1>
            <p>管理与业务共同推进的交付项目。需求讨论、生成应用与迭代都由绑定的 DSH 工作区完成；这里只承接候选验收、交付与运行入口。</p>
          </div>
          <div class="page-actions">
            ${offlineMeta()}
            <button type="button" class="reset-link" data-action="reset-demo">${icon('refresh', 14)}重置演示</button>
            <button type="button" class="btn primary" id="btn-new-project" data-action="new-project">${icon('plus', 16)}新建交付项目</button>
          </div>
        </div>
        <div class="boundary-note">
          <span class="boundary-mark">${icon('branch', 18)}</span>
          <div class="boundary-copy"><strong>建设在 DSH，交付与运行在 MetaOntoOS</strong><span>不在此处内嵌会话列表或第二个“新会话”入口。每个项目只保存 DSH 工作区 ID；会话、代码与建设产物由 DSH 原生工作台负责。</span></div>
          <span class="boundary-pair"><strong>${state.projects.length}</strong> 个项目 <span>·</span> <strong>${pendingCandidates}</strong> 个候选待验收</span>
        </div>
        <div class="directory-toolbar">
          <div class="filter-tabs" role="group" aria-label="按项目状态筛选">
            ${PROJECT_FILTERS.map((filter) => `<button type="button" class="filter-tab ${state.projectFilter === filter.key ? 'active' : ''}" id="project-filter-${filter.key}" data-action="filter-projects" data-filter="${filter.key}" aria-pressed="${String(state.projectFilter === filter.key)}">${filter.label}<span class="filter-count">${count(filter.key)}</span></button>`).join('')}
          </div>
          <div class="search-box">
            ${icon('search', 16)}
            <input id="project-search" data-input="project-search" type="search" value="${esc(state.projectQuery)}" placeholder="搜索项目、编号、业务域或工作区" aria-label="搜索项目" autocomplete="off">
            ${state.projectQuery ? `<button type="button" class="search-clear" data-action="clear-project-query" aria-label="清空项目搜索">${icon('close', 13)}</button>` : ''}
          </div>
        </div>
        <div class="directory-meta"><span aria-live="polite">${state.projectQuery || state.projectFilter !== 'all' ? '找到' : '共'} <strong>${projects.length}</strong> 个项目</span><span>验收候选或打开已交付应用 · DSH 交接不在此重复展示会话</span></div>
        ${projects.length
          ? `<div class="project-grid">${projects.map(projectCard).join('')}</div>`
          : `<div class="empty-state">${icon('folder', 30)}<h2>没有找到匹配的项目</h2><p>可以清除搜索或切换状态筛选；也可以新建项目并准备 DSH 工作区交接。</p><div class="empty-actions"><button type="button" class="btn secondary" data-action="reset-project-filters">清除项目筛选</button><button type="button" class="btn primary" data-action="new-project">${icon('plus', 16)}新建交付项目</button></div></div>`}
      </div>`;
  }

  function renderArtifact(artifact) {
    const rows = (artifact.rows || []).map((row) => {
      const rowState = row.state || 'info';
      const mark = rowState === 'done' ? icon('check', 12) : rowState === 'active' ? icon('play', 10) : rowState === 'pending' ? icon('clock', 11) : '';
      return `<div class="artifact-row state-${rowState}"><span class="artifact-mark" aria-hidden="true">${mark}</span><div class="artifact-copy"><strong>${esc(row.label)}</strong><span>${esc(row.value)}</span></div></div>`;
    }).join('');
    return `
      <section class="artifact" aria-label="${esc(artifact.eyebrow || '工作区产物')}：${esc(artifact.title)}">
        <div class="artifact-head">
          <span class="artifact-icon">${icon(artifact.icon || 'file', 19)}</span>
          <div class="artifact-heading"><span class="artifact-eyebrow">${esc(artifact.eyebrow || '工作区产物')}</span><div class="artifact-title-row"><h3>${esc(artifact.title)}</h3>${artifact.badge ? `<span class="artifact-badge">${esc(artifact.badge)}</span>` : ''}</div></div>
        </div>
        ${artifact.summary ? `<p class="artifact-summary">${esc(artifact.summary)}</p>` : ''}
        <div class="artifact-rows">${rows}</div>
        ${artifact.files && artifact.files.length ? `<div class="artifact-files">${artifact.files.map((file) => `<span class="artifact-file">${icon('file', 13)}${esc(file)}</span>`).join('')}</div>` : ''}
        ${artifact.actions && artifact.actions.length ? `<div class="artifact-actions">${artifact.actions.map((item) => `<button type="button" class="btn small ${item.primary ? 'primary' : 'secondary'}"${!item.projectId && item.action === 'nav-center' ? '' : ` id="artifact-action-${esc(item.action)}-${esc(item.version || '')}"`} data-action="${esc(item.action)}"${item.projectId ? ` data-project-id="${esc(item.projectId)}"` : ''}${item.version ? ` data-version="${esc(item.version)}"` : ''}${item.center ? ` data-center="${esc(item.center)}"` : ''}${item.disabled ? ' disabled' : ''}>${icon(item.icon || 'arrow', 14)}<span>${esc(item.label)}</span></button>`).join('')}</div>` : ''}
      </section>`;
  }

  function renderMessage(message) {
    const isUser = message.role === 'user';
    const artifacts = message.artifacts && message.artifacts.length ? message.artifacts : (message.artifact ? [message.artifact] : []);
    return `
      <article class="thread-msg ${isUser ? 'user' : 'assistant'}" data-role="${isUser ? 'user' : 'assistant'}">
        <span class="msg-avatar" aria-hidden="true">${isUser ? '我' : icon('spark', 16)}</span>
        <div class="msg-main">
          <div class="msg-meta"><strong>${isUser ? '你' : 'DSH Agent'}</strong>${isUser ? '' : `<span class="msg-context ${message.simulated ? 'simulated' : ''}">${message.simulated ? '离线自动回复' : '项目工作区'}</span>`}</div>
          <div class="msg-bubble">${esc(message.text)}</div>
          ${artifacts.map(renderArtifact).join('')}
          ${message.after ? `<p class="msg-after">${esc(message.after)}</p>` : ''}
        </div>
      </article>`;
  }

  function renderDshSidebar(project, session) {
    return `
      <aside class="dsh-side" aria-label="DSH 项目工作区会话">
        <div class="dsh-side-head">
          <div class="dsh-ws-lockup">
            <span class="dsh-ws-icon">${icon('spark', 19)}</span>
            <div class="dsh-ws-copy"><span class="dsh-ws-kicker">DSH · 项目工作区</span><h2 class="dsh-ws-title">${esc(project.name)}</h2></div>
          </div>
          <div class="dsh-ws-meta"><span class="ws-id-pill mono">${icon('branch', 12)}${esc(project.workspaceId)}</span><span class="ws-owner">${esc(project.owner)}</span></div>
        </div>
        <button type="button" class="new-chat-btn" id="btn-new-session" data-action="new-session">${icon('plus', 16)}<span>新会话</span></button>
        <div class="dsh-session-label"><span>会话</span><span>${project.sessions.length}</span></div>
        <nav class="dsh-session-list" aria-label="此项目的会话列表">
          ${project.sessions.map((item) => {
            const active = session && item.id === session.id;
            const stage = SESSION_STAGES[item.stage] || SESSION_STAGES.discovery;
            return `<button type="button" class="dsh-session ${active ? 'active' : ''}" id="session-btn-${item.id}" data-action="select-session" data-session-id="${item.id}" ${active ? 'aria-current="true"' : ''}>
              <span class="dsh-session-glyph tone-${stage.tone}">${icon(stage.glyph, 15)}</span>
              <span class="dsh-session-copy"><strong class="dsh-session-title">${esc(item.title)}</strong><small class="dsh-session-meta">${esc(item.time)} · ${stage.label}</small></span>
              ${active ? '<span class="dsh-session-live" aria-hidden="true"></span>' : ''}
            </button>`;
          }).join('')}
        </nav>
        <div class="dsh-side-foot">${icon('lock', 13)}<span>会话、产物与证据只属于本项目</span></div>
      </aside>`;
  }

  function renderContextContent(project) {
    const running = project.appId ? APPS.find((app) => app.id === project.appId) : null;
    const enabled = running ? runtimeState(running).publicEnabled : false;
    const artifacts = project.artifacts || [];
    const latest = currentCandidate(project);
    return `
      <div class="context-inner">
        <section class="context-block">
          <div class="context-head"><span>项目绑定</span><span class="bind-pill">1 : 1</span></div>
          <div class="binding-card">
            <div class="binding-id">${icon('branch', 14)}<span class="mono">${esc(project.workspaceId)}</span></div>
            <dl class="context-kv">
              <div><dt>项目编号</dt><dd>${esc(project.code)}</dd></div>
              <div><dt>建设负责人</dt><dd>${esc(project.owner)}</dd></div>
              <div><dt>工作区创建</dt><dd>${esc(project.workspaceCreated)}</dd></div>
            </dl>
          </div>
        </section>
        ${latest ? `<section class="context-block">
          <div class="context-head"><span>可运行候选</span><span class="context-count">${esc(latest.version)}</span></div>
          <div class="context-candidate">
            <span class="context-product-icon">${icon('rocket', 15)}</span>
            <div class="context-product-copy"><strong>${esc(latest.appSpec.name)}</strong><small>${latest.published ? '已发布于应用中心试运行' : '仅工作区可见 · 待确认发布'}</small></div>
          </div>
          <button type="button" class="btn primary small block context-preview-btn" data-action="preview-candidate" data-project-id="${esc(project.id)}" data-version="${esc(latest.version)}">${icon('playCircle', 14)}预览候选 ${esc(latest.version)}</button>
        </section>` : ''}
        <section class="context-block">
          <div class="context-head"><span>工作区产物</span><span class="context-count">${artifacts.length}</span></div>
          ${artifacts.length
            ? `<div class="context-products">${artifacts.map((artifact) => `<div class="context-product"><span class="context-product-icon">${icon('file', 15)}</span><div class="context-product-copy"><strong>${esc(artifact.name)}</strong><small>${esc(artifact.meta)}</small></div></div>`).join('')}</div>`
            : `<div class="context-empty">${icon('file', 18)}<span>尚无产物。第一条会话与需求会沉淀在这里。</span></div>`}
        </section>
        <section class="context-block">
          <div class="context-head"><span>${running ? '当前运行版本' : '目标应用'}</span></div>
          ${running
            ? `<div class="context-app"><span class="entity-icon tone-${running.tone}">${icon(running.glyph, 19)}</span><div class="context-app-copy"><strong>${esc(running.name)}</strong><small>${esc(running.version)} · ${enabled ? APP_STATUS[running.status].label : '已暂停'}</small></div></div><p class="context-target-line">本项目正在建设 ${esc(project.targetVersion)}；线上运行版本不由工作区直接替换。</p><button type="button" class="btn secondary small block context-app-btn" data-action="open-app-from-workspace" data-app-id="${running.id}">${icon('external', 14)}打开运行应用</button>`
            : `<div class="context-app pending"><span class="entity-icon tone-${project.tone}">${icon(project.glyph, 19)}</span><div class="context-app-copy"><strong>${esc(project.targetName)}</strong><small>${esc(project.targetVersion)}</small></div></div><p class="context-target-line">${esc(project.targetState)}</p>`}
        </section>
        <p class="context-footnote">${icon('lock', 12)}<span>建设过程留在工作区；应用中心只承接可运行的交付版本。</span></p>
      </div>`;
  }

  function renderComposer(project, session) {
    const draft = state.drafts[session.id] || '';
    const incubationStarter = !currentCandidate(project)
      ? `<button type="button" class="suggestion-chip command-chip" id="btn-command-incubate" data-action="use-incubation" title="用 DSH 命令快速创建一个独立项目和候选原型"><span class="command-code">/创建应用</span><span>仓库盘点差异追溯</span>${icon('arrow', 12)}</button>`
      : '';
    return `
      <div class="dsh-composer-wrap">
        <div class="suggestion-row" aria-label="建议追问">
          ${incubationStarter}${project.suggestions.map((text) => `<button type="button" class="suggestion-chip" data-action="use-suggestion" data-message="${esc(text)}">${esc(text)}</button>`).join('')}
        </div>
        <div class="dsh-composer ${state.composerError ? 'has-error' : ''}">
          <textarea id="composer-input" data-input="composer" rows="1" maxlength="600" placeholder="继续讨论需求、蓝图或验收…" aria-label="继续当前会话" aria-describedby="composer-hint" aria-invalid="${String(Boolean(state.composerError))}">${esc(draft)}</textarea>
          <button type="button" class="send-btn" data-action="send-message" aria-label="发送消息">${icon('send', 18)}</button>
        </div>
        <div class="composer-foot" id="composer-hint"><span class="${state.composerError ? 'composer-error' : ''}" role="${state.composerError ? 'alert' : ''}">${state.composerError ? esc(state.composerError) : '离线演示 · 消息只保留在当前页面的此会话'}</span><span class="composer-keys">Enter 发送 · Shift+Enter 换行</span></div>
      </div>`;
  }

  function renderWorkspace(project, session) {
    const stage = SESSION_STAGES[session.stage] || SESSION_STAGES.discovery;
    return `
      <section class="dsh-workspace" aria-label="DSH 项目工作区">
        ${renderDshSidebar(project, session)}
        <section class="dsh-canvas">
          <header class="dsh-head">
            <div class="dsh-head-title">
              <span class="dsh-head-icon">${icon(stage.glyph, 18)}</span>
              <div><h1 id="workspace-title" tabindex="-1">${esc(session.title)}</h1><span class="dsh-head-sub"><span class="dsh-head-tag tone-${stage.tone}">${stage.label}</span>${project.name}</span></div>
            </div>
            <button type="button" class="btn quiet small dsh-context-btn" data-action="open-context">${icon('folder', 15)}上下文与产物</button>
          </header>
          <div class="dsh-thread-scroll" id="thread-scroll" tabindex="0" aria-label="会话内容">
            <div class="dsh-thread" id="thread">
              ${session.messages.map(renderMessage).join('')}
            </div>
          </div>
          ${renderComposer(project, session)}
        </section>
        <aside class="dsh-context" aria-label="项目上下文">${renderContextContent(project)}</aside>
      </section>`;
  }

  function getAgentSession(app) {
    if (!app.agent) app.agent = createDefaultAgentConfig(app);
    if (!state.agentSessions[app.id]) {
      state.agentSessions[app.id] = { messages: [{ role: 'assistant', text: app.agent.greeting }], draft: null };
    }
    return state.agentSessions[app.id];
  }
  function renderAgentEntry(app) {
    const agent = app.agent || createDefaultAgentConfig(app);
    return `
      <section class="panel agent-entry-panel">
        <div class="agent-entry-head"><span class="agent-entry-icon">${icon('spark', 18)}</span><div><span class="group-label">应用内 Agent</span><h3>${esc(agent.name)}</h3></div><span class="chip neutral">独立配置</span></div>
        <p class="agent-entry-copy">${esc(agent.greeting)}</p>
        <div class="agent-entry-foot"><span>${icon('lock', 12)}写入前由本人确认 · 按当前角色范围工作</span><button type="button" class="btn secondary small" id="btn-open-agent-${app.id}" data-action="open-agent" data-app-id="${app.id}">${icon('chat', 14)}向应用 Agent 提问</button></div>
      </section>`;
  }
  function buildAgentReply(app, question) {
    const cfg = app.agent;
    const caps = cfg.capabilities || {};
    const q = String(question || '').trim();
    const canDraft = Boolean(caps.draft) && cfg.writePolicy !== 'readonly';
    if (/转人工|人工客服|人工协助|管理员协助/.test(q)) {
      return caps.handoff ? { text: `已整理你的问题「${q.slice(0, 60)}」及当前应用 ${app.version} 的上下文，可以交由应用管理员继续协助。离线原型不会真实发送工单或通知。` } : { text: '该应用的 Agent 配置已关闭转人工协助，请前往运行管理查看已授权成员。' };
    }
    if (/待办|多少|哪些|列表|概览|进度/.test(q)) {
      if (!caps.readSummary) return { text: '该应用已关闭 Agent 的业务摘要能力，无法读取待办或运行摘要。' };
      const rt = runtimeState(app);
      const records = [...(rt.demoRecords || []), ...app.queue];
      return { text: `当前版本 ${app.version} 展示了 ${records.length} 条待办理示例记录：${records.slice(0, 3).map(item => `「${item.title}」（${item.badge}）`).join('、')}。这是按当前用户可见范围整理的只读摘要；真实系统还需校验登录身份和角色。` };
    }
    if (/版本|能力|功能|范围|包含/.test(q)) {
      if (!caps.readSummary) return { text: '该应用已关闭 Agent 的业务摘要能力，无法读取版本或能力说明。' };
      return { text: `当前生效版本是 ${app.version}（${APP_STATUS[app.status].label}），包含 ${app.modules.join('、')}。新页面、规则或版本由项目建设工作区生成，不能在应用运行态直接修改。` };
    }
    if (/角色|权限|只读|谁能|可见|范围/.test(q)) {
      return { text: `本版本涉及这些角色：${app.roles.map(role => `${role.name}（${role.access}）`).join('、')}。我仅按当前用户的可见范围答复；任何提交都要校验角色，不能由我绕过权限。` };
    }
    if (/知识|规定|制度|怎么填|如何填|规范/.test(q)) {
      return caps.readKnowledge ? { text: `已按「${app.name}」${app.version} 的应用配置检查了与「${q.slice(0, 48)}」相关的说明。当前是离线原型，不会检索真实知识库或企业文档；发布后可由应用内知识能力提供依据。` } : { text: '该应用已关闭 Agent 的知识检索能力，无法查询应用知识。' };
    }
    if (/帮我|登记|新建|提交|办理|填写|草稿|创建|上报/.test(q)) {
      if (!canDraft) return { text: '该应用的 Agent 配置为只读或已关闭草稿能力，我不能生成办理草稿。你仍可在业务工作台按现有角色手动办理。' };
      return {
        text: `我可以先把你的要求整理为一条办理草稿，不会直接写入。请核对后点击“确认提交”才会生成本地演示回执；取消则不保留。`,
        draft: {
          id: `agent-draft-${Date.now()}`, title: `${app.actionLabel} · 待确认草稿`,
          lines: [`办理意图：${q.slice(0, 100)}`, `适用版本：${app.version}（${APP_STATUS[app.status].label}）`, `范围提示：按当前用户岗位与生效角色校验，草稿本身不写入业务事实。`]
        }
      };
    }
    return { text: `已收到「${q.slice(0, 80)}」。我是「${app.name}」独立配置的应用内 Agent（${cfg.model}，离线占位）。你可以问我当前待办、版本能力或角色边界，也可以让我整理一条需要本人确认的办理草稿。` };
  }
  function renderAgentDrawer(app) {
    const cfg = app.agent;
    const session = getAgentSession(app);
    const enabled = runtimeState(app).publicEnabled;
    return `
      <div class="agent-overlay">
        <button type="button" class="agent-scrim" data-action="close-agent" aria-label="关闭应用 Agent" tabindex="-1"></button>
        <aside class="agent-drawer" id="agent-panel" role="dialog" aria-modal="true" aria-label="应用内 Agent：${esc(cfg.name)}">
          <header class="agent-drawer-head">
            <span class="agent-entry-icon">${icon('spark', 18)}</span>
            <div><span class="agent-eyebrow">应用内 Agent · 仅当前应用</span><h2>${esc(cfg.name)}</h2></div>
            <button type="button" class="icon-btn" data-action="close-agent" aria-label="关闭应用 Agent">${icon('close', 18)}</button>
          </header>
          <div class="agent-context-bar">${icon('shield', 13)}<span>${esc(app.name)} · ${esc(app.version)} · 角色范围内答复 · 配置修订 r${cfg.revision || 1}</span></div>
          <div class="agent-thread-scroll" id="agent-thread-scroll" tabindex="0" aria-label="与${esc(cfg.name)}的会话">
            <div class="agent-thread">
              ${session.messages.map((message) => `<div class="agent-msg ${message.role}"><span class="agent-msg-role">${message.role === 'user' ? '你' : esc(cfg.name)}</span><div class="agent-msg-bubble">${esc(message.text)}</div></div>`).join('')}
              ${session.draft ? `<section class="agent-draft" aria-label="待确认办理草稿"><div class="agent-draft-head"><span>${icon('file', 15)}</span><div><strong>${esc(session.draft.title)}</strong><small>草稿 · 尚未提交</small></div></div><ul>${session.draft.lines.map(line => `<li>${esc(line)}</li>`).join('')}</ul><div class="agent-draft-actions"><button type="button" class="btn quiet small" data-action="cancel-agent-draft">取消草稿</button><button type="button" class="btn primary small" data-action="confirm-agent-draft" ${enabled ? '' : 'disabled'}>${icon('check', 14)}确认提交</button></div></section>` : ''}
            </div>
          </div>
          <footer class="agent-drawer-foot">
            ${enabled ? '' : `<div class="agent-paused-note">${icon('pause', 14)}对外服务已暂停，恢复后才能继续办理。</div>`}
            <div class="agent-quick" aria-label="快捷提问">
              <button type="button" data-action="agent-quick" data-message="今天有哪些待办？" ${enabled ? '' : 'disabled'}>今天有哪些待办？</button>
              <button type="button" data-action="agent-quick" data-message="这个版本有哪些能力？" ${enabled ? '' : 'disabled'}>这个版本有哪些能力？</button>
              <button type="button" data-action="agent-quick" data-message="帮我登记一条事项" ${enabled ? '' : 'disabled'}>帮我整理办理草稿</button>
            </div>
            <div class="agent-composer ${state.agentInputError ? 'has-error' : ''}">
              <textarea id="agent-input" data-input="agent-draft" rows="2" maxlength="400" placeholder="向应用 Agent 提问或说明要办理的事项…" aria-label="向应用 Agent 提问" ${enabled ? '' : 'disabled'}>${esc(state.agentDraft || '')}</textarea>
              <button type="button" class="send-btn" data-action="send-agent" aria-label="发送给应用 Agent" ${enabled ? '' : 'disabled'}>${icon('send', 18)}</button>
            </div>
            <div class="agent-drawer-hint"><span role="${state.agentInputError ? 'alert' : ''}" class="${state.agentInputError ? 'composer-error' : ''}">${state.agentInputError ? esc(state.agentInputError) : '离线演示 · 不调用真实模型；办理提交须本人确认'}</span></div>
          </footer>
        </aside>
      </div>`;
  }
  function sendAgentMessage(rawText) {
    const app = getApp(state.runtimeAppId);
    const session = getAgentSession(app);
    const value = String(rawText !== undefined ? rawText : state.agentDraft || '').trim();
    if (!runtimeState(app).publicEnabled) { state.agentInputError = '对外服务已暂停，请先恢复服务后再继续办理。'; renderPreservingFocus(); return; }
    if (!value) { state.agentInputError = '请先输入问题或办理要求。'; renderPreservingFocus(); return; }
    state.agentInputError = '';
    state.agentDraft = '';
    session.messages.push({ role: 'user', text: value });
    const reply = buildAgentReply(app, value);
    session.messages.push({ role: 'assistant', text: reply.text });
    if (reply.draft) session.draft = reply.draft;
    render();
    const scroller = document.getElementById('agent-thread-scroll');
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
    const input = document.getElementById('agent-input');
    if (input) input.focus({ preventScroll: true });
  }
  function confirmAgentDraft(app) {
    const rt = runtimeState(app);
    const session = getAgentSession(app);
    if (!session.draft) return;
    if (!rt.publicEnabled) { showToast('对外服务已暂停，不能确认提交'); return; }
    const draft = session.draft;
    const receipt = `D-${Date.now().toString(16).slice(-4).toUpperCase()}`;
    session.draft = null;
    session.messages.push({ role: 'assistant', text: `已按你的确认提交这条草稿，生成演示回执 ${receipt}。记录仅保留在当前页面，不写入真实业务库；如需撤销或更正，请在业务工作台按角色规则办理。` });
    if (!rt.demoRecords) rt.demoRecords = [];
    rt.demoRecords.unshift({ title: `${app.actionLabel} · Agent 草稿`, meta: `应用内 Agent 整理 · 刚刚由本人确认 · 回执 ${receipt}`, badge: '已提交', tone: 'green' });
    rt.audit.unshift({ time: '刚刚', actor: '本地预览用户', kind: 'business', action: `${app.agent.name} 草稿经本人确认提交`, target: app.name, result: `已生成演示回执 ${receipt}`, tone: 'green' });
    render();
    showToast(`演示回执 ${receipt} 已生成，仅保留在当前页面`);
    const scroller = document.getElementById('agent-thread-scroll');
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
    focusElement('#agent-input');
  }
  function agentConfigFormFor(app) {
    const cfg = app.agent;
    return `
      <div class="admin-section-head"><div><span class="section-kicker">APPLICATION AGENT</span><h2>应用 Agent</h2><p>这里配置的是当前应用内独立运行的应用 Agent，不是项目建设工作区里的 DSH Agent。它只能按当前生效版本和用户角色边界答复，不能绕过业务工作台直接写入。</p></div><span class="runtime-state-chip online"><span class="dot" aria-hidden="true"></span>配置修订 r${cfg.revision || 1}</span></div>
      <form id="agent-config-form" class="agent-config-form" novalidate>
        <section class="panel agent-config-panel">
          <div class="config-section-title"><span>身份与模型</span><small>只作用于「${esc(app.name)}」</small></div>
          <div class="form-row">
            <label class="field"><span class="field-label">Agent 名称 <em>必填</em></span><input id="agent-name" name="name" type="text" maxlength="30" value="${esc(cfg.name)}" aria-describedby="agent-config-error"></label>
            <label class="field"><span class="field-label">回答模型 <small>本地占位</small></span><select id="agent-model" name="model">${['deepseek-flash', 'deepseek-pro', 'qwen-plus'].map(model => `<option value="${model}" ${cfg.model === model ? 'selected' : ''}>${model}</option>`).join('')}</select></label>
          </div>
          <label class="field"><span class="field-label">开场问候 <em>必填</em></span><textarea id="agent-greeting" name="greeting" rows="2" maxlength="240">${esc(cfg.greeting)}</textarea></label>
          <label class="field"><span class="field-label">系统提示词 <em>必填</em></span><textarea id="agent-prompt" name="systemPrompt" rows="4" maxlength="800">${esc(cfg.systemPrompt)}</textarea></label>
        </section>
        <section class="panel agent-config-panel">
          <div class="config-section-title"><span>能力与写入边界</span><small>仅当前应用生效</small></div>
          <div class="capability-check-grid">
            ${[['readSummary', '读取业务摘要', '按当前用户范围查看待办与版本能力'], ['draft', '整理办理草稿', '只生成草稿，本人确认后才形成演示回执'], ['readKnowledge', '检索应用知识', '离线展示知识问答边界'], ['handoff', '转人工协助', '离线展示上下文转交说明']].map(([key, label, hint]) => `<label class="capability-check"><input type="checkbox" name="capability" value="${key}" ${cfg.capabilities[key] ? 'checked' : ''}><span><strong>${label}</strong><small>${hint}</small></span></label>`).join('')}
          </div>
          <label class="field config-policy"><span class="field-label">写入策略</span><select id="agent-policy" name="writePolicy"><option value="confirm" ${cfg.writePolicy === 'confirm' ? 'selected' : ''}>写入前必须由本人确认（草稿可用）</option><option value="readonly" ${cfg.writePolicy === 'readonly' ? 'selected' : ''}>只读，不生成办理草稿</option></select></label>
          <p class="field-error" id="agent-config-error" role="alert" hidden></p>
          <div class="agent-config-actions"><span class="action-hint">${icon('lock', 12)}保存后生成本地配置修订并立即在当前应用生效；不会修改项目源码或真实模型。</span><button type="submit" class="btn primary" id="btn-save-agent-config">${icon('check', 15)}保存配置并发布修订</button></div>
        </section>
      </form>
      <p class="admin-note">${icon('shield', 15)}<span>上次配置：${esc(cfg.updatedAt)} · 应用内 Agent 与建设 Agent 的会话、提示词、工具权限和记忆相互隔离。</span></p>`;
  }
  function renderAdminAgent(app) { return agentConfigFormFor(app); }

  function renderRuntimeTopbar(app) {
    const enabled = runtimeState(app).publicEnabled;
    const envLabel = app.status === 'pilot' ? '试运行' : '生产';
    return `
      <header class="runtime-bar">
        <div class="runtime-left">
          <button type="button" class="btn quiet small runtime-back" id="btn-exit-runtime" data-action="exit-runtime">${icon('back', 16)}<span>返回应用中心</span></button>
          <span class="runtime-divider" aria-hidden="true"></span>
          <span class="runtime-app-id"><span class="entity-icon sm tone-${app.tone}">${icon(app.glyph, 17)}</span><strong>${esc(app.name)}</strong></span>
        </div>
        <div class="runtime-modes" role="group" aria-label="应用内视图">
          <button type="button" class="mode-tab ${state.runtimeMode === 'business' ? 'active' : ''}" id="mode-business" data-action="switch-mode" data-mode="business" aria-pressed="${String(state.runtimeMode === 'business')}">${icon('apps', 15)}业务工作台</button>
          <button type="button" class="mode-tab ${state.runtimeMode === 'admin' ? 'active' : ''}" id="mode-admin" data-action="switch-mode" data-mode="admin" aria-pressed="${String(state.runtimeMode === 'admin')}">${icon('sliders', 15)}运行管理</button>
        </div>
        <div class="runtime-right"><span class="runtime-env">${envLabel}</span><span class="chip ${enabled ? 'success' : 'warn'}"><span class="dot" aria-hidden="true"></span>${enabled ? '服务运行中' : '服务已暂停'}</span></div>
      </header>`;
  }

  function renderBusiness(app) {
    const runtime = runtimeState(app);
    const enabled = runtime.publicEnabled;
    const status = APP_STATUS[app.status];
    const queue = [...(runtime.demoRecords || []), ...app.queue];
    return `
      <div class="runtime-page business-page">
        <section class="runtime-hero">
          <div class="runtime-hero-main"><span class="entity-icon xl tone-${app.tone}">${icon(app.glyph, 31)}</span><div><div class="hero-meta">${chip(app.status === 'published' ? 'green' : 'blue', status.label)}<span>${esc(app.category)} · ${esc(app.version)}</span><span>${esc(app.owner)}</span></div><h1>${esc(app.name)}</h1><p>${esc(app.description)}</p></div></div>
          <button type="button" class="btn primary" data-action="demo-business-action" data-label="${esc(app.actionLabel)}" ${enabled ? '' : 'disabled'}>${icon('plus', 16)}${esc(app.actionLabel)}</button>
        </section>
        ${enabled ? '' : `<div class="service-paused-banner" role="status">${icon('pause', 19)}<div><strong>对外服务已暂停</strong><span>当前仅展示暂停前的演示数据，新的业务提交已停用。</span></div><button type="button" class="btn secondary small" data-action="switch-mode" data-mode="admin">前往运行管理</button></div>`}
        <div class="demo-strip">${icon('shield', 16)}<span>离线演示：以下指标、队列和操作不会读取或写入真实业务数据。</span><button type="button" class="strip-link" data-action="switch-mode" data-mode="admin">查看运行状态 ${icon('arrow', 14)}</button></div>
        <div class="metric-grid">${app.metrics.map((metric) => `<div class="metric-card"><span class="metric-label">${esc(metric.label)}</span><strong class="metric-value">${esc(metric.value)}</strong><span class="metric-note">${esc(metric.note)}</span></div>`).join('')}</div>
        <div class="runtime-grid">
          <section class="panel queue-panel">
            <header class="panel-head"><div><h2>${esc(app.queueTitle)}</h2><p>最近更新的示例办理事项</p></div><span class="example-chip">示例数据</span></header>
            <div class="queue-list">${queue.map((item) => `<div class="queue-row"><span class="queue-dot tone-${item.tone}" aria-hidden="true"></span><div class="queue-copy"><strong>${esc(item.title)}</strong><span>${esc(item.meta)}</span></div>${chip(item.tone, item.badge)}</div>`).join('')}</div>
            <footer class="panel-foot">这里只展示运行态业务前台；页面、角色、流程与模型在对应的项目工作区及运行管理中配置。</footer>
          </section>
          <div class="business-side-stack">
          <aside class="panel capability-panel">
            <header class="panel-head"><div><h2>运行能力</h2><p>当前交付版本生效的业务范围</p></div></header>
            <div class="capability-group"><span class="group-label">业务能力</span><div class="tag-wrap">${app.modules.map((name) => `<span class="cap-tag">${icon('check', 12)}${esc(name)}</span>`).join('')}</div></div>
            <div class="capability-group"><span class="group-label">参与角色</span><div class="role-tags">${app.roles.map((role) => `<span class="role-tag">${icon('user', 13)}<strong>${esc(role.name)}</strong><span>${esc(role.access)}</span></span>`).join('')}</div></div>
            <div class="capability-note">${icon('lock', 14)}<span>这里只读展示生效中的能力与角色；角色定义、页面与版本变更在 DSH 项目工作区完成。</span></div>
          </aside>
          ${renderAgentEntry(app)}
          </div>
        </div>
      </div>`;
  }

  function renderAdminOverview(app, enabled) {
    return `
      <div class="admin-section-head"><div><span class="section-kicker">可用性</span><h2>服务与运行概览</h2><p>观察当前交付版本是否可访问、运行是否健康。需要调整页面、规则或生成新版本时，请回到项目工作区。</p></div><span class="runtime-state-chip ${enabled ? 'online' : 'paused'}"><span class="dot" aria-hidden="true"></span>${enabled ? '对外服务中' : '对外服务已暂停'}</span></div>
      ${enabled ? '' : `<div class="service-paused-banner compact" role="status">${icon('pause', 18)}<div><strong>对外服务已暂停</strong><span>业务工作台当前只展示历史数据；恢复后入口重新可用。</span></div></div>`}
      <div class="stat-grid">
        <div class="stat-card"><span class="stat-label">当前可用性</span><strong class="stat-value">${enabled ? '服务中' : '已暂停'}</strong><span class="stat-note">${enabled ? '连续正常运行 3 天 12 小时' : '等待管理员恢复对外服务'}</span></div>
        <div class="stat-card"><span class="stat-label">今日请求</span><strong class="stat-value">${esc(app.runtime.requests)}</strong><span class="stat-note">较昨日同时段 +8.4%</span></div>
        <div class="stat-card"><span class="stat-label">请求成功率</span><strong class="stat-value">${esc(app.runtime.successRate)}</strong><span class="stat-note">累计可用率 ${esc(app.runtime.uptime)}</span></div>
        <div class="stat-card"><span class="stat-label">P95 响应</span><strong class="stat-value">${esc(app.runtime.latency)}</strong><span class="stat-note">最近一次健康检查：通过</span></div>
      </div>
      <div class="overview-grid">
        <section class="panel service-panel">
          <header class="panel-head"><div><h2>对外服务</h2><p>当前版本的运行入口与可用性控制</p></div></header>
          <div class="service-state-row"><span class="service-state-icon ${enabled ? '' : 'paused'}">${icon(enabled ? 'activity' : 'pause', 19)}</span><div><strong>${enabled ? '服务运行正常' : '已暂停对外服务'}</strong><span>${enabled ? esc(app.runtime.notice) : '恢复后业务工作台可继续使用；本原型只切换本地演示状态。'}</span></div></div>
          <dl class="decision-facts runtime-facts"><div><dt>运行地址</dt><dd class="mono">${esc(app.runtime.address)}</dd></div><div><dt>运行环境</dt><dd>${esc(app.runtime.environment)} · ${esc(app.runtime.region)}</dd></div><div><dt>当前版本</dt><dd>${esc(app.version)} · ${esc(app.runtime.deployedAt)} 发布</dd></div></dl>
          <div class="service-actions"><button type="button" class="btn ${enabled ? 'secondary' : 'primary'}" id="btn-service-toggle" data-action="request-toggle-service" data-app-id="${app.id}">${icon(enabled ? 'pause' : 'play', 15)}${enabled ? '暂停对外服务' : '恢复对外服务'}</button><span class="action-hint">真实系统中该操作需要管理员确认并写入审计。</span></div>
        </section>
        <section class="panel health-panel">
          <header class="panel-head"><div><h2>运行健康</h2><p>平台侧的只读观察</p></div></header>
          <div class="health-list">
            <div class="health-row"><span class="health-mark ${enabled ? 'ok' : 'hold'}">${icon(enabled ? 'check' : 'pause', 14)}</span><div><strong>业务入口</strong><small>${enabled ? '可接受已授权用户访问' : '已由管理员暂停'}</small></div><span class="health-val">${enabled ? '正常' : '暂停'}</span></div>
            <div class="health-row"><span class="health-mark ok">${icon('check', 14)}</span><div><strong>数据读取</strong><small>最近同步延迟 ${esc(app.runtime.syncLag)}</small></div><span class="health-val">正常</span></div>
            <div class="health-row"><span class="health-mark ok">${icon('check', 14)}</span><div><strong>回执写入</strong><small>存储占用 ${esc(app.runtime.storage)}</small></div><span class="health-val">正常</span></div>
            <div class="health-row"><span class="health-mark ok">${icon('check', 14)}</span><div><strong>最近备份</strong><small>${esc(app.runtime.backup)}</small></div><span class="health-val">正常</span></div>
          </div>
        </section>
      </div>`;
  }

  function renderAdminMembers(app, enabled) {
    return `
      <div class="admin-section-head"><div><span class="section-kicker">访问与授权</span><h2>已授权成员</h2><p>这里只展示当前生效的运行态访问名单。角色如何定义、能做什么，属于项目建设产物，不在运行管理里修改。</p></div><span class="runtime-state-chip ${enabled ? 'online' : 'paused'}"><span class="dot" aria-hidden="true"></span>${enabled ? '名单生效中' : '服务暂停 · 名单保留'}</span></div>
      <section class="panel table-panel">
        <div class="table-head access-table"><span>授权对象</span><span>生效角色</span><span>成员数</span><span>可访问范围</span><span>最近活跃</span></div>
        ${app.runtime.access.map((member) => `<div class="table-row access-table"><span class="member-main"><span class="member-avatar">${icon('user', 14)}</span><strong>${esc(member.team)}</strong></span><span><span class="chip neutral">${esc(member.role)}</span></span><span class="member-count">${member.count} 人</span><span>${esc(member.scope)}</span><span class="member-last">${esc(member.last)}</span></div>`).join('')}
      </section>
      <p class="admin-note">${icon('shield', 15)}<span>当前名单、人数与活跃时间为离线示例。真实授权变更由正式配置管理与审计，本次原型不会修改真实成员或权限。</span></p>`;
  }

  function renderAdminData(app) {
    return `
      <div class="admin-section-head"><div><span class="section-kicker">运行数据</span><h2>数据规模与更新</h2><p>只读查看当前运行版本承载的业务数据体量与最近写入；这里不编辑数据结构、质量规则或清洗逻辑。</p></div></div>
      <div class="data-stat-grid">
        <div class="stat-card"><span class="stat-label">存储占用</span><strong class="stat-value">${esc(app.runtime.storage)}</strong><span class="stat-note">仅运行数据，不含建设源码与产物</span></div>
        <div class="stat-card"><span class="stat-label">最近同步延迟</span><strong class="stat-value">${esc(app.runtime.syncLag)}</strong><span class="stat-note">最近一次同步正常</span></div>
        <div class="stat-card"><span class="stat-label">最近备份</span><strong class="stat-value">已完成</strong><span class="stat-note">${esc(app.runtime.backup)}</span></div>
      </div>
      <section class="panel table-panel data-panel">
        <div class="table-head data-table"><span>运行数据域</span><span>当前记录</span><span>近期变化</span><span>最近写入</span><span>状态</span></div>
        ${app.runtime.data.map((row) => `<div class="table-row data-table"><span class="data-domain"><span class="data-glyph">${icon('data', 15)}</span><strong>${esc(row.label)}</strong></span><span class="data-records">${esc(row.records)}</span><span>${esc(row.trend)}</span><span>${esc(row.updated)}</span><span><span class="chip success">${esc(row.state)}</span></span></div>`).join('')}
      </section>
      <p class="admin-note">${icon('shield', 15)}<span>以上为离线演示数据，不代表真实数据库或租户事实。数据源、连接和质量的变更都在工作区及数据中心完成。</span></p>`;
  }

  function renderAdminAudit(app) {
    const source = runtimeState(app).audit;
    const entries = source.filter((entry) => state.auditFilter === 'all' || entry.kind === state.auditFilter);
    return `
      <div class="admin-section-head"><div><span class="section-kicker">审计记录</span><h2>运行期审计</h2><p>记录提交、复核、访问检查与服务控制等运行期事件；方案讨论、源码变更和构建日志留在 DSH 项目工作区。</p></div></div>
      <div class="audit-toolbar"><div class="filter-tabs subtle" role="group" aria-label="按审计类型筛选">
        ${Object.entries(AUDIT_KINDS).map(([key, kind]) => `<button type="button" class="filter-tab ${state.auditFilter === key ? 'active' : ''}" id="audit-filter-${key}" data-action="audit-filter" data-filter="${key}" aria-pressed="${String(state.auditFilter === key)}">${kind.label}</button>`).join('')}
      </div><span class="audit-count" aria-live="polite">${entries.length} 条记录</span></div>
      <section class="panel audit-panel">
        ${entries.length
          ? `<ol class="audit-list">${entries.map((entry) => `<li class="audit-item"><time class="audit-time">${esc(entry.time)}</time><span class="audit-dot tone-${entry.tone}" aria-hidden="true"></span><div class="audit-main"><strong>${esc(entry.action)}</strong><span>${esc(entry.actor)} · ${esc(entry.target)}</span></div><span class="audit-kind">${AUDIT_KINDS[entry.kind].label}</span><span class="audit-result tone-${entry.tone}">${esc(entry.result)}</span></li>`).join('')}</ol>`
          : `<div class="empty-state compact-empty">${icon('history', 26)}<h3>该类型下暂无审计记录</h3><p>切换其他审计类型查看运行期事件。</p></div>`}
      </section>
      <p class="admin-note">${icon('shield', 15)}<span>审计记录为离线示例；在本页暂停或恢复服务，会追加一条「本地预览管理员」的管理操作记录。</span></p>`;
  }

  function renderAdmin(app) {
    const enabled = runtimeState(app).publicEnabled;
    const section = ['overview', 'members', 'agent', 'data', 'audit'].includes(state.adminSection) ? state.adminSection : 'overview';
    let content = '';
    if (section === 'overview') content = renderAdminOverview(app, enabled);
    if (section === 'members') content = renderAdminMembers(app, enabled);
    if (section === 'agent') content = renderAdminAgent(app);
    if (section === 'data') content = renderAdminData(app);
    if (section === 'audit') content = renderAdminAudit(app);
    return `
      <div class="runtime-page admin-page">
        <section class="admin-intro">
          <div><span class="section-kicker">RUNTIME MANAGEMENT</span><h1>运行管理</h1><p>只管理已交付版本的运行状态。页面、角色、流程与版本构建交给绑定的 DSH 工作区；应用内 Agent 是另一类运行时能力，配置在此独立维护。</p></div>
          <button type="button" class="btn secondary" id="btn-runtime-dsh" data-action="open-project-from-app" data-app-id="${app.id}">${icon('branch', 15)}在 DSH 中迭代</button>
        </section>
        <div class="admin-layout">
          <aside class="admin-nav" aria-label="运行管理分区">
            ${ADMIN_SECTIONS.map((item) => `<button type="button" class="admin-tab ${section === item.key ? 'active' : ''}" id="admin-tab-${item.key}" data-action="admin-section" data-section="${item.key}" aria-pressed="${String(section === item.key)}">${icon(item.glyph, 17)}<span>${item.label}</span>${section === item.key ? '<span class="admin-tab-dot" aria-hidden="true"></span>' : ''}</button>`).join('')}
            <div class="admin-version"><span>当前运行版本</span><strong>${esc(app.version)}</strong><small>${esc(app.runtime.deployedAt)} 发布</small></div>
          </aside>
          <section class="admin-content" aria-label="运行管理内容">${content}</section>
        </div>
      </div>`;
  }

  function renderRuntimeScreen() {
    const app = getApp(state.runtimeAppId);
    return `
      <div class="proto-stage proto-stage-runtime">
        <section class="proto-window app-window" aria-label="${esc(app.name)} 运行应用">
          <div class="runtime-screen" data-runtime-app="${app.id}">${renderRuntimeTopbar(app)}<main class="runtime-scroll" id="runtime-main">${state.runtimeMode === 'admin' ? renderAdmin(app) : renderBusiness(app)}</main>${state.agentPanel ? renderAgentDrawer(app) : ''}</div>
        </section>
        <p class="proto-stage-caption">MetaOntoOS · 应用中心 <span>运行态只承载已交付版本；页面、规则与流程回到 DSH 项目中迭代</span></p>
      </div>`;
  }

  function renderCandidatePreview(project, candidate) {
    const spec = candidate.appSpec;
    const meta = DOMAINS.find(item => item.name === project.domain) || DOMAINS[DOMAINS.length - 1];
    const records = [...(candidate.preview.records || []), ...candidate.preview.queue];
    return `
      <div class="runtime-screen preview-screen" data-preview-project="${esc(project.id)}" data-preview-version="${esc(candidate.version)}">
        <header class="runtime-bar preview-bar">
          <div class="runtime-left">
            <button type="button" class="btn quiet small runtime-back" id="btn-exit-preview" data-action="exit-preview">${icon('back', 16)}<span>返回项目验收</span></button>
            <span class="runtime-divider" aria-hidden="true"></span>
            <span class="runtime-app-id"><span class="entity-icon sm tone-${meta.tone}">${icon(meta.glyph, 17)}</span><strong>${esc(spec.name)}</strong><span class="preview-version">${esc(candidate.version)} 候选</span></span>
          </div>
          <div class="preview-bar-center"><span class="chip warn"><span class="dot" aria-hidden="true"></span>候选验收 · 尚未进入应用中心</span></div>
          <div class="runtime-right"><button type="button" class="btn quiet small" data-action="exit-preview">返回项目列表</button><button type="button" class="btn primary small" id="btn-confirm-publish" data-action="request-publish" data-project-id="${esc(project.id)}" data-version="${esc(candidate.version)}" ${candidate.published ? 'disabled' : ''}>${icon('rocket', 14)}${candidate.published ? '已发布到应用中心' : '确认发布到应用中心'}</button></div>
        </header>
        <main class="runtime-scroll" id="preview-main">
          <div class="runtime-page business-page candidate-preview-page">
            <section class="runtime-hero">
              <div class="runtime-hero-main"><span class="entity-icon xl tone-${meta.tone}">${icon(meta.glyph, 31)}</span><div><div class="hero-meta"><span class="chip blue">候选 ${esc(candidate.version)}</span><span>${esc(project.domain)} · 快速原型</span><span>${esc(project.name)}</span></div><h1>${esc(spec.name)}</h1><p>${esc(spec.description)}</p></div></div>
              <button type="button" class="btn primary" id="btn-preview-business-action" data-action="preview-business-action" data-label="${esc(spec.actionLabel)}">${icon('plus', 16)}${esc(spec.actionLabel)}</button>
            </section>
            <div class="candidate-note" role="status">${icon('rocket', 18)}<div><strong>这是候选 ${esc(candidate.version)}，尚未进入应用中心。</strong><span>本轮变更：${esc(candidate.changes.join('；'))}。候选验收只在当前受控窗口内进行；只有你的发布确认，才会生成可对外试运行的版本；需继续修改时，请到绑定的 DSH 工作区协商。</span></div></div>
            <div class="metric-grid">${candidate.preview.metrics.map((metric) => `<div class="metric-card"><span class="metric-label">${esc(metric.label)}</span><strong class="metric-value">${esc(metric.value)}</strong><span class="metric-note">${esc(metric.note)}</span></div>`).join('')}</div>
            <div class="runtime-grid">
              <section class="panel queue-panel">
                <header class="panel-head"><div><h2>${esc(spec.queueTitle)}</h2><p>候选版本生成的业务首页与示例待办</p></div><span class="example-chip">${esc(candidate.version)} · 候选原型</span></header>
                <div class="queue-list">${records.map((item) => `<div class="queue-row"><span class="queue-dot tone-${item.tone}" aria-hidden="true"></span><div class="queue-copy"><strong>${esc(item.title)}</strong><span>${esc(item.meta)}</span></div>${chip(item.tone, item.badge)}</div>`).join('')}</div>
                <footer class="panel-foot">这里只演示当前候选的业务前台。候选仅项目内可见，不读取或写入真实业务数据。</footer>
              </section>
              <div class="business-side-stack">
                <aside class="panel capability-panel">
                  <header class="panel-head"><div><h2>本版运行能力</h2><p>由快速原型方案生成的受控范围</p></div></header>
                  <div class="capability-group"><span class="group-label">业务能力</span><div class="tag-wrap">${spec.modules.map((name) => `<span class="cap-tag">${icon('check', 12)}${esc(name)}</span>`).join('')}</div></div>
                  <div class="capability-group"><span class="group-label">参与角色</span><div class="role-tags">${spec.roles.map((role) => `<span class="role-tag">${icon('user', 13)}<strong>${esc(role.name)}</strong><span>${esc(role.access)}</span></span>`).join('')}</div></div>
                  <div class="capability-note">${icon('lock', 14)}<span>角色与办理范围是候选规格的一部分；若需调整，请在绑定的 DSH 工作区反馈，再验收下一版候选。</span></div>
                </aside>
                <section class="panel agent-entry-panel candidate-agent-panel">
                  <div class="agent-entry-head"><span class="agent-entry-icon">${icon('spark', 18)}</span><div><span class="group-label">应用内 Agent · 已内置</span><h3>${esc(spec.agent.name)}</h3></div><span class="chip neutral">发布后启用</span></div>
                  <p class="agent-entry-copy">${esc(spec.agent.greeting)}</p>
                  <p class="candidate-agent-meta">${icon('sliders', 13)}模型占位：${esc(spec.agent.model)} · 写入策略：本人确认 · 发布后可在“运行管理 → 应用 Agent”独立配置。</p>
                </section>
              </div>
            </div>
          </div>
        </main>
      </div>`;
  }

  function render() {
    let body = '';
    if (state.route === 'runtime') {
      appEl.innerHTML = renderRuntimeScreen();
      document.title = `${getApp(state.runtimeAppId).name} · 运行应用`;
      return;
    }
    if (state.route === 'preview') {
      const project = state.preview ? state.projects.find(item => item.id === state.preview.projectId) : null;
      const candidate = project && project.candidates ? project.candidates.find(item => item.version === state.preview.version) : null;
      if (project && candidate) {
        appEl.innerHTML = `<div class="proto-stage proto-stage-runtime"><section class="proto-window app-window preview-window" aria-label="${esc(candidate.appSpec.name)} 候选验收">${renderCandidatePreview(project, candidate)}</section><p class="proto-stage-caption">MetaOntoOS · FDE 工作台 <span>候选验收不进入应用中心；继续修改请到绑定的 DSH 工作区</span></p></div>`;
        document.title = `${candidate.appSpec.name} · 候选 ${candidate.version} 验收`;
        return;
      }
      state.route = 'fde';
      state.preview = null;
    }
    if (state.route === 'center') body = renderApplicationCenter();
    else {
      state.route = 'fde';
      body = renderFde();
      document.title = 'FDE 工作台 · MetaOntoOS 应用交付原型';
    }
    appEl.innerHTML = renderProtoShell(body, state.route);
    if (state.route === 'center') document.title = '应用中心 · MetaOntoOS 应用交付原型';
    setupComposer();
  }

  function renderPreservingFocus() {
    const active = document.activeElement;
    const id = active && active.id ? active.id : null;
    let selection = null;
    if (id && typeof active.selectionStart === 'number') selection = [active.selectionStart, active.selectionEnd];
    render();
    if (!id) return;
    const next = document.getElementById(id);
    if (!next) return;
    next.focus({ preventScroll: true });
    if (selection && typeof next.setSelectionRange === 'function') {
      try { next.setSelectionRange(selection[0], selection[1]); } catch (_) { /* non-text input */ }
    }
  }

  function setupComposer() {
    const input = document.getElementById('composer-input');
    if (!input) return;
    input.style.height = 'auto';
    input.style.height = `${Math.min(Math.max(input.scrollHeight, 48), 126)}px`;
  }

  function renderModal() {
    const modal = state.modal;
    if (!modal) return;
    if (modal.type === 'new-project') {
      modalEl.innerHTML = `
        <div class="modal-card">
          <button type="button" class="icon-btn modal-close" data-action="close-modal" aria-label="关闭新建项目窗口">${icon('close', 18)}</button>
          <span class="modal-kicker">NEW PROJECT</span>
          <h2 id="modal-title">新建交付项目</h2>
          <p class="modal-lead">先在管理与交付层建立一个项目，再把它交接给唯一的 DSH 工作区。会话、需求和构建不在此窗口里复制一份。</p>
          <form id="new-project-form" novalidate>
            <label class="field"><span class="field-label">项目名称 <em>必填</em></span><input id="new-project-name" name="name" type="text" maxlength="40" autocomplete="off" placeholder="例如：仓储盘点差异追溯" aria-describedby="project-name-error"></label>
            <p class="field-error" id="project-name-error" role="alert" hidden></p>
            <div class="form-row">
              <label class="field"><span class="field-label">业务领域</span><select id="new-project-domain" name="domain">${DOMAINS.map((domain) => `<option value="${esc(domain.name)}">${esc(domain.name)}</option>`).join('')}</select></label>
              <label class="field"><span class="field-label">目标应用</span><select id="new-project-target" name="target">${DELIVERY_TARGETS.map((name) => `<option value="${esc(name)}">${esc(name)}</option>`).join('')}<option value="__new__">新建一个应用</option></select></label>
            </div>
            <label class="field"><span class="field-label">初始需求 <small>选填</small></span><textarea id="new-project-requirement" name="requirement" rows="3" maxlength="300" placeholder="用一两句话描述想解决的问题，后续可在工作区继续澄清。"></textarea></label>
            <div class="binding-preview"><span class="binding-preview-icon">${icon('branch', 18)}</span><div><strong>创建立项记录，并准备 1 个独立 DSH 工作区</strong><span>每个项目只绑定一个工作区 ID。真实系统由官方 DSH 打开该工作区；未完成 DSH 建设、候选验收与发布确认前，应用不会出现在应用中心。</span></div></div>
            <div class="modal-actions"><button type="button" class="btn quiet" data-action="close-modal">取消</button><button type="submit" class="btn primary">${icon('spark', 15)}创建立项并交接 DSH</button></div>
          </form>
        </div>`;
    } else if (modal.type === 'dsh-handoff') {
      const project = state.projects.find(item => item.id === modal.projectId);
      if (project) {
        const status = PROJECT_STATUS[project.status];
        const brief = handoffBrief(project);
        modalEl.innerHTML = `
          <div class="modal-card dsh-handoff-card">
            <button type="button" class="icon-btn modal-close" data-action="close-modal" aria-label="关闭 DSH 工作区交接窗口">${icon('close', 18)}</button>
            <span class="modal-kicker">DSH WORKSPACE HANDOFF</span>
            <h2 id="modal-title">在 DSH 中打开项目工作区</h2>
            <p class="modal-lead">「${esc(project.name)}」已经绑定唯一的工作区 <span class="mono">${esc(project.workspaceId)}</span>。需求讨论、蓝图、代码、逐轮候选预览与反馈修订都在 DSH 原生工作台完成；MetaOntoOS 不再保存一份平行会话或提供第二个“新会话”。</p>
            <div class="handoff-boundary">
              <span class="handoff-icon">${icon('branch', 19)}</span>
              <div><strong>${esc(project.name)}</strong><span>${esc(project.code)} · ${esc(project.domain)} · 项目与 DSH 工作区 1 : 1</span></div>
              ${chip(status.tone, status.label)}
            </div>
            <div class="handoff-rows">
              <div><span>唯一绑定工作区</span><strong class="mono">${esc(project.workspaceId)}</strong></div>
              <div><span>会话与建设产物</span><strong>由 DSH 原生工作台托管</strong></div>
              <div><span>交付与运行</span><strong>候选回到 FDE 验收；发布后进入应用中心</strong></div>
            </div>
            <div class="handoff-brief-wrap"><div class="handoff-brief-label"><span>交接给建设 Agent 的上下文</span><button type="button" class="copy-link" data-action="copy-dsh-command">${icon('file', 13)}复制交接说明</button></div><pre class="handoff-brief" id="dsh-handoff-brief" tabindex="0" aria-label="交接给 DSH 建设 Agent 的上下文">${esc(brief)}</pre></div>
            <p class="modal-footnote">${icon('shield', 13)}离线原型：此按钮不启动真实 DSH、不调用模型，也不新增会话。正式接入后由宿主打开上述已绑定工作区，建设产物和候选版本写回同一项目。</p>
            <div class="modal-actions"><button type="button" class="btn quiet" data-action="close-modal">返回项目列表</button><button type="button" class="btn primary" id="btn-dsh-open-handoff" data-action="dsh-open-confirm">${icon('external', 15)}在 DSH 中打开工作区</button></div>
          </div>`;
      }
    } else if (modal.type === 'publish-candidate') {
      const project = state.projects.find(item => item.id === modal.projectId);
      const candidate = project && project.candidates ? project.candidates.find(item => item.version === modal.version) : null;
      if (project && candidate) {
        const existing = project.appId ? APPS.find(item => item.id === project.appId) : null;
        const defaultName = existing ? existing.name : candidate.appSpec.name;
        modalEl.innerHTML = `
          <div class="modal-card publish-card" role="document">
            <button type="button" class="icon-btn modal-close" data-action="close-modal" aria-label="关闭发布确认窗口">${icon('close', 18)}</button>
            <span class="modal-kicker">PUBLISH REVIEW</span>
            <h2 id="modal-title">${existing ? '更新应用中心版本？' : '发布到应用中心？'}</h2>
            <p class="modal-lead">将把「${esc(project.name)}」的候选 ${esc(candidate.version)} ${existing ? '作为新的试运行版本更新' : '作为试运行版本发布'}到应用中心。发布后已授权成员可以进入业务前台；工作区里的后续反馈仍不会直接替换线上版本。</p>
            <div class="publish-summary">
              <div><span>发布来源</span><strong>${esc(project.code)} · ${esc(project.workspaceId)}</strong></div>
              <div><span>版本与状态</span><strong>${esc(candidate.version)} 候选 → 应用中心 · 试运行</strong></div>
              <div><span>能力与角色</span><strong>${candidate.appSpec.modules.length} 项能力 · ${candidate.appSpec.roles.length} 类角色</strong></div>
              <div><span>内嵌业务助手</span><strong>${esc(candidate.appSpec.agent.name)} · 发布后可在运行管理独立配置</strong></div>
            </div>
            <label class="field"><span class="field-label">应用名称 <em>${existing ? '继承现有应用' : '必填'}</span><input id="publish-app-name" name="appName" type="text" maxlength="24" value="${esc(defaultName)}" ${existing ? 'readonly' : ''} aria-describedby="publish-app-error"></label>
            <p class="field-error" id="publish-app-error" role="alert" hidden></p>
            <p class="modal-footnote">${icon('shield', 13)}离线原型：确认后在当前页面新增或更新一个可运行应用及独立 Agent 配置，不会部署真实服务。</p>
            <div class="modal-actions"><button type="button" class="btn quiet" data-action="close-modal">取消</button><button type="button" class="btn primary" id="confirm-publish-candidate" data-action="confirm-publish-candidate">${icon('rocket', 15)}${existing ? '确认更新试运行版本' : '确认发布并试运行'}</button></div>
          </div>`;
      }
    } else if (modal.type === 'toggle-service') {
      const app = getApp(modal.appId);
      const enabled = runtimeState(app).publicEnabled;
      modalEl.innerHTML = `
        <div class="modal-card modal-small">
          <button type="button" class="icon-btn modal-close" data-action="close-modal" aria-label="关闭确认窗口">${icon('close', 18)}</button>
          <span class="modal-kicker">RUNTIME CONTROL</span>
          <h2 id="modal-title">${enabled ? '暂停对外服务？' : '恢复对外服务？'}</h2>
          <p class="modal-lead">${enabled ? `暂停后，已授权成员将暂时无法在「${esc(app.name)}」提交新的业务记录。当前演示数据会保留，已有回执不受影响。` : `恢复后，已授权成员可以重新进入「${esc(app.name)}」业务工作台办理事项。`}</p>
          <div class="confirm-state ${enabled ? 'will-pause' : 'will-resume'}"><span>${icon(enabled ? 'pause' : 'play', 17)}</span><div><strong>${enabled ? '对外服务：运行中 → 已暂停' : '对外服务：已暂停 → 运行中'}</strong><small>${esc(app.runtime.environment)} · ${esc(app.version)}</small></div></div>
          <p class="modal-footnote">${icon('shield', 13)}离线原型：只切换当前页面的演示状态，并追加一条管理审计；不会调用真实服务。</p>
          <div class="modal-actions"><button type="button" class="btn quiet" data-action="close-modal">取消</button><button type="button" class="btn ${enabled ? 'danger' : 'primary'}" id="confirm-service-toggle" data-action="confirm-toggle-service" data-app-id="${app.id}">${icon(enabled ? 'pause' : 'play', 15)}${enabled ? '确认暂停' : '确认恢复'}</button></div>
        </div>`;
    }
    if (!modalEl.open) modalEl.showModal();
    const first = modal.type === 'new-project' ? document.getElementById('new-project-name') : modal.type === 'publish-candidate' ? document.getElementById('publish-app-name') : modal.type === 'dsh-handoff' ? document.getElementById('btn-dsh-open-handoff') : document.getElementById('confirm-service-toggle');
    if (first) first.focus();
  }

  function openModal(modal, returnFocusSelector = null) {
    state.modal = modal;
    modalReturnSelector = returnFocusSelector;
    renderModal();
  }
  function closeModal(focusSelector = null) {
    state.modal = null;
    modalReturnSelector = null;
    modalEl.innerHTML = '';
    if (modalEl.open) modalEl.close();
    if (focusSelector) focusElement(focusSelector);
  }
  function dismissModal() {
    const type = state.modal && state.modal.type;
    const fallback = type === 'new-project' ? '#btn-new-project' : type === 'dsh-handoff' ? (state.route === 'fde' ? '#btn-new-project' : '#page-title') : type === 'publish-candidate' ? (state.route === 'preview' ? '#btn-confirm-publish' : '#page-title') : '#btn-service-toggle';
    closeModal(modalReturnSelector || fallback);
  }
  function openContextDialog() {
    const project = activeProject();
    if (!project) return;
    contextEl.innerHTML = `<div class="context-sheet"><div class="context-sheet-head"><div><span class="section-kicker">PROJECT CONTEXT</span><h2 id="context-title">上下文与产物</h2></div><button type="button" class="icon-btn" data-action="close-context" aria-label="关闭上下文与产物">${icon('close', 18)}</button></div><p class="context-sheet-note">以下内容只属于当前项目的 DSH 工作区。</p>${renderContextContent(project)}</div>`;
    if (!contextEl.open) contextEl.showModal();
    const close = contextEl.querySelector('[data-action="close-context"]');
    if (close) close.focus();
  }
  function closeContextDialog() {
    if (contextEl.open) contextEl.close();
  }

  function openProject(id) {
    const project = state.projects.find((item) => item.id === id);
    if (!project) return;
    closeContextDialog();
    closeModal();
    state.mobileNavOpen = false;
    state.preview = null;
    state.agentPanel = null;
    state.runtimeAppId = null;
    state.runtimeMode = 'business';
    openModal({ type: 'dsh-handoff', projectId: project.id }, `#dsh-open-${project.id}`);
  }
  function openApplication(id) {
    const app = APPS.find((item) => item.id === id);
    if (!app) return;
    closeContextDialog();
    closeModal();
    state.mobileNavOpen = false;
    state.route = 'runtime';
    state.preview = null;
    state.agentPanel = null;
    state.agentDraft = '';
    state.agentInputError = '';
    state.runtimeAppId = app.id;
    state.runtimeMode = 'business';
    state.adminSection = 'overview';
    state.auditFilter = 'all';
    render();
    focusElement('#mode-business');
    window.scrollTo(0, 0);
  }
  function exitRuntime() {
    const id = state.runtimeAppId;
    state.route = 'center';
    state.preview = null;
    state.agentPanel = null;
    state.runtimeAppId = null;
    state.runtimeMode = 'business';
    state.adminSection = 'overview';
    state.auditFilter = 'all';
    render();
    focusElement(`#app-open-${id}`);
  }
  function goCenter(route) {
    if (route !== 'fde' && route !== 'center') return;
    closeContextDialog();
    state.mobileNavOpen = false;
    state.route = route;
    state.preview = null;
    state.agentPanel = null;
    state.runtimeAppId = null;
    render();
    focusElement('#page-title');
    const main = document.getElementById('main-content');
    if (main) main.scrollTop = 0;
  }
  function openProjectFromApp(appId) {
    const project = state.projects.find((item) => item.id === appId) || state.projects.find((item) => item.appId === appId);
    if (!project) return;
    state.preview = null;
    state.agentPanel = null;
    openModal({ type: 'dsh-handoff', projectId: project.id }, '#btn-runtime-dsh');
  }

  function handoffBrief(project) {
    return `项目：${project.name}（${project.code} · ${project.domain}）\n唯一绑定工作区：${project.workspaceId}\n目标应用：${project.targetName}\n当前交付状态：${PROJECT_STATUS[project.status].label} · ${project.progress}\n初始需求：${project.brief}\n\n请在以上 DSH 工作区内继续需求澄清，先形成快速原型方案，再生成可运行候选；候选回到 FDE 工作台验收。未经用户明确确认，不得直接更新应用中心运行版本。`;
  }

  function copyHandoffBrief() {
    const node = document.getElementById('dsh-handoff-brief');
    if (!node) return;
    const text = node.textContent;
    let copied = false;
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.left = '-9999px';
      document.body.appendChild(area);
      area.select();
      copied = document.execCommand('copy');
      area.remove();
    } catch (_) { copied = false; }
    showToast(copied ? '交接说明已复制；请粘贴到绑定的 DSH 工作区' : '请选中交接说明手动复制；离线页面未取得剪贴板权限');
  }

  function createNewSession() {
    const project = activeProject();
    if (!project) return;
    const item = { id: `sess-${project.id}-${Date.now()}`, title: '新会话', stage: 'discovery', time: '刚刚', autoTitle: true, messages: [{ role: 'assistant', text: `这是「${project.name}」工作区里的新会话。请描述希望继续讨论、修改或验证的内容；会在同一工作区沉淀新的产物与记录。` }] };
    project.sessions.unshift(item);
    state.activeSessionId = item.id;
    state.composerError = '';
    render();
    focusElement('#composer-input');
    showToast('已在当前项目工作区创建新会话');
  }

  function selectSession(id) {
    const project = activeProject();
    if (!project) return;
    const session = project.sessions.find((item) => item.id === id);
    if (!session) return;
    state.activeSessionId = id;
    state.composerError = '';
    render();
    focusElement(`#session-btn-${id}`);
    const scroller = document.getElementById('thread-scroll');
    if (scroller) scroller.scrollTop = 0;
  }

  function offlineReply(text, project) {
    const latest = currentCandidate(project);
    if (latest) {
      if (/预览|原型/.test(text)) return `候选 ${latest.version} 是可运行的快速原型，只在当前项目工作区内可见。点击产物卡片里的“预览候选 ${latest.version}”即可打开；若需调整，直接告诉我修改意见并生成下一版。`;
      if (/发布|上线|应用中心/.test(text)) return latest.published ? `候选 ${latest.version} 已发布到应用中心，作为试运行版本对外可用。线上版本不会被工作区的后续候选直接替换；需再次预览并确认发布。` : `候选 ${latest.version} 还没有进入应用中心。请先预览走查，再点击“确认发布到应用中心”；确认弹窗会列出版本、角色和应用内 Agent，确认后才发布为试运行版本。`;
      if (/Agent|助手/.test(text)) return `候选 ${latest.version} 内置了独立的应用内 Agent「${latest.appSpec.agent.name}」。发布后，它可以在应用全屏运行时使用；其名称、模型、提示词、能力和写入边界由管理员在“运行管理 → 应用 Agent”配置，与当前建设用 DSH Agent 相互独立。`;
    }
    if (/验收|交付|上线|发布/.test(text)) {
      if (project.status === 'acceptance') return `已记录你关于验收与交付的补充。当前项目为「待验收」：${project.progress}。真实工作区中，我会把它并入验收清单并核对证据；本离线原型不会修改项目、候选版本或应用中心。`;
      if (project.status === 'building') return `已记录你关于验证与交付的补充。当前项目仍在建设中：${project.progress}。需要验证通过并完成交付，应用中心才会更新运行版本；本离线原型不会触发构建或发布。`;
      if (project.status === 'delivered') return `本项目已经交付：${project.progress}。新的验收或变更请求应在当前项目工作区开启下一轮；本离线原型只把这条消息保留在当前会话。`;
      return `这个项目还在方案阶段，目前没有可交付版本，应用中心也不会展示它。本离线原型只记录你的补充，不会生成应用或发布上线。`;
    }
    if (/还差|未决|状态|进展|哪一步|哪一项/.test(text)) return `当前项目状态：${PROJECT_STATUS[project.status].label}；进展：${project.progress}。以上进度来自离线示例，本原型不会调用模型或改动真实项目。`;
    if (/复用|本体|数据|权限|角色/.test(text)) return `本项目的范围与约束都收在工作区的蓝图和交付产物里。真实 DSH 工作区会据此核对本体、数据与权限；离线原型不会连接这些系统，只保留当前会话消息。`;
    if (/多久|何时|什么时候|影响/.test(text)) return `项目仍按「${PROJECT_STATUS[project.status].label}」推进，候选改动不会直接替换已运行版本。这里只演示消息留存，不执行排期、构建或发布。`;
    return `已收到你的补充，并记入当前项目工作区的这个会话。真实 DSH 工作区中，Agent 会结合项目上下文继续处理；本离线原型不会调用模型或修改文件。`;
  }

  function sendMessage(raw) {
    const project = activeProject();
    const session = activeSession(project);
    if (!project || !session) return;
    const text = String(raw ?? state.drafts[session.id] ?? '').replace(/\s+$/, '').trim();
    if (!text) {
      state.composerError = '请输入要补充的内容。';
      render();
      focusElement('#composer-input');
      return;
    }
    if (text.length > 600) {
      state.composerError = '单条消息最多 600 个字符。';
      render();
      focusElement('#composer-input');
      return;
    }
    if (/^\/创建应用(?:\s|$)/.test(text)) {
      startDshIncubation(text);
      return;
    }
    session.messages.push({ role: 'user', text });
    if (session.autoTitle) {
      session.title = text.length > 18 ? `${text.slice(0, 18)}…` : text;
      delete session.autoTitle;
    }
    const latest = currentCandidate(project);
    let revision = null;
    if (latest && isRevisionRequest(text)) revision = reviseCandidate(project, text);
    session.messages.push(revision ? { role: 'assistant', simulated: true, text: revision.text, artifacts: revision.artifacts } : { role: 'assistant', simulated: true, text: offlineReply(text, project) });
    delete state.drafts[session.id];
    state.composerError = '';
    render();
    focusElement('#composer-input');
    scrollThreadToBottom();
    showToast(revision ? `已形成新候选 ${revision.candidate.version}（离线演示）` : '已记入当前项目的本地会话（离线演示）');
  }

  function handleCreateProject(form) {
    const nameInput = document.getElementById('new-project-name');
    const errorEl = document.getElementById('project-name-error');
    const name = form.elements.name.value.trim();
    const domainName = form.elements.domain.value;
    const targetValue = form.elements.target.value;
    const requirement = form.elements.requirement.value.trim();
    if (!name) {
      nameInput.setAttribute('aria-invalid', 'true');
      nameInput.closest('.field').classList.add('invalid');
      errorEl.textContent = '请填写项目名称。';
      errorEl.hidden = false;
      nameInput.focus();
      return;
    }
    if (name.length < 2) {
      nameInput.setAttribute('aria-invalid', 'true');
      nameInput.closest('.field').classList.add('invalid');
      errorEl.textContent = '项目名称至少需要 2 个字符。';
      errorEl.hidden = false;
      nameInput.focus();
      return;
    }
    const duplicate = state.projects.some((project) => project.name === name);
    if (duplicate) {
      nameInput.setAttribute('aria-invalid', 'true');
      nameInput.closest('.field').classList.add('invalid');
      errorEl.textContent = '已有同名项目，请使用一个可区分的名称。';
      errorEl.hidden = false;
      nameInput.focus();
      return;
    }
    let number = state.nextProjectNumber;
    const workspaceFor = (value) => `dsh-ws-${(0x7c00 + value * 37).toString(16).padStart(4, '0')}`;
    while (state.projects.some((project) => project.id === `project-${number}` || project.workspaceId === workspaceFor(number))) number += 1;
    state.nextProjectNumber = number + 1;
    const workspaceId = workspaceFor(number);
    const domain = DOMAINS.find((item) => item.name === domainName) || DOMAINS[0];
    const targetName = targetValue === '__new__' ? '待命名应用' : targetValue;
    const messages = [{ role: 'assistant', text: `项目「${name}」与它的 DSH 工作区 ${workspaceId} 已创建。这是一对一绑定的唯一工作区，后续需求澄清、蓝图、构建验证、验收与交付记录都会留在这里。` }];
    if (requirement) {
      messages.push({ role: 'user', text: requirement });
      messages.push({ role: 'assistant', simulated: true, text: offlineReply(requirement, { status: 'exploring', progress: '项目刚完成立项，等待首次需求讨论' }) });
    }
    const project = {
      id: `project-${number}`, code: `P-2026-${String(number).padStart(3, '0')}`, name, domain: domain.name, glyph: domain.glyph, tone: domain.tone, status: 'exploring',
      brief: requirement || '新立项项目，等待在工作区澄清要解决的问题、范围与预期结果。',
      progress: requirement ? '初始需求已记录 · 待首次澄清' : '项目已立项 · 等待首次需求讨论', updated: '刚刚', owner: '林澈 · FDE', appId: null,
      targetName, targetVersion: '尚未生成', targetState: '建设并验收通过前不进入应用中心', workspaceId, workspaceCreated: '刚刚',
      artifacts: requirement ? [{ name: '初始需求.md', meta: '草稿 · 刚刚' }] : [],
      suggestions: ['接下来我们该先讨论什么？', '什么时候需要生成应用？', '这个项目为何还不在应用中心？'],
      sessions: [{ id: `session-${number}-01`, title: requirement ? '项目启动与初始需求' : '项目启动', stage: 'discovery', time: '刚刚', messages }]
    };
    state.projects.unshift(project);
    state.activeProjectId = project.id;
    state.activeSessionId = project.sessions[0].id;
    state.composerError = '';
    state.route = 'fde';
    state.preview = null;
    state.runtimeAppId = null;
    state.projectFilter = 'all';
    state.projectQuery = '';
    closeModal();
    render();
    openModal({ type: 'dsh-handoff', projectId: project.id }, `#dsh-open-${project.id}`);
  }

  function handleSubmit(event) {
    if (event.target && event.target.id === 'new-project-form') {
      event.preventDefault();
      handleCreateProject(event.target);
    } else if (event.target && event.target.id === 'agent-config-form') {
      event.preventDefault();
      saveAgentConfig(event.target);
    }
  }

  function toggleService(appId, resume) {
    const app = getApp(appId);
    const runtime = state.runtimeByApp[app.id];
    if (!runtime) return;
    runtime.publicEnabled = resume;
    runtime.audit.unshift({ time: '刚刚', actor: '本地预览管理员', kind: 'admin', action: resume ? '恢复对外服务' : '暂停对外服务', target: app.name, result: resume ? '已恢复 · 本地演示' : '已暂停 · 本地演示', tone: resume ? 'green' : 'amber' });
    closeModal();
    render();
    focusElement('#btn-service-toggle');
    showToast(resume ? '对外服务已恢复（离线演示）' : '对外服务已暂停（离线演示）');
  }

  function resetPrototype() {
    closeContextDialog();
    modalEl.innerHTML = '';
    modalReturnSelector = null;
    if (modalEl.open) modalEl.close();
    state = freshState();
    window.clearTimeout(toastTimer);
    window.clearTimeout(toastClearTimer);
    toastRoot.classList.remove('show');
    toastRoot.textContent = '';
    render();
    focusElement('#page-title');
    showToast('演示已重置到初始状态');
  }

  function handleAction(action, target) {
    if (!action) return;
    switch (action) {
      case 'toggle-sidebar':
        state.navCollapsed = !state.navCollapsed;
        render();
        focusElement('#btn-nav-collapse');
        break;
      case 'open-mobile-nav':
        state.mobileNavOpen = true;
        render();
        focusElement(window.matchMedia('(max-width: 900px)').matches ? '#global-cta' : '#btn-nav-collapse');
        break;
      case 'close-mobile-nav':
        state.mobileNavOpen = false;
        render();
        focusElement('#btn-mobile-nav');
        break;
      case 'nav-center':
        goCenter(target.dataset.center);
        break;
      case 'nav-unsupported':
        showToast(`离线原型聚焦 FDE 工作台、项目工作区与应用中心；「${target.dataset.label || '该入口'}」不在本次演示范围`);
        break;
      case 'reset-demo':
        resetPrototype();
        break;
      case 'new-project':
        closeContextDialog();
        if (state.route === 'runtime') state.route = 'fde';
        openModal({ type: 'new-project' }, target.id ? `#${target.id}` : '#btn-new-project');
        break;
      case 'close-modal':
        dismissModal();
        break;
      case 'use-incubation':
        startDshIncubation(INCUBATION_SUGGESTIONS[0]);
        break;
      case 'filter-projects':
        state.projectFilter = target.dataset.filter || 'all';
        render();
        focusElement(`#project-filter-${state.projectFilter}`);
        break;
      case 'filter-apps':
        state.appFilter = target.dataset.filter || 'all';
        render();
        focusElement(`#app-filter-${state.appFilter}`);
        break;
      case 'clear-project-query':
        state.projectQuery = '';
        render();
        focusElement('#project-search');
        break;
      case 'clear-app-query':
        state.appQuery = '';
        render();
        focusElement('#app-search');
        break;
      case 'reset-project-filters':
        state.projectFilter = 'all';
        state.projectQuery = '';
        render();
        focusElement('#project-filter-all');
        break;
      case 'reset-app-filters':
        state.appFilter = 'all';
        state.appQuery = '';
        render();
        focusElement('#app-filter-all');
        break;
      case 'open-project':
        openProject(target.dataset.projectId);
        break;
      case 'open-workspace-current': {
        const project = activeProject();
        if (!project) break;
        if (state.route !== 'workspace') openProject(project.id);
        else { focusElement('#workspace-title'); showToast('当前已在这个项目的工作区'); }
        break;
      }
      case 'open-app':
        openApplication(target.dataset.appId);
        break;
      case 'open-app-from-workspace':
        openApplication(target.dataset.appId);
        break;
      case 'exit-runtime':
        exitRuntime();
        break;
      case 'preview-candidate':
        openCandidatePreview(target.dataset.projectId, target.dataset.version);
        break;
      case 'exit-preview':
        exitCandidatePreview();
        break;
      case 'preview-business-action': {
        const project = state.preview ? state.projects.find(item => item.id === state.preview.projectId) : null;
        const candidate = project && project.candidates ? project.candidates.find(item => item.version === state.preview.version) : null;
        if (!candidate) break;
        candidate.preview.dynamicCount = (candidate.preview.dynamicCount || 0) + 1;
        const previewId = `P-${String(candidate.preview.dynamicCount).padStart(2, '0')}`;
        candidate.preview.records.unshift({ title: `${target.dataset.label || candidate.appSpec.actionLabel} · 候选内示例 #${previewId}`, meta: `仅在候选 ${candidate.version} 预览中登记的本地草稿 · 尚未发布`, badge: '候选已登记', tone: 'blue' });
        render();
        focusElement('#btn-preview-business-action');
        showToast(`已在候选 ${candidate.version} 内登记示例 #${previewId}；未进入应用中心（离线演示）`);
        break;
      }
      case 'request-publish': {
        const project = state.projects.find(item => item.id === target.dataset.projectId);
        const candidate = project && project.candidates ? project.candidates.find(item => item.version === target.dataset.version) : null;
        if (!project || !candidate) { showToast('未找到该候选版本，请返回 FDE 工作台重试'); break; }
        if (candidate.published) { showToast(`候选 ${candidate.version} 已发布到应用中心`); break; }
        const returnSelector = state.route === 'preview' ? '#btn-confirm-publish' : target.id ? `#${target.id}` : '#page-title';
        openModal({ type: 'publish-candidate', projectId: project.id, version: candidate.version }, returnSelector);
        break;
      }
      case 'confirm-publish-candidate':
        if (state.modal && state.modal.type === 'publish-candidate') finishPublish(state.modal.projectId, state.modal.version);
        break;
      case 'switch-mode': {
        const mode = target.dataset.mode === 'admin' ? 'admin' : 'business';
        state.runtimeMode = mode;
        state.agentPanel = null;
        state.agentDraft = '';
        state.agentInputError = '';
        if (mode === 'business') state.adminSection = 'overview';
        render();
        focusElement(mode === 'admin' ? '#mode-admin' : '#mode-business');
        const runtimeMain = document.getElementById('runtime-main');
        if (runtimeMain) runtimeMain.scrollTop = 0;
        break;
      }
      case 'admin-section':
        state.adminSection = target.dataset.section || 'overview';
        state.auditFilter = 'all';
        render();
        focusElement(`#admin-tab-${state.adminSection}`);
        break;
      case 'audit-filter':
        state.auditFilter = target.dataset.filter || 'all';
        render();
        focusElement(`#audit-filter-${state.auditFilter}`);
        break;
      case 'request-toggle-service': {
        const app = getApp(target.dataset.appId || state.runtimeAppId);
        openModal({ type: 'toggle-service', appId: app.id }, target.id ? `#${target.id}` : '#btn-service-toggle');
        break;
      }
      case 'confirm-toggle-service': {
        const app = getApp(target.dataset.appId || state.runtimeAppId);
        toggleService(app.id, !runtimeState(app).publicEnabled);
        break;
      }
      case 'open-project-from-app':
        openProjectFromApp(target.dataset.appId || state.runtimeAppId);
        break;
      case 'copy-dsh-command':
        copyHandoffBrief();
        break;
      case 'dsh-open-confirm': {
        const project = state.modal && state.modal.type === 'dsh-handoff' ? state.projects.find(item => item.id === state.modal.projectId) : null;
        const fallback = project && document.getElementById(`dsh-open-${project.id}`) ? `#dsh-open-${project.id}` : state.route === 'runtime' ? '#btn-runtime-dsh' : '#page-title';
        closeModal(fallback);
        if (project) showToast(`已交接 DSH 工作区 ${project.workspaceId} · 离线原型不启动真实 DSH`);
        break;
      }
      case 'new-session':
        if (state.route === 'workspace') createNewSession();
        else openModal({ type: 'new-project' }, target.id ? `#${target.id}` : '#btn-new-project');
        break;
      case 'select-session':
        selectSession(target.dataset.sessionId);
        break;
      case 'send-message':
        sendMessage();
        break;
      case 'use-suggestion':
        sendMessage(target.dataset.message || '');
        break;
      case 'open-context':
        contextTrigger = target;
        openContextDialog();
        break;
      case 'close-context':
        closeContextDialog();
        break;
      case 'demo-business-action':
        showToast(`离线演示：「${target.dataset.label || '业务操作'}」只展示运行态入口，不会创建或写入业务记录`);
        break;
      case 'open-agent': {
        const app = getApp(target.dataset.appId || state.runtimeAppId);
        state.agentPanel = true;
        state.agentQuery = null;
        state.agentDraft = '';
        state.agentInputError = '';
        getAgentSession(app);
        render();
        if (runtimeState(app).publicEnabled) focusElement('#agent-input');
        else {
          const closeBtn = document.querySelector('#agent-panel [data-action="close-agent"]');
          if (closeBtn) closeBtn.focus();
        }
        const scroller = document.getElementById('agent-thread-scroll');
        if (scroller) scroller.scrollTop = scroller.scrollHeight;
        break;
      }
      case 'close-agent':
        closeAgentPanel();
        break;
      case 'send-agent':
        sendAgentMessage();
        break;
      case 'agent-quick':
        sendAgentMessage(target.dataset.message || '');
        break;
      case 'confirm-agent-draft':
        confirmAgentDraft(getApp(state.runtimeAppId));
        break;
      case 'cancel-agent-draft': {
        const app = getApp(state.runtimeAppId);
        const agentSession = getAgentSession(app);
        if (agentSession.draft) {
          agentSession.draft = null;
          agentSession.messages.push({ role: 'assistant', text: '已取消这份草稿，不会产生记录或回执。' });
        }
        render();
        focusElement('#agent-input');
        showToast('已取消草稿，未提交或写入任何内容');
        break;
      }
      default:
        break;
    }
  }

  document.addEventListener('click', (event) => {
    const target = event.target.closest('[data-action]');
    if (target) handleAction(target.dataset.action, target);
  });
  document.addEventListener('input', (event) => {
    const field = event.target;
    if (field && field.id === 'publish-app-name') {
      const error = document.getElementById('publish-app-error');
      if (error && !error.hidden) { error.hidden = true; error.textContent = ''; }
      field.setAttribute('aria-invalid', 'false');
    }
    if (field && field.id === 'new-project-name') {
      const error = document.getElementById('project-name-error');
      if (error && !error.hidden) { error.hidden = true; error.textContent = ''; }
      field.setAttribute('aria-invalid', 'false');
      const wrapper = field.closest('.field');
      if (wrapper) wrapper.classList.remove('invalid');
    }
    if (field && ['agent-name', 'agent-greeting', 'agent-prompt'].includes(field.id)) {
      const error = document.getElementById('agent-config-error');
      if (error && !error.hidden) { error.hidden = true; error.textContent = ''; }
      field.setAttribute('aria-invalid', 'false');
    }
    const input = event.target.closest('[data-input]');
    if (!input) return;
    if (input.dataset.input === 'project-search') {
      state.projectQuery = input.value;
      state.projectFilter = state.projectFilter || 'all';
      renderPreservingFocus();
    } else if (input.dataset.input === 'app-search') {
      state.appQuery = input.value;
      renderPreservingFocus();
    } else if (input.dataset.input === 'agent-draft') {
      state.agentDraft = input.value;
      if (state.agentInputError) {
        state.agentInputError = '';
        input.setAttribute('aria-invalid', 'false');
        const composer = input.closest('.agent-composer');
        const hint = document.querySelector('.agent-drawer-hint span');
        if (composer) composer.classList.remove('has-error');
        if (hint) {
          hint.className = '';
          hint.removeAttribute('role');
          hint.textContent = '离线演示 · 不调用真实模型；办理提交须本人确认';
        }
      }
      input.style.height = 'auto';
      input.style.height = `${Math.min(Math.max(input.scrollHeight, 48), 110)}px`;
    } else if (input.dataset.input === 'composer') {
      const project = activeProject();
      const session = activeSession(project);
      if (!session) return;
      state.drafts[session.id] = input.value;
      if (state.composerError) {
        state.composerError = '';
        input.setAttribute('aria-invalid', 'false');
        const composer = input.closest('.dsh-composer');
        const hint = document.getElementById('composer-hint');
        if (composer) composer.classList.remove('has-error');
        if (hint) {
          const message = hint.querySelector('span:first-child');
          if (message) {
            message.className = '';
            message.removeAttribute('role');
            message.textContent = '离线演示 · 消息只保留在当前页面的此会话';
          }
        }
      }
      input.style.height = 'auto';
      input.style.height = `${Math.min(Math.max(input.scrollHeight, 48), 126)}px`;
    }
  });
  document.addEventListener('keydown', (event) => {
    if (event.target && event.target.id === 'composer-input' && event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      sendMessage();
    }
    if (event.target && event.target.id === 'agent-input' && event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      sendAgentMessage();
    }
    if (event.key === 'Escape' && state.agentPanel) {
      event.preventDefault();
      closeAgentPanel();
      return;
    }
    if (event.key === 'Escape' && state.mobileNavOpen) {
      state.mobileNavOpen = false;
      render();
      focusElement('#btn-mobile-nav');
    }
  });
  document.addEventListener('submit', handleSubmit);
  modalEl.addEventListener('click', (event) => {
    if (event.target === modalEl) {
      dismissModal();
    }
  });
  modalEl.addEventListener('close', () => {
    const restoreSelector = modalReturnSelector;
    state.modal = null;
    modalReturnSelector = null;
    if (restoreSelector) focusElement(restoreSelector);
  });
  contextEl.addEventListener('close', () => {
    const trigger = contextTrigger;
    contextTrigger = null;
    if (trigger && document.contains(trigger) && trigger.offsetParent !== null) trigger.focus({ preventScroll: true });
    else if (state.route === 'workspace') focusElement('#composer-input');
  });
  contextEl.addEventListener('click', (event) => { if (event.target === contextEl) closeContextDialog(); });
  if ('matchMedia' in window) {
    const mq = window.matchMedia('(max-width: 860px)');
    const onChange = (event) => { if (!event.matches && state.mobileNavOpen) { state.mobileNavOpen = false; render(); } };
    if (typeof mq.addEventListener === 'function') mq.addEventListener('change', onChange);
  }

  state = freshState();
  render();
})();
