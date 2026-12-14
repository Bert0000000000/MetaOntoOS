#!/usr/bin/env node
// Optional write-path lifecycle smoke for MetaOntoOS (use ONLY with --mutations).
//
// It creates its own uniquely named ot-review-<runId>-a / ot-review-<runId>-b types and
// records, never touches existing business types, and never deletes anything. Without
// --mutations it performs a read-only preflight (release marker, real login, name-collision
// check, plan) and exits without writing any model or record.
//
// Steps when --mutations is given:
//   release revision (if EXPECTED_REVISION/--expected-revision is given) -> login -> collision scan
//   type A 1.0: save draft -> check -> publish -> active readback
//   type A 1.1: save new version with added properties -> check -> publish -> active readback
//               -> immutable 1.0 readback
//   platform record on A: create -> read -> update -> history
//   type B 1.0: save -> check -> publish -> active readback
//   record on B: create -> read
//   cross-type: both active pointers readable; A record still readable & updatable after B is
//               active; wrong type/object pair returns 404 PLATFORM_RECORD_NOT_FOUND
//
// Evidence is persisted after every step when --mutations is used (default path:
// verification/prod-lifecycle-20261215/evidence/lifecycle-<runId>.json). The password and
// session cookie are never written or printed. No dependency; Node >= 24.
//
// Exit codes: 0 = success (or clean read-only preflight); 1 = assertion failed; 2 = usage/fatal.

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { randomBytes, randomUUID } from 'node:crypto';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..', '..');
const DEFAULT_ORIGIN = 'https://192.144.136.178';
const DEFAULT_CREDENTIALS = path.join(REPO_ROOT, '.local', 'prod-admin.json');
const TOOL = 'lifecycle-smoke';
const TOOL_VERSION = '1.0.0';
const DEFAULT_TIMEOUT_MS = 30000;
const PAGE_SIZE = 50;
const MAX_PAGES = 200;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

class UsageError extends Error {}
class StepFailure extends Error {
  constructor(step) {
    super(`Step failed: ${step}`);
    this.name = 'StepFailure';
    this.step = step;
  }
}

function usage() {
  return [
    'Usage: node verification/prod-lifecycle-20261215/lifecycle-smoke.mjs [--mutations] [options]',
    '',
    'Without --mutations: read-only preflight only (release marker, real login, collision scan, plan).',
    'With --mutations: creates ONLY unique ot-review-<runId>-a/-b types and records, then exercises',
    'draft -> check -> publish -> active readback -> new version with added properties -> readback ->',
    'platform record create/read/update/history -> cross-type records. It never deletes anything.',
    '',
    'Options:',
    '  --mutations                 Required to perform ANY model/record write. Without it nothing is written.',
    '  --expected-revision=<sha>   Full 40-hex expected revision (or env EXPECTED_REVISION). Required with',
    '                              --mutations; optional in preflight.',
    '  --run-id=<id>               Optional unique suffix, 4..31 chars [a-z0-9-]; default timestamp + random hex.',
    '  --origin=<url>              Target origin (default https://192.144.136.178; env METAONTOOS_QA_ORIGIN).',
    '  --output=<path>             Evidence JSON path. Defaults with --mutations to',
    '                              verification/prod-lifecycle-20261215/evidence/lifecycle-<runId>.json.',
    '  --credentials=<path>        Credentials JSON {email,password} (default .local/prod-admin.json;',
    '                              env METAONTOOS_QA_CREDENTIALS). Env METAONTOOS_QA_EMAIL and',
    '                              METAONTOOS_QA_PASSWORD take precedence when both are set.',
    '  --timeout-ms=<ms>           Per-request timeout, 1000..120000 (default 30000).',
    '  --help, -h                  Show this help and exit 0.',
    '',
    'Exit codes: 0 = success/preflight, 1 = assertion failure, 2 = usage/login/fatal/safety abort.',
    '',
  ].join('\n');
}

