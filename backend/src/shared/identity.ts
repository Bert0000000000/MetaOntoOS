import {createHash} from 'node:crypto';

/**
 * The one canonical serialisation behind every digest in the backend.
 *
 * Keys are ordered by UTF-16 code unit, never by `localeCompare`. Collation is locale- and
 * ICU-version-dependent, so the same object could serialise two ways inside one process — and
 * `application.receipts.fingerprint` and `ai.model_calls.fingerprint` are persisted and compared
 * on replay, which makes this ordering a stored contract rather than a style choice.
 *
 * Note what this is *not*: the codebase has six sha256 keys (content bytes, dataset ids,
 * idempotency fingerprints, model digests, synthetic ids, session digests) with different
 * stability requirements. Only serialisation is shared; the keys stay separate.
 */
export function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
        .map(([key, item]) => [key, canonical(item)])
    );
  }
  return value;
}

/** Canonical JSON text — the stable form digests are taken over and equality is compared on. */
export const canonicalJson = (value: unknown): string => JSON.stringify(canonical(value));

/** Canonicalise, then sha256 — for values whose identity survives key reordering. */
export const digest = (value: unknown): string => createHash('sha256').update(canonicalJson(value)).digest('hex');

const collated = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(collated);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right)).map(([key, item]) => [key, collated(item)]));
  }
  return value;
};

/**
 * The retired `localeCompare` ordering, kept only to recognise rows written before 2026-10-30.
 *
 * On the live data set these two orderings disagree for 15 of 352 sampled JSON documents — the
 * recognition task and adoption payloads among them — so `recognition_adoptions.payload_hash`
 * rows written earlier will not match a freshly computed digest. Replay compares against both and
 * always stores the current one. Never use this to produce a digest that will be persisted.
 */
export const legacyDigest = (value: unknown): string => createHash('sha256').update(JSON.stringify(collated(value))).digest('hex');

/** sha256 of raw bytes — for content whose identity must follow the exact bytes. */
export const contentKey = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
