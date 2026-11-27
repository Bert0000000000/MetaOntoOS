/**
 * G5 rehearsal: migrate the model snapshot of every workspace into an isolated graph namespace and
 * compare the readback. It never touches the live kernel namespace and never writes PostgreSQL.
 *
 * This covers the model domain only. Identity/source mappings, authoritative relations, fact
 * references and service/consumer relations are separate domains and are not migrated here.
 *
 * Usage:
 *   METAONTOOS_ADMIN_CONFIG=... METAONTOOS_API_CONFIG=... npx tsx scripts/rehearse-g5-models.ts
 *   Optional: METAONTOOS_G5_NAMESPACE (defaults to <namespace>_g5), METAONTOOS_G5_KEEP=1.
 */
import {readFile} from 'node:fs/promises';
import postgres from 'postgres';
import {Neo4jKernelStore} from '../src/ontology-kernel/neo4j/store.ts';
import {Neo4jClient} from '../src/ontology-kernel/neo4j/client.ts';
import {projectOntologyModel} from '../src/ontology-kernel/model-projection.ts';
import {canonicalDigest} from '../src/ontology-kernel/validation.ts';

const adminPath = process.env.METAONTOOS_ADMIN_CONFIG ?? new URL('../.local/migration-admin.json', import.meta.url);
const apiPath = process.env.METAONTOOS_API_CONFIG ?? 'D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json';
const admin = JSON.parse(await readFile(adminPath, 'utf8'));
const runtime = JSON.parse(await readFile(apiPath, 'utf8'));
const kernel = runtime.ontologyKernel;
if (!kernel?.origin || !kernel?.username || !kernel?.password || !kernel?.namespace) throw new Error('ontologyKernel is not configured');
const namespace = process.env.METAONTOOS_G5_NAMESPACE ?? `${kernel.namespace}_g5`;
const store = new Neo4jKernelStore({origin: kernel.origin, username: kernel.username, password: kernel.password, namespace});
await store.initialize();
const sql = postgres(admin.databaseUrl, {max: 1, onnotice: () => {}});
const results: Array<Record<string, unknown>> = [];
try {
  const workspaces = await sql`select id,revision,snapshot->'model' as model from metaontoos_ontology.workspaces order by id`;
  for (const workspace of workspaces) {
    const revision = Number(workspace.revision);
    if (!workspace.model || !Array.isArray(workspace.model?.working?.objects) || revision < 1) {
      results.push({workspace: workspace.id, skipped: true, reason: revision < 1 ? 'no model revision' : 'no model snapshot'});
      continue;
    }
    const definition = projectOntologyModel(workspace.model, {modelId: workspace.id, version: String(revision)}, {revision, updatedAt: new Date().toISOString()});
    const digest = canonicalDigest(definition);
    await store.transaction(workspace.id, true, tx => tx.saveModel({definition, revision, status: 'draft', digest}));
    const read = await store.transaction(workspace.id, false, tx => tx.getModel({modelId: workspace.id, version: String(revision)}, revision));
    const objects = definition.objectTypes.length, properties = definition.objectTypes.reduce((sum, type) => sum + type.properties.length, 0), relations = definition.relationTypes.length;
    results.push({
      workspace: workspace.id, revision, objects, properties, relations,
      digest, readDigest: read?.digest ?? null,
      digestMatches: read?.digest === digest,
      structureMatches: read?.definition.objectTypes.length === objects && read.definition.relationTypes.length === relations,
      lossless: Boolean((definition.sections as {source?: unknown})?.source),
    });
  }
  console.log(JSON.stringify({namespace, workspaces: results}, null, 2));
  if (!results.some(item => item.digestMatches === true)) process.exitCode = 1;
} finally {
  await sql.end();
  if (process.env.METAONTOOS_G5_KEEP !== '1') {
    const client = new Neo4jClient({origin: kernel.origin, username: kernel.username, password: kernel.password});
    await client.transaction(tx => tx.query('MATCH (n {namespace:$namespace}) DETACH DELETE n', {namespace}));
    console.log(JSON.stringify({cleanup: namespace}));
  }
}
