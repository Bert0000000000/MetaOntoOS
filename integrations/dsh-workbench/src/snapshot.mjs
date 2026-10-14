import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readdir, lstat, realpath, readFile, writeFile, rename } from 'node:fs/promises';
import { resolve, relative, isAbsolute, dirname, sep } from 'node:path';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const digestOf = files => sha256(JSON.stringify(files));
const ignored = name => ['node_modules', '.git', '.local', '.npmrc', '.netrc', '.envrc'].includes(name) || /^\.env(?:\.|$)/i.test(name) || /\.(?:key|pem|pfx|p12)$/i.test(name) || /^(?:browser-state|storage-state|credentials?|runtime)\.json$/i.test(name);
const inside = (root, path) => { const part = relative(root, path); return part !== '..' && !part.startsWith(`..${sep}`) && !isAbsolute(part); };
const checkedChild = (root, ...parts) => { const path = resolve(root, ...parts); if (!inside(root, path) || path === root) throw new Error('Snapshot path must stay inside the integration local directory'); return path; };
class SourceChanged extends Error {}

async function inventory(root, exclude = true) {
  if ((await lstat(root)).isSymbolicLink()) throw new Error('Prototype source/snapshot root cannot be a symlink or junction');
  const rows = [];
  async function walk(folder, prefix = '') {
    for (const entry of (await readdir(folder, { withFileTypes: true })).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
      if (exclude && ignored(entry.name)) continue;
      const path = resolve(folder, entry.name);
      const info = await lstat(path);
      if (info.isSymbolicLink()) throw new Error(`Prototype capture refuses symlinks/junctions: ${prefix}${entry.name}`);
      if (info.isDirectory()) await walk(path, `${prefix}${entry.name}/`);
      else if (info.isFile()) {
        const bytes = await readFile(path);
        rows.push({ path: `${prefix}${entry.name}`, sha256: sha256(bytes), size: bytes.length });
      } else throw new Error(`Unsupported prototype file kind: ${prefix}${entry.name}`);
    }
  }
  await walk(root);
  return rows.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
}

async function localBase(localRoot) {
  const local = resolve(localRoot);
  await mkdir(local, { recursive: true });
  const actualLocal = await realpath(local);
  if (actualLocal.toLowerCase() !== local.toLowerCase()) throw new Error('Integration local root cannot redirect through a junction');
  const base = checkedChild(local, 'prototypes');
  await mkdir(base, { recursive: true });
  if ((await lstat(base)).isSymbolicLink() || !(inside(actualLocal, await realpath(base)))) throw new Error('Snapshot base must remain inside integration .local');
  return base;
}

async function verifiedManifest(base, digest) {
  if (!/^[a-f0-9]{64}$/.test(digest || '')) throw new Error('Invalid prototype snapshot digest');
  const root = checkedChild(base, digest);
  const manifestPath = checkedChild(base, `${digest}.manifest.json`);
  if ((await lstat(manifestPath)).isSymbolicLink() || !inside(base, await realpath(manifestPath))) throw new Error('Snapshot manifest cannot redirect through a symlink/junction');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  if (manifest.schemaVersion !== 1 || manifest.digest !== digest || !Array.isArray(manifest.files) || digestOf(manifest.files) !== digest) throw new Error('Prototype snapshot manifest digest mismatch');
  if ((await lstat(root)).isSymbolicLink() || !inside(base, await realpath(root))) throw new Error('Snapshot root must remain inside integration .local/prototypes');
  const actual = await inventory(root, false);
  if (digestOf(actual) !== digest) throw new Error('Prototype snapshot integrity/hash mismatch');
  return { root, digest, manifestPath, manifest };
}

/** Capture one consistent byte set; failed attempts remain unpublished, never replacing an earlier snapshot. */
export async function capturePrototypeSnapshot({ sourceRoot, localRoot, maxAttempts = 3 }) {
  const source = resolve(sourceRoot);
  if ((await realpath(source)).toLowerCase() !== source.toLowerCase()) throw new Error('Prototype source cannot redirect through a symlink/junction');
  const base = await localBase(localRoot);
  if (inside(source, base)) throw new Error('Snapshot target cannot be inside the source root');
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const before = await inventory(source);
      const digest = digestOf(before);
      const stage = checkedChild(base, `.capture-${randomUUID()}`);
      await mkdir(stage);
      for (const row of before) {
        const input = checkedChild(source, ...row.path.split('/'));
        const actualInput = await realpath(input);
        if (!inside(source, actualInput) || (await lstat(input)).isSymbolicLink()) throw new Error(`Prototype copy refuses symlinks/junctions: ${row.path}`);
        const bytes = await readFile(input);
        if (sha256(bytes) !== row.sha256 || bytes.length !== row.size) throw new SourceChanged('Prototype source changed while copying');
        const target = checkedChild(stage, ...row.path.split('/'));
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, bytes, { flag: 'wx' });
      }
      const after = await inventory(source);
      if (digestOf(after) !== digest) throw new SourceChanged('Prototype source changed during snapshot capture');
      if (digestOf(await inventory(stage, false)) !== digest) throw new Error('Copied prototype snapshot integrity mismatch');
      const root = checkedChild(base, digest);
      try { await rename(stage, root); }
      catch (error) { if (!['EEXIST', 'ENOTEMPTY', 'EPERM'].includes(error.code)) throw error; }
      const manifestPath = checkedChild(base, `${digest}.manifest.json`);
      const manifest = { schemaVersion: 1, digest, sourceRoot: source, capturedAt: new Date().toISOString(), files: before };
      try { await writeFile(manifestPath, JSON.stringify(manifest, null, 2), { flag: 'wx' }); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
      const verified = await verifiedManifest(base, digest);
      const pointer = checkedChild(base, `.active-${randomUUID()}.json`);
      await writeFile(pointer, JSON.stringify({ schemaVersion: 1, digest, root, manifestPath }, null, 2), { flag: 'wx' });
      await rename(pointer, checkedChild(base, 'active.json'));
      return verified;
    } catch (error) {
      if (!(error instanceof SourceChanged) && error.code !== 'ENOENT') throw error;
      if (attempt === maxAttempts) throw new Error(`Prototype source did not stay consistent across ${maxAttempts} capture attempts; no new active snapshot was published.`, { cause: error });
    }
  }
  throw new Error('Prototype capture requires at least one attempt');
}

/** Host-side verification accepts only a validated content-addressed active snapshot. */
export async function verifyActiveSnapshot({ localRoot, expectedDigest }) {
  const base = await localBase(localRoot);
  const pointer = checkedChild(base, 'active.json');
  if ((await lstat(pointer)).isSymbolicLink() || !inside(base, await realpath(pointer))) throw new Error('Snapshot active pointer cannot redirect through a symlink/junction');
  const active = JSON.parse(await readFile(pointer, 'utf8'));
  if (active.schemaVersion !== 1 || (expectedDigest && active.digest !== expectedDigest)) throw new Error('Prototype active snapshot changed before host activation');
  const verified = await verifiedManifest(base, active.digest);
  if (active.root !== verified.root || active.manifestPath !== verified.manifestPath) throw new Error('Prototype active pointer contains an invalid root/manifest path');
  return verified;
}
