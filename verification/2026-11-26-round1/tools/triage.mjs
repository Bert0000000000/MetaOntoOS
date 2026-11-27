#!/usr/bin/env node
/**
 * Round triage: merge the three independent audit findings into one deduplicated backlog.
 *
 * Usage:
 *   node verification/2026-11-26-round1/tools/triage.mjs
 *   node verification/2026-11-26-round1/tools/triage.mjs --write
 *
 * Inputs (any subset, missing files are reported and skipped):
 *   verification/2026-11-26-round1/v1-semantic-config/findings.json
 *   verification/2026-11-26-round1/v2-data-app/findings.json
 *   verification/2026-11-26-round1/v3-dsh-platform/findings.json
 *
 * Output (only with --write, or when stdout is not a TTY):
 *   verification/2026-11-26-round1/ledger/issues.json
 *   verification/2026-11-26-round1/ledger/issues.md
 *
 * This tool never touches product code and never calls GitHub.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const roundRoot = resolve(here, '..');
const ledgerDir = join(roundRoot, 'ledger');
const sources = [
  ['v1-semantic-config', 'audit-semantic'],
  ['v2-data-app', 'audit-data'],
  ['v3-dsh-platform', 'audit-dsh'],
];

const SEVERITY_RANK = { P0: 0, P1: 1, P2: 2, P3: 3, BLOCKED: 4 };
const CENTERS = new Set([
  'ontology-center',
  'config-center',
  'data-center',
  'application-center',
  'ai-center',
  'dsh-framework',
  'platform',
  'shared',
]);

function readFindings() {
  const merged = [];
  const missing = [];
  for (const [dir, agent] of sources) {
    const file = join(roundRoot, dir, 'findings.json');
    if (!existsSync(file)) {
      missing.push(file);
      continue;
    }
    let parsed;
    try {
      parsed = JSON.parse(readFileSync(file, 'utf8'));
    } catch (error) {
      missing.push(`${file} (invalid JSON: ${error.message})`);
      continue;
    }
    const list = Array.isArray(parsed) ? parsed : parsed.findings;
    if (!Array.isArray(list)) {
      missing.push(`${file} (no findings array)`);
      continue;
    }
    for (const raw of list) {
      if (!raw || typeof raw !== 'object') continue;
      merged.push(normalize(raw, agent, dir));
    }
  }
  return { merged, missing };
}

function normalize(raw, agent, dir) {
  const rawSeverity = String(raw.severity ?? 'P2').trim().toUpperCase();
  const severity =
    SEVERITY_RANK[rawSeverity] !== undefined
      ? rawSeverity
      : (rawSeverity.match(/P[0-3]/)?.[0] ?? 'P2');
  return {
    sourceId: raw.id ?? '(no-id)',
    agent,
    evidenceDir: dir,
    title: String(raw.title ?? raw.summary ?? '(untitled)').trim(),
    severity,
    center: CENTERS.has(raw.center) ? raw.center : 'platform',
    feature: String(raw.feature ?? '').trim(),
    expected: String(raw.expected ?? '').trim(),
    actual: String(raw.actual ?? '').trim(),
    repro: String(raw.repro ?? '').trim(),
    evidence: raw.evidence ?? '',
    suspectedFiles: Array.isArray(raw.suspectedFiles) ? raw.suspectedFiles : [],
    confidence: typeof raw.confidence === 'number' ? raw.confidence : null,
    regression: Boolean(raw.regression),
    proposedLintRule: String(raw.proposedLintRule ?? '').trim(),
  };
}

function tokens(text) {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\u4e00-\u9fff]+/g, ' ')
      .split(/\s+/)
      .filter((token) => token.length > 2),
  );
}

function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let intersection = 0;
  for (const token of a) if (b.has(token)) intersection += 1;
  return intersection / (a.size + b.size - intersection);
}

function dedupe(items) {
  const groups = [];
  for (const item of items) {
    const itemTokens = tokens(`${item.title} ${item.feature}`);
    let target = groups.find(
      (group) => group.tokens && jaccard(group.tokens, itemTokens) >= 0.62,
    );
    if (!target) {
      target = { tokens: itemTokens, items: [] };
      groups.push(target);
    }
    target.items.push(item);
  }
  return groups.map((group, index) => {
    const [first] = [...group.items].sort(
      (a, b) => (SEVERITY_RANK[a.severity] ?? 9) - (SEVERITY_RANK[b.severity] ?? 9),
    );
    const agents = [...new Set(group.items.map((item) => item.agent))];
    return {
      id: `R1-${String(index + 1).padStart(3, '0')}`,
      title: first.title,
      severity: first.severity,
      center: first.center,
      feature: first.feature,
      expected: first.expected,
      actual: first.actual,
      repro: first.repro,
      evidence: group.items.map((item) => item.evidence).filter(Boolean),
      suspectedFiles: [...new Set(group.items.flatMap((item) => item.suspectedFiles))],
      confidence: Math.max(...group.items.map((item) => item.confidence ?? 0)),
      regression: group.items.some((item) => item.regression),
      proposedLintRule: first.proposedLintRule,
      crossValidated: agents.length >= 2,
      agents,
      sources: group.items.map((item) => `${item.agent}/${item.sourceId}`),
    };
  });
}

function markdown(issues, missing) {
  const counts = issues.reduce((acc, issue) => {
    acc[issue.severity] = (acc[issue.severity] ?? 0) + 1;
    return acc;
  }, {});
  const lines = [
    '# Round 1 缺陷清单（自动去重）',
    '',
    `生成时间：${new Date().toISOString()}`,
    '',
    `共 ${issues.length} 项：P0=${counts.P0 ?? 0} P1=${counts.P1 ?? 0} P2=${counts.P2 ?? 0} P3=${counts.P3 ?? 0}`,
    '',
  ];
  if (missing.length) {
    lines.push('缺失/无效输入：', '', ...missing.map((item) => `- ${item}`), '');
  }
  lines.push('| ID | 严重度 | 中心 | 标题 | 交叉验证 | 来源 |', '| --- | --- | --- | --- | --- | --- |');
  for (const issue of issues) {
    lines.push(
      `| ${issue.id} | ${issue.severity} | ${issue.center} | ${issue.title.replace(/\|/g, '\\|')} | ${
        issue.crossValidated ? `是（${issue.agents.join('+')}）` : '否'
      } | ${issue.sources.join('<br>')} |`,
    );
  }
  lines.push('');
  for (const issue of issues) {
    lines.push(`## ${issue.id} ${issue.title}`, '');
    lines.push(`- 严重度：${issue.severity}；中心：${issue.center}；功能：${issue.feature || '-'}`);
    lines.push(`- 期望：${issue.expected || '-'}`);
    lines.push(`- 实际：${issue.actual || '-'}`);
    lines.push(`- 复现：${issue.repro || '-'}`);
    lines.push(`- 疑似文件：${issue.suspectedFiles.join(', ') || '-'}`);
    lines.push(`- 建议 lint：${issue.proposedLintRule || '-'}`);
    lines.push('');
  }
  return `${lines.join('\n')}\n`;
}

const { merged, missing } = readFindings();
if (!merged.length) {
  console.error('No findings found. Expected at least one findings.json.');
  for (const item of missing) console.error(`  missing: ${item}`);
  process.exitCode = 1;
} else {
  const issues = dedupe(merged).sort(
    (a, b) => (SEVERITY_RANK[a.severity] ?? 9) - (SEVERITY_RANK[b.severity] ?? 9) || a.id.localeCompare(b.id),
  );
  const summary = {
    generatedAt: new Date().toISOString(),
    inputCount: merged.length,
    issueCount: issues.length,
    missing,
    issues,
  };
  if (process.argv.includes('--write')) {
    mkdirSync(ledgerDir, { recursive: true });
    writeFileSync(join(ledgerDir, 'issues.json'), `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
    writeFileSync(join(ledgerDir, 'issues.md'), markdown(issues, missing), 'utf8');
    console.error(`Wrote ${issues.length} issues to ${ledgerDir}`);
  } else {
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  }
}
