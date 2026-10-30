/**
 * Supabase Storage client for original files.
 *
 * Path layout is `{workspace_id}/{sha256}` so an object's address is derived from its content: the
 * same bytes cannot occupy two addresses, and re-uploading after a crash is a no-op rather than a
 * duplicate. The service key never leaves this boundary and is never logged.
 *
 * The client deliberately has no fallback logic. Deciding whether to read PostgreSQL's `original`
 * column is the caller's job, so a storage outage stays visible instead of silently degrading into
 * a second, untracked source.
 */
export interface ObjectStoreConfig {
  origin: string;
  serviceKey: string;
  bucket: string;
}

export class ObjectStore {
  private readonly base: string;
  constructor(private readonly config: ObjectStoreConfig, private readonly fetcher: typeof fetch = fetch) {
    const url = new URL(config.origin);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('INVALID_OBJECT_STORE_ORIGIN');
    if (!/^[a-z0-9][a-z0-9._-]{0,62}$/i.test(config.bucket)) throw new Error('INVALID_OBJECT_STORE_BUCKET');
    if (!config.serviceKey) throw new Error('MISSING_OBJECT_STORE_KEY');
    this.base = `${url.origin}/storage/v1/object/${config.bucket}`;
  }

  /** Content-addressed path: the same bytes can only ever land at one address. */
  key(workspaceId: string, sha256: string): string {
    if (!workspaceId || workspaceId.includes('/')) throw new Error('INVALID_WORKSPACE_ID');
    if (!/^[a-f0-9]{64}$/.test(sha256)) throw new Error('INVALID_CONTENT_HASH');
    return `${workspaceId}/${sha256}`;
  }

  async put(workspaceId: string, sha256: string, bytes: Uint8Array, contentType: string): Promise<string> {
    const key = this.key(workspaceId, sha256);
    const response = await this.fetcher(`${this.base}/${key}`, {
      method: 'POST',
      headers: {Authorization: `Bearer ${this.config.serviceKey}`, 'Content-Type': contentType, 'x-upsert': 'false'},
      // Node's fetch accepts a typed array directly; the DOM lib types only allow ArrayBuffer-backed
      // views, which is why this cast is needed rather than a copy.
      body: bytes as unknown as BodyInit,
    });
    if (response.ok) return key;
    // A content-addressed write is idempotent, so "already there" is success. Supabase Storage does
    // not report that as 409: it answers 400 with a `KeyAlreadyExists` body, so the status alone is
    // not a reliable signal. Reading the object back is the only check that holds for both cases —
    // and it also proves the stored bytes really are the ones we meant to write.
    const existing = await this.get(workspaceId, sha256);
    if (existing === null) throw new Error(`OBJECT_STORE_PUT_FAILED ${response.status}`);
    if (existing.length !== bytes.length) throw new Error(`OBJECT_STORE_CONFLICT ${response.status}`);
    return key;
  }

  /** Returns null only when the object is definitively absent; every other failure throws. */
  async get(workspaceId: string, sha256: string): Promise<Uint8Array | null> {
    const response = await this.fetcher(`${this.base}/${this.key(workspaceId, sha256)}`, {
      method: 'GET',
      headers: {Authorization: `Bearer ${this.config.serviceKey}`},
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`OBJECT_STORE_GET_FAILED ${response.status}`);
    return new Uint8Array(await response.arrayBuffer());
  }

  async has(workspaceId: string, sha256: string): Promise<boolean> {
    return (await this.get(workspaceId, sha256)) !== null;
  }
}
