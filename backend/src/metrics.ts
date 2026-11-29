import { cacheStats } from './cache.js';
import { breakerSnapshot } from './circuit.js';
import { alertStore } from './services/alertsStore.js';
import { wsStats } from './ws.js';

/**
 * Dependency-free Prometheus metrics. Intentionally low-cardinality: HTTP is
 * counted by method+status, not by raw path, so scraping never explodes memory.
 */

const startedAt = Date.now();

let httpTotal = 0;
let durationMsSum = 0;
const byStatus = new Map<string, number>();
let clientErrors = 0;
const alertsByChannel: Record<string, number> = { telegram: 0, webhook: 0, push: 0 };

export function observeRequest(method: string, status: number, ms: number): void {
  httpTotal++;
  durationMsSum += ms;
  const key = `${method}:${status}`;
  byStatus.set(key, (byStatus.get(key) ?? 0) + 1);
}

export function incClientError(): void {
  clientErrors++;
}

export function incAlert(channel: 'telegram' | 'webhook' | 'push'): void {
  alertsByChannel[channel] = (alertsByChannel[channel] ?? 0) + 1;
}

function safeAlertCounts() {
  try {
    return alertStore.counts();
  } catch {
    return { total: 0, active: 0, devices: 0 };
  }
}

function breakerValue(state: string): number {
  return state === 'closed' ? 0 : state === 'half-open' ? 1 : 2;
}

export function renderMetrics(): string {
  const lines: string[] = [];
  const push = (line: string) => lines.push(line);

  push('# HELP cryptopulse_up 1 when the process is serving requests');
  push('# TYPE cryptopulse_up gauge');
  push('cryptopulse_up 1');

  push('# HELP cryptopulse_uptime_seconds Process uptime in seconds');
  push('# TYPE cryptopulse_uptime_seconds gauge');
  push(`cryptopulse_uptime_seconds ${((Date.now() - startedAt) / 1000).toFixed(3)}`);

  push('# HELP cryptopulse_http_requests_total HTTP requests by method and status');
  push('# TYPE cryptopulse_http_requests_total counter');
  for (const [key, count] of byStatus) {
    const [method, status] = key.split(':');
    push(`cryptopulse_http_requests_total{method="${method}",status="${status}"} ${count}`);
  }

  push('# HELP cryptopulse_http_request_duration_ms_sum Sum of request durations in ms');
  push('# TYPE cryptopulse_http_request_duration_ms_sum counter');
  push(`cryptopulse_http_request_duration_ms_sum ${durationMsSum.toFixed(2)}`);
  push('# HELP cryptopulse_http_request_duration_ms_count Number of timed requests');
  push('# TYPE cryptopulse_http_request_duration_ms_count counter');
  push(`cryptopulse_http_request_duration_ms_count ${httpTotal}`);

  const cache = cacheStats();
  push('# HELP cryptopulse_cache_hits Cache hits');
  push('# TYPE cryptopulse_cache_hits counter');
  push(`cryptopulse_cache_hits ${cache.hits}`);
  push('# HELP cryptopulse_cache_misses Cache misses');
  push('# TYPE cryptopulse_cache_misses counter');
  push(`cryptopulse_cache_misses ${cache.misses}`);
  push('# HELP cryptopulse_cache_deduped In-flight requests de-duplicated');
  push('# TYPE cryptopulse_cache_deduped counter');
  push(`cryptopulse_cache_deduped ${cache.deduped}`);
  push('# HELP cryptopulse_cache_keys Cached keys');
  push('# TYPE cryptopulse_cache_keys gauge');
  push(`cryptopulse_cache_keys ${cache.keys}`);

  push('# HELP cryptopulse_breaker_state Circuit breaker state (0 closed, 1 half-open, 2 open)');
  push('# TYPE cryptopulse_breaker_state gauge');
  for (const b of breakerSnapshot()) {
    push(`cryptopulse_breaker_state{name="${b.name}"} ${breakerValue(b.state)}`);
  }

  const ws = wsStats();
  push('# HELP cryptopulse_ws_upstreams Shared upstream sockets');
  push('# TYPE cryptopulse_ws_upstreams gauge');
  push(`cryptopulse_ws_upstreams ${ws.upstreams}`);
  push('# HELP cryptopulse_ws_clients Connected browser sockets');
  push('# TYPE cryptopulse_ws_clients gauge');
  push(`cryptopulse_ws_clients ${ws.clients}`);
  push('# HELP cryptopulse_ws_subscribers Total stream subscriptions');
  push('# TYPE cryptopulse_ws_subscribers gauge');
  push(`cryptopulse_ws_subscribers ${ws.subscribers}`);

  const alerts = safeAlertCounts();
  push('# HELP cryptopulse_alerts_total Stored server alerts');
  push('# TYPE cryptopulse_alerts_total gauge');
  push(`cryptopulse_alerts_total ${alerts.total}`);
  push('# HELP cryptopulse_alerts_active Active server alerts');
  push('# TYPE cryptopulse_alerts_active gauge');
  push(`cryptopulse_alerts_active ${alerts.active}`);
  push('# HELP cryptopulse_alerts_sent_total Notifications sent by channel');
  push('# TYPE cryptopulse_alerts_sent_total counter');
  for (const [channel, count] of Object.entries(alertsByChannel)) {
    push(`cryptopulse_alerts_sent_total{channel="${channel}"} ${count}`);
  }

  push('# HELP cryptopulse_client_errors_total Client-side errors reported');
  push('# TYPE cryptopulse_client_errors_total counter');
  push(`cryptopulse_client_errors_total ${clientErrors}`);

  const mem = process.memoryUsage();
  push('# HELP cryptopulse_process_resident_memory_bytes RSS memory');
  push('# TYPE cryptopulse_process_resident_memory_bytes gauge');
  push(`cryptopulse_process_resident_memory_bytes ${mem.rss}`);

  return `${lines.join('\n')}\n`;
}
