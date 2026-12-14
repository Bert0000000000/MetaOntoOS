#!/usr/bin/env node
// Read-only post-release regression verifier for MetaOntoOS.
//
// Uses a real account login and only read-only GETs after it. It prints one machine-readable
// JSON document to stdout and writes the same document to --output when given. It never prints
// or writes the password, session cookie or any other credential.
//
// Exit codes: 0 = all checks passed; 1 = at least one assertion failed; 2 = usage/login/fatal.
//
// No dependencies. Node >= 24 (built-in fetch, AbortSignal.timeout, getSetCookie).

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..', '..');
const DEFAULT_ORIGIN = 'https://192.144.136.178';
const DEFAULT_CREDENTIALS = path.join(REPO_ROOT, '.local', 'prod-admin.json');
const TOOL = 'verify-online';
const TOOL_VERSION = '1.0.0';
const DEFAULT_TIMEOUT_MS = 25000;
const PAGE_SIZE = 50;
const MAX_PAGES = 200;
const ABSENT_RECORD_PROBE = 'qa-read-probe-absent-0001';
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

class UsageError extends Error {}

function usage() {
  return [
    'Usage: node verification/prod-lifecycle-20261215/verify-online.mjs --expected-revision=<40-hex-sha> [options]',
    '',
    'Read-only post-release checks for MetaOntoOS. Logs in with a real account, then runs',
    'four checks: release revision, active-model invariant, semantic active types readable,',
    'and platform-record API reachability for at least two active types.',
    '',
    'Options:',
    '  --expected-revision=<sha>   Expected full commit SHA (or env EXPECTED_REVISION). Required.',
    '  --origin=<url>              Target origin (default https://192.144.136.178; env METAONTOOS_QA_ORIGIN).',
    '  --output=<path>             Write the machine-readable evidence JSON here (in addition to stdout).',
    '  --credentials=<path>        Credentials JSON {email,password} (default .local/prod-admin.json;',
    '                              env METAONTOOS_QA_CREDENTIALS). Env METAONTOOS_QA_EMAIL and',
    '                              METAONTOOS_QA_PASSWORD take precedence when both are set.',
    '  --page-size=<n>             Directory page size, 1..50 (default 50). Use a smaller value to exercise paging.',
    '  --timeout-ms=<ms>           Per-request timeout, 1000..120000 (default 25000).',
    '  --help, -h                  Show this help and exit 0.',
    '',
    'Exit codes: 0 = all checks passed, 1 = assertion failure(s), 2 = usage/login/fatal error.',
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

function readOptions(argv) {
  let values;
  try {
    values = parseArgs({
      args: argv,
      allowPositionals: false,
      strict: true,
      options: {
        origin: { type: 'string' },
        'expected-revision': { type: 'string' },
        output: { type: 'string' },
        credentials: { type: 'string' },
        'page-size': { type: 'string' },
        'timeout-ms': { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
    }).values;
  } catch (error) {
    throw new UsageError('Invalid arguments: ' + truncate(error?.message ?? error, 300));
  }
  if (values.help) return { help: true };

  const origin = normalizeOrigin(values.origin ?? process.env.METAONTOOS_QA_ORIGIN ?? DEFAULT_ORIGIN);
  const expectedRevision = String(values['expected-revision'] ?? process.env.EXPECTED_REVISION ?? '').trim();
  if (!expectedRevision) {
    throw new UsageError('Missing --expected-revision=<40-hex-sha> (or env EXPECTED_REVISION).');
  }
  if (!/^[0-9a-f]{40}$/.test(expectedRevision)) {
    throw new UsageError('The expected revision must be a full 40-character lowercase hex commit SHA.');
  }
  let timeoutMs = DEFAULT_TIMEOUT_MS;
  if (values['timeout-ms'] !== undefined) {
    timeoutMs = Number(values['timeout-ms']);
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 120000) {
      throw new UsageError('--timeout-ms must be an integer between 1000 and 120000.');
    }
  }
  let pageSize = PAGE_SIZE;
  if (values['page-size'] !== undefined) {
    pageSize = Number(values['page-size']);
    if (!Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > PAGE_SIZE) {
      throw new UsageError(`--page-size must be an integer between 1 and ${PAGE_SIZE}.`);
    }
  }
  const output = values.output ?? '';
  return {
    help: false,
    origin,
    expectedRevision,
    timeoutMs,
    pageSize,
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
      return {
        status: 0,
        json: null,
        bytes: 0,
        contentType: null,
        cacheControl: null,
        error: { kind, message: truncate(error?.message ?? String(error), 300) },
      };
    }
    absorbCookies(response);
    let text = '';
    try {
      text = await response.text();
    } catch (error) {
      return {
        status: response.status,
        json: null,
        bytes: 0,
        contentType: response.headers.get('content-type'),
        cacheControl: response.headers.get('cache-control'),
        error: { kind: 'BODY_READ', message: truncate(error?.message ?? String(error), 300) },
      };
    }
    let json = null;
    try {
      json = text.length > 0 ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return {
      status: response.status,
      json,
      bytes: Buffer.byteLength(text, 'utf8'),
      contentType: response.headers.get('content-type'),
      cacheControl: response.headers.get('cache-control'),
    };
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
  const details = {
    ok: false,
    httpStatus: null,
    sessionVerified: false,
    accountId: null,
  };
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
  if (session.error || session.status !== 200 || !isRecord(session.json) || !isRecord(session.json.user)) {
    details.sessionHttpStatus = session.status;
    Object.assign(details, safeServerError(session));
    if (session.status === 200 && !isRecord(session.json)) details.error = 'SESSION_RESPONSE_INVALID';
    return { ok: false, details, stage: 'session' };
  }
  if (session.json.user.id !== accountId) {
    details.sessionHttpStatus = session.status;
    details.error = 'SESSION_ACCOUNT_MISMATCH';
    return { ok: false, details, stage: 'session' };
  }
  details.sessionVerified = true;
  details.sessionHttpStatus = session.status;
  if (typeof session.json.expiresAt === 'string') details.expiresAt = session.json.expiresAt;
  details.ok = true;
  return { ok: true, details };
}

async function checkRelease(client, expectedRevision, requests) {
  const res = await call(client, requests, 'release', '/_metaontoos/release.json');
  const details = {
    path: '/_metaontoos/release.json',
    httpStatus: res.status,
    contentType: res.contentType ?? null,
    cacheControl: res.cacheControl ?? null,
    observedRevision: null,
    expectedRevision,
    matches: false,
  };
  if (res.error) {
    details.transportError = res.error.message;
  } else if (res.status !== 200) {
    Object.assign(details, safeServerError(res));
  } else {
    const revision = isRecord(res.json) ? res.json.revision : null;
    details.observedRevision = typeof revision === 'string' ? revision : null;
    details.matches = revision === expectedRevision;
    if (!/^[0-9a-f]{40}$/.test(String(revision))) details.issue = 'RELEASE_REVISION_MISSING_OR_INVALID';
    else if (!details.matches) details.issue = 'RELEASE_REVISION_MISMATCH';
  }
  return {
    id: 'release-revision',
    title: 'Release marker revision equals EXPECTED_REVISION',
    passed: details.httpStatus === 200 && details.matches === true,
    details,
  };
}

async function checkModelsAndActive(client, requests, pageSize = PAGE_SIZE) {
  const base = '/metaontoos-platform/ontology-kernel-api';
  const issues = [];
  const pages = [];
  const allItems = [];
  const details = {
    pageSize,
    pages,
    total: null,
    totalPages: null,
    collected: 0,
    uniqueEntries: 0,
    invalidEntries: 0,
    activeEntries: [],
    activeChecks: [],
    issues,
  };
  const fail = () => ({
    id: 'models-active-invariant',
    title: 'Every active model exposes one published single-type definition for its own modelId',
    passed: false,
    details,
  });

  const first = await call(client, requests, 'models:page:1', `${base}/models?page=1&pageSize=${pageSize}`, { auth: true });
  if (first.error || first.status !== 200) {
    issues.push(first.error ? 'MODELS_PAGE_1_NETWORK_ERROR' : `MODELS_PAGE_1_HTTP_${first.status}`);
    Object.assign(details, safeServerError(first));
    pages.push({ page: 1, status: first.status, itemCount: 0, bytes: first.bytes ?? 0 });
    return fail();
  }
  const firstJson = isRecord(first.json) ? first.json : {};
  const firstPagination = isRecord(firstJson.pagination) ? firstJson.pagination : null;
  if (!firstPagination) issues.push('MODELS_PAGINATION_MISSING');
  if (!Array.isArray(firstJson.items)) issues.push('MODELS_ITEMS_NOT_ARRAY');
  const firstItems = Array.isArray(firstJson.items) ? firstJson.items : [];
  let total = firstPagination && isNonNegativeInt(firstPagination.total) ? firstPagination.total : null;
  let totalPages = firstPagination && Number.isInteger(firstPagination.totalPages) && firstPagination.totalPages >= 0
    ? firstPagination.totalPages
    : null;
  if (total === null) issues.push('MODELS_TOTAL_MISSING');
  if (totalPages === null) {
    issues.push('MODELS_TOTAL_PAGES_MISSING');
    totalPages = 1;
  }
  if (totalPages > MAX_PAGES) issues.push(`MODELS_TOTAL_PAGES_EXCEEDS_LIMIT:${totalPages}`);
  details.total = total;
  details.totalPages = totalPages;
  pages.push({
    page: 1,
    status: first.status,
    itemCount: firstItems.length,
    bytes: first.bytes ?? 0,
    total: firstPagination?.total ?? null,
    totalPages: firstPagination?.totalPages ?? null,
  });
  allItems.push(...firstItems);

  const lastPage = Math.min(totalPages, MAX_PAGES);
  for (let page = 2; page <= lastPage; page++) {
    const res = await call(client, requests, `models:page:${page}`, `${base}/models?page=${page}&pageSize=${pageSize}`, { auth: true });
    if (res.error || res.status !== 200 || !Array.isArray(res.json?.items)) {
      issues.push(res.error ? `MODELS_PAGE_${page}_NETWORK_ERROR` : `MODELS_PAGE_${page}_FAILED`);
      pages.push({ page, status: res.status, itemCount: 0, bytes: res.bytes ?? 0, ...safeServerError(res) });
      break;
    }
    allItems.push(...res.json.items);
    pages.push({ page, status: res.status, itemCount: res.json.items.length, bytes: res.bytes ?? 0 });
  }
  if (pages.length < totalPages) issues.push(`MODELS_PAGES_NOT_COMPLETE:${pages.length}/${totalPages}`);

  const seen = new Set();
  let invalidEntries = 0;
  for (const item of allItems) {
    if (!isRecord(item) || !isNonEmptyString(item.modelId) || !isNonEmptyString(item.version)) {
      invalidEntries++;
      continue;
    }
    const key = `${item.modelId}@${item.version}#${item.revision ?? ''}`;
    if (seen.has(key)) issues.push(`MODELS_DUPLICATE_ENTRY:${item.modelId}@${item.version}`);
    seen.add(key);
  }
  details.collected = allItems.length;
  details.uniqueEntries = seen.size;
  details.invalidEntries = invalidEntries;
  if (invalidEntries > 0) issues.push(`MODELS_INVALID_ENTRIES:${invalidEntries}`);
  if (total !== null && allItems.length !== total) issues.push(`MODELS_COLLECTION_COUNT_MISMATCH:${allItems.length}/${total}`);
  if (total !== null && seen.size !== total) issues.push(`MODELS_UNIQUE_COUNT_MISMATCH:${seen.size}/${total}`);

  const activeItems = allItems.filter((item) => isRecord(item) && item.active === true);
  details.activeEntries = activeItems.map((item) => ({
    modelId: item.modelId ?? null,
    version: item.version ?? null,
    revision: item.revision ?? null,
    status: item.status ?? null,
    active: item.active ?? null,
    activeInModel: item.activeInModel ?? null,
    objectTypeId: item.objectTypeId ?? null,
    objectTypeName: item.objectTypeName ?? null,
  }));
  if (activeItems.length === 0) issues.push('NO_ACTIVE_MODEL_ENTRY');
  const activeByModel = new Map();
  for (const item of activeItems) {
    if (typeof item.modelId !== 'string') continue;
    activeByModel.set(item.modelId, [...(activeByModel.get(item.modelId) ?? []), item]);
  }
  for (const [modelId, list] of activeByModel) {
    if (list.length > 1) issues.push(`MULTIPLE_ACTIVE_ENTRIES:${modelId}:${list.length}`);
  }

  for (const item of activeItems) {
    const typeId = typeof item.modelId === 'string' ? item.modelId : '';
    if (!typeId) {
      issues.push('ACTIVE_ENTRY_MISSING_MODEL_ID');
      continue;
    }
    const entry = {
      typeId,
      directoryVersion: item.version ?? null,
      directoryRevision: item.revision ?? null,
      directoryDigestPrefix: typeof item.digest === 'string' ? item.digest.slice(0, 16) : null,
      httpStatus: null,
      passed: false,
      issues: [],
    };
    const res = await call(client, requests, `models:active:${typeId}`, `${base}/models/active?typeId=${encodeURIComponent(typeId)}`, { auth: true });
    entry.httpStatus = res.status;
    if (res.error) {
      entry.issues.push('NETWORK_ERROR');
      entry.transportError = res.error.message;
    } else if (res.status !== 200) {
      entry.issues.push(`HTTP_${res.status}`);
      Object.assign(entry, safeServerError(res));
    } else {
      const body = isRecord(res.json) ? res.json : {};
      const definition = isRecord(body.definition) ? body.definition : null;
      entry.status = body.status ?? null;
      entry.revision = body.revision ?? null;
      entry.definitionModelId = definition?.modelId ?? null;
      entry.definitionVersion = definition?.version ?? null;
      entry.objectTypeIds = Array.isArray(definition?.objectTypes)
        ? definition.objectTypes.map((objectType) => (isRecord(objectType) ? objectType.id ?? null : null))
        : null;
      entry.objectTypeCount = Array.isArray(definition?.objectTypes) ? definition.objectTypes.length : null;
      if (!definition) entry.issues.push('DEFINITION_MISSING');
      if (definition?.modelId !== typeId) entry.issues.push('DEFINITION_MODEL_ID_MISMATCH');
      if (body.status !== 'published') entry.issues.push('STATUS_NOT_PUBLISHED');
      const objectTypes = definition?.objectTypes;
      if (!(Array.isArray(objectTypes) && objectTypes.length === 1 && isRecord(objectTypes[0]) && objectTypes[0].id === typeId)) {
        entry.issues.push('OBJECT_TYPES_NOT_SINGLE_SELF');
      }
      if (definition?.version !== item.version) entry.issues.push('VERSION_MISMATCH_WITH_DIRECTORY');
      if (item.revision !== undefined && item.revision !== null) {
        entry.revisionMatchesDirectory = body.revision === item.revision;
      }
    }
    entry.passed = entry.issues.length === 0;
    details.activeChecks.push(entry);
  }

  const passed = issues.length === 0 && details.activeChecks.length > 0 && details.activeChecks.every((entry) => entry.passed);
  return {
    id: 'models-active-invariant',
    title: 'Every active model exposes one published single-type definition for its own modelId',
    passed,
    details,
  };
}

async function checkSemanticActiveTypes(client, requests) {
  const issues = [];
  const activeTypes = [];
  const details = {
    catalogHttpStatus: null,
    activeModelCount: 0,
    activeModels: [],
    modelChecks: [],
    objectTypeCount: 0,
    passedTypeCount: 0,
    failedTypeCount: 0,
    types: [],
    issues,
  };
  const check = {
    id: 'semantic-active-types',
    title: 'Every active catalog object type is readable through objects and table and its active definition carries a non-empty name',
    passed: false,
    details,
  };

  const catalog = await call(client, requests, 'semantic:catalog', '/metaontoos-platform/semantic-data-api/catalog', { auth: true });
  details.catalogHttpStatus = catalog.status;
  if (catalog.error || catalog.status !== 200 || !Array.isArray(catalog.json?.models)) {
    issues.push(catalog.error ? 'CATALOG_NETWORK_ERROR' : catalog.status !== 200 ? `CATALOG_HTTP_${catalog.status}` : 'CATALOG_RESPONSE_INVALID');
    Object.assign(details, safeServerError(catalog));
    return { check, activeTypes };
  }

  const activeModels = catalog.json.models.filter((model) => isRecord(model) && model.active === true);
  details.activeModelCount = activeModels.length;
  details.activeModels = activeModels.map((model) => ({
    modelId: isRecord(model.model) ? model.model.modelId ?? null : null,
    version: isRecord(model.model) ? model.model.version ?? null : null,
    digestPrefix: isRecord(model.model) && typeof model.model.digest === 'string' ? model.model.digest.slice(0, 16) : null,
    objectTypeCount: Array.isArray(model.objectTypes) ? model.objectTypes.length : null,
  }));
  if (activeModels.length === 0) issues.push('NO_ACTIVE_CATALOG_MODEL');

  const seen = new Set();
  for (const model of activeModels) {
    const modelRef = isRecord(model.model) ? model.model : null;
    const modelId = typeof modelRef?.modelId === 'string' ? modelRef.modelId : '';
    const version = typeof modelRef?.version === 'string' ? modelRef.version : '';
    const objectTypes = Array.isArray(model.objectTypes) ? model.objectTypes : [];

    // The semantic catalog contract carries only {id, propertyCount} per objectType. Names live in
    // the model definition, so read the active definition explicitly rather than requiring an
    // unpublished `name` field on the catalog.
    const modelCheck = {
      modelId: modelId || null,
      version: version || null,
      httpStatus: null,
      passed: false,
      issues: [],
      definitionTypes: [],
    };
    let definitionTypes = [];
    if (!modelId || !version) {
      modelCheck.issues.push('ACTIVE_MODEL_REF_MISSING');
    } else {
      const detailPath = `/metaontoos-platform/ontology-kernel-api/models/${encodeURIComponent(modelId)}/versions/${encodeURIComponent(version)}`;
      const detail = await call(client, requests, `semantic:definition:${modelId}@${version}`, detailPath, { auth: true });
      modelCheck.httpStatus = detail.status;
      if (detail.error) {
        modelCheck.issues.push('MODEL_DETAIL_NETWORK_ERROR');
        modelCheck.transportError = detail.error.message;
      } else if (detail.status !== 200) {
        modelCheck.issues.push(`MODEL_DETAIL_HTTP_${detail.status}`);
        Object.assign(modelCheck, safeServerError(detail));
      } else {
        const detailBody = isRecord(detail.json) ? detail.json : {};
        const definition = isRecord(detailBody.definition) ? detailBody.definition : null;
        const defTypes = Array.isArray(definition?.objectTypes) ? definition.objectTypes : null;
        if (!(definition && defTypes !== null)) {
          modelCheck.issues.push('MODEL_DETAIL_RESPONSE_INVALID');
        } else {
          if (definition.modelId !== modelId || definition.version !== version) modelCheck.issues.push('MODEL_DETAIL_IDENTITY_MISMATCH');
          if (defTypes.length === 0) modelCheck.issues.push('DEFINITION_OBJECT_TYPES_EMPTY');
          for (const type of defTypes) {
            const typeId = isRecord(type) && typeof type.id === 'string' ? type.id : null;
            const typeName = isRecord(type) && typeof type.name === 'string' ? type.name : null;
            const named = isNonEmptyString(typeName);
            modelCheck.definitionTypes.push({ id: typeId, name: named ? truncate(typeName, 200) : null, nameNonEmpty: named });
            if (!named) modelCheck.issues.push(`DEFINITION_OBJECT_TYPE_NAME_MISSING:${typeId ?? 'unknown'}`);
          }
          definitionTypes = defTypes;
        }
      }
    }
    modelCheck.passed = modelCheck.issues.length === 0;
    details.modelChecks.push(modelCheck);

    if (!Array.isArray(model.objectTypes) || objectTypes.length === 0) {
      issues.push(`ACTIVE_MODEL_WITHOUT_OBJECT_TYPES:${modelId || 'unknown'}`);
      continue;
    }
    for (const objectType of objectTypes) {
      const typeId = isRecord(objectType) && typeof objectType.id === 'string' ? objectType.id : '';
      if (!typeId) {
        issues.push(`ACTIVE_OBJECT_TYPE_ID_MISSING:${modelId || 'unknown'}`);
        continue;
      }
      if (seen.has(typeId)) {
        issues.push(`DUPLICATE_ACTIVE_OBJECT_TYPE:${typeId}`);
        continue;
      }
      seen.add(typeId);
      const definitionType = definitionTypes.find((type) => isRecord(type) && type.id === typeId);
      const inDefinition = Boolean(definitionType);
      const definitionName = isRecord(definitionType) && typeof definitionType.name === 'string' ? definitionType.name : null;
      const entry = {
        typeId,
        modelId: modelId || null,
        modelVersion: version || null,
        propertyCount: isNonNegativeInt(objectType.propertyCount) ? objectType.propertyCount : null,
        definitionName: isNonEmptyString(definitionName) ? truncate(definitionName, 200) : null,
        definitionNameNonEmpty: isNonEmptyString(definitionName),
        issues: [],
        passed: false,
      };
      if (modelCheck.httpStatus === 200 && definitionTypes.length > 0) {
        if (!inDefinition) entry.issues.push('CATALOG_TYPE_NOT_IN_DEFINITION');
        else if (!entry.definitionNameNonEmpty) entry.issues.push('DEFINITION_OBJECT_TYPE_NAME_MISSING');
      }
      let firstObjectId = null;

      const objectsRes = await call(client, requests, `semantic:objects:${typeId}`, `/metaontoos-platform/semantic-data-api/objects?typeId=${encodeURIComponent(typeId)}`, { auth: true });
      const objects = { httpStatus: objectsRes.status, bytes: objectsRes.bytes ?? null };
      if (objectsRes.error) {
        entry.issues.push('OBJECTS_NETWORK_ERROR');
        objects.transportError = objectsRes.error.message;
      } else if (objectsRes.status !== 200) {
        entry.issues.push(`OBJECTS_HTTP_${objectsRes.status}`);
        Object.assign(objects, safeServerError(objectsRes));
      } else {
        const body = isRecord(objectsRes.json) ? objectsRes.json : {};
        const pagination = isRecord(body.pagination) ? body.pagination : null;
        const items = Array.isArray(body.items) ? body.items : null;
        objects.total = pagination && isNonNegativeInt(pagination.total) ? pagination.total : null;
        objects.itemCount = items ? items.length : null;
        objects.modelVersion = isRecord(body.model) && typeof body.model.version === 'string' ? body.model.version : null;
        if (!(isRecord(objectsRes.json) && items !== null && pagination !== null && isNonNegativeInt(pagination.total))) {
          entry.issues.push('OBJECTS_RESPONSE_INVALID');
        } else if (objects.total === 0 && items.length !== 0) {
          entry.issues.push('OBJECTS_EMPTY_TOTAL_INCONSISTENT');
        }
        if (items && items.length > 0 && isRecord(items[0]) && typeof items[0].objectId === 'string') {
          firstObjectId = items[0].objectId;
        }
      }
      entry.objects = objects;

      const tableRes = await call(client, requests, `semantic:table:${typeId}`, `/metaontoos-platform/semantic-data-api/table?typeId=${encodeURIComponent(typeId)}`, { auth: true });
      const table = { httpStatus: tableRes.status, bytes: tableRes.bytes ?? null };
      if (tableRes.error) {
        entry.issues.push('TABLE_NETWORK_ERROR');
        table.transportError = tableRes.error.message;
      } else if (tableRes.status !== 200) {
        entry.issues.push(`TABLE_HTTP_${tableRes.status}`);
        Object.assign(table, safeServerError(tableRes));
      } else {
        const body = isRecord(tableRes.json) ? tableRes.json : {};
        const rows = Array.isArray(body.rows) ? body.rows : null;
        const columns = Array.isArray(body.columns) ? body.columns : null;
        table.total = isNonNegativeInt(body.total) ? body.total : null;
        table.rowCount = rows ? rows.length : null;
        table.columnCount = columns ? columns.length : null;
        table.modelVersion = isRecord(body.model) && typeof body.model.version === 'string' ? body.model.version : null;
        if (!(isRecord(tableRes.json) && isNonNegativeInt(body.total) && rows !== null && columns !== null)) {
          entry.issues.push('TABLE_RESPONSE_INVALID');
        } else if (table.total === 0 && rows.length !== 0) {
          entry.issues.push('TABLE_EMPTY_TOTAL_INCONSISTENT');
        }
      }
      entry.table = table;
      entry.passed = entry.issues.length === 0;
      details.types.push(entry);
      activeTypes.push({ typeId, firstObjectId });
    }
  }

  details.objectTypeCount = details.types.length;
  details.passedTypeCount = details.types.filter((entry) => entry.passed).length;
  details.failedTypeCount = details.objectTypeCount - details.passedTypeCount;
  check.passed = issues.length === 0 && details.modelChecks.every((modelCheck) => modelCheck.passed)
    && details.objectTypeCount > 0 && details.types.every((entry) => entry.passed);
  return { check, activeTypes };
}

async function checkPlatformRecords(client, requests, activeTypes) {
  const probes = [];
  for (const { typeId, firstObjectId } of activeTypes) {
    const useExisting = typeof firstObjectId === 'string' && firstObjectId.length > 0;
    const objectId = useExisting ? firstObjectId : ABSENT_RECORD_PROBE;
    const res = await call(
      client,
      requests,
      `records:${typeId}`,
      `/metaontoos-platform/data-api/records/${encodeURIComponent(typeId)}/${encodeURIComponent(objectId)}`,
      { auth: true },
    );
    const probe = {
      typeId,
      probeObjectId: objectId,
      probeKind: useExisting ? 'existing-object' : 'missing-object',
      httpStatus: res.status,
      reachable: false,
    };
    if (res.error) {
      probe.transportError = res.error.message;
      probe.issue = 'NETWORK_ERROR';
    } else if (res.status === 200) {
      if (isRecord(res.json) && res.json.objectId === objectId) {
        probe.reachable = true;
        probe.result = 'record-read';
        if (isNonNegativeInt(res.json.revision)) probe.recordRevision = res.json.revision;
      } else {
        probe.issue = 'RECORD_RESPONSE_INVALID';
      }
    } else if (res.status === 404) {
      const code = isRecord(res.json) && typeof res.json.code === 'string' ? res.json.code : null;
      probe.result = 'not-found';
      probe.errorCode = code;
      probe.reachable = code === 'PLATFORM_RECORD_NOT_FOUND';
      if (!probe.reachable) probe.issue = 'NOT_FOUND_WITHOUT_PLATFORM_RECORD_NOT_FOUND_CODE';
      if (isRecord(res.json) && typeof res.json.message === 'string') probe.serverMessage = truncate(res.json.message, 200);
    } else {
      probe.result = 'unexpected-status';
      probe.issue = `HTTP_${res.status}`;
      Object.assign(probe, safeServerError(res));
    }
    probes.push(probe);
  }
  const reachableTypes = probes.filter((probe) => probe.reachable).map((probe) => probe.typeId);
  const issues = [];
  if (activeTypes.length < 2) issues.push(`INSUFFICIENT_ACTIVE_TYPES:${activeTypes.length}`);
  if (reachableTypes.length < 2) issues.push(`INSUFFICIENT_REACHABLE_TYPES:${reachableTypes.length}`);
  for (const probe of probes) {
    if (!probe.reachable) issues.push(`UNREACHABLE:${probe.typeId}:${probe.issue ?? probe.errorCode ?? 'UNKNOWN'}`);
  }
  return {
    id: 'platform-records-readable',
    title: 'Platform-record API is reachable for at least two distinct active types',
    passed: reachableTypes.length >= 2,
    details: {
      requiredTypes: 2,
      candidateTypeCount: activeTypes.length,
      reachableTypeCount: reachableTypes.length,
      reachableTypes,
      probes,
      issues,
    },
  };
}

function summarizeChecks(checks) {
  const failed = checks.filter((check) => !check.passed);
  const defects = [];
  for (const check of failed) {
    if (check.id === 'release-revision') {
      if (check.details?.issue) defects.push(`release:${check.details.issue}`);
      else if (check.details?.httpStatus !== 200) defects.push(`release:HTTP_${check.details?.httpStatus}`);
    }
    if (check.id === 'models-active-invariant') {
      for (const issue of check.details?.issues ?? []) defects.push(`models:${issue}`);
      for (const entry of check.details?.activeChecks ?? []) {
        for (const issue of entry.issues ?? []) defects.push(`active:${entry.typeId}:${issue}`);
      }
    }
    if (check.id === 'semantic-active-types') {
      for (const issue of check.details?.issues ?? []) defects.push(`semantic:${issue}`);
      for (const modelCheck of check.details?.modelChecks ?? []) {
        for (const issue of modelCheck.issues ?? []) defects.push(`semantic-model:${modelCheck.modelId}:${issue}`);
      }
      for (const entry of check.details?.types ?? []) {
        for (const issue of entry.issues ?? []) defects.push(`semantic-type:${entry.typeId}:${issue}`);
      }
    }
    if (check.id === 'platform-records-readable') {
      for (const issue of check.details?.issues ?? []) defects.push(`records:${issue}`);
    }
  }
  const unique = [...new Set(defects)];
  return {
    checkCount: checks.length,
    passedCount: checks.length - failed.length,
    failedCount: failed.length,
    failedChecks: failed.map((check) => check.id),
    defectCount: unique.length,
    defects: unique,
  };
}

function redact(text, secrets) {
  let out = text;
  for (const secret of secrets) {
    if (typeof secret === 'string' && secret.length >= 4) out = out.split(secret).join('[REDACTED]');
  }
  return out;
}

async function finish(result, exitCode, outputPath, secrets) {
  result.finishedAt = new Date().toISOString();
  result.durationMs = Math.max(0, Date.parse(result.finishedAt) - Date.parse(result.startedAt));
  result.summary = result.checks.length > 0 ? summarizeChecks(result.checks) : result.summary;
  result.exitCode = exitCode;
  result.ok = exitCode === 0;
  const serialize = () => redact(JSON.stringify(result, null, 2) + '\n', secrets);
  let text = serialize();
  if (outputPath) {
    try {
      const absolute = path.resolve(outputPath);
      await mkdir(path.dirname(absolute), { recursive: true });
      await writeFile(absolute, text, 'utf8');
    } catch (error) {
      result.outputWriteError = truncate(error?.message ?? String(error), 300);
      result.exitCode = 2;
      result.ok = false;
      text = serialize();
    }
  }
  process.stdout.write(text);
  return result.exitCode;
}

async function main() {
  const startedAt = new Date().toISOString();
  const result = {
    tool: TOOL,
    version: TOOL_VERSION,
    mode: 'read-only',
    startedAt,
    finishedAt: null,
    durationMs: null,
    origin: null,
    expectedRevision: null,
    observedRevision: null,
    ok: false,
    exitCode: 2,
    credentialsSource: null,
    auth: null,
    summary: null,
    checks: [],
    requests: [],
    fatal: null,
  };
  let secrets = [];
  let options = null;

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
    result.origin = options.origin;
    result.expectedRevision = options.expectedRevision;
    const client = createHttpClient(options.origin, options.timeoutMs);
    const requests = result.requests;

    const releaseCheck = await checkRelease(client, options.expectedRevision, requests);
    result.checks.push(releaseCheck);
    result.observedRevision = releaseCheck.details.observedRevision;

    let credentials;
    try {
      credentials = await loadCredentials(options.credentialsPath);
    } catch (error) {
      result.fatal = {
        stage: 'credentials',
        message: error instanceof UsageError ? error.message : 'Credentials could not be loaded.',
      };
      return await finish(result, 2, options.output, secrets);
    }
    secrets = [credentials.password];
    result.credentialsSource = credentials.source;

    const loginResult = await login(client, credentials, requests);
    result.auth = loginResult.details;
    if (!loginResult.ok) {
      result.fatal = {
        stage: loginResult.stage ?? 'login',
        message: 'Real account login did not complete; see auth for sanitized details.',
      };
      return await finish(result, 2, options.output, secrets);
    }

    const modelsCheck = await checkModelsAndActive(client, requests, options.pageSize);
    result.checks.push(modelsCheck);
    const semantic = await checkSemanticActiveTypes(client, requests);
    result.checks.push(semantic.check);
    const recordsCheck = await checkPlatformRecords(client, requests, semantic.activeTypes);
    result.checks.push(recordsCheck);

    const exitCode = result.checks.every((check) => check.passed) ? 0 : 1;
    return await finish(result, exitCode, options.output, secrets);
  } catch (error) {
    result.fatal = {
      stage: 'unexpected',
      message: truncate(error?.message ?? String(error), 500),
    };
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
