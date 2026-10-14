import React, { useEffect, useId, useRef, useState } from 'react';
import { useHomeDashboard } from './use-home-dashboard';
import type { DashboardCount } from './dashboard';
import { PlatformIcon } from '../icons.mjs';

export interface HomePageProps {
  onOpenCenter: (id: string) => void;
  onOpenConversation: () => void;
  onSignOut: () => void;
  identityLabel: string;
  isPreview: boolean;
}

const centers = [
  { id: 'ONTO', name: '本体中心', icon: 'ontology', description: '用对象、关系和业务语义，建立共同的业务模型。', topics: '对象建模 · 关系定义 · 模型发布' },
  { id: 'DATA', name: '数据中心', icon: 'data', description: '连接业务数据，查看来源、记录与数据接入方式。', topics: '数据源 · 数据记录 · 同步管理' },
  { id: 'AI', name: 'AI 中心', icon: 'ai', description: '组织模型、知识和工具，配置智能协作所需的能力。', topics: '模型接入 · 知识库 · 业务工具' },
  { id: 'APP', name: '应用中心', icon: 'app', description: '围绕业务对象，组织应用、流程、表单与业务动作。', topics: '业务应用 · 流程 · 表单' },
  { id: 'SHARED', name: '共享配置', icon: 'settings', description: '集中维护组织、权限与平台通用设置。', topics: '组织与成员 · 权限策略 · 平台设置' },
] as const;

const themes = [
  { center: 'ONTO', icon: 'ontology', title: '梳理业务对象', caption: '从业务模型开始' },
  { center: 'DATA', icon: 'data', title: '连接业务数据', caption: '管理来源与记录' },
  { center: 'APP', icon: 'app', title: '组织业务应用', caption: '设计流程与动作' },
] as const;

function Arrow({ className }: { className?: string }) {
  return <PlatformIcon name="arrow" size={16} className={className} />;
}

const formatCount = (value: DashboardCount | undefined) => value == null ? '—' : value.toLocaleString('zh-CN');

