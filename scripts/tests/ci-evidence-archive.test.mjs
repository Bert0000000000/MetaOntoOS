import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SCRIPT = path.join(ROOT, '.github/ci/archive-evidence.mjs');
const WORKFLOWS = path.join(ROOT, '.github/workflows');

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'metaontoos-evidence-'));
  const workspace = path.join(root, 'ws');
  const temp = path.join(root, 'runner-temp');
  fs.mkdirSync(path.join(workspace, 'results/sub'), {recursive: true});
  fs.mkdirSync(path.join(workspace, 'dist'), {recursive: true});
  fs.mkdirSync(temp, {recursive: true});
  fs.writeFileSync(path.join(workspace, 'results/report.json'), '{"ok":true}\n');
  fs.writeFileSync(path.join(workspace, 'results/sub/shot.png'), Buffer.alloc(64, 7));
  fs.writeFileSync(path.join(workspace, 'dist/client.js'), 'console.log(1);\n');
  fs.writeFileSync(path.join(temp, 'receipt.json'), '{"status":"success"}\n');
  const evidence = path.join(root, 'evidence');
  const run = (args, extra = {}) => spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: workspace,
    encoding: 'utf8',
    env: {
      ...process.env,
      GITHUB_REPOSITORY: 'Bert0000000000/MetaOntoOS',
      GITHUB_RUN_ID: '4242',
      GITHUB_RUN_ATTEMPT: '1',
      GITHUB_WORKSPACE: workspace,
      RUNNER_TEMP: temp,
      METAONTOOS_CI_EVIDENCE_ROOT: evidence,
      ...extra,
    },
  });
  return {root, workspace, temp, evidence, run};
}

const runsDir = (evidence) => path.join(evidence, 'Bert0000000000__MetaOntoOS', 'runs');

test('CI 证据改为归档到自托管 Runner 持久卷，不再依赖 GitHub artifact 存储配额', () => {
  for (const file of ['ci.yml', 'tencent-deploy.yml', 'tencent-manual-deploy.yml']) {
    const text = fs.readFileSync(path.join(WORKFLOWS, file), 'utf8');
    assert.ok(!/actions\/upload-artifact@/.test(text), `${file} 不应再上传 GitHub artifacts`);
    assert.ok(text.includes('.github/ci/archive-evidence.mjs'), `${file} 必须调用本地证据归档脚本`);
  }
  const ci = fs.readFileSync(path.join(WORKFLOWS, 'ci.yml'), 'utf8');
  for (const name of ['frontend-build', 'browser-${{\x20matrix.suite }}', 'browser-platform']) {
    assert.ok(ci.includes(name), `ci.yml 缺少证据名 ${name}`);
  }
});

test('归档覆盖工作区目录、glob 与 RUNNER_TEMP 回执，并写出可校验的清单', () => {
  const {root, workspace, temp, evidence, run} = fixture();
  try {
    const result = run([
      '--name', 'browser-platform',
      '--retention-days', '7',
      '--if-no-files-found', 'warn',
      '--',
      'dist',
      'results/*.json',
      'results/sub',
      path.join(temp, 'receipt.json'),
      'does-not-exist',
    ]);
    assert.equal(result.status, 0, result.stderr);
    const dir = path.join(runsDir(evidence), '4242-1');
    const archive = path.join(dir, 'browser-platform.tar.gz');
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'browser-platform.manifest.json'), 'utf8'));
    assert.equal(manifest.schema, 1);
    assert.equal(manifest.name, 'browser-platform');
    assert.equal(manifest.repository, 'Bert0000000000/MetaOntoOS');
    assert.equal(manifest.runId, '4242');
    assert.equal(manifest.runAttempt, '1');
    assert.equal(manifest.retentionDays, 7);
    assert.equal(manifest.bytes, fs.statSync(archive).size);
    assert.equal(manifest.sha256, createHash('sha256').update(fs.readFileSync(archive)).digest('hex'));
    assert.ok(Date.parse(manifest.expiresAt) - Date.parse(manifest.createdAt) === 7 * 86400000);
    const listing = spawnSync('tar', ['-tzf', archive], {encoding: 'utf8'});
    assert.equal(listing.status, 0, listing.stderr);
    const names = listing.stdout.split(/\r?\n/).filter(Boolean);
    for (const expected of ['dist/client.js', 'results/report.json', 'results/sub/shot.png', 'receipt.json']) {
      assert.ok(names.includes(expected), `归档缺少 ${expected}，实际 ${names.join(', ')}`);
    }
    assert.ok(!names.some((name) => name.includes('does-not-exist')));
    const extracted = path.join(root, 'extracted');
    fs.mkdirSync(extracted);
    const untar = spawnSync('tar', ['-xzf', archive, '-C', extracted]);
    assert.equal(untar.status, 0);
    assert.equal(fs.readFileSync(path.join(extracted, 'receipt.json'), 'utf8'), '{"status":"success"}\n');
    assert.deepEqual(fs.readFileSync(path.join(extracted, 'results/sub/shot.png')), Buffer.alloc(64, 7));
  } finally {
    fs.rmSync(root, {recursive: true, force: true});
  }
});

