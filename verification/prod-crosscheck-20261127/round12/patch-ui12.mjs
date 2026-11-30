import fs from 'node:fs';
const f = 'verification/prod-crosscheck-20261127/round12/agent-ui12.json';
const j = JSON.parse(fs.readFileSync(f, 'utf8'));
j.summary.interactiveDefinition = 'HOME 星图可见且页面可操作（滚动/输入）；composer 模型列表可异步加载，不计入阻断。';
j.summary.coldHomeComposer = 'HOME 首绘（3131ms）时 composer 仍显示“正在加载模型…”，数据目录阶段（约 8s）已就绪为 DeepSeek-V4.1-Flash；无“无法读取/请稍后重试/503”。';
j.summary.highestPriority = '无 P0/P1 问题；P3 observation：五中心深链 URL 归一化、UI 不显示 git SHA、AI 知识库入库表单布局疑点。';
j.summary.productConsoleErrors = (j.consoleErrors || []).filter((x) => !/manifest\.webmanifest|remoteConnection\/loginUrl/i.test(x.text)).length;
const cold = (j.checks || []).find((c) => c.id === 'COLD-01');
if (cold) cold.detail = '629ms path:/workbench; 3131ms home-visible; at first home paint composer model selector still “正在加载模型…”, by data-catalog capture (~8s) it is DeepSeek-V4.1-Flash; no “无法读取/请稍后重试/503”; pageerror 0.';
const findings = j.findings || (j.findings = []);
if (!findings.some((x) => x.id === 'F-UX-90')) {
  findings.push({
    id: 'F-UX-90',
    check: 'AI-40',
    severity: 'P3',
    status: 'observation',
    classification: 'product',
    title: 'AI 知识库入库表单在 1440x820 下标签/按钮与输入区域视觉错位',
    url: 'http://127.0.0.1:3103/workbench/ai/knowledge',
    repro: [
      '直接导航 http://127.0.0.1:3103/workbench/ai/knowledge',
      '等待“正在读取知识库…”结束、来源下拉出现 51 项',
      '观察“标题/数据中心来源/正文”标签、textarea 与“入库并切片”按钮的相对位置',
    ],
    expected: '标签在各自输入控件上方或内部清晰呈现，按钮不与 textarea 重叠，检索区在文档列表上方自然排布。',
    actual: '截图显示“正文”标签落在 textarea 底部、textarea 仅约 190px 宽，“入库并切片”按钮紧贴 textarea 右缘；“检索正文或标题”和“已入库文档 5”位于首屏底部、被 composer 覆盖（可滚动）；来源选择与读取功能本身正常。需产品确认是否为样式缺失或预期紧凑布局。',
    screenshot: 'screens-ui12/31-ai-knowledge-source.png',
    screenshots: ['screens-ui12/30-ai-knowledge.png', 'screens-ui12/31-ai-knowledge-source.png'],
  });
}
fs.writeFileSync(f, JSON.stringify(j, null, 2) + '\n');
console.log(JSON.stringify({ status: j.summary.status, total: j.checks.length, pass: j.checks.filter((c) => c.state === 'pass').length, findings: j.findings.map((x) => x.id), productConsoleErrors: j.summary.productConsoleErrors }, null, 2));
