import React from 'react';
import { PlatformIcon } from '../icons.mjs';
import { PlatformNavigation, type PlatformCenterId } from './PlatformNavigation';
import {
  FEATURE_BOUNDARY_COPY,
  SIDEBAR_FEATURES,
  featureById,
  groupById,
  isFeatureGroupStart,
} from '../feature-menu.mjs';

export type FeatureDestination =
  | { readonly kind: 'page' }
  | { readonly kind: 'sessions' }
  | { readonly kind: 'ai'; readonly area: 'employees' | 'knowledge' | 'tasks' }
  | { readonly kind: 'data'; readonly area: 'issues' }
  | { readonly kind: 'center'; readonly center: PlatformCenterId }
  | { readonly kind: 'feature'; readonly id: string }
  | { readonly kind: 'native' };

export interface FeatureRecord {
  readonly id: string;
  readonly label: string;
  readonly icon: string;
  readonly summary: string;
  readonly group: string | null;
  readonly destination: FeatureDestination;
}

export interface FeatureBoundaryCopy {
  readonly state: string;
  readonly summary: string;
  readonly detail: string;
  readonly actions: readonly { readonly label: string; readonly destination: FeatureDestination }[];
}

const features = SIDEBAR_FEATURES as unknown as readonly FeatureRecord[];
const boundaries = FEATURE_BOUNDARY_COPY as unknown as Readonly<Record<string, FeatureBoundaryCopy>>;

/**
 * Native DSH row glyph. The host owns row layout, selection and tooltips.
 * The markers let CSS paint non-interactive group captions before the first
 * row of each group, and keep captions out of the collapsed icon rail (the
 * host renders wide rows with a 16px glyph and the rail with an 18px glyph).
 */
export function featureIcon(name: string, featureId: string) {
  const feature = featureById(featureId);
  const groupStart = isFeatureGroupStart(featureId);
  const group = feature?.group ? groupById(feature.group) : undefined;
  function FeatureRowGlyph({ size }: { size: number }) {
    return <span
      className="moo-feature-glyph"
      data-moo-feature-id={featureId}
      data-moo-feature-wide={size === 16 ? 'true' : 'false'}
      data-moo-feature-group-start={groupStart ? group?.id : undefined}
      data-moo-feature-group-label={groupStart ? group?.label : undefined}
    ><PlatformIcon name={name as never} size={size} /></span>;
  }
  return FeatureRowGlyph;
}

function FeatureFrame({ onSelectCenter, children }: {
  onSelectCenter: (id: PlatformCenterId) => void;
  children: React.ReactNode;
}) {
  return <div className="moo-platform-frame moo-platform-frame--feature" data-platform-frame="FEATURE">
    <header className="moo-platform-frame__header">
      <PlatformNavigation active={null} onSelectCenter={onSelectCenter} />
    </header>
    <div className="moo-platform-frame__body">{children}</div>
  </div>;
}

