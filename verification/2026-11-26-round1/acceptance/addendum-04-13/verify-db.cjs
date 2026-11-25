// Read-only check: dedicated acceptance database exists on the local PG17 instance.
// Does not write files, mutate the database, or print credentials.
const fs = require('fs');
const { createRequire } = require('module');
const root = 'D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology';
const requireBackend = createRequire(root + '/backend/package.json');
const postgres = requireBackend('postgres');
const config = JSON.parse(fs.readFileSync(root + '/backend/.local/runtime-config.json', 'utf8'));

(async () => {
  const sql = postgres(config.databaseUrl, { max: 1 });
  try {
    const db = await sql`select datname from pg_database where datname = ${'metaontoos_personal_ai_146ddc8ebf'}`;
    const version = await sql`select version()`;
    const current = await sql`select current_database() as name`;
    console.log(JSON.stringify({
      dedicatedDbExists: db.length === 1,
      dedicatedDbName: 'metaontoos_personal_ai_146ddc8ebf',
      serverVersion: String(version[0].version).split(' ').slice(0, 2).join(' '),
      fixedConfigDatabase: current[0].name,
    }, null, 2));
  } finally {
    await sql.end({ timeout: 5 });
  }
})().catch((error) => {
  console.error('DB_CHECK_FAILED', error.code || error.message);
  process.exit(1);
});
