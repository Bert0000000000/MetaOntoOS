import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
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
export function demoConfigPath() {
  return resolve(demoRuntimeRoot(), 'backend-config.json');
}
export function demoSeedPath(...parts) {
  return resolve(demoRuntimeRoot(), 'seed', ...parts);
}
