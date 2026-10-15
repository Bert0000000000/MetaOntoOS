export { AuthServiceError, createHttpAuthService } from '../../../../packages/workbench/src/services/http-auth-service.ts';
export type { LoginConfig, AuthService } from '../../../../packages/workbench/src/contracts/auth.ts';

/** Explicit local UI experience; no account/password is sent before Auth is connected. */
export function enterLocalWorkbench() {
  const form = document.createElement('form');
  form.method = 'POST'; form.action = '/metaontoos-platform/preview-entry';
  document.body.appendChild(form); form.submit();
}

export function enterAccountWorkbench(target: Pick<Document, 'createElement' | 'body'> = document): void {
  const form = target.createElement('form');
  form.method = 'POST'; form.action = '/metaontoos-platform/auth/enter';
  target.body.appendChild(form); form.submit();
}

export function consumeSetupToken(location: Pick<Location, 'pathname' | 'search' | 'hash'>, history: Pick<History, 'replaceState'>): string {
  const parameters = new URLSearchParams(location.hash.slice(1));
  if (!parameters.has('setup')) return '';
  history.replaceState(null, '', location.pathname + location.search);
  return parameters.get('setup') || '';
}
