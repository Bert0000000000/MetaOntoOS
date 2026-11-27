import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, writeFileSync, rmSync, mkdirSync, existsSync} from 'node:fs';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {
  COMMIT_RE,
  ROLLBACK_RE,
  SECRET_RE,
  ASSIGN_SECRET_RE,
  stripLineComments,
  stripComments,
  isSecretExemptPath,
  isPrivatePath,
  parseRoutes,
  normalizePath,
  matchHostPrefix,
  normalizeTemplate,
  templateCovers,
  extractTemplates,
  manifestCheck,
  analyzeCiYaml,
  ANCHOR_CHECKS,
  LINT_RULES,
} from '../quality-gate.mjs';

test('Conventional Commits 正则接受规范提交', () => {
  assert.match('feat(data): add connector registry', COMMIT_RE);
  assert.match('fix(ontology)!: breaking kernel change', COMMIT_RE);
  assert.match('ci(quality): add merge quality gate', COMMIT_RE);
  assert.match('docs: update runbook', COMMIT_RE);
});

test('Conventional Commits 正则拒绝不规范提交', () => {
  assert.doesNotMatch('Add quality gate', COMMIT_RE);
  assert.doesNotMatch('WIP', COMMIT_RE);
  assert.doesNotMatch('feat:缺少空格', COMMIT_RE);
  assert.doesNotMatch('Feature(data): x', COMMIT_RE);
});

test('回滚标记正则要求固定前缀，不误匹配说明文字', () => {
  assert.match('-- Rollback: drop table x;', ROLLBACK_RE);
  assert.match('-- No-rollback: 数据迁移，不可回滚', ROLLBACK_RE);
  assert.match('-- 回滚: restore grants', ROLLBACK_RE);
  assert.doesNotMatch('-- this migration cannot be rolled back', ROLLBACK_RE);
});

test('秘密正则命中真实形态', () => {
  assert.match('const key = "sk-ABCDEFGHIJKLMNOPQRSTUVWXYZ123";', SECRET_RE);
  assert.match('accessKeyId=AKIAIOSFODNN7EXAMPLE', SECRET_RE);
  assert.match('-----BEGIN PRIVATE KEY-----', SECRET_RE);
  assert.doesNotMatch('const url = "https://example.com/sk-not-a-secret";', SECRET_RE);
});

test('赋值型秘密检测要求至少 8 字符字面量', () => {
  assert.match(`const token = "abcdefghijklmn";`, ASSIGN_SECRET_RE);
  assert.match(`password: "s3cret-value-1"`, ASSIGN_SECRET_RE);
  assert.doesNotMatch(`const token = "abc";`, ASSIGN_SECRET_RE);
  assert.doesNotMatch(`config.apiToken`, ASSIGN_SECRET_RE);
  assert.doesNotMatch(stripLineComments(`// token = "not-a-real-assignment"`), ASSIGN_SECRET_RE);
  assert.equal(stripLineComments('const url = "https://api.deepseek.com"; // note'), 'const url = "https://api.deepseek.com"; ');
});

test('秘密检查路径豁免', () => {
  assert.equal(isSecretExemptPath('backend/tests/repository.test.ts'), true);
  assert.equal(isSecretExemptPath('frontend/packages/workbench/tests/fixture/a.ts'), true);
  assert.equal(isSecretExemptPath('scripts/tests/quality-gate.test.mjs'), true);
  assert.equal(isSecretExemptPath('backend/src/data/repository.ts'), false);
});

test('私有路径只匹配仓库根 shared 与 backend/.local', () => {
  assert.equal(isPrivatePath('shared/private.json'), true);
  assert.equal(isPrivatePath('backend/.local/runtime-config.json'), true);
  assert.equal(isPrivatePath('backend/.env'), true);
  assert.equal(isPrivatePath('backend/src/shared/history-diff.ts'), false);
  assert.equal(isPrivatePath('frontend/packages/workbench/src/features/shared/SharedPage.tsx'), false);
  assert.equal(isPrivatePath('shared.ts'), false);
});

