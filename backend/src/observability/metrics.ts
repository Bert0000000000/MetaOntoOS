/**
 * Bounded Prometheus exposition for the API process.
 *
 * Everything exported here is deliberately closed-set: route templates (never raw URLs or query
 * strings), a small connector/status/auth-reason enum, and no request body, identity, token or
 * free text. HTTP and data-run duration are histograms so alert rules can use quantiles. The HTTP
 * series table stays capped: once full, new combinations are counted as dropped instead of growing
 * without limit.
 */
const startedAt = Date.now();
const MAX_SERIES = 200;
const MAX_ROUTE_LENGTH = 200;

/** Le boundaries in seconds (the `+Inf` bucket is implicit). */
export const HTTP_DURATION_BUCKETS = [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10] as const;
export const DATA_RUN_DURATION_BUCKETS = [1, 5, 10, 30, 60, 120, 300] as const;
export const INCREMENTAL_LAG_BUCKETS = [60, 300, 900, 3600, 21600, 86400, 604800] as const;

export type MetricConnector = 'http' | 'postgres' | 'file';
export type DataRunMetricStatus = 'succeeded' | 'failed' | 'cancelled' | 'interrupted';
export type AuthFailureReason = 'unauthenticated' | 'forbidden' | 'expired';
export type SloBreachKind = 'freshness' | 'volume' | 'schema' | 'quality';

const CONNECTORS: ReadonlySet<string> = new Set<MetricConnector>(['http', 'postgres', 'file']);
const RUN_STATUSES: ReadonlySet<string> = new Set<DataRunMetricStatus>(['succeeded', 'failed', 'cancelled', 'interrupted']);
const AUTH_REASONS: ReadonlySet<string> = new Set<AuthFailureReason>(['unauthenticated', 'forbidden', 'expired']);
const SLO_BREACH_KINDS: ReadonlySet<string> = new Set<SloBreachKind>(['freshness', 'volume', 'schema', 'quality']);
const METHODS: ReadonlySet<string> = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);

interface Histogram {counts: number[]; sum: number; count: number}
interface HttpSeries {method: string; route: string; status: string; count: number; durationMs: number; buckets: number[]}

const newHistogram = (bounds: readonly number[]): Histogram => ({counts: bounds.map(() => 0), sum: 0, count: 0});

const series = new Map<string, HttpSeries>();
let dropped = 0;
let inFlight = 0;
let healthLastSuccess = startedAt;

const dataRuns = new Map<string, number>();
const dataRunDurations = new Map<string, Histogram>();
const rowsIngested = new Map<string, number>();
const schemaDrift = new Map<string, number>();
const incrementalLag = newHistogram(INCREMENTAL_LAG_BUCKETS);
const authFailures = new Map<string, number>();
const sloBreaches = new Map<string, number>();

const escape = (value: string) => value.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('\n', '\\n');
const finiteNonNegative = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;

/** Non-cumulative per-bucket counts; the renderer accumulates and appends the implicit +Inf bucket. */
function observeBuckets(counts: number[], bounds: readonly number[], value: number): void {
  for (let index = 0; index < bounds.length; index++) {
    if (value <= bounds[index]!) { counts[index] = (counts[index] ?? 0) + 1; return; }
  }
}

function observe(target: Histogram, bounds: readonly number[], value: number): void {
  target.count++;
  target.sum += value;
  observeBuckets(target.counts, bounds, value);
}

function increment(map: Map<string, number>, key: string): void { map.set(key, (map.get(key) ?? 0) + 1); }

function histogramFor(map: Map<string, Histogram>, key: string, bounds: readonly number[]): Histogram {
  const existing = map.get(key);
  if (existing) return existing;
  const created = newHistogram(bounds);
  map.set(key, created);
  return created;
}

/** Fastify route templates keep `:param`; concrete identifiers are collapsed so labels stay bounded. */
export function normalizeRoute(route: unknown): string {
  if (typeof route !== 'string' || !route.startsWith('/')) return 'unmatched';
  const path = route.split('?')[0]!.split('#')[0]!;
  if (!path || path.length > MAX_ROUTE_LENGTH || /[\u0000-\u001f\u007f]/.test(path)) return 'unmatched';
  return path.split('/').map(segment =>
    /^[0-9a-f]{32,}$/i.test(segment)
    || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(segment)
    || /^\d+$/.test(segment)
      ? ':id'
      : segment,
  ).join('/');
}

/** Map a persisted connector type onto the closed metric label set. */
export function connectorMetricLabel(type: string): MetricConnector | null {
  if (type === 'postgresql') return 'postgres';
  if (type === 'http-json' || type === 'http') return 'http';
  if (type === 'file') return 'file';
  return null;
}

