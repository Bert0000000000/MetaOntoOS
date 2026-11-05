import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  connectorMetricLabel,
  finishRequest,
  recordAuthFailure,
  recordDataRun,
  recordHealthSuccess,
  recordRequest,
  recordSchemaDrift,
  recordSloBreach,
  renderMetrics,
  resetMetricsForTest,
  startRequest,
  HTTP_DURATION_BUCKETS,
} from '../src/observability/metrics.ts';

const SAMPLE = /^[A-Za-z_:][A-Za-z0-9_:]*(?:\{[^\n]*\})? -?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const body = (text: string) => text.split('\n').filter(line => line && !line.startsWith('#'));

function sample(text: string, nameAndLabels: string): number {
  const line = body(text).find(item => item.startsWith(nameAndLabels + ' '));
  assert.ok(line, `missing sample ${nameAndLabels}`);
  return Number(line.slice(nameAndLabels.length + 1));
}

function typeCount(text: string, name: string): number {
  return text.split('\n').filter(line => line === `# TYPE ${name} histogram`).length;
}

test('metrics text is parseable and HTTP durations are cumulative histograms',()=>{
  resetMetricsForTest();
  for(const milliseconds of [12,120,1200,11000])recordRequest('GET','/api/data/semantic/objects',200,milliseconds);
  const text=renderMetrics();
  assert.match(text,/metaontoos_http_requests_total\{method="GET",route="\/api\/data\/semantic\/objects",status="200"\} 4/);
  for(const line of body(text))assert.match(line,SAMPLE,`unparseable exposition line: ${line}`);
  const labels='method="GET",route="/api/data/semantic/objects",status="200"';
  const expected=[1,1,2,2,2,3,3,3];
  HTTP_DURATION_BUCKETS.forEach((bound,index)=>{
    assert.equal(sample(text,`metaontoos_http_request_duration_seconds_bucket{${labels},le="${bound}"}`),expected[index]);
  });
  assert.equal(sample(text,`metaontoos_http_request_duration_seconds_bucket{${labels},le="+Inf"}`),4);
  assert.equal(sample(text,`metaontoos_http_request_duration_seconds_sum{${labels}}`),12.332);
  assert.equal(sample(text,`metaontoos_http_request_duration_seconds_count{${labels}}`),4);
});

test('repeated scrapes do not duplicate metric registration',()=>{
  resetMetricsForTest();
  recordRequest('GET','/api/ontology/model',200,1);
  recordRequest('GET','/api/data/operations',200,1);
  renderMetrics();
  const second=renderMetrics();
  assert.equal(typeCount(second,'metaontoos_http_request_duration_seconds'),1);
  assert.equal(typeCount(second,'metaontoos_data_run_duration_seconds'),1);
  assert.equal(typeCount(second,'metaontoos_data_incremental_lag_seconds'),1);
  assert.equal(body(second).filter(line=>line.startsWith('metaontoos_http_requests_total{')).length,2);
});

test('route labels normalize identifiers and never carry query strings',()=>{
  resetMetricsForTest();
  recordRequest('GET','/api/ontology/drafts/12345?access_token=super-secret',200,1);
  recordRequest('GET','/api/ontology/drafts/00000000-0000-4000-8000-000000000000',200,1);
  recordRequest('GET','/api/ontology/drafts/0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',200,1);
  recordRequest('GET','/api/ontology/drafts/:id',200,1);
  recordRequest('GET','/api/data/operations',200,1);
  recordRequest('GET','not-a-path?token=secret',200,1);
  recordRequest('GET','/'+'x'.repeat(300),200,1);
  const text=renderMetrics();
  assert.match(text,/route="\/api\/ontology\/drafts\/:id"/);
  assert.match(text,/route="\/api\/ontology\/drafts\/:id",status="200"\} 4/);
  assert.match(text,/route="\/api\/data\/operations"/);
  assert.match(text,/route="unmatched",status="200"\} 2/);
  for(const leaked of ['super-secret','secret','12345','00000000-0000-4000-8000-000000000000','0123456789abcdef'])assert.ok(!text.includes(leaked),`metric text leaked ${leaked}`);
  assert.equal(connectorMetricLabel('postgresql'),'postgres');
  assert.equal(connectorMetricLabel('http-json'),'http');
  assert.equal(connectorMetricLabel('file'),'file');
  assert.equal(connectorMetricLabel('mysql'),null);
});

test('unknown methods and statuses stay in a closed label set',()=>{
  resetMetricsForTest();
  recordRequest('trace','/api/x',200,1);
  recordRequest('GET','/api/x',42,1);
  const text=renderMetrics();
  assert.match(text,/metaontoos_http_requests_total\{method="OTHER",route="\/api\/x",status="200"\} 1/);
  assert.match(text,/metaontoos_http_requests_total\{method="GET",route="\/api\/x",status="unknown"\} 1/);
  assert.ok(!text.includes('method="trace"'));
});

test('concurrent recordings do not lose increments',async()=>{
  resetMetricsForTest();
  await Promise.all(Array.from({length:500},async()=>{await Promise.resolve();recordRequest('GET','/api/concurrent',200,1);}));
  const text=renderMetrics();
  assert.equal(sample(text,'metaontoos_http_requests_total{method="GET",route="/api/concurrent",status="200"}'),500);
  assert.equal(sample(text,'metaontoos_http_request_duration_seconds_count{method="GET",route="/api/concurrent",status="200"}'),500);
});

