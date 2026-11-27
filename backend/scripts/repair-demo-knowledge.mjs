#!/usr/bin/env node
/**
 * One-off repair for the three local demo knowledge documents created on 2026-11-02 with an
 * already-broken decoder (U+FFFD and unrelated code points in title/source/chunks). The damaged
 * bytes cannot be reversed, so the demo corpus is replaced by the intended UTF-8 documents.
 *
 * This is an operational data repair, not part of the production ingest path. It matches both the
 * legacy document id and its content hash, refuses to touch anything else, and is dry-run unless
 * `--apply` is passed. The previous rows are always captured in the target directory first.
 */
import {createHash, randomUUID} from 'node:crypto';
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {dirname, resolve} from 'node:path';
import postgres from 'postgres';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../..');
const configPath = resolve(here, '../.local/migration-admin.json');
const inputPath = resolve(repo, 'verification/2026-11-26-round1/fixes/kb/demo-documents.json');
const exportDir = resolve(repo, 'verification/2026-11-26-round1/fixes/kb');
const apply = process.argv.includes('--apply');
const config = JSON.parse(await readFile(configPath, 'utf8'));
const input = JSON.parse(await readFile(inputPath, 'utf8'));
if (!config.databaseUrl || !Array.isArray(input.documents) || input.documents.length !== 3) {
  throw new Error('repair input or admin configuration is incomplete');
}

const chunkDocument = content => {
  const chunks = [];
  const push = (start, end) => {
    const value = content.slice(start, end);
    if (value.trim()) chunks.push({text: value, start, end, ordinal: chunks.length});
  };
  let offset = 0;
  for (const separator of content.matchAll(/\n\s*\n/g)) {
    push(offset, separator.index ?? offset);
    offset = (separator.index ?? 0) + separator[0].length;
  }
  push(offset, content.length);
  return chunks;
};

const sql = postgres(config.databaseUrl, {max: 1, onnotice: () => {}});
try {
  const ids = input.documents.map(document => document.legacyId);
  const legacy = await sql`select * from metaontoos_knowledge.documents where id = any(${ids}::uuid[])`;
  const legacyChunks = await sql`select * from metaontoos_knowledge.chunks where document_id = any(${ids}::uuid[])`;
  const legacyCitations = await sql`select * from metaontoos_knowledge.citations where document_id = any(${ids}::uuid[])`;
  const legacyEmbeddings = await sql`select * from metaontoos_knowledge.embeddings where chunk_id in (select id from metaontoos_knowledge.chunks where document_id = any(${ids}::uuid[]))`;
  for (const document of input.documents) {
    const row = legacy.find(item => item.id === document.legacyId);
    if (!row) throw new Error(`legacy document ${document.legacyId} not found`);
    if (row.content_hash !== document.legacyContentHash) throw new Error(`content hash changed for ${document.legacyId}`);
    if (row.workspace_id !== input.workspaceId) throw new Error(`workspace mismatch for ${document.legacyId}`);
  }

  await mkdir(exportDir, {recursive: true});
  const stamp = new Date().toISOString().replaceAll(':', '-');
  await writeFile(resolve(exportDir, `legacy-backup-${stamp}.json`), JSON.stringify({
    capturedAt: new Date().toISOString(), documents: legacy, chunks: legacyChunks, citations: legacyCitations, embeddings: legacyEmbeddings,
  }, null, 2));

  const output = [];
  if (apply) {
    await sql.begin(async tx => {
      await tx`delete from metaontoos_knowledge.embeddings where chunk_id in (select id from metaontoos_knowledge.chunks where document_id = any(${ids}::uuid[]))`;
      await tx`delete from metaontoos_knowledge.citations where document_id = any(${ids}::uuid[])`;
      await tx`delete from metaontoos_knowledge.chunks where document_id = any(${ids}::uuid[])`;
      await tx`delete from metaontoos_knowledge.documents where id = any(${ids}::uuid[])`;
      for (const document of input.documents) {
        const documentId = randomUUID();
        const contentHash = createHash('sha256').update(document.content, 'utf8').digest('hex');
        const chunks = chunkDocument(document.content);
        await tx`insert into metaontoos_knowledge.documents(workspace_id,id,source_kind,source_ref,title,content_hash)
          values(${input.workspaceId},${documentId}::uuid,${document.sourceKind},${document.sourceRef},${document.title},${contentHash})`;
        for (const chunk of chunks) {
          const chunkId = randomUUID();
          await tx`insert into metaontoos_knowledge.chunks(workspace_id,id,document_id,ordinal,text,chunking_version)
            values(${input.workspaceId},${chunkId}::uuid,${documentId}::uuid,${chunk.ordinal},${chunk.text},'paragraph-800-v1')`;
          await tx`insert into metaontoos_knowledge.citations(workspace_id,id,chunk_id,document_id,quote,start_offset,end_offset)
            values(${input.workspaceId},gen_random_uuid(),${chunkId}::uuid,${documentId}::uuid,${chunk.text},${chunk.start},${chunk.end})`;
        }
        output.push({legacyId: document.legacyId, documentId, title: document.title, chunks: chunks.length});
      }
    });
  }

  const result = {applied: apply, repairedAt: new Date().toISOString(), workspaceId: input.workspaceId, documents: output};
  await writeFile(resolve(exportDir, 'repair-result.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
} finally {
  await sql.end();
}
