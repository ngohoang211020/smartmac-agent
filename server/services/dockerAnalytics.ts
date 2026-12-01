import path from 'path';
import fs from 'fs';
import { listLocalDockerContainers, getLocalDockerLogs } from './cluster.js';
import { TtlCache } from '../perf.js';

const DATA_DIR = process.env.SMARTMAC_DATA_DIR || process.cwd();
const METRICS_DB_PATH = path.join(DATA_DIR, 'smartmac-metrics.db');
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

type MetricsHistoryResult = {
  ok: boolean;
  containerName: string;
  range: string;
  storageEngine: string;
  sampleCount: number;
  stats: { avgCpu: number; peakCpu: number; avgMemMb: number; peakMemMb: number };
  series: Array<{
    ts: number;
    label: string;
    cpuPct: number;
    memMb: number;
    memPct: number;
    netRxMb: number;
    netTxMb: number;
  }>;
  dailyBars: Array<{ day: string; peakCpu: number; avgCpu: number; peakMemMb: number }>;
};

type HttpLogAnalysisResult = Awaited<ReturnType<typeof computeContainerHttpLogs>>;

const metricsHistoryCache = new TtlCache<MetricsHistoryResult>(10000, 40);
const metricsSummaryCache = new TtlCache<{ ok: boolean; range: string; storageEngine: string; containers: any[] }>(10000, 10);
const httpAnalyticsCache = new TtlCache<HttpLogAnalysisResult>(15000, 40);

export interface MetricSample {
  ts: number;
  containerName: string;
  cpuPct: number;
  memMb: number;
  memPct: number;
  netRxMb: number;
  netTxMb: number;
}

interface SqliteDbLike {
  exec(sql: string): void;
  prepare(sql: string): {
    run(...params: any[]): any;
    all(...params: any[]): any[];
  };
}

let db: SqliteDbLike | null = null;
let dbInitAttempted = false;
const memoryFallbackSamples: MetricSample[] = [];

