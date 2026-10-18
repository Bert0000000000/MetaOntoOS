import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, realpath, lstat, rename, readdir } from 'node:fs/promises';
import { resolve, relative, isAbsolute, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { verifyActiveSnapshot } from '../src/snapshot.mjs';

export const layoutRoot = fileURLToPath(new URL('../', import.meta.url));
export const lockedDshVersion = JSON.parse(await readFile(resolve(layoutRoot, 'package.json'), 'utf8')).dependencies['@deepseek-ai/dsh'];
const sourceNames = ['src/client.mjs', 'src/conversation-dock.mjs', 'src/composer-canvas.mjs', 'src/navigation.mjs', 'src/icons.mjs', 'src/module-icons.mjs'];
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const inside = (root, candidate) => { const part = relative(root, candidate); return part !== '..' && !part.startsWith(`..${sep}`) && !isAbsolute(part); };
const dependencies = [
  '@deepseek-ai/dsh-client-ui-sidebar', '@deepseek-ai/dsh-client-ui-sidebar-right',
  '@deepseek-ai/dsh-client-ui-session', '@deepseek-ai/dsh-api-session-controller',
  '@deepseek-ai/dsh-client-ui-layout', '@deepseek-ai/dsh-client-ui-conversation',
  '@deepseek-ai/dsh-client-ui-workspace',
];

async function sources() {
  return Object.fromEntries(await Promise.all(sourceNames.map(async name => [name, sha256(await readFile(resolve(layoutRoot, name)))])));
}

async function buildBase() {
  const local = resolve(layoutRoot, '.local');
  if ((await realpath(local)).toLowerCase() !== local.toLowerCase()) throw new Error('Layout local directory cannot redirect through a junction');
  const base = resolve(local, 'layout-builds');
  await mkdir(base, { recursive: true });
  if ((await lstat(base)).isSymbolicLink() || !inside(local, await realpath(base))) throw new Error('Layout builds must stay inside this integration .local');
  return base;
}

/** Verify a published package without modifying or rebuilding it. */
export async function verifyLayoutBuild(root) {
  const base = await buildBase();
  const directory = resolve(root);
  const buildDigest = relative(base, directory);
  if (!/^[a-f0-9]{64}$/.test(buildDigest) || !inside(base, directory)) throw new Error('Invalid immutable layout-build path');
  if ((await lstat(directory)).isSymbolicLink() || (await realpath(directory)).toLowerCase() !== directory.toLowerCase()) throw new Error('Layout package cannot redirect through a junction');
  const manifestPath = resolve(directory, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  const { buildDigest: recorded, ...content } = manifest;
  if (manifest.schemaVersion !== 1 || recorded !== buildDigest || sha256(JSON.stringify(content)) !== buildDigest) throw new Error('Layout package manifest address mismatch');
  if (!/^[a-f0-9]{64}$/.test(manifest.digest) || manifest.files?.['client.js'] !== manifest.digest) throw new Error('Layout client digest mismatch');
  const allowed = ['client.js', 'host.mjs', 'manifest.json', 'package.json'];
  if ((await readdir(directory)).sort().join('\n') !== allowed.sort().join('\n')) throw new Error('Unexpected file in immutable layout package');
  for (const name of allowed) {
    const file = resolve(directory, name);
    if ((await lstat(file)).isSymbolicLink() || !inside(directory, await realpath(file))) throw new Error('Layout package files cannot redirect through links');
    if (name !== 'manifest.json' && sha256(await readFile(file)) !== manifest.files[name]) throw new Error(`Layout package integrity mismatch: ${name}`);
  }
  return { root: directory, digest: buildDigest, clientDigest: manifest.digest, manifestPath, manifest };
}

/** Build only the approved layout client; never writes the shared lib/client.js. */
export async function buildLayout({ expectedPrototypeDigest } = {}) {
  const snapshot = await verifyActiveSnapshot({ localRoot: resolve(layoutRoot, '.local'), expectedDigest: expectedPrototypeDigest });
  const official = JSON.parse(await readFile(resolve(layoutRoot, '.local/node_modules/@deepseek-ai/dsh/package.json'), 'utf8'));
  if (official.version !== lockedDshVersion) throw new Error('Installed official dsh differs from the locked layout runtime');
  const before = await sources();
  const { build } = await import(new URL('../.local/node_modules/esbuild/lib/main.js', import.meta.url));
  const result = await build({
    entryPoints: [resolve(layoutRoot, 'src/client.mjs')], bundle: true, platform: 'browser',
    format: 'cjs', external: ['react'], write: false, metafile: true, legalComments: 'none',
    banner: { js: 'window.__ModuleLoader__.load({id:"@metaontoos/dsh-workbench",factory:(require)=>{const module={exports:{}};const exports=module.exports;' },
    footer: { js: 'return module.exports;}});' },
  });
  const after = await sources();
  if (JSON.stringify(before) !== JSON.stringify(after)) throw new Error('Layout sources changed during build; no package was published');
  const allowedInputs = new Set(sourceNames.map(name => resolve(layoutRoot, name).toLowerCase()));
  if (Object.keys(result.metafile.inputs).some(name => !allowedInputs.has(resolve(name).toLowerCase()))) throw new Error('Layout build imported a source outside its approved layout modules');
  const client = result.outputFiles[0].contents;
  const packageBytes = JSON.stringify({
    name: '@metaontoos/dsh-workbench', version: '0.1.0', private: true, type: 'module',
    main: './host.mjs', exports: { '.': './host.mjs', './client': './client.js', './package.json': './package.json' },
    dsh: { client: { platform: 'web', inject: dependencies } },
  }, null, 2) + '\n';
  const host = `export { name, inject, apply } from ${JSON.stringify(pathToFileURL(resolve(layoutRoot, 'src/layout-host.mjs')).href)};\n`;
  const files = { 'client.js': sha256(client), 'package.json': sha256(packageBytes), 'host.mjs': sha256(host) };
  const content = { schemaVersion: 1, digest: files['client.js'], files, sourceFiles: before, prototypeDigest: snapshot.digest, dshVersion: lockedDshVersion };
  const digest = sha256(JSON.stringify(content));
  const manifest = { ...content, buildDigest: digest };
  const base = await buildBase();
  const root = resolve(base, digest);
  const stage = resolve(base, `.build-${randomUUID()}`);
  await mkdir(stage);
  for (const [name, bytes] of Object.entries({ 'client.js': client, 'package.json': packageBytes, 'host.mjs': host, 'manifest.json': JSON.stringify(manifest, null, 2) + '\n' })) {
    await writeFile(resolve(stage, name), bytes, { flag: 'wx' });
  }
  try { await rename(stage, root); }
  catch (error) { if (!['EEXIST', 'ENOTEMPTY', 'EPERM'].includes(error.code)) throw error; }
  const verified = await verifyLayoutBuild(root);
  if (JSON.stringify(verified.manifest) !== JSON.stringify(manifest)) throw new Error('An existing immutable package differs from this build');
  return { ...verified, snapshot };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await buildLayout();
  console.log(`Isolated layout package verified: ${result.root} (client ${result.clientDigest}; prototype ${result.snapshot.digest}).`);
}
