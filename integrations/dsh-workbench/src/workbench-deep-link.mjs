import {runtimeAppIdFromSearch} from '../../../frontend/packages/workbench/src/contracts/application-link.mjs';

const centerPanels = new Map([
  ['ontology', 'metaontoos-center-ONTO'],
  ['data', 'metaontoos-center-DATA'],
  ['ai', 'metaontoos-center-AI'],
  ['application', 'metaontoos-center-APP'],
  ['apps', 'metaontoos-center-APP'],
  ['shared', 'metaontoos-center-SHARED'],
]);

const HOME_PANEL = 'metaontoos-home';
const panelPattern = /^(?:metaontoos-center-(?:ONTO|DATA|AI|APP|SHARED)|metaontoos-home)$/;
const aiAreaPattern = /^(employees|knowledge|connections|tasks)$/;

export function panelForWorkbenchPath(pathname) {
  const match = /^\/workbench\/([^/]+)(?:\/|$)/.exec(pathname);
  return match ? centerPanels.get(match[1]) ?? null : null;
}

export function aiAreaForWorkbenchPath(pathname) {
  const match = /^\/workbench\/ai\/(employees|knowledge|connections|tasks)(?:\/|$)/.exec(pathname);
  return match ? match[1] : null;
}

export function panelFromWorkbenchSearch(search) {
  const value = new URLSearchParams(search).get('panel');
  return value && panelPattern.test(value) ? value : null;
}

export function aiAreaFromWorkbenchSearch(search) {
  const value = new URLSearchParams(search).get('area');
  return value && aiAreaPattern.test(value) ? value : null;
}

/**
 * Keep only unambiguous workbench entry parameters. A copied application
 * link carries `panel` and a strict UUID `app`; anything else (including
 * admission tokens or repeated parameters) must not be reflected into a
 * redirect, a cookie, or the post-login landing URL.
 */
export function canonicalWorkbenchEntrySearch(search = '') {
  const params = new URLSearchParams(search);
  const counts = new Map();
  for (const [key] of params) counts.set(key, (counts.get(key) ?? 0) + 1);
  const clean = new URLSearchParams();
  for (const [key, value] of params) {
    if (counts.get(key) !== 1) continue;
    if (key === 'panel' && panelPattern.test(value)) clean.append(key, value);
    else if (key === 'app' && runtimeAppIdFromSearch(`app=${encodeURIComponent(value)}`) === value) clean.append(key, value);
  }
  return clean.toString();
}

/** Canonical workbench entry target from an origin-form request URL, or null. */
export function canonicalWorkbenchEntryTarget(rawUrl) {
  if (typeof rawUrl !== 'string' || rawUrl.length > 2048 || !rawUrl.startsWith('/') || rawUrl.includes('#')) return null;
  const query = rawUrl.indexOf('?');
  const pathname = query < 0 ? rawUrl : rawUrl.slice(0, query);
  if (pathname !== '/workbench' && pathname !== '/workbench/') return null;
  const search = canonicalWorkbenchEntrySearch(query < 0 ? '' : rawUrl.slice(query + 1));
  return `/workbench${search ? `?${search}` : ''}`;
}

/**
 * Resolve the initial workbench panel from an entry URL. An explicit deep link
 * wins; otherwise a live self-built application runtime may reclaim the plain
 * workbench entry after a browser refresh, or an explicit runtime app id must
 * open the application center even in a fresh browser session. Without either
 * signal the root entry keeps its original home behavior.
 */
export function panelForWorkbenchEntry(search, pathname, hasRuntimeResume = false) {
  const appRuntime = runtimeAppIdFromSearch(search) !== null;
  return panelFromWorkbenchSearch(search)
    ?? panelForWorkbenchPath(pathname)
    ?? ((hasRuntimeResume || appRuntime) && (pathname === '/workbench' || pathname === '/workbench/') ? 'metaontoos-center-APP' : null)
    ?? (pathname === '/workbench' ? 'metaontoos-home' : null);
}
