// Round5 #99: published object surface — partner@1.0 duplicate-identity 422 vs 1.1 rows.
import { login, makeCaller, save, slim } from './lib.mjs';

const out = { generatedAt: new Date().toISOString(), issue: '#99', steps: {}, asserts: {}, result: 'fail' };
const { cookie } = await login();
const call = makeCaller(cookie);
const query = (request) => call('/ontology-api/objects/query', { method: 'POST', body: { request } });
const step = (k, r, extra = {}) => { out.steps[k] = slim(r, extra); return out.steps[k]; };

const v10 = await query({ objectId: 'partner', mode: 'published', version: '1.0', pageSize: 5 });
const s10 = step('published.partner.1.0', v10);
const msg = String(v10.body?.message ?? '');
out.error = { status: v10.status, code: v10.body?.code ?? null, message: msg, hasRows: Array.isArray(v10.body?.rows) };
out.asserts.status422 = v10.status === 422;
out.asserts.codeIdentityDuplicate = v10.body?.code === 'STATE_IDENTITY_DUPLICATE';
out.asserts.namesObjectAndVersion = msg.includes('partner@1.0');
out.asserts.namesIdentitySemantics = /重复业务身份/u.test(msg);
out.asserts.namesRuleAndKeys = msg.includes('identity-partner') && msg.includes('partner-name');
out.asserts.saysVersionUnusable = msg.includes('不可用') && msg.includes('其他已发布版本');
out.asserts.saysImmutable = msg.includes('不可原地修改');
out.asserts.notGenericOldMessage = !/^不同规范行具有相同业务身份，拒绝状态操作。$/u.test(msg) && msg.length > 60;
out.asserts.noRowsLeaked = !Array.isArray(v10.body?.rows);

const v11 = await query({ objectId: 'partner', mode: 'published', version: '1.1', pageSize: 5 });
step('published.partner.1.1', v11, {
  modelVersion: v11.body?.modelVersion, totalRows: v11.body?.totalRows, matchingCount: v11.body?.matchingCount,
  rows: (v11.body?.rows ?? []).map(r => ({ recordId: r.recordId, name: r.values?.['partner-name'], status: r.values?.['partner-status'], quantity: r.values?.['partner-quantity'], source: r.provenance?.sourceId, stateRevision: r.state?.revision })),
});
out.asserts.v11Status200 = v11.status === 200;
out.asserts.v11Rows3 = v11.body?.totalRows === 3 && (v11.body?.rows ?? []).length === 3;
out.asserts.v11Matching3 = v11.body?.matchingCount === 3;
out.asserts.v11ModelVersion11 = v11.body?.modelVersion === '1.1';
out.asserts.v11Complete = v11.body?.complete === true;
out.distinctNames = [...new Set((v11.body?.rows ?? []).map(r => r.values?.['partner-name']))];

const vdef = await query({ objectId: 'partner', mode: 'published', pageSize: 5 });
step('published.partner.default', vdef, { modelVersion: vdef.body?.modelVersion, totalRows: vdef.body?.totalRows, matchingCount: vdef.body?.matchingCount });
out.asserts.defaultResolves11 = vdef.status === 200 && vdef.body?.modelVersion === '1.1' && vdef.body?.totalRows === 3;

out.result = Object.values(out.asserts).every(Boolean) ? 'pass' : 'fail';
save('probe-99-published.json', out);
console.log(JSON.stringify({ result: out.result, asserts: out.asserts, error: out.error, rows3: out.steps['published.partner.1.1']?.rows, distinct: out.distinctNames }, null, 1).slice(0, 2400));
