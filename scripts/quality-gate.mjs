#!/usr/bin/env node
/**
 * MetaOntoOS 合并质量门禁（merge quality gate）。
 *
 * 每次合并前对 base..HEAD 的增量做机械检查，防止历史错误再次发生。
 * 设计依据：docs/quality/technical-constraints.md（三架构师互审产物）。
 *
 * 运行：node scripts/quality-gate.mjs（在仓库根执行；任一 FAIL 以退出码 1 结束）
 *
 * 检查集：
 *   MIG-01 迁移清单权威（manifest 与目录一致、无重复）
 *   MIG-02 已应用迁移不可变（M/D/R 即失败）
 *   MIG-03 新增迁移必须登记 + 携带回滚标记（-- Rollback: / -- No-rollback: / -- 回滚:）
 *   NET-01 出站收口（backend/src 内网络原语只允许出现在登记清单，embedding 为 R-B1 豁免）
 *   NET-02 秘密与私有配置不落仓库
 *   NET-03 守卫豁免面最小化（app.ts 的豁免路由集合必须保持在登记范围内）
 *   NET-04 外部 PG 只读连接器断言
 *   NET-05 新路由必须同步宿主白名单与宿主测试（前缀→宿主文件映射）
 *   DA-01 语义内核单写权威锚点
 *   DA-02 失败不推进版本指针
 *   DA-03 幂等写入（on conflict + OPERATION_CONFLICT）
 *   DA-04 完整性错误码（DATA_RUN_UNAVAILABLE / DATA_INCOMPLETE）
 *   DA-05 通道 env fail-closed
 *   LINT-01..08 本轮审核缺陷的防复发锚点（KB 编码、缺失版本 404、安全头、编辑器返回、AI 员工白名单、数值 schema 版本、个人运行时健康检查、包装数据库取消错误）
 *   LOCK-01 共享 workspace 授权读必须使用 FOR KEY SHARE，写事务使用 NO KEY UPDATE
 *   REL-01 Conventional Commits
 *   REL-02 CI 门禁自检（ci.yml 结构、聚合 needs、§5 六命令；部署流程 ci_gate）
 *   REL-03 实现改动未伴随文档更新（警告级）
 *   QA-01 缺陷台账关闭规则（已修复/已关闭必须有可执行回归命令，且引用文件存在）
 *
 * 纯 Node ESM、零依赖、无网络访问。git 一律以 execFileSync 数组参数调用。
 */
import {execFileSync} from 'node:child_process';
import {readFileSync, readdirSync, existsSync, mkdtempSync, rmSync} from 'node:fs';
import {join, resolve, dirname, relative, sep} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {tmpdir} from 'node:os';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

// ---------------------------------------------------------------- 仓库根与 git

