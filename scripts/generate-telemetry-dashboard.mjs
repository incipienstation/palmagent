// Importable dashboard definition; stdout is a Grafana provisioning artifact.
import { pathToFileURL } from 'node:url';
import contract from '../packages/shared/src/telemetry-contract.json' with { type: 'json' };
const datasource = { type: 'prometheus', uid: '$metricsStore' };
const custom = (name, values, selected) => ({ name, label: name, type: 'custom', query: values.join(','), current: { text: selected, value: selected } });
const release = name => ({ name, label: name, type: 'query', datasource,
  query: `label_values(palmagent_operation_duration_seconds_count{telemetry_source="$source",service_name="$${name}Service"}, service_version)`,
  refresh: 1, sort: 1, current: { text: 'Choose a release', value: '' } });
const cohort = 'telemetry_source="$source",service_name="$service",os_type="$os",host_arch="$arch",concurrency="$concurrency"';
const operation = `${cohort},operation="$operation"`;
const selection = side => `${operation.replace('service_name="$service"', `service_name="$${side}Service"`)},service_version="$${side}",runtime_implementation="$${side}Implementation"`;
const count = (side, outcome = true) => `sum(increase(palmagent_operation_duration_seconds_count{${selection(side)}${outcome ? ',outcome="$outcome"' : ''}}[$__range]))`;
const quantile = (side, percentile, minimum) =>
  `histogram_quantile(${percentile}, sum by (le) (increase(palmagent_operation_duration_seconds_bucket{${selection(side)},outcome="$outcome"}[$__range]))) and (${count(side)} >= ${minimum})`;
const panels = [];
function panel(title, unit, expressions, description, type = 'timeseries') {
  const id = panels.length + 1;
  panels.push({ id, title, description, type, datasource, gridPos: { x: (id - 1) % 2 * 12, y: Math.floor((id - 1) / 2) * 8, w: 12, h: 8 },
    targets: expressions.map(([legendFormat, expr], i) => ({ refId: String.fromCharCode(65 + i), expr, legendFormat, ...(type === 'stat' && { instant: true, range: false }) })),
    fieldConfig: { defaults: { unit, min: 0 }, overrides: [] },
    options: { legend: { displayMode: 'table', placement: 'bottom' }, tooltip: { mode: 'multi' } } });
}
panel('Selected operation: p95 by release and implementation', 's', [['{{service_version}} {{runtime_implementation}}',
  `histogram_quantile(0.95, sum by (le, service_version, runtime_implementation) (rate(palmagent_operation_duration_seconds_bucket{${operation},outcome="$outcome"}[$__rate_interval])))`]],
  'Fixed component, operation, outcome, concurrency bucket, OS and architecture. Production cohorts can still differ in hardware and payload size.');
panel('Selected operation: observations per second', 'ops', [['{{service_version}} {{runtime_implementation}}',
  `sum by (service_version, runtime_implementation) (rate(palmagent_operation_duration_seconds_count{${operation},outcome="$outcome"}[$__rate_interval]))`]],
  'Observed workload volume, not maximum throughput or unique users.');
panel('Baseline / candidate: sample counts', 'short', ['baseline', 'candidate'].map(side => [side, count(side)]),
  'Counts across the selected time range. A client or collector outage can drop optional samples.', 'stat');
panel('Baseline / candidate: p50', 's', ['baseline', 'candidate'].map(side => [side, quantile(side, .5, 30)]),
  'Requires 30 observations per cohort. Select matching operation boundaries in the baseline and candidate components.', 'stat');
panel('Baseline / candidate: p95', 's', ['baseline', 'candidate'].map(side => [side, quantile(side, .95, 100)]),
  'Requires 100 observations per cohort. Histogram estimates have 1 ms minimum boundary; use the local benchmark for sub-millisecond changes.', 'stat');
panel('Baseline / candidate: p99', 's', ['baseline', 'candidate'].map(side => [side, quantile(side, .99, 1000)]),
  'Requires 1000 observations per cohort. This is an observation guard, not a statistical significance test.', 'stat');
panel('Baseline / candidate: error fraction', 'percentunit', ['baseline', 'candidate'].map(side => [side,
  `sum(increase(palmagent_operation_duration_seconds_count{${selection(side)},outcome!="success"}[$__range])) / ${count(side, false)}`]),
  'Includes all outcomes regardless of the outcome filter. Missing errors remain no data until an error series exists.', 'stat');