test('in-flight gauge and readiness timestamp are exported',()=>{
  resetMetricsForTest();
  startRequest();startRequest();startRequest();finishRequest();
  recordHealthSuccess(1_700_000_000_000);
  const text=renderMetrics(1_700_000_005_000);
  assert.equal(sample(text,'metaontoos_http_requests_in_flight'),2);
  assert.equal(sample(text,'metaontoos_health_last_success_timestamp_seconds'),1_700_000_000);
  finishRequest();finishRequest();finishRequest();
  assert.equal(sample(renderMetrics(),'metaontoos_http_requests_in_flight'),0);
});

test('data run metrics use only bounded connector and terminal status labels',()=>{
  resetMetricsForTest();
  recordDataRun({connector:'postgres',status:'succeeded',durationMs:1500,rowsIngested:10,incrementalLagSeconds:3599});
  recordDataRun({connector:'http',status:'failed',durationMs:2500,rowsIngested:99});
  recordDataRun({connector:'file',status:'cancelled',durationMs:500});
  recordDataRun({connector:'mysql',status:'failed',durationMs:1});
  recordDataRun({connector:'http',status:'pending',durationMs:1});
  const text=renderMetrics();
  // Three connectors produce three histogram series but only one HELP/TYPE pair.
  const types=text.split('\n').filter(line=>line.startsWith('# TYPE '));
  const helps=text.split('\n').filter(line=>line.startsWith('# HELP '));
  assert.equal(new Set(types).size,types.length,'TYPE declarations must be unique per metric');
  assert.equal(new Set(helps).size,helps.length,'HELP declarations must be unique per metric');
  assert.equal(typeCount(text,'metaontoos_data_run_duration_seconds'),1);
  assert.equal(body(text).filter(line=>line.startsWith('metaontoos_data_run_duration_seconds_bucket{')).length,3*(/* 7 finite buckets */7+1));
  assert.equal(sample(text,'metaontoos_data_runs_total{connector="postgres",status="succeeded"}'),1);
  assert.equal(sample(text,'metaontoos_data_runs_total{connector="http",status="failed"}'),1);
  assert.equal(sample(text,'metaontoos_data_runs_total{connector="file",status="cancelled"}'),1);
  assert.equal(sample(text,'metaontoos_data_rows_ingested_total{connector="postgres"}'),10);
  assert.ok(!text.includes('metaontoos_data_rows_ingested_total{connector="http"}'),'failed runs must not count rows');
  assert.equal(sample(text,'metaontoos_data_run_duration_seconds_bucket{connector="postgres",le="1"}'),0);
  assert.equal(sample(text,'metaontoos_data_run_duration_seconds_bucket{connector="postgres",le="5"}'),1);
  assert.equal(sample(text,'metaontoos_data_run_duration_seconds_sum{connector="postgres"}'),1.5);
  assert.equal(sample(text,'metaontoos_data_run_duration_seconds_count{connector="postgres"}'),1);
  assert.equal(sample(text,'metaontoos_data_incremental_lag_seconds_bucket{le="3600"}'),1);
  assert.equal(sample(text,'metaontoos_data_incremental_lag_seconds_sum'),3599);
  assert.equal(sample(text,'metaontoos_data_incremental_lag_seconds_count'),1);
  assert.ok(!text.includes('mysql'));
  assert.ok(!text.includes('status="pending"'));
});

test('SLO breach counters use only the four closed metric kinds',()=>{
  resetMetricsForTest();
  recordSloBreach('freshness');recordSloBreach('volume');recordSloBreach('volume');recordSloBreach('bogus');recordSloBreach('schema');
  const text=renderMetrics();
  assert.equal(sample(text,'metaontoos_data_slo_breaches_total{kind="freshness"}'),1);
  assert.equal(sample(text,'metaontoos_data_slo_breaches_total{kind="volume"}'),2);
  assert.equal(sample(text,'metaontoos_data_slo_breaches_total{kind="schema"}'),1);
  assert.ok(!text.includes('bogus'));
  assert.ok(!text.includes('kind="quality"'),'only evaluated fail entries are exported');
  assert.equal(body(text).filter(line=>line.startsWith('metaontoos_data_slo_breaches_total{')).length,3);
});

test('drift and authentication labels are closed enums',()=>{
  resetMetricsForTest();
  recordSchemaDrift(true);recordSchemaDrift(true);recordSchemaDrift(false);
  recordAuthFailure('expired');recordAuthFailure('unauthenticated');recordAuthFailure('forbidden');recordAuthFailure('bogus');
  const text=renderMetrics();
  assert.equal(sample(text,'metaontoos_data_schema_drift_total{blocking="true"}'),2);
  assert.equal(sample(text,'metaontoos_data_schema_drift_total{blocking="false"}'),1);
  assert.equal(sample(text,'metaontoos_auth_failures_total{reason="expired"}'),1);
  assert.equal(sample(text,'metaontoos_auth_failures_total{reason="unauthenticated"}'),1);
  assert.equal(sample(text,'metaontoos_auth_failures_total{reason="forbidden"}'),1);
  assert.ok(!text.includes('bogus'));
  assert.equal(body(text).filter(line=>line.startsWith('metaontoos_auth_failures_total{')).length,3);
});

test('labels are escaped and the series table is capped',()=>{
  resetMetricsForTest();
  recordRequest('GET','/odd"route\\next',200,1);
  assert.match(renderMetrics(),/route="\/odd\\"route\\\\next"/);
  // Numeric segments are normalized to `:id`, so the cap needs distinct non-identifier templates.
  for(let index=0;index<500;index++)recordRequest('GET','/route/r'+index,200,1);
  const text=renderMetrics();
  assert.match(text,/metaontoos_metrics_series_dropped_total [1-9][0-9]*/);
  const series=body(text).filter(line=>line.startsWith('metaontoos_http_requests_total{')).length;
  assert.ok(series<=200,`expected at most 200 series, saw ${series}`);
});
