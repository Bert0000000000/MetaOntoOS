import type { AccountSession, AuthService, LoginAccount } from '../contracts/auth.ts';

export const SESSION_EXPIRED_EVENT = 'metaontoos:session-expired';
export function notifySessionExpired(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
}
export class AuthServiceError extends Error {
  readonly status: number;
  readonly code: string;
  readonly uncertain: boolean;
  constructor(message: string, status = 503, code = 'UNAVAILABLE', uncertain = false) {
    super(message); this.name = 'AuthServiceError'; this.status = status; this.code = code; this.uncertain = uncertain;
  }
}
const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const text = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
function invalidResponse(): AuthServiceError { return new AuthServiceError('身份服务响应无效，请稍后重试。', 502, 'INVALID_RESPONSE', true); }
function account(value: unknown): LoginAccount {
  if (!record(value) || !text(value.id) || !text(value.principalId) || !text(value.email)) throw invalidResponse();
  return { id: value.id, principalId: value.principalId, email: value.email };
}
function session(value: unknown): AccountSession {
  if (!record(value) || !record(value.user) || !text(value.user.label) || !text(value.expiresAt) || !Number.isFinite(Date.parse(value.expiresAt))) throw invalidResponse();
  return { user: { ...account(value.user), label: value.user.label }, expiresAt: value.expiresAt };
}
function safeError(status: number, code: string): string {
  if (status === 429 || ['RATE_LIMITED', 'OVER_REQUEST_RATE_LIMIT'].includes(code)) return '请求过于频繁，请稍后重试。';
  if (['INVALID_CREDENTIALS', 'INVALID_LOGIN_CREDENTIALS'].includes(code)) return '邮箱或密码不正确，请检查后重试。';
  if (['WEAK_PASSWORD', 'PASSWORD_INVALID', 'INVALID_PASSWORD'].includes(code)) return '密码需为 12 至 128 位，包含大小写字母、数字和符号。';
  if (['BOOTSTRAP_TOKEN_INVALID', 'INVALID_BOOTSTRAP_TOKEN', 'BOOTSTRAP_DENIED'].includes(code)) return '初始化入口已失效，请使用管理员提供的初始化入口。';
  if (['BOOTSTRAP_CLOSED', 'ALREADY_INITIALIZED', 'BOOTSTRAP_ALREADY_COMPLETED'].includes(code)) return '管理员初始化已完成，请刷新后登录。';
  if (status === 401) return '邮箱或密码不正确，或登录会话已失效，请重新登录。';
  if (status === 403) return '当前账号没有执行此操作的权限，或人员身份已停用。';
  if (status === 409) return '账号或人员已有绑定，或配置已变化，请刷新账号绑定后核对。';
  if (status === 400 || status === 422) return '请检查邮箱、人员和密码要求后重试。';
  return '暂时无法连接身份服务，请稍后重试。';
}

/** Provider credentials remain on the server. This client accepts only same-origin account descriptors. */
export function createHttpAuthService(options: { fetch?: typeof globalThis.fetch } = {}): AuthService {
  const transport = options.fetch ?? globalThis.fetch.bind(globalThis);
  async function request(path: string, body?: unknown, signal?: AbortSignal): Promise<unknown> {
    signal?.throwIfAborted();
    let response: Response;
    try {
      response = await transport('/metaontoos-platform/auth' + path, { method: body === undefined ? 'GET' : 'POST', credentials: 'same-origin', cache: 'no-store', signal,
        headers: { Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new AuthServiceError('暂时无法连接身份服务，请稍后重试。', 0, 'NETWORK_ERROR', true);
    }
    let value: unknown;
    try { value = await response.json(); } catch { value = null; }
    signal?.throwIfAborted();
    if (!response.ok) {
      const code = record(value) && typeof value.code === 'string' ? value.code.toUpperCase() : 'REQUEST_FAILED';
      if (response.status === 401 && path === '/accounts') notifySessionExpired();
      const message = ['/initialize','/bootstrap'].includes(path) && response.status === 403 ? '初始化入口无法验证或已经失效，请使用管理员提供的初始化入口。' : safeError(response.status, code);
      throw new AuthServiceError(message, response.status, code, response.status >= 500);
    }
    return value;
  }
  async function accounts(signal?: AbortSignal): Promise<LoginAccount[]> {
    const value = await request('/accounts', undefined, signal);
    if (!record(value) || !Array.isArray(value.accounts)) throw invalidResponse();
    return value.accounts.map(account);
  }
  return {
    async config(signal) {
      const value = await request('/config', undefined, signal);
      if (!record(value)) throw invalidResponse();
      if (value.mode === 'preview') return { mode: 'preview' };
      if (value.mode !== 'account' || typeof value.bootstrapRequired !== 'boolean') throw invalidResponse();
      // PUB-01: the bootstrap address is only served while initialization is open. Keep accepting
      // it then, tolerate its absence afterwards, and normalize so the contract stays a string.
      if (value.bootstrapEmail !== undefined && typeof value.bootstrapEmail !== 'string') throw invalidResponse();
      const bootstrapEmail = text(value.bootstrapEmail) ? value.bootstrapEmail : '';
      if (value.bootstrapRequired && !bootstrapEmail) throw invalidResponse();
      if(Object.hasOwn(value,'bootstrapAuthorized')&&typeof value.bootstrapAuthorized!=='boolean')throw invalidResponse();
      return { mode: 'account', bootstrapRequired: value.bootstrapRequired, bootstrapEmail, ...(typeof value.bootstrapAuthorized==='boolean'?{bootstrapAuthorized:value.bootstrapAuthorized}:{}), ...(value.personalRuntime===true?{personalRuntime:true}:{}) };
    },
    async authorizeBootstrap(input,signal){const value=await request('/bootstrap',input,signal);if(!record(value)||value.ok!==true)throw invalidResponse();},
    async login(input, signal) { return session(await request('/login', input, signal)); },
    async initialize(input, signal) { return session(await request('/initialize', input, signal)); },
    async session(signal) {
      try { return session(await request('/session', undefined, signal)); }
      catch (error) { if (error instanceof AuthServiceError && error.status === 401) return null; throw error; }
    },
    async logout(signal) { await request('/logout', {}, signal); },
    accounts,
    async createAccount(input, signal) {
      try { return account(await request('/accounts', input, signal)); }
      catch (error) {
        if (!(error instanceof AuthServiceError) || !error.uncertain || signal?.aborted) throw error;
        // A lost response may follow a committed creation. Read back before another password mutation is possible.
        const bindings = await accounts(signal).catch(() => { throw new AuthServiceError('账号创建结果尚未确认，请先刷新账号绑定，核对后再操作。', 503, 'CREATE_UNCONFIRMED', true); });
        const existing = bindings.find(item => item.principalId === input.principalId && item.email.toLowerCase() === input.email.trim().toLowerCase());
        if (existing) return existing;
        throw new AuthServiceError('账号创建结果尚未确认，已读回当前绑定；请核对后再操作。', 503, 'CREATE_UNCONFIRMED', true);
      }
    },
  };
}