export function HomePage({ onOpenCenter, onOpenConversation, onSignOut, identityLabel, isPreview }: HomePageProps) {
  const { summary, loading, updatedAt, refresh } = useHomeDashboard();
  const [accountOpen, setAccountOpen] = useState(false);
  const accountRef = useRef<HTMLDivElement>(null);
  const accountButtonRef = useRef<HTMLButtonElement>(null);
  const accountId = useId();
  const accountName = identityLabel.trim() || '当前账户';
  const metrics = [
    { key: 'objects', icon: 'object', label: '本体对象', value: summary?.ontology.objects, center: 'ONTO', caption: '当前工作副本中的对象定义' },
    { key: 'relations', icon: 'relations', label: '对象关系', value: summary?.ontology.relations, center: 'ONTO', caption: '连接业务对象的关系定义' },
    { key: 'sources', icon: 'data', label: '数据源', value: summary?.data.sources, center: 'DATA', caption: '数据中心登记的来源' },
    { key: 'apps', icon: 'app', label: '业务应用', value: summary?.application.apps, center: 'APP', caption: '围绕本体构建的业务应用' },
  ] as const;
  const structure = [
    ['本体对象', summary?.ontology.objects], ['对象关系', summary?.ontology.relations],
    ['本体属性', summary?.ontology.properties], ['语义定义', summary?.ontology.semantics],
    ['业务动作', summary?.ontology.actions], ['语义编排', summary?.ontology.flows],
  ] as const;
  const resources = [
    { label: '数据资产', value: summary?.data.assets, center: 'DATA' },
    { label: '应用流程', value: summary?.application.flows, center: 'APP' },
    { label: '业务表单', value: summary?.application.forms, center: 'APP' },
    { label: '应用看板', value: summary?.application.dashboards, center: 'APP' },
  ] as const;
  const maxResource = Math.max(1, ...resources.map(resource => resource.value ?? 0));
  const unavailable = summary && Object.values(summary).some(group => Object.values(group).some(value => value === null));
  const shared = centers[4];

  useEffect(() => {
    if (!accountOpen) return;
    function dismiss(event: MouseEvent) {
      if (!accountRef.current?.contains(event.target as Node)) setAccountOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      setAccountOpen(false);
      accountButtonRef.current?.focus();
    }
    document.addEventListener('click', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('click', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, [accountOpen]);

  return <div className="moo-home" data-testid="platform-home">
    <header className="moo-home__header">
      <div className="moo-home__breadcrumb"><span>工作台</span><span aria-hidden="true">/</span><span>首页</span></div>
      <div className="moo-home__account" ref={accountRef}>
        <button ref={accountButtonRef} type="button" className="moo-home__account-trigger" aria-expanded={accountOpen} aria-controls={accountId} onClick={() => setAccountOpen(value => !value)}>
          <span className="moo-home__avatar" aria-hidden="true">{Array.from(accountName)[0]?.toUpperCase()}</span>
          <span className="moo-home__account-name">{accountName}</span>
          <PlatformIcon name="chevron-down" size={14} />
        </button>
        {accountOpen && <div className="moo-home__account-panel" id={accountId}>
          <p className="moo-home__account-caption">{isPreview ? '本地界面预览' : '当前账户'}</p>
          <p className="moo-home__account-identity">{accountName}</p>
          <button type="button" className="moo-home__signout" onClick={() => { setAccountOpen(false); onSignOut(); }}>{isPreview ? '退出预览' : '退出登录'}</button>
        </div>}
      </div>
    </header>

    <main className="moo-home__content">
      <section className="moo-home__welcome" aria-labelledby="moo-home-title">
        <div className="moo-home__welcome-copy">
        <div className="moo-home__eyebrow"><span className="moo-home__brand-mark" aria-hidden="true">M</span><span>工作空间 / Dashboard</span>{isPreview && <span className="moo-home__preview">本地预览</span>}</div>
        <h1 id="moo-home-title">MetaOntoOS 平台工作台</h1>
        <p className="moo-home__intro">以本体为核心，查看业务模型、数据与应用的整体规模。</p>
        </div>
        <div className="moo-home__welcome-actions">
          <button type="button" className="moo-home__button moo-home__button--primary" onClick={onOpenConversation}>
            <PlatformIcon name="message" size={18} />
            开始对话
          </button>
          <button type="button" className="moo-home__button moo-home__button--secondary" onClick={() => onOpenCenter('ONTO')}>打开本体中心<Arrow /></button>
        </div>
      </section>

      <section className="moo-home__overview" aria-labelledby="moo-home-overview" aria-busy={loading}>
        <div className="moo-home__section-heading">
          <div className="moo-home__section-title"><h2 id="moo-home-overview">平台总览</h2><span className="moo-home__data-label">示例数据</span></div>
          <div className="moo-home__refresh-tools">
            <span className="moo-home__updated" role="status">{loading ? '正在读取统计…' : unavailable ? '部分统计暂无数据' : updatedAt ? `更新于 ${updatedAt.toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' })}` : ''}</span>
            <button type="button" className="moo-home__refresh" onClick={refresh} disabled={loading} aria-label="刷新统计"><PlatformIcon name="refresh" size={14} />刷新统计</button>
          </div>
        </div>
        <div className="moo-home__metric-grid">
          {metrics.map(metric => <button key={metric.key} type="button" data-dashboard-metric={metric.key} className={`moo-home__metric${metric.key === 'objects' ? ' moo-home__metric--primary' : ''}`} onClick={() => onOpenCenter(metric.center)}>
            <span className="moo-home__metric-top"><span>{metric.label}</span><span className="moo-home__metric-icon"><PlatformIcon name={metric.icon} /></span></span>
            <span className="moo-home__metric-number"><strong className="moo-home__metric-value">{loading ? '···' : formatCount(metric.value)}</strong><span>{!loading && metric.value != null ? '个' : ''}</span><Arrow /></span>
            <span className="moo-home__metric-caption">{!loading && metric.value == null ? '暂无数据 · 请刷新重试' : metric.caption}</span>
          </button>)}
        </div>
      </section>

      <div className="moo-home__dashboard-panels">
        <section className="moo-home__panel" aria-labelledby="moo-home-structure">
          <div className="moo-home__section-heading"><div><h2 id="moo-home-structure">本体结构</h2><p>业务模型的组成与关联</p></div><button type="button" className="moo-home__text-link" onClick={() => onOpenCenter('ONTO')}>查看本体<Arrow /></button></div>
          <dl className="moo-home__structure-grid">{structure.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{loading ? '···' : formatCount(value)}</dd></div>)}</dl>
          <p className="moo-home__panel-note"><PlatformIcon name="info" size={14} />按当前工作副本统计，包含尚未发布的定义。</p>
        </section>
        <section className="moo-home__panel" aria-labelledby="moo-home-resources">
          <div className="moo-home__section-heading"><div><h2 id="moo-home-resources">资源分布</h2><p>数据与应用资源的数量概览</p></div></div>
          <div className="moo-home__resource-list">{resources.map(resource => <button type="button" key={resource.label} className="moo-home__resource" onClick={() => onOpenCenter(resource.center)}>
            <span className="moo-home__resource-heading"><span>{resource.label}</span><strong>{loading ? '···' : resource.value == null ? '暂无数据' : formatCount(resource.value)}</strong></span>
            <span className="moo-home__resource-track" aria-hidden="true"><span style={{ width: `${loading ? 0 : (resource.value ?? 0) / maxResource * 100}%` }} /></span>
          </button>)}</div>
        </section>
      </div>

      <section className="moo-home__themes" aria-labelledby="moo-home-themes">
        <div className="moo-home__section-heading"><h2 id="moo-home-themes">快捷开始</h2><p>选择本次工作的起点</p></div>
        <div className="moo-home__theme-list">
          {themes.map(theme => <button key={theme.center} type="button" className="moo-home__theme" onClick={() => onOpenCenter(theme.center)}><span className="moo-home__theme-icon"><PlatformIcon name={theme.icon} size={18} /></span><span className="moo-home__theme-copy"><strong>{theme.title}</strong><span>{theme.caption}</span></span><Arrow /></button>)}
        </div>
      </section>

      <section className="moo-home__centers" aria-labelledby="moo-home-centers">
        <div className="moo-home__section-heading"><h2 id="moo-home-centers">平台中心</h2><p>从总览进入具体工作</p></div>
        <div className="moo-home__center-grid">
          {centers.slice(0, 4).map(center => <article key={center.id} className="moo-home__center">
            <div className="moo-home__center-body">
              <div className="moo-home__center-heading"><span className="moo-home__center-symbol"><PlatformIcon name={center.icon} /></span><h3>{center.name}</h3><span className="moo-home__module-status">模块原型</span></div>
              <p className="moo-home__center-description">{center.description}</p>
              <p className="moo-home__center-topics">{center.topics}</p>
            </div>
            <button type="button" className="moo-home__center-open" aria-label={`进入${center.name}`} onClick={() => onOpenCenter(center.id)}>进入{center.name}<Arrow /></button>
          </article>)}
        </div>
        <div className="moo-home__shared"><span className="moo-home__center-symbol"><PlatformIcon name={shared.icon} /></span><div><h3>{shared.name}</h3><p>组织、成员与权限，共享一套平台配置。</p></div><button type="button" className="moo-home__text-link" aria-label={`进入${shared.name}`} onClick={() => onOpenCenter(shared.id)}>管理配置<Arrow /></button></div>
      </section>

      <footer className="moo-home__footer"><span className="moo-home__footer-dot" aria-hidden="true" /><p>统计来自当前浏览器的模块示例；在中心保存修改后，首页会自动更新。</p></footer>
    </main>
  </div>;
}

export default HomePage;