async function getMetricsDb(): Promise<SqliteDbLike | null> {
  if (db) return db;
  if (dbInitAttempted) return null;
  dbInitAttempted = true;
  try {
    const mod: any = await import('node:sqlite');
    const DatabaseSync = mod.DatabaseSync;
    if (!DatabaseSync) return null;
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const instance: SqliteDbLike = new DatabaseSync(METRICS_DB_PATH);
    instance.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      CREATE TABLE IF NOT EXISTS container_metrics (
        ts INTEGER NOT NULL,
        container_name TEXT NOT NULL,
        cpu_pct REAL NOT NULL,
        mem_mb REAL NOT NULL,
        mem_pct REAL NOT NULL,
        net_rx_mb REAL NOT NULL,
        net_tx_mb REAL NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_cm_name_ts ON container_metrics(container_name, ts);
      CREATE INDEX IF NOT EXISTS idx_cm_ts ON container_metrics(ts);
    `);
    try {
      fs.chmodSync(METRICS_DB_PATH, 0o600);
    } catch {
      // ignore on platforms without chmod
    }
    db = instance;
    return db;
  } catch {
    return null;
  }
}

function parseSizeToMb(raw: string): number {
  const m = String(raw || '').trim().match(/^([\d.]+)\s*(B|kB|KB|KiB|MB|MiB|GB|GiB|TB|TiB)?/i);
  if (!m) return 0;
  const val = parseFloat(m[1]);
  if (!Number.isFinite(val)) return 0;
  const unit = (m[2] || 'B').toLowerCase();
  if (unit === 'b') return val / (1024 * 1024);
  if (unit === 'kb' || unit === 'kib') return val / 1024;
  if (unit === 'mb' || unit === 'mib') return val;
  if (unit === 'gb' || unit === 'gib') return val * 1024;
  if (unit === 'tb' || unit === 'tib') return val * 1024 * 1024;
  return val;
}

function parsePct(raw: string): number {
  const n = parseFloat(String(raw || '').replace('%', '').trim());
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

function parsePairMb(raw: string): [number, number] {
  const parts = String(raw || '').split('/').map((s) => s.trim());
  return [
    Math.round(parseSizeToMb(parts[0] || '') * 100) / 100,
    Math.round(parseSizeToMb(parts[1] || '') * 100) / 100,
  ];
}

export async function recordDockerMetricsOnce(): Promise<number> {
  const docker = await listLocalDockerContainers().catch(() => null);
  if (!docker || !docker.available) return 0;
  const running = docker.containers.filter((c) => c.state === 'running');
  if (running.length === 0) return 0;

  const now = Date.now();
  const cutoff = now - RETENTION_MS;
  const samples: MetricSample[] = running.map((c) => {
    const [memUsedMb] = parsePairMb(c.memUsage);
    const [netRxMb, netTxMb] = parsePairMb(c.netIO);
    return {
      ts: now,
      containerName: c.name,
      cpuPct: parsePct(c.cpuPercent),
      memMb: memUsedMb,
      memPct: parsePct(c.memPercent),
      netRxMb,
      netTxMb,
    };
  });

  const conn = await getMetricsDb();
  if (conn) {
    const insert = conn.prepare(
      'INSERT INTO container_metrics (ts, container_name, cpu_pct, mem_mb, mem_pct, net_rx_mb, net_tx_mb) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    for (const s of samples) {
      insert.run(s.ts, s.containerName, s.cpuPct, s.memMb, s.memPct, s.netRxMb, s.netTxMb);
    }
    conn.prepare('DELETE FROM container_metrics WHERE ts < ?').run(cutoff);
  } else {
    memoryFallbackSamples.push(...samples);
    while (memoryFallbackSamples.length > 0 && memoryFallbackSamples[0].ts < cutoff) {
      memoryFallbackSamples.shift();
    }
    if (memoryFallbackSamples.length > 30000) {
      memoryFallbackSamples.splice(0, memoryFallbackSamples.length - 30000);
    }
  }
  metricsHistoryCache.invalidate();
  metricsSummaryCache.invalidate();
  return samples.length;
}

let recorderStarted = false;
export function startDockerMetricsRecorder() {
  if (recorderStarted) return;
  recorderStarted = true;
  // Take initial sample shortly after boot, then every 60s
  setTimeout(() => {
    recordDockerMetricsOnce().catch(() => {});
    setInterval(() => {
      recordDockerMetricsOnce().catch(() => {});
    }, 60 * 1000);
  }, 4000);
}

function rangeToMs(range: string): number {
  if (range === '1h') return 60 * 60 * 1000;
  if (range === '6h') return 6 * 60 * 60 * 1000;
  if (range === '24h') return 24 * 60 * 60 * 1000;
  return 7 * 24 * 60 * 60 * 1000; // 7d
}

export async function getContainerMetricsHistory(containerName: string, range = '24h') {
  return metricsHistoryCache.getOrLoad(`${containerName}::${range}`, async () => {
    const windowMs = rangeToMs(range);
    const sinceTs = Date.now() - windowMs;
    const conn = await getMetricsDb();

    let rows: MetricSample[] = [];
    if (conn) {
      const rawRows = conn
        .prepare(
          'SELECT ts, container_name as containerName, cpu_pct as cpuPct, mem_mb as memMb, mem_pct as memPct, net_rx_mb as netRxMb, net_tx_mb as netTxMb FROM container_metrics WHERE container_name = ? AND ts >= ? ORDER BY ts ASC'
        )
        .all(containerName, sinceTs);
      rows = rawRows as MetricSample[];
    } else {
      rows = memoryFallbackSamples.filter((s) => s.containerName === containerName && s.ts >= sinceTs);
    }

    // Downsample to max ~90 buckets for crisp, fast SVG charts
    const maxPoints = 90;
    let series: Array<{
      ts: number;
      label: string;
      cpuPct: number;
      memMb: number;
      memPct: number;
      netRxMb: number;
      netTxMb: number;
    }> = [];

    if (rows.length <= maxPoints) {
      series = rows.map((r) => ({
        ...r,
        label: formatTsLabel(r.ts, range),
      }));
    } else {
      const bucketSize = Math.ceil(rows.length / maxPoints);
      for (let i = 0; i < rows.length; i += bucketSize) {
        const slice = rows.slice(i, i + bucketSize);
        const avg = (fn: (x: MetricSample) => number) =>
          Math.round((slice.reduce((a, b) => a + fn(b), 0) / slice.length) * 100) / 100;
        const last = slice[slice.length - 1];
        series.push({
          ts: last.ts,
          label: formatTsLabel(last.ts, range),
          cpuPct: avg((x) => x.cpuPct),
          memMb: avg((x) => x.memMb),
          memPct: avg((x) => x.memPct),
          netRxMb: last.netRxMb,
          netTxMb: last.netTxMb,
        });
      }
    }

    // Daily Peak Bar Chart data (up to 7 days)
    const dayMap = new Map<string, { day: string; peakCpu: number; peakMemMb: number; avgCpuSum: number; count: number }>();
    for (const r of rows) {
      const d = new Date(r.ts);
      const dayKey = `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
      const entry = dayMap.get(dayKey) || { day: dayKey, peakCpu: 0, peakMemMb: 0, avgCpuSum: 0, count: 0 };
      if (r.cpuPct > entry.peakCpu) entry.peakCpu = r.cpuPct;
      if (r.memMb > entry.peakMemMb) entry.peakMemMb = r.memMb;
      entry.avgCpuSum += r.cpuPct;
      entry.count += 1;
      dayMap.set(dayKey, entry);
    }
    const dailyBars = Array.from(dayMap.values()).map((d) => ({
      day: d.day,
      peakCpu: Math.round(d.peakCpu * 10) / 10,
      avgCpu: Math.round((d.avgCpuSum / Math.max(1, d.count)) * 10) / 10,
      peakMemMb: Math.round(d.peakMemMb * 10) / 10,
    }));

    const count = rows.length;
    const avgCpu = count ? Math.round((rows.reduce((a, r) => a + r.cpuPct, 0) / count) * 10) / 10 : 0;
    const peakCpu = count ? Math.round(Math.max(...rows.map((r) => r.cpuPct)) * 10) / 10 : 0;
    const avgMemMb = count ? Math.round((rows.reduce((a, r) => a + r.memMb, 0) / count) * 10) / 10 : 0;
    const peakMemMb = count ? Math.round(Math.max(...rows.map((r) => r.memMb)) * 10) / 10 : 0;

    return {
      ok: true,
      containerName,
      range,
      storageEngine: conn ? 'sqlite (7-day retention)' : 'memory',
      sampleCount: count,
      stats: { avgCpu, peakCpu, avgMemMb, peakMemMb },
      series,
      dailyBars,
    };
  });
}

