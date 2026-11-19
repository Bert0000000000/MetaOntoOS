import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, writeFileSync, rmSync, mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {
  COMMIT_RE,
  ROLLBACK_RE,
  SECRET_RE,
  ASSIGN_SECRET_RE,
  stripLineComments,
  isSecretExemptPath,
  parseRoutes,
  normalizePath,
  matchHostPrefix,
  normalizeTemplate,
  templateCovers,
  extractTemplates,
  manifestCheck,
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
