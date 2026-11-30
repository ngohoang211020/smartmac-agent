import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Globe,
  RefreshCw,
  ShieldAlert,
  Clock,
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import type { Lang } from '../i18n';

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

interface HttpAnalyticsData {
  ok: boolean;
  scannedLines?: number;
  totalRequests: number;
  statusBuckets: { s2xx: number; s3xx: number; s4xx: number; s5xx: number };
  avgDurationMs: number;
  p95DurationMs: number;
  errorRatePct: number;
  timeline: Array<{ label: string; ok2xx: number; warn4xx: number; err5xx: number; avgMs: number }>;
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
  recentRequests: Array<{ ts: number; method: string; path: string; status: number; durationMs: number | null; ip: string }>;
}

function SvgLineChart({
  points,
  valueKey,
  color,
  unit,
  title,
}: {
  points: Array<{ label: string; [k: string]: any }>;
  valueKey: string;
  color: string;
  unit: string;
  title: string;
}) {
  const width = 540;
  const height = 160;
  const padX = 36;
  const padY = 18;

  if (!points || points.length === 0) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-4">
        <div className="text-xs font-extrabold text-slate-800 mb-2">{title}</div>
        <div className="h-36 flex items-center justify-center text-xs text-slate-400">
          Chưa đủ dữ liệu mẫu (hệ thống tự ghi mẫu mỗi 60 giây)
        </div>
      </div>
    );
  }

  const values = points.map((p) => Number(p[valueKey]) || 0);
  const maxVal = Math.max(1, ...values) * 1.15;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const coords = values.map((v, i) => {
    const x = padX + (points.length === 1 ? innerW / 2 : (i / (points.length - 1)) * innerW);
    const y = padY + innerH - (v / maxVal) * innerH;
    return { x, y, v, label: points[i].label };
  });

  const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(padY + innerH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padY + innerH).toFixed(1)} Z`;
  const gradId = `grad-${valueKey}-${color.replace(/[^a-zA-Z0-9]/g, '')}`;

  const yTicks = [0, 0.5, 1].map((ratio) => ({
    y: padY + innerH - ratio * innerH,
    label: `${Math.round(maxVal * ratio * 10) / 10}${unit}`,
  }));

  const firstLabel = points[0]?.label || '';
  const midLabel = points[Math.floor(points.length / 2)]?.label || '';
  const lastLabel = points[points.length - 1]?.label || '';

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs font-extrabold text-slate-900">{title}</span>
        <span className="text-[11px] font-mono font-bold" style={{ color }}>
          Now: {values[values.length - 1]}
          {unit}
        </span>
      </div>
      <svg viewBox={`0 0 ${width} ${height + 18}`} className="w-full h-44 overflow-visible">
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.28" />
            <stop offset="100%" stopColor={color} stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {yTicks.map((t, i) => (
          <g key={i}>
            <line x1={padX} y1={t.y} x2={width - padX} y2={t.y} stroke="#cbd5e1" strokeOpacity="0.35" strokeDasharray="3 3" />
            <text x={padX - 4} y={t.y + 3} textAnchor="end" fontSize="9" fill="#94a3b8">
              {t.label}
            </text>
          </g>
        ))}
        <path d={areaPath} fill={`url(#${gradId})`} />
        <path d={linePath} fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        {coords.length <= 24 &&
          coords.map((c, i) => (
            <circle key={i} cx={c.x} cy={c.y} r="2.5" fill={color}>
              <title>{`${c.label}: ${c.v}${unit}`}</title>
            </circle>
          ))}
        <text x={padX} y={height + 12} fontSize="9" fill="#94a3b8" textAnchor="start">
          {firstLabel}
        </text>
        <text x={width / 2} y={height + 12} fontSize="9" fill="#94a3b8" textAnchor="middle">
          {midLabel}
        </text>
        <text x={width - padX} y={height + 12} fontSize="9" fill="#94a3b8" textAnchor="end">
          {lastLabel}
        </text>
      </svg>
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

  const [loadingMetrics, setLoadingMetrics] = useState(false);
  const [historySeries, setHistorySeries] = useState<MetricPoint[]>([]);
  const [dailyBars, setDailyBars] = useState<DailyBar[]>([]);
  const [stats, setStats] = useState({ avgCpu: 0, peakCpu: 0, avgMemMb: 0, peakMemMb: 0 });
  const [storageEngine, setStorageEngine] = useState('sqlite (7-day retention)');
  const [summaryContainers, setSummaryContainers] = useState<SummaryContainer[]>([]);

  const [loadingHttp, setLoadingHttp] = useState(false);
  const [httpData, setHttpData] = useState<HttpAnalyticsData | null>(null);
  const [epPage, setEpPage] = useState(1);
  const EP_PER_PAGE = 10;

  // Auto-select first running container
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
              <span>{isVi ? 'Biểu đồ CPU / RAM (7 Ngày)' : '7-Day CPU / RAM Charts'}</span>
            </button>
            <button
              onClick={() => setMode('http')}
              className={`px-3 py-1.5 rounded-md flex items-center gap-1.5 cursor-pointer transition ${
                mode === 'http' ? 'bg-white text-[#F26522] shadow-2xs' : 'text-slate-600'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{isVi ? 'HTTP Requests & Endpoints' : 'HTTP Requests & Endpoints'}</span>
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

      {/* MODE 1: 7-DAY METRICS LINE + BAR CHARTS */}
      {mode === 'metrics' && (
        <div className="space-y-4">
          {/* KPI Summary Row */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white p-3.5 rounded-xl border border-slate-200">
              <div className="text-[10px] font-bold uppercase text-slate-400">
                {isVi ? `CPU Trung Bình (${range})` : `Avg CPU (${range})`}
              </div>
              <div className="text-xl font-extrabold text-slate-900 mt-1">{stats.avgCpu}%</div>
              <div className="text-[10px] text-slate-500 mt-0.5">Storage: {storageEngine}</div>
            </div>
            <div className="bg-white p-3.5 rounded-xl border border-slate-200">
              <div className="text-[10px] font-bold uppercase text-slate-400">
                {isVi ? `Đỉnh CPU (${range})` : `Peak CPU (${range})`}
              </div>
              <div className="text-xl font-extrabold text-[#F26522] mt-1">{stats.peakCpu}%</div>
              <div className="text-[10px] text-slate-500 mt-0.5">{selectedContainer?.name}</div>
            </div>
            <div className="bg-white p-3.5 rounded-xl border border-slate-200">
              <div className="text-[10px] font-bold uppercase text-slate-400">
                {isVi ? `RAM Trung Bình (${range})` : `Avg RAM (${range})`}
              </div>
              <div className="text-xl font-extrabold text-indigo-600 mt-1">{stats.avgMemMb} MB</div>
              <div className="text-[10px] text-slate-500 mt-0.5">{historySeries.length} điểm dữ liệu</div>
            </div>
            <div className="bg-white p-3.5 rounded-xl border border-slate-200">
              <div className="text-[10px] font-bold uppercase text-slate-400">
                {isVi ? `Đỉnh RAM (${range})` : `Peak RAM (${range})`}
              </div>
              <div className="text-xl font-extrabold text-emerald-600 mt-1">{stats.peakMemMb} MB</div>
              <div className="text-[10px] text-slate-500 mt-0.5">Auto-retention: 7 ngày</div>
            </div>
          </div>

          {/* Line Charts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <SvgLineChart
              points={historySeries}
              valueKey="cpuPct"
              color="#F26522"
              unit="%"
              title={isVi ? `Biểu đồ đường CPU % — ${selectedContainer?.name || ''}` : `CPU % Line Chart — ${selectedContainer?.name || ''}`}
            />
            <SvgLineChart
              points={historySeries}
              valueKey="memMb"
              color="#6366F1"
              unit=" MB"
              title={isVi ? `Biểu đồ đường RAM (MB) — ${selectedContainer?.name || ''}` : `RAM (MB) Line Chart — ${selectedContainer?.name || ''}`}
            />
          </div>

          {/* Bar Charts Row: Daily Peaks + Top Containers Comparison */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Daily Peak CPU Bar Chart */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
              <div className="text-xs font-extrabold text-slate-900 mb-3">
                {isVi ? 'Biểu đồ cột: Đỉnh CPU theo từng ngày (7 ngày)' : 'Bar Chart: Daily Peak CPU (Up to 7 Days)'}
              </div>
              {dailyBars.length === 0 ? (
                <div className="h-36 flex items-center justify-center text-xs text-slate-400">
                  {isVi ? 'Chưa có dữ liệu theo ngày' : 'No daily data yet'}
                </div>
              ) : (
                <div className="h-40 flex items-end justify-around gap-2 pt-4 px-2">
                  {dailyBars.map((d) => {
                    const maxP = Math.max(10, ...dailyBars.map((x) => x.peakCpu));
                    const hPct = Math.max(6, Math.round((d.peakCpu / maxP) * 100));
                    return (
                      <div key={d.day} className="flex-1 flex flex-col items-center gap-1 h-full justify-end">
                        <span className="text-[10px] font-bold text-[#F26522]">{d.peakCpu}%</span>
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

            {/* Top Containers Horizontal Bar Chart */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
              <div className="text-xs font-extrabold text-slate-900 mb-3">
                {isVi ? `So sánh tài nguyên Top Containers (${range})` : `Top Containers Resource Comparison (${range})`}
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
                      <div
                        key={c.name}
                        onClick={() => setSelectedName(c.name)}
                        className="cursor-pointer group"
                      >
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

      {/* MODE 2: HTTP REQUESTS & ENDPOINT ANALYTICS */}
      {mode === 'http' && (
        <div className="space-y-4">
          {!httpData || httpData.totalRequests === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-8 text-center space-y-2">
              <Globe className="w-8 h-8 text-slate-400 mx-auto" />
              <div className="text-sm font-bold text-slate-800">
                {isVi
                  ? `Không tìm thấy HTTP request log trong "${selectedContainer?.name}" (${httpSince})`
                  : `No HTTP request logs detected in "${selectedContainer?.name}" (${httpSince})`}
              </div>
              <p className="text-xs text-slate-500 max-w-lg mx-auto">
                {isVi
                  ? 'Hãy chọn container backend / API / Nginx (ví dụ hrm_backend_develop, hrm_backend_prod) có ghi access log HTTP để xem thống kê endpoint, mã lỗi 2xx/4xx/5xx, độ trễ và IP truy cập.'
                  : 'Select a backend / API / Nginx container that outputs HTTP access logs to view endpoint counts, status codes, latency, and client IPs.'}
              </p>
            </div>
          ) : (
            <>
              {/* HTTP KPI Row */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="bg-white p-3.5 rounded-xl border border-slate-200">
                  <div className="text-[10px] font-bold uppercase text-slate-400">
                    {isVi ? 'Tổng HTTP Requests' : 'Total HTTP Requests'}
                  </div>
                  <div className="text-xl font-extrabold text-slate-900 mt-1">{httpData.totalRequests}</div>
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    {isVi ? `Quét từ ${httpData.scannedLines || 0} dòng log` : `Parsed from ${httpData.scannedLines || 0} log lines`}
                  </div>
                </div>
                <div className="bg-white p-3.5 rounded-xl border border-slate-200">
                  <div className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                    <span>2xx / 3xx OK</span>
                  </div>
                  <div className="text-xl font-extrabold text-emerald-600 mt-1">
                    {httpData.statusBuckets.s2xx + httpData.statusBuckets.s3xx}
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    2xx: {httpData.statusBuckets.s2xx} • 3xx: {httpData.statusBuckets.s3xx}
                  </div>
                </div>
                <div className="bg-white p-3.5 rounded-xl border border-slate-200">
                  <div className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3 text-amber-500" />
                    <span>4xx / 5xx Errors</span>
                  </div>
                  <div className="text-xl font-extrabold text-rose-600 mt-1">
                    {httpData.statusBuckets.s4xx + httpData.statusBuckets.s5xx}{' '}
                    <span className="text-xs font-bold">({httpData.errorRatePct}%)</span>
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    4xx: {httpData.statusBuckets.s4xx} • 5xx: {httpData.statusBuckets.s5xx}
                  </div>
                </div>
                <div className="bg-white p-3.5 rounded-xl border border-slate-200">
                  <div className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1">
                    <Clock className="w-3 h-3 text-indigo-500" />
                    <span>Avg / P95 Latency</span>
                  </div>
                  <div className="text-xl font-extrabold text-indigo-600 mt-1">
                    {httpData.avgDurationMs}ms{' '}
                    <span className="text-xs text-slate-400">/ {httpData.p95DurationMs}ms</span>
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    {isVi ? 'Đo trực tiếp từ log duration' : 'Measured from log duration'}
                  </div>
                </div>
              </div>

              {/* HTTP Stacked Bar Chart + Latency Line Chart */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-xs font-extrabold text-slate-900">
                      {isVi ? 'Lưu lượng HTTP theo thời gian (2xx / 4xx / 5xx)' : 'HTTP Traffic Over Time (2xx / 4xx / 5xx)'}
                    </span>
                    <div className="flex items-center gap-2 text-[10px] font-bold">
                      <span className="text-emerald-600">■ 2xx</span>
                      <span className="text-amber-500">■ 4xx</span>
                      <span className="text-rose-500">■ 5xx</span>
                    </div>
                  </div>
                  <div className="h-40 flex items-end gap-1.5 pt-2">
                    {httpData.timeline.map((b, i) => {
                      const total = b.ok2xx + b.warn4xx + b.err5xx;
                      const maxT = Math.max(1, ...httpData.timeline.map((x) => x.ok2xx + x.warn4xx + x.err5xx));
                      const hPct = Math.max(4, Math.round((total / maxT) * 100));
                      const okShare = total ? (b.ok2xx / total) * 100 : 0;
                      const wShare = total ? (b.warn4xx / total) * 100 : 0;
                      const eShare = total ? (b.err5xx / total) * 100 : 0;
                      return (
                        <div key={i} className="flex-1 flex flex-col items-center gap-1 h-full justify-end">
                          <div
                            className="w-full rounded-t overflow-hidden flex flex-col-reverse"
                            style={{ height: `${hPct}%` }}
                            title={`${b.label}: ${total} req (2xx:${b.ok2xx}, 4xx:${b.warn4xx}, 5xx:${b.err5xx})`}
                          >
                            {okShare > 0 && <div className="bg-emerald-500 w-full" style={{ height: `${okShare}%` }} />}
                            {wShare > 0 && <div className="bg-amber-400 w-full" style={{ height: `${wShare}%` }} />}
                            {eShare > 0 && <div className="bg-rose-500 w-full" style={{ height: `${eShare}%` }} />}
                          </div>
                          {i % Math.max(1, Math.floor(httpData.timeline.length / 5)) === 0 && (
                            <span className="text-[9px] font-mono text-slate-400">{b.label}</span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                <SvgLineChart
                  points={httpData.timeline}
                  valueKey="avgMs"
                  color="#10B981"
                  unit="ms"
                  title={isVi ? 'Biểu đồ đường Độ trễ HTTP (Avg ms)' : 'HTTP Response Latency Line Chart (Avg ms)'}
                />
              </div>

              {/* Top Endpoints Table (with Pagination) + Top Client IPs */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div className="lg:col-span-8 bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
                  <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                    <span className="text-xs font-extrabold text-slate-900">
                      {isVi
                        ? `Top Endpoints (${httpData.topEndpoints.length})`
                        : `Top Endpoints (${httpData.topEndpoints.length})`}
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

                {/* Top Client IPs + Scanner Detection */}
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