export async function getDockerMetricsSummary(range = '24h') {
  return metricsSummaryCache.getOrLoad(range, async () => {
    const sinceTs = Date.now() - rangeToMs(range);
    const conn = await getMetricsDb();

    if (conn) {
      const rows = conn
        .prepare(
          `SELECT container_name as name,
                  ROUND(AVG(cpu_pct), 2) as avgCpu,
                  ROUND(MAX(cpu_pct), 2) as peakCpu,
                  ROUND(AVG(mem_mb), 1) as avgMemMb,
                  ROUND(MAX(mem_mb), 1) as peakMemMb,
                  COUNT(*) as samples
           FROM container_metrics
           WHERE ts >= ?
           GROUP BY container_name
           ORDER BY avgCpu DESC
           LIMIT 20`
        )
        .all(sinceTs);
      return { ok: true, range, storageEngine: 'sqlite', containers: rows };
    }

    const map = new Map<string, { cpuSum: number; peakCpu: number; memSum: number; peakMemMb: number; samples: number }>();
    for (const s of memoryFallbackSamples) {
      if (s.ts < sinceTs) continue;
      const e = map.get(s.containerName) || { cpuSum: 0, peakCpu: 0, memSum: 0, peakMemMb: 0, samples: 0 };
      e.cpuSum += s.cpuPct;
      if (s.cpuPct > e.peakCpu) e.peakCpu = s.cpuPct;
      e.memSum += s.memMb;
      if (s.memMb > e.peakMemMb) e.peakMemMb = s.memMb;
      e.samples += 1;
      map.set(s.containerName, e);
    }
    const containers = Array.from(map.entries())
      .map(([name, e]) => ({
        name,
        avgCpu: Math.round((e.cpuSum / e.samples) * 100) / 100,
        peakCpu: Math.round(e.peakCpu * 100) / 100,
        avgMemMb: Math.round((e.memSum / e.samples) * 10) / 10,
        peakMemMb: Math.round(e.peakMemMb * 10) / 10,
        samples: e.samples,
      }))
      .sort((a, b) => b.avgCpu - a.avgCpu)
      .slice(0, 20);

    return { ok: true, range, storageEngine: 'memory', containers };
  });
}

