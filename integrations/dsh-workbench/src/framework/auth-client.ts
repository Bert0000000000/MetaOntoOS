import type { PlatformIdentity } from './auth.ts';
import { notifySessionExpired } from '../../../../frontend/packages/workbench/src/services/http-auth-service.ts';

export function platformIdentityKey(identity: PlatformIdentity | null): string {
  if (!identity) return 'signed-out';
  return identity.id ? `account:${identity.id}:${identity.principalId || ''}` : `${identity.isPreview ? 'preview' : 'legacy'}:${identity.label}`;
}
/** Session expiry is part of the binding key: re-login rotates the cookie even
 * when the account and principal stay the same, so the recognition binding must
 * be recreated instead of continuing to send the previous session cookie. */
export function platformBindingIdentityKey(identity: PlatformIdentity | null, generation: number): string | undefined {
  if (!identity) return undefined;
  return `${platformIdentityKey(identity)}@${generation}:${identity.expiresAt ?? ''}`;
}
export function accountSessionId(identity: PlatformIdentity, sessionId = 'workspace'): string {
  return identity.id ? `account:${identity.id}:${sessionId}` : sessionId;
}
export function clearAccountEditBuffers(storage: Pick<Storage, 'length' | 'key' | 'removeItem'>, identity: PlatformIdentity): void {
  if (!identity.id) return;
  const namespace = encodeURIComponent(`account:${identity.id}:`);
  try {
    const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index));
    for (const key of keys) {
      if (key && (key === `metaontoos-shared-edit:${identity.principalId}` || key.startsWith(`metaontoos-ontology-edit-buffer-v1:${namespace}`) || key.startsWith(`metaontoos-modeling-input-v1:${namespace}`) || key.startsWith(`metaontoos-object-unsent:${namespace}`))) storage.removeItem(key);
    }
  } catch { /* Current-page component state still ends when browser storage is unavailable. */ }
}
/** Do not deliver an old account's response or allow its 401 to invalidate a replacement account. */
export function createIdentityFetch(currentIdentity: () => PlatformIdentity | null, transport: typeof globalThis.fetch = globalThis.fetch.bind(globalThis), stillCurrent: () => boolean = () => true): typeof globalThis.fetch {
  return async (input, options) => {
    const identity = platformIdentityKey(currentIdentity());
    const response = await transport(input, options);
    if (!stillCurrent() || identity !== platformIdentityKey(currentIdentity())) throw new DOMException('账号已切换，请重新读取。', 'AbortError');
    if (response.status === 401) notifySessionExpired();
    return response;
  };
}
