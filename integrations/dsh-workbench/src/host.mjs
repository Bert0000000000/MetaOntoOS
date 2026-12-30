import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { createStaticHandler } from './static.mjs';
import { verifyActiveSnapshot } from './snapshot.mjs';
import { registerPlatformHost } from './platform-host.mjs';
import { registerWebsiteHost } from './website-host.mjs';
import { registerOntologyApiHost, readOntologyApiConfig } from './ontology-api-host.mjs';
import {registerAiApiHost} from './ai-api-host.mjs';
import {registerDataApiHost} from './data-api-host.mjs';
import {registerSemanticApiHost} from './semantic-api-host.mjs';
import {registerKnowledgeApiHost} from './knowledge-api-host.mjs';
import {registerApplicationApiHost} from './application-api-host.mjs';
import {registerSharedApiHost} from './shared-api-host.mjs';
import { registerAccountAuthHost } from './account-auth-host.mjs';
import {registerPersonalAiApiHost} from './personal-ai-api-host.mjs';
import {registerDshRuntimeHost,readInstalledDshVersion} from './dsh-runtime-host.mjs';
import {registerRecognitionHost} from './recognition-host.mjs';
import {registerMetaOntoOSCharts} from './metaontoos-chart-host.mjs';
import {registerBrandHost, registerBrandReadHost} from './brand-host.mjs';
import {installConnectionCompatibility} from './connection-compat.mjs';

export const name = 'metaontoos-workbench';
export const inject = ['webServer', 'connection','skills','tools','agents','sessions','sessionQuery','sessionPersistence','attachments'];

export async function apply(ctx) {
  installConnectionCompatibility(ctx);
  const packageRoot = fileURLToPath(new URL('../', import.meta.url));
  const privateConfig = process.env.METAONTOOS_PLATFORM_INSTANCE === 'true' ? await readOntologyApiConfig(packageRoot) : null;
  if (privateConfig?.authMode === 'account' && ctx.webServer.accountGuarded !== true) throw new Error('Account mode requires the guarded account webserver adapter.');
  registerBrandHost(ctx);
  registerBrandReadHost(ctx, {config: privateConfig});
  const config = registerPlatformHost(ctx, { authMode: privateConfig?.authMode });
  if (process.env.METAONTOOS_PLATFORM_INSTANCE === 'true') {
    await registerWebsiteHost(ctx, { packageRoot, config });
    await registerAccountAuthHost(ctx, { packageRoot, config: privateConfig });
    await registerOntologyApiHost(ctx, { packageRoot, config: privateConfig });
    await registerSharedApiHost(ctx,{packageRoot, config: privateConfig});
    await registerPersonalAiApiHost(ctx,{packageRoot,config:privateConfig});
    await registerAiApiHost(ctx,{packageRoot, config: privateConfig});
    await registerDataApiHost(ctx,{packageRoot, config: privateConfig});
    await registerSemanticApiHost(ctx,{packageRoot,config:privateConfig});
    await registerKnowledgeApiHost(ctx,{packageRoot,config:privateConfig});
    await registerApplicationApiHost(ctx,{packageRoot, config: privateConfig});
    registerDshRuntimeHost(ctx,{packageRoot, config: privateConfig});
    const recognition=await registerRecognitionHost(ctx,{packageRoot,config:privateConfig});
    registerMetaOntoOSCharts(ctx,{config:privateConfig,origin:process.env.METAONTOOS_PUBLIC_ORIGIN??`http://127.0.0.1:${ctx.webServer.port}`,bindings:recognition.bindings,entryPath:process.env.METAONTOOS_PLATFORM_INSTANCE==='true'?'/workbench':'/'});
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
  const entryPath=process.env.METAONTOOS_PLATFORM_INSTANCE==='true'?'/workbench':'/';
  await writeFile(resolve(receiptRoot, 'runtime.json'), JSON.stringify({ origin, entryUrl: ctx.connection.authenticatedUrl(`${origin}${entryPath}`), pid: process.pid, version: readInstalledDshVersion(packageRoot).version, home: process.env.DSH_HOME, prototypeRoot: root, prototypeDigest: snapshot.digest, prototypeManifest: snapshot.manifestPath, prototypeSourceRoot: snapshot.manifest.sourceRoot }, null, 2));
}
