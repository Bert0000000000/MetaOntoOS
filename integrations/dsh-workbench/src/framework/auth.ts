export type PlatformConfig = {
  authMode?: 'account';
  supabaseUrl: string | null;
  supabasePublishableKey: string | null;
  allowPreview: boolean;
};

export type PlatformIdentity = { label: string; isPreview: boolean; id?: string; principalId?: string; email?: string; expiresAt?: string };
export type SessionStorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export type PlatformAuthConfig =
  | { kind: 'account'; previewAvailable: false }
  | { kind: 'configured'; url: string; key: string; previewAvailable: false }
  | { kind: 'unconfigured' | 'invalid'; message: string; previewAvailable: boolean };

const previewStorageKey = 'metaontoos.frontend.preview.v1';
const previewIdentity: PlatformIdentity = { label: '本地预览', isPreview: true };

function isPublicKey(key: string): boolean {
  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) return true;
  const parts = key.split('.');
  if (parts.length !== 3 || parts.some((part) => !/^[A-Za-z0-9_-]+$/.test(part))) return false;
  try {
    const encoded = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const claims: unknown = JSON.parse(atob(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, '=')));
    return typeof claims === 'object' && claims !== null && 'role' in claims && claims.role === 'anon';
  } catch {
    return false;
  }
}

/** Checks browser-safe configuration only; Auth still verifies the user's session with the server. */
export function validatePlatformConfig(config: PlatformConfig): PlatformAuthConfig {
  if (config.authMode === 'account') return { kind: 'account', previewAvailable: false };
  const url = config.supabaseUrl?.trim() ?? '';
  const key = config.supabasePublishableKey?.trim() ?? '';
  if (!url && !key) {
    return { kind: 'unconfigured', message: '身份服务尚未配置。', previewAvailable: config.allowPreview };
  }
  if (!url || !key) {
    return { kind: 'invalid', message: '身份服务配置不完整，请联系平台管理员。', previewAvailable: false };
  }
  if (!isPublicKey(key)) {
    return { kind: 'invalid', message: '身份服务配置有误：前端仅接受公开 publishable 或 anon key。', previewAvailable: false };
  }
  try {
    const parsed = new URL(url);
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
    if ((parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && local)) || parsed.username || parsed.password || parsed.search || parsed.hash) {
      return { kind: 'invalid', message: '身份服务地址不符合要求，请联系平台管理员。', previewAvailable: false };
    }
    return { kind: 'configured', url: parsed.href.replace(/\/+$/, ''), key, previewAvailable: false };
  } catch {
    return { kind: 'invalid', message: '身份服务地址无效，请联系平台管理员。', previewAvailable: false };
  }
}

export function readPreviewIdentity(config: PlatformConfig, storage: SessionStorageLike): PlatformIdentity | null {
  if (!validatePlatformConfig(config).previewAvailable) return null;
  try {
    return storage.getItem(previewStorageKey) === '1' ? { ...previewIdentity } : null;
  } catch {
    return null;
  }
}

export function enterPreview(config: PlatformConfig, storage: SessionStorageLike): PlatformIdentity {
  if (!validatePlatformConfig(config).previewAvailable) throw new Error('当前环境不允许本地预览。');
  try {
    storage.setItem(previewStorageKey, '1');
  } catch {
    throw new Error('浏览器未允许保存当前页面会话，请启用会话存储后重试。');
  }
  return { ...previewIdentity };
}

export function clearPreview(storage: SessionStorageLike): void {
  try {
    storage.removeItem(previewStorageKey);
  } catch {
    // Signing out in the current page must remain possible when browser storage is unavailable.
  }
}

function errorField(error: unknown, field: 'code' | 'message' | 'name'): string {
  if (typeof error !== 'object' || error === null || !(field in error)) return '';
  const value = error[field as keyof typeof error];
  return typeof value === 'string' ? value : '';
}

export function isMissingSession(error: unknown): boolean {
  return errorField(error, 'name') === 'AuthSessionMissingError' || errorField(error, 'code') === 'session_not_found';
}

export function authErrorMessage(error: unknown): string {
  const code = errorField(error, 'code');
  if (['invalid_credentials', 'invalid_login_credentials'].includes(code)) return '邮箱或密码不正确，请检查后重试。';
  if (code === 'email_not_confirmed') return '此邮箱尚未验证，请先完成邮箱验证。';
  if (code === 'user_banned') return '此账号暂时无法登录，请联系平台管理员。';
  if (['over_request_rate_limit', 'over_email_send_rate_limit'].includes(code)) return '请求过于频繁，请稍后重试。';
  if (['session_expired', 'refresh_token_not_found', 'refresh_token_already_used', 'bad_jwt'].includes(code)) return '登录会话已失效，请重新登录。';
  if (code === 'request_timeout' || /fetch|network|timeout|timed out/i.test(errorField(error, 'message'))) return '暂时无法连接身份服务，请检查网络后重试。';
  return '登录未完成，请稍后重试或联系平台管理员。';
}
