/**
 * The single ordered migration list.
 *
 * Every entry point — the cloud runner, the CI bootstrap and each local `migrate-*` script — reads
 * this manifest instead of keeping its own array. Those arrays drifted in ways nobody noticed: the
 * cloud release list and the CI list were both missing 0018 and 0019, so those tables were never
 * created in production, and the local database ended up with no grant at all on any recognition
 * table because one runner had never been invoked against it.
 *
 * `files` order is global and authoritative; adding a migration means adding one line here.
 * `groups` says which entry point applies a file. A file may belong to several groups (0020, 0021
 * and 0022 span two schemas), in which case more than one runner applies it and the file itself is
 * written to be idempotent.
 */
import {readFile} from 'node:fs/promises';

export const manifest = JSON.parse(await readFile(new URL('../migrations/manifest.json', import.meta.url), 'utf8'));

export const files = manifest.files.map(entry => entry.name);

/** Files that need their data moved before they can run (the runner pauses and calls the backfill). */
export const requiresOriginalBackfill = manifest.files.filter(entry => entry.requiresOriginalBackfill).map(entry => entry.name);

/** Files any of the groups claims, still in global order. */
export const filesFor = (...groups) => manifest.files.filter(entry => entry.groups.some(group => groups.includes(group))).map(entry => entry.name);

/** Applies each named file in order through whatever exposes `unsafe` — a transaction or a client. */
export async function applyFiles(runner, names) {
  for (const name of names) await runner.unsafe(await readFile(new URL('../migrations/' + name, import.meta.url), 'utf8'));
}
