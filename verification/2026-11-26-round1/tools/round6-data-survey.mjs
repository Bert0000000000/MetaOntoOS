// Round6 survey: read-only inventory of the running data plane used to plan C1/C2/C3/C4/C10/F6 probes.
import {openSession, save} from './round6-data-lib.mjs';

const {browser, call} = await openSession();
const out = {probedAt: new Date().toISOString()};
try {
  out.sources = await call('data-api', 'GET', '/integration/sources');
  out.datasets = await call('data-api', 'GET', '/integration/datasets');
  out.runs = await call('data-api', 'GET', '/integration/runs?page=1&pageSize=10');
  out.connectors = await call('data-api', 'GET', '/integration/connectors');
  out.mappingContext = await call('semantic-data-api', 'GET', '/mapping/context');
  out.mappingRuns = await call('semantic-data-api', 'GET', '/mapping/runs?page=1&pageSize=10');
  out.assets = await call('data-api', 'GET', '/assets?page=1&pageSize=10');
  out.schedules = await call('data-api', 'GET', '/integration/schedules');
} finally {
  save('00-survey.json', out);
  await browser.close();
}
const summary = {
  sources: out.sources.status === 200 ? out.sources.body.items?.map(s => ({id: s.id, name: s.name, status: s.status, kind: s.kind, revision: s.revision})) : out.sources,
  datasets: out.datasets.status === 200 ? out.datasets.body.items?.map(d => ({id: d.id, name: d.name, mode: d.mode, status: d.status, rows: d.rowCount, revision: d.revision})) : out.datasets,
  runs: out.runs.status === 200 ? out.runs.body.items?.map(r => ({id: r.id, status: r.status, kind: r.kind, rowCount: r.rowCount, startedAt: r.startedAt})) : out.runs,
  mappingContext: out.mappingContext.status === 200 ? {sources: out.mappingContext.body.sources?.length, targets: out.mappingContext.body.targets?.map(t => ({model: t.model?.modelId, version: t.model?.version, types: t.objectTypes?.length}))} : out.mappingContext,
  mappingRuns: out.mappingRuns.status === 200 ? out.mappingRuns.body.items?.map(r => ({id: r.id, status: r.status, revision: r.revision, typeId: r.typeId})) : out.mappingRuns,
  assets: out.assets.status === 200 ? out.assets.body.items?.length : out.assets,
  schedules: out.schedules.status === 200 ? out.schedules.body.items?.length : out.schedules,
  connectors: out.connectors.status === 200 ? out.connectors.body : undefined,
};
console.log(JSON.stringify(summary, null, 2));
