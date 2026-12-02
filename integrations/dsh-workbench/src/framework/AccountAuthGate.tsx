import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createHttpAuthService, SESSION_EXPIRED_EVENT } from '../../../../frontend/packages/workbench/src/services/http-auth-service.ts';
import type { PlatformIdentity } from './auth';

// The official liveshare plugin replaces globalThis.fetch with its carrier fetch,
// which routes unknown paths through the native connection and can stall while that
// connection is reconnecting. Auth session checks must reach the HTTP host directly.
const directFetch: typeof fetch = (input, init = {}) => new Promise((resolve, reject) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const xhr = new XMLHttpRequest();
  xhr.open(init.method ?? 'GET', url, true);
  xhr.withCredentials = true;
  xhr.responseType = 'text';
  new Headers(init.headers).forEach((value, key) => xhr.setRequestHeader(key, value));
  const signal = init.signal;
  let settled = false;
  const cleanup = () => { settled = true; signal?.removeEventListener('abort', onAbort); };
  const fail = (error: Error) => { if (!settled) { cleanup(); reject(error); } };
  const onAbort = () => { xhr.abort(); fail(new DOMException('Aborted', 'AbortError')); };
  if (signal?.aborted) { reject(new DOMException('Aborted', 'AbortError')); return; }
  signal?.addEventListener('abort', onAbort, { once: true });
  xhr.onload = () => {
    if (settled) return;
    const headers = new Headers();
    for (const line of xhr.getAllResponseHeaders().trim().split(/[\r\n]+/)) {
      const index = line.indexOf(':');
      if (index > 0) headers.append(line.slice(0, index).trim(), line.slice(index + 1).trim());
    }
    cleanup();
    resolve(new Response(xhr.responseText, { status: xhr.status, statusText: xhr.statusText, headers }));
  };
  xhr.onerror = () => fail(new TypeError('Network request failed'));
  xhr.onabort = () => fail(new DOMException('Aborted', 'AbortError'));
  xhr.send((init.body ?? null) as XMLHttpRequestBodyInit | null);
});

function readSessionView(): PlatformIdentity | null {
  if (typeof document === 'undefined') return null;
  const raw = document.cookie.split(';').map(part => part.trim()).find(part => part.startsWith('metaontoos_session_view='));
  if (!raw) return null;
  try {
    let encoded = raw.slice('metaontoos_session_view='.length).replaceAll('-', '+').replaceAll('_', '/');
    encoded = encoded.padEnd(Math.ceil(encoded.length / 4) * 4, '=');
    const view = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(encoded), char => char.charCodeAt(0))));
    if (!view?.user?.id || !view.user.label || !Number.isFinite(Date.parse(view.expiresAt)) || Date.parse(view.expiresAt) <= Date.now()) return null;
    return { ...view.user, expiresAt: view.expiresAt, isPreview: false };
  } catch { return null; }
}

function clearSessionView(): void {
  if (typeof document !== 'undefined') document.cookie = 'metaontoos_session_view=; Path=/; Max-Age=0; SameSite=Strict';
}

export function AccountAuthGate({ children, onEnter }: { children: (identity: PlatformIdentity, signOut: () => Promise<void>) => React.ReactNode; onEnter?: () => void }): JSX.Element {
  const [auth] = useState(() => createHttpAuthService({ fetch: directFetch }));
  const initial = useRef(readSessionView());
  const [identity, setIdentity] = useState<PlatformIdentity | null>(initial.current);
  const [checking, setChecking] = useState(!initial.current), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const active = useRef(false), revision = useRef(0), pending = useRef<AbortController | null>(null), busyRef = useRef(false), logoutStarted = useRef(false);
  const entered = useRef(onEnter); entered.current = onEnter;
  useEffect(() => {
    active.current = true;
    async function verify(): Promise<void> {
      if (busyRef.current || logoutStarted.current) return;
      const current = ++revision.current, abort = new AbortController();
      pending.current?.abort(); pending.current = abort;
      try {
        const session = await auth.session(abort.signal);
        if (!active.current || abort.signal.aborted || current !== revision.current) return;
        if (!session || Date.parse(session.expiresAt) <= Date.now()) { setIdentity(null); setError('登录会话已失效，请重新登录。'); }
        else {
          setIdentity({ ...session.user, expiresAt: session.expiresAt, isPreview: false });
          setError('');
        }
      } catch {
        if (!active.current || abort.signal.aborted || current !== revision.current) return;
        setIdentity(null); setError('暂时无法确认登录会话，请重试或重新登录。');
      } finally {
        if (active.current && !abort.signal.aborted && current === revision.current) setChecking(false);
      }
    }
    function expire(): void {
      clearSessionView(); revision.current++; pending.current?.abort(); setIdentity(null); setChecking(false); setError('登录会话已失效，请重新登录。');
    }
    const focus = (): void => { void verify(); };
    const interval = window.setInterval(focus, 60_000);
    window.addEventListener('focus', focus);
    window.addEventListener(SESSION_EXPIRED_EVENT, expire);
    void verify();
    return () => {
      active.current = false; revision.current++; pending.current?.abort(); window.clearInterval(interval);
      window.removeEventListener('focus', focus); window.removeEventListener(SESSION_EXPIRED_EVENT, expire);
    };
  }, [auth]);
  useEffect(() => { if (identity?.id) entered.current?.(); }, [identity?.id]);
  useEffect(() => {
    if (!identity?.expiresAt) return;
    const timeout = window.setTimeout(() => {
      revision.current++; pending.current?.abort(); setIdentity(null); setChecking(false); setError('登录会话已失效，请重新登录。');
    }, Math.min(Math.max(Date.parse(identity.expiresAt) - Date.now(), 0), 2_147_483_647));
    return () => window.clearTimeout(timeout);
  }, [identity?.expiresAt]);
  const signOut = useCallback(async (): Promise<void> => {
    if (busyRef.current) return;
    busyRef.current = true; logoutStarted.current = true; revision.current++; pending.current?.abort();
    setIdentity(null); setChecking(false); setBusy(true); setError('');
    const abort = new AbortController(); pending.current = abort;
    try {
      await auth.logout(abort.signal);
      clearSessionView();
      if (active.current && !abort.signal.aborted) window.location.assign('/login');
    } catch {
      if (active.current && !abort.signal.aborted) setError('暂时无法确认退出，请重试退出。');
    } finally {
      if (active.current && !abort.signal.aborted) { busyRef.current = false; setBusy(false); }
    }
  }, [auth]);
  if (identity) return <>{children(identity, signOut)}</>;
  return <div className="mp-login mp-login--loading" role="dialog" aria-modal="true" aria-label="平台登录" data-testid="platform-login">
    <main className="mp-login-entry"><div className="mp-login-form-area"><div className="mp-login-section-label">HuntianOS · 统一工作台</div><h2>登录工作台</h2>
      {checking || busy ? <p role="status" className="mp-login-description">{busy ? '正在退出账号…' : '正在确认登录会话…'}</p> : <>
        {error && <p role="alert" className="mp-login-error">{error}</p>}
        {logoutStarted.current ? <button type="button" className="mp-login-submit" onClick={() => { void signOut(); }}>重试退出</button> : <a className="mp-login-submit" tabIndex={0} href="/login">前往登录<span aria-hidden="true">→</span></a>}
      </>}
    </div></main>
  </div>;
}
