// One-shot: give the workspace a valid PostgreSQL model snapshot again.
//
// The demo reset wrote `snapshot = '{}'` and cleared the kernel namespace. ADR 0024 keeps the
// workspace-level head only as a compatibility path (recognition tasks, legacy data-center reads),
// and `repository.kernelModel` bootstraps that head from this snapshot while
// `snapshot.revision === workspaces.revision`. Without it every legacy head read fails with
// KERNEL_NOT_READY even though all type models are healthy.
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';

const shared = process.env.METAONTOOS_SHARED_ROOT ?? '/srv/metaontoos/shared';
const config = JSON.parse(await readFile(shared + '/backend-config.json', 'utf8'));
const admin = JSON.parse(await readFile(shared + '/database-admin.json', 'utf8'));
if (!config.workspaceId) throw new Error('Shared config lacks a workspace identity');

const emptyModel = {
  schemaVersion: 2,
  working: {objects: [], relations: [], actions: [], flows: [], bindings: [], rules: [], identityRules: [], valueRules: [], measures: []},
  semantics: {items: []},
  releases: [],
};

const require = createRequire(new URL('../../backend/package.json', import.meta.url));
const postgres = require('postgres');
const sql = postgres(admin.databaseUrl, {max: 1, onnotice: () => {}});
try {
  const rows = await sql`select revision, snapshot from metaontoos_ontology.workspaces where id = ${config.workspaceId}`;
  if (!rows.length) throw new Error('Workspace row is missing; run the demo reset first');
  const revision = Number(rows[0].revision);
  const current = rows[0].snapshot ?? {};
  if (current && typeof current.model === 'object' && current.model !== null) {
    console.log('WORKSPACE_SNAPSHOT ' + JSON.stringify({workspaceId: config.workspaceId, revision, action: 'already-present'}));
    process.exit(0);
  }
  const snapshot = {schemaVersion: 1, revision, source: 'database', updatedAt: new Date().toISOString(), model: emptyModel};
  const encoded = JSON.stringify(snapshot);
  await sql`update metaontoos_ontology.workspaces set snapshot = ${encoded}::jsonb where id = ${config.workspaceId}`;
  await sql`insert into metaontoos_ontology.model_history(workspace_id, revision, snapshot) values(${config.workspaceId}, ${revision}, ${encoded}::jsonb) on conflict do nothing`;
  console.log('WORKSPACE_SNAPSHOT ' + JSON.stringify({workspaceId: config.workspaceId, revision, action: 'seeded', objects: 0}));
} finally {
  await sql.end();
}
