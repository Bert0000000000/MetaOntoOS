// C3 runtime probe: success history vs. new failure, cancel and idempotent rerun on the fixed instance.
// Evidence only. Does not modify backend-config.json or product code.
import {randomUUID} from 'node:crypto';
import {openSession, save, waitRun} from './round6-data-lib.mjs';

const tag = Date.now();
const datasetId = 'd73f0ef9cd74eccddd4b386df2caedaa2c864a23dbde0700486eb8af96d7f87d';
const out = {item: 'C3', datasetId, startedAt: new Date().toISOString(), steps: {}};

const {browser, call} = await openSession();
const detail = async () => {
  const response = await call('data-api', 'GET', `/integration/datasets/${datasetId}`);
  return {status: response.status, body: response.body};
};
const rowsOf = async () => {
  const response = await call('data-api', 'GET', `/integration/datasets/${datasetId}/rows?page=1&pageSize=5`);
  return {status: response.status, body: response.body};
};
const runList = async () => {
  const response = await call('data-api', 'GET', `/integration/runs?datasetId=${datasetId}&pageSize=20`);
  return {status: response.status, body: response.body};
};
const pick = (body, key) => body?.[key] ?? body?.dataset?.[key] ?? body?.run?.[key];
try {
  const before = await detail();
  out.steps.before = {dataset: before.body, rows: await rowsOf(), runs: await runList()};
  const baseline = before.body?.dataset ?? before.body;
  out.baseline = {currentRunId: baseline?.currentRunId, currentCount: baseline?.currentCount, revision: baseline?.revision, status: baseline?.status, rowsCount: out.steps.before.rows.body?.items?.length ?? out.steps.before.rows.body?.rows?.length ?? null};
  const runsBefore = out.steps.before.runs.body?.items ?? [];

  // 1. Start a sync then immediately try to cancel it (cancel semantics; failure can win the race).
  const requestA = randomUUID();
  const startA = await call('data-api', 'POST', `/integration/datasets/${datasetId}/runs`, {requestId: requestA, revision: baseline.revision, kind: 'sync'});
  const runA = startA.body?.run ?? startA.body;
  out.steps.startA = {status: startA.status, run: runA, error: startA.body?.error ?? null};
  const cancelA = await call('data-api', 'POST', `/integration/runs/${runA.id}/cancel`, {revision: runA.revision});
  out.steps.cancelA = {status: cancelA.status, body: cancelA.body};
  out.steps.finishA = await waitRun(call, runA.id);

  // 2. Start a clean failing sync and poll it to a terminal state.
  const requestB = randomUUID();
  const startB = await call('data-api', 'POST', `/integration/datasets/${datasetId}/runs`, {requestId: requestB, revision: baseline.revision, kind: 'sync'});
  const runB = startB.body?.run ?? startB.body;
  out.steps.startB = {status: startB.status, requestId: requestB, run: runB, error: startB.body?.error ?? null};
  out.steps.finishB = await waitRun(call, runB.id);
  out.steps.detailAfterFailure = await detail();
  out.steps.rowsAfterFailure = await rowsOf();
  out.steps.runsAfterFailure = await runList();

  // 3. Idempotent replay of the same start request (same requestId + revision + kind).
  const replayB = await call('data-api', 'POST', `/integration/datasets/${datasetId}/runs`, {requestId: requestB, revision: baseline.revision, kind: 'sync'});
  out.steps.replayB = {status: replayB.status, body: replayB.body, sameRunId: (replayB.body?.run?.id ?? replayB.body?.id) === runB.id};
  const runsAfterReplay = await runList();
  out.steps.runsAfterReplay = runsAfterReplay;
  out.steps.replayDidNotAddRun = (runsAfterReplay.body?.items?.length ?? 0) === (out.steps.runsAfterFailure.body?.items?.length ?? 0);

  // 4. A fresh retry requestId is a new attempt and fails the same way (no version replacement).
  const requestC = randomUUID();
  const startC = await call('data-api', 'POST', `/integration/datasets/${datasetId}/runs`, {requestId: requestC, revision: baseline.revision, kind: 'sync'});
  const runC = startC.body?.run ?? startC.body;
  out.steps.startC = {status: startC.status, requestId: requestC, run: runC, error: startC.body?.error ?? null};
  out.steps.finishC = await waitRun(call, runC.id);
  out.steps.detailAfterRetry = await detail();

  // 5. Resume path on a failed run (recoverability contract).
  const resumeB = await call('data-api', 'POST', `/integration/runs/${runB.id}/resume`, {revision: out.steps.finishB.body?.run?.revision ?? runB.revision});
  out.steps.resumeB = {status: resumeB.status, body: resumeB.body};

  // 6. Read the failure evidence payload (also feeds C4).
  const evidence = await call('data-api', 'GET', `/integration/runs/${runB.id}/evidence`);
  out.steps.evidenceB = {status: evidence.status, body: evidence.body};
  const succeededRun = runsBefore.find(run => run.status === 'succeeded');
  if (succeededRun) {
    const successEvidence = await call('data-api', 'GET', `/integration/runs/${succeededRun.id}/evidence`);
    out.steps.evidenceSucceeded = {runId: succeededRun.id, status: successEvidence.status, body: successEvidence.body};
  }

  // 7. Final invariant: the previously available version is untouched.
  const after = await detail();
  const final = after.body?.dataset ?? after.body;
  out.invariants = {
    datasetCurrentRunIdUnchanged: final?.currentRunId === out.baseline.currentRunId,
    datasetRevisionUnchanged: final?.revision === out.baseline.revision,
    currentCountUnchanged: final?.currentCount === out.baseline.currentCount,
    failedRunIsNew: runB.id !== out.baseline.currentRunId,
  };
  out.final = {currentRunId: final?.currentRunId, currentCount: final?.currentCount, revision: final?.revision, rows: await rowsOf()};
} catch (error) {
  out.failure = String(error?.stack ?? error);
} finally {
  await browser.close();
  out.finishedAt = new Date().toISOString();
  console.log(save(`c3-${tag}.json`, out));
  const runOf = response => response?.body?.run ?? response?.body ?? null;
  const terminal = response => { const run = runOf(response); return run ? {id: run.id, status: run.status, complete: run.complete, error: run.error, rowCount: run.rowCount, revision: run.revision} : null; };
  console.log(JSON.stringify({
    item: out.item,
    before: out.baseline,
    cancelA: out.steps.cancelA?.status,
    finishA: out.steps.finishA?.states?.slice(-1),
    finishB: terminal(out.steps.finishB),
    replayB: {status: out.steps.replayB?.status, sameRunId: out.steps.replayB?.sameRunId, noNewRun: out.steps.replayDidNotAddRun},
    finishC: terminal(out.steps.finishC),
    resumeB: {status: out.steps.resumeB?.status, code: out.steps.resumeB?.body?.error?.code ?? out.steps.resumeB?.body?.code},
    invariants: out.invariants,
    failure: out.failure ?? null,
  }));
}
