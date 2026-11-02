/**
 * Ensure the production object-storage bucket exists and accepts a round trip.
 *
 * Runs on the release host before migrations. It reads the same private config the API uses, so a
 * release fails here rather than discovering at the first upload that the bucket or credentials are
 * wrong. A fixed probe key makes the check idempotent and leaves one tiny object behind.
 */
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';

const require=createRequire(new URL('../../backend/package.json',import.meta.url));
const {S3Client,CreateBucketCommand,HeadBucketCommand,PutObjectCommand,GetObjectCommand}=require('@aws-sdk/client-s3');

const shared=process.env.METAONTOOS_SHARED_ROOT||'/srv/metaontoos/shared';
const config=JSON.parse(await readFile(shared+'/backend-config.json','utf8'));
const storage=config.objectStorage;
if(!storage||storage.provider!=='s3')throw new Error('Object storage is not configured; run cloud_config.py --ensure-storage first');

const client=new S3Client({
  endpoint:storage.endpoint,region:storage.region,forcePathStyle:storage.forcePathStyle!==false,
  credentials:{accessKeyId:storage.accessKeyId,secretAccessKey:storage.secretAccessKey},
});
try{
  await client.send(new HeadBucketCommand({Bucket:storage.bucket}));
}catch{
  await client.send(new CreateBucketCommand({Bucket:storage.bucket}));
}

const probe=Buffer.from('metaontoos-object-storage-probe','utf8');
const digest=value=>createHash('sha256').update(value).digest('hex');
const key='_probe/health';
await client.send(new PutObjectCommand({Bucket:storage.bucket,Key:key,Body:probe,ContentType:'text/plain'}));
const response=await client.send(new GetObjectCommand({Bucket:storage.bucket,Key:key}));
const read=Buffer.from(await response.Body.transformToByteArray());
if(digest(read)!==digest(probe))throw new Error('Object storage round trip mismatch');

console.log(JSON.stringify({bucket:storage.bucket,ready:true,roundtrip:true}));
