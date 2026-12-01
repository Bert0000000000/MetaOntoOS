import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {resolve, dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {
  REGISTER_FILE,
  parseDefectRegister,
  referencedFiles,
  analyzeDefectRegister,
} from '../quality-gate.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

const register = (rows) => [
  '## 缺陷台账',
  '',
  '| 编号 | 级别 | 现象 | 根因 | 修复 | 防复发检查（命令） | 负责人 | 状态 | 日期 |',
  '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ...rows,
  '',
  '## 下一节',
  '',
].join('\n');

const row = ({id = 'T-1', level = 'P1', status = '未修复', command = 'node scripts/quality-gate.mjs', owner = 'Sentinel'} = {}) =>
  `| ${id} | ${level} | 现象 | 根因 | 修复 | ${command} | ${owner} | ${status} | 2026-12-02 |`;

test('解析台账表：停在小节边界，忽略分隔行', () => {
  const parsed = parseDefectRegister(register([row(), row({id: 'T-2'})]));
  assert.equal(parsed.error, undefined);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0]['编号'], 'T-1');
  assert.equal(parsed.rows[1]['状态'], '未修复');
  assert.ok(parsed.rows.every((item) => item['防复发检查（命令）']));
});

test('缺少「## 缺陷台账」小节时明确报错，不静默通过', () => {
  const parsed = parseDefectRegister('# 别的文档\n\n| a | b |\n| --- | --- |\n');
  assert.match(parsed.error, /缺陷台账/);
  assert.equal(parsed.rows.length, 0);
});

test('编号重复即 FAIL', () => {
  const parsed = parseDefectRegister(register([row(), row()]));
  const {problems} = analyzeDefectRegister(parsed.rows);
  assert.ok(problems.some((item) => item.includes('编号重复')));
});

test('状态为已关闭但缺回归命令即 FAIL（关闭规则）', () => {
  const parsed = parseDefectRegister(register([row({status: '已关闭', command: ''})]));
  const {problems} = analyzeDefectRegister(parsed.rows);
  assert.ok(problems.some((item) => item.includes('没有回归检查命令')));
});

test('已修复待生产验证同样必须有回归命令', () => {
  const parsed = parseDefectRegister(register([row({status: '已修复待生产验证', command: ''})]));
  const {problems} = analyzeDefectRegister(parsed.rows);
  assert.ok(problems.some((item) => item.includes('没有回归检查命令')));
});

test('已关闭但命令不是可执行命令即 FAIL', () => {
  const parsed = parseDefectRegister(register([row({status: '已关闭', command: '人工确认，见会议纪要'})]));
  const {problems} = analyzeDefectRegister(parsed.rows);
  assert.ok(problems.some((item) => item.includes('不是可执行命令')));
});

test('回归命令引用的测试文件不存在即 FAIL', () => {
  const parsed = parseDefectRegister(register([row({status: '已修复待生产验证', command: 'npx --prefix backend tsx --test tests/not-exist.test.ts'})]));
  const {problems} = analyzeDefectRegister(parsed.rows, {exists: (p) => existsSync(join(ROOT, p))});
  assert.ok(problems.some((item) => item.includes('tests/not-exist.test.ts')));
});

test('未修复且暂无命令只告警，可由红用例补齐', () => {
  const parsed = parseDefectRegister(register([row({status: '未修复', command: ''})]));
  const {problems, warnings} = analyzeDefectRegister(parsed.rows);
  assert.equal(problems.length, 0);
  assert.ok(warnings.some((item) => item.includes('建议先补红用例')));
});

test('referencedFiles 抽取命令里的仓库文件路径', () => {
  const files = referencedFiles('npx --prefix backend tsx --test tests/identity.test.ts && node scripts/demo-gate.mjs');
  assert.ok(files.includes('tests/identity.test.ts'));
  assert.ok(files.includes('scripts/demo-gate.mjs'));
});

test('真实台账通过 QA-01 校验（不允许登记后长期无命令）', () => {
  const parsed = parseDefectRegister(readFileSync(join(ROOT, REGISTER_FILE), 'utf8'));
  assert.equal(parsed.error, undefined);
  assert.ok(parsed.rows.length >= 8, `台账应至少 8 条，实际 ${parsed.rows.length}`);
  const {problems} = analyzeDefectRegister(parsed.rows, {exists: (p) => existsSync(join(ROOT, p))});
  assert.deepEqual(problems, []);
});