for (const [title, name, unit] of [
  ['Process CPU p95 (one core = 1)', 'palmagent_process_cpu_utilization', 'percentunit'],
  ['Process resident memory p95', 'palmagent_process_memory_usage_bytes', 'bytes'],
  ['Node timer delay p95', 'palmagent_runtime_event_loop_delay_seconds', 's'],
]) panel(title, unit, [['{{service_version}} {{runtime_implementation}}',
  `histogram_quantile(0.95, sum by (le, service_version, runtime_implementation) (rate(${name}_bucket{${cohort}}[$__rate_interval])))`]],
  'Self process only; provider and shell children excluded. Load is sampled at observation time. Node timer delay has no Rust equivalent.');
panel('SQLite busy retries per second', 'ops', [['{{service_version}} {{runtime_implementation}}',
  `sum by (service_version, runtime_implementation) (rate(palmagent_storage_busy_retries_total{${cohort}}[$__rate_interval]))`]],
  'Execution persistence retries only. No series means unavailable or no observed retries, not proof of zero contention.');

// Sparse counters start above zero and can expire between reports. Count the first
// sample, subtract a recent baseline when available, and restart at counter resets.
// Compare before aggregating so releases and concurrency buckets reset independently.
function observed(selector, labels) {
  const previous = `last_over_time(${selector}[5m] offset 1m)`;
  const delta = `(${selector} - (${previous} <= ${selector})) or ${selector}`;
  return `sum_over_time((sum by (${labels}) (${delta}))[$__range:1m])`;
}
panel('Client app opens by category', 'short', [['{{category}}',
  observed('palmagent_client_opens_total{telemetry_source="$source",category=~"${clientCategory:regex}[.].+"}', 'category')]],
  'Observed page opens in one-minute intervals. Reloads count again. Select one client category at a time.', 'stat');

const imageAttempts = (filter = '', labels = 'service_version') =>
  observed(`palmagent_operation_duration_seconds_count{telemetry_source="$source",service_name="palmagent.web",operation="image.capture"${filter}}`, labels);
panel('Reply image capture success', 'percentunit', [['{{service_version}}',
  `(${imageAttempts(',outcome="success"')} or 0 * ${imageAttempts()}) / ${imageAttempts()}`]],
  'Fraction of capture attempts saved across all web hosts in the selected source. A retry is another attempt.', 'stat');
panel('Reply image capture attempts', 'short', [['{{service_version}} {{outcome}}', imageAttempts('', 'service_version, outcome')]],
  'Unavailable includes missing files and insufficient session evidence. Rejected covers format and size limits. Errors include storage failures.', 'stat');

panel('Host starts by release', 'short', [['{{service_version}} {{operation}}',
  observed('palmagent_operation_duration_seconds_count{telemetry_source="$source",operation=~"execution[.]start|terminal[.]start"}', 'service_version, operation')]],
  'Observed starts across all hosts. Compare with actual activity. Idle hosts and missed uploads can both leave gaps.', 'stat');

export const dashboard = {
  uid: 'palmagent-migration', title: 'Palmagent migration performance', schemaVersion: 40, version: 1, editable: false,
  tags: ['palmagent', 'performance'], timezone: 'browser', refresh: '30s', time: { from: 'now-24h', to: 'now' },
  templating: { list: [
    { name: 'metricsStore', label: 'Retention store', type: 'datasource', query: 'prometheus',
      regex: '/^Palmagent telemetry/', current: { text: 'Palmagent telemetry', value: 'palmagent-prometheus' }, refresh: 1 },
    custom('source', ['production', 'synthetic'], 'production'),
    custom('service', contract.services, 'palmagent.web'),
    custom('clientCategory', ['device', 'os', 'browser', 'browserVersion', 'viewport'], 'device'),
    custom('operation', contract.operations, 'http.tasks.read'),
    custom('outcome', contract.outcomes, 'success'),
    custom('os', ['linux', 'darwin', 'windows'], 'linux'),
    { name: 'arch', label: 'arch', type: 'query', datasource,
      query: 'label_values(palmagent_operation_duration_seconds_count{telemetry_source="$source",service_name="$service",os_type="$os",operation="$operation"}, host_arch)',
      refresh: 2, sort: 1 },
    custom('concurrency', ['0', '1', '2-4', '5-8', '9-16', '17+'], '1'),
    custom('baselineService', contract.services, 'palmagent.web'), release('baseline'), custom('baselineImplementation', ['node', 'rust'], 'node'),
    custom('candidateService', contract.services, 'palmagent.application'), release('candidate'), custom('candidateImplementation', ['node', 'rust'], 'rust'),
  ] }, panels,
};
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(JSON.stringify(dashboard, null, 2));
