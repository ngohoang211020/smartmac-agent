import React, { useState, useEffect, useMemo } from 'react';
import {
  Activity,
  Plus,
  RefreshCw,
  Trash2,
  Pause,
  Play,
  ExternalLink,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { Lang } from '../i18n';
import { smartConfirm } from './ConfirmModal';

interface UptimeBeat {
  ts: number;
  ok: boolean;
  statusCode: number;
  latencyMs: number;
  message: string;
}

interface UptimeMonitor {
  id: string;
  name: string;
  url: string;
  intervalSec: number;
  paused: boolean;
  certDaysRemaining: number | null;
  certValidTo: string | null;
  beats: UptimeBeat[];
}

export const UptimeMonitorPage = React.memo(function UptimeMonitorPage({
  lang,
  onToast,
}: {
  lang: Lang;
  onToast: (msg: string, type?: 'ok' | 'err') => void;
}) {
  const isVi = lang === 'vi';
  const [monitors, setMonitors] = useState<UptimeMonitor[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [adding, setAdding] = useState(false);
  const [checkingId, setCheckingId] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [url, setUrl] = useState('');

  const loadMonitors = async () => {
    try {
      const res = await fetch('/api/uptime/monitors');
      const data = await res.json();
      const list: UptimeMonitor[] = data.monitors || [];
      setMonitors(list);
      if (list.length > 0 && !selectedId) {
        setSelectedId(list[0].id);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadMonitors();
    const timer = setInterval(() => {
      if (!document.hidden) loadMonitors();
    }, 15000);
    return () => clearInterval(timer);
  }, []);

  const selected = monitors.find((m) => m.id === selectedId) || monitors[0] || null;

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim()) return;
    const res = await fetch('/api/uptime/monitors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: name.trim() || url.trim(), url: url.trim(), intervalSec: 60 }),
    });
    const data = await res.json();
    if (data.ok) {
      setMonitors(data.monitors || []);
      if (data.monitors?.[0]?.id) setSelectedId(data.monitors[0].id);
      setAdding(false);
      setName('');
      setUrl('');
      onToast(isVi ? 'Đã thêm endpoint theo dõi Uptime!' : 'Added new Uptime monitor!');
    } else {
      onToast(data.message || 'Failed to add monitor', 'err');
    }
  };

  const handleCheckNow = async (id: string) => {
    setCheckingId(id);
    try {
      const res = await fetch(`/api/uptime/monitors/${encodeURIComponent(id)}/check`, { method: 'POST' });
      const data = await res.json();
      if (data.monitors) setMonitors(data.monitors);
    } finally {
      setCheckingId(null);
    }
  };

  const handleTogglePause = async (id: string) => {
    const res = await fetch(`/api/uptime/monitors/${encodeURIComponent(id)}/pause`, { method: 'POST' });
    const data = await res.json();
    if (data.monitors) setMonitors(data.monitors);
  };

  const handleDelete = async (mon: UptimeMonitor) => {
    const ok = await smartConfirm({
      title: isVi ? `Xóa monitor "${mon.name}"?` : `Delete monitor "${mon.name}"?`,
      message: isVi
        ? `Dừng giám sát và xóa lịch sử kiểm tra của "${mon.url}"?`
        : `Stop monitoring and delete check history for "${mon.url}"?`,
      confirmText: isVi ? 'Xóa monitor' : 'Delete',
      cancelText: isVi ? 'Hủy' : 'Cancel',
      variant: 'danger',
    });
    if (!ok) return;
    const res = await fetch(`/api/uptime/monitors/${encodeURIComponent(mon.id)}`, { method: 'DELETE' });
    const data = await res.json();
    const next: UptimeMonitor[] = data.monitors || [];
    setMonitors(next);
    if (selectedId === mon.id) setSelectedId(next[0]?.id || '');
    onToast(isVi ? 'Đã xóa monitor' : 'Deleted monitor');
  };

  const computeStats = (mon: UptimeMonitor) => {
    const beats = mon.beats || [];
    const last = beats[beats.length - 1] || null;
    const okCount = beats.filter((b) => b.ok).length;
    const uptimePct = beats.length > 0 ? Math.round((okCount / beats.length) * 1000) / 10 : 100;
    const avgMs =
      beats.length > 0 ? Math.round(beats.reduce((acc, b) => acc + (b.latencyMs || 0), 0) / beats.length) : 0;
    return { last, uptimePct, avgMs };
  };

  const selectedStats = selected ? computeStats(selected) : null;

  // Build smooth SVG polyline points for Response Time chart
  const chartSvg = useMemo(() => {
    if (!selected || selected.beats.length < 2) return null;
    const beats = selected.beats.slice(-36);
    const maxLat = Math.max(...beats.map((b) => b.latencyMs || 1), 100);
    const w = 640;
    const h = 140;
    const pad = 12;
    const pts = beats.map((b, i) => {
      const x = pad + (i / (beats.length - 1)) * (w - pad * 2);
      const y = h - pad - ((b.latencyMs || 0) / maxLat) * (h - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    const area = `${pad},${h - pad} ${pts.join(' ')} ${w - pad},${h - pad}`;
    return { w, h, line: pts.join(' '), area, maxLat };
  }, [selected]);

  return (
    <div className="space-y-4">
      {/* Add Monitor Modal / Inline Bar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
            <Activity className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-sm font-extrabold text-slate-900">
              {isVi ? 'Giám Sát Uptime Website / API & Chứng Chỉ SSL (Kiểu Uptime Kuma)' : 'HTTP / API Uptime & SSL Monitor (Uptime Kuma Style)'}
            </h2>
            <p className="text-xs text-slate-500">
              {isVi
                ? 'Tự động ping kiểm tra trạng thái Up/Down, tốc độ phản hồi (ms) và ngày hết hạn SSL mỗi 60 giây.'
                : 'Monitors HTTP/HTTPS endpoints every 60s with live heartbeat bars, latency graph, and SSL expiry tracking.'}
            </p>
          </div>
        </div>
        <button
          onClick={() => setAdding((v) => !v)}
          className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{isVi ? 'Thêm Monitor Mới' : 'Add New Monitor'}</span>
        </button>
      </div>

      {adding && (
        <form onSubmit={handleAdd} className="bg-white p-4 rounded-xl border-2 border-emerald-200 flex flex-wrap items-end gap-3 text-xs">
          <div className="flex-1 min-w-[180px]">
            <label className="text-[11px] font-bold text-slate-600 block mb-1">
              {isVi ? 'Tên dịch vụ' : 'Monitor Name'}
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="HRM Backend — Dev"
              className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-900"
            />
          </div>
          <div className="flex-[2] min-w-[240px]">
            <label className="text-[11px] font-bold text-slate-600 block mb-1">Health Check URL *</label>
            <input
              type="url"
              required
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://dev-api.example.com/health"
              className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 font-mono text-slate-900"
            />
          </div>
          <div className="flex gap-2">
            <button type="submit" className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer">
              {isVi ? 'Lưu & Kiểm Tra' : 'Save & Check'}
            </button>
            <button
              type="button"
              onClick={() => setAdding(false)}
              className="p-2 rounded-lg bg-slate-100 text-slate-600 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </form>
      )}

      {/* Main 2-Column Uptime Kuma Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Monitor List */}
        <div className="lg:col-span-4 space-y-2">
          {monitors.length === 0 ? (
            <div className="bg-white p-8 rounded-xl border border-dashed border-slate-300 text-center text-xs text-slate-500">
              {isVi
                ? 'Chưa có URL nào được theo dõi. Bấm "+ Thêm Monitor Mới" để bắt đầu giám sát API / Website của bạn!'
                : 'No endpoints monitored yet. Click "+ Add New Monitor" to start tracking any API or website.'}
            </div>
          ) : (
            monitors.map((mon) => {
              const st = computeStats(mon);
              const isSelected = selected?.id === mon.id;
              const miniBeats = mon.beats.slice(-18);
              return (
                <div
                  key={mon.id}
                  onClick={() => setSelectedId(mon.id)}
                  className={`p-3.5 rounded-xl bg-white border transition cursor-pointer space-y-2 ${
                    isSelected ? 'border-2 border-emerald-500 shadow-xs' : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold shrink-0 ${
                          mon.paused
                            ? 'bg-slate-200 text-slate-600'
                            : st.last?.ok !== false
                            ? 'bg-emerald-500 text-white'
                            : 'bg-rose-500 text-white'
                        }`}
                      >
                        {st.uptimePct}%
                      </span>
                      <span className="text-xs font-bold text-slate-900 truncate">{mon.name}</span>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      {miniBeats.map((b, idx) => (
                        <span
                          key={idx}
                          className={`w-1 h-3.5 rounded-full ${b.ok ? 'bg-emerald-500' : 'bg-rose-500'}`}
                          title={`${b.message} (${b.latencyMs}ms)`}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Right: Selected Monitor Detail (Heartbeat Strip + KPIs + Response Chart + Log Table) */}
        <div className="lg:col-span-8">
          {!selected || !selectedStats ? (
            <div className="bg-white p-10 rounded-xl border border-dashed border-slate-300 text-center text-xs text-slate-400">
              {isVi ? 'Chọn một monitor bên trái để xem chi tiết.' : 'Select a monitor on the left to view details.'}
            </div>
          ) : (
            <div className="space-y-4">
              {/* Monitor Header + Action Buttons */}
              <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-2xs space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-base font-extrabold text-slate-900">{selected.name}</h3>
                    <a
                      href={selected.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-mono text-emerald-600 hover:underline inline-flex items-center gap-1 mt-0.5 break-all"
                    >
                      <span>{selected.url}</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  </div>
                  <div className="flex items-center gap-1.5 text-xs">
                    <button
                      onClick={() => handleCheckNow(selected.id)}
                      disabled={checkingId === selected.id}
                      className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${checkingId === selected.id ? 'animate-spin' : ''}`} />
                      <span>{isVi ? 'Kiểm tra' : 'Check'}</span>
                    </button>
                    <button
                      onClick={() => handleTogglePause(selected.id)}
                      className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold flex items-center gap-1 cursor-pointer"
                    >
                      {selected.paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                      <span>{selected.paused ? 'Resume' : 'Pause'}</span>
                    </button>
                    <button
                      onClick={() => handleDelete(selected)}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 font-bold cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Iconic Uptime Kuma Heartbeat Bar + Big Up/Down Pill */}
                <div className="flex items-center justify-between gap-4 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="flex-1 flex items-center gap-1 overflow-x-auto py-1">
                    {Array.from({ length: Math.max(0, 40 - selected.beats.length) }).map((_, i) => (
                      <span key={`empty-${i}`} className="w-1.5 h-7 rounded-full bg-slate-200 shrink-0" />
                    ))}
                    {selected.beats.slice(-40).map((b, i) => (
                      <span
                        key={i}
                        title={`${new Date(b.ts).toLocaleTimeString()} • ${b.message} (${b.latencyMs}ms)`}
                        className={`w-1.5 h-7 rounded-full shrink-0 transition-transform hover:scale-125 ${
                          b.ok ? 'bg-emerald-500' : 'bg-rose-500'
                        }`}
                      />
                    ))}
                  </div>

                  <span
                    className={`px-4 py-1.5 rounded-full text-sm font-extrabold shrink-0 ${
                      selected.paused
                        ? 'bg-slate-300 text-slate-700'
                        : selectedStats.last?.ok !== false
                        ? 'bg-emerald-500 text-white shadow-xs'
                        : 'bg-rose-600 text-white shadow-xs'
                    }`}
                  >
                    {selected.paused ? 'Paused' : selectedStats.last?.ok !== false ? 'Up' : 'Down'}
                  </span>
                </div>

                {/* 4 Uptime KPI Cards */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center text-xs">
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-[10px] font-bold text-slate-400 uppercase">Response</div>
                    <div className="text-base font-extrabold text-slate-900 mt-0.5">
                      {selectedStats.last ? `${selectedStats.last.latencyMs} ms` : '—'}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-[10px] font-bold text-slate-400 uppercase">Avg Response</div>
                    <div className="text-base font-extrabold text-slate-900 mt-0.5">{selectedStats.avgMs} ms</div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-[10px] font-bold text-slate-400 uppercase">Uptime</div>
                    <div className="text-base font-extrabold text-emerald-600 mt-0.5">{selectedStats.uptimePct}%</div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-[10px] font-bold text-slate-400 uppercase flex items-center justify-center gap-1">
                      <ShieldCheck className="w-3 h-3 text-emerald-500" />
                      <span>SSL Cert Exp.</span>
                    </div>
                    <div className="text-base font-extrabold text-slate-900 mt-0.5">
                      {selected.certDaysRemaining !== null ? `${selected.certDaysRemaining}d` : '—'}
                    </div>
                    {selected.certValidTo && (
                      <div className="text-[10px] text-slate-400">{selected.certValidTo}</div>
                    )}
                  </div>
                </div>
              </div>

              {/* Smooth Response Time Area Chart */}
              {chartSvg && (
                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-700">
                      {isVi ? 'Biểu Đồ Thời Gian Phản Hồi (ms)' : 'Response Time Chart (ms)'}
                    </span>
                    <span className="text-[11px] font-mono text-slate-400">Peak: {chartSvg.maxLat} ms</span>
                  </div>
                  <svg viewBox={`0 0 ${chartSvg.w} ${chartSvg.h}`} className="w-full h-36">
                    <defs>
                      <linearGradient id="uptimeAreaGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#10B981" stopOpacity="0.32" />
                        <stop offset="100%" stopColor="#10B981" stopOpacity="0.02" />
                      </linearGradient>
                    </defs>
                    <polygon points={chartSvg.area} fill="url(#uptimeAreaGrad)" />
                    <polyline
                      points={chartSvg.line}
                      fill="none"
                      stroke="#10B981"
                      strokeWidth="2.5"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                  </svg>
                </div>
              )}

              {/* Check History Table */}
              <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                      <th className="py-2.5 px-4 font-bold">Status</th>
                      <th className="py-2.5 px-4 font-bold">DateTime</th>
                      <th className="py-2.5 px-4 font-bold">Latency</th>
                      <th className="py-2.5 px-4 font-bold">Message</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {selected.beats
                      .slice()
                      .reverse()
                      .slice(0, 15)
                      .map((b, i) => (
                        <tr key={i} className="hover:bg-slate-50/70">
                          <td className="py-2 px-4">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                b.ok ? 'bg-emerald-500 text-white' : 'bg-rose-500 text-white'
                              }`}
                            >
                              {b.ok ? 'Up' : 'Down'}
                            </span>
                          </td>
                          <td className="py-2 px-4 font-mono text-slate-500">
                            {new Date(b.ts).toLocaleString([], { hour12: false })}
                          </td>
                          <td className="py-2 px-4 font-mono font-semibold text-slate-700">{b.latencyMs} ms</td>
                          <td className="py-2 px-4 font-mono text-slate-600">{b.message}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
});
