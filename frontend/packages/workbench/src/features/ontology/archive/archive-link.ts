/**
 * Explicit archive entry for the retired legacy modeling center (Phase 1 Task 1.7).
 *
 * The old page is not opened implicitly any more once `legacyModeling.mode` is `readonly`/`retired`:
 * only the dedicated hash `#ontology-archive` mounts the read-only archive skeleton. Phase 3 extends
 * this module with the deep-link redirect table (`#ontology-recognition=`, `#ontology-object=`).
 */
export const LEGACY_ARCHIVE_HASH='#ontology-archive';

/** True only for the explicit archive hash; every other location keeps the normal center routing. */
export function isLegacyArchiveHash(hash:string|undefined|null):boolean{
  if(typeof hash!=='string')return false;
  const value=hash.trim();
  return value===LEGACY_ARCHIVE_HASH||value.startsWith(LEGACY_ARCHIVE_HASH+'?')||value.startsWith(LEGACY_ARCHIVE_HASH+'#');
}

/** Hash to link to from an explicit archive navigation entry. */
export function legacyArchiveHref():string{return LEGACY_ARCHIVE_HASH;}
