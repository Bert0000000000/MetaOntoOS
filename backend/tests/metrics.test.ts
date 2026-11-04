import {test} from 'node:test';
import assert from 'node:assert/strict';
import {recordRequest,renderMetrics,resetMetricsForTest} from '../src/observability/metrics.ts';

test('metrics expose bounded request series in Prometheus text format',()=>{
  resetMetricsForTest();
  recordRequest('GET','/api/data/semantic/objects',200,12.5);
  recordRequest('GET','/api/data/semantic/objects',200,7.5);
  recordRequest('POST','/api/ontology/kernel/commands',422,3);
  const text=renderMetrics();
  assert.match(text,/metaontoos_http_requests_total\{method="GET",route="\/api\/data\/semantic\/objects",status="200"\} 2/);
  assert.match(text,/metaontoos_http_request_duration_seconds_sum\{method="GET",route="\/api\/data\/semantic\/objects",status="200"\} 0\.020000/);
  assert.match(text,/metaontoos_http_request_duration_seconds_count\{method="POST",route="\/api\/ontology\/kernel\/commands",status="422"\} 1/);
  assert.match(text,/metaontoos_process_uptime_seconds [0-9.]+/);
  assert.match(text,/metaontoos_metrics_series_dropped_total 0/);
});

test('labels are escaped and the series table is capped',()=>{
  resetMetricsForTest();
  recordRequest('GET','/odd"route\\next',200,1);
  assert.match(renderMetrics(),/route="\/odd\\"route\\\\next"/);
  // Numeric segments are normalized to `:id`, so the cap needs distinct non-identifier templates.
  for(let index=0;index<500;index++)recordRequest('GET','/route/r'+index,200,1);
  const text=renderMetrics();
  assert.match(text,/metaontoos_metrics_series_dropped_total [1-9][0-9]*/);
  const series=text.split('\n').filter(line=>line.startsWith('metaontoos_http_requests_total{')).length;
  assert.ok(series<=200,`expected at most 200 series, saw ${series}`);
});
