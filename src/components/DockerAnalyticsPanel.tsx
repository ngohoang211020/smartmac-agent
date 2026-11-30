import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Globe,
  RefreshCw,
  ShieldAlert,
  Clock,
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Zap,
  Activity,
  Sparkles,
} from 'lucide-react';
import type { Lang } from '../i18n';
import { formatTsInTimezone, getStoredTimezone, getTimezoneShortLabel } from '../utils/timezone';

interface MinimalContainer {
  id: string;
  name: string;
  state: string;
  image: string;
}

interface MetricPoint {
  ts: number;
  label: string;
  cpuPct: number;
  memMb: number;
  memPct: number;
  netRxMb: number;
  netTxMb: number;
}

interface DailyBar {
  day: string;
  peakCpu: number;
  avgCpu: number;
  peakMemMb: number;
}

interface SummaryContainer {
  name: string;
  avgCpu: number;
  peakCpu: number;
  avgMemMb: number;
  peakMemMb: number;
  samples: number;
}

interface HttpTimelinePoint {
  ts?: number;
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
}

interface HttpAnalyticsData {
  ok: boolean;
  scannedLines?: number;
  totalRequests: number;
  statusBuckets: { s2xx: number; s3xx: number; s4xx: number; s5xx: number };
  avgDurationMs: number;
  p50DurationMs: number;
  p95DurationMs: number;
  p99DurationMs: number;
  throughputRpm: number;
  availabilityPct: number;
  downtimeMinutes: number;
  errorRatePct: number;
  timeline: HttpTimelinePoint[];
  topEndpoints: Array<{
    method: string;
    path: string;
    count: number;
    avgMs: number | null;
    maxMs: number | null;
    err4xx: number;
    err5xx: number;
  }>;
  topIps: Array<{ ip: string; count: number; err4xx: number; err5xx: number; suspicious: boolean }>;
}

