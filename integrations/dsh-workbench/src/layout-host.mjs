import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';
import { createStaticHandler } from './static.mjs';
import { verifyActiveSnapshot } from './snapshot.mjs';
import { verifyLayoutBuild } from '../scripts/build-layout.mjs';
import {readInstalledDshVersion} from './dsh-runtime-host.mjs';

export const name = 'metaontoos-workbench';
export const inject = ['webServer', 'connection'];

/** The local layout carrier intentionally has no platform/AuthGate registration. */
export async function apply(ctx) {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const local = resolve(root, '.local');
  const snapshot = await verifyActiveSnapshot({ localRoot: local, expectedDigest: process.env.METAONTOOS_PROTOTYPE_DIGEST });
  if (!process.env.METAONTOOS_LAYOUT_BUILD_ROOT) throw new Error('Launch this isolated carrier through scripts/start-layout.mjs');
  const client = await verifyLayoutBuild(process.env.METAONTOOS_LAYOUT_BUILD_ROOT);
  if (client.manifest.prototypeDigest !== snapshot.digest) throw new Error('Layout package and prototype snapshot differ');
  const handler = createStaticHandler({
    root: snapshot.root,
    expectedHashes: new Map(snapshot.manifest.files.map(file => [file.path, file.sha256])),
    authorize: request => ctx.connection.requestRejection(request),
  });
  ctx.effect(() => ctx.webServer.register({ kind: 'prefix', path: '/metaontoos', handler }));
  const origin = `http://127.0.0.1:${ctx.webServer.port}`;
  await mkdir(local, { recursive: true });
  await writeFile(resolve(local, 'runtime.json'), JSON.stringify({
    origin, entryUrl: ctx.connection.authenticatedUrl(`${origin}/`), pid: process.pid,
    version: readInstalledDshVersion(root).version, home: process.env.DSH_HOME,
    prototypeRoot: snapshot.root, prototypeDigest: snapshot.digest,
    prototypeManifest: snapshot.manifestPath, prototypeSourceRoot: snapshot.manifest.sourceRoot,
    clientRoot: client.root, clientDigest: client.clientDigest, clientManifest: client.manifestPath,
  }, null, 2), { mode: 0o600 });
}