function formatTsLabel(ts: number, range: string): string {
  const d = new Date(ts);
  if (range === '7d') {
    return `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')} ${String(
      d.getHours()
    ).padStart(2, '0')}:00`;
  }
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// ============================================================================
// ZERO-CONFIG HTTP ENDPOINT ANALYTICS (PARSED DIRECTLY FROM CONTAINER LOGS)
// Supports Spring EndpointLoggingFilter, Nginx/Apache, Express/Morgan, FastAPI/Gin
// ============================================================================

export interface ParsedHttpRequest {
  ts: number;
  method: string;
  path: string;
  status: number;
  durationMs: number | null;
  ip: string;
}

const SUSPICIOUS_PATH_RE = /(\.env|wp-admin|wp-login|phpinfo|shell\.jsp|eval-stdin|cgi-bin|\/\.git|\/actuator|\/bin\/|ScreenConnect|invoker\/|solr\/)/i;

function normalizeEndpointPath(rawPath: string): string {
  const clean = (rawPath || '/').split('?')[0].trim();
  // Collapse UUIDs or long numeric IDs into :id so endpoints aggregate cleanly
  return clean
    .replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '/:uuid')
    .replace(/\/\d{3,}/g, '/:id')
    .slice(0, 140);
}

function parseHttpLogLine(line: string): ParsedHttpRequest | null {
  if (!line || line.length < 10) return null;

  // Extract leading Docker ISO timestamp if present
  let ts = Date.now();
  let rest = line;
  const isoMatch = line.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?)\s+(.*)$/);
  if (isoMatch) {
    const parsedTs = Date.parse(isoMatch[1]);
    if (Number.isFinite(parsedTs)) ts = parsedTs;
    rest = isoMatch[2];
  }

  // Pattern 1: Spring / Custom EndpointLoggingFilter:
  // [ENDPOINT] GET /api/v1/users -> 200 | ... | ip=1.2.3.4 | duration=12ms
  const epMatch = rest.match(
    /\b(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(\/\S*)\s*(?:->|→|=>)\s*(\d{3})\b/i
  );
  if (epMatch) {
    const ipM = rest.match(/\bip=([0-9a-fA-F.:]+)/);
    const durM = rest.match(/\bduration=(\d+(?:\.\d+)?)\s*ms/i);
    return {
      ts,
      method: epMatch[1].toUpperCase(),
      path: normalizeEndpointPath(epMatch[2]),
      status: Number(epMatch[3]),
      durationMs: durM ? parseFloat(durM[1]) : null,
      ip: ipM ? ipM[1] : 'unknown',
    };
  }

  // Pattern 2: Nginx / Apache / Uvicorn / Caddy Combined Log:
  // 1.2.3.4 - - [...] "GET /api/health HTTP/1.1" 200 123 ...
  const nginxMatch = rest.match(
    /"(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(\/\S*)\s+HTTP\/[\d.]+"\s+(\d{3})\b/i
  );
  if (nginxMatch) {
    const ipM = rest.match(/^([0-9a-fA-F.:]{3,})\s+/);
    const durM = rest.match(/\b(\d+(?:\.\d+)?)\s*ms\b/i);
    return {
      ts,
      method: nginxMatch[1].toUpperCase(),
      path: normalizeEndpointPath(nginxMatch[2]),
      status: Number(nginxMatch[3]),
      durationMs: durM ? parseFloat(durM[1]) : null,
      ip: ipM ? ipM[1] : 'unknown',
    };
  }

  // Pattern 3: Express / Morgan / NestJS / Gin:
  // GET /api/orders 200 14.3 ms  OR  | 200 | 12.5ms | 10.0.0.1 | GET "/api/orders"
  const genericMatch = rest.match(
    /\b(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(\/\S*)\s+(\d{3})\b(?:\s+(\d+(?:\.\d+)?)\s*ms)?/i
  );
  if (genericMatch) {
    const ipM = rest.match(/\b(\d{1,3}(?:\.\d{1,3}){3})\b/);
    return {
      ts,
      method: genericMatch[1].toUpperCase(),
      path: normalizeEndpointPath(genericMatch[2]),
      status: Number(genericMatch[3]),
      durationMs: genericMatch[4] ? parseFloat(genericMatch[4]) : null,
      ip: ipM ? ipM[1] : 'unknown',
    };
  }

  return null;
}

export async function analyzeContainerHttpLogs(
  containerId: string,
  options: { since?: string; tail?: number; fresh?: boolean } = {}
) {
  const since = options.since || '24h';
  const tail = Math.min(Math.max(Number(options.tail) || 2000, 100), 5000);
  const cacheKey = `${containerId}::${since}::${tail}`;

  return httpAnalyticsCache.getOrLoad(
    cacheKey,
    () => computeContainerHttpLogs(containerId, since, tail),
    { forceRefresh: Boolean(options.fresh) }
  );
}

async function computeContainerHttpLogs(containerId: string, since: string, tail: number) {
  const logRes = await getLocalDockerLogs(containerId, {
    tail,
    since,
    timestamps: true,
  });

  if (!logRes.ok) {
    return {
      ok: false,
      error: logRes.raw || 'Failed to read container logs',
      totalRequests: 0,
      statusBuckets: { s2xx: 0, s3xx: 0, s4xx: 0, s5xx: 0 },
      avgDurationMs: 0,
      p50DurationMs: 0,
      p95DurationMs: 0,
      p99DurationMs: 0,
      throughputRpm: 0,
      availabilityPct: 100,
      downtimeMinutes: 0,
      errorRatePct: 0,
      timeline: [],
      topEndpoints: [],
      topIps: [],
      recentRequests: [],
    };
  }

  const parsed: ParsedHttpRequest[] = [];
  for (const line of logRes.lines) {
    const req = parseHttpLogLine(line);
    if (req) parsed.push(req);
  }

  const statusBuckets = { s2xx: 0, s3xx: 0, s4xx: 0, s5xx: 0 };
  const durations: number[] = [];

  const endpointMap = new Map<
    string,
    { method: string; path: string; count: number; durSum: number; durCount: number; maxMs: number; err4xx: number; err5xx: number }
  >();
  const ipMap = new Map<
    string,
    { ip: string; count: number; err4xx: number; err5xx: number; hitSuspiciousPath: boolean }
  >();

  for (const r of parsed) {
    if (r.status >= 200 && r.status < 300) statusBuckets.s2xx += 1;
    else if (r.status >= 300 && r.status < 400) statusBuckets.s3xx += 1;
    else if (r.status >= 400 && r.status < 500) statusBuckets.s4xx += 1;
    else if (r.status >= 500) statusBuckets.s5xx += 1;

    if (r.durationMs !== null) durations.push(r.durationMs);

    const epKey = `${r.method} ${r.path}`;
    const ep = endpointMap.get(epKey) || {
      method: r.method,
      path: r.path,
      count: 0,
      durSum: 0,
      durCount: 0,
      maxMs: 0,
      err4xx: 0,
      err5xx: 0,
    };
    ep.count += 1;
    if (r.durationMs !== null) {
      ep.durSum += r.durationMs;
      ep.durCount += 1;
      if (r.durationMs > ep.maxMs) ep.maxMs = r.durationMs;
    }
    if (r.status >= 400 && r.status < 500) ep.err4xx += 1;
    if (r.status >= 500) ep.err5xx += 1;
    endpointMap.set(epKey, ep);

    if (r.ip && r.ip !== 'unknown') {
      const ipEntry = ipMap.get(r.ip) || {
        ip: r.ip,
        count: 0,
        err4xx: 0,
        err5xx: 0,
        hitSuspiciousPath: false,
      };
      ipEntry.count += 1;
      if (r.status >= 400 && r.status < 500) ipEntry.err4xx += 1;
      if (r.status >= 500) ipEntry.err5xx += 1;
      if (SUSPICIOUS_PATH_RE.test(r.path)) ipEntry.hitSuspiciousPath = true;
      ipMap.set(r.ip, ipEntry);
    }
  }

  const percentile = (sorted: number[], p: number) => {
    if (sorted.length === 0) return 0;
    const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(sorted.length * p)));
    return Math.round(sorted[idx] * 10) / 10;
  };

  durations.sort((a, b) => a - b);
  const avgDurationMs =
    durations.length > 0 ? Math.round((durations.reduce((a, b) => a + b, 0) / durations.length) * 10) / 10 : 0;
  const p50DurationMs = percentile(durations, 0.5);
  const p95DurationMs = percentile(durations, 0.95);
  const p99DurationMs = percentile(durations, 0.99);
  const totalRequests = parsed.length;
  const errorRatePct =
    totalRequests > 0
      ? Math.round(((statusBuckets.s4xx + statusBuckets.s5xx) / totalRequests) * 1000) / 10
      : 0;
  const availabilityPct =
    totalRequests > 0
      ? Math.round(((totalRequests - statusBuckets.s5xx) / totalRequests) * 10000) / 100
      : 100;

  // Build 24 time-series buckets across the observed log span with P50/P95/P99 & throughput (RPM)
  const timeline: Array<{
    ts: number;
    label: string;
    ok2xx: number;
    warn4xx: number;
    err5xx: number;
    total: number;
    rpm: number;
    avgMs: number;
    p50Ms: number;
    p95Ms: number;
    p99Ms: number;
    hasDowntime: boolean;
  }> = [];

  let throughputRpm = 0;
  let downtimeMinutes = 0;

  if (parsed.length > 0) {
    const minTs = parsed[0].ts;
    const maxTs = parsed[parsed.length - 1].ts;
    const span = Math.max(60 * 1000, maxTs - minTs);
    const spanMinutes = Math.max(1, span / 60000);
    throughputRpm = Math.round((totalRequests / spanMinutes) * 100) / 100;

    const bucketCount = Math.min(24, Math.max(8, Math.ceil(parsed.length / 4)));
    const bucketWidth = span / bucketCount;
    const bucketMinutes = Math.max(0.25, bucketWidth / 60000);

    const buckets = Array.from({ length: bucketCount }, (_, i) => ({
      ts: minTs + i * bucketWidth,
      ok2xx: 0,
      warn4xx: 0,
      err5xx: 0,
      durs: [] as number[],
    }));
    for (const r of parsed) {
      const idx = Math.min(bucketCount - 1, Math.max(0, Math.floor((r.ts - minTs) / bucketWidth)));
      const b = buckets[idx];
      if (r.status >= 500) b.err5xx += 1;
      else if (r.status >= 400) b.warn4xx += 1;
      else b.ok2xx += 1;
      if (r.durationMs !== null) b.durs.push(r.durationMs);
    }
    for (const b of buckets) {
      b.durs.sort((a, c) => a - c);
      const total = b.ok2xx + b.warn4xx + b.err5xx;
      const avgMs =
        b.durs.length > 0 ? Math.round((b.durs.reduce((x, y) => x + y, 0) / b.durs.length) * 10) / 10 : 0;
      const hasDowntime = b.err5xx > 0 && b.err5xx >= Math.max(1, total * 0.25);
      if (hasDowntime) downtimeMinutes += Math.round(bucketMinutes * 10) / 10;
      const d = new Date(b.ts);
      timeline.push({
        ts: Math.round(b.ts),
        label: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`,
        ok2xx: b.ok2xx,
        warn4xx: b.warn4xx,
        err5xx: b.err5xx,
        total,
        rpm: Math.round((total / bucketMinutes) * 10) / 10,
        avgMs,
        p50Ms: percentile(b.durs, 0.5),
        p95Ms: percentile(b.durs, 0.95),
        p99Ms: percentile(b.durs, 0.99),
        hasDowntime,
      });
    }
    downtimeMinutes = Math.round(downtimeMinutes * 10) / 10;
  }

  const topEndpoints = Array.from(endpointMap.values())
    .map((e) => ({
      method: e.method,
      path: e.path,
      count: e.count,
      avgMs: e.durCount > 0 ? Math.round((e.durSum / e.durCount) * 10) / 10 : null,
      maxMs: e.durCount > 0 ? Math.round(e.maxMs * 10) / 10 : null,
      err4xx: e.err4xx,
      err5xx: e.err5xx,
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 60);

  const topIps = Array.from(ipMap.values())
    .map((i) => ({
      ip: i.ip,
      count: i.count,
      err4xx: i.err4xx,
      err5xx: i.err5xx,
      suspicious: i.hitSuspiciousPath || (i.count >= 5 && i.err4xx / i.count >= 0.8),
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 30);

  return {
    ok: true,
    scannedLines: logRes.lines.length,
    totalRequests,
    statusBuckets,
    avgDurationMs,
    p50DurationMs,
    p95DurationMs,
    p99DurationMs,
    throughputRpm,
    availabilityPct,
    downtimeMinutes,
    errorRatePct,
    timeline,
    topEndpoints,
    topIps,
    recentRequests: parsed.slice(-80).reverse(),
  };
}
