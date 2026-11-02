/**
 * Move any remaining in-database original files into object storage before `0030` drops the column.
 *
 * `0030` refuses to run while even one attachment lacks a `storage_key`, so this step is what makes
 * the release safe on a host that still has bytea attachments. Bytes are uploaded under the same
 * `{workspace}/{sha256}` address the application uses, read back and hash-checked, and only then is
 * the attachment row updated. A hash mismatch aborts the release; nothing is marked externalised
 * until the object store has proven it holds the bytes.
 */
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';

const require=createRequire(new URL('../../backend/package.json',import.meta.url));
const {S3Client,PutObjectCommand,GetObjectCommand}=require('@aws-sdk/client-s3');
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');

export async function backfillOriginals({app,admin}){
  const postgres=require('postgres');
  const storage=app.objectStorage;
  if(!storage||storage.provider!=='s3')throw new Error('Object storage is not configured');
  const sql=postgres(admin.databaseUrl,{max:1,onnotice:()=>{}});
  const client=new S3Client({
    endpoint:storage.endpoint,region:storage.region,forcePathStyle:storage.forcePathStyle!==false,
    credentials:{accessKeyId:storage.accessKeyId,secretAccessKey:storage.secretAccessKey},
  });
  try{
    const columns=await sql`select column_name from information_schema.columns where table_schema='metaontoos_ontology' and table_name='recognition_attachments' and column_name in ('original','storage_key')`;
    const names=new Set(columns.map(row=>row.column_name));
    if(!names.has('original'))return {backfilled:0,reason:'original column absent'};
    if(!names.has('storage_key'))throw new Error('storage_key column missing; 0027 must run first');
    let backfilled=0;
    for(;;){
      const rows=await sql`select workspace_id,task_id,id,sha256,original from metaontoos_ontology.recognition_attachments where storage_key is null order by workspace_id,task_id,id limit 50`;
      if(!rows.length)break;
      for(const row of rows){
        const bytes=Buffer.from(row.original);
        if(digest(bytes)!==row.sha256)throw new Error('Attachment hash mismatch: '+row.id);
        const key=`${row.workspace_id}/${row.sha256}`;
        await client.send(new PutObjectCommand({Bucket:storage.bucket,Key:key,Body:bytes,ContentType:'application/octet-stream'}));
        const response=await client.send(new GetObjectCommand({Bucket:storage.bucket,Key:key}));
        const read=Buffer.from(await response.Body.transformToByteArray());
        if(digest(read)!==row.sha256)throw new Error('Object storage readback mismatch: '+row.id);
        await sql.begin(async tx=>{
          await tx`update metaontoos_ontology.recognition_attachments set storage_key=${key} where workspace_id=${row.workspace_id} and task_id=${row.task_id} and id=${row.id}`;
          await tx`insert into metaontoos_storage.objects(workspace_id,sha256,size,content_type,storage_key) values(${row.workspace_id},${row.sha256},${bytes.length},'application/octet-stream',${key}) on conflict (workspace_id,sha256) do nothing`;
        });
        backfilled++;
      }
    }
    return {backfilled};
  }finally{await sql.end();}
}
