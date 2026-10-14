import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { mkdir, copyFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
const root = fileURLToPath(new URL('../', import.meta.url));
await mkdir(resolve(root, '.local'), { recursive: true });
for (const name of ['package.json', 'package-lock.json']) await copyFile(resolve(root, name), resolve(root, '.local', name));
const result = process.platform === 'win32'
  ? spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', 'npm ci --prefix .local --no-audit --no-fund'], { cwd: root, stdio: 'inherit' })
  : spawnSync('npm', ['ci', '--prefix', '.local', '--no-audit', '--no-fund'], { cwd: root, stdio: 'inherit' });
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status || 1);
await import('./build.mjs');