/** Smooth cubic bezier path generator (Grafana / Datadog style) */
function buildSmoothPath(coords: Array<{ x: number; y: number }>): string {
  if (coords.length === 0) return '';
  if (coords.length === 1) return `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  let d = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[Math.max(0, i - 1)];
    const p1 = coords[i];
    const p2 = coords[i + 1];
    const p3 = coords[Math.min(coords.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

interface SeriesDef {
  key: string;
  label: string;
  color: string;
  fill?: boolean;
}

/** Grafana-Style Multi-Series Time-Series Chart with Interactive Hover Crosshair */
function ObservabilityChart({
  title,
  subtitle,
  points,
  series,
  unit,
  emptyText,
  tzLabel,
  onSelectPoint,
  onDiagnosePeak,
  diagnoseBtnLabel,
}: {
  title: string;
  subtitle?: string;
  points: Array<{ ts?: number; label: string; [k: string]: any }>;
  series: SeriesDef[];
  unit: string;
  emptyText: string;
  tzLabel?: string;
  onSelectPoint?: (point: { ts?: number; label: string; [k: string]: any }) => void;
  onDiagnosePeak?: () => void;
  diagnoseBtnLabel?: string;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const width = 560;
  const height = 170;
  const padL = 42;
  const padR = 14;
  const padT = 14;
  const padB = 22;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  if (!points || points.length === 0) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
        <div className="text-xs font-extrabold text-slate-900">{title}</div>
        {subtitle && <div className="text-[11px] text-slate-400 mt-0.5">{subtitle}</div>}
        <div className="h-40 flex items-center justify-center text-xs text-slate-400">{emptyText}</div>
      </div>
    );
  }

  let maxVal = 1;
  for (const s of series) {
    for (const p of points) {
      const v = Number(p[s.key]) || 0;
      if (v > maxVal) maxVal = v;
    }
  }
  maxVal = maxVal * 1.15;

  const getX = (i: number) =>
    padL + (points.length === 1 ? innerW / 2 : (i / (points.length - 1)) * innerW);
  const getY = (v: number) => padT + innerH - (Math.max(0, v) / maxVal) * innerH;

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((r) => ({
    y: padT + innerH - r * innerH,
    label: `${Math.round(maxVal * r * 10) / 10}${unit}`,
  }));

  const activePoint = hoverIdx !== null ? points[hoverIdx] : points[points.length - 1];

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
        <div>
          <div className="text-xs font-extrabold text-slate-900 flex items-center gap-2 flex-wrap">
            <span>{title}</span>
            {tzLabel && (
              <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 border border-slate-200">
                🌐 {tzLabel}
              </span>
            )}
          </div>
          {subtitle && <div className="text-[10px] text-slate-400">{subtitle}</div>}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {series.map((s) => (
            <span
              key={s.key}
              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-slate-50 border border-slate-200 text-[10px] font-mono font-bold text-slate-700"
            >
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: s.color }} />
              <span>{s.label}:</span>
              <span style={{ color: s.color }}>
                {activePoint ? `${Number(activePoint[s.key] ?? 0)}${unit}` : '—'}
              </span>
            </span>
          ))}
          {onDiagnosePeak && (
            <button
              type="button"
              onClick={onDiagnosePeak}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-orange-50 hover:bg-orange-100 text-[#F26522] border border-orange-200 text-[10px] font-bold transition cursor-pointer"
              title="Ask DevOps SRE AI to diagnose the highest peak on this chart"
            >
              <Sparkles className="w-3 h-3" />
              <span>{diagnoseBtnLabel || 'AI Diagnose Peak'}</span>
            </button>
          )}
        </div>
      </div>

      <div className="relative">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className={`w-full h-44 select-none overflow-visible ${onSelectPoint ? 'cursor-pointer' : ''}`}
          onMouseLeave={() => setHoverIdx(null)}
          onClick={() => {
            if (onSelectPoint && hoverIdx !== null && points[hoverIdx]) {
              onSelectPoint(points[hoverIdx]);
            }
          }}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = ((e.clientX - rect.left) / rect.width) * width;
            const ratio = Math.max(0, Math.min(1, (relX - padL) / innerW));
            const idx = Math.round(ratio * (points.length - 1));
            setHoverIdx(idx);
          }}
        >
          <defs>
            {series.map((s) => (
              <linearGradient
                key={s.key}
                id={`obs-grad-${s.key}-${s.color.replace(/[^a-zA-Z0-9]/g, '')}`}
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop offset="0%" stopColor={s.color} stopOpacity="0.24" />
                <stop offset="100%" stopColor={s.color} stopOpacity="0.01" />
              </linearGradient>
            ))}
          </defs>

          {/* Horizontal Gridlines */}
          {yTicks.map((t, i) => (
            <g key={i}>
              <line
                x1={padL}
                y1={t.y}
                x2={width - padR}
                y2={t.y}
                stroke="#64748b"
                strokeOpacity="0.18"
                strokeDasharray="3 3"
              />
              <text x={padL - 6} y={t.y + 3} textAnchor="end" fontSize="9" fill="#94a3b8" className="font-mono">
                {t.label}
              </text>
            </g>
          ))}

          {/* Series Areas & Smooth Curves */}
          {series.map((s) => {
            const coords = points.map((p, i) => ({ x: getX(i), y: getY(Number(p[s.key]) || 0) }));
            const pathD = buildSmoothPath(coords);
            const areaD =
              coords.length > 0
                ? `${pathD} L ${coords[coords.length - 1].x.toFixed(1)} ${(padT + innerH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padT + innerH).toFixed(1)} Z`
                : '';
            return (
              <g key={s.key}>
                {s.fill && (
                  <path
                    d={areaD}
                    fill={`url(#obs-grad-${s.key}-${s.color.replace(/[^a-zA-Z0-9]/g, '')})`}
                  />
                )}
                <path
                  d={pathD}
                  fill="none"
                  stroke={s.color}
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </g>
            );
          })}

          {/* Hover Crosshair & Active Dots */}
          {hoverIdx !== null && points[hoverIdx] && (
            <g>
              <line
                x1={getX(hoverIdx)}
                y1={padT}
                x2={getX(hoverIdx)}
                y2={padT + innerH}
                stroke="#F26522"
                strokeOpacity="0.55"
                strokeWidth="1"
                strokeDasharray="2 2"
              />
              {series.map((s) => (
                <circle
                  key={s.key}
                  cx={getX(hoverIdx)}
                  cy={getY(Number(points[hoverIdx][s.key]) || 0)}
                  r="3.8"
                  fill={s.color}
                  stroke="#ffffff"
                  strokeWidth="1.5"
                />
              ))}
            </g>
          )}

          {/* X-axis Time Labels */}
          {[0, Math.floor(points.length / 3), Math.floor((points.length * 2) / 3), points.length - 1]
            .filter((idx, i, arr) => idx >= 0 && idx < points.length && arr.indexOf(idx) === i)
            .map((idx) => (
              <text
                key={idx}
                x={getX(idx)}
                y={height - 4}
                fontSize="9"
                fill="#94a3b8"
                textAnchor={idx === 0 ? 'start' : idx === points.length - 1 ? 'end' : 'middle'}
                className="font-mono"
              >
                {points[idx].label}
              </text>
            ))}
        </svg>

        {hoverIdx !== null && points[hoverIdx] && (
          <div className="mt-1 flex items-center justify-between text-[10px] font-mono text-slate-400">
            <span className="text-[#F26522] font-semibold">
              {onSelectPoint ? 'Click để AI chẩn đoán mốc này' : ''}
            </span>
            <span>@ {points[hoverIdx].label}</span>
          </div>
        )}
      </div>
    </div>
  );
}

