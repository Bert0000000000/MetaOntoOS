// Builds verification/prod-crosscheck-20261127/round6/agent-ui.json from the raw CDP capture.
import { readFileSync, writeFileSync } from 'node:fs';

const DIR = 'verification/prod-crosscheck-20261127/round6';
const raw = JSON.parse(readFileSync(`${DIR}/agent-ui-raw.json`, 'utf8'));
const sub = JSON.parse(readFileSync(`${DIR}/agent-ui-ai-subpath.json`, 'utf8'));

const ISSUE_104_STATIC = {
  checkedAt: new Date().toISOString(),
  method: 'curl.exe -D - (authenticated, Accept: text/html)',
  results: [
    { path: '/metaontoos-platform/auth/dev-login', status: 303, location: 'http://127.0.0.1:3103/workbench', setsCookie: 'metaontoos_session (HttpOnly; SameSite=Strict; Max-Age=86400)' },
    { path: '/workbench/ontology/model', status: 303, location: '/workbench?panel=metaontoos-center-ONTO' },
    { path: '/workbench/data/catalog', status: 303, location: '/workbench?panel=metaontoos-center-DATA' },
    { path: '/workbench/ai/knowledge', status: 303, location: '/workbench?panel=metaontoos-center-AI' },
  ],
  evidence: 'evidence-ui6/static-redirects.txt',
};

const simplifyChain = chain => chain.map(step => ({
  from: step.redirectFrom ? { status: step.redirectFrom.status, url: step.redirectFrom.url } : null,
  to: step.url,
}));

const cases = raw.cases.map(c => ({
  id: c.id,
  title: c.expectedHeading,
  requestedUrl: c.requestedUrl,
  verdict: c.verdict,
  expected: {
    panel: c.expectedPanel,
    heading: c.expectedHeading,
    note: c.note,
  },
  observed: {
    finalUrl: c.finalUrl,
    finalPathname: c.finalPathname,
    finalSearch: c.finalSearch,
    pageTitle: c.pageTitle,
    panelParamRemoved: c.checks.urlPanelRemoved,
    dataMetaontoosMain: c.markerValue,
    markerMatches: c.markerOk,
    primarySelector: c.primarySelector,
    primaryVisible: c.primaryVisible,
    primaryRect: c.primaryRect,
    headingText: c.headingText,
    navAriaCurrent: c.navItems,
    subAreaSelector: c.subAreaSelector,
    subAreaSelected: c.subAreaSelected,
    showsSelectWorkspacePrompt: c.hasSelectWorkspace,
    showsEmptyChatComposer: c.hasEmptyChatComposer,
    textSample: c.primaryTextSample,
  },
  checks: {
    urlPanelRemoved: c.checks.urlPanelRemoved,
    redirectSetPanel: c.checks.redirectSetPanel,
    centerRendered: c.checks.centerRendered,
    headingRendered: c.checks.headingRendered,
    notStuckAtSelectWorkspace: c.checks.notStuckAtSelectWorkspace,
  },
  redirectChain: simplifyChain(c.redirectChain),
  console: {
    errors: c.consoleErrors,
    exceptions: c.exceptions,
    logErrors: c.logErrors,
  },
  network: {
    failures: c.networkFailures,
    httpErrors: c.httpErrors,
  },
  timing: c.timing,
  screenshot: c.screenshot,
}));

const totalHttpErrors = raw.network.httpErrors.reduce((acc, e) => {
  const key = `${e.status} ${new URL(e.url).pathname}`;
  acc[key] = (acc[key] ?? 0) + 1;
  return acc;
}, {});

