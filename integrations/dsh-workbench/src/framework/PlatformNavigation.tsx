import React from 'react';
import { PlatformIcon } from '../icons.mjs';

export type PlatformCenterId = 'HOME' | 'ONTO' | 'DATA' | 'AI' | 'APP' | 'SHARED';
export type PlatformModuleId = Exclude<PlatformCenterId, 'HOME'>;

interface PlatformNavigationItem {
  id: PlatformModuleId;
  label: string;
  icon: string;
}

interface PlatformNavigationGroup {
  id: string;
  label: string;
  items: readonly PlatformNavigationItem[];
}

/**
 * Left-hand DSH sidebar entry points. They are rendered inside the documented
 * `sidebar.session.action` HOC slot, so the host keeps owning the sidebar,
 * its rows, its collapse gesture and every native icon. HOME is deliberately
 * absent: the platform frame breadcrumb and the account row are the ways back.
 */
export const platformSidebarGroups: readonly PlatformNavigationGroup[] = Object.freeze([
  Object.freeze({
    id: 'workbench',
    label: '业务工作台',
    items: Object.freeze([
      Object.freeze({ id: 'ONTO', label: '本体中心', icon: 'ontology' }),
      Object.freeze({ id: 'DATA', label: '数据中心', icon: 'data' }),
      Object.freeze({ id: 'AI', label: 'AI 中心', icon: 'ai' }),
      Object.freeze({ id: 'APP', label: '应用中心', icon: 'app' }),
    ]),
  }),
  Object.freeze({
    id: 'platform',
    label: '平台管理',
    items: Object.freeze([
      Object.freeze({ id: 'SHARED', label: '共享配置', icon: 'settings' }),
    ]),
  }),
]);

function centerLabel(id: PlatformCenterId): string {
  if (id === 'HOME') return '平台首页';
  for (const group of platformSidebarGroups) {
    const item = group.items.find(entry => entry.id === id);
    if (item) return item.label;
  }
  return id;
}

export function PlatformSidebarNavigation({ activePanelId, wide, onSelectCenter }: {
  activePanelId: string | null;
  wide: boolean;
  onSelectCenter: (id: PlatformCenterId) => void;
}) {
  return <nav className="moo-sidebar-nav" aria-label="MetaOntoOS 工作台导航" data-metaontoos-primary-nav data-wide={wide}>
    {platformSidebarGroups.map(group => <div key={group.id} className="moo-sidebar-nav__group" role="group" aria-label={group.label} data-sidebar-group={group.id}>
      <div className="moo-sidebar-nav__caption" aria-hidden="true">{group.label}</div>
      {group.items.map(item => {
        const current = activePanelId === `metaontoos-center-${item.id}`;
        return <button key={item.id} type="button"
          className="moo-sidebar-nav__item"
          aria-current={current ? 'page' : undefined}
          data-center-id={item.id}
          data-platform-nav={item.id}
          data-testid={`metaontoos-center-${item.id}`}
          title={item.label}
          onClick={() => onSelectCenter(item.id)}>
          <PlatformIcon name={item.icon as never} size={16} />
          <span className="moo-sidebar-nav__label">{item.label}</span>
        </button>;
      })}
    </div>)}
  </nav>;
}

/**
 * Wraps the native New-session content inside `sidebar.session.action`.
 * The forwarded `children` stay exactly where DSH renders them (tooltip +
 * button); the grouped MetaOntoOS menu follows directly below, and DSH's own
 * panel rows continue the "平台管理" group right after it.
 */
export function PlatformSidebarSlotLayer({ wide, activePanelId, onSelectCenter, children }: {
  wide: boolean;
  activePanelId: string | null;
  onSelectCenter: (id: PlatformCenterId) => void;
  children?: React.ReactNode;
}) {
  return <div className="moo-sidebar-slot" data-wide={wide} data-metaontoos-sidebar>
    <div className="moo-sidebar-slot__native">{children}</div>
    <PlatformSidebarNavigation activePanelId={activePanelId} wide={wide} onSelectCenter={onSelectCenter} />
  </div>;
}

export function PlatformCenterFrame({ center, onSelectCenter, children }: {
  center: PlatformModuleId;
  onSelectCenter: (id: PlatformCenterId) => void;
  children: React.ReactNode;
}) {
  return <div className={`moo-platform-frame moo-platform-frame--${center.toLowerCase()}`} data-platform-frame={center}>
    <header className="moo-platform-frame__header">
      <nav className="moo-platform-frame__crumbs" aria-label="面包屑导航">
        <button type="button" className="moo-platform-frame__home" data-testid="metaontoos-home" title="返回平台首页" onClick={() => onSelectCenter('HOME')}>
          <PlatformIcon name="home" size={15} />
          <span>平台首页</span>
        </button>
        <span className="moo-platform-frame__separator" aria-hidden="true">/</span>
        <span className="moo-platform-frame__current" aria-current="page">{centerLabel(center)}</span>
      </nav>
    </header>
    <div className="moo-platform-frame__body">{children}</div>
  </div>;
}
