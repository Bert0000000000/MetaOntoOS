import React, { useEffect, useId, useRef, useState } from 'react';
import { PlatformIcon } from '../icons.mjs';
import { OntologyGraphHome } from './ontology-graph/OntologyGraphHome';
import { PlatformNavigation, type PlatformCenterId } from './PlatformNavigation';

export interface HomePageProps {
  onOpenCenter: (id: string) => void;
  onSelectCenter: (id: PlatformCenterId) => void;
  onOpenConversation: () => void;
  onSignOut: () => void;
  identityLabel: string;
  isPreview: boolean;
}

export function HomePage({ onOpenCenter, onSelectCenter, onOpenConversation, onSignOut, identityLabel, isPreview }: HomePageProps) {
  const [accountOpen, setAccountOpen] = useState(false);
  const accountRef = useRef<HTMLDivElement>(null);
  const accountButtonRef = useRef<HTMLButtonElement>(null);
  const accountId = useId();
  const accountName = identityLabel.trim() || '当前账户';
  useEffect(() => {
    if (!accountOpen) return;
    const dismiss = (event: MouseEvent) => { if (!accountRef.current?.contains(event.target as Node)) setAccountOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { setAccountOpen(false); accountButtonRef.current?.focus(); } };
    document.addEventListener('click', dismiss); document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('click', dismiss); document.removeEventListener('keydown', escape); };
  }, [accountOpen]);
  return <div className="moo-home moo-home--graph" data-testid="platform-home">
    <header className="moo-home__header">
      <div className="moo-home__breadcrumb"><span>工作台</span><span aria-hidden="true">/</span><span>首页</span></div>
      <PlatformNavigation active="HOME" onSelectCenter={onSelectCenter} />
      <div className="moo-home__header-actions">
        <button type="button" className="moo-graph__new-chat" data-testid="home-new-chat" title="新建对话" onClick={onOpenConversation}>
          <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          <span>新建对话</span>
        </button>
        <div className="moo-home__account" ref={accountRef}>
          <button ref={accountButtonRef} type="button" className="moo-home__account-trigger" aria-expanded={accountOpen} aria-controls={accountId} onClick={() => setAccountOpen(value => !value)}>
            <span className="moo-home__avatar" aria-hidden="true">{Array.from(accountName)[0]?.toUpperCase()}</span>
            <span className="moo-home__account-name">{accountName}</span><PlatformIcon name="chevron-down" size={14} />
          </button>
          {accountOpen && <div className="moo-home__account-panel" id={accountId}>
            <p className="moo-home__account-caption">{isPreview ? '本地界面预览' : '当前账户'}</p>
            <p className="moo-home__account-identity">{accountName}</p>
            <button type="button" className="moo-home__signout" onClick={() => { setAccountOpen(false); onSignOut(); }}>{isPreview ? '退出预览' : '退出登录'}</button>
          </div>}
        </div>
      </div>
    </header>
    <OntologyGraphHome onOpenCenter={onOpenCenter} />
  </div>;
}
export default HomePage;
