#!/usr/bin/env node
// Archive CI evidence on the self-hosted Tencent runner's persistent data volume.
// GitHub-hosted artifact storage is not used: its private-repo quota can block
// otherwise-green jobs. Archives are checksummed, manifested, and pruned by age
// and a total byte budget so they cannot exhaust the shared /data image.
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MIB = 1024 * 1024;
const DEFAULT_RETENTION_DAYS = 7;
const DEFAULT_MAX_BYTES = 1024 * MIB;
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const RUN_KEY = /^[A-Za-z0-9._-]{1,80}$/;
const GLOB_MAGIC = /[*?[\]{}]/;

class UsageError extends Error {}

function parse(argv) {
  const env = process.env;
  const options = {
    name: null,
    ifNoFilesFound: 'warn',
    retentionDays: Number(env.METAONTOOS_CI_EVIDENCE_RETENTION_DAYS || DEFAULT_RETENTION_DAYS),
    maxBytes: Number(env.METAONTOOS_CI_EVIDENCE_MAX_BYTES || DEFAULT_MAX_BYTES),
    root: path.resolve(env.METAONTOOS_CI_EVIDENCE_ROOT || path.join(os.homedir(), 'ci-evidence')),
    workspace: path.resolve(env.GITHUB_WORKSPACE || process.cwd()),
    paths: [],
  };
  let i = 0;
  const value = (flag) => {
    const next = argv[++i];
    if (next === undefined) throw new UsageError('Missing value for ' + flag);
    return next;
  };
  while (i < argv.length) {
    const arg = argv[i];
    if (arg === '--') {
      options.paths.push(...argv.slice(i + 1));
      break;
    }
    switch (arg) {
      case '--name': options.name = value(arg); break;
      case '--if-no-files-found': options.ifNoFilesFound = value(arg); break;
      case '--retention-days': options.retentionDays = Number(value(arg)); break;
      case '--max-bytes': options.maxBytes = Number(value(arg)); break;
      case '--root': options.root = path.resolve(value(arg)); break;
      case '--workspace': options.workspace = path.resolve(value(arg)); break;
      default: throw new UsageError('Unknown argument: ' + arg);
    }
    i++;
  }
  if (typeof options.name !== 'string' || !NAME.test(options.name)) {
    throw new UsageError('--name must match ' + NAME);
  }
  if (!['warn', 'error'].includes(options.ifNoFilesFound)) {
    throw new UsageError('--if-no-files-found must be warn or error');
  }
  if (!Number.isFinite(options.retentionDays) || options.retentionDays < 1) {
    throw new UsageError('--retention-days must be a positive number');
  }
  if (!Number.isFinite(options.maxBytes) || options.maxBytes < 1) {
    throw new UsageError('--max-bytes must be a positive number');
  }
  if (!options.paths.length) throw new UsageError('At least one evidence path is required after --');
  return options;
}

const toPosix = (p) => p.split(path.sep).join('/');

function inside(base, absolute) {
  const rel = path.relative(base, absolute);
  return rel !== '' && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
}

/** Expand the requested paths/globs and map each to a `tar -C base rel` entry. */
function collectEntries(options) {
  const specs = [];
  const seen = new Set();
  const runnerTemp = process.env.RUNNER_TEMP ? path.resolve(process.env.RUNNER_TEMP) : null;
  const add = (absolute) => {
    let spec;
    if (inside(options.workspace, absolute)) {
      spec = {base: options.workspace, rel: toPosix(path.relative(options.workspace, absolute))};
    } else if (runnerTemp && inside(runnerTemp, absolute)) {
      spec = {base: runnerTemp, rel: toPosix(path.relative(runnerTemp, absolute))};
    } else {
      spec = {base: path.dirname(absolute), rel: path.basename(absolute)};
    }
    const key = spec.base + '\0' + spec.rel;
    if (!seen.has(key)) {
      seen.add(key);
      specs.push(spec);
    }
  };

  for (const raw of options.paths) {
    if (GLOB_MAGIC.test(raw)) {
      let matches = [];
      try {
        matches = fs.globSync(raw, {cwd: options.workspace});
      } catch (error) {
        console.warn('archive-evidence: could not expand ' + raw + ': ' + error.message);
      }
      for (const match of matches) add(path.resolve(options.workspace, match));
      continue;
    }
    const absolute = path.resolve(options.workspace, raw);
    if (fs.existsSync(absolute)) add(absolute);
  }
  return specs;
}

async function sha256File(file) {
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

function directoryBytes(dir) {
  let total = 0;
  for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
    const child = path.join(dir, entry.name);
    if (entry.isDirectory()) total += directoryBytes(child);
    else if (entry.isFile()) total += fs.statSync(child).size;
  }
  return total;
}

function removeRunDir(dir) {
  fs.rmSync(dir, {recursive: true, force: true});
}

/**
 * Keep the runner evidence volume bounded: drop expired run directories, then
 * remove the oldest remaining directories (never the current one) until the
 * total fits the byte budget.
 */