test('证据按保留期与字节预算淘汰旧运行，但绝不删除当前运行', () => {
  const {root, evidence, run} = fixture();
  try {
    const base = [
      '--name', 'browser-ai', '--retention-days', '7', '--if-no-files-found', 'warn', '--', 'results/report.json',
    ];
    assert.equal(run(base, {GITHUB_RUN_ID: '100', GITHUB_RUN_ATTEMPT: '1'}).status, 0);
    assert.equal(run(base, {GITHUB_RUN_ID: '200', GITHUB_RUN_ATTEMPT: '1'}).status, 0);
    const old = path.join(runsDir(evidence), '100-1');
    const oldManifestPath = path.join(old, 'browser-ai.manifest.json');
    const oldManifest = JSON.parse(fs.readFileSync(oldManifestPath, 'utf8'));
    oldManifest.expiresAt = new Date(Date.now() - 1000).toISOString();
    fs.writeFileSync(oldManifestPath, JSON.stringify(oldManifest));

    // Over-budget: force pruning of the oldest remaining run, keeping the current one.
    const pruned = run([...base.slice(0, 6), '--', 'results/report.json'], {
      GITHUB_RUN_ID: '300', GITHUB_RUN_ATTEMPT: '2', METAONTOOS_CI_EVIDENCE_MAX_BYTES: '300',
    });
    assert.equal(pruned.status, 0, pruned.stderr);
    assert.ok(!fs.existsSync(old), '过期运行应被淘汰');
    assert.ok(!fs.existsSync(path.join(runsDir(evidence), '200-1')), '超预算时最旧运行应被淘汰');
    const current = path.join(runsDir(evidence), '300-2');
    assert.ok(fs.existsSync(path.join(current, 'browser-ai.tar.gz')), '当前运行必须保留');
    assert.match(pruned.stdout, /pruned expired/);
    assert.match(pruned.stdout, /pruned over-budget/);

    // Even when the current archive alone exceeds the budget it is not deleted.
    const tiny = run([...base.slice(0, 6), '--', 'results/sub/shot.png'], {
      GITHUB_RUN_ID: '400', GITHUB_RUN_ATTEMPT: '1', METAONTOOS_CI_EVIDENCE_MAX_BYTES: '10',
    });
    assert.equal(tiny.status, 0, tiny.stderr);
    assert.ok(fs.existsSync(path.join(runsDir(evidence), '400-1', 'browser-ai.tar.gz')));
    assert.match(tiny.stderr, /above budget/);
  } finally {
    fs.rmSync(root, {recursive: true, force: true});
  }
});

test('无匹配证据时按 if-no-files-found 处理，且拒绝路径穿越式证据名', () => {
  const {root, evidence, run} = fixture();
  try {
    const warn = run(['--name', 'browser-ai', '--if-no-files-found', 'warn', '--', 'missing/one', 'missing/*.json']);
    assert.equal(warn.status, 0, warn.stderr);
    assert.match(warn.stderr, /no evidence files matched/);
    const error = run(['--name', 'browser-ai', '--if-no-files-found', 'error', '--', 'missing/one']);
    assert.notEqual(error.status, 0);
    assert.match(error.stderr, /no evidence files matched/);
    for (const name of ['../escape', 'a/b', '', '..', 'has space']) {
      const bad = run(['--name', name, '--', 'results/report.json']);
      assert.notEqual(bad.status, 0, `非法证据名 ${JSON.stringify(name)} 应被拒绝`);
    }
    assert.ok(!fs.existsSync(evidence) || fs.readdirSync(evidence).every((entry) => entry === 'Bert0000000000__MetaOntoOS'));
  } finally {
    fs.rmSync(root, {recursive: true, force: true});
  }
});
