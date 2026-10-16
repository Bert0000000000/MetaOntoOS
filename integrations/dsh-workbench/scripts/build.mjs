import { fileURLToPath } from 'node:url';
import { resolve, relative, sep } from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { capturePrototypeSnapshot, verifyActiveSnapshot } from '../src/snapshot.mjs';
const root = fileURLToPath(new URL('../', import.meta.url));
const repoRoot = resolve(root, '../..');
const { build } = await import(new URL('../.local/node_modules/esbuild/lib/main.js', import.meta.url));
export const snapshot = process.argv.includes('--client-only')
  ? await verifyActiveSnapshot({ localRoot: resolve(root, '.local') })
  : await capturePrototypeSnapshot({ sourceRoot: resolve(root, '../../docs/prototypes'), localRoot: resolve(root, '.local') });
// Validate navigation against the exact immutable pages the Host will serve.
const catalogSource = await readFile(resolve(snapshot.root, 'assets/module-catalog.js'), 'utf8');
const catalog = JSON.parse(catalogSource.slice(catalogSource.indexOf('window.ModuleCatalog = ') + 'window.ModuleCatalog = '.length).trim().replace(/;\s*$/, ''));
const { centers, prototypeUrl } = await import('../src/navigation.mjs');
const prototypeFiles = snapshot.manifest.files.filter(file => file.path.endsWith('.html')).map(file => file.path);
for (const center of centers) {
  const entry = catalog.find(item => item.id === center.id);
  const target = new URL(prototypeUrl(center.id, prototypeFiles), 'http://snapshot.local');
  const page = target.searchParams.get('page');
  if (!prototypeFiles.includes(target.pathname.slice('/metaontoos/'.length))) throw new Error(`Prototype snapshot no longer supplies ${center.id}'s page`);
  if (!entry || (center.id !== 'ONTO' && !entry.modules.some(module => module.id === page))) throw new Error(`ModuleCatalog no longer supplies ${center.id}/${page}`);
}
const platformInstance = process.argv.includes('--platform');
const platformDir=process.env.METAONTOOS_PLATFORM_DIR||'.local/platform';
if(!/^\.local\/[A-Za-z0-9_-]+$/.test(platformDir))throw new Error('Platform directory must be a named .local child.');
const bundleRoot = resolve(root, platformInstance ? platformDir+'/plugin' : 'lib');
const clientId = platformInstance ? '@metaontoos/platform-frontend' : '@metaontoos/dsh-workbench';
await mkdir(bundleRoot, { recursive: true });
if (platformInstance) {
  const manifest = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'));
  await writeFile(resolve(bundleRoot, 'package.json'), JSON.stringify({ name: clientId, version: manifest.version, private: true, type: 'module', main: './host.mjs', exports: { '.': './host.mjs', './client': './client.js', './package.json': './package.json' }, dsh: manifest.dsh }, null, 2));
  await writeFile(resolve(bundleRoot, 'host.mjs'), "export * from '../../../src/host.mjs';\n");
}
const rawSource = { name: 'metaontoos-first-party-source', setup(builder) {
  // Virtual identities appear in emitted comments: keep checkout roots out of the artifact.
  builder.onResolve({ filter: /\?source$/ }, args => ({ path: relative(repoRoot, resolve(args.resolveDir, args.path.slice(0, -7))).split(sep).join('/'), namespace: 'metaontoos-source' }));
  builder.onLoad({ filter: /.*/, namespace: 'metaontoos-source' }, async args => ({ contents: `export default ${JSON.stringify((await readFile(resolve(repoRoot, args.path), 'utf8')).replace(/\r\n/g, '\n'))};`, loader: 'js' }));
  builder.onLoad({ filter: /\.css$/, namespace: 'file' }, async args => {
    const path = relative(repoRoot, args.path).split(sep).join('/');
    if (path.startsWith('../') || path.split('/').includes('node_modules')) return;
    return { contents: (await readFile(args.path, 'utf8')).replace(/\r\n/g, '\n'), loader: 'text' };
  });
} };
await build({ absWorkingDir: root, entryPoints: [resolve(root, platformInstance ? 'src/client.tsx' : 'src/client.mjs')], outfile: resolve(bundleRoot, 'client.js'), bundle: true, platform: 'browser', format: 'cjs', external: ['react', '@deepseek-ai/dsh-client-ui-primitives'], loader: { '.css': 'text' }, plugins: [rawSource], define: { __METAONTOOS_PROTOTYPE_FILES__: JSON.stringify(prototypeFiles) }, nodePaths: [resolve(root, 'node_modules'), resolve(root, '.local/node_modules')], banner: { js: `window.__ModuleLoader__.load({id:${JSON.stringify(clientId)},factory:(require)=>{const module={exports:{}};const exports=module.exports;` }, footer: { js: 'return module.exports;}});' }, legalComments: 'none' });
console.log(`MetaOntoOS client built; verified prototype snapshot ${snapshot.digest} (${snapshot.manifest.files.length} files).`);
