import React from 'react';
import { PlatformIcon } from '../icons.mjs';

export type PlatformCenterId = 'HOME' | 'ONTO' | 'DATA' | 'AI' | 'APP' | 'SHARED';

interface PlatformNavigationItem {
  id: PlatformCenterId;
  label: string;
  icon: string;
}

export const platformNavigationItems: readonly PlatformNavigationItem[] = Object.freeze([
  { id: 'HOME', label: '首页', icon: 'home' },
  { id: 'ONTO', label: '本体中心', icon: 'ontology' },
  { id: 'DATA', label: '数据中心', icon: 'data' },
  { id: 'AI', label: 'AI 中心', icon: 'ai' },
  { id: 'APP', label: '应用中心', icon: 'app' },
  { id: 'SHARED', label: '共享配置', icon: 'settings' },
]);

export function PlatformNavigation({ active, onSelectCenter }: {
  active: PlatformCenterId | null;
  onSelectCenter: (id: PlatformCenterId) => void;
}) {
  return <nav className="moo-platform-nav" aria-label="MetaOntoOS 工作台导航" data-metaontoos-primary-nav>
    <div className="moo-platform-nav-track">
      {platformNavigationItems.map(item => {
        const current = item.id === active;
        return <button key={item.id} type="button"
          className="moo-platform-nav-button"
          aria-current={current ? 'page' : undefined}
          data-center-id={item.id}
          data-platform-nav={item.id}
          data-testid={item.id === 'HOME' ? 'metaontoos-nav-home' : `metaontoos-center-${item.id}`}
          title={item.label}
          onClick={() => onSelectCenter(item.id)}>
          <PlatformIcon name={item.icon as never} size={16} />
          <span>{item.label}</span>
        </button>;
      })}
    </div>
  </nav>;
}

export function PlatformCenterFrame({ center, onSelectCenter, children }: {
  center: Exclude<PlatformCenterId, 'HOME'>;
  onSelectCenter: (id: PlatformCenterId) => void;
  children: React.ReactNode;
}) {
  return <div className={`moo-platform-frame moo-platform-frame--${center.toLowerCase()}`} data-platform-frame={center}>
    <header className="moo-platform-frame__header">
      <PlatformNavigation active={center} onSelectCenter={onSelectCenter} />
    </header>
    <div className="moo-platform-frame__body">{children}</div>
  </div>;
}
