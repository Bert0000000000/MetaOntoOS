/**
 * Minimal Prometheus exposition for the API process.
 *
 * The registry is intentionally bounded: route templates (not raw URLs) are the label, and once the
 * series table is full new combinations are counted as dropped instead of growing without limit. No
 * request body, identity or credential ever enters a label.
 */
const startedAt = Date.now();
const series = new Map<string, {method: string; route: string; status: string; count: number; durationMs: number}>();
let dropped = 0;
const MAX_SERIES = 200;
const escape = (value: string) => value.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('\n', '\\n');
export function recordRequest(method: string, route: string, status: number, durationMs: number): void {
  const key = `${method}\u0000${route}\u0000${status}`;
  const item = series.get(key);
  if (item) { item.count++; item.durationMs += durationMs; return; }
  if (series.size >= MAX_SERIES) { dropped++; return; }
  series.set(key, {method, route, status: String(status), count: 1, durationMs});
}
export function renderMetrics(now = Date.now()): string {
  const memory = process.memoryUsage();
  const lines = [
    '# HELP metaontoos_process_uptime_seconds Seconds since this API process started.',
    '# TYPE metaontoos_process_uptime_seconds gauge',
    `metaontoos_process_uptime_seconds ${((now - startedAt) / 1000).toFixed(3)}`,
    '# HELP metaontoos_process_resident_memory_bytes Resident memory of the API process.',
    '# TYPE metaontoos_process_resident_memory_bytes gauge',
    `metaontoos_process_resident_memory_bytes ${memory.rss}`,
    '# HELP metaontoos_nodejs_heap_used_bytes Used V8 heap.',
    '# TYPE metaontoos_nodejs_heap_used_bytes gauge',
    `metaontoos_nodejs_heap_used_bytes ${memory.heapUsed}`,
    '# HELP metaontoos_http_requests_total HTTP requests by method, route template and status.',
    '# TYPE metaontoos_http_requests_total counter',
  ];
  for (const item of series.values()) {
    const labels = `method="${escape(item.method)}",route="${escape(item.route)}",status="${escape(item.status)}"`;
    lines.push(`metaontoos_http_requests_total{${labels}} ${item.count}`);
  }
  lines.push('# HELP metaontoos_http_request_duration_seconds HTTP request duration by method and route template.');
  lines.push('# TYPE metaontoos_http_request_duration_seconds summary');
  for (const item of series.values()) {
    const labels = `method="${escape(item.method)}",route="${escape(item.route)}",status="${escape(item.status)}"`;
    lines.push(`metaontoos_http_request_duration_seconds_sum{${labels}} ${(item.durationMs / 1000).toFixed(6)}`);
    lines.push(`metaontoos_http_request_duration_seconds_count{${labels}} ${item.count}`);
  }
  lines.push('# HELP metaontoos_metrics_series_dropped_total Route/status combinations not exported after the series cap.');
  lines.push('# TYPE metaontoos_metrics_series_dropped_total counter');
  lines.push(`metaontoos_metrics_series_dropped_total ${dropped}`);
  return lines.join('\n') + '\n';
}
export function resetMetricsForTest(): void { series.clear(); dropped = 0; }
