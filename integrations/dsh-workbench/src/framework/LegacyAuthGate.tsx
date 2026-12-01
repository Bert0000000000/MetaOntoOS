import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { authErrorMessage, clearPreview, enterPreview, isMissingSession, readPreviewIdentity, validatePlatformConfig, type PlatformConfig, type PlatformIdentity } from './auth';

type AuthGateProps = {
  config: PlatformConfig;
  children: (identity: PlatformIdentity, signOut: () => Promise<void>) => React.ReactNode;
  onEnter?: () => void;
};

function BrandMark(): JSX.Element {
  return <svg viewBox="0 0 36 36" width="36" height="36" aria-hidden="true"><path d="M4 27V9l14 9L32 9v18L18 18 4 27Z" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" /><path d="m4 9 14-6 14 6M4 27l14 6 14-6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" /></svg>;
}

function EyeIcon({ visible }: { visible: boolean }): JSX.Element {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" />{visible && <path d="m3 3 18 18" />}</svg>;
}

export function LegacyAuthGate({ config, children, onEnter }: AuthGateProps): JSX.Element {
  const validated = useMemo(() => validatePlatformConfig(config), [config.supabaseUrl, config.supabasePublishableKey, config.allowPreview]);
  const [identity, setIdentity] = useState<PlatformIdentity | null>(null);
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const gateRef = useRef<HTMLDivElement>(null);
  const clientRef = useRef<SupabaseClient | null>(null);
  const storageKeyRef = useRef<string | null>(null);
  const identityRef = useRef<PlatformIdentity | null>(null);
  const busyRef = useRef(false);
  const verificationRevisionRef = useRef(0);
  identityRef.current = identity;

  useEffect(() => {
    let active = true;
    verificationRevisionRef.current += 1;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setIdentity(null);
    setError('');
    setChecking(true);
    setPassword('');
    clientRef.current = null;
    storageKeyRef.current = null;
    if (validated.kind !== 'configured') {
      if (validated.previewAvailable) {
        try {
          if (window.location.hash === '#metaontoos-frontend-preview') {
            window.history.replaceState(null, '', window.location.pathname + window.location.search);
            window.sessionStorage.setItem('metaontoos.frontend.entry', 'website');
            setIdentity(enterPreview(config, window.sessionStorage));
          } else setIdentity(readPreviewIdentity(config, window.sessionStorage));
        } catch { /* Storage is optional until preview is requested. */ }
      }
      setChecking(false);
      return () => { active = false; };
    }
    let client: SupabaseClient;
    try {
      const storageKey = `metaontoos.auth.${encodeURIComponent(validated.url)}.v1`;
      client = createClient(validated.url, validated.key, {
        auth: { storage: window.sessionStorage, storageKey, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
      });
      clientRef.current = client;
      storageKeyRef.current = storageKey;
    } catch {
      setError('无法初始化登录会话，请检查浏览器会话存储或联系平台管理员。');
      setChecking(false);
      return () => { active = false; };
    }
    async function verifyUser(): Promise<void> {
      if (busyRef.current) return;
      const current = ++verificationRevisionRef.current;
      try {
        const { data, error: authError } = await client.auth.getUser();
        if (!active || current !== verificationRevisionRef.current) return;
        if (authError || !data.user) {
          setIdentity(null);
          if (authError && !isMissingSession(authError)) setError(authErrorMessage(authError));
        } else {
          setIdentity({ id: data.user.id, email: data.user.email, label: data.user.email || '平台用户', isPreview: false });
          setError('');
        }
      } catch (authError) {
        if (!active || current !== verificationRevisionRef.current) return;
        setIdentity(null);
        setError(authErrorMessage(authError));
      } finally {
        if (active && current === verificationRevisionRef.current) setChecking(false);
      }
    }
    const { data: { subscription } } = client.auth.onAuthStateChange((event, session) => {
      if (!active || event === 'INITIAL_SESSION') return;
      if (event === 'SIGNED_OUT' || !session) {
        verificationRevisionRef.current += 1;
        if (timer) clearTimeout(timer);
        if (identityRef.current && !busyRef.current) setError('登录会话已结束，请重新登录。');
        setIdentity(null);
        setChecking(false);
        return;
      }
      if (busyRef.current) return;
      if (timer) clearTimeout(timer);
      // Keep SDK calls outside its synchronous auth-state callback and verify with the server.
      timer = setTimeout(() => { void verifyUser(); }, 0);
    });
    const verifyOnFocus = (): void => { if (identityRef.current && !busyRef.current) void verifyUser(); };
    window.addEventListener('focus', verifyOnFocus);
    void verifyUser();
    return () => {
      active = false;
      verificationRevisionRef.current += 1;
      if (timer) clearTimeout(timer);
      subscription.unsubscribe();
      void client.auth.dispose();
      window.removeEventListener('focus', verifyOnFocus);
      if (clientRef.current === client) clientRef.current = null;
    };
  }, [validated, config.supabaseUrl, config.supabasePublishableKey, config.allowPreview]);

  useEffect(() => {
    if (identity || checking) return;
    const frame = window.requestAnimationFrame(() => {
      const root = gateRef.current;
      const target = root?.querySelector<HTMLElement>('input:not([disabled]), button:not([disabled])');
      (target || root)?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [identity, checking]);

  async function signIn(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const client = clientRef.current;
    if (!client || busyRef.current || checking) return;
    busyRef.current = true;
    const current = ++verificationRevisionRef.current;
    setBusy(true);
    setError('');
    try {
      const { error: authError } = await client.auth.signInWithPassword({ email: email.trim(), password });
      if (clientRef.current !== client || current !== verificationRevisionRef.current) return;
      if (authError) { setError(authErrorMessage(authError)); return; }
      const { data, error: verificationError } = await client.auth.getUser();
      if (clientRef.current !== client || current !== verificationRevisionRef.current) return;
      if (verificationError || !data.user) { setError(authErrorMessage(verificationError)); return; }
      setIdentity({ id: data.user.id, email: data.user.email, label: data.user.email || '平台用户', isPreview: false });
      void client.auth.startAutoRefresh();
      onEnter?.();
    } catch (authError) {
      if (clientRef.current === client && current === verificationRevisionRef.current) setError(authErrorMessage(authError));
    } finally {
      setPassword('');
      busyRef.current = false;
      setBusy(false);
    }
  }

  function openPreview(): void {
    if (busyRef.current || checking) return;
    try {
      setIdentity(enterPreview(config, window.sessionStorage));
      setError('');
      setPassword('');
      onEnter?.();
    } catch {
      setError('浏览器未允许保存页面会话，请启用会话存储后重试。');
    }
  }

  const signOut = useCallback(async (): Promise<void> => {
    if (busyRef.current) return;
    busyRef.current = true;
    verificationRevisionRef.current += 1;
    const departingIdentity = identityRef.current;
    identityRef.current = null;
    setIdentity(null);
    setBusy(true);
    setError('');
    try {
      clearPreview(window.sessionStorage);
      const client = clientRef.current;
      if (client && !departingIdentity?.isPreview) {
        await client.auth.stopAutoRefresh();
        const { error: authError } = await client.auth.signOut({ scope: 'local' });
        if (authError) setError('已退出当前页面，身份服务暂时无法确认会话退出。');
      }
    } catch {
      setError('已退出当前页面，请检查网络后重新登录。');
    } finally {
      try {
        if (storageKeyRef.current) {
          window.sessionStorage.removeItem(storageKeyRef.current);
          window.sessionStorage.removeItem(`${storageKeyRef.current}-user`);
        }
      } catch { /* Current-page identity still ends. */ }
      setIdentity(null);
      setPassword('');
      setShowPassword(false);
      busyRef.current = false;
      setBusy(false);
      try {
        if (departingIdentity?.isPreview && window.sessionStorage.getItem('metaontoos.frontend.entry') === 'website') {
          window.sessionStorage.removeItem('metaontoos.frontend.entry');
          window.location.assign('/login');
        }
      } catch { /* Current-page logout must also work when browser storage becomes unavailable. */ }
    }
  }, []);

  function trapFocus(event: React.KeyboardEvent<HTMLDivElement>): void {
    if (event.defaultPrevented) return;
    if (event.key !== 'Tab') return;
    const root = gateRef.current;
    const targets = root ? Array.from(root.querySelectorAll<HTMLElement>('input:not([disabled]), button:not([disabled]), [tabindex="0"]')) : [];
    if (!targets.length) { event.preventDefault(); root?.focus(); return; }
    const first = targets[0];
    const last = targets[targets.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === root)) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }

  if (identity) return <>{children(identity, signOut)}</>;
  const canSignIn = validated.kind === 'configured' && Boolean(clientRef.current);
  const disabled = checking || busy || !canSignIn;
  return <div className="mp-login" ref={gateRef} role="dialog" aria-modal="true" aria-labelledby="mp-login-title" tabIndex={-1} onKeyDown={trapFocus} data-testid="platform-login">
    <aside className="mp-login-story" aria-label="HuntianOS 平台介绍">
      <div className="mp-login-brand"><BrandMark /><span>HuntianOS</span></div>
      <div className="mp-login-story-content"><p className="mp-login-eyebrow">企业工作，从这里开始</p><h1>让业务、数据与 AI<br />在同一工作台协同</h1><p className="mp-login-story-note">以本体连接企业知识与工作流程，<br />为人与智能体提供统一的协作空间。</p></div>
      <svg className="mp-login-network" viewBox="0 0 460 260" fill="none" aria-hidden="true"><g stroke="currentColor" strokeWidth="1"><path d="m36 196 92-94 105 30 104-76 87 117-106 55-85-96-102 75-3-105 209 126-4-172M128 102l-55-63 160 93 104-76" /><path d="m36 196 95 11 102-75 85 96 106-55" /></g><g fill="currentColor">{[[36,196],[128,102],[233,132],[337,56],[424,173],[318,228],[131,207],[73,39]].map(([cx,cy]) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="4" />)}</g><circle cx="233" cy="132" r="20" stroke="currentColor" /><circle cx="233" cy="132" r="34" stroke="currentColor" opacity=".4" /></svg>
      <div className="mp-login-principles"><span>本体驱动</span><span>统一工作台</span><span>智能协作</span></div>
      <p className="mp-login-story-footer">HuntianOS · 企业本体操作平台</p>
    </aside>
    <main className="mp-login-entry">
      <div className="mp-login-mobile-brand"><BrandMark /><strong>HuntianOS</strong></div>
      <div className="mp-login-form-area">
        <div className="mp-login-section-label">统一工作台</div>
        <h2 id="mp-login-title">登录工作台</h2>
        <p className="mp-login-description">使用平台账号，继续你的工作。</p>
        {validated.kind !== 'configured' && validated.kind !== 'account' && <div className="mp-login-config" role="status"><strong>{validated.kind === 'unconfigured' ? '身份服务待配置' : '身份服务配置需检查'}</strong><p>{validated.kind === 'unconfigured' ? '页面框架已就绪。配置身份服务后，即可使用邮箱与密码登录。' : validated.message}</p></div>}
        <form onSubmit={(event) => { void signIn(event); }} aria-busy={busy || checking}>
          <label className="mp-login-label" htmlFor="mp-login-email">邮箱</label>
          <input id="mp-login-email" name="email" type="email" autoComplete="username" inputMode="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="请输入工作邮箱" disabled={disabled} />
          <label className="mp-login-label" htmlFor="mp-login-password">密码</label>
          <div className="mp-login-password"><input id="mp-login-password" name="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} placeholder="请输入密码" disabled={disabled} /><button type="button" aria-label={showPassword ? '隐藏密码' : '显示密码'} aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)} disabled={disabled}><EyeIcon visible={showPassword} /></button></div>
          {error && <p className="mp-login-error" role="alert">{error}</p>}
          <button type="submit" className="mp-login-submit" disabled={disabled}>{checking ? '正在检查登录状态…' : busy ? '正在登录…' : '登录'}<span aria-hidden="true">→</span></button>
        </form>
        {validated.previewAvailable && <div className="mp-login-preview"><div className="mp-login-divider"><span>查看页面框架</span></div><button type="button" data-testid="platform-preview" className="mp-login-preview-button" onClick={openPreview} disabled={busy || checking}>进入本地预览<span aria-hidden="true">↗</span></button><p>预览不建立企业身份，也不授予业务权限。</p></div>}
        {validated.kind === 'configured' && <p className="mp-login-session-note">登录状态仅保存在当前浏览器会话中。</p>}
      </div>
      <footer className="mp-login-footer">HuntianOS <span>·</span> 统一企业工作台</footer>
    </main>
  </div>;
}
