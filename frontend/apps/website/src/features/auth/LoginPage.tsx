import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { Brand } from '../../components/Brand';
import { Arrow } from '../../components/Icon';
import { NeuralField } from '../../components/visuals/NeuralField';
import { useMotion } from '../../components/useMotion';
import { AuthServiceError, consumeSetupToken, createHttpAuthService, enterAccountWorkbench, enterLocalWorkbench, type LoginConfig } from '../../services/platform';

export function LoginPage() {
  const { animated, preference } = useMotion();
  const [auth] = useState(() => createHttpAuthService());
  const [config, setConfig] = useState<LoginConfig | null>(null);
  const [configError, setConfigError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [confirm, setConfirm] = useState(''), [error, setError] = useState('');
  const [hasSetup, setHasSetup] = useState(false);
  const setupToken = useRef<string>();
  const mounted = useRef(false), revision = useRef(0), busyRef = useRef(false), pending = useRef<AbortController | null>(null);
  const bootstrap = config?.mode === 'account' && config.bootstrapRequired;
  const personalReturn = new URLSearchParams(window.location.search).get('returnTo') === '/website/ai-settings';
  // The host sends /workbench visitors without a session to /login with an explicit reason
  // (#92 D6); without this line the page looked like the ordinary marketing entrance.
  const signOutReason = new URLSearchParams(window.location.search).get('reason');
  const sessionNotice = signOutReason === 'session-expired' ? '登录状态已过期，请重新登录后继续；刚才的工作台页面已经退出。' : signOutReason === 'signed-out' ? '你已退出登录，可以重新登录继续工作。' : '';
  useLayoutEffect(() => {
    // Run once per mount, including StrictMode's effect replay. The secret never becomes an input or a storage value.
    if (setupToken.current === undefined) setupToken.current = consumeSetupToken(window.location, window.history);
  }, []);
  useEffect(() => {
    mounted.current = true;
    const abort = new AbortController(), current = ++revision.current;
    // An unreachable auth service must degrade to a retryable message instead of an endless spinner.
    const timeout = new AbortController(), timer = setTimeout(() => timeout.abort(new DOMException('登录配置请求超时。', 'TimeoutError')), 8000);
    const signal = AbortSignal.any([abort.signal, timeout.signal]);
    setConfig(null); setConfigError(''); setError(''); setPassword(''); setConfirm('');
    busyRef.current = false; setBusy(false);
    auth.config(signal).then(async initial => {
      if (abort.signal.aborted || !mounted.current || current !== revision.current) return;
      let value=initial;
      if(value.mode==='account'&&value.bootstrapRequired&&!value.bootstrapAuthorized&&setupToken.current){
        await auth.authorizeBootstrap({bootstrapToken:setupToken.current},signal);
        if(abort.signal.aborted||!mounted.current||current!==revision.current)return;
        setupToken.current='';value=await auth.config(signal);
      }
      if(abort.signal.aborted||!mounted.current||current!==revision.current)return;
      setConfig(value);
      clearTimeout(timer);
      if (value.mode === 'account' && value.bootstrapRequired) { setEmail(value.bootstrapEmail);setHasSetup(value.bootstrapAuthorized===true);if(value.bootstrapAuthorized)setupToken.current=''; }
      else { setupToken.current = ''; setHasSetup(false); }
    }).catch(failure => { if (!abort.signal.aborted && mounted.current && current === revision.current) setConfigError(failure instanceof AuthServiceError&&failure.status===403?'初始化入口无法验证或已经失效，请重新打开管理员初始化入口。':'暂时无法读取登录配置，请稍后重试。'); });
    return () => { clearTimeout(timer); mounted.current = false; revision.current++; abort.abort(); pending.current?.abort(); };
  }, [auth, attempt]);
  function preview() { if (busyRef.current || config?.mode !== 'preview') return; busyRef.current = true; setBusy(true); enterLocalWorkbench(); }
  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busyRef.current || config?.mode !== 'account') return;
    if (bootstrap && !hasSetup) { setError('请使用管理员提供的初始化入口。'); return; }
    if (bootstrap && password !== confirm) { setError('两次输入的密码不一致，请重新确认。'); return; }
    const abort = new AbortController(), current = ++revision.current;
    pending.current = abort; busyRef.current = true; setBusy(true); setError('');
    let entering = false;
    try {
      if (bootstrap) await auth.initialize({ email: config.bootstrapEmail, password }, abort.signal);
      else await auth.login({ email: email.trim(), password }, abort.signal);
      if (abort.signal.aborted || !mounted.current || current !== revision.current) return;
      setPassword(''); setConfirm(''); setupToken.current = ''; setHasSetup(false);
      if (personalReturn) { entering = true; window.location.assign('/website/ai-settings'); return; }
      try { if(!config.personalRuntime)await auth.accounts(abort.signal); }
      catch (failure) {
        if (failure instanceof AuthServiceError && failure.status === 403) throw new Error('此账号暂无工作台访问权限，请联系管理员。');
        throw failure;
      }
      if (abort.signal.aborted || !mounted.current || current !== revision.current) return;
      entering = true;
      enterAccountWorkbench();
    } catch (failure) {
      if (!abort.signal.aborted && mounted.current && current === revision.current) {setError(failure instanceof Error ? failure.message : '登录未完成，请稍后重试。');if(bootstrap&&failure instanceof AuthServiceError&&failure.status===403)setHasSetup(false);}
    } finally {
      if (!abort.signal.aborted && mounted.current && current === revision.current) {
        setPassword(''); setConfirm('');
        if (!entering) { busyRef.current = false; setBusy(false); }
      }
    }
  }
  return <main className="login-screen" data-motion-preference={preference}>
    <div className="login-background" aria-hidden="true"><div className="login-background-grid" /><NeuralField animated={animated} variant="background" className="login-orb" /><div className="login-background-shade" /></div>
    <header className="login-header"><a href="/" aria-label="HuntianOS 官网"><Brand /></a><a className="back-link" href="/"><Arrow />返回官网</a></header>
    <section className="login-vision"><span className="micro-label">YOUR ENTERPRISE. CONNECTED.</span><h1>业务的下一步，<br />从共同的认知开始。</h1><p>连接业务模型、数据与智能协作。<br />让每一个行动，都有业务依据。</p><div className="login-vision-caption"><span>ONTOLOGY</span><span>DATA</span><span>INTELLIGENCE</span></div></section>
    <section className="login-card" aria-labelledby="login-title"><div className="login-card-brand"><Brand compact /></div><span className="micro-label">WORKSPACE ACCESS</span><h2 id="login-title">{bootstrap ? '初始化管理员账号' : '登录平台'}</h2><p className="login-intro">{bootstrap ? '设置首位管理员的密码，启用企业工作台。' : '进入你的企业智能工作台。'}</p>
      {sessionNotice && <p role="status" className="login-mode-caption" data-testid="login-session-notice">{sessionNotice}</p>}
      {!config && (configError ? <><p role="alert" className="login-mode-caption">{configError}</p><button className="button button-light login-submit" type="button" onClick={() => setAttempt(value => value + 1)}>重新加载<Arrow /></button></> : <p className="login-mode-caption" role="status">正在准备登录…</p>)}
      {config?.mode === 'preview' && <><div className="login-preview-note"><span className="live-dot" />前端体验模式<p>认证服务接入前，无需填写真实账号或密码。</p></div>
        <div className="login-fields"><label>工作邮箱<input type="email" autoComplete="off" disabled placeholder="认证环境就绪后启用" /></label><label>密码<input type="password" autoComplete="off" disabled placeholder="认证环境就绪后启用" /></label></div>
        <button className="button button-light login-submit" type="button" onClick={preview} disabled={busy}>{busy ? '正在进入工作台…' : '登录并进入工作台'}<Arrow /></button><p className="login-mode-caption">本次进入为本地前端体验，不建立企业账号身份。</p></>}
      {config?.mode === 'account' && <form onSubmit={event => { void login(event); }} aria-busy={busy}>
        {bootstrap && !hasSetup && <p className="login-mode-caption" role="status">请使用管理员提供的初始化入口。</p>}
        {bootstrap && hasSetup && <p className="login-mode-caption" role="status">初始化授权已生效，10分钟内可刷新页面继续。</p>}
        <div className="login-fields"><label>{bootstrap ? '管理员邮箱' : '工作邮箱'}<input name="email" type="email" autoComplete="username" inputMode="email" required readOnly={bootstrap} value={email} onChange={event => setEmail(event.target.value)} disabled={busy} placeholder="请输入工作邮箱" /></label>
          <label>{bootstrap ? '设置密码' : '密码'}<div className="login-password"><input name="password" type="password" autoComplete={bootstrap ? 'new-password' : 'current-password'} required minLength={bootstrap ? 12 : undefined} maxLength={128} value={password} onChange={event => setPassword(event.target.value)} disabled={busy || (bootstrap && !hasSetup)} placeholder={bootstrap ? '12 至 128 位，含大小写字母、数字和符号' : '请输入密码'} /></div></label>
          {bootstrap && <label>确认密码<input name="confirmPassword" type="password" autoComplete="new-password" required minLength={12} maxLength={128} value={confirm} onChange={event => setConfirm(event.target.value)} disabled={busy || !hasSetup} placeholder="再次输入密码" /></label>}
        </div>
        {error && <p role="alert" className="login-mode-caption" style={{ color: '#f4adb0' }}>{error}</p>}
        <button className="button button-light login-submit" type="submit" disabled={busy || (bootstrap && !hasSetup)}>{busy ? '正在进入工作台…' : bootstrap ? '初始化并进入工作台' : '登录并进入工作台'}<Arrow /></button>
        <p className="login-mode-caption">{bootstrap ? '初始化入口仅供管理员使用。' : '使用管理员为你开通的工作账号。'}</p>
      </form>}
      <a className="login-contact" href="/#contact">希望了解平台？与我们沟通 <Arrow /></a>
    </section>
    <footer className="login-page-footer"><span>© 2026 HuntianOS</span><span>企业本体操作平台</span></footer>
  </main>;
}
