#!/usr/bin/env node
/** demo seed 的最小 API 客户端：只走 3107 网关 + 宿主会话，不直连数据库。 */

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export class DemoSeedError extends Error {
  constructor(message, { code = 'DEMO_SEED_ERROR', status = 0, body = null } = {}) {
    super(message);
    this.name = 'DemoSeedError';
    this.code = code;
    this.status = status;
    this.body = body;
  }
}

export function loadDemoConfig(path = process.env.METAONTOOS_DEMO_CONFIG) {
  if (!path) throw new DemoSeedError('缺少 demo 运行配置路径（传参或设置 METAONTOOS_DEMO_CONFIG）。', { code: 'CONFIG_UNREADABLE' });
  let config;
  try {
    config = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new DemoSeedError(`无法读取 demo 运行配置：${path}（${error?.message ?? error}）`, { code: 'CONFIG_UNREADABLE' });
  }
  return config;
}

/** demo 目标守卫：不接受生产/开发工作区，也不接受缺字段的配置。 */
export function assertDemoTarget(raw, { workspaceId = 'demo-ontology' } = {}) {
  const failures = [];
  if (raw?.demo !== true) failures.push('config.demo !== true');
  if (raw?.workspaceId !== workspaceId) failures.push(`workspaceId=${raw?.workspaceId ?? '(缺失)'} 不是 ${workspaceId}`);
  if (raw?.ontologyKernel?.namespace !== 'metaontoos_demo') failures.push(`ontologyKernel.namespace=${raw?.ontologyKernel?.namespace ?? '(缺失)'} 不是 metaontoos_demo`);
  if (raw?.objectStorage?.bucket !== 'metaontoos-demo') failures.push(`objectStorage.bucket=${raw?.objectStorage?.bucket ?? '(缺失)'} 不是 metaontoos-demo`);
  if (Number(raw?.port) !== 3108) failures.push(`port=${raw?.port ?? '(缺失)'} 不是 3108`);
  if (failures.length) {
    throw new DemoSeedError(`隔离守卫失败：${failures.join('；')}`, { code: 'NOT_DEMO_TARGET' });
  }
  return {
    demo: true,
    workspaceId: raw.workspaceId,
    operatorId: raw.operatorId,
    apiPort: Number(raw.port),
    webOrigin: raw.webOrigin,
    database: maskDatabaseUrl(raw.databaseUrl),
    neo4j: { origin: raw.ontologyKernel.origin, namespace: raw.ontologyKernel.namespace },
    bucket: raw.objectStorage.bucket,
  };
}

export function maskDatabaseUrl(value) {
  if (typeof value !== 'string' || !value) return '(未配置)';
  try {
    const url = new URL(value);
    return `${url.protocol}//${url.username ? `${url.username}:***@` : ''}${url.host}${url.pathname}`;
  } catch {
    return '(无法解析，已隐藏)';
  }
}

export function redact(value) {
  if (Array.isArray(value)) return value.map(redact);
  if (!value || typeof value !== 'object') return value;
  const output = {};
  for (const [key, item] of Object.entries(value)) {
    if (/password|secret|token|key|authorization|cookie/i.test(key) && typeof item === 'string') output[key] = '***';
    else output[key] = redact(item);
  }
  return output;
}

