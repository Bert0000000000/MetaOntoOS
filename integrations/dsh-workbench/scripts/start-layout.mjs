import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readFile, writeFile, stat, realpath } from 'node:fs/promises';
import { createServer } from 'node:net';
import { spawn } from 'node:child_process';
import { buildLayout, layoutRoot, lockedDshVersion } from './build-layout.mjs';
import { verifyActiveSnapshot } from '../src/snapshot.mjs';

const port = 3099;
const home = resolve(layoutRoot, '.local/home');
if (!(await stat(home)).isDirectory() || (await realpath(home)).toLowerCase() !== home.toLowerCase()) throw new Error('The existing isolated dsh home is required; this launcher never creates or replaces it');
const runtime = resolve(layoutRoot, '.local/node_modules/@deepseek-ai/dsh');
const official = JSON.parse(await readFile(resolve(runtime, 'package.json'), 'utf8'));
if (official.version !== lockedDshVersion) throw new Error('Installed official dsh differs from the locked layout runtime');
// Check the frozen active artifact; never recapture concurrently edited pages.
const snapshot = await verifyActiveSnapshot({ localRoot: resolve(layoutRoot, '.local') });
const client = await buildLayout({ expectedPrototypeDigest: snapshot.digest });
const patch = resolve(layoutRoot, '.local/layout-builds', `${client.digest}.patch.yml`);
const patchBytes = `- id: web-runtime\n  config:\n    openBrowser: false\n    printUrl: false\n    surfaceContext: false\n- insert:\n    - id: metaontoos-workbench\n      name: ${JSON.stringify(pathToFileURL(resolve(client.root, 'host.mjs')).href)}\n`;
try { await writeFile(patch, patchBytes, { flag: 'wx' }); }
catch (error) { if (error.code !== 'EEXIST' || await readFile(patch, 'utf8') !== patchBytes) throw error; }
await new Promise((done, fail) => {
  const probe = createServer();
  probe.once('error', () => fail(new Error('Local port 3099 is already in use; this launcher will not stop any service')));
  probe.listen(port, '127.0.0.1', () => probe.close(done));
});
console.log(`Official dsh ${lockedDshVersion} isolated layout: http://127.0.0.1:${port}/ (private browser entry stays in .local/runtime.json).`);
const child = spawn(process.execPath, [resolve(runtime, 'lib/bin.js'), '--profile', 'web', '--patch', patch, '--host', '127.0.0.1', '--port', String(port), '--no-open'], {
  cwd: resolve(layoutRoot, '../..'),
  env: { ...process.env, DSH_HOME: home, METAONTOOS_PROTOTYPE_DIGEST: snapshot.digest, METAONTOOS_LAYOUT_BUILD_ROOT: client.root, METAONTOOS_PLATFORM_INSTANCE: 'false' },
  stdio: 'inherit',
});
child.once('error', error => { console.error(error.message); process.exitCode = 1; });
child.once('exit', code => { process.exitCode = code ?? 1; });
// Signal forwarding affects only the child this launcher created.
process.once('SIGINT', () => child.kill('SIGINT'));
process.once('SIGTERM', () => child.kill('SIGTERM'));