test('控制器路由解析与路径归一化', () => {
  const src = `
@Controller('api/data/assets')
export class AssetsController {
  @Get(':id')
  get() {}
  @Post()
  create() {}
  @All('bulk')
  all() {}
}`;
  const routes = parseRoutes(src);
  assert.deepEqual(routes, [
    {method: 'GET', path: '/api/data/assets/:id'},
    {method: 'POST', path: '/api/data/assets'},
    {method: 'ALL', path: '/api/data/assets/bulk'},
  ]);
  assert.equal(parseRoutes('export class NotAController {}'), null);
  assert.equal(normalizePath('api/data//assets'), '/api/data/assets');
});

test('宿主前缀最长匹配', () => {
  assert.equal(matchHostPrefix('/api/ontology/kernel/models')[1], 'semantic-api-host.mjs');
  assert.equal(matchHostPrefix('/api/data/semantic/objects')[1], 'semantic-api-host.mjs');
  assert.equal(matchHostPrefix('/api/ontology/objects')[1], 'ontology-api-host.mjs');
  assert.equal(matchHostPrefix('/api/data/assets')[1], 'data-api-host.mjs');
  assert.equal(matchHostPrefix('/api/internal/dsh/feature'), undefined);
});

test('模板归一化与覆盖判定', () => {
  assert.equal(normalizeTemplate('/^\\/records$/'), '/records');
  assert.equal(normalizeTemplate("'^/records$'"), '/records');
  assert.ok(templateCovers('/^\\/records$/', '/records'));
  assert.ok(templateCovers("'^/integration/schedules/[a-f0-9]{64}/cancel$'", '/integration/schedules/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/cancel'));
  assert.ok(templateCovers("'/resources/[1-9][0-9]*'", '/resources/42'));
  assert.ok(!templateCovers("'/records'", '/records/other'));
  assert.ok(!templateCovers("'/records'", '/other'));
});

test('宿主模板提取含 const 变量代入', () => {
  const src = `const uuid='[a-f0-9]{64}';
const METHODS=[[new RegExp('^/integration/backfills/'+uuid+'$'),['GET']],[/^\\/resources\\/[1-9][0-9]*$/,['GET']]];`;
  const templates = extractTemplates(src);
  const norm = templates.map(normalizeTemplate);
  assert.ok(norm.includes('/integration/backfills/[a-f0-9]{64}'));
  assert.ok(norm.includes('/resources/[1-9][0-9]*'));
});

test('manifestCheck 一致/缺失/未登记三种情形', () => {
  const dir = mkdtempSync(join(tmpdir(), 'qg-manifest-'));
  try {
    const migrations = join(dir, 'migrations');
    mkdirSync(migrations);
    writeFileSync(join(migrations, '0001_a.sql'), '-- Rollback: x');
    writeFileSync(join(migrations, '0002_b.sql'), '-- No-rollback: y');
    const manifestPath = join(dir, 'manifest.json');
    writeFileSync(manifestPath, JSON.stringify({version: 1, files: [{name: '0001_a.sql', groups: ['a']}, {name: '0002_b.sql', groups: ['b']}]}));
    assert.equal(manifestCheck(manifestPath, migrations).ok, true);

    rmSync(join(migrations, '0002_b.sql'));
    assert.match(manifestCheck(manifestPath, migrations).detail, /目录存在但未登记|清单声明但目录缺失/);

    writeFileSync(join(migrations, '0002_b.sql'), '-- x');
    writeFileSync(manifestPath, JSON.stringify({version: 1, files: [{name: '0001_a.sql', groups: ['a']}, {name: '0001_a.sql', groups: ['b']}]}));
    assert.match(manifestCheck(manifestPath, migrations).detail, /重复登记/);
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
});

test('stripComments 剥离行注释与块注释', () => {
  assert.equal(stripComments('const a = 1; // token = "abcdefgh"'), 'const a = 1; ');
  assert.equal(stripComments('/* sk-ABCDEFGHIJKLMNOPQRSTUVWXYZ123 */\nconst b = 2;'), ' \nconst b = 2;');
  assert.equal(stripComments('const url = "https://api.deepseek.com"; // note'), 'const url = "https://api.deepseek.com"; ');
});

test('parseRoutes 支持 {path} 对象形式', () => {
  const src = `@Controller({ path: 'api/data/ops' })
export class OpsController {
  @Get('ping')
  ping() {}
}`;
  assert.deepEqual(parseRoutes(src), [{method: 'GET', path: '/api/data/ops/ping'}]);
});

test('ANCHOR_CHECKS 登记的文件全部存在（防死检查）', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  for (const {id, file} of ANCHOR_CHECKS) {
    assert.equal(existsSync(join(root, ...file.split('/'))), true, `${id} 锚点文件不存在：${file}`);
  }
});

