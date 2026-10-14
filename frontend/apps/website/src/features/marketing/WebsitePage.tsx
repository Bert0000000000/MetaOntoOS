import { useEffect, useRef, useState } from 'react';
import { Brand } from '../../components/Brand';
import { Arrow } from '../../components/Icon';
import { useMotion } from '../../components/useMotion';
import { NeuralField } from '../../components/visuals/NeuralField';
import { LeadForm } from '../leads/LeadForm';
import { ProblemExplorer } from './ProblemExplorer';
import { Architecture } from './Architecture';
import { useWebsiteMotion } from './useWebsiteMotion';

const links = [['platform', '平台介绍'], ['problems', '客户问题'], ['architecture', '平台架构'], ['contact', '联系合作']] as const;
const semanticPaths = [
  'M82 75C155 75 155 135 210 135', 'M82 135H210', 'M82 195C155 195 155 135 210 135',
  'M270 135C325 135 325 75 398 75', 'M270 135H398', 'M270 135C325 135 325 195 398 195',
];

export function WebsitePage() {
  const [menuOpen, setMenuOpen] = useState(false);
  const { animated, reduced, preference, toggle, followSystem } = useMotion();
  const privacy = useRef<HTMLDialogElement>(null);
  const page = useRef<HTMLDivElement>(null);
  useWebsiteMotion(page, animated);
  useEffect(() => {
    if (!menuOpen) return;
    const dismiss = (event: KeyboardEvent) => { if (event.key === 'Escape') setMenuOpen(false); };
    window.addEventListener('keydown', dismiss);
    return () => window.removeEventListener('keydown', dismiss);
  }, [menuOpen]);

  return <div ref={page} className="site" data-animated={animated} data-motion-preference={preference}>
    <div className="scroll-progress" aria-hidden="true"><span /></div>
    <a className="skip-link" href="#main-content">跳到主要内容</a>
    <header className="site-nav">
      <a className="nav-brand" href="/website/" aria-label="MetaOntoOS 官网"><Brand /></a>
      <nav className="desktop-nav" aria-label="官网导航">{links.map(([id, label]) => <a href={`#${id}`} key={id}>{label}</a>)}</nav>
      <div className="nav-actions">
        <a className="nav-login" href="/website/login">登录平台 <Arrow /></a>
        <button className="menu-toggle" type="button" aria-label={menuOpen ? '关闭导航' : '展开导航'} aria-expanded={menuOpen} aria-controls="mobile-navigation" onClick={() => setMenuOpen(value => !value)}><span /><span /></button>
      </div>
      {menuOpen && <nav id="mobile-navigation" className="mobile-nav" aria-label="移动导航">{links.map(([id, label]) => <a key={id} href={`#${id}`} onClick={() => setMenuOpen(false)}>{label}<Arrow /></a>)}</nav>}
    </header>
    <main id="main-content">
      <section className="hero" data-motion-section aria-labelledby="hero-title">
        <div className="hero-grid ambient-motion" aria-hidden="true" />
        <div className="hero-aura ambient-motion" aria-hidden="true" />
        <div className="hero-content">
          <div className="hero-eyebrow hero-entry"><span className="live-dot ambient-motion" /><span>ONTOLOGY. DATA. INTELLIGENCE.</span><button type="button" className="hero-motion-control" aria-pressed={animated} onClick={toggle} title={reduced && preference === 'auto' ? '浏览器默认减少动态效果，你可以手动播放特效。' : undefined}><svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">{animated ? <><rect x="2" y="2" width="2" height="8" /><rect x="8" y="2" width="2" height="8" /></> : <path d="M3 1.5 10 6 3 10.5Z" />}</svg>{animated ? '暂停特效' : '播放特效'}</button></div>
          <h1 id="hero-title" className="hero-entry">为企业，构建<br /><span className="ambient-motion">可行动的硅基大脑。</span></h1>
          <p className="hero-description hero-entry">让业务知识、企业数据与 AI 连接在一起。<br />从共同认知，走向分析、决策与授权行动。</p>
          <div className="hero-actions hero-entry"><a className="button button-light" href="/website/login">进入工作台<Arrow /></a><a className="button button-outline" href="#platform">了解平台<Arrow /></a></div>
          <div className="hero-meta hero-entry"><span>本体驱动</span><i /><span>智能协作</span><i /><span>企业独立部署</span></div>
        </div>
        <div className="hero-visual">
          <NeuralField animated={animated} variant="hero" />
          <span className="orb-label orb-label-top ambient-motion"><i />BUSINESS CONTEXT</span>
          <span className="orb-label orb-label-bottom ambient-motion">CONNECTED INTELLIGENCE<i /></span>
          <div className="orb-coordinate">◇ METAONTOOS / SEMANTIC CORE</div>
        </div>
        <div className="hero-bottom"><span>让企业，拥有共同的业务认知。</span><a href="#platform" aria-label="向下了解平台"><span>SCROLL TO EXPLORE</span><svg className="ambient-motion" width="18" height="22" viewBox="0 0 18 22" fill="none"><path d="M9 1v18m-6-6 6 6 6-6" stroke="currentColor" strokeWidth="1.2" /></svg></a></div>
      </section>

      <section id="platform" className="section platform-section" data-reveal data-motion-section aria-labelledby="platform-title">
        <div className="section-marker"><span>01 / THE PLATFORM</span><span>平台介绍</span></div>
        <div className="platform-intro">
          <div className="motion-step"><h2 id="platform-title">让业务，成为<br /><span>人与 AI 共同的语言。</span></h2><p>MetaOntoOS 是以本体为核心的企业平台。将业务人员的知识与现有系统、数据结合，用对象、关系和规则描述企业如何运转。</p><p>在人与智能体共享的工作台中，看清业务上下文，形成分析与决策，并按授权组织行动。</p></div>
          <div className="semantic-map motion-step" role="img" aria-label="业务知识、企业系统、数据经过本体连接共同认知、分析决策与授权行动">
            <svg className="semantic-streams" viewBox="0 0 480 270" preserveAspectRatio="none" aria-hidden="true">
              {semanticPaths.map(path => <path key={path} className="semantic-trace" d={path} />)}
              {semanticPaths.map(path => <path key={path} className="semantic-flow ambient-motion" d={path} pathLength="100" />)}
            </svg>
            <div className="semantic-source"><span>业务知识</span><span>企业系统</span><span>业务数据</span></div>
            <div className="semantic-center ambient-motion"><div className="semantic-orbit ambient-motion" /><span>◇</span><strong>本体</strong><small>业务的共同语言</small></div>
            <div className="semantic-output"><span>共同认知</span><span>分析决策</span><span>授权行动</span></div>
          </div>
        </div>
        <div className="platform-principles">
          <div className="motion-step" data-spotlight><span>01</span><h3>理解业务</h3><p>把经验和数据，组织为清晰的业务对象与关系。</p></div>
          <div className="motion-step" data-spotlight><span>02</span><h3>连接智能</h3><p>让分析、知识与工具，在业务上下文中协同。</p></div>
          <div className="motion-step" data-spotlight><span>03</span><h3>推进工作</h3><p>围绕应用与流程，组织有依据、可核对的行动。</p></div>
        </div>
      </section>

      <section id="problems" className="section problems-section" data-reveal data-motion-section aria-labelledby="problems-title">
        <div className="section-marker"><span>02 / WHY IT MATTERS</span><span>客户问题</span></div>
        <div className="section-heading motion-step"><h2 id="problems-title">跨越系统之间的断层，<br /><span>回到业务本身。</span></h2><p>企业不缺系统与数据。<br />缺少的是贯通它们的业务理解。</p></div>
        <ProblemExplorer />
      </section>

      <section id="architecture" className="section architecture-section" data-reveal data-motion-section aria-labelledby="architecture-title">
        <div className="section-marker"><span>03 / BUILT TO CONNECT</span><span>平台架构</span></div>
        <div className="section-heading motion-step"><h2 id="architecture-title">一个工作台，<br /><span>连接企业的智能能力。</span></h2><p>四个业务中心，一套共享配置。<br />各司其职，围绕同一业务上下文协作。</p></div>
        <Architecture /><p className="architecture-note">点击中心，了解它在平台中的职责。</p>
      </section>

      <section id="contact" className="section contact-section" data-reveal data-motion-section aria-labelledby="contact-title">
        <div className="contact-copy motion-step"><div className="section-marker"><span>04 / THE NEXT STEP</span></div><h2 id="contact-title">从一次沟通，<br /><span>让智能走进业务。</span></h2><p>无论你正在梳理企业业务、连接分散的数据，<br />还是规划人与 AI 的协作方式，<br />都可以先留下你的想法。</p><div className="contact-detail"><span className="contact-detail-icon" aria-hidden="true">↗</span><div><span>官方联系方式</span><strong>待公布</strong></div></div><div className="contact-divider" /><p className="contact-small">先理解业务，再连接智能。<br />一起探索企业的下一种工作方式。</p></div>
        <LeadForm />
      </section>
    </main>
    <footer className="site-footer">
      <div className="footer-top"><a href="/website/" aria-label="MetaOntoOS 官网"><Brand /></a><p>以本体连接业务。让智能参与工作。</p><a href="/website/login">进入工作台<Arrow /></a></div>
      <div className="footer-bottom"><span>© 2026 MetaOntoOS</span><span>企业本体操作平台</span><div><button type="button" className="text-button" onClick={() => privacy.current?.showModal()}>登记信息说明</button><button type="button" className="motion-toggle text-button" onClick={toggle} aria-pressed={animated}>{animated ? '暂停动效' : '开启动效'}</button>{preference !== 'auto' && <button type="button" className="text-button" onClick={followSystem}>跟随系统</button>}</div></div>
    </footer>
    <dialog ref={privacy} className="privacy-dialog" aria-labelledby="privacy-title"><div className="privacy-content"><span className="micro-label">LOCAL REGISTRATION</span><h2 id="privacy-title">你的登记信息留在此浏览器</h2><p>填写并同意保存后，姓名、企业、联系方式和需求会保存在当前浏览器的本地存储中。现在不会上传服务器，也不会发送给平台团队。</p><p>你可在登记区域修改、导出或删除这份记录。清除浏览器数据也会删除本地记录。在共用电脑上，建议使用后删除。</p><button type="button" className="button button-light" onClick={() => privacy.current?.close()}>了解并关闭<Arrow /></button></div></dialog>
  </div>;
}
