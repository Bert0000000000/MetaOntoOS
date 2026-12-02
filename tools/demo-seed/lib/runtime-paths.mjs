import {readFileSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {REPO_ROOT} from './seed-spec.mjs';

/**
 * Resolve the demo runtime from `demo/demo.json` instead of a hard-coded path.
 *
 * The option-a worktree runs its own runtime root (demo-option-a); a hard-coded `demo` path made
 * reset/seed/enrich silently write another environment's credentials and state (Vector's warning).
 * Explicit `--config` still wins in every caller.
 */
export function demoRuntimeRoot() {
  try {
    const demo = JSON.parse(readFileSync(resolve(REPO_ROOT, 'demo', 'demo.json'), 'utf8'));
    if (typeof demo?.runtimeRoot === 'string' && demo.runtimeRoot) return demo.runtimeRoot;
  } catch {}
  return 'D:/Hermes/Runtime/MetaOntoOS/demo';
}
export function demoConfigPath(env=process.env) {
  if (typeof env?.METAONTOOS_DEMO_CONFIG === 'string' && env.METAONTOOS_DEMO_CONFIG.trim()) return resolve(env.METAONTOOS_DEMO_CONFIG.trim());
  return resolve(demoRuntimeRoot(), 'backend-config.json');
}
export function demoSeedDir(env=process.env) {
  if (typeof env?.METAONTOOS_DEMO_CONFIG === 'string' && env.METAONTOOS_DEMO_CONFIG.trim()) return resolve(dirname(resolve(env.METAONTOOS_DEMO_CONFIG.trim())), 'seed');
  return resolve(demoRuntimeRoot(), 'seed');
}
export function demoSeedPathFor(env, ...parts) {
  return resolve(demoSeedDir(env), ...parts);
}
export function demoSeedPath(...parts) {
  return demoSeedPathFor(process.env, ...parts);
}
/** Browser entry origin: cloud deployments set the public HTTPS origin; local defaults to loopback. */
export function demoBaseOrigin(env=process.env) {
  const raw = typeof env?.METAONTOOS_DEMO_PUBLIC_ORIGIN === 'string' ? env.METAONTOOS_DEMO_PUBLIC_ORIGIN.trim() : '';
  return (raw || 'http://127.0.0.1:3107').replace(/\/$/, '');
}
/** Session cookie for a cloud host session; empty means the seed may use demo dev-login. */
export function demoSessionCookie(env=process.env) {
  return typeof env?.METAONTOOS_SESSION_COOKIE === 'string' ? env.METAONTOOS_SESSION_COOKIE.trim() : '';
}
