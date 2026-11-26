const fs = require('node:fs');
const path = require('node:path');
const postgres = require('../../../backend/node_modules/postgres');

const configPath = 'D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json';
const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
const outDir = path.join(__dirname, '..', 'acceptance', 'lock-contention');
fs.mkdirSync(outDir, { recursive: true });

const sql = postgres(config.databaseUrl, { max: 3, onnotice: () => {} });
const workspaceId = config.workspaceId;
const operatorId = config.operatorId;
const configure = (client) => client.unsafe(
  "select set_config('metaontoos.workspace_id',$1,false), set_config('metaontoos.operator_id',$2,false)",
  [workspaceId, operatorId],
);
const query = 'select state from metaontoos_shared.workspaces where id=$1';
const result = { workspaceId, operatorId, at: new Date().toISOString(), checks: {} };

(async () => {
  const holder = await sql.reserve();
  const first = await sql.reserve();
  try {
    await configure(holder);
    await configure(first);
    result.checks.visibleRows = (await first.unsafe(query, [workspaceId])).length;
    await holder.unsafe('begin');
    try {
      await holder`select state from metaontoos_shared.workspaces where id=${workspaceId} for no key update`;

      await first.unsafe("set statement_timeout = '2000ms'");
      const startedShare = Date.now();
      try {
        await first.unsafe(query + ' for share', [workspaceId]);
        result.checks.shareBlocked = false;
      } catch (error) {
        result.checks.shareBlocked = error?.code === '57014';
        result.checks.shareError = { code: error?.code, message: String(error?.message ?? error) };
      }
      result.checks.shareLatencyMs = Date.now() - startedShare;
    } finally {
      await holder.unsafe('rollback');
    }

    await holder.unsafe('begin');
    const second = await sql.reserve();
    try {
      await holder`select state from metaontoos_shared.workspaces where id=${workspaceId} for no key update`;
      await configure(second);
      await second.unsafe("set statement_timeout = '15000ms'");
      const startedKey = Date.now();
      const rows = await second.unsafe(query + ' for key share', [workspaceId]);
      result.checks.keyShareSucceeded = rows.length === 1;
      result.checks.keyShareLatencyMs = Date.now() - startedKey;
    } finally {
      second.release();
      await holder.unsafe('rollback');
    }
  } finally {
    holder.release();
    first.release();
    await sql.end();
  }
  result.verdict = result.checks.visibleRows === 1
    && result.checks.shareBlocked === true
    && result.checks.keyShareSucceeded === true
    && result.checks.keyShareLatencyMs < 1000;
  fs.writeFileSync(path.join(outDir, 'result.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.verdict ? 0 : 1;
})().catch(async (error) => {
  await sql.end().catch(() => {});
  console.error(error);
  process.exitCode = 1;
});