function PrimaryButton({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return <button type="button" className="moo-feature-button moo-feature-button--primary" onClick={onClick}>
    <span>{children}</span><PlatformIcon name="arrow" size={15} />
  </button>;
}

/**
 * Honest landing page for an entry whose platform capability is not connected.
 * It never invents instances, metrics, tasks or memories to fill the frame.
 */
export function FeatureUnavailablePage({ featureId, onSelectCenter, onNavigate }: {
  featureId: string;
  onSelectCenter: (id: PlatformCenterId) => void;
  onNavigate: (destination: FeatureDestination) => void;
}) {
  const feature = featureById(featureId) as FeatureRecord | undefined;
  const copy = boundaries[featureId];
  if (!feature || !copy) return null;
  return <FeatureFrame onSelectCenter={onSelectCenter}>
    <main className="moo-feature-page" data-feature-id={feature.id} data-feature-kind="boundary" data-testid="metaontoos-feature-page" data-metaontoos-main="FEATURE" data-metaontoos-scroll>
      <div className="moo-feature-shell moo-feature-shell--narrow">
        <header className="moo-feature-hero">
          <span className="moo-feature-hero__mark" aria-hidden="true"><PlatformIcon name={feature.icon as never} size={26} /></span>
          <div className="moo-feature-hero__copy">
            <p className="moo-feature-eyebrow">工作台功能</p>
            <h1>{feature.label}</h1>
            <p className="moo-feature-lede">{copy.summary}</p>
          </div>
        </header>
        <section className="moo-feature-card moo-feature-boundary" aria-labelledby="moo-feature-boundary-title">
          <div className="moo-feature-boundary__status">
            <span className="moo-feature-status"><span className="moo-feature-status__dot" aria-hidden="true" />{copy.state}</span>
            <span className="moo-feature-boundary__caption">当前边界</span>
          </div>
          <h2 id="moo-feature-boundary-title">入口已就位，平台能力尚未接入</h2>
          <p>{copy.detail}</p>
          {copy.actions.length > 0 && <div className="moo-feature-boundary__actions" aria-label="可继续访问的入口">
            {copy.actions.map(action => <PrimaryButton key={action.label} onClick={() => onNavigate(action.destination)}>{action.label}</PrimaryButton>)}
          </div>}
          <div className="moo-feature-boundary__foot">
            <button type="button" className="moo-feature-button moo-feature-button--quiet" onClick={() => onSelectCenter('HOME')}>返回平台首页</button>
          </div>
        </section>
      </div>
    </main>
  </FeatureFrame>;
}

export interface SessionRow {
  readonly id: string;
  readonly title: string;
  readonly running: boolean;
  readonly updatedAt: number;
}

function sessionTime(value: number): string {
  if (!Number.isFinite(value)) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
}

/** Real DSH session list; opening a row uses the host's own uiWorkspace.openSession. */
export function SessionsPage({ pending, rows, onOpenSession, onOpenNative, onSelectCenter }: {
  pending: boolean;
  rows: readonly SessionRow[];
  onOpenSession: (id: string) => void;
  onOpenNative: () => void;
  onSelectCenter: (id: PlatformCenterId) => void;
}) {
  return <FeatureFrame onSelectCenter={onSelectCenter}>
    <main className="moo-feature-page" data-feature-id="my-sessions" data-feature-kind="sessions" data-testid="metaontoos-feature-page" data-metaontoos-main="FEATURE" data-metaontoos-scroll>
      <div className="moo-feature-shell moo-feature-shell--medium">
        <header className="moo-feature-hero moo-feature-hero--with-action">
          <span className="moo-feature-hero__mark" aria-hidden="true"><PlatformIcon name="message" size={26} /></span>
          <div className="moo-feature-hero__copy">
            <p className="moo-feature-eyebrow">工作台功能</p>
            <h1>我的会话</h1>
            <p className="moo-feature-lede">继续最近的对话，或回到原生工作区开始新的会话。</p>
          </div>
          <button type="button" className="moo-feature-button moo-feature-button--outline" onClick={onOpenNative}>打开原生工作区</button>
        </header>
        <section className="moo-feature-card moo-feature-session-panel" aria-labelledby="moo-feature-sessions-title">
          <div className="moo-feature-section-head">
            <h2 id="moo-feature-sessions-title">最近会话</h2>
            {!pending && <span>{rows.length} 条会话</span>}
          </div>
          {pending ? <div className="moo-feature-empty" role="status" aria-busy="true">正在读取会话…</div>
            : rows.length === 0 ? <div className="moo-feature-empty">
              <span className="moo-feature-empty__mark" aria-hidden="true"><PlatformIcon name="message" size={22} /></span>
              <strong>还没有会话</strong>
              <p>打开原生工作区，开始第一次对话。这里会列出属于您的会话。</p>
              <button type="button" className="moo-feature-button moo-feature-button--primary" onClick={onOpenNative}><span>开始新会话</span><PlatformIcon name="arrow" size={15} /></button>
            </div> : <ul className="moo-feature-session-list">
              {rows.map(row => {
                const when = sessionTime(row.updatedAt);
                return <li key={row.id}><button type="button" className="moo-feature-session-row" onClick={() => onOpenSession(row.id)}>
                  <span className="moo-feature-session-row__icon" aria-hidden="true"><PlatformIcon name="message" size={18} /></span>
                  <span className="moo-feature-session-row__copy"><strong>{row.title}</strong>
                    <span className="moo-feature-session-row__meta">
                      {row.running && <span className="moo-feature-running"><span aria-hidden="true" />运行中</span>}
                      {when && <time dateTime={new Date(row.updatedAt).toISOString()}>{when}</time>}
                    </span>
                  </span>
                  <span className="moo-feature-session-row__arrow" aria-hidden="true"><PlatformIcon name="chevron-right" size={16} /></span>
                </button></li>;
              })}
            </ul>}
        </section>
      </div>
    </main>
  </FeatureFrame>;
}