/** Compatible with the original four-argument call sites; route normalization happens here. */
export function recordRequest(method: string, route: string, status: number, durationMs: number): void {
  const normalizedMethod = METHODS.has(method.toUpperCase()) ? method.toUpperCase() : 'OTHER';
  const normalizedRoute = normalizeRoute(route);
  const normalizedStatus = Number.isInteger(status) && status >= 100 && status <= 599 ? String(status) : 'unknown';
  const safeDuration = finiteNonNegative(durationMs) ? durationMs : 0;
  const key = `${normalizedMethod}\u0000${normalizedRoute}\u0000${normalizedStatus}`;
  const item = series.get(key);
  if (item) {
    item.count++;
    item.durationMs += safeDuration;
    observeBuckets(item.buckets, HTTP_DURATION_BUCKETS, safeDuration / 1000);
    return;
  }
  if (series.size >= MAX_SERIES) { dropped++; return; }
  const buckets = HTTP_DURATION_BUCKETS.map(() => 0);
  observeBuckets(buckets, HTTP_DURATION_BUCKETS, safeDuration / 1000);
  series.set(key, {method: normalizedMethod, route: normalizedRoute, status: normalizedStatus, count: 1, durationMs: safeDuration, buckets});
}

export function startRequest(): void { inFlight++; }
export function finishRequest(): void { if (inFlight > 0) inFlight--; }

export interface DataRunObservation {
  connector: string;
  status: string;
  durationMs: number;
  /** Committed rows for a successful run; omitted or zero for a failed/cancelled run. */
  rowsIngested?: number;
  /** Only set for a successful incremental run whose watermark is a parseable date. */
  incrementalLagSeconds?: number | null;
}

export function recordDataRun(observation: DataRunObservation): void {
  const connector = CONNECTORS.has(observation.connector) ? observation.connector : null;
  if (!connector || !RUN_STATUSES.has(observation.status)) return;
  increment(dataRuns, `${connector}\u0000${observation.status}`);
  observe(histogramFor(dataRunDurations, connector, DATA_RUN_DURATION_BUCKETS), DATA_RUN_DURATION_BUCKETS, (finiteNonNegative(observation.durationMs) ? observation.durationMs : 0) / 1000);
  if (observation.status === 'succeeded' && finiteNonNegative(observation.rowsIngested) && observation.rowsIngested > 0) {
    rowsIngested.set(connector, (rowsIngested.get(connector) ?? 0) + Math.trunc(observation.rowsIngested));
  }
  if (observation.status === 'succeeded' && finiteNonNegative(observation.incrementalLagSeconds)) {
    observe(incrementalLag, INCREMENTAL_LAG_BUCKETS, observation.incrementalLagSeconds);
  }
}

export function recordSchemaDrift(blocking: boolean): void { increment(schemaDrift, blocking ? 'true' : 'false'); }
export function recordAuthFailure(reason: string): void { if (AUTH_REASONS.has(reason)) increment(authFailures, reason); }
/** Count one breached SLO metric per evaluation; unknown checks and passes are never counted. */
export function recordSloBreach(kind: string): void { if (SLO_BREACH_KINDS.has(kind)) increment(sloBreaches, kind); }
export function recordHealthSuccess(now = Date.now()): void { healthLastSuccess = now; }

function renderHistogramSamples(
  lines: string[],
  name: string,
  bounds: readonly number[],
  labels: string,
  target: Histogram,
): void {
  const suffix = labels ? labels + ',' : '';
  let cumulative = 0;
  for (let index = 0; index < bounds.length; index++) {
    cumulative += target.counts[index] ?? 0;
    lines.push(`${name}_bucket{${suffix}le="${bounds[index]}"} ${cumulative}`);
  }
  lines.push(`${name}_bucket{${suffix}le="+Inf"} ${target.count}`);
  // The exposition grammar requires at least one label inside braces; omit them entirely.
  lines.push(labels ? `${name}_sum{${labels}} ${target.sum.toFixed(6)}` : `${name}_sum ${target.sum.toFixed(6)}`);
  lines.push(labels ? `${name}_count{${labels}} ${target.count}` : `${name}_count ${target.count}`);
}

