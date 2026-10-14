import { useState } from 'react';
import { Brand } from '../../components/Brand';
import { Arrow } from '../../components/Icon';
import { NeuralField } from '../../components/visuals/NeuralField';
import { useMotion } from '../../components/useMotion';
import { enterLocalWorkbench } from '../../services/platform';

export function LoginPage() {
  const { animated, preference } = useMotion();
  const [busy, setBusy] = useState(false);
  function login() { if (busy) return; setBusy(true); enterLocalWorkbench(); }
  return <main className="login-screen" data-motion-preference={preference}>
    <div className="login-background" aria-hidden="true"><div className="login-background-grid" /><NeuralField animated={animated} variant="background" className="login-orb" /><div className="login-background-shade" /></div>
    <header className="login-header"><a href="/website/" aria-label="MetaOntoOS 官网"><Brand /></a><a className="back-link" href="/website/"><Arrow />返回官网</a></header>
    <section className="login-vision"><span className="micro-label">YOUR ENTERPRISE. CONNECTED.</span><h1>业务的下一步，<br />从共同的认知开始。</h1><p>连接业务模型、数据与智能协作。<br />让每一个行动，都有业务依据。</p><div className="login-vision-caption"><span>ONTOLOGY</span><span>DATA</span><span>INTELLIGENCE</span></div></section>
    <section className="login-card" aria-labelledby="login-title"><div className="login-card-brand"><Brand compact /></div><span className="micro-label">WORKSPACE ACCESS</span><h2 id="login-title">登录平台</h2><p className="login-intro">进入你的企业智能工作台。</p>
      <div className="login-preview-note"><span className="live-dot" />前端体验模式<p>认证服务接入前，无需填写真实账号或密码。</p></div>
      <div className="login-fields"><label>工作邮箱<input type="email" autoComplete="off" disabled placeholder="认证环境就绪后启用" /></label><label>密码<div className="login-password"><input type="password" autoComplete="off" disabled placeholder="认证环境就绪后启用" /><svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z" stroke="currentColor" strokeWidth="1.4" /><circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth="1.4" /></svg></div></label></div>
      <button className="button button-light login-submit" type="button" onClick={login} disabled={busy}>{busy ? '正在进入工作台…' : '登录并进入工作台'}<Arrow /></button><p className="login-mode-caption">本次进入为本地前端体验，不建立企业账号身份。</p><a className="login-contact" href="/website/#contact">希望了解平台？与我们沟通 <Arrow /></a>
    </section>
    <footer className="login-page-footer"><span>© 2026 MetaOntoOS</span><span>企业本体操作平台</span></footer>
  </main>;
}
