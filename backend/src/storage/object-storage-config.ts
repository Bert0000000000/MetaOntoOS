/**
 * Object-storage configuration and key rules, kept free of runtime imports so the plain-Node
 * launcher can validate a config file without loading the TypeScript-supported class bodies or the
 * S3 SDK.
 */
export interface SupabaseObjectStoreConfig {provider?:'supabase';origin:string;serviceKey:string;bucket:string}
export interface S3ObjectStoreConfig {provider:'s3';endpoint:string;region:string;bucket:string;accessKeyId:string;secretAccessKey:string;forcePathStyle?:boolean}
export type ObjectStorageConfig = SupabaseObjectStoreConfig | S3ObjectStoreConfig;
const bucketName=/^[a-z0-9][a-z0-9._-]{0,62}$/i;
export function storageKey(workspaceId:string,sha256:string):string {
  if (!workspaceId || workspaceId.includes('/')) throw new Error('INVALID_WORKSPACE_ID');
  if (!/^[a-f0-9]{64}$/.test(sha256)) throw new Error('INVALID_CONTENT_HASH');
  return `${workspaceId}/${sha256}`;
}
/** Strict shape check so a typo in deployment config fails at boot, not on the first upload. */
export function validateObjectStorage(value:unknown):asserts value is ObjectStorageConfig {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Private object storage configuration invalid.');
  const config = value as Record<string, unknown>;
  if (config.provider === 's3') {
    let url: URL;
    try { url = new URL(String(config.endpoint)); } catch { throw new Error('Private object storage configuration invalid.'); }
    if (Object.keys(config).some(key => !['provider','endpoint','region','bucket','accessKeyId','secretAccessKey','forcePathStyle'].includes(key)) ||
      !['http:','https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || url.origin !== config.endpoint ||
      typeof config.region !== 'string' || !/^[A-Za-z0-9-]{1,64}$/.test(config.region) ||
      typeof config.bucket !== 'string' || !bucketName.test(config.bucket) ||
      typeof config.accessKeyId !== 'string' || !config.accessKeyId || config.accessKeyId.length > 512 ||
      typeof config.secretAccessKey !== 'string' || !config.secretAccessKey || config.secretAccessKey.length > 4096 ||
      config.forcePathStyle !== undefined && typeof config.forcePathStyle !== 'boolean') throw new Error('Private object storage configuration invalid.');
    return;
  }
  if (Object.keys(config).some(key => !['provider','origin','serviceKey','bucket'].includes(key)) ||
    typeof config.origin !== 'string' || typeof config.serviceKey !== 'string' || !config.serviceKey || config.serviceKey.length > 4096 ||
    typeof config.bucket !== 'string' || !bucketName.test(config.bucket)) throw new Error('Private object storage configuration invalid.');
  let url: URL;
  try { url = new URL(config.origin); } catch { throw new Error('Private object storage configuration invalid.'); }
  if (!['http:','https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('Private object storage configuration invalid.');
}
