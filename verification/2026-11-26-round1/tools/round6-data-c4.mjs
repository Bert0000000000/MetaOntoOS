// C4 runtime probe: inspect run records / evidence for batch, row count, duration, error, source snapshot,
// and whether partial (incomplete) results are explicitly marked. Evidence only.
import {openSession, save} from './round6-data-lib.mjs';

const tag = Date.now();
const datasetId = 'd73f0ef9cd74eccddd4b386df2caedaa2c864a23dbde0700486eb8af96d7f87d';
const failedRunId = '9bdc225c-c8af-47d9-9bff-bcd71b70dff2';
const succeededRunId = '4b5f4774-a914-4255-be52-c2d00efa2f8b';
const out = {item: 'C4', datasetId, startedAt: new Date().toISOString(), steps: {}};

const {browser, call} = await openSession();
const fieldsOf = run => run ? Object.keys(run).sort() : [];
try {
  out.steps.runsAll = await call('data-api', 'GET', '/integration/runs?pageSize=50');
  out.steps.runsDataset = await call('data-api', 'GET', `/integration/runs?datasetId=${datasetId}&pageSize=20`);
  out.steps.runsCancelled = await call('data-api', 'GET', '/integration/runs?status=cancelled&pageSize=20');
  out.steps.failed = {run: await call('data-api', 'GET', `/integration/runs/${failedRunId}`), evidence: await call('data-api', 'GET', `/integration/runs/${failedRunId}/evidence`)};
  out.steps.succeeded = {run: await call('data-api', 'GET', `/integration/runs/${succeededRunId}`), evidence: await call('data-api', 'GET', `/integration/runs/${succeededRunId}/evidence`)};
  out.steps.dataset = await call('data-api', 'GET', `/integration/datasets/${datasetId}`);
  out.steps.rows = await call('data-api', 'GET', `/integration/datasets/${datasetId}/rows?page=1&pageSize=5`);
  out.steps.partitions = await call('data-api', 'GET', `/integration/datasets/${datasetId}/partitions?page=1&pageSize=20`);

  const failedRun = out.steps.failed.run.body?.run ?? out.steps.failed.run.body;
  const succeededRun = out.steps.succeeded.run.body?.run ?? out.steps.succeeded.run.body;
  const failedEvidence = out.steps.failed.evidence.body;
  const succeededEvidence = out.steps.succeeded.evidence.body;
  const duration = run => run?.startedAt && run?.finishedAt ? Date.parse(run.finishedAt) - Date.parse(run.startedAt) : null;
  out.analysis = {
    runFields: fieldsOf(failedRun),
    evidenceFields: Object.keys(failedEvidence ?? {}).sort(),
    checkpointFields: Object.keys(failedEvidence?.checkpoint ?? {}).sort(),
    batch: {requestId: failedRun?.requestId, runId: failedRun?.id, partitionKey: failedEvidence?.checkpoint?.partitionKey ?? null, attempt: failedRun?.attempt},
    rows: {failedRowCount: failedRun?.rowCount, succeededRowCount: succeededRun?.rowCount, complete: failedRun?.complete},
    duration: {failedMs: duration(failedRun), succeededMs: duration(succeededRun), explicitMsField: Object.hasOwn(failedRun ?? {}, 'durationMs') || Object.hasOwn(failedEvidence ?? {}, 'durationMs')},
    error: failedRun?.error ?? null,
    sourceSnapshot: {
      runSourceRevision: failedRun?.sourceRevision,
      runCredentialVersion: failedRun?.credentialVersion,
      evidenceKeys: Object.keys(failedEvidence ?? {}),
      hasSourceObject: Boolean(failedEvidence?.source),
      hasDatasetSnapshot: Boolean(failedEvidence?.dataset),
    },
    partialMarkers: {
      complete: failedRun?.complete,
      checkpointIndex: failedEvidence?.checkpoint?.index,
      checkpointPageCount: failedEvidence?.checkpoint?.pageCount,
      contractResult: failedEvidence?.checkpoint?.contractResult,
      explicitPartialFlag: Object.hasOwn(failedRun ?? {}, 'partial') || Object.hasOwn(failedEvidence ?? {}, 'partial'),
    },
    quality: failedEvidence?.quality,
    events: (failedEvidence?.events ?? []).map(event => ({eventType: event.eventType, occurredAt: event.occurredAt})),
  };
  out.steps.rowsSample = out.steps.rows.body;
} catch (error) {
  out.failure = String(error?.stack ?? error);
} finally {
  await browser.close();
  out.finishedAt = new Date().toISOString();
  console.log(save(`c4-${tag}.json`, out));
  console.log(JSON.stringify({item: out.item, runs: {all: out.steps.runsAll?.body?.items?.length, cancelled: out.steps.runsCancelled?.body?.items?.length}, fields: out.analysis?.runFields?.length, evidenceFields: out.analysis?.evidenceFields, batch: out.analysis?.batch, duration: out.analysis?.duration, error: out.analysis?.error, partial: out.analysis?.partialMarkers, rowsStatus: out.steps.rows?.status, failure: out.failure ?? null}));
}