export function findRoot(start = process.cwd()) {
  let dir = resolve(start);
  for (;;) {
    if (existsSync(join(dir, '.git'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  let d = SCRIPT_DIR;
  for (;;) {
    if (existsSync(join(d, '.git'))) return d;
    const p = dirname(d);
    if (p === d) break;
    d = p;
  }
  throw new Error('未找到仓库根（.git 目录）。');
}

const ROOT = findRoot();
const REPO = (p) => join(ROOT, ...String(p).split('/'));
const rel = (p) => relative(ROOT, p).split(sep).join('/');

export function git(args) {
  try {
    return execFileSync('git', args, {cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024}).replace(/\r/g, '');
  } catch (err) {
    const detail = (err.stderr || err.message || '').toString().trim().split('\n')[0];
    throw new Error(`git ${args.slice(0, 2).join(' ')} 失败：${detail}`);
  }
}

// ---------------------------------------------------------------- 增量集合

export function resolveBase() {
  // CI push 事件注入基线（QUALITY_GATE_BASE），修复 origin/main==HEAD 时空跑。
  const envBase = (process.env.QUALITY_GATE_BASE || '').trim();
  if (envBase && !/^0+$/.test(envBase)) {
    try {
      git(['cat-file', '-e', `${envBase}^{commit}`]);
      return envBase;
    } catch (err) {
      throw new Error(`QUALITY_GATE_BASE（${envBase.slice(0, 12)}…）不是有效提交：${err.message.split('\n')[0]}`);
    }
  }
  const tried = [];
  for (const ref of ['origin/main', 'main']) {
    try {
      const out = git(['merge-base', ref, 'HEAD']).trim();
      if (out) return out;
      tried.push(`${ref}: merge-base 为空`);
    } catch (err) {
      tried.push(`${ref}: ${err.message}`);
    }
  }
  throw new Error(`无法计算合并基线（merge-base origin/main HEAD），请先执行 git fetch origin。\n${tried.join('\n')}`);
}

export function collectChanged(base) {
  const rows = [];
  const seen = new Set();
  const push = (status, path) => {
    if (!path || seen.has(path)) return;
    seen.add(path);
    rows.push({status, path});
  };
  // --no-renames：改名降级为 D+A，防止「已应用迁移被移出目录」漏检（MIG-02）。
  for (const line of git(['diff', '--no-renames', '--name-status', `${base}..HEAD`]).split('\n')) {
    if (!line) continue;
    const parts = line.split('\t');
    push(parts[0][0], parts[parts.length - 1]);
  }
  // 未提交的工作树改动（本地自测可见；CI 中为空集）
  for (const line of git(['diff', '--no-renames', '--name-status']).split('\n')) {
    if (!line) continue;
    const parts = line.split('\t');
    push(parts[0][0] === 'D' ? 'D' : 'M', parts[parts.length - 1]);
  }
  for (const line of git(['diff', '--no-renames', '--cached', '--name-status']).split('\n')) {
    if (!line) continue;
    const parts = line.split('\t');
    push(parts[0][0] === 'D' ? 'D' : 'M', parts[parts.length - 1]);
  }
  for (const line of git(['ls-files', '-o', '--exclude-standard']).split('\n')) {
    if (line) push('A', line);
  }
  return rows;
}

export function addedLines(base, file, status) {
  if (status === 'A' || status === 'R') {
    const full = REPO(file);
    if (!existsSync(full)) return [];
    return readFileSync(full, 'utf8').split(/\r?\n/);
  }
  const lines = [];
  for (const range of [`${base}..HEAD`, null]) {
    try {
      const args = range ? ['diff', range, '--', file] : ['diff', '--', file];
      for (const l of git(args).split(/\r?\n/)) {
        if (l.startsWith('+') && !l.startsWith('+++')) lines.push(l.slice(1));
      }
    } catch {
      /* 该范围不存在差异 */
    }
  }
  try {
    for (const l of git(['diff', '--cached', '--', file]).split(/\r?\n/)) {
      if (l.startsWith('+') && !l.startsWith('+++')) lines.push(l.slice(1));
    }
  } catch {
    /* 无暂存差异 */
  }
  return lines;
}

// ---------------------------------------------------------------- 纯辅助函数（可测）

export const COMMIT_RE = /^(feat|fix|docs|chore|refactor|test|perf|build|ci|style|revert)(\([a-z0-9._/-]+\))?!?: .+/;
export const ROLLBACK_RE = /^--\s*(?:Rollback|No-rollback|回滚)\s*:/im;

export const SECRET_RE = /sk-[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----/;
export const ASSIGN_SECRET_RE = /(?:^|[^\w.])(?:api[_-]?key|token|secret|password)\s*[:=]\s*['"][^'"]{8,}['"]/i;

/** 秘密检测前剥离行注释（保留 URL 与字符串内的 //）。 */
export function stripLineComments(line) {
  return line.replace(/(^|[^:"'])\/\/.*$/, '$1');
}

/** 剥离块注释 + 行注释（锚点检查用：注释里的锚点串不算实现证据）。 */
export function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .split(/\r?\n/)
    .map(stripLineComments)
    .join('\n');
}
export const PRIVATE_FILE_RE = /\.(?:env|pem|key|p12|jks)$/i;
export const PRIVATE_DIRS = ['shared', 'backend/.local'];
export function isPrivatePath(p) {
  return PRIVATE_FILE_RE.test(p) || PRIVATE_DIRS.some((dir) => p === dir || p.startsWith(`${dir}/`));
}
export const SECRET_EXEMPT_RE = [/(^|\/)tests?\//, /\.(?:test|spec)\.[^/]+$/, /fixture/i, /__snapshots__/];

export function isSecretExemptPath(p) {
  return SECRET_EXEMPT_RE.some((re) => re.test(p));
}

export const EGRESS_ALLOW = new Set([
  'ai/model-transport.ts',
  'data/http-transport.ts',
  'data/event-sink.ts',
  'data/source-operation-transport.ts',
  'data/postgres-transport.ts',
  'storage/object-store.ts',
  'identity/provider.ts',
  'recognition/transport.ts',
  'ontology-kernel/neo4j/client.ts',
]);

/** 登记豁免（不参与扫描）：R-B1 嵌入服务出站未收口，限期治理，见 docs/quality/technical-constraints.md §2。 */
export const EGRESS_EXEMPT = new Map([
  ['knowledge/embedding.ts', 'R-B1：嵌入服务出站未收口，登记豁免待治理'],
]);

export const EGRESS_PATTERNS = [
  [/from\s+['"](?:node:)?https?['"]/, 'import http/https'],
  [/require\(\s*['"](?:node:)?https?['"]\)/, 'require http/https'],
  [/(?:^|[^\w.])(?:fetch|fetcher)\s*\(/, 'fetch()'],
  [/(?:https?|httpRequest|httpsRequest)\.request\s*\(/, 'http(s).request()'],
  [/(?:^|[^\w.])(?:http|https)\.get\s*\(/, 'http(s).get()'],
  [/(?:^|[^\w.])(?:net|tls)\.connect\s*\(/, 'net/tls.connect()'],
  [/(?:^|[^\w.])createConnection\s*\(/, 'createConnection()'],
  [/(?:^|[^\w.])dgram\.createSocket\s*\(/, 'dgram.createSocket()'],
  [/new\s+WebSocket\s*\(/, 'new WebSocket()'],
  [/(?:^|[^\w.])globalThis\[['"]fetch['"]\]/, "globalThis['fetch']"],
  [/globalThis\.fetch\s*\(/, 'globalThis.fetch()'],
  [/import\s*\{[^}]*\b(axios|got|ofetch|node-fetch|undici)\b[^}]*\}\s*from/, 'fetch 库 import'],
];

/** 控制器路由 → 宿主前缀映射；长前缀优先匹配（语义双前缀先于本体主前缀）。 */
export const HOST_PREFIX_MAP = [
  ['/api/ontology/kernel', 'semantic-api-host.mjs'],
  ['/api/data/semantic', 'semantic-api-host.mjs'],
  ['/api/ontology', 'ontology-api-host.mjs'],
  ['/api/data', 'data-api-host.mjs'],
  ['/api/knowledge', 'knowledge-api-host.mjs'],
  ['/api/ai', 'ai-api-host.mjs'],
  ['/api/application', 'application-api-host.mjs'],
  ['/api/shared', 'shared-api-host.mjs'],
  ['/api/personal-ai', 'personal-ai-api-host.mjs'],
  ['/api/auth', 'account-auth-host.mjs'],
];

export function normalizePath(p) {
  const s = p.startsWith('/') ? p : `/${p}`;
  return s.replace(/\/+/g, '/');
}

/** 从控制器源码解析 (method, path) 集合；非控制器返回 null。支持字符串与 {path} 对象两种写法。 */
export function parseRoutes(content) {
  const cm = content.match(/@Controller\(\s*(?:(['"`])([^'"`]*)\1|{\s*path\s*:\s*(['"`])([^'"`]*)\3)/);
  if (!cm) return null;
  const base = normalizePath(cm[2] || cm[4] || '');
  const routes = [];
  for (const m of content.matchAll(/@(Get|Post|Put|Patch|Delete|All)\(\s*(?:['"`]([^'"`]*)['"`])?\s*(?:,[^)]*)?\s*\)/g)) {
    const sub = m[2] || '';
    const path = sub ? (sub.startsWith('/') ? base + sub : `${base}/${sub}`) : base;
    routes.push({method: m[1].toUpperCase(), path: normalizePath(path)});
  }
  return routes;
}

/** 从宿主文件提取路由模板（RegExp 字面量 + 字符串字面量，含 const 变量代入）。 */
export function extractTemplates(text) {
  let expanded = text;
  for (let i = 0; i < 3; i++) {
    const decls = new Map();
    for (const m of expanded.matchAll(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(['"])((?:\\.|[^'"])*)\2/g)) {
      decls.set(m[1], m[3]);
    }
    if (decls.size === 0) break;
    let changed = false;
    expanded = expanded.replace(/'((?:[^'\\]|\\.)*)'\s*\+\s*([A-Za-z_$][\w$]*)\s*\+\s*'((?:[^'\\]|\\.)*)'/g, (all, pre, name, post) => {
      if (decls.has(name)) { changed = true; return `'${pre}${decls.get(name)}${post}'`; }
      return all;
    });
    expanded = expanded.replace(/'((?:[^'\\]|\\.)*)'\s*\+\s*([A-Za-z_$][\w$]*)(?![\w$])/g, (all, pre, name) => {
      if (decls.has(name)) { changed = true; return `'${pre}${decls.get(name)}'`; }
      return all;
    });
    expanded = expanded.replace(/([A-Za-z_$][\w$]*)\s*\+\s*'((?:[^'\\]|\\.)*)'/g, (all, name, post) => {
      if (decls.has(name)) { changed = true; return `'${decls.get(name)}${post}'`; }
      return all;
    });
    expanded = expanded.replace(/\$\{([A-Za-z_$][\w$]*)\}/g, (all, name) => {
      if (decls.has(name)) { changed = true; return decls.get(name); }
      return all;
    });
    if (!changed) break;
  }
  const templates = [];
  for (const m of expanded.matchAll(/['"`]((?:\^)?\/[^'"`\n]{1,300})['"`]/g)) templates.push(m[1]);
  const masked = expanded.replace(/['"`](?:[^'"`\\\n]|\\.)*['"`]/g, ' ');
  for (const m of masked.matchAll(/\/(\\\/|[^/\n])+\/[a-z]*/g)) templates.push(m[0]);
  return templates;
}

export function normalizeTemplate(t) {
  let s = String(t).trim();
  if ((s.startsWith("'") && s.endsWith("'")) || (s.startsWith('"') && s.endsWith('"')) || (s.startsWith('`') && s.endsWith('`'))) {
    s = s.slice(1, -1);
  }
  if (s.startsWith('/')) {
    const m = s.match(/^\/([\s\S]*)\/([a-z]*)$/);
    if (m) s = m[1];
  }
  s = s.replace(/\\\//g, '/');
  if (s.startsWith('^')) s = s.slice(1);
  if (s.endsWith('$')) s = s.slice(0, -1);
  return s;
}

export function templateCovers(t, route) {
  const n = normalizeTemplate(t);
  if (!n) return false;
  if (n === route) return true;
  try {
    return new RegExp(`^${n}$`).test(route);
  } catch {
    return false;
  }
}

/** 最长前缀匹配；命中返回宿主文件名，未命中返回 undefined。 */
export function matchHostPrefix(path) {
  return HOST_PREFIX_MAP.find(([p]) => path.startsWith(p) && (path.length === p.length || path[p.length] === '/'));
}

export function manifestCheck(manifestPath, migrationsDir) {
  const problems = [];
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  } catch (err) {
    return {ok: false, detail: `manifest.json 无法解析：${err.message}`};
  }
  const declared = (manifest.files || []).map((f) => f.name);
  const dup = declared.filter((n, i) => declared.indexOf(n) !== i);
  if (dup.length) problems.push(`manifest 重复登记：${[...new Set(dup)].join(', ')}`);
  const onDisk = existsSync(migrationsDir) ? readdirSync(migrationsDir).filter((n) => n.endsWith('.sql')) : [];
  const missing = declared.filter((n) => !onDisk.includes(n));
  const extra = onDisk.filter((n) => !declared.includes(n));
  if (missing.length) problems.push(`清单声明但目录缺失：${missing.join(', ')}`);
  if (extra.length) problems.push(`目录存在但未登记：${extra.join(', ')}（新增迁移必须登记 manifest.json）`);
  if (problems.length) return {ok: false, detail: problems.join('；')};
  return {ok: true, detail: `manifest 与目录一致（${declared.length} 个迁移）`};
}

// ---------------------------------------------------------------- 缺陷台账（QA-01）

export const REGISTER_FILE = 'docs/quality/recurrence-register.md';

export function splitTableRow(line) {
  let text = line.trim();
  if (text.startsWith('|')) text = text.slice(1);
  if (text.endsWith('|')) text = text.slice(0, -1);
  return text.split('|').map((cell) => cell.trim());
}

/** 解析 docs/quality/recurrence-register.md 的「## 缺陷台账」表；返回 {columns, rows, error}。 */
export function parseDefectRegister(text) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const start = lines.findIndex((line) => line.trim() === '## 缺陷台账');
  if (start < 0) return {columns: [], rows: [], error: '缺少「## 缺陷台账」小节'};
  let columns = null;
  const rows = [];
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line.startsWith('## ')) break;
    if (!line.startsWith('|')) continue;
    const cells = splitTableRow(line);
    if (cells.every((cell) => /^:?-{2,}:?$/.test(cell))) continue;
    if (!columns) { columns = cells; continue; }
    const record = {};
    columns.forEach((name, index) => { record[name] = cells[index] ?? ''; });
    rows.push(record);
  }
  if (!columns) return {columns: [], rows: [], error: '缺陷台账表头缺失'};
  return {columns, rows};
}

const RUNNABLE_RE = /\b(?:npx|npm|node|tsx|pnpm|yarn)\b/;
const PATH_TOKEN_RE = /[A-Za-z0-9_./@-]*\/[A-Za-z0-9_./@-]+\.(?:test\.ts|test\.mjs|test\.js|mjs|ts|md|json|yml)/g;

/** 从回归命令里抽出被引用的仓库文件；`--prefix backend` 语境下 `tests/x.test.ts` 相对 backend/。 */
export function referencedFiles(command) {
  const tokens = new Set(String(command ?? '').match(PATH_TOKEN_RE) ?? []);
  return [...tokens];
}

/**
 * 校验台账：编号唯一、已修复/已关闭必须带可执行回归命令、命令引用的文件必须存在。
 * 返回 {problems, warnings}；problems 会让 QA-01 FAIL。
 */
export function analyzeDefectRegister(rows, {exists = () => true} = {}) {
  const problems = [];
  const warnings = [];
  const seen = new Set();
  const required = ['编号', '级别', '现象', '根因', '修复', '状态', '负责人'];
  for (const row of rows) {
    const id = row['编号'];
    if (!id) {
      problems.push('存在没有编号的台账行');
      continue;
    }
    if (seen.has(id)) problems.push(`编号重复：${id}`);
    seen.add(id);
    const missing = required.filter((name) => !row[name]);
    if (missing.length) problems.push(`${id} 缺少字段：${missing.join('、')}`);
    const status = row['状态'] ?? '';
    const command = row['防复发检查（命令）'] ?? '';
    const closed = /已关闭/.test(status);
    const fixed = /已修复/.test(status);
    if ((closed || fixed) && !command) {
      problems.push(`${id} 状态为「${status}」但没有回归检查命令，不得关闭`);
      continue;
    }
    if (closed && !RUNNABLE_RE.test(command)) {
      problems.push(`${id} 已关闭但回归命令不是可执行命令（需 npx/npm/node/tsx）`);
    }
    if (!command) {
      warnings.push(`${id}（${status || '状态未知'}）还没有回归检查命令，建议先补红用例`);
      continue;
    }
    for (const token of referencedFiles(command)) {
      if (exists(token) || exists(`backend/${token}`)) continue;
      problems.push(`${id} 回归命令引用的文件不存在：${token}`);
    }
  }
  return {problems, warnings};
}

// ---------------------------------------------------------------- 检查实现

function walkFiles(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, {withFileTypes: true})) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, out);
    else out.push(full);
  }
  return out;
}

function checkMIG01() {
  const r = manifestCheck(REPO('backend/migrations/manifest.json'), REPO('backend/migrations'));
  return {id: 'MIG-01', name: '迁移清单权威', status: r.ok ? 'pass' : 'fail', detail: r.detail};
}

function checkMIG02(changed) {
  const hits = changed.filter((c) => /^backend\/migrations\/[^/]+\.sql$/.test(c.path) && ['M', 'D', 'R'].includes(c.status));
  if (hits.length) return {id: 'MIG-02', name: '已应用迁移不可变', status: 'fail', detail: `改动已登记迁移：${hits.map((h) => `${h.status} ${h.path}`).join('；')}`};
  return {id: 'MIG-02', name: '已应用迁移不可变', status: 'pass', detail: '无迁移被修改/删除/重命名'};
}

function checkMIG03(base, changed) {
  const added = changed.filter((c) => c.status === 'A' && /^backend\/migrations\/[^/]+\.sql$/.test(c.path));
  if (!added.length) return {id: 'MIG-03', name: '新增迁移回滚标记', status: 'pass', detail: '无新增迁移'};
  const bad = [];
  for (const {path} of added) {
    const content = readFileSync(REPO(path), 'utf8');
    if (!ROLLBACK_RE.test(content)) bad.push(path);
  }
  if (bad.length) return {id: 'MIG-03', name: '新增迁移回滚标记', status: 'fail', detail: `缺少回滚标记（-- Rollback: / -- No-rollback: / -- 回滚:）：${bad.join('；')}`};
  return {id: 'MIG-03', name: '新增迁移回滚标记', status: 'pass', detail: `${added.length} 个新增迁移均有回滚标记`};
}

function checkNET01() {
  const srcRoot = REPO('backend/src');
  const hits = [];
  for (const file of walkFiles(srcRoot)) {
    if (!file.endsWith('.ts')) continue;
    const r = rel(file).replace(/^backend[\\/]src[\\/]/, '');
    if (EGRESS_ALLOW.has(r) || EGRESS_EXEMPT.has(r)) continue;
    const lines = stripComments(readFileSync(file, 'utf8')).split(/\r?\n/);
    lines.forEach((line, i) => {
      for (const [re, label] of EGRESS_PATTERNS) {
        if (re.test(line)) hits.push(`${r}:${i + 1}（${label}）`);
      }
    });
  }
  const exemptNote = [...EGRESS_EXEMPT.entries()].map(([f, why]) => `${f}（${why}）`).join('；');
  if (hits.length) {
    return {id: 'NET-01', name: '出站收口', status: 'fail', detail: `未登记的网络原语：${[...new Set(hits)].slice(0, 10).join('；')}`};
  }
  return {id: 'NET-01', name: '出站收口', status: 'pass', detail: `全部出站调用均在登记清单内（豁免：${exemptNote || '无'}）`};
}

function checkNET02(base, changed) {
  const problems = [];
  for (const {status, path} of changed) {
    if (status === 'D' || status === 'R') continue;
    if (isSecretExemptPath(path)) continue;
    if (isPrivatePath(path)) {
      problems.push(`${path}（私有配置/凭据文件不得入库）`);
      continue;
    }
    const lines = addedLines(base, path, status);
    if (!lines.length) continue;
    // 行注释 + 块注释均剥离后再扫描，避免注释中的示例密钥误报。
    const stripped = stripComments(lines.join('\n')).split('\n');
    stripped.forEach((cleaned, i) => {
      const raw = (lines[i] || '').trim();
      if (SECRET_RE.test(cleaned)) problems.push(`${path}:${i + 1} ${raw.slice(0, 80)}`);
      else if (ASSIGN_SECRET_RE.test(cleaned)) problems.push(`${path}:${i + 1} ${raw.slice(0, 80)}`);
    });
  }
  if (problems.length) return {id: 'NET-02', name: '秘密与私有配置', status: 'fail', detail: problems.slice(0, 8).join('；')};
  return {id: 'NET-02', name: '秘密与私有配置', status: 'pass', detail: '新增内容无秘密/私有配置入库'};
}

function checkNET03(base, changed) {
  const file = 'backend/src/app.ts';
  if (!changed.some((c) => c.path === file)) return {id: 'NET-03', name: '守卫豁免面', status: 'pass', detail: '未修改 app.ts'};
  const content = stripComments(readFileSync(REPO(file), 'utf8'));
  const anchors = ["timingSafeEqual(", "request.url==='/health'", "'/api/internal/dsh/feature'", "'Bearer '"];
  const missing = anchors.filter((a) => !content.includes(a));
  if (missing.length) return {id: 'NET-03', name: '守卫豁免面', status: 'fail', detail: `守卫锚点缺失：${missing.join('、')}`};
  const exempt = new Set(['/health', '/api/internal/dsh/feature', '/api/internal/dsh/version']);
  const bad = [];
  for (const line of addedLines(base, file, 'M')) {
    for (const m of line.matchAll(/request\.url\s*===?\s*['"`]([^'"`]+)['"`]/g)) {
      if (!exempt.has(m[1])) bad.push(m[1]);
    }
  }
  if (bad.length) return {id: 'NET-03', name: '守卫豁免面', status: 'fail', detail: `新增豁免路由未登记：${[...new Set(bad)].join('、')}`};
  return {id: 'NET-03', name: '守卫豁免面', status: 'pass', detail: '守卫豁免面保持登记范围内'};
}

function checkNET04(base, changed) {
  const file = 'backend/src/data/postgres-transport.ts';
  if (!changed.some((c) => c.path === file)) return {id: 'NET-04', name: '外部 PG 只读连接器', status: 'pass', detail: '未修改 postgres-transport.ts'};
  const content = stripComments(readFileSync(REPO(file), 'utf8'));
  const anchors = ['default_transaction_read_only', 'DATA_POSTGRES_NOT_READ_ONLY'];
  const missing = anchors.filter((a) => !content.includes(a));
  if (missing.length) return {id: 'NET-04', name: '外部 PG 只读连接器', status: 'fail', detail: `只读断言锚点缺失：${missing.join('、')}`};
  return {id: 'NET-04', name: '外部 PG 只读连接器', status: 'pass', detail: '只读连接与强制断言均在位'};
}

function checkNET05(base, changed) {
  // R（改名）按 A 处理：检查新路径，防止改名绕过。
  const controllers = changed.filter((c) => ['A', 'M', 'R'].includes(c.status) && /^backend\/src\/.*\.ts$/.test(c.path));
  const problems = [];
  let newRouteCount = 0;
  for (const {status, path} of controllers) {
    const curText = existsSync(REPO(path)) ? readFileSync(REPO(path), 'utf8') : '';
    const cur = parseRoutes(curText);
    if (!cur) continue;
    let old = [];
    if (status === 'M') {
      try {
        old = parseRoutes(git(['show', `${base}:${path}`])) || [];
      } catch {
        old = [];
      }
    }
    const oldKeys = new Set(old.map((r) => `${r.method} ${r.path}`));
    for (const route of cur) {
      if (oldKeys.has(`${route.method} ${route.path}`)) continue;
      newRouteCount++;
      if (!route.path.startsWith('/api/')) continue; // health/metrics 等非业务路由豁免
      if (route.path.startsWith('/api/internal')) continue;
      const hit = matchHostPrefix(route.path);
      if (!hit) {
        problems.push(`${route.method} ${route.path}：前缀未登记宿主映射`);
        continue;
      }
      const [prefix, hostFile] = hit;
      const remaining = route.path.slice(prefix.length);
      const hostPath = REPO(`integrations/dsh-workbench/src/${hostFile}`);
      const hostText = existsSync(hostPath) ? readFileSync(hostPath, 'utf8') : '';
      const templates = extractTemplates(hostText);
      const covered = templates.some((t) => templateCovers(t, remaining));
      if (!covered) problems.push(`${route.method} ${route.path}：${hostFile} 白名单未覆盖 ${remaining}`);
      const testDir = REPO('integrations/dsh-workbench/test');
      const tests = existsSync(testDir)
        ? readdirSync(testDir).filter((n) => n.endsWith('.test.mjs')).map((n) => readFileSync(join(testDir, n), 'utf8')).join('\n')
        : '';
      const staticPrefix = remaining.split(':')[0];
      if (!(tests.includes(remaining) || tests.includes(staticPrefix))) {
        problems.push(`${route.method} ${route.path}：宿主测试未覆盖 ${remaining}`);
      }
    }
  }
  if (problems.length) return {id: 'NET-05', name: '新路由宿主同步', status: 'fail', detail: problems.slice(0, 8).join('；')};
  return {id: 'NET-05', name: '新路由宿主同步', status: 'pass', detail: newRouteCount ? `检测到 ${newRouteCount} 条新路由，均已在宿主白名单与宿主测试同步` : '无新增路由'};
}

export const ANCHOR_CHECKS = [
  {id: 'DA-01', name: '语义内核单写权威', file: 'backend/src/ontology/repository.ts', anchors: ['assertLegacyWritable', 'kernelMode']},
  {id: 'DA-02', name: '失败不推进版本指针', file: 'backend/src/data/integration-runs.ts', anchors: ['run.checkpoint.done', 'DATA_RUN_INCOMPLETE', 'current_run_id']},
  {id: 'DA-03', name: '幂等写入', file: 'backend/src/recognition/repository.ts', anchors: ['on conflict (workspace_id,task_id,request_id) do nothing', 'OPERATION_CONFLICT']},
  {id: 'DA-04a', name: '完整性（数据运行不可用）', file: 'backend/src/data/repository.ts', anchors: ['DATA_RUN_UNAVAILABLE']},
  {id: 'DA-04b', name: '完整性（边界数据不完整）', file: 'backend/src/ontology/bound-data.ts', anchors: ['DATA_INCOMPLETE']},
  {id: 'DA-05a', name: '通道 fail-closed（adoption）', file: 'backend/src/recognition/kernel-first-adoption.ts', anchors: ['channel configuration invalid.']},
  {id: 'DA-05b', name: '通道 fail-closed（registration）', file: 'backend/src/data/kernel-first-registration.ts', anchors: ['channel configuration invalid.']},
];

/** 本轮审核发现并修复的缺陷，用锚点门禁防止实现被悄悄删回。 */
export const LINT_RULES = [
  {id: 'LINT-01', name: '知识库拒绝无法解码字符', file: 'backend/src/knowledge/repository.ts', anchors: ["'\\uFFFD'", "'INVALID_ENCODING'"]},
  {id: 'LINT-02', name: '缺失本体版本必须 404', file: 'backend/src/ontology-kernel/controller.ts', anchors: ['value===null', "'MODEL_NOT_FOUND'"]},
  {id: 'LINT-03', name: 'API 安全响应头', file: 'backend/src/app.ts', anchors: ["reply.header('X-Content-Type-Options','nosniff')", "reply.header('Cache-Control','no-store')"]},
  {id: 'LINT-04a', name: '本体编辑器关闭语义', file: 'frontend/packages/workbench/src/features/ontology/kernel/workspace-state.ts', anchors: ['closeEditor()']},
  {id: 'LINT-04b', name: '本体工作台返回按钮', file: 'frontend/packages/workbench/src/features/ontology/kernel/workbench/OntologyWorkbenchEditor.tsx', anchors: ['返回本体列表', 'session.closeEditor()']},
  {id: 'LINT-05', name: 'AI 员工宿主白名单', file: 'integrations/dsh-workbench/src/ai-api-host.mjs', anchors: ["/^\\/employees$/"]},
  {id: 'LINT-06', name: '动作执行与身份运行时允许数值 schema 版本', file: 'backend/src/ontology-kernel/controller.ts', anchors: ["['execution','runtime'].includes", "typeof item==='number'"]},
  {id: 'LINT-07', name: '个人运行时健康检查探测实际桥接地址', file: 'integrations/dsh-workbench/personal-runtime/Dockerfile', anchors: ['!item.internal', 'net.connect(3080,address)']},
  {id: 'LINT-08', name: '包装后的数据库取消错误必须按可重试状态映射', file: 'backend/src/app.ts', anchors: ['DATABASE_BUSY_CODES', "current=(current as {cause?:unknown}).cause"]},
];

function checkLOCK01() {
  const files = walkFiles(REPO('backend/src')).filter((file) => file.endsWith('.ts'));
  const bad = files.filter((file) => /metaontoos_shared\.workspaces[\s\S]{0,200}?for\s+share\b/.test(stripComments(readFileSync(file, 'utf8'))));
  const writer = stripComments(readFileSync(REPO('backend/src/shared/repository.ts'), 'utf8'));
  const hasWriterLock = writer.includes("for('no key update')");
  return [{
    id: 'LOCK-01',
    name: '共享工作区授权读使用 FOR KEY SHARE',
    status: bad.length || !hasWriterLock ? 'fail' : 'pass',
    detail: bad.length
      ? `仍有 FOR SHARE 授权读：${bad.map((file) => relative(REPO('.'), file)).join('、')}`
      : hasWriterLock ? '授权读使用 FOR KEY SHARE，写事务使用 NO KEY UPDATE' : 'shared/repository.ts 写事务缺少 NO KEY UPDATE',
  }];
}

function checkLINT(changed) {
  const results = [];
  for (const {id, name, file, anchors} of LINT_RULES) {
    if (!changed.some((c) => c.path === file)) {
      results.push({id, name, status: 'pass', detail: `未修改 ${file}`});
      continue;
    }
    if (!existsSync(REPO(file))) {
      results.push({id, name, status: 'fail', detail: `${file} 不存在（锚点路径登记错误）`});
      continue;
    }
    const content = stripComments(readFileSync(REPO(file), 'utf8'));
    const missing = anchors.filter((a) => !content.includes(a));
    if (missing.length) {
      results.push({id, name, status: 'fail', detail: `${file} 锚点缺失：${missing.join('、')}`});
    } else {
      results.push({id, name, status: 'pass', detail: `${file} 锚点均在位`});
    }
  }
  return results;
}

function checkDA(base, changed) {
  const results = [];
  for (const {id, name, file, anchors} of ANCHOR_CHECKS) {
    if (!changed.some((c) => c.path === file)) {
      results.push({id, name, status: 'pass', detail: `未修改 ${file}`});
      continue;
    }
    if (!existsSync(REPO(file))) {
      results.push({id, name, status: 'fail', detail: `${file} 不存在（锚点路径登记错误）`});
      continue;
    }
    const content = stripComments(readFileSync(REPO(file), 'utf8'));
    const missing = anchors.filter((a) => !content.includes(a));
    if (missing.length) {
      results.push({id, name, status: 'fail', detail: `${file} 锚点缺失：${missing.join('、')}`});
    } else {
      results.push({id, name, status: 'pass', detail: `${file} 锚点均在位`});
    }
  }
  return results;
}

function checkREL01(base) {
  const subjects = git(['log', '--no-merges', '--format=%s', `${base}..HEAD`]).split('\n').filter(Boolean);
  if (!subjects.length) return {id: 'REL-01', name: 'Conventional Commits', status: 'pass', detail: '无新提交'};
  const bad = subjects.filter((s) => !COMMIT_RE.test(s) && !/^Revert\s+"/.test(s));
  if (bad.length) return {id: 'REL-01', name: 'Conventional Commits', status: 'fail', detail: `不符合规范：${bad.slice(0, 5).map((s) => `“${s}”`).join('；')}`};
  return {id: 'REL-01', name: 'Conventional Commits', status: 'pass', detail: `${subjects.length} 条提交全部合规`};
}

const CI_JOBS = ['workflow-validation', 'source', 'prototype-browser', 'platform-browser', 'quality-gate'];
const CI_COMMANDS = [
  'npm run typecheck --prefix backend',
  'npm test --prefix backend',
  'npm run test:db --prefix backend',
  'node --test',
  'npm run typecheck --prefix integrations/dsh-workbench',
  'npm run build --prefix frontend',
];

/** 纯函数：解析 ci.yml 文本（LF），返回 {problems, jobs}。可单测。 */
export function analyzeCiYaml(text) {
  const normalized = text.replace(/\r\n/g, '\n');
  const problems = [];
  const jobRe = /^  ([A-Za-z0-9_-]+):\s*$/gm;
  const spans = [];
  let m;
  while ((m = jobRe.exec(normalized)) !== null) spans.push({name: m[1], start: m.index});
  const jobs = new Map();
  spans.forEach((s, i) => {
    const end = i + 1 < spans.length ? spans[i + 1].start : normalized.length;
    jobs.set(s.name, normalized.slice(s.start, end));
  });
  for (const name of CI_JOBS) {
    if (!jobs.has(name)) problems.push(`ci.yml 缺少 job：${name}`);
  }
  const ciJob = jobs.get('ci');
  if (!ciJob) {
    problems.push('ci.yml 缺少聚合 job：ci');
  } else {
    const needsSection = (ciJob.match(/needs:[\s\S]*/) || [''])[0];
    for (const name of CI_JOBS) {
      if (!new RegExp(`\\b${name}\\b`).test(needsSection)) {
        problems.push(`ci 聚合 job 的 needs 未包含 ${name}`);
      }
    }
  }
  for (const cmd of CI_COMMANDS) {
    if (!normalized.includes(cmd)) problems.push(`ci.yml 缺少质量命令：${cmd}`);
  }
  return {problems, jobs};
}

function checkREL02() {
  const ciFile = '.github/workflows/ci.yml';
  const deployFile = '.github/workflows/tencent-deploy.yml';
  const problems = [];
  if (existsSync(REPO(ciFile))) {
    problems.push(...analyzeCiYaml(readFileSync(REPO(ciFile), 'utf8')).problems);
  } else {
    problems.push('ci.yml 不存在');
  }
  if (existsSync(REPO(deployFile))) {
    if (!readFileSync(REPO(deployFile), 'utf8').includes('ci_gate.py')) {
      problems.push('部署流程未引用 ci_gate.py（同 SHA 发布核对）');
    }
  } else {
    problems.push('tencent-deploy.yml 不存在');
  }
  if (problems.length) return {id: 'REL-02', name: 'CI 门禁自检', status: 'fail', detail: problems.join('；')};
  return {id: 'REL-02', name: 'CI 门禁自检', status: 'pass', detail: 'CI 结构、聚合 needs 与质量命令完整'};
}

function checkREL03(changed) {
  const implDirs = ['backend/src/', 'integrations/dsh-workbench/src/', 'frontend/packages/'];
  const implChanged = changed.some((c) => implDirs.some((d) => c.path.startsWith(d)));
  const docsChanged = changed.some((c) => c.path.startsWith('docs/'));
  const detail = [];
  if (implChanged && !docsChanged) {
    detail.push('有实现改动但 docs/ 未更新（迭代需同步计划/交付记录）');
  }
  if (implChanged) {
    detail.push(...checkMockKeywords(changed));
  }
  if (detail.length) return {id: 'REL-03', name: '实现与文档同步', status: 'warn', detail: detail.join('；')};
  return {id: 'REL-03', name: '实现与文档同步', status: 'pass', detail: implChanged ? '实现改动伴随文档更新' : '无实现改动或已同步'};
}

function checkQA01() {
  const file = REPO(REGISTER_FILE);
  if (!existsSync(file)) {
    return {id: 'QA-01', name: '缺陷台账关闭规则', status: 'fail', detail: `${REGISTER_FILE} 不存在（防复发台账缺失）`};
  }
  const parsed = parseDefectRegister(readFileSync(file, 'utf8'));
  if (parsed.error) return {id: 'QA-01', name: '缺陷台账关闭规则', status: 'fail', detail: parsed.error};
  if (!parsed.rows.length) return {id: 'QA-01', name: '缺陷台账关闭规则', status: 'fail', detail: '缺陷台账没有任何缺陷行'};
  const {problems, warnings} = analyzeDefectRegister(parsed.rows, {exists: (p) => existsSync(REPO(p))});
  if (problems.length) {
    return {id: 'QA-01', name: '缺陷台账关闭规则', status: 'fail', detail: problems.slice(0, 5).join('；')};
  }
  if (warnings.length) {
    return {id: 'QA-01', name: '缺陷台账关闭规则', status: 'warn', detail: warnings.slice(0, 5).join('；')};
  }
  return {id: 'QA-01', name: '缺陷台账关闭规则', status: 'pass', detail: `${parsed.rows.length} 条缺陷均有编号/状态/负责人，已修复项带可执行回归命令`};
}

/** C-C10 正式路径禁 mock 回退：新增实现代码中出现 mock 关键词即告警（非失败，需人工确认）。 */
function checkMockKeywords(changed) {
  const hits = new Set();
  const mockRe = /\b(?:mock|mocked|mocking|mockup|stubbed|stub\s+implementation)\b/i;
  for (const {status, path} of changed) {
    if (!/^backend\/src\/.*\.ts$/.test(path)) continue;
    if (isSecretExemptPath(path)) continue;
    const lines = addedLines('HEAD', path, status);
    for (const line of lines) {
      if (mockRe.test(stripComments(line))) hits.add(`${path}`);
    }
  }
  return hits.size ? [`疑似 mock 回退（C-C10，需人工确认）：${[...hits].join('、')}`] : [];
}

// ---------------------------------------------------------------- 主流程

export function runChecks() {
  const base = resolveBase();
  const changed = collectChanged(base);
  const results = [
    checkMIG01(),
    checkMIG02(changed),
    checkMIG03(base, changed),
    checkNET01(),
    checkNET02(base, changed),
    checkNET03(base, changed),
    checkNET04(base, changed),
    checkNET05(base, changed),
    ...checkDA(base, changed),
    ...checkLOCK01(),
    ...checkLINT(changed),
    checkREL01(base),
    checkREL02(),
    checkQA01(),
    checkREL03(changed),
  ];
  return {base, results};
}

export function printResults(results) {
  let failed = 0;
  let warned = 0;
  for (const r of results) {
    const tag = r.status === 'fail' ? 'FAIL' : r.status === 'warn' ? 'WARN' : 'PASS';
    console.log(`[${tag}] ${r.id} ${r.name} — ${r.detail}`);
    if (r.status === 'fail') failed++;
    if (r.status === 'warn') warned++;
  }
  const passed = results.length - failed - warned;
  console.log(`\n共 ${results.length} 项检查：通过 ${passed}，警告 ${warned}，失败 ${failed}。`);
  return {failed, warned};
}

if (isMain) {
  try {
    const {base, results} = runChecks();
    console.log(`合并基线：${base}`);
    const {failed} = printResults(results);
    process.exit(failed ? 1 : 0);
  } catch (err) {
    console.error(`[ERROR] ${err.message}`);
    process.exit(2);
  }
}
