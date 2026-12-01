#!/usr/bin/env node
/** Neo4j HTTP 事务客户端：只用于 demo-only 维护脚本，不进入业务代码。 */

export async function neo4jClient({ origin, username, password, database = 'neo4j', timeoutMs = 30000 }) {
  const authorization = `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;
  const url = `${origin.replace(/\/$/, '')}/db/${encodeURIComponent(database)}/tx/commit`;

  async function run(statements) {
    let response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { authorization, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ statements }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      throw new Error(`Neo4j 网络失败：${error?.message ?? error}`);
    }
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload) throw new Error(`Neo4j HTTP ${response.status}`);
    if (Array.isArray(payload.errors) && payload.errors.length) {
      throw new Error(`Neo4j 拒绝：${payload.errors.map((item) => `${item.code}: ${item.message}`).join('; ')}`);
    }
    return payload.results.map((result) => ({
      columns: result.columns,
      rows: result.data.map((item) => item.row),
    }));
  }

  async function query(statement, parameters = {}) {
    const [result] = await run([{ statement, parameters }]);
    return result;
  }

  return { run, query };
}
