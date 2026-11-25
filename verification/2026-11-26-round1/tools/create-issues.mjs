#!/usr/bin/env node
// Create GitHub issues from the merged audit ledger and the PM design gap matrix.
// Idempotent by exact title: an existing open/closed issue with the same title is skipped.
import {execFileSync} from 'node:child_process';
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {dirname, resolve} from 'node:path';

const root = resolve(import.meta.dirname, '../../..');
const ledger = resolve(root, 'verification/2026-11-26-round1/ledger');
const findings = JSON.parse(readFileSync(resolve(ledger, 'issues.json'), 'utf8')).issues ?? JSON.parse(readFileSync(resolve(ledger, 'issues.json'), 'utf8'));
const gaps = JSON.parse(readFileSync(resolve(root, 'verification/2026-11-26-round1/pm/gap-matrix.json'), 'utf8')).gaps;
const dryRun = process.argv.includes('--dry-run');
const limitArg = process.argv.find(arg => arg.startsWith('--limit='));
const limit = limitArg ? Number(limitArg.slice('--limit='.length)) : Infinity;

const severityLabel = {P0: 'p0-critical', P1: 'p1-high', P2: 'p2-medium', P3: 'p3-low'};
const centerLabel = {
  'ontology-center': 'ontology-center',
  'config-center': 'config-center',
  'data-center': 'data-center',
  'dsh-framework': 'dsh-framework',
  'application-center': 'data-center',
  'ai-center': 'data-center',
  platform: 'dsh-framework',
};

function gh(args, input) {
  return execFileSync('gh', args, {cwd: root, encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'pipe']}).trim();
}

const existing = JSON.parse(gh(['issue', 'list', '--state', 'all', '--limit', '200', '--json', 'number,title']));
const byTitle = new Map(existing.map(issue => [issue.title.trim(), issue.number]));

function labelsFor(severity, center, extra) {
  return [...new Set([severityLabel[severity], centerLabel[center], 'audit', 'round1', ...extra].filter(Boolean))];
}

function findingBody(issue) {
  const lines = [
    `## 严重级 ${issue.severity} · ${issue.center} · ${issue.feature}`,
    '',
    '### 期望',
    issue.expected || '（未填写）',
    '',
    '### 实际',
    issue.actual || '（未填写）',
    '',
    '### 复现',
    issue.repro || '（未填写）',
    '',
    '### 证据',
    ...(Array.isArray(issue.evidence) && issue.evidence.length ? issue.evidence.map(item => '- ' + (Array.isArray(item) ? item.join('；') : String(item))) : ['- （未填写）']),
    '',
    '### 疑似文件',
    ...(Array.isArray(issue.suspectedFiles) && issue.suspectedFiles.length ? issue.suspectedFiles.map(item => '- `' + item + '`') : ['- 待定位']),
    '',
    '### 建议 lint / 回归',
    issue.proposedLintRule ? '- `' + issue.proposedLintRule + '`' : '- 待补',
    `- 置信度：${issue.confidence ?? '未评估'}`,
    '',
    '---',
    `来源：${issue.id}（${(issue.sources ?? []).join(', ') || 'audit'}）· 2026-11-26 Round 1 只读审核。`,
    '修复时必须补测试；合并前必须通过本地质量门禁。',
  ];
  return lines.join('\n');
}

function gapBody(gap) {
  return [
    `## ${gap.priority} 产品设计缺口 · ${gap.title}`,
    '',
    '> 来源：PM 全链路本体管理设计评估。此项尚未实现，不代表当前代码已有该能力。',
    '',
    '### 用户故事',
    gap.user_story || '（未填写）',
    '',
    '### 当前缺口',
    gap.current_gap || '（未填写）',
    '',
    '### 期望能力',
    gap.expected || '（未填写）',
    '',
    '### 验收标准',
    ...(gap.acceptance ?? []).map(item => '- ' + item),
    '',
    '### 行业参考',
    gap.industry_reference || '（未填写）',
    '',
    '### 建议落点',
    ...(gap.suggested_files ?? []).map(item => '- `' + item + '`'),
    '',
    '---',
    `来源：${gap.id} · verification/2026-11-26-round1/pm/ontology-fullchain-design.md。`,
  ].join('\n');
}

const items = [
  ...findings.map(issue => ({title: issue.title, body: findingBody(issue), labels: labelsFor(issue.severity, issue.center, [])})),
  ...gaps.map(gap => ({title: `[产品设计] ${gap.title}`, body: gapBody(gap), labels: labelsFor(gap.priority, 'ontology-center', ['design-gap', 'pm-review'])})),
];

mkdirSync(resolve(ledger, 'bodies'), {recursive: true});
const created = [];
for (const item of items.slice(0, limit)) {
  if (byTitle.has(item.title.trim())) {
    created.push({title: item.title, number: byTitle.get(item.title.trim()), skipped: true});
    continue;
  }
  if (dryRun) {
    created.push({title: item.title, dryRun: true});
    continue;
  }
  const slug = item.title.replace(/[^\w\u4e00-\u9fff-]+/g, '-').slice(0, 60);
  const bodyFile = resolve(ledger, 'bodies', slug + '.md');
  writeFileSync(bodyFile, item.body, 'utf8');
  const args = ['issue', 'create', '--title', item.title, '--body-file', bodyFile];
  for (const label of item.labels) args.push('--label', label);
  const url = gh(args);
  const number = Number(url.split('/').pop());
  created.push({title: item.title, number, url});
  console.log(`#${number} ${item.title}`);
}
writeFileSync(resolve(ledger, 'github-issues.json'), JSON.stringify({generatedAt: new Date().toISOString(), created}, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({total: items.length, created: created.length, skipped: created.filter(item => item.skipped).length}, null, 2));
