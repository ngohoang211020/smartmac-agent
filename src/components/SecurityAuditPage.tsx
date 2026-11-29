import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  Lock,
  Unlock,
  KeyRound,
  RefreshCw,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Activity,
  LogOut,
} from 'lucide-react';
import type { Lang } from '../i18n';

interface SecurityCheck {
  id: string;
  passed: boolean;
  severity: 'high' | 'medium' | 'low';
  label: string;
}

interface SecurityStatusFull {
  pinEnabled: boolean;
  authenticated: boolean;
  bindHost: string;
  activeSessionCount: number;
  nodeSecretConfigured: boolean;
  failedPinAttempts: number;
  lockedUntil: number | null;
  auditCount: number;
  score: number;
  checks: SecurityCheck[];
}

interface AuditLogEntry {
  id: string;
  timestamp: string;
  category: string;
  action: string;
  target: string;
  status: 'ok' | 'blocked' | 'error';
  detail?: string;
}

export function SecurityAuditPage({
  lang,
  onSecurityUpdated,
  onToast,
}: {
  lang: Lang;
  onSecurityUpdated: () => void;
  onToast: (msg: string, type?: 'ok' | 'err') => void;
}) {
  const isVi = lang === 'vi';
  const [status, setStatus] = useState<SecurityStatusFull | null>(null);
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(false);

  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [savingPin, setSavingPin] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [sRes, aRes] = await Promise.all([
        fetch('/api/security/status'),
        fetch('/api/security/audit?limit=100'),
      ]);
      const sData = await sRes.json();
      const aData = await aRes.json();
      setStatus(sData);
      setLogs(aData.logs || []);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPin.trim().length < 4) {
      onToast(isVi ? 'Mã PIN phải có ít nhất 4 ký tự.' : 'Admin PIN must be at least 4 characters.', 'err');
      return;
    }
    setSavingPin(true);
    try {
      const res = await fetch('/api/security/set-pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPin, newPin: newPin.trim() }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        onToast(data.message || 'Failed to update PIN', 'err');
      } else {
        if (data.token) localStorage.setItem('smartmac_sec_token', data.token);
        setCurrentPin('');
        setNewPin('');
        onToast(isVi ? 'Đã bật/cập nhật mã PIN quản trị!' : 'Admin PIN updated!');
        onSecurityUpdated();
        await loadAll();
      }
    } finally {
      setSavingPin(false);
    }
  };

  const handleDisablePin = async () => {
    setSavingPin(true);
    try {
      const res = await fetch('/api/security/set-pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPin, newPin: '' }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        onToast(data.message || (isVi ? 'Nhập PIN hiện tại để tắt' : 'Enter current PIN to disable'), 'err');
      } else {
        localStorage.removeItem('smartmac_sec_token');
        setCurrentPin('');
        setNewPin('');
        onToast(isVi ? 'Đã tắt khóa PIN quản trị' : 'Admin PIN disabled');
        onSecurityUpdated();
        await loadAll();
      }
    } finally {
      setSavingPin(false);
    }
  };

  const handleRevokeAll = async () => {
    const res = await fetch('/api/security/logout-all', { method: 'POST' });
    const data = await res.json();
    localStorage.removeItem('smartmac_sec_token');
    onToast(
      isVi
        ? `Đã thu hồi ${data.revoked ?? 0} phiên đăng nhập.`
        : `Revoked ${data.revoked ?? 0} active session(s).`
    );
    onSecurityUpdated();
    await loadAll();
  };

  const handleClearAudit = async () => {
    await fetch('/api/security/audit', { method: 'DELETE' });
    onToast(isVi ? 'Đã làm sạch nhật ký audit.' : 'Audit log cleared.');
    await loadAll();
  };

  const score = status?.score ?? 80;

  return (
    <div className="space-y-5">
      {/* Top Security Posture KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold text-slate-400 uppercase">
              {isVi ? 'Điểm Bảo Mật' : 'Security Score'}
            </div>
            <div className={`text-2xl font-extrabold mt-1 ${score === 100 ? 'text-emerald-600' : 'text-[#F26522]'}`}>
              {score}%
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {score === 100
                ? isVi ? 'Tất cả lớp bảo vệ đã bật' : 'All core controls active'
                : isVi ? 'Nên bật Admin PIN để đạt 100%' : 'Enable Admin PIN for 100%'}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
            <ShieldCheck className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold text-slate-400 uppercase">
              {isVi ? 'Khóa Admin PIN' : 'Admin PIN Lock'}
            </div>
            <div className="text-lg font-extrabold text-slate-900 mt-1">
              {status?.pinEnabled ? (isVi ? 'Đang Bật' : 'Enabled') : (isVi ? 'Chưa Bật' : 'Not Set')}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">SHA-256 + 5x Rate Limit</div>
          </div>
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center ${
              status?.pinEnabled ? 'bg-emerald-50 text-emerald-600' : 'bg-amber-50 text-amber-600'
            }`}
          >
            {status?.pinEnabled ? <Lock className="w-5 h-5" /> : <Unlock className="w-5 h-5" />}
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold text-slate-400 uppercase">Bind Interface</div>
            <div className="text-lg font-extrabold font-mono text-slate-900 mt-1">
              {status?.bindHost || '127.0.0.1'}
            </div>
            <div className="text-[11px] text-emerald-600 font-semibold mt-0.5">
              {status?.bindHost === '0.0.0.0' ? 'Remote Agent Mode' : 'Local Loopback Only'}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
            <KeyRound className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold text-slate-400 uppercase">
              {isVi ? 'Sự Kiện Audit' : 'Audit Events'}
            </div>
            <div className="text-2xl font-extrabold text-slate-900 mt-1">{logs.length}</div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {status?.activeSessionCount ?? 0} {isVi ? 'phiên đang mở' : 'active session(s)'}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center">
            <Activity className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* 2-Column Core Security Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: 6-Layer Security Posture Checklist */}
        <div className="lg:col-span-6 bg-white p-5 rounded-xl border border-slate-200 shadow-2xs space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              {isVi ? '6 Lớp Bảo Mật DevOps Đang Hoạt Động' : '6-Layer DevOps Security Controls'}
            </h3>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
              LOCAL-FIRST
            </span>
          </div>

          <div className="space-y-2">
            {(status?.checks || []).map((chk) => (
              <div
                key={chk.id}
                className="flex items-center justify-between p-3 rounded-xl border border-slate-200 bg-slate-50/60 text-xs"
              >
                <div className="flex items-center gap-2.5">
                  {chk.passed ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                  )}
                  <span className="font-semibold text-slate-800">{chk.label}</span>
                </div>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase ${
                    chk.passed ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'
                  }`}
                >
                  {chk.passed ? 'PASS' : 'RECOMMENDED'}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Right: Admin PIN & Session Revocation */}
        <div className="lg:col-span-6 bg-white p-5 rounded-xl border border-slate-200 shadow-2xs space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              {isVi ? 'Quản Lý Mã PIN & Phiên Đăng Nhập' : 'Admin PIN & Session Management'}
            </h3>
            {status?.pinEnabled && (
              <button
                onClick={handleRevokeAll}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{isVi ? 'Khóa & Đăng xuất tất cả' : 'Lock & Revoke All'}</span>
              </button>
            )}
          </div>

          <p className="text-xs text-slate-500">
            {isVi
              ? 'Khi bật mã PIN, mọi lệnh Docker, SSH, xóa file và xem hệ thống đều yêu cầu xác thực. Nhập sai 5 lần sẽ tự động khóa 60 giây chống dò mật khẩu.'
              : 'When enabled, all Docker, SSH, file deletion, and system actions require authentication. 5 failed attempts trigger an automatic 60-second brute-force lockout.'}
          </p>

          <form onSubmit={handleSavePin} className="space-y-3 text-xs">
            {status?.pinEnabled && (
              <div>
                <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                  {isVi ? 'Mã PIN hiện tại' : 'Current Admin PIN'}
                </label>
                <input
                  type="password"
                  value={currentPin}
                  onChange={(e) => setCurrentPin(e.target.value)}
                  placeholder="••••••"
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-800"
                />
              </div>
            )}

            <div>
              <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                {isVi ? 'Mã PIN mới (tối thiểu 4 ký tự)' : 'New Admin PIN (min 4 chars)'}
              </label>
              <input
                type="password"
                value={newPin}
                onChange={(e) => setNewPin(e.target.value)}
                placeholder="••••••"
                className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-800"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="submit"
                disabled={savingPin}
                className="px-4 py-2 rounded-lg bg-[#F26522] hover:bg-orange-600 text-white font-bold cursor-pointer disabled:opacity-50"
              >
                {status?.pinEnabled
                  ? isVi ? 'Cập Nhật Mã PIN' : 'Update Admin PIN'
                  : isVi ? 'Bật Khóa Mã PIN' : 'Enable Admin PIN'}
              </button>

              {status?.pinEnabled && (
                <button
                  type="button"
                  disabled={savingPin}
                  onClick={handleDisablePin}
                  className="px-3.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
                >
                  {isVi ? 'Tắt Khóa PIN' : 'Disable PIN'}
                </button>
              )}
            </div>
          </form>
        </div>
      </div>

      {/* Live Security & DevOps Audit Trail */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              {isVi ? 'Nhật Ký Hoạt Động & Bảo Mật (Audit Log)' : 'Real-Time Security & DevOps Audit Trail'}
            </h3>
            <p className="text-xs text-slate-500">
              {isVi
                ? 'Tự động ghi lại các thao tác nhạy cảm: Docker Start/Stop/Remove, VPS SSH, Broadcast VM, Xóa App/File, và các yêu cầu bị chặn.'
                : 'Automatically tracks sensitive DevOps actions: Docker lifecycle, VPS SSH, Cluster broadcast, App/File removals, and blocked requests.'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={loadAll}
              disabled={loading}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{isVi ? 'Làm mới' : 'Refresh'}</span>
            </button>
            <button
              onClick={handleClearAudit}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{isVi ? 'Xóa Log' : 'Clear'}</span>
            </button>
          </div>
        </div>

        <div className="border border-slate-200 rounded-xl overflow-x-auto max-h-96 overflow-y-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 sticky top-0">
                <th className="py-2.5 px-3 font-bold">Time</th>
                <th className="py-2.5 px-3 font-bold">Category</th>
                <th className="py-2.5 px-3 font-bold">Action</th>
                <th className="py-2.5 px-3 font-bold">Target</th>
                <th className="py-2.5 px-3 font-bold">Status</th>
                <th className="py-2.5 px-3 font-bold">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400">
                    {isVi
                      ? 'Chưa có sự kiện nào được ghi nhận. Mọi thao tác Docker, SSH, Bảo mật sẽ hiện ở đây.'
                      : 'No audit events recorded yet. Docker, SSH, and Security actions will appear here.'}
                  </td>
                </tr>
              ) : (
                logs.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-3 font-mono text-slate-500 whitespace-nowrap">
                      {new Date(entry.timestamp).toLocaleTimeString([], { hour12: false })}
                    </td>
                    <td className="py-2.5 px-3">
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-bold uppercase text-[10px]">
                        {entry.category}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-mono font-semibold text-slate-900">{entry.action}</td>
                    <td className="py-2.5 px-3 font-mono text-slate-600 max-w-[180px] truncate">{entry.target}</td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`px-2 py-0.5 rounded-full font-bold uppercase text-[10px] ${
                          entry.status === 'ok'
                            ? 'bg-emerald-50 text-emerald-700'
                            : entry.status === 'blocked'
                            ? 'bg-rose-50 text-rose-700'
                            : 'bg-amber-50 text-amber-700'
                        }`}
                      >
                        {entry.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-slate-500 max-w-[240px] truncate" title={entry.detail || ''}>
                      {entry.detail || '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
