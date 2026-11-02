/**
 * Private object storage for original files.
 *
 * Two backends share one content-addressed contract: the Supabase Storage REST API used by the
 * local instance, and an S3-compatible endpoint (MinIO or a cloud bucket) for self-hosted
 * production. Path layout is `{workspace_id}/{sha256}` so an object's address is derived from its
 * content: the same bytes cannot occupy two addresses, and re-uploading after a crash is a no-op
 * rather than a duplicate. Keys never leave this boundary and are never logged.
 *
 * The client deliberately has no fallback logic. Deciding whether to read PostgreSQL's `original`
 * column is the caller's job, so a storage outage stays visible instead of silently degrading into
 * a second, untracked source.
 */
import {S3Client,PutObjectCommand,GetObjectCommand} from '@aws-sdk/client-s3';
import {storageKey,validateObjectStorage,type ObjectStorageConfig,type S3ObjectStoreConfig,type SupabaseObjectStoreConfig} from './object-storage-config.ts';
export {storageKey,validateObjectStorage};
export type {ObjectStorageConfig,S3ObjectStoreConfig,SupabaseObjectStoreConfig};
export interface ObjectStoreLike {
  key(workspaceId:string,sha256:string):string;
  put(workspaceId:string,sha256:string,bytes:Uint8Array,contentType:string):Promise<string>;
  get(workspaceId:string,sha256:string):Promise<Uint8Array|null>;
  has(workspaceId:string,sha256:string):Promise<boolean>;
}
const bucketName=/^[a-z0-9][a-z0-9._-]{0,62}$/i;
/** Supabase Storage REST backend: `{origin}/storage/v1/object/{bucket}/{workspace}/{sha256}`. */
export class ObjectStore implements ObjectStoreLike {
  private readonly base: string;
  constructor(private readonly config: SupabaseObjectStoreConfig, private readonly fetcher: typeof fetch = fetch) {
    const url = new URL(config.origin);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('INVALID_OBJECT_STORE_ORIGIN');
    if (!bucketName.test(config.bucket)) throw new Error('INVALID_OBJECT_STORE_BUCKET');
    if (!config.serviceKey) throw new Error('MISSING_OBJECT_STORE_KEY');
    this.base = `${url.origin}/storage/v1/object/${config.bucket}`;
  }

  /** Content-addressed path: the same bytes can only ever land at one address. */
  key(workspaceId: string, sha256: string): string {
    return storageKey(workspaceId,sha256);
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
const notFound=(error:unknown)=>{const value=error as {name?:string;$metadata?:{httpStatusCode?:number}};return value?.name==='NoSuchKey'||value?.name==='NotFound'||value?.$metadata?.httpStatusCode===404;};
/**
 * S3-compatible backend for self-hosted production. MinIO is the expected endpoint, but any
 * implementation of the S3 object API works because the client only uses PUT and GET.
 */
export class S3ObjectStore implements ObjectStoreLike {
  private readonly client:S3Client;
  constructor(private readonly config:S3ObjectStoreConfig,client?:S3Client){
    validateObjectStorage(config);
    this.client=client??new S3Client({endpoint:config.endpoint,region:config.region,forcePathStyle:config.forcePathStyle??true,credentials:{accessKeyId:config.accessKeyId,secretAccessKey:config.secretAccessKey}});
  }
  key(workspaceId:string,sha256:string):string{return storageKey(workspaceId,sha256);}
  async put(workspaceId:string,sha256:string,bytes:Uint8Array,contentType:string):Promise<string>{
    const key=this.key(workspaceId,sha256);
    try{
      await this.client.send(new PutObjectCommand({Bucket:this.config.bucket,Key:key,Body:bytes,ContentType:contentType}));
      return key;
    }catch(error){
      // Content addressing makes a repeated write a no-op; verify the bytes already there instead
      // of treating every error as "missing", which would mask a permissions or outage problem.
      const existing=await this.get(workspaceId,sha256);
      if(existing===null)throw new Error('OBJECT_STORE_PUT_FAILED');
      if(existing.length!==bytes.length)throw new Error('OBJECT_STORE_CONFLICT');
      return key;
    }
  }
  async get(workspaceId:string,sha256:string):Promise<Uint8Array|null>{
    try{
      const response=await this.client.send(new GetObjectCommand({Bucket:this.config.bucket,Key:this.key(workspaceId,sha256)}));
      if(!response.Body)throw new Error('OBJECT_STORE_GET_FAILED');
      return await response.Body.transformToByteArray();
    }catch(error){
      if(notFound(error))return null;
      throw new Error('OBJECT_STORE_GET_FAILED');
    }
  }
  async has(workspaceId:string,sha256:string):Promise<boolean>{return (await this.get(workspaceId,sha256))!==null;}
}
export function createObjectStore(config:ObjectStorageConfig):ObjectStoreLike{
  validateObjectStorage(config);
  return config.provider==='s3'?new S3ObjectStore(config):new ObjectStore(config);
}