export async function connect({ base = process.env.METAONTOOS_DEMO_PUBLIC_ORIGIN || 'http://127.0.0.1:3107', prefix = '/metaontoos-platform', timeoutMs = 120000, apiOrigin = 'http://127.0.0.1:3108', apiToken = '', origin: webOrigin = '', sessionCookie = '' } = {}) {
  const origin = base.replace(/\/$/, '');
  const pathPrefix = prefix.replace(/\/$/, '');
  let cookie = sessionCookie || process.env.METAONTOOS_SESSION_COOKIE || '';
  if (cookie) {
    // Cloud deployments close demo dev-login: reuse the caller's host session instead.
    if (!cookie.startsWith('metaontoos_session=')) throw new DemoSeedError('宿主会话 Cookie 无效。', { code: 'SESSION_INVALID' });
  } else {
    const login = await fetch(`${origin}${pathPrefix}/auth/dev-login`, {
      redirect: 'manual',
      headers: { origin, accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (login.status !== 303 && login.status !== 200) {
      throw new DemoSeedError(`dev-login 失败（HTTP ${login.status}）；云上请设置 METAONTOOS_SESSION_COOKIE`, { code: 'LOGIN_FAILED', status: login.status });
    }
    cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];
    if (!cookie.startsWith('metaontoos_session=')) {
      throw new DemoSeedError('dev-login 未返回 demo 会话 Cookie', { code: 'LOGIN_NO_SESSION' });
    }
  }
  const sessionResponse = await fetch(`${origin}${pathPrefix}/auth/session`, {
    headers: { cookie, accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  const session = await sessionResponse.json().catch(() => null);
  if (!sessionResponse.ok || !session?.user?.id) {
    throw new DemoSeedError(`/auth/session 不可读（HTTP ${sessionResponse.status}）`, { code: 'SESSION_UNREADABLE', status: sessionResponse.status });
  }
  const account = session.user.id;
  const baseHeaders = { cookie, accept: 'application/json', 'x-metaontoos-account-match': account, origin };

  async function request(method, path, body, extraHeaders = {}) {
    const init = { method, headers: { ...baseHeaders, ...extraHeaders }, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) };
    if (body !== undefined) {
      init.headers['content-type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    let response;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      try {
        response = await fetch(`${origin}${pathPrefix}${path}`, init);
      } catch (error) {
        const retryable = error?.name === 'TimeoutError' || error?.name === 'AbortError' || /aborted|timeout/i.test(String(error?.message ?? ''));
        if (retryable && attempt < 3) {
          await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
          continue;
        }
        throw new DemoSeedError(`${method} ${path} 网络失败：${error?.message ?? error}`, { code: 'NETWORK_FAILED' });
      }
      if (response.status !== 429) break;
      const retryAfter = Number(response.headers.get('retry-after'));
      const waitMs = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 5000;
      await response.text().catch(() => '');
      await new Promise((resolve) => setTimeout(resolve, Math.min(waitMs + 250, 60000)));
    }
    if (!response) throw new DemoSeedError(`${method} ${path} 没有响应`, { code: 'NETWORK_FAILED' });
    const text = await response.text();
    let payload = null;
    try { payload = text ? JSON.parse(text) : null; } catch { payload = text.slice(0, 1000); }
    return { status: response.status, ok: response.ok, body: payload, bytes: Buffer.byteLength(text) };
  }

  async function json(method, path, body, extraHeaders) {
    const response = await request(method, path, body, extraHeaders);
    if (!response.ok) {
      throw new DemoSeedError(`${method} ${path} → HTTP ${response.status} ${response.body?.code ?? ''} ${response.body?.message ?? ''}`.trim(), {
        code: response.body?.code ?? 'HTTP_ERROR',
        status: response.status,
        body: response.body,
      });
    }
    return response.body;
  }

  return { origin, prefix: pathPrefix, account, cookie, request, json, session: session.user, directRequest, directJson };

  /**
   * 应用中心的路由在宿主层会拒绝 x-metaontoos-account-match，而网关的业务代理又要求它。
   * 应用类请求因此走宿主的私有边界：3108 + 私有配置里的宿主令牌 + 会话 Cookie，
   * 由后端 requireIdentity() 决定身份；不直连数据库，也不绕过宿主令牌。
   */
  async function directRequest(method, path, body, extraHeaders = {}) {
    if (!apiToken) throw new DemoSeedError('应用 API 需要私有配置中的宿主令牌（apiToken）。', { code: 'HOST_TOKEN_MISSING' });
    const init = {
      method,
      headers: {
        authorization: `Bearer ${apiToken}`,
        cookie,
        accept: 'application/json',
        ...(webOrigin ? { origin: webOrigin } : {}),
        ...extraHeaders,
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    };
    if (body !== undefined) {
      init.headers['content-type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    const response = await fetch(`${apiOrigin.replace(/\/$/, '')}${path}`, init);
    const text = await response.text();
    let payload = null;
    try { payload = text ? JSON.parse(text) : null; } catch { payload = text.slice(0, 1000); }
    return { status: response.status, ok: response.ok, body: payload, bytes: Buffer.byteLength(text) };
  }

  async function directJson(method, path, body, extraHeaders) {
    const response = await directRequest(method, path, body, extraHeaders);
    if (!response.ok) {
      throw new DemoSeedError(`${method} ${path} → HTTP ${response.status} ${response.body?.code ?? ''} ${response.body?.message ?? ''}`.trim(), {
        code: response.body?.code ?? 'HTTP_ERROR',
        status: response.status,
        body: response.body,
      });
    }
    return response.body;
  }
}

/** 确定性 UUID（v4 形状）用于导入幂等键。 */
export function uuidFromText(value) {
  const hash = createHash('sha256').update(String(value)).digest('hex');
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

export async function readGitPin(cwd) {
  const { execFileSync } = await import('node:child_process');
  try {
    const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' }).trim();
    const dirty = execFileSync('git', ['status', '--porcelain'], { cwd, encoding: 'utf8' }).trim().length > 0;
    return { sha, dirty };
  } catch {
    return { sha: null, dirty: null };
  }
}
