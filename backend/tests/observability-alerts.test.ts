import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {loadYaml} from './helpers/mini-yaml.ts';

interface AlertRule {
  alert: string;
  expr: string;
  for: string;
  labels: Record<string, string>;
  annotations: Record<string, string>;
}
interface AlertGroup {name: string; rules: AlertRule[]}

/** Base metric names exported by backend/src/observability/metrics.ts (histogram suffixes stripped). */
const METRICS = new Set([
  'metaontoos_process_uptime_seconds',
  'metaontoos_process_resident_memory_bytes',
  'metaontoos_nodejs_heap_used_bytes',
  'metaontoos_http_requests_in_flight',
  'metaontoos_http_requests_total',
  'metaontoos_http_request_duration_seconds',
  'metaontoos_health_last_success_timestamp_seconds',
  'metaontoos_data_runs_total',
  'metaontoos_data_run_duration_seconds',
  'metaontoos_data_rows_ingested_total',
  'metaontoos_data_schema_drift_total',
  'metaontoos_data_slo_breaches_total',
  'metaontoos_data_incremental_lag_seconds',
  'metaontoos_auth_failures_total',
  'metaontoos_metrics_series_dropped_total',
]);
const baseMetric = (name: string) => name.replace(/_(?:bucket|sum|count)$/, '');
const REQUIRED = [
  'MetaOntoOSApiDown', 'MetaOntoOSHealthStale', 'MetaOntoOSHigh5xxRate', 'MetaOntoOSHighLatencyP95',
  'MetaOntoOSDataSyncFailing', 'MetaOntoOSIncrementalLagHigh', 'MetaOntoOSSchemaDriftBlocking', 'MetaOntoOSDataSloBreach',
  'MetaOntoOSAuthFailureSpike', 'MetaOntoOSCredentialLikelyInvalid',
];

const rulesFile = new URL('../../ops/prometheus/metaontoos-alerts.yml', import.meta.url);
const scrapeFile = new URL('../../ops/prometheus/scrape.example.yml', import.meta.url);

test('alert rules parse and satisfy the required structure',async()=>{
  const text=await readFile(rulesFile,'utf8');
  const document=loadYaml(text) as {groups: AlertGroup[]};
  assert.ok(Array.isArray(document.groups)&&document.groups.length===3);
  assert.deepEqual(document.groups.map(group=>group.name).sort(),['metaontoos-auth','metaontoos-availability','metaontoos-data']);
  const names=new Set<string>();
  for(const group of document.groups){
    assert.ok(Array.isArray(group.rules)&&group.rules.length>0,`${group.name} has no rules`);
    for(const rule of group.rules){
      assert.match(rule.alert,/^MetaOntoOS[A-Za-z0-9]+$/,`invalid alert name ${rule.alert}`);
      assert.ok(!names.has(rule.alert),`duplicate alert ${rule.alert}`);
      names.add(rule.alert);
      assert.equal(typeof rule.expr,'string');
      assert.ok(rule.expr.trim().length>0,`${rule.alert} has an empty expr`);
      assert.equal((rule.expr.match(/\(/g)??[]).length,(rule.expr.match(/\)/g)??[]).length,`${rule.alert} has unbalanced parentheses`);
      assert.match(rule.for,/^\d+[smhd]$/,`${rule.alert} has an invalid for duration`);
      assert.ok(['critical','warning'].includes(rule.labels?.severity??''),`${rule.alert} has an invalid severity`);
      assert.ok((rule.annotations?.summary??'').length>0,`${rule.alert} is missing summary`);
      assert.ok((rule.annotations?.description??'').length>0,`${rule.alert} is missing description`);
      assert.match(rule.annotations?.runbook??'',/2026-11-02-observability-alerts\.md#[a-z0-9-]+$/,`${rule.alert} is missing a runbook anchor`);
      const metrics=[...rule.expr.matchAll(/metaontoos_[a-z0-9_]+/g)].map(match=>match[0]!);
      // `up` is Prometheus' own target metric and is allowed for the availability rule.
      assert.ok(metrics.length>0||/\bup\s*\{/.test(rule.expr),`${rule.alert} references no metric`);
      for(const metric of metrics)assert.ok(METRICS.has(baseMetric(metric)),`${rule.alert} references unknown metric ${metric}`);
    }
  }
  for(const alert of REQUIRED)assert.ok(names.has(alert),`missing required alert ${alert}`);
});

test('scrape example reads the bearer token from an owner-private file',async()=>{
  const text=await readFile(scrapeFile,'utf8');
  const document=loadYaml(text) as {scrape_configs: Array<{job_name: string; metrics_path: string; authorization: {type: string; credentials_file: string}; static_configs: Array<{targets: string[]}>}>};
  assert.ok(Array.isArray(document.scrape_configs)&&document.scrape_configs.length===1);
  const job=document.scrape_configs[0]!;
  assert.equal(job.job_name,'metaontoos-api');
  assert.equal(job.metrics_path,'/metrics');
  assert.equal(job.authorization.type,'Bearer');
  assert.match(job.authorization.credentials_file,/^\//);
  assert.deepEqual(job.static_configs[0]?.targets,['127.0.0.1:3104']);
  assert.ok(!/^\s*(?:bearer_token|credentials):/m.test(text),'scrape example must not inline a token');
  assert.ok(!/apiToken/.test(text),'scrape example must not name the secret config field');
});
