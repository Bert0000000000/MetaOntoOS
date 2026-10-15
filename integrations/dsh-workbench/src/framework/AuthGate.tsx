import React, { lazy, Suspense } from 'react';
import type { PlatformConfig, PlatformIdentity } from './auth';
import { AccountAuthGate } from './AccountAuthGate';

// Keep even the SDK module's storage probes outside formal account mode.
const LegacyAuthGate = lazy(() => import('./LegacyAuthGate').then(module => ({ default: module.LegacyAuthGate })));
export function AuthGate({ config, children, onEnter }: { config: PlatformConfig; children: (identity: PlatformIdentity, signOut: () => Promise<void>) => React.ReactNode; onEnter?: () => void }): JSX.Element {
  if (config.authMode === 'account') return <AccountAuthGate onEnter={onEnter}>{children}</AccountAuthGate>;
  return <Suspense fallback={<div className="mp-login mp-login--loading" role="status">正在准备工作台…</div>}><LegacyAuthGate config={config} onEnter={onEnter}>{children}</LegacyAuthGate></Suspense>;
}
