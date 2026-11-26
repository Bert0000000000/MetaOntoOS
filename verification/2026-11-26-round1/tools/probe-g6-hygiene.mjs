import {execFileSync} from 'node:child_process';
import fs from 'node:fs';

const git = (...args) => execFileSync('git', args, {encoding: 'utf8'}).trim();
const status = git('status', '--porcelain');
const head = git('rev-parse', 'HEAD');
const branch = git('branch', '--show-current');
const subjects = git('log', '-12', '--pretty=%s').split('\n').filter(Boolean);

let runtime = null;
try {
  const raw = execFileSync(process.execPath, ['scripts/development.mjs', 'status'], {encoding: 'utf8'});
  runtime = JSON.parse(raw.slice(raw.indexOf('{')));
} catch (error) {
  runtime = {error: String(error?.message ?? error)};
}

const conventional = /^(feat|fix|docs|chore|refactor|test|perf|build|ci|style|revert)(\([a-z0-9._/-]+\))?!?: .+/;
const nonConventional = subjects.filter((subject) => !conventional.test(subject));
const tracked = git('ls-files').split('\n').filter(Boolean);
const forbidden = tracked.filter((path) => /(^|\/)\.env(\.|$)|\.(pem|p12|jks)$|(^|\/)id_rsa$/.test(path));

const allowedOwnArtifacts = ['probe-g6-hygiene.mjs', 'acceptance/g6-hygiene/'];
const unexpected = status
  .split('\n')
  .filter(Boolean)
  .filter((line) => !allowedOwnArtifacts.some((artifact) => line.includes(artifact)));
const checks = {
  cleanWorkingTree: unexpected.length === 0,
  headMatchesRunning: Boolean(runtime) && !runtime.error && runtime.currentRevision === runtime.runningRevision,
  conventionalCommits: nonConventional.length === 0,
  noForbiddenCredentialFiles: forbidden.length === 0,
};
const result = {
  checkedAt: new Date().toISOString(),
  branch,
  head,
  runningRevision: runtime?.runningRevision ?? null,
  cleanWorkingTree: checks.cleanWorkingTree,
  porcelain: status,
  unexpectedWorkingTreeEntries: unexpected,
  conventionalSample: subjects,
  nonConventional,
  forbiddenCredentialFiles: forbidden,
  checks,
  verdict: Object.values(checks).every(Boolean),
};

fs.mkdirSync('verification/2026-11-26-round1/acceptance/g6-hygiene', {recursive: true});
fs.writeFileSync('verification/2026-11-26-round1/acceptance/g6-hygiene/result.json', `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify(result, null, 2));
if (!result.verdict) process.exitCode = 1;