function truncate(value, max = 300) {
  const text = String(value ?? '');
  return text.length > max ? text.slice(0, max) + '…' : text;
}
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}
function isNonNegativeInt(value) {
  return Number.isInteger(value) && value >= 0;
}
function sameJson(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function normalizeOrigin(raw) {
  let url;
  try {
    url = new URL(String(raw));
  } catch {
    throw new UsageError('Invalid origin URL.');
  }
  if (url.username || url.password) throw new UsageError('Origin must not contain credentials.');
  if (url.search || url.hash || (url.pathname !== '/' && url.pathname !== '')) {
    throw new UsageError('Origin must be a bare scheme://host[:port] without path, query or fragment.');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new UsageError('Origin must use https (http is allowed only for loopback hosts).');
  }
  if (url.protocol === 'http:' && !LOOPBACK_HOSTS.has(url.hostname)) {
    throw new UsageError('Plain http origins are allowed only for loopback hosts.');
  }
  return url.origin;
}

function generateRunId() {
  const now = new Date();
  const p = (value) => String(value).padStart(2, '0');
  const stamp = `${now.getUTCFullYear()}${p(now.getUTCMonth() + 1)}${p(now.getUTCDate())}${p(now.getUTCHours())}${p(now.getUTCMinutes())}${p(now.getUTCSeconds())}`;
  return `${stamp}-${randomBytes(2).toString('hex')}`;
}

function readOptions(argv) {
  let values;
  try {
    values = parseArgs({
      args: argv,
      allowPositionals: false,
      strict: true,
      options: {
        mutations: { type: 'boolean', default: false },
        origin: { type: 'string' },
        'expected-revision': { type: 'string' },
        'run-id': { type: 'string' },
        output: { type: 'string' },
        credentials: { type: 'string' },
        'timeout-ms': { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
    }).values;
  } catch (error) {
    throw new UsageError('Invalid arguments: ' + truncate(error?.message ?? error, 300));
  }
  if (values.help) return { help: true };
  const mutations = values.mutations === true;
  const origin = normalizeOrigin(values.origin ?? process.env.METAONTOOS_QA_ORIGIN ?? DEFAULT_ORIGIN);
  const expectedRevision = String(values['expected-revision'] ?? process.env.EXPECTED_REVISION ?? '').trim();
  if (expectedRevision && !/^[0-9a-f]{40}$/.test(expectedRevision)) {
    throw new UsageError('The expected revision must be a full 40-character lowercase hex commit SHA.');
  }
  if (mutations && !expectedRevision) {
    throw new UsageError('--mutations requires --expected-revision=<40-hex-sha> (or EXPECTED_REVISION) so writes target the intended release.');
  }
  let timeoutMs = DEFAULT_TIMEOUT_MS;
  if (values['timeout-ms'] !== undefined) {
    timeoutMs = Number(values['timeout-ms']);
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 120000) {
      throw new UsageError('--timeout-ms must be an integer between 1000 and 120000.');
    }
  }
  let runId = values['run-id'];
  if (runId !== undefined && !/^[a-z0-9][a-z0-9-]{3,30}$/.test(runId)) {
    throw new UsageError('--run-id must be 4..31 chars of lowercase letters, digits and hyphens.');
  }
  if (!runId) runId = generateRunId();
  const output = values.output ?? (mutations ? path.join(SCRIPT_DIR, 'evidence', `lifecycle-${runId}.json`) : '');
  return {
    help: false,
    mutations,
    origin,
    expectedRevision: expectedRevision || null,
    runId,
    timeoutMs,
    output,
    credentialsPath: values.credentials ?? process.env.METAONTOOS_QA_CREDENTIALS ?? DEFAULT_CREDENTIALS,
  };
}

async function loadCredentials(filePath) {
  const envEmail = process.env.METAONTOOS_QA_EMAIL;
  const envPassword = process.env.METAONTOOS_QA_PASSWORD;
  if (envEmail || envPassword) {
    if (!envEmail || !envPassword) {
      throw new UsageError('Set both METAONTOOS_QA_EMAIL and METAONTOOS_QA_PASSWORD, or neither to use the credentials file.');
    }
    return { email: envEmail, password: envPassword, source: 'environment' };
  }
  let raw;
  try {
    raw = await readFile(filePath, 'utf8');
  } catch {
    throw new UsageError('Credentials file could not be read. Set METAONTOOS_QA_EMAIL/METAONTOOS_QA_PASSWORD or provide .local/prod-admin.json.');
  }
  let parsed;
  try {
    parsed = JSON.parse(raw.replace(/^\uFEFF/, ''));
  } catch {
    throw new UsageError('Credentials file is not valid JSON.');
  }
  if (!isRecord(parsed) || !isNonEmptyString(parsed.email) || typeof parsed.password !== 'string' || parsed.password.length === 0) {
    throw new UsageError('Credentials file must contain non-empty string fields email and password.');
  }
  return { email: parsed.email, password: parsed.password, source: 'file' };
}

function safeServerError(res) {
  const body = isRecord(res?.json) ? res.json : null;
  const out = {};
  if (typeof body?.code === 'string') out.errorCode = truncate(body.code, 120);
  if (typeof body?.message === 'string') out.serverMessage = truncate(body.message, 300);
  if (!out.serverMessage && res?.error?.message) out.transportError = truncate(res.error.message, 300);
  return out;
}

function createHttpClient(origin, timeoutMs) {
  const jar = new Map();
  let accountId = null;
  function absorbCookies(response) {
    let list = [];
    try {
      if (typeof response.headers.getSetCookie === 'function') list = response.headers.getSetCookie();
    } catch {
      list = [];
    }
    if (!Array.isArray(list)) list = [];
    if (list.length === 0) {
      const single = response.headers.get('set-cookie');
      if (single) list = [single];
    }
    for (const raw of list) {
      const pair = String(raw).split(';')[0];
      const index = pair.indexOf('=');
      if (index > 0) jar.set(pair.slice(0, index).trim(), pair.slice(index + 1));
    }
  }
  async function request(pathname, options = {}) {
    const { method = 'GET', auth = false, body, headers = {} } = options;
    const requestHeaders = { Accept: 'application/json', Origin: origin, ...headers };
    if (body !== undefined) requestHeaders['Content-Type'] = 'application/json';
    if (auth) {
      const cookie = [...jar].map(([name, value]) => `${name}=${value}`).join('; ');
      if (cookie) requestHeaders.Cookie = cookie;
      if (accountId) requestHeaders['x-metaontoos-account-match'] = accountId;
    }
    let response;
    try {
      response = await fetch(origin + pathname, {
        method,
        headers: requestHeaders,
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const kind = error?.name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK';
      return { status: 0, json: null, bytes: 0, error: { kind, message: truncate(error?.message ?? String(error), 300) } };
    }
    absorbCookies(response);
    let text = '';
    try {
      text = await response.text();
    } catch (error) {
      return { status: response.status, json: null, bytes: 0, error: { kind: 'BODY_READ', message: truncate(error?.message ?? String(error), 300) } };
    }
    let json = null;
    try {
      json = text.length > 0 ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: response.status, json, bytes: Buffer.byteLength(text, 'utf8') };
  }
  return {
    request,
    setAccountId(value) {
      accountId = value;
    },
  };
}

async function call(client, requests, label, pathname, options) {
  const started = performance.now();
  const res = await client.request(pathname, options);
  const entry = {
    label,
    method: options?.method ?? 'GET',
    path: pathname,
    status: res.status,
    bytes: res.bytes ?? null,
    durationMs: Math.round(performance.now() - started),
  };
  if (res.error) entry.error = res.error.message;
  requests.push(entry);
  return res;
}

async function login(client, credentials, requests) {
  const details = { ok: false, httpStatus: null, sessionVerified: false, accountId: null };
  const res = await call(client, requests, 'auth:login', '/metaontoos-platform/auth/login', {
    method: 'POST',
    body: { email: credentials.email, password: credentials.password },
  });
  details.httpStatus = res.status;
  if (res.error) {
    details.transportError = res.error.message;
    return { ok: false, details, stage: 'login' };
  }
  if (res.status !== 200) {
    Object.assign(details, safeServerError(res));
    return { ok: false, details, stage: 'login' };
  }
  if (!isRecord(res.json) || !isRecord(res.json.user) || !isNonEmptyString(res.json.user.id)) {
    details.error = 'LOGIN_RESPONSE_INVALID';
    return { ok: false, details, stage: 'login' };
  }
  const accountId = res.json.user.id;
  details.accountId = accountId;
  client.setAccountId(accountId);
  const session = await call(client, requests, 'auth:session', '/metaontoos-platform/auth/session', { auth: true });
  details.sessionHttpStatus = session.status;
  if (session.error || session.status !== 200 || !isRecord(session.json) || !isRecord(session.json.user) || session.json.user.id !== accountId) {
    Object.assign(details, safeServerError(session));
    if (session.status === 200 && !isRecord(session.json)) details.error = 'SESSION_RESPONSE_INVALID';
    return { ok: false, details, stage: 'session' };
  }
  details.sessionVerified = true;
  details.ok = true;
  if (typeof session.json.expiresAt === 'string') details.expiresAt = session.json.expiresAt;
  return { ok: true, details };
}

function commandSummary(res) {
  const body = isRecord(res.json) ? res.json : null;
  const out = { httpStatus: res.status };
  if (body && typeof body.state === 'string') out.state = body.state;
  if (body && isRecord(body.receipt)) {
    out.receipt = {
      kind: body.receipt.kind ?? null,
      entityId: body.receipt.entityId ?? null,
      revision: body.receipt.revision ?? null,
    };
  }
  if (body && body.already === true) out.already = true;
  if (body && typeof body.code === 'string') out.code = body.code;
  if (body && typeof body.message === 'string') out.serverMessage = truncate(body.message, 300);
  if (res.error) out.transportError = res.error.message;
  return out;
}

function commandPassed(res, expectedKind, expectedRevision) {
  if (res.status !== 200 || !isRecord(res.json) || res.json.state !== 'committed') return false;
  const receipt = res.json.receipt;
  if (!isRecord(receipt) || receipt.kind !== expectedKind) return false;
  if (expectedRevision !== undefined && receipt.revision !== expectedRevision) return false;
  return true;
}

function propertyIds(definition) {
  const types = Array.isArray(definition?.objectTypes) ? definition.objectTypes : [];
  return types.flatMap((type) => (Array.isArray(type?.properties) ? type.properties.map((property) => property?.id ?? null) : []));
}

function activeReadbackPassed(res, typeId, expectedVersion, expectedPropertyIds) {
  if (res.status !== 200 || !isRecord(res.json)) return false;
  const body = res.json;
  const definition = body.definition;
  if (!isRecord(definition)) return false;
  if (definition.modelId !== typeId || definition.version !== expectedVersion) return false;
  if (body.status !== 'published') return false;
  const objectTypes = definition.objectTypes;
  if (!(Array.isArray(objectTypes) && objectTypes.length === 1 && isRecord(objectTypes[0]) && objectTypes[0].id === typeId)) return false;
  if (expectedPropertyIds) {
    const got = propertyIds(definition);
    if (got.length !== expectedPropertyIds.length || !expectedPropertyIds.every((id) => got.includes(id))) return false;
  }
  return true;
}

function activeSummary(res) {
  const body = isRecord(res.json) ? res.json : {};
  const definition = isRecord(body.definition) ? body.definition : null;
  return {
    httpStatus: res.status,
    version: definition?.version ?? null,
    revision: body.revision ?? null,
    status: body.status ?? null,
    modelId: definition?.modelId ?? null,
    objectTypeIds: Array.isArray(definition?.objectTypes) ? definition.objectTypes.map((type) => type?.id ?? null) : null,
    propertyIds: propertyIds(definition),
    ...safeServerError(res),
  };
}

function redact(text, secrets) {
  let out = text;
  for (const secret of secrets) {
    if (typeof secret === 'string' && secret.length >= 4) out = out.split(secret).join('[REDACTED]');
  }
  return out;
}

async function persistEvidence(result, outputPath, secrets, { required = false } = {}) {
  if (!outputPath) return true;
  result.updatedAt = new Date().toISOString();
  try {
    const absolute = path.resolve(outputPath);
    await mkdir(path.dirname(absolute), { recursive: true });
    await writeFile(absolute, redact(JSON.stringify(result, null, 2) + '\n', secrets), 'utf8');
    return true;
  } catch (error) {
    result.outputWriteError = truncate(error?.message ?? String(error), 300);
    if (required) throw new UsageError('Evidence output could not be written; aborting before any write.');
    return false;
  }
}

function summarizeSteps(steps) {
  const failed = steps.filter((step) => !step.passed);
  return {
    stepCount: steps.length,
    passedCount: steps.length - failed.length,
    failedCount: failed.length,
    failedSteps: failed.map((step) => step.name),
  };
}

async function finish(result, exitCode, outputPath, secrets) {
  result.finishedAt = new Date().toISOString();
  result.durationMs = Math.max(0, Date.parse(result.finishedAt) - Date.parse(result.startedAt));
  result.summary = summarizeSteps(result.steps);
  result.exitCode = exitCode;
  result.ok = exitCode === 0;
  const text = redact(JSON.stringify(result, null, 2) + '\n', secrets);
  if (outputPath) {
    try {
      const absolute = path.resolve(outputPath);
      await mkdir(path.dirname(absolute), { recursive: true });
      await writeFile(absolute, text, 'utf8');
    } catch (error) {
      result.outputWriteError = truncate(error?.message ?? String(error), 300);
      result.exitCode = 2;
      result.ok = false;
      process.stdout.write(redact(JSON.stringify(result, null, 2) + '\n', secrets));
      return result.exitCode;
    }
  }
  process.stdout.write(text);
  return result.exitCode;
}

function firstDefinitionForType(typeId, version, name, properties) {
  return { modelId: typeId, version, objectTypes: [{ id: typeId, name, properties }], relationTypes: [] };
}

async function main() {
  const startedAt = new Date().toISOString();
  const result = {
    tool: TOOL,
    version: TOOL_VERSION,
    mode: 'read-only-preflight',
    runId: null,
    startedAt,
    updatedAt: null,
    finishedAt: null,
    durationMs: null,
    origin: null,
    expectedRevision: null,
    observedRevision: null,
    ok: false,
    exitCode: 2,
    mutated: false,
    credentialsSource: null,
    auth: null,
    target: null,
    steps: [],
    requests: [],
    cleanup: {
      performed: false,
      note: 'This tool never deletes. All objects it creates are listed under target; cleanup (if ever supported) is a separate deliberate operation.',
    },
    fatal: null,
  };
  let secrets = [];
  let options = null;
  let client = null;

  const persist = async (required = false) => {
    if (!options?.output) return true;
    return persistEvidence(result, options.output, secrets, { required });
  };
  const runStep = async (name, fn) => {
    const step = { name, startedAt: new Date().toISOString(), finishedAt: null, durationMs: null, passed: false, details: null, error: null };
    const started = performance.now();
    try {
      const outcome = (await fn()) ?? {};
      step.passed = outcome.passed !== false;
      step.details = outcome.details ?? null;
      if (outcome.error) step.error = truncate(outcome.error, 400);
    } catch (error) {
      step.passed = false;
      step.error = truncate(error?.message ?? String(error), 400);
    }
    step.finishedAt = new Date().toISOString();
    step.durationMs = Math.round(performance.now() - started);
    result.steps.push(step);
    await persist(false);
    if (!step.passed) throw new StepFailure(name);
    return step;
  };

  try {
    try {
      options = readOptions(process.argv.slice(2));
    } catch (error) {
      if (!(error instanceof UsageError)) throw error;
      result.fatal = { stage: 'arguments', message: error.message };
      return await finish(result, 2, null, secrets);
    }
    if (options.help) {
      process.stdout.write(usage());
      return 0;
    }
    result.runId = options.runId;
    result.origin = options.origin;
    result.expectedRevision = options.expectedRevision;
    result.mode = options.mutations ? 'mutations' : 'read-only-preflight';
    const typeIdA = `ot-review-${options.runId}-a`;
    const typeIdB = `ot-review-${options.runId}-b`;
    const objectIdA = `review-rec-${options.runId}-a`;
    const objectIdB = `review-rec-${options.runId}-b`;
    result.target = { typeIdA, typeIdB, objectIdA, objectIdB, versions: ['1.0', '1.1'] };
    result.plan = options.mutations
      ? 'Create and publish only the two unique ot-review-<runId>-a/-b types; exercise draft/check/publish/new version/records; never delete or modify existing business types.'
      : 'Preflight only. No model or platform record write will be issued. Re-run with --mutations plus the same --expected-revision to execute the lifecycle smoke.';

    client = createHttpClient(options.origin, options.timeoutMs);
    const requests = result.requests;

    let releaseCheck;
    await runStep('preflight-release', async () => {
      const res = await call(client, requests, 'release', '/_metaontoos/release.json');
      const revision = isRecord(res.json) && typeof res.json.revision === 'string' ? res.json.revision : null;
      result.observedRevision = revision;
      releaseCheck = {
        httpStatus: res.status,
        observedRevision: revision,
        expectedRevision: options.expectedRevision,
        matches: options.expectedRevision ? revision === options.expectedRevision : null,
        ...safeServerError(res),
      };
      const passed = res.status === 200 && /^[0-9a-f]{40}$/.test(String(revision))
        && (!options.expectedRevision || revision === options.expectedRevision);
      return { passed, details: releaseCheck };
    });
    if (options.mutations && options.output) await persist(true);

    let credentials;
    try {
      credentials = await loadCredentials(options.credentialsPath);
    } catch (error) {
      result.fatal = { stage: 'credentials', message: error instanceof UsageError ? error.message : 'Credentials could not be loaded.' };
      return await finish(result, 2, options.output, secrets);
    }
    secrets = [credentials.password];
    result.credentialsSource = credentials.source;

    const loginResult = await login(client, credentials, requests);
    result.auth = loginResult.details;
    await persist(false);
    if (!loginResult.ok) {
      result.fatal = { stage: loginResult.stage ?? 'login', message: 'Real account login did not complete; see auth for sanitized details.' };
      return await finish(result, 2, options.output, secrets);
    }

    await runStep('preflight-directory-collision', async () => {
      const base = '/metaontoos-platform/ontology-kernel-api';
      const first = await call(client, requests, 'models:page:1', `${base}/models?page=1&pageSize=${PAGE_SIZE}`, { auth: true });
      if (first.error || first.status !== 200 || !isRecord(first.json) || !Array.isArray(first.json.items) || !isRecord(first.json.pagination)) {
        return { passed: false, details: { page: 1, ...safeServerError(first), transportError: first.error?.message } };
      }
      const items = [...first.json.items];
      const pagination = first.json.pagination;
      const totalPages = Number.isInteger(pagination.totalPages) && pagination.totalPages >= 0 ? pagination.totalPages : 1;
      const pages = [{ page: 1, itemCount: first.json.items.length, status: first.status }];
      let complete = true;
      for (let page = 2; page <= Math.min(totalPages, MAX_PAGES); page++) {
        const res = await call(client, requests, `models:page:${page}`, `${base}/models?page=${page}&pageSize=${PAGE_SIZE}`, { auth: true });
        if (res.error || res.status !== 200 || !Array.isArray(res.json?.items)) {
          complete = false;
          pages.push({ page, status: res.status, ...safeServerError(res) });
          break;
        }
        items.push(...res.json.items);
        pages.push({ page, itemCount: res.json.items.length, status: res.status });
      }
      const modelIds = [...new Set(items.map((item) => item?.modelId).filter((value) => typeof value === 'string'))];
      const collisions = modelIds.filter((modelId) => modelId === typeIdA || modelId === typeIdB || modelId.startsWith(`ot-review-${options.runId}`));
      const details = {
        directoryTotal: Number.isInteger(pagination.total) ? pagination.total : null,
        totalPages,
        collected: items.length,
        pages,
        existingModelCount: modelIds.length,
        collisionCandidates: [typeIdA, typeIdB],
        collisions,
        complete: complete && pages.length === totalPages,
      };
      return { passed: details.complete && collisions.length === 0, details };
    });

    if (!options.mutations) {
      result.mutated = false;
      return await finish(result, 0, options.output, secrets);
    }

    // From here on every POST writes only identities prefixed with ot-review-<runId>.
    result.mutated = true;
    const base = '/metaontoos-platform/ontology-kernel-api';
    const dataBase = '/metaontoos-platform/data-api';
    const activePath = (typeId) => `${base}/models/active?typeId=${encodeURIComponent(typeId)}`;
    const versionPath = (typeId, version) => `${base}/models/${encodeURIComponent(typeId)}/versions/${encodeURIComponent(version)}`;
    const recordPath = (typeId, objectId) => `${dataBase}/records/${encodeURIComponent(typeId)}/${encodeURIComponent(objectId)}`;
    const recordCollection = (typeId) => `${dataBase}/records/${encodeURIComponent(typeId)}`;
    const nameA = `Review smoke ${options.runId} A`;
    const nameB = `Review smoke ${options.runId} B`;
    const propCode = { id: 'reviewCode', kind: 'string', required: false, name: '评审编号' };
    const propNote = { id: 'reviewNote', kind: 'string', required: false, name: '评审备注' };
    const propCount = { id: 'reviewCount', kind: 'number', required: false, name: '评审计数' };
    const propLabel = { id: 'reviewLabel', kind: 'string', required: false, name: '评审标签' };
    const definitionA10 = firstDefinitionForType(typeIdA, '1.0', nameA, [propCode]);
    const definitionA11 = firstDefinitionForType(typeIdA, '1.1', nameA, [propCode, propNote, propCount]);
    const definitionB10 = firstDefinitionForType(typeIdB, '1.0', nameB, [propLabel]);
    const valuesA1 = { reviewCode: `CODE-${options.runId}`, reviewNote: 'initial', reviewCount: 1 };
    const valuesA2 = { reviewCode: `CODE-${options.runId}`, reviewNote: 'updated', reviewCount: 2 };
    const valuesA3 = { reviewCode: `CODE-${options.runId}`, reviewNote: 'updated-after-b', reviewCount: 3 };
    const valuesB1 = { reviewLabel: `LABEL-${options.runId}` };

    await runStep('type-a-1.0-save-draft', async () => {
      const operationId = `smoke-save-a10-${options.runId}`;
      const command = { operationId, expectedRevision: 0, kind: 'saveModel', payload: definitionA10 };
      const res = await call(client, requests, 'command:saveModel:a1.0', `${base}/commands`, { method: 'POST', auth: true, body: command });
      const summary = commandSummary(res);
      const passed = commandPassed(res, 'saveModel', 1) && res.json?.receipt?.entityId === typeIdA;
      const model = await call(client, requests, 'models:detail:a1.0', versionPath(typeIdA, '1.0'), { auth: true });
      const modelState = { httpStatus: model.status, status: model.json?.status ?? null, revision: model.json?.revision ?? null };
      return { passed: passed && model.status === 200 && model.json?.status === 'draft' && model.json?.revision === 1, details: { command: summary, model: modelState } };
    });

    await runStep('type-a-1.0-check', async () => {
      const res = await call(client, requests, 'check:a1.0', `${versionPath(typeIdA, '1.0')}/check`, { method: 'POST', auth: true, body: { expectedRevision: 1 } });
      const details = { httpStatus: res.status, valid: res.json?.valid ?? null, issues: Array.isArray(res.json?.issues) ? res.json.issues : null, revision: res.json?.revision ?? null, ...safeServerError(res) };
      const passed = res.status === 200 && res.json?.valid === true && Array.isArray(res.json?.issues) && res.json.issues.length === 0 && res.json?.revision === 1;
      return { passed, details };
    });

    await runStep('type-a-1.0-publish', async () => {
      const operationId = `smoke-publish-a10-${options.runId}`;
      const res = await call(client, requests, 'command:publishModel:a1.0', `${base}/commands`, { method: 'POST', auth: true, body: { operationId, expectedRevision: 1, kind: 'publishModel', payload: { modelId: typeIdA, version: '1.0' } } });
      const summary = commandSummary(res);
      const passed = commandPassed(res, 'publishModel', 2) && res.json?.receipt?.entityId === typeIdA;
      const active = await call(client, requests, 'models:active:a1.0', activePath(typeIdA), { auth: true });
      const activeInfo = activeSummary(active);
      return { passed: passed && activeReadbackPassed(active, typeIdA, '1.0', ['reviewCode']) && activeInfo.revision === 2, details: { command: summary, active: activeInfo } };
    });

    await runStep('type-a-1.1-save-draft', async () => {
      const operationId = `smoke-save-a11-${options.runId}`;
      const res = await call(client, requests, 'command:saveModel:a1.1', `${base}/commands`, { method: 'POST', auth: true, body: { operationId, expectedRevision: 0, kind: 'saveModel', payload: definitionA11 } });
      const summary = commandSummary(res);
      const passed = commandPassed(res, 'saveModel', 1) && res.json?.receipt?.entityId === typeIdA;
      const model = await call(client, requests, 'models:detail:a1.1', versionPath(typeIdA, '1.1'), { auth: true });
      const modelState = { httpStatus: model.status, status: model.json?.status ?? null, revision: model.json?.revision ?? null, propertyIds: propertyIds(model.json?.definition) };
      const modelOk = model.status === 200 && model.json?.status === 'draft' && model.json?.revision === 1
        && sameJson(modelState.propertyIds, ['reviewCode', 'reviewNote', 'reviewCount']);
      return { passed: passed && modelOk, details: { command: summary, model: modelState } };
    });

    await runStep('type-a-1.1-check', async () => {
      const res = await call(client, requests, 'check:a1.1', `${versionPath(typeIdA, '1.1')}/check`, { method: 'POST', auth: true, body: { expectedRevision: 1 } });
      const details = { httpStatus: res.status, valid: res.json?.valid ?? null, issues: Array.isArray(res.json?.issues) ? res.json.issues : null, revision: res.json?.revision ?? null, ...safeServerError(res) };
      const passed = res.status === 200 && res.json?.valid === true && Array.isArray(res.json?.issues) && res.json.issues.length === 0 && res.json?.revision === 1;
      return { passed, details };
    });

    await runStep('type-a-1.1-publish-and-readback', async () => {
      const operationId = `smoke-publish-a11-${options.runId}`;
      const res = await call(client, requests, 'command:publishModel:a1.11', `${base}/commands`, { method: 'POST', auth: true, body: { operationId, expectedRevision: 1, kind: 'publishModel', payload: { modelId: typeIdA, version: '1.1' } } });
      const summary = commandSummary(res);
      const publishOk = commandPassed(res, 'publishModel', 2) && res.json?.receipt?.entityId === typeIdA;
      const active = await call(client, requests, 'models:active:a1.1', activePath(typeIdA), { auth: true });
      const activeInfo = activeSummary(active);
      const activeOk = activeReadbackPassed(active, typeIdA, '1.1', ['reviewCode', 'reviewNote', 'reviewCount']) && activeInfo.revision === 2;
      const old = await call(client, requests, 'models:detail:a1.0-immutable', versionPath(typeIdA, '1.0'), { auth: true });
      const oldInfo = { httpStatus: old.status, status: old.json?.status ?? null, revision: old.json?.revision ?? null, propertyIds: propertyIds(old.json?.definition) };
      const oldOk = old.status === 200 && old.json?.status === 'published' && old.json?.revision === 2 && sameJson(oldInfo.propertyIds, ['reviewCode']);
      return { passed: publishOk && activeOk && oldOk, details: { command: summary, active: activeInfo, immutablePrevious: oldInfo } };
    });

    await runStep('record-a-create', async () => {
      const operationId = `smoke-record-a-create-${options.runId}`;
      const res = await call(client, requests, 'records:create:a', recordCollection(typeIdA), {
        method: 'POST', auth: true, body: { objectId: objectIdA, values: valuesA1, expectedRevision: 0, operationId },
      });
      const details = { httpStatus: res.status, state: res.json?.state ?? null, receipt: res.json?.receipt ?? null, recordRevision: res.json?.record?.revision ?? null, recordValues: res.json?.record?.values ?? null, ...safeServerError(res) };
      const passed = res.status === 200 && res.json?.state === 'committed' && res.json?.receipt?.revision === 1 && res.json?.record?.revision === 1 && sameJson(res.json?.record?.values, valuesA1);
      return { passed, details };
    });

    await runStep('record-a-read', async () => {
      const res = await call(client, requests, 'records:read:a', recordPath(typeIdA, objectIdA), { auth: true });
      const details = { httpStatus: res.status, objectId: res.json?.objectId ?? null, typeId: res.json?.typeId ?? null, revision: res.json?.revision ?? null, values: res.json?.values ?? null, ...safeServerError(res) };
      const passed = res.status === 200 && res.json?.objectId === objectIdA && res.json?.typeId === typeIdA && res.json?.revision === 1 && sameJson(res.json?.values, valuesA1);
      return { passed, details };
    });

    await runStep('record-a-update', async () => {
      const operationId = `smoke-record-a-update-${options.runId}`;
      const res = await call(client, requests, 'records:update:a', recordCollection(typeIdA), {
        method: 'POST', auth: true, body: { objectId: objectIdA, values: valuesA2, expectedRevision: 1, operationId },
      });
      const write = { httpStatus: res.status, state: res.json?.state ?? null, receipt: res.json?.receipt ?? null, recordRevision: res.json?.record?.revision ?? null, recordValues: res.json?.record?.values ?? null, ...safeServerError(res) };
      const read = await call(client, requests, 'records:read:a-after-update', recordPath(typeIdA, objectIdA), { auth: true });
      const readInfo = { httpStatus: read.status, revision: read.json?.revision ?? null, values: read.json?.values ?? null, ...safeServerError(read) };
      const passed = res.status === 200 && res.json?.state === 'committed' && res.json?.receipt?.revision === 2 && res.json?.record?.revision === 2 && sameJson(res.json?.record?.values, valuesA2)
        && read.status === 200 && read.json?.revision === 2 && sameJson(read.json?.values, valuesA2);
      return { passed, details: { write, read: readInfo } };
    });

    await runStep('record-a-history', async () => {
      const res = await call(client, requests, 'records:history:a', `${recordPath(typeIdA, objectIdA)}/history`, { auth: true });
      const revisions = Array.isArray(res.json?.revisions) ? res.json.revisions : null;
      const details = {
        httpStatus: res.status,
        objectId: res.json?.objectId ?? null,
        typeId: res.json?.typeId ?? null,
        revisionNumbers: revisions ? revisions.map((entry) => entry?.revision ?? null) : null,
        revision1Values: revisions?.find((entry) => entry?.revision === 1)?.values ?? null,
        revision2Values: revisions?.find((entry) => entry?.revision === 2)?.values ?? null,
        truncated: res.json?.truncated ?? null,
        ...safeServerError(res),
      };
      const passed = res.status === 200 && res.json?.objectId === objectIdA && res.json?.typeId === typeIdA && Array.isArray(revisions)
        && revisions.some((entry) => entry?.revision === 1 && sameJson(entry.values, valuesA1))
        && revisions.some((entry) => entry?.revision === 2 && sameJson(entry.values, valuesA2));
      return { passed, details };
    });

    await runStep('type-b-1.0-create-check-publish', async () => {
      const save = await call(client, requests, 'command:saveModel:b1.0', `${base}/commands`, {
        method: 'POST', auth: true, body: { operationId: `smoke-save-b10-${options.runId}`, expectedRevision: 0, kind: 'saveModel', payload: definitionB10 },
      });
      const saveOk = commandPassed(save, 'saveModel', 1) && save.json?.receipt?.entityId === typeIdB;
      const check = await call(client, requests, 'check:b1.0', `${versionPath(typeIdB, '1.0')}/check`, { method: 'POST', auth: true, body: { expectedRevision: 1 } });
      const checkOk = check.status === 200 && check.json?.valid === true && Array.isArray(check.json?.issues) && check.json.issues.length === 0 && check.json?.revision === 1;
      const publish = await call(client, requests, 'command:publishModel:b1.0', `${base}/commands`, {
        method: 'POST', auth: true, body: { operationId: `smoke-publish-b10-${options.runId}`, expectedRevision: 1, kind: 'publishModel', payload: { modelId: typeIdB, version: '1.0' } },
      });
      const publishOk = commandPassed(publish, 'publishModel', 2) && publish.json?.receipt?.entityId === typeIdB;
      const active = await call(client, requests, 'models:active:b1.0', activePath(typeIdB), { auth: true });
      const activeInfo = activeSummary(active);
      const activeOk = activeReadbackPassed(active, typeIdB, '1.0', ['reviewLabel']) && activeInfo.revision === 2;
      return {
        passed: saveOk && checkOk && publishOk && activeOk,
        details: {
          save: commandSummary(save),
          check: { httpStatus: check.status, valid: check.json?.valid ?? null, issues: check.json?.issues ?? null, ...safeServerError(check) },
          publish: commandSummary(publish),
          active: activeInfo,
        },
      };
    });

    await runStep('record-b-create-and-read', async () => {
      const res = await call(client, requests, 'records:create:b', recordCollection(typeIdB), {
        method: 'POST', auth: true, body: { objectId: objectIdB, values: valuesB1, expectedRevision: 0, operationId: `smoke-record-b-create-${options.runId}` },
      });
      const read = await call(client, requests, 'records:read:b', recordPath(typeIdB, objectIdB), { auth: true });
      const passed = res.status === 200 && res.json?.state === 'committed' && res.json?.receipt?.revision === 1 && res.json?.record?.revision === 1 && sameJson(res.json?.record?.values, valuesB1)
        && read.status === 200 && read.json?.objectId === objectIdB && read.json?.typeId === typeIdB && read.json?.revision === 1 && sameJson(read.json?.values, valuesB1);
      return {
        passed,
        details: {
          create: { httpStatus: res.status, state: res.json?.state ?? null, receipt: res.json?.receipt ?? null, recordRevision: res.json?.record?.revision ?? null, ...safeServerError(res) },
          read: { httpStatus: read.status, objectId: read.json?.objectId ?? null, typeId: read.json?.typeId ?? null, revision: read.json?.revision ?? null, values: read.json?.values ?? null, ...safeServerError(read) },
        },
      };
    });

    await runStep('cross-type-isolation', async () => {
      const activeA = await call(client, requests, 'models:active:a-after-b', activePath(typeIdA), { auth: true });
      const activeB = await call(client, requests, 'models:active:b-after-b', activePath(typeIdB), { auth: true });
      const readA = await call(client, requests, 'records:read:a-after-b', recordPath(typeIdA, objectIdA), { auth: true });
      const readB = await call(client, requests, 'records:read:b-after-b', recordPath(typeIdB, objectIdB), { auth: true });
      const wrongAB = await call(client, requests, 'records:read:b-under-a', recordPath(typeIdA, objectIdB), { auth: true });
      const wrongBA = await call(client, requests, 'records:read:a-under-b', recordPath(typeIdB, objectIdA), { auth: true });
      const updateA = await call(client, requests, 'records:update:a-after-b', recordCollection(typeIdA), {
        method: 'POST', auth: true, body: { objectId: objectIdA, values: valuesA3, expectedRevision: 2, operationId: `smoke-record-a-after-b-${options.runId}` },
      });
      const readA3 = await call(client, requests, 'records:read:a-rev3', recordPath(typeIdA, objectIdA), { auth: true });
      const readBstill = await call(client, requests, 'records:read:b-still', recordPath(typeIdB, objectIdB), { auth: true });
      const wrongCode = (res) => res.status === 404 && res.json?.code === 'PLATFORM_RECORD_NOT_FOUND';
      const passed = activeReadbackPassed(activeA, typeIdA, '1.1', ['reviewCode', 'reviewNote', 'reviewCount'])
        && activeReadbackPassed(activeB, typeIdB, '1.0', ['reviewLabel'])
        && readA.status === 200 && readA.json?.revision === 2
        && readB.status === 200 && readB.json?.revision === 1
        && wrongCode(wrongAB) && wrongCode(wrongBA)
        && updateA.status === 200 && updateA.json?.state === 'committed' && updateA.json?.receipt?.revision === 3
        && readA3.status === 200 && readA3.json?.revision === 3 && sameJson(readA3.json?.values, valuesA3)
        && readBstill.status === 200 && readBstill.json?.revision === 1;
      return {
        passed,
        details: {
          activeA: activeSummary(activeA),
          activeB: activeSummary(activeB),
          readABeforeUpdate: { httpStatus: readA.status, revision: readA.json?.revision ?? null, values: readA.json?.values ?? null },
          readB: { httpStatus: readB.status, revision: readB.json?.revision ?? null, values: readB.json?.values ?? null },
          wrongPairAObjectB: { httpStatus: wrongAB.status, code: wrongAB.json?.code ?? null },
          wrongPairBObjectA: { httpStatus: wrongBA.status, code: wrongBA.json?.code ?? null },
          updateAAfterB: { httpStatus: updateA.status, state: updateA.json?.state ?? null, receipt: updateA.json?.receipt ?? null, ...safeServerError(updateA) },
          readAUpdated: { httpStatus: readA3.status, revision: readA3.json?.revision ?? null, values: readA3.json?.values ?? null, ...safeServerError(readA3) },
          readBStill: { httpStatus: readBstill.status, revision: readBstill.json?.revision ?? null, ...safeServerError(readBstill) },
        },
      };
    });

    return await finish(result, 0, options.output, secrets);
  } catch (error) {
    if (error instanceof StepFailure) {
      result.fatal = { stage: 'step', step: error.step, message: `Step ${error.step} failed; later mutating steps were not executed.` };
      return await finish(result, 1, options?.output ?? null, secrets);
    }
    result.fatal = { stage: 'unexpected', message: truncate(error?.message ?? String(error), 500) };
    return await finish(result, 2, options?.output ?? null, secrets);
  }
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error) => {
    const fallback = {
      tool: TOOL,
      version: TOOL_VERSION,
      ok: false,
      exitCode: 2,
      fatal: { stage: 'unexpected', message: truncate(error?.message ?? String(error), 500) },
    };
    process.stdout.write(JSON.stringify(fallback, null, 2) + '\n');
    process.exitCode = 2;
  });