const out = {
  round: 'round6',
  agent: 'verify6-ui',
  issue: '#104 — 浏览器级深链落点（中心深链是否真正打开对应中心）',
  generatedAt: new Date().toISOString(),
  mode: 'read-only（未改代码、未连生产、未写生产数据）',
  target: {
    origin: raw.origin,
    commit: 'f50a5af6',
    commitSubject: 'feat(workbench): restore center deep links',
  },
  method: {
    browser: raw.browser.version,
    mode: raw.browser.mode,
    viewport: raw.browser.viewport,
    driver: 'Chrome DevTools Protocol（node 内置 WebSocket 直连；本机无 playwright/puppeteer 依赖）',
    why: 'agent-browser CLI 在页面长连接场景下 open 阻塞，改用 CDP 精确控制等待与断言',
    authFlow: {
      entry: raw.auth.entryUrl,
      landed: raw.auth.landedUrl,
      status: 303,
      cookie: `${raw.auth.cookieName} (HttpOnly=${raw.auth.cookieHttpOnly}, SameSite=${raw.auth.cookieSameSite})`,
      authenticated: raw.auth.authenticated,
    },
    assertionStrategy:
      'ONTO 主页面不渲染 data-metaontoos-main，故按中心分别断言：ONTO 用 .ontology-center-page + 标题「本体列表」，DATA/AI 用 [data-metaontoos-main] + 标题',
  },
  summary: {
    total: cases.length,
    pass: cases.filter(c => c.verdict === 'pass').length,
    fail: cases.filter(c => c.verdict === 'fail').length,
    blocked: 0,
    browserLevelVerified: true,
  },
  staticCheck: ISSUE_104_STATIC,
  cases,
  baseline: {
    purpose: '对照组：不带 panel 的 /workbench 应停在聊天壳，证明深链渲染由 panel 参数驱动而非默认行为',
    finalUrl: raw.baseline.finalUrl,
    primaryVisible: raw.baseline.primaryVisible,
    centerRendered: false,
    showsSelectWorkspacePrompt: raw.baseline.hasSelectWorkspace,
    showsEmptyChatComposer: raw.baseline.hasEmptyChatComposer,
    navAriaCurrent: raw.baseline.navItems,
    documentRequests: raw.baseline.documentRequests.map(d => d.url),
    screenshot: 'screens-ui6/R6-04-baseline-plain-workbench.png',
    textSample: raw.baseline.bodySample,
  },
  console: {
    pageErrors: raw.console.errors,
    warnings: raw.console.warnings,
    exceptions: raw.console.exceptions,
    logErrors: raw.console.logErrors,
    httpErrors: totalHttpErrors,
    assessment:
      '三个深链均无 JS 报错、无未捕获异常、无网络失败；仅有的 4xx 是环境噪声，在基线页同样出现（每页 1 次 401 /manifest.webmanifest + 1 次 403 /api/remoteConnection/loginUrl），与深链无关',
  },
  findings: [
    {
      id: 'F1',
      severity: 'pass',
      title: '三个中心深链在浏览器里真实打开对应中心',
      detail:
        'ONTO/DATA/AI 均完成 303 → /workbench?panel=... → 客户端 selectPanel → replaceState 去参，主区渲染对应中心；ONTO 渲染「本体列表」（34 个本体对象，生效版本 snapshot-5），DATA 渲染「数据目录」（145 份可访问数据 / 121 个来源数据集），AI 渲染「AI 中心」。',
      evidence: ['screens-ui6/R6-01-onto.png', 'screens-ui6/R6-02-data.png', 'screens-ui6/R6-03-ai.png'],
    },
    {
      id: 'F2',
      severity: 'pass',
      title: 'URL 规整：panel 参数被 replaceState 剥离',
      detail: '三个用例最终 URL 均为 http://127.0.0.1:3103/workbench（无 ?panel=），与 client.tsx 中 url.searchParams.delete("panel") 一致；刷新/分享不会残留内部 panel id。',
      evidence: ['cases[].observed.finalUrl', 'cases[].checks.urlPanelRemoved'],
    },
    {
      id: 'F3',
      severity: 'pass',
      title: '未停在「选择工作区」聊天壳',
      detail:
        '主区占用 1160x900（x=280）并为对应中心内容；基线 /workbench 同视口下主区为聊天壳（仅「描述你想要构建的内容」输入区），说明深链确实改变了落点。本会话中「选择工作区」提示在任何页面都未出现（该 headless 配置下已存在 workspace 与个人工作区）。',
      evidence: ['screens-ui6/R6-04-baseline-plain-workbench.png', 'cases[].observed.primaryRect'],
    },
    {
      id: 'F4',
      severity: 'minor',
      title: '/workbench/ai/knowledge 的第二段 knowledge 未被消费',
      detail:
        'panelForWorkbenchPath 只解析第一段（/^\\/workbench\\/([^/]+)(?:\\/|$)/），AiHubPage 的 area 固定初值为 employees，因此 /workbench/ai/knowledge 打开的是「AI 中心 · 数字员工」而非「知识库」。点击「知识库」页签可正常进入（activeAiArea=knowledge，知识库工作区渲染），说明是子区路由缺失，不是知识库不可用。',
      evidence: ['agent-ui-ai-subpath.json', 'screens-ui6/R6-05-ai-deeplink-before-click.png', 'screens-ui6/R6-06-ai-knowledge-after-click.png'],
    },
    {
      id: 'F5',
      severity: 'info',
      title: 'ONTO 主页面缺少 data-metaontoos-main 标记',
      detail:
        'DATA/AI/APP/SHARED 的中心页都带 data-metaontoos-main，ONTO 的 OntologyCenterPage 没有，自动化与人工核对都只能靠内容断言。本轮已按内容断言通过（F1），但作为可观测性缺口记录。',
      evidence: ['frontend/packages/workbench/src/features/ontology/kernel/OntologyCenterPage.tsx:50-53'],
    },
  ],
  aiSubPath: sub.verdict,
  evidence: {
    raw: 'agent-ui-raw.json',
    aiSubPathRaw: 'agent-ui-ai-subpath.json',
    staticRedirects: 'evidence-ui6/static-redirects.txt',
    probes: ['agent-ui-probe.mjs', 'agent-ui-ai-subpath.mjs'],
    screenshots: [
      'screens-ui6/R6-00-dev-login-landing.png',
      'screens-ui6/R6-01-onto.png',
      'screens-ui6/R6-02-data.png',
      'screens-ui6/R6-03-ai.png',
      'screens-ui6/R6-04-baseline-plain-workbench.png',
      'screens-ui6/R6-05-ai-deeplink-before-click.png',
      'screens-ui6/R6-06-ai-knowledge-after-click.png',
    ],
  },
};

writeFileSync(`${DIR}/agent-ui.json`, JSON.stringify(out, null, 2), 'utf8');
console.log('wrote agent-ui.json');
console.log('summary:', JSON.stringify(out.summary));
console.log('cases:', cases.map(c => `${c.id}=${c.verdict}`).join(' '));
