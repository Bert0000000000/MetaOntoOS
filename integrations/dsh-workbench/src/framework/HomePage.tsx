import React, { useEffect, useId, useRef, useState } from 'react';
import { PlatformIcon } from '../icons.mjs';
import { OrbitHome } from './OrbitHome';

export interface HomePageProps {
  onOpenCenter: (id: string) => void;
  onOpenConversation: () => void;
  onSignOut: () => void;
  identityLabel: string;
  isPreview: boolean;
}

export function HomePage({ onOpenCenter, onSignOut, identityLabel, isPreview }: HomePageProps) {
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
  return <div className="moo-home moo-home--orbit" data-testid="platform-home">
    <header className="moo-home__header">
      <div className="moo-home__breadcrumb"><span>工作台</span><span aria-hidden="true">/</span><span>首页</span></div>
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
    </header>
    <OrbitHome onOpenCenter={onOpenCenter} />
  </div>;
}
export default HomePage;