export function DockerAnalyticsPanel({
  lang,
  containers,
}: {
  lang: Lang;
  containers: MinimalContainer[];
}) {
  const isVi = lang === 'vi';
  const [mode, setMode] = useState<'metrics' | 'http'>('metrics');
  const [selectedName, setSelectedName] = useState<string>('');
  const [range, setRange] = useState<'1h' | '6h' | '24h' | '7d'>('24h');
  const [httpSince, setHttpSince] = useState<'15m' | '1h' | '6h' | '24h'>('24h');
  const [timezone, setTimezone] = useState<string>(() => getStoredTimezone());

  useEffect(() => {
    const onTz = (e: Event) => {
      const next = (e as CustomEvent).detail;
      if (typeof next === 'string') setTimezone(next);
    };
    window.addEventListener('smartmac-tz-change', onTz);
    return () => window.removeEventListener('smartmac-tz-change', onTz);
  }, []);

  const tzShort = getTimezoneShortLabel(timezone);

  const triggerAiDiagnosis = (prompt: string) => {
    window.dispatchEvent(
      new CustomEvent('smartmac-ai-diagnose', {
        detail: { prompt, container: selectedContainer?.name || '' },
      })
    );
  };

  const [loadingMetrics, setLoadingMetrics] = useState(false);
  const [historySeries, setHistorySeries] = useState<MetricPoint[]>([]);
  const [dailyBars, setDailyBars] = useState<DailyBar[]>([]);
  const [stats, setStats] = useState({ avgCpu: 0, peakCpu: 0, avgMemMb: 0, peakMemMb: 0 });
  const [storageEngine, setStorageEngine] = useState('sqlite (7d)');
  const [summaryContainers, setSummaryContainers] = useState<SummaryContainer[]>([]);

  const [loadingHttp, setLoadingHttp] = useState(false);
  const [httpData, setHttpData] = useState<HttpAnalyticsData | null>(null);
  const [epPage, setEpPage] = useState(1);
  const EP_PER_PAGE = 10;

  useEffect(() => {
    if (!selectedName && containers.length > 0) {
      const firstRunning = containers.find((c) => c.state === 'running') || containers[0];
      if (firstRunning) setSelectedName(firstRunning.name);
    }
  }, [containers, selectedName]);

  const selectedContainer = useMemo(
    () => containers.find((c) => c.name === selectedName) || containers[0] || null,
    [containers, selectedName]
  );

  const loadMetrics = async () => {
    if (!selectedContainer) return;
    setLoadingMetrics(true);
    try {
      const [histRes, sumRes] = await Promise.all([
        fetch(`/api/docker/metrics/history?container=${encodeURIComponent(selectedContainer.name)}&range=${range}`),
        fetch(`/api/docker/metrics/summary?range=${range}`),
      ]);
      const hist = await histRes.json();
      const sum = await sumRes.json();
      if (hist.ok) {
        setHistorySeries(hist.series || []);
        setDailyBars(hist.dailyBars || []);
        setStats(hist.stats || { avgCpu: 0, peakCpu: 0, avgMemMb: 0, peakMemMb: 0 });
        setStorageEngine(hist.storageEngine || 'sqlite');
      }
      if (sum.ok) {
        setSummaryContainers(sum.containers || []);
      }
    } finally {
      setLoadingMetrics(false);
    }
  };

  const loadHttpAnalytics = async () => {
    if (!selectedContainer) return;
    setLoadingHttp(true);
    try {
      const res = await fetch(
        `/api/docker/analytics/http?container=${encodeURIComponent(selectedContainer.id)}&since=${httpSince}&tail=2500`
      );
      const data = await res.json();
      setHttpData(data);
      setEpPage(1);
    } finally {
      setLoadingHttp(false);
    }
  };

  useEffect(() => {
    if (mode === 'metrics') loadMetrics();
    else loadHttpAnalytics();
  }, [mode, selectedContainer?.name, range, httpSince]);

  const formattedHistorySeries = useMemo(
    () =>
      historySeries.map((p) => ({
        ...p,
        label: p.ts ? formatTsInTimezone(p.ts, timezone, range === '7d' ? 'dateTime' : 'time') : p.label,
      })),
    [historySeries, timezone, range]
  );

  const formattedHttpTimeline = useMemo(
    () =>
      (httpData?.timeline || []).map((b) => ({
        ...b,
        label: b.ts ? formatTsInTimezone(b.ts, timezone, 'time') : b.label,
      })),
    [httpData, timezone]
  );

  const pagedEndpoints = useMemo(() => {
    const all = httpData?.topEndpoints || [];
    const start = (epPage - 1) * EP_PER_PAGE;
    return all.slice(start, start + EP_PER_PAGE);
  }, [httpData, epPage]);
  const totalEpPages = Math.max(1, Math.ceil((httpData?.topEndpoints?.length || 0) / EP_PER_PAGE));

  return (
    <div className="space-y-4">
      {/* Top Controls Bar */}
      <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg text-xs font-bold">
            <button
              onClick={() => setMode('metrics')}
              className={`px-3 py-1.5 rounded-md flex items-center gap-1.5 cursor-pointer transition ${
                mode === 'metrics' ? 'bg-white text-[#F26522] shadow-2xs' : 'text-slate-600'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>{isVi ? 'Lịch sử CPU & RAM' : 'CPU & RAM History'}</span>
            </button>
            <button
              onClick={() => setMode('http')}
              className={`px-3 py-1.5 rounded-md flex items-center gap-1.5 cursor-pointer transition ${
                mode === 'http' ? 'bg-white text-[#F26522] shadow-2xs' : 'text-slate-600'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{isVi ? 'Lưu lượng HTTP & Lỗi' : 'HTTP Traffic & Errors'}</span>
            </button>
          </div>

          <select
            value={selectedContainer?.name || ''}
            onChange={(e) => setSelectedName(e.target.value)}
            className="px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800 focus:outline-none focus:border-[#F26522]"
          >
            {containers.map((c) => (
              <option key={c.id} value={c.name}>
                {c.state === 'running' ? '● ' : '○ '}
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          {mode === 'metrics' ? (
            <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg text-[11px] font-bold">
              {(['1h', '6h', '24h', '7d'] as const).map((r) => (
                <button
                  key={r}
                  onClick={() => setRange(r)}
                  className={`px-2.5 py-1 rounded-md cursor-pointer transition ${
                    range === r ? 'bg-[#F26522] text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg text-[11px] font-bold">
              {(['15m', '1h', '6h', '24h'] as const).map((s) => (
                <button
                  key={s}
                  onClick={() => setHttpSince(s)}
                  className={`px-2.5 py-1 rounded-md cursor-pointer transition ${
                    httpSince === s ? 'bg-[#F26522] text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          )}

          <button
            onClick={() => (mode === 'metrics' ? loadMetrics() : loadHttpAnalytics())}
            disabled={loadingMetrics || loadingHttp}
            className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingMetrics || loadingHttp ? 'animate-spin' : ''}`} />
            <span>{isVi ? 'Làm mới' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {/* MODE 1: RESOURCE TELEMETRY (7 DAYS) */}
      {mode === 'metrics' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white p-3.5 rounded-xl border border-slate-200">
              <div className="text-[10px] font-bold uppercase text-slate-400">
                {isVi ? `CPU Trung Bình (${range})` : `Avg CPU (${range})`}
              </div>
              <div className="text-xl font-extrabold text-slate-900 mt-1">{stats.avgCpu}%</div>
              <div className="text-[10px] text-slate-500 mt-0.5">{storageEngine}</div>
            </div>
            <div className="bg-white p-3.5 rounded-xl border border-slate-200">
              <div className="text-[10px] font-bold uppercase text-slate-400">
                {isVi ? `Đỉnh CPU (${range})` : `Peak CPU (${range})`}
              </div>
              <div className="text-xl font-extrabold text-[#F26522] mt-1">{stats.peakCpu}%</div>
              <div className="text-[10px] text-slate-500 mt-0.5 truncate">{selectedContainer?.name}</div>
            </div>
            <div className="bg-white p-3.5 rounded-xl border border-slate-200">
              <div className="text-[10px] font-bold uppercase text-slate-400">
                {isVi ? `RAM Trung Bình (${range})` : `Avg Memory (${range})`}
              </div>
              <div className="text-xl font-extrabold text-indigo-600 mt-1">{stats.avgMemMb} MB</div>
              <div className="text-[10px] text-slate-500 mt-0.5">{historySeries.length} samples</div>
            </div>
            <div className="bg-white p-3.5 rounded-xl border border-slate-200">
              <div className="text-[10px] font-bold uppercase text-slate-400">
                {isVi ? `Đỉnh RAM (${range})` : `Peak Memory (${range})`}
              </div>
              <div className="text-xl font-extrabold text-emerald-600 mt-1">{stats.peakMemMb} MB</div>
              <div className="text-[10px] text-slate-500 mt-0.5">Retention: 7d</div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <ObservabilityChart
              title={`CPU Utilization — ${selectedContainer?.name || ''}`}
              subtitle={isVi ? 'Bấm vào điểm bất kỳ trên biểu đồ để AI chẩn đoán nguyên nhân' : 'Click any point on chart to ask AI why CPU spiked'}
              points={formattedHistorySeries}
              series={[{ key: 'cpuPct', label: 'CPU', color: '#F26522', fill: true }]}
              unit="%"
              tzLabel={tzShort}
              diagnoseBtnLabel={isVi ? 'Chẩn đoán Peak' : 'AI Diagnose Peak'}
              onSelectPoint={(pt) => {
                const when = pt.ts ? formatTsInTimezone(pt.ts, timezone, 'full') : pt.label;
                triggerAiDiagnosis(
                  isVi
                    ? `Phân tích & chẩn đoán nguyên nhân tại thời điểm ${when} (${tzShort}) khi container "${selectedContainer?.name}" có mức CPU ${pt.cpuPct}% (RAM ${pt.memMb}MB, trung bình CPU ${stats.avgCpu}%). Hãy đọc log gần nhất và HTTP traffic để tìm nguyên nhân gốc & đề xuất cách tối ưu.`
                    : `Diagnose why container "${selectedContainer?.name}" hit CPU ${pt.cpuPct}% (RAM ${pt.memMb}MB, avg CPU ${stats.avgCpu}%) at ${when} (${tzShort}). Inspect recent logs and HTTP traffic for root cause and mitigation.`
                );
              }}
              onDiagnosePeak={() => {
                const peak = formattedHistorySeries.reduce((best, cur) => (cur.cpuPct > best.cpuPct ? cur : best), formattedHistorySeries[0]);
                if (!peak) return;
                const when = peak.ts ? formatTsInTimezone(peak.ts, timezone, 'full') : peak.label;
                triggerAiDiagnosis(
                  isVi
                    ? `Chẩn đoán điểm đỉnh CPU cao nhất (${peak.cpuPct}%) của container "${selectedContainer?.name}" lúc ${when} (${tzShort}) (trung bình ${stats.avgCpu}%). Kiểm tra log & HTTP requests để giải thích vì sao CPU tăng đột biến.`
                    : `Diagnose the highest CPU peak (${peak.cpuPct}%) on "${selectedContainer?.name}" at ${when} (${tzShort}) (avg ${stats.avgCpu}%). Check logs & HTTP traffic for root cause.`
                );
              }}
              emptyText={isVi ? 'Đang thu thập dữ liệu mẫu (mỗi 60 giây)...' : 'Collecting 60s telemetry samples...'}
            />
            <ObservabilityChart
              title={`Memory Footprint — ${selectedContainer?.name || ''}`}
              subtitle={isVi ? 'Bấm vào điểm bất kỳ để AI kiểm tra rò rỉ / tăng RAM' : 'Click any point to ask AI about memory spikes'}
              points={formattedHistorySeries}
              series={[{ key: 'memMb', label: 'RAM', color: '#6366F1', fill: true }]}
              unit=" MB"
              tzLabel={tzShort}
              diagnoseBtnLabel={isVi ? 'Chẩn đoán RAM' : 'AI Diagnose RAM'}
              onSelectPoint={(pt) => {
                const when = pt.ts ? formatTsInTimezone(pt.ts, timezone, 'full') : pt.label;
                triggerAiDiagnosis(
                  isVi
                    ? `Phân tích mức sử dụng RAM ${pt.memMb}MB của container "${selectedContainer?.name}" lúc ${when} (${tzShort}) (Peak ${stats.peakMemMb}MB, Avg ${stats.avgMemMb}MB). Kiểm tra xem có dấu hiệu memory leak hoặc tải bất thường không.`
                    : `Analyze memory usage of ${pt.memMb}MB on "${selectedContainer?.name}" at ${when} (${tzShort}) (Peak ${stats.peakMemMb}MB, Avg ${stats.avgMemMb}MB). Check for leaks or traffic spikes.`
                );
              }}
              onDiagnosePeak={() => {
                const peak = formattedHistorySeries.reduce((best, cur) => (cur.memMb > best.memMb ? cur : best), formattedHistorySeries[0]);
                if (!peak) return;
                const when = peak.ts ? formatTsInTimezone(peak.ts, timezone, 'full') : peak.label;
                triggerAiDiagnosis(
                  isVi
                    ? `Chẩn đoán đỉnh RAM cao nhất (${peak.memMb}MB) của container "${selectedContainer?.name}" lúc ${when} (${tzShort}). Kiểm tra log & metrics để đánh giá nguy cơ OOM.`
                    : `Diagnose peak RAM (${peak.memMb}MB) on "${selectedContainer?.name}" at ${when} (${tzShort}) and evaluate OOM risk.`
                );
              }}
              emptyText={isVi ? 'Đang thu thập dữ liệu mẫu (mỗi 60 giây)...' : 'Collecting 60s telemetry samples...'}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
              <div className="text-xs font-extrabold text-slate-900 mb-3">
                {isVi ? 'Đỉnh tải CPU theo từng ngày (7 ngày)' : 'Daily CPU Peak (7d)'}
              </div>
              {dailyBars.length === 0 ? (
                <div className="h-36 flex items-center justify-center text-xs text-slate-400">
                  {isVi ? 'Chưa có dữ liệu theo ngày' : 'No daily data yet'}
                </div>
              ) : (
                <div className="h-40 flex items-end justify-around gap-2 pt-4 px-2">
                  {dailyBars.map((d) => {
                    const maxP = Math.max(10, ...dailyBars.map((x) => x.peakCpu));
                    const hPct = Math.max(8, Math.round((d.peakCpu / maxP) * 100));
                    return (
                      <div key={d.day} className="flex-1 flex flex-col items-center gap-1 h-full justify-end">
                        <span className="text-[10px] font-mono font-bold text-[#F26522]">{d.peakCpu}%</span>
                        <div className="w-full max-w-[36px] bg-slate-100 rounded-t-lg h-28 flex items-end overflow-hidden">
                          <div
                            className="w-full bg-gradient-to-t from-[#F26522] to-amber-400 rounded-t-lg transition-all"
                            style={{ height: `${hPct}%` }}
                            title={`${d.day}: Peak ${d.peakCpu}%, Avg ${d.avgCpu}%, Peak RAM ${d.peakMemMb}MB`}
                          />
                        </div>
                        <span className="text-[10px] font-mono text-slate-500">{d.day}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
              <div className="text-xs font-extrabold text-slate-900 mb-3">
                {isVi ? `Phân bổ tài nguyên theo Container (${range})` : `Resource Breakdown by Container (${range})`}
              </div>
              {summaryContainers.length === 0 ? (
                <div className="h-36 flex items-center justify-center text-xs text-slate-400">
                  {isVi ? 'Đang thu thập mẫu đầu tiên...' : 'Collecting initial samples...'}
                </div>
              ) : (
                <div className="space-y-2.5 max-h-44 overflow-y-auto pr-1">
                  {summaryContainers.slice(0, 8).map((c) => {
                    const maxMem = Math.max(10, ...summaryContainers.map((x) => x.avgMemMb));
                    const wPct = Math.max(4, Math.round((c.avgMemMb / maxMem) * 100));
                    return (
                      <div key={c.name} onClick={() => setSelectedName(c.name)} className="cursor-pointer group">
                        <div className="flex items-center justify-between text-[11px] mb-1">
                          <span className="font-bold text-slate-800 group-hover:text-[#F26522] truncate max-w-[180px]">
                            {c.name}
                          </span>
                          <span className="font-mono text-slate-500">
                            CPU <strong className="text-[#F26522]">{c.avgCpu}%</strong> • RAM{' '}
                            <strong className="text-indigo-600">{c.avgMemMb}MB</strong>
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-[#F26522]"
                            style={{ width: `${wPct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODE 2: HTTP LATENCY (P50 / P95 / P99), THROUGHPUT & AVAILABILITY */}
      {mode === 'http' && (
        <div className="space-y-4">
          {!httpData || httpData.totalRequests === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-8 text-center space-y-2">
              <Globe className="w-8 h-8 text-slate-400 mx-auto" />
              <div className="text-sm font-bold text-slate-800">
                {isVi
                  ? `Chưa phát hiện HTTP access log trong "${selectedContainer?.name}" (${httpSince})`
                  : `No HTTP access logs detected in "${selectedContainer?.name}" (${httpSince})`}
              </div>
              <p className="text-xs text-slate-500 max-w-lg mx-auto">
                {isVi
                  ? 'Chọn container backend / API / Nginx (ví dụ hrm_backend_develop, hrm_backend_prod) để xem Latency P50/P95/P99, Throughput, Availability/Downtime và Top Endpoints.'
                  : 'Select an API / backend / Nginx container to inspect P50/P95/P99 latency, throughput, availability, and top endpoints.'}
              </p>
            </div>
          ) : (
            <>
              {/* SRE Golden Signals KPI Row: Throughput, Availability/Downtime, Latency P50/P95/P99, Errors */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="bg-white p-3.5 rounded-xl border border-slate-200">
                  <div className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1">
                    <Zap className="w-3 h-3 text-[#F26522]" />
                    <span>Throughput</span>
                  </div>
                  <div className="text-xl font-extrabold text-slate-900 mt-1">
                    {httpData.throughputRpm} <span className="text-xs font-semibold text-slate-400">req/min</span>
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    {httpData.totalRequests} requests ({httpSince})
                  </div>
                </div>

                <div className="bg-white p-3.5 rounded-xl border border-slate-200">
                  <div className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                    <span>Availability & Downtime</span>
                  </div>
                  <div className="text-xl font-extrabold text-emerald-600 mt-1">{httpData.availabilityPct}%</div>
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    Downtime (5xx): <strong className={httpData.downtimeMinutes > 0 ? 'text-rose-500' : 'text-emerald-600'}>{httpData.downtimeMinutes}m</strong>
                  </div>
                </div>

                <div className="bg-white p-3.5 rounded-xl border border-slate-200">
                  <div className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1">
                    <Clock className="w-3 h-3 text-indigo-500" />
                    <span>{isVi ? 'Tốc độ phản hồi (P50 / P95 / P99)' : 'Response Latency (P50 / P95 / P99)'}</span>
                  </div>
                  <div className="text-base font-extrabold text-slate-900 mt-1.5 font-mono flex items-center gap-1.5 flex-wrap">
                    <span className="text-emerald-600" title={isVi ? 'P50: 50% request nhanh hơn mức này (tốc độ thông thường)' : 'P50: Median latency'}>
                      {httpData.p50DurationMs}ms
                    </span>
                    <span className="text-slate-300">/</span>
                    <span className="text-amber-500" title={isVi ? 'P95: 95% request nhanh hơn mức này' : 'P95: 95th percentile'}>
                      {httpData.p95DurationMs}ms
                    </span>
                    <span className="text-slate-300">/</span>
                    <span className="text-rose-500" title={isVi ? 'P99: 1% request chậm nhất (điểm nghẽn)' : 'P99: Worst 1% tail latency'}>
                      {httpData.p99DurationMs}ms
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    {isVi
                      ? `TB: ${httpData.avgDurationMs}ms • P50 thường, P99 chậm nhất`
                      : `Avg: ${httpData.avgDurationMs}ms • P50 typical, P99 tail`}
                  </div>
                </div>

                <div className="bg-white p-3.5 rounded-xl border border-slate-200">
                  <div className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3 text-amber-500" />
                    <span>Error Rate (4xx / 5xx)</span>
                  </div>
                  <div className="text-xl font-extrabold text-rose-600 mt-1">{httpData.errorRatePct}%</div>
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    4xx: <strong>{httpData.statusBuckets.s4xx}</strong> • 5xx: <strong>{httpData.statusBuckets.s5xx}</strong>
                  </div>
                </div>
              </div>

              {/* Availability / Downtime Heartbeat Strip */}
              <div className="bg-white px-4 py-3 rounded-xl border border-slate-200 shadow-2xs flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs font-extrabold text-slate-800">
                  <Activity className="w-3.5 h-3.5 text-emerald-500" />
                  <span>{isVi ? 'Trạng thái Sẵn sàng & Downtime theo khung giờ' : 'Availability & Downtime Strip'}</span>
                </div>
                <div className="flex items-center gap-1 flex-1 max-w-md">
                  {httpData.timeline.map((b, i) => (
                    <div
                      key={i}
                      title={`${b.label} — ${b.hasDowntime ? 'Downtime / 5xx spike' : 'Healthy'} (${b.total} reqs, 5xx: ${b.err5xx})`}
                      className={`h-5 flex-1 rounded-sm transition-all ${
                        b.hasDowntime
                          ? 'bg-rose-500'
                          : b.err5xx > 0
                          ? 'bg-amber-400'
                          : 'bg-emerald-500'
                      }`}
                    />
                  ))}
                </div>
                <span className="text-[11px] font-mono font-bold text-emerald-600">{httpData.availabilityPct}% SLA</span>
              </div>

              {/* Grafana-Style Multi-Series Latency (P50 / P95 / P99) + Throughput Chart */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <ObservabilityChart
                  title="Latency Percentiles (P50 / P95 / P99)"
                  subtitle={isVi ? 'Bấm vào mốc thời gian bất kỳ để AI giải thích vì sao chậm' : 'Click any timestamp to diagnose latency spikes'}
                  points={formattedHttpTimeline}
                  series={[
                    { key: 'p99Ms', label: 'P99', color: '#F43F5E', fill: false },
                    { key: 'p95Ms', label: 'P95', color: '#F59E0B', fill: false },
                    { key: 'p50Ms', label: 'P50', color: '#10B981', fill: true },
                  ]}
                  unit="ms"
                  tzLabel={tzShort}
                  diagnoseBtnLabel={isVi ? 'Chẩn đoán P99' : 'AI Diagnose P99'}
                  onSelectPoint={(pt) => {
                    const when = pt.ts ? formatTsInTimezone(pt.ts, timezone, 'full') : pt.label;
                    triggerAiDiagnosis(
                      isVi
                        ? `Tại mốc ${when} (${tzShort}), container "${selectedContainer?.name}" có độ trễ P50=${pt.p50Ms}ms, P95=${pt.p95Ms}ms, P99=${pt.p99Ms}ms (${pt.total} requests, 4xx=${pt.warn4xx}, 5xx=${pt.err5xx}). Hãy phân tích endpoint nào gây chậm và nguyên nhân gốc.`
                        : `At ${when} (${tzShort}), "${selectedContainer?.name}" had P50=${pt.p50Ms}ms, P95=${pt.p95Ms}ms, P99=${pt.p99Ms}ms (${pt.total} reqs, 4xx=${pt.warn4xx}, 5xx=${pt.err5xx}). Identify the slow endpoints and root cause.`
                    );
                  }}
                  onDiagnosePeak={() => {
                    const peak = formattedHttpTimeline.reduce((best, cur) => (cur.p99Ms > best.p99Ms ? cur : best), formattedHttpTimeline[0]);
                    if (!peak) return;
                    const when = peak.ts ? formatTsInTimezone(peak.ts, timezone, 'full') : peak.label;
                    triggerAiDiagnosis(
                      isVi
                        ? `Chẩn đoán điểm đỉnh Latency P99 cao nhất (${peak.p99Ms}ms) của "${selectedContainer?.name}" lúc ${when} (${tzShort}). Endpoint nào gây chậm nhất và nên tối ưu ra sao?`
                        : `Diagnose the highest P99 latency spike (${peak.p99Ms}ms) on "${selectedContainer?.name}" at ${when} (${tzShort}). Which endpoints are slowest?`
                    );
                  }}
                  emptyText={isVi ? 'Không có dữ liệu độ trễ' : 'No latency data'}
                />

                <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs flex flex-col justify-between">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <div>
                      <div className="text-xs font-extrabold text-slate-900 flex items-center gap-2">
                        <span>HTTP Throughput & Status Distribution</span>
                        <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 border border-slate-200">
                          🌐 {tzShort}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {httpData.throughputRpm} req/min avg • {isVi ? 'Bấm vào cột bất kỳ để AI phân tích' : 'Click any bar to diagnose'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 text-[10px] font-bold">
                      <span className="text-emerald-600">■ 2xx</span>
                      <span className="text-amber-500">■ 4xx</span>
                      <span className="text-rose-500">■ 5xx</span>
                    </div>
                  </div>
                  <div className="h-44 flex items-end gap-1.5 pt-3">
                    {formattedHttpTimeline.map((b, i) => {
                      const total = b.ok2xx + b.warn4xx + b.err5xx;
                      const maxT = Math.max(1, ...formattedHttpTimeline.map((x) => x.ok2xx + x.warn4xx + x.err5xx));
                      const hPct = Math.max(5, Math.round((total / maxT) * 100));
                      const okShare = total ? (b.ok2xx / total) * 100 : 0;
                      const wShare = total ? (b.warn4xx / total) * 100 : 0;
                      const eShare = total ? (b.err5xx / total) * 100 : 0;
                      return (
                        <div
                          key={i}
                          onClick={() => {
                            const when = b.ts ? formatTsInTimezone(b.ts, timezone, 'full') : b.label;
                            triggerAiDiagnosis(
                              isVi
                                ? `Phân tích lưu lượng HTTP lúc ${when} (${tzShort}) trên container "${selectedContainer?.name}": tổng ${total} requests (${b.rpm} req/min), gồm 2xx=${b.ok2xx}, 4xx=${b.warn4xx}, 5xx=${b.err5xx}. Cho biết endpoint nào được gọi nhiều nhất, có bot quét hay lỗi hệ thống không?`
                                : `Analyze HTTP traffic spike at ${when} (${tzShort}) on "${selectedContainer?.name}": ${total} reqs (${b.rpm} rpm), 2xx=${b.ok2xx}, 4xx=${b.warn4xx}, 5xx=${b.err5xx}. What caused this spike?`
                            );
                          }}
                          className="flex-1 flex flex-col items-center gap-1 h-full justify-end cursor-pointer"
                        >
                          <div
                            className="w-full rounded-t overflow-hidden flex flex-col-reverse hover:opacity-80 transition"
                            style={{ height: `${hPct}%` }}
                            title={`${b.label} (${tzShort}): ${total} req (${b.rpm} rpm) | 2xx:${b.ok2xx}, 4xx:${b.warn4xx}, 5xx:${b.err5xx} — Click để AI phân tích`}
                          >
                            {okShare > 0 && <div className="bg-emerald-500 w-full" style={{ height: `${okShare}%` }} />}
                            {wShare > 0 && <div className="bg-amber-400 w-full" style={{ height: `${wShare}%` }} />}
                            {eShare > 0 && <div className="bg-rose-500 w-full" style={{ height: `${eShare}%` }} />}
                          </div>
                          {i % Math.max(1, Math.floor(formattedHttpTimeline.length / 5)) === 0 && (
                            <span className="text-[9px] font-mono text-slate-400">{b.label}</span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Top Endpoints Table (Paginated) + Top Client IPs */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div className="lg:col-span-8 bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
                  <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                    <span className="text-xs font-extrabold text-slate-900">
                      Top Endpoints ({httpData.topEndpoints.length})
                    </span>
                    {totalEpPages > 1 && (
                      <div className="flex items-center gap-1.5 text-[11px] font-bold">
                        <button
                          onClick={() => setEpPage((p) => Math.max(1, p - 1))}
                          disabled={epPage <= 1}
                          className="p-1 rounded bg-slate-100 hover:bg-slate-200 disabled:opacity-40 cursor-pointer"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                        </button>
                        <span className="text-slate-600">
                          {epPage} / {totalEpPages}
                        </span>
                        <button
                          onClick={() => setEpPage((p) => Math.min(totalEpPages, p + 1))}
                          disabled={epPage >= totalEpPages}
                          className="p-1 rounded bg-slate-100 hover:bg-slate-200 disabled:opacity-40 cursor-pointer"
                        >
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-[10px] uppercase text-slate-400">
                        <tr>
                          <th className="px-3.5 py-2">Endpoint</th>
                          <th className="px-3 py-2 text-right">Calls</th>
                          <th className="px-3 py-2 text-right">Avg / Max</th>
                          <th className="px-3 py-2 text-right">4xx / 5xx</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {pagedEndpoints.map((ep, idx) => (
                          <tr key={`${ep.method}-${ep.path}-${idx}`} className="hover:bg-slate-50">
                            <td className="px-3.5 py-2 font-mono text-[11px] max-w-[280px] truncate">
                              <span
                                className={`inline-block px-1.5 py-0.5 rounded text-[9px] font-extrabold mr-1.5 ${
                                  ep.method === 'GET'
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : ep.method === 'POST'
                                    ? 'bg-indigo-50 text-indigo-700'
                                    : ep.method === 'DELETE'
                                    ? 'bg-rose-50 text-rose-700'
                                    : 'bg-amber-50 text-amber-700'
                                }`}
                              >
                                {ep.method}
                              </span>
                              <span className="text-slate-800" title={ep.path}>
                                {ep.path}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-right font-extrabold text-slate-900">{ep.count}</td>
                            <td className="px-3 py-2 text-right font-mono text-[11px] text-slate-600">
                              {ep.avgMs !== null ? `${ep.avgMs}ms / ${ep.maxMs}ms` : '—'}
                            </td>
                            <td className="px-3 py-2 text-right font-mono text-[11px]">
                              <span className={ep.err4xx > 0 ? 'text-amber-600 font-bold' : 'text-slate-400'}>
                                {ep.err4xx}
                              </span>
                              <span className="text-slate-300 mx-1">/</span>
                              <span className={ep.err5xx > 0 ? 'text-rose-600 font-bold' : 'text-slate-400'}>
                                {ep.err5xx}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
                  <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                    <span className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                      <ShieldAlert className="w-3.5 h-3.5 text-[#F26522]" />
                      <span>{isVi ? 'Top Client IPs & Quét Bot' : 'Top Client IPs & Scanners'}</span>
                    </span>
                  </div>
                  <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
                    {httpData.topIps.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-400">
                        {isVi ? 'Log không chứa trường IP' : 'No IP addresses found in logs'}
                      </div>
                    ) : (
                      httpData.topIps.map((item) => (
                        <div key={item.ip} className="px-3.5 py-2 flex items-center justify-between text-xs">
                          <div className="min-w-0">
                            <div className="font-mono font-bold text-slate-800 flex items-center gap-1.5">
                              <span>{item.ip}</span>
                              {item.suspicious && (
                                <span className="px-1.5 py-0.5 rounded bg-rose-50 text-rose-600 border border-rose-200 text-[9px] font-extrabold">
                                  SCANNER
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              4xx: {item.err4xx} • 5xx: {item.err5xx}
                            </div>
                          </div>
                          <span className="font-extrabold text-slate-900">{item.count}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
