import fs from 'node:fs';

const base = 'verification/2026-11-26-round1/ledger';
const live = JSON.parse(fs.readFileSync(`${base}/github-issues.live.json`, 'utf8'));
const old = JSON.parse(fs.readFileSync(`${base}/github-issues.json`, 'utf8'));

const resolutions = {
  43: {fix: ['12762261'], evidence: 'KB 拒绝 U+FFFD，演示文档已修复；真机搜索“设备”4 条命中', lint: 'LINT-01'},
  45: {fix: ['fee3de9e'], evidence: 'DSH 0.2.3 测试迁移；580 tests/579 pass/1 win32 skip'},
  46: {fix: ['fee3de9e'], evidence: 'Dockerfile digest 钉扎测试改为解析真实 digest'},
  47: {fix: ['fee3de9e'], evidence: '固定实例升级 0.2.3-alpha.2 并验证 agentTeams'},
  48: {fix: ['12762261'], evidence: 'A6 返回列表/closeEditor；运行态回归'},
  49: {fix: ['12762261'], evidence: '缺失模型版本返回 404；LINT-02'},
  52: {fix: ['12762261'], evidence: '3104 全局安全头；LINT-03'},
  56: {fix: ['12762261'], evidence: 'Neo4j 文档端口改为运行态 57443 并说明以私有配置为准'},
  57: {fix: ['fee3de9e'], evidence: '显式声明 @deepseek-ai/dsh-agent-team 依赖'},
  58: {fix: ['12762261'], evidence: '登录 8s 超时 + 重试入口；运行态验证'},
  59: {fix: ['12762261'], evidence: 'AI /employees 宿主白名单；LINT-05'},
  77: {fix: ['0ff7ce34', 'c55f7cfe'], evidence: '语义数据服务 F3 分页/字段权限/ACC-001 PASS'},
  79: {fix: ['08031bac'], evidence: '内核语义命令允许 execution/runtime 数值 schema version；LINT-06'},
  17: {fix: [], evidence: '审计基线前的历史测试 issue，已关闭；不属本轮'},
};

const blockers = {
  44: '工作台 Loading plugins 的场景未在修复后复现/复验；无运行态通过证据',
  50: '目录读取慢未做可重复性能测量与修复后对比',
  51: '已加 .gitignore，但两个历史未跟踪脚本仍在工作树；未清理以免误删他人文件',
  53: 'platform.log 无时间戳/启动异常定序未实现',
  54: 'HEALTHCHECK 已修（db484cdf，容器 healthy），但明文 HTTP 与 inspector/devtools 日志仍未修复，issue 保持 open',
  55: '个人容器内模型目录刷新失败未复现/修复',
  78: '应用中心 authoring（action/flow/form/task 创建编辑发布）与失败补偿未实现；环境纵切不等同产品功能',
  80: 'D4 本地故障码/密钥不回显已 PASS；真实 provider 与生产出网策略未验证',
};
for (let n = 60; n <= 75; n += 1) blockers[n] = 'PM 设计缺口，未进入实现；不得冒充已交付';

const round1Numbers = new Set([...Object.keys(resolutions).map(Number), ...Object.keys(blockers).map(Number)]);
const issues = live
  .filter((issue) => round1Numbers.has(issue.number))
  .sort((a, b) => b.number - a.number)
  .map((issue) => {
    const closed = issue.state === 'CLOSED';
    const resolution = resolutions[issue.number];
    const blocker = blockers[issue.number];
    return {
      number: issue.number,
      title: issue.title,
      url: issue.url,
      state: issue.state,
      labels: issue.labels.map((label) => label.name),
      closedAt: issue.closedAt,
      ...(closed && resolution ? {resolution: resolution.fix, evidence: resolution.evidence, lint: resolution.lint ?? null} : {}),
      ...(!closed ? {remaining: blocker ?? '未验证'} : {}),
    };
  });

const out = {
  generatedAt: new Date().toISOString(),
  source: 'gh issue list --state all --json number,title,url,state,labels,closedAt',
  summary: {
    total: issues.length,
    closed: issues.filter((issue) => issue.state === 'CLOSED').length,
    open: issues.filter((issue) => issue.state === 'OPEN').length,
  },
  issues,
  created: old.created,
};
fs.writeFileSync(`${base}/github-issues.json`, `${JSON.stringify(out, null, 2)}\n`);
console.log(JSON.stringify(out.summary));
