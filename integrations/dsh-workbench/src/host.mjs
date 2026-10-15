import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { createStaticHandler } from './static.mjs';
import { verifyActiveSnapshot } from './snapshot.mjs';
import { registerPlatformHost } from './platform-host.mjs';
import { registerWebsiteHost } from './website-host.mjs';
import { registerOntologyApiHost } from './ontology-api-host.mjs';
import {registerSharedApiHost} from './shared-api-host.mjs';

export const name = 'metaontoos-workbench';
export const inject = ['webServer', 'connection'];

export async function apply(ctx) {
  const config = registerPlatformHost(ctx);
  const packageRoot = fileURLToPath(new URL('../', import.meta.url));
  if (process.env.METAONTOOS_PLATFORM_INSTANCE === 'true') {
    await registerWebsiteHost(ctx, { packageRoot, config });
    await registerOntologyApiHost(ctx, { packageRoot });
    await registerSharedApiHost(ctx,{packageRoot});
  }
  const local = resolve(packageRoot, '.local');
  const snapshot = await verifyActiveSnapshot({ localRoot: local, expectedDigest: process.env.METAONTOOS_PROTOTYPE_DIGEST });
  const root = snapshot.root;
  const handler = createStaticHandler({ root, expectedHashes: new Map(snapshot.manifest.files.map(file => [file.path, file.sha256])), authorize: request => ctx.connection.requestRejection(request) });
  ctx.effect(() => ctx.webServer.register({ kind: 'prefix', path: '/metaontoos', handler }));
  const origin = `http://127.0.0.1:${ctx.webServer.port}`;
  await mkdir(local, { recursive: true });
  const receiptRoot = process.env.METAONTOOS_PLATFORM_INSTANCE === 'true' ? resolve(packageRoot,process.env.METAONTOOS_PLATFORM_DIR||'.local/platform') : local;
  await mkdir(receiptRoot, { recursive: true });
  await writeFile(resolve(receiptRoot, 'runtime.json'), JSON.stringify({ origin, entryUrl: ctx.connection.authenticatedUrl(`${origin}/`), pid: process.pid, version: '0.2.1-alpha.2', home: process.env.DSH_HOME, prototypeRoot: root, prototypeDigest: snapshot.digest, prototypeManifest: snapshot.manifestPath, prototypeSourceRoot: snapshot.manifest.sourceRoot }, null, 2));
}