test('LINT_RULES 登记的文件全部存在（防死检查）', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  for (const {id, file} of LINT_RULES) {
    assert.equal(existsSync(join(root, ...file.split('/'))), true, `${id} 锚点文件不存在：${file}`);
  }
});

test('analyzeCiYaml：完整结构通过', () => {
  const yaml = [
    'on:',
    '  push:',
    '    branches: [main]',
    'jobs:',
    '  workflow-validation:',
    '    name: wv',
    '  source:',
    '    name: s',
    '    steps:',
    '      - run: npm run typecheck --prefix backend',
    '      - run: npm test --prefix backend',
    '      - run: npm run test:db --prefix backend',
    '      - run: node --test scripts/tests/quality-gate.test.mjs',
    '      - run: npm run typecheck --prefix integrations/dsh-workbench',
    '      - run: npm run build --prefix frontend',
    '  prototype-browser:',
    '    name: pb',
    '  platform-browser:',
    '    name: plb',
    '  quality-gate:',
    '    name: qg',
    '  ci:',
    '    needs: [workflow-validation, source, prototype-browser, platform-browser, quality-gate]',
    '    runs-on: ubuntu-24.04',
    '  after-ci:',
    '    needs: [quality-gate]',
    '',
  ].join('\n');
  const {problems} = analyzeCiYaml(yaml);
  assert.deepEqual(problems, []);
});

test('analyzeCiYaml：块序列 needs 合法、CRLF 兼容', () => {
  const yaml = [
    'jobs:',
    '  ci:',
    '    needs:',
    '      - workflow-validation',
    '      - source',
    '      - prototype-browser',
    '      - platform-browser',
    '      - quality-gate',
    '  quality-gate:',
    '    name: qg',
    '  source:',
    '    steps:',
    '      - run: npm run typecheck --prefix backend',
    '      - run: npm test --prefix backend',
    '      - run: npm run test:db --prefix backend',
    '      - run: node --test',
    '      - run: npm run typecheck --prefix integrations/dsh-workbench',
    '      - run: npm run build --prefix frontend',
    '  workflow-validation:',
    '    name: wv',
    '  prototype-browser:',
    '    name: pb',
    '  platform-browser:',
    '    name: plb',
    '',
  ].join('\r\n');
  const {problems} = analyzeCiYaml(yaml);
  assert.deepEqual(problems, []);
});

test('analyzeCiYaml：后续 job 的 needs 不能冒充聚合 needs', () => {
  const yaml = [
    'jobs:',
    '  ci:',
    '    needs: [workflow-validation, source]',
    '    runs-on: ubuntu-24.04',
    '  after-ci:',
    '    needs: [quality-gate]',
    '  source:',
    '    steps:',
    '      - run: npm run typecheck --prefix backend',
    '  quality-gate:',
    '    name: qg',
    '',
  ].join('\n');
  const {problems} = analyzeCiYaml(yaml);
  assert.ok(problems.some((p) => /needs 未包含/.test(p)), `应报 needs 缺失：${problems.join('；')}`);
});

test('analyzeCiYaml：缺 ci 聚合 job 直接失败', () => {
  const yaml = [
    'jobs:',
    '  source:',
    '    steps:',
    '      - run: npm run typecheck --prefix backend',
    '  quality-gate:',
    '    name: qg',
    '',
  ].join('\n');
  const {problems} = analyzeCiYaml(yaml);
  assert.ok(problems.some((p) => p.includes('聚合 job')), `应报缺少聚合 job：${problems.join('；')}`);
});