function pruneRuns(runsDir, currentDir, options, now) {
  if (!fs.existsSync(runsDir)) return;
  const candidates = [];
  for (const entry of fs.readdirSync(runsDir, {withFileTypes: true})) {
    if (!entry.isDirectory()) continue;
    const dir = path.join(runsDir, entry.name);
    const stat = fs.statSync(dir);
    let expiresAt = 0;
    for (const file of fs.readdirSync(dir)) {
      if (!file.endsWith('.manifest.json')) continue;
      try {
        const manifest = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
        const expiry = Date.parse(manifest.expiresAt);
        if (Number.isFinite(expiry)) expiresAt = Math.max(expiresAt, expiry);
      } catch {
        // An unreadable manifest is still pruned by the directory's own age below.
      }
    }
    if (!expiresAt) expiresAt = stat.mtimeMs + options.retentionDays * 86400000;
    candidates.push({dir, mtimeMs: stat.mtimeMs, expiresAt, bytes: directoryBytes(dir)});
  }
  candidates.sort((a, b) => a.mtimeMs - b.mtimeMs);

  const kept = [];
  for (const candidate of candidates) {
    if (candidate.dir !== currentDir && candidate.expiresAt <= now) {
      removeRunDir(candidate.dir);
      console.log('archive-evidence: pruned expired ' + candidate.dir);
    } else {
      kept.push(candidate);
    }
  }

  let total = kept.reduce((sum, candidate) => sum + candidate.bytes, 0);
  for (const candidate of kept) {
    if (total <= options.maxBytes) break;
    if (candidate.dir === currentDir) continue;
    removeRunDir(candidate.dir);
    total -= candidate.bytes;
    console.log('archive-evidence: pruned over-budget ' + candidate.dir);
  }
  if (total > options.maxBytes) {
    console.warn('archive-evidence: current archive keeps total at ' + total +
      ' bytes, above budget ' + options.maxBytes + ' bytes; older runs were already pruned');
  }
  const remaining = fs.existsSync(runsDir)
    ? fs.readdirSync(runsDir, {withFileTypes: true}).filter((e) => e.isDirectory()).length
    : 0;
  console.log('archive-evidence: retained ' + remaining + ' run(s), ' +
    (total / MIB).toFixed(2) + ' MiB of ' + (options.maxBytes / MIB).toFixed(0) + ' MiB budget in ' + runsDir);
}

async function main() {
  const options = parse(process.argv.slice(2));
  const specs = collectEntries(options);
  if (!specs.length) {
    const message = 'no evidence files matched: ' + options.paths.join(', ');
    if (options.ifNoFilesFound === 'error') throw new UsageError(message);
    console.warn('archive-evidence: ' + message);
  }

  const env = process.env;
  const repository = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(env.GITHUB_REPOSITORY || '')
    ? env.GITHUB_REPOSITORY
    : 'local';
  const repoKey = repository.replace('/', '__');
  const runId = (env.GITHUB_RUN_ID || 'local').replace(/[^A-Za-z0-9._-]/g, '');
  const attempt = (env.GITHUB_RUN_ATTEMPT || '1').replace(/[^A-Za-z0-9._-]/g, '');
  const runKey = runId + '-' + attempt;
  if (!RUN_KEY.test(runKey)) throw new UsageError('Invalid run key');

  const runsDir = path.join(options.root, repoKey, 'runs');
  const runDir = path.join(runsDir, runKey);
  const now = Date.now();
  if (!specs.length) {
    pruneRuns(runsDir, runDir, options, now);
    return;
  }
  fs.mkdirSync(runDir, {recursive: true});

  const archivePath = path.join(runDir, options.name + '.tar.gz');
  const manifestPath = path.join(runDir, options.name + '.manifest.json');
  const temporary = archivePath + '.tmp-' + process.pid;
  const tarArgs = ['-czf', temporary];
  for (const spec of specs) tarArgs.push('-C', spec.base, spec.rel);

  const result = spawnSync('tar', tarArgs, {stdio: 'inherit'});
  if (result.error) throw new Error('tar could not start: ' + result.error.message);
  if (result.status !== 0) {
    fs.rmSync(temporary, {force: true});
    throw new Error('tar exited with status ' + result.status);
  }
  fs.rmSync(archivePath, {force: true});
  fs.renameSync(temporary, archivePath);

  const manifest = {
    schema: 1,
    name: options.name,
    archive: path.basename(archivePath),
    bytes: fs.statSync(archivePath).size,
    sha256: await sha256File(archivePath),
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + options.retentionDays * 86400000).toISOString(),
    retentionDays: options.retentionDays,
    repository,
    runId,
    runAttempt: attempt,
    workflow: env.GITHUB_WORKFLOW || '',
    job: env.GITHUB_JOB || '',
    runSha: env.GITHUB_SHA || '',
    runnerName: env.RUNNER_NAME || '',
    entries: specs.map((spec) => spec.rel),
  };
  fs.writeFileSync(manifestPath + '.tmp', JSON.stringify(manifest, null, 2) + '\n');
  fs.renameSync(manifestPath + '.tmp', manifestPath);

  console.log('archive-evidence: archived ' + archivePath + ' (' + manifest.bytes +
    ' bytes, sha256 ' + manifest.sha256 + ')');
  pruneRuns(runsDir, runDir, options, now);
}

main().catch((error) => {
  console.error('archive-evidence: ' + (error instanceof UsageError ? error.message : (error && error.stack) || String(error)));
  process.exit(1);
});