/** HELP/TYPE belong to the metric family, so multi-series callers emit them once and loop samples. */
function renderHistogram(
  lines: string[],
  name: string,
  help: string,
  bounds: readonly number[],
  labels: string,
  target: Histogram,
): void {
  lines.push(`# HELP ${name} ${help}`);
  lines.push(`# TYPE ${name} histogram`);
  renderHistogramSamples(lines, name, bounds, labels, target);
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
    '# HELP metaontoos_http_requests_in_flight HTTP requests currently being served.',
    '# TYPE metaontoos_http_requests_in_flight gauge',
    `metaontoos_http_requests_in_flight ${inFlight}`,
    '# HELP metaontoos_http_requests_total HTTP requests by method, route template and status.',
    '# TYPE metaontoos_http_requests_total counter',
  ];
  for (const item of series.values()) {
    const labels = `method="${escape(item.method)}",route="${escape(item.route)}",status="${escape(item.status)}"`;
    lines.push(`metaontoos_http_requests_total{${labels}} ${item.count}`);
  }
  lines.push('# HELP metaontoos_http_request_duration_seconds HTTP request duration by method, route template and status.');
  lines.push('# TYPE metaontoos_http_request_duration_seconds histogram');
  for (const item of series.values()) {
    const labels = `method="${escape(item.method)}",route="${escape(item.route)}",status="${escape(item.status)}"`;
    let cumulative = 0;
    for (let index = 0; index < HTTP_DURATION_BUCKETS.length; index++) {
      cumulative += item.buckets[index] ?? 0;
      lines.push(`metaontoos_http_request_duration_seconds_bucket{${labels},le="${HTTP_DURATION_BUCKETS[index]}"} ${cumulative}`);
    }
    lines.push(`metaontoos_http_request_duration_seconds_bucket{${labels},le="+Inf"} ${item.count}`);
    lines.push(`metaontoos_http_request_duration_seconds_sum{${labels}} ${(item.durationMs / 1000).toFixed(6)}`);
    lines.push(`metaontoos_http_request_duration_seconds_count{${labels}} ${item.count}`);
  }
  lines.push('# HELP metaontoos_health_last_success_timestamp_seconds Unix time of the last successful readiness check (process start until the first check).');
  lines.push('# TYPE metaontoos_health_last_success_timestamp_seconds gauge');
  lines.push(`metaontoos_health_last_success_timestamp_seconds ${(healthLastSuccess / 1000).toFixed(3)}`);
  lines.push('# HELP metaontoos_data_runs_total Data integration runs by connector and terminal status.');
  lines.push('# TYPE metaontoos_data_runs_total counter');
  for (const [key, count] of dataRuns) {
    const [connector, status] = key.split('\u0000');
    lines.push(`metaontoos_data_runs_total{connector="${escape(connector!)}",status="${escape(status!)}"} ${count}`);
  }
  lines.push('# HELP metaontoos_data_run_duration_seconds Data integration run wall time by connector.');
  lines.push('# TYPE metaontoos_data_run_duration_seconds histogram');
  for (const [connector, value] of dataRunDurations) {
    renderHistogramSamples(lines, 'metaontoos_data_run_duration_seconds', DATA_RUN_DURATION_BUCKETS, `connector="${escape(connector)}"`, value);
  }
  lines.push('# HELP metaontoos_data_rows_ingested_total Newly committed data rows by connector.');
  lines.push('# TYPE metaontoos_data_rows_ingested_total counter');
  for (const [connector, count] of rowsIngested) lines.push(`metaontoos_data_rows_ingested_total{connector="${escape(connector)}"} ${count}`);
  lines.push('# HELP metaontoos_data_schema_drift_total Source structure drift reports by whether they blocked the run.');
  lines.push('# TYPE metaontoos_data_schema_drift_total counter');
  for (const [blocking, count] of schemaDrift) lines.push(`metaontoos_data_schema_drift_total{blocking="${blocking}"} ${count}`);
  lines.push('# HELP metaontoos_data_slo_breaches_total Asset-level SLO evaluations that breached a configured threshold, by metric kind.');
  lines.push('# TYPE metaontoos_data_slo_breaches_total counter');
  for (const [kind, count] of sloBreaches) lines.push(`metaontoos_data_slo_breaches_total{kind="${escape(kind)}"} ${count}`);
  renderHistogram(lines, 'metaontoos_data_incremental_lag_seconds', 'Seconds between the committed checkpoint watermark and the successful run completion.', INCREMENTAL_LAG_BUCKETS, '', incrementalLag);
  lines.push('# HELP metaontoos_auth_failures_total Authentication and authorization failures by bounded reason.');
  lines.push('# TYPE metaontoos_auth_failures_total counter');
  for (const [reason, count] of authFailures) lines.push(`metaontoos_auth_failures_total{reason="${escape(reason)}"} ${count}`);
  lines.push('# HELP metaontoos_metrics_series_dropped_total Route/status combinations not exported after the series cap.');
  lines.push('# TYPE metaontoos_metrics_series_dropped_total counter');
  lines.push(`metaontoos_metrics_series_dropped_total ${dropped}`);
  return lines.join('\n') + '\n';
}

export function resetMetricsForTest(): void {
  series.clear();
  dropped = 0;
  inFlight = 0;
  healthLastSuccess = Date.now();
  dataRuns.clear();
  dataRunDurations.clear();
  rowsIngested.clear();
  schemaDrift.clear();
  incrementalLag.counts = INCREMENTAL_LAG_BUCKETS.map(() => 0);
  incrementalLag.sum = 0;
  incrementalLag.count = 0;
  authFailures.clear();
  sloBreaches.clear();
}
