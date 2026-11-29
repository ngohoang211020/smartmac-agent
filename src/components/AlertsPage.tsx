import React, { useState, useEffect } from 'react';
import {
  Bell,
  Mail,
  ShieldAlert,
  CheckCircle2,
  AlertTriangle,
  Send,
  RefreshCw,
  Save,
  ExternalLink,
} from 'lucide-react';
import type { Lang } from '../i18n';

interface AlertConfig {
  enabled: boolean;
  recipientEmail: string;
  cooldownMinutes: number;
  cpuThreshold: number;
  ramThreshold: number;
  diskThreshold: number;
  alertOnDockerDown: boolean;
  watchedContainers: string[];
  alertOnVmOffline: boolean;
}

interface AlertHistoryItem {
  id: string;
  timestamp: string;
  rule: string;
  severity: 'critical' | 'warning' | 'info';
  message: string;
  emailSent: boolean;
  emailError?: string;
}

export function AlertsPage({
  lang,
  onOpenGmailConnect,
  onToast,
}: {
  lang: Lang;
  onOpenGmailConnect: () => void;
  onToast: (msg: string, type?: 'ok' | 'err') => void;
}) {
  const isVi = lang === 'vi';
  const [config, setConfig] = useState<AlertConfig>({
    enabled: false,
    recipientEmail: '',
    cooldownMinutes: 15,
    cpuThreshold: 85,
    ramThreshold: 90,
    diskThreshold: 90,
    alertOnDockerDown: true,
    watchedContainers: [],
    alertOnVmOffline: true,
  });
  const [watchedText, setWatchedText] = useState('');
  const [gmailConnected, setGmailConnected] = useState(false);
  const [gmailEmail, setGmailEmail] = useState('');
  const [history, setHistory] = useState<AlertHistoryItem[]>([]);
  const [saving, setSaving] = useState(false);
  const [checking, setChecking] = useState(false);
  const [testing, setTesting] = useState(false);

  const loadAlerts = async () => {
    try {
      const res = await fetch('/api/alerts/config');
      const data = await res.json();
      if (data.config) {
        setConfig(data.config);
        setWatchedText((data.config.watchedContainers || []).join(', '));
      }
      setGmailConnected(Boolean(data.gmailConnected));
      setGmailEmail(data.gmailEmail || '');
      setHistory(data.history || []);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadAlerts();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ...config,
        watchedContainers: watchedText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      };
      const res = await fetch('/api/alerts/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (data.ok) {
        setConfig(data.config);
        onToast(isVi ? 'Đã lưu quy tắc cảnh báo Gmail!' : 'Saved Gmail alert rules!');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSendTest = async () => {
    setTesting(true);
    try {
      const res = await fetch('/api/alerts/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recipientEmail: config.recipientEmail }),
      });
      const data = await res.json();
      onToast(data.message, data.ok ? 'ok' : 'err');
      if (data.history) setHistory(data.history);
    } finally {
      setTesting(false);
    }
  };

  const handleCheckNow = async () => {
    setChecking(true);
    try {
      const res = await fetch('/api/alerts/check-now', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ forceSend: true }),
      });
      const data = await res.json();
      if (data.history) setHistory(data.history);
      const count = data.triggered?.length || 0;
      onToast(
        count > 0
          ? isVi
            ? `Phát hiện ${count} cảnh báo và đã xử lý gửi mail!`
            : `Detected ${count} alert(s) and dispatched notification!`
          : isVi
          ? 'Hệ thống ổn định — chưa có quy tắc nào bị vi phạm.'
          : 'All systems healthy — no alert rules triggered.'
      );
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="max-w-5xl space-y-5">
      {/* Top Status Banner */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-orange-50 text-[#F26522] flex items-center justify-center shrink-0">
            <Bell className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-sm font-extrabold text-slate-900">
              {isVi ? 'Cảnh Báo Sự Cố Tự Động Qua Gmail (DevOps Alerts)' : 'Automated Gmail System & Docker Alerts'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {isVi
                ? 'Tự động kiểm tra mỗi 60 giây và gửi email cảnh báo ngay khi CPU/RAM/Ổ đĩa quá tải, Docker container bị dừng, hoặc VM offline.'
                : 'Checks every 60s and emails you immediately when CPU/RAM/Disk spikes, a Docker container goes down, or a VM goes offline.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={handleCheckNow}
            disabled={checking}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
            <span>{isVi ? 'Quét Ngay' : 'Check Now'}</span>
          </button>
          <button
            onClick={handleSendTest}
            disabled={testing || !gmailConnected}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1B2537] hover:bg-slate-800 text-white text-xs font-bold cursor-pointer disabled:opacity-40"
          >
            <Send className="w-3.5 h-3.5 text-[#F26522]" />
            <span>{testing ? '...' : isVi ? 'Gửi Mail Thử' : 'Send Test Email'}</span>
          </button>
        </div>
      </div>

      {/* Gmail Connection Status */}
      {!gmailConnected ? (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5 text-amber-900">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              <strong>{isVi ? 'Chưa kết nối Gmail OAuth 2.0:' : 'Gmail OAuth 2.0 not connected:'}</strong>{' '}
              {isVi
                ? 'Kết nối tài khoản Gmail của bạn để SmartMac có thể gửi email cảnh báo tự động.'
                : 'Connect your Gmail account so SmartMac can send automated alert emails.'}
            </span>
          </div>
          <button
            onClick={onOpenGmailConnect}
            className="px-3.5 py-1.5 rounded-lg bg-[#F26522] hover:bg-orange-600 text-white font-bold flex items-center gap-1 cursor-pointer"
          >
            <Mail className="w-3.5 h-3.5" />
            <span>{isVi ? 'Kết Nối Gmail Ngay' : 'Connect Gmail Now'}</span>
            <ExternalLink className="w-3 h-3" />
          </button>
        </div>
      ) : (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between text-xs text-emerald-800">
          <div className="flex items-center gap-2 font-semibold">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>
              {isVi ? 'Kênh gửi cảnh báo Gmail đã sẵn sàng:' : 'Gmail Alert Channel Ready:'}{' '}
              <strong className="font-mono">{gmailEmail}</strong>
            </span>
          </div>
          <button onClick={onOpenGmailConnect} className="text-emerald-700 hover:underline font-bold cursor-pointer">
            {isVi ? 'Mở Gmail Hub →' : 'Open Gmail Hub →'}
          </button>
        </div>
      )}

      {/* Alert Rules Configuration Form */}
      <form onSubmit={handleSave} className="bg-white p-6 rounded-xl border border-slate-200 shadow-2xs space-y-5 text-xs">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              {isVi ? 'Cấu Hình Quy Tắc Cảnh Báo (Alert Rules)' : 'Alert Rules Configuration'}
            </h3>
            <p className="text-slate-500 mt-0.5">
              {isVi ? 'Bật công tắc để kích hoạt giám sát nền tự động mỗi phút.' : 'Toggle ON to enable automatic background checks every minute.'}
            </p>
          </div>
          <label className="flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={config.enabled}
              onChange={(e) => setConfig({ ...config, enabled: e.target.checked })}
              className="w-4 h-4 accent-[#F26522] cursor-pointer"
            />
            <span className={`font-extrabold ${config.enabled ? 'text-emerald-600' : 'text-slate-400'}`}>
              {config.enabled ? (isVi ? 'ĐANG BẬT' : 'ENABLED') : (isVi ? 'ĐANG TẮT' : 'DISABLED')}
            </span>
          </label>
        </div>

        {/* Recipient & Cooldown */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="font-bold text-slate-700 block mb-1">
              {isVi ? 'Email nhận cảnh báo (để trống = gửi vào chính Gmail đã kết nối)' : 'Recipient Email (blank = connected Gmail)'}
            </label>
            <input
              type="email"
              value={config.recipientEmail}
              onChange={(e) => setConfig({ ...config, recipientEmail: e.target.value })}
              placeholder={gmailEmail || 'devops-alerts@gmail.com'}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-800"
            />
          </div>
          <div>
            <label className="font-bold text-slate-700 block mb-1">
              {isVi ? 'Thời gian nghỉ giữa 2 lần báo cùng 1 lỗi (phút — chống spam)' : 'Cooldown per alert (minutes — anti-spam)'}
            </label>
            <input
              type="number"
              min={1}
              max={1440}
              value={config.cooldownMinutes}
              onChange={(e) => setConfig({ ...config, cooldownMinutes: Number(e.target.value) || 15 })}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-800"
            />
          </div>
        </div>

        {/* Thresholds */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
            <label className="font-bold text-slate-700 block mb-1">
              {isVi ? 'Cảnh báo khi CPU vượt quá (%)' : 'Alert when CPU >= (%)'}
            </label>
            <input
              type="number"
              min={10}
              max={100}
              value={config.cpuThreshold}
              onChange={(e) => setConfig({ ...config, cpuThreshold: Number(e.target.value) || 85 })}
              className="w-full px-3 py-1.5 rounded-lg bg-white border border-slate-200 font-bold text-slate-900"
            />
          </div>
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
            <label className="font-bold text-slate-700 block mb-1">
              {isVi ? 'Cảnh báo khi RAM vượt quá (%)' : 'Alert when RAM >= (%)'}
            </label>
            <input
              type="number"
              min={10}
              max={100}
              value={config.ramThreshold}
              onChange={(e) => setConfig({ ...config, ramThreshold: Number(e.target.value) || 90 })}
              className="w-full px-3 py-1.5 rounded-lg bg-white border border-slate-200 font-bold text-slate-900"
            />
          </div>
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
            <label className="font-bold text-slate-700 block mb-1">
              {isVi ? 'Cảnh báo khi Ổ đĩa đầy (%)' : 'Alert when Disk >= (%)'}
            </label>
            <input
              type="number"
              min={10}
              max={100}
              value={config.diskThreshold}
              onChange={(e) => setConfig({ ...config, diskThreshold: Number(e.target.value) || 90 })}
              className="w-full px-3 py-1.5 rounded-lg bg-white border border-slate-200 font-bold text-slate-900"
            />
          </div>
        </div>

        {/* Service Health Checkboxes */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
            <label className="flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={config.alertOnDockerDown}
                onChange={(e) => setConfig({ ...config, alertOnDockerDown: e.target.checked })}
                className="accent-[#F26522] w-4 h-4"
              />
              <span>{isVi ? 'Báo ngay khi Docker Container bị dừng (Down)' : 'Alert when any Docker Container is Down'}</span>
            </label>
            <input
              type="text"
              value={watchedText}
              onChange={(e) => setWatchedText(e.target.value)}
              placeholder={
                isVi
                  ? 'Tên container cụ thể (cách nhau dấu phẩy, để trống = theo dõi tất cả)'
                  : 'Specific container names (comma-separated, blank = watch all)'
              }
              className="w-full px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 font-mono text-[11px]"
            />
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center">
            <label className="flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={config.alertOnVmOffline}
                onChange={(e) => setConfig({ ...config, alertOnVmOffline: e.target.checked })}
                className="accent-[#F26522] w-4 h-4"
              />
              <span>{isVi ? 'Báo ngay khi bất kỳ máy chủ VM nào trong Cụm bị Offline' : 'Alert when any Cluster VM Node goes Offline'}</span>
            </label>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-[#F26522] hover:bg-orange-600 text-white font-bold cursor-pointer disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? '...' : isVi ? 'Lưu Quy Tắc Cảnh Báo' : 'Save Alert Rules'}</span>
          </button>
        </div>
      </form>

      {/* Alert History */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-2xs space-y-3">
        <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-[#F26522]" />
          <span>{isVi ? 'Lịch Sử Cảnh Báo Gần Đây' : 'Recent Alert History'}</span>
        </h3>
        {history.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">
            {isVi ? 'Chưa có cảnh báo nào được kích hoạt.' : 'No alerts triggered yet.'}
          </div>
        ) : (
          <div className="divide-y divide-slate-100 text-xs">
            {history.map((h) => (
              <div key={h.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                        h.severity === 'critical'
                          ? 'bg-rose-100 text-rose-700'
                          : h.severity === 'warning'
                          ? 'bg-amber-100 text-amber-700'
                          : 'bg-sky-100 text-sky-700'
                      }`}
                    >
                      {h.rule}
                    </span>
                    <span className="text-slate-400 font-mono text-[11px]">
                      {new Date(h.timestamp).toLocaleTimeString([], { hour12: false })}
                    </span>
                  </div>
                  <div className="text-slate-800 font-medium mt-0.5">{h.message}</div>
                  {h.emailError && <div className="text-[11px] text-rose-500 mt-0.5">{h.emailError}</div>}
                </div>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                    h.emailSent ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  {h.emailSent ? (isVi ? 'Đã gửi Gmail' : 'Email Sent') : (isVi ? 'Chưa gửi mail' : 'Not Emailed')}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
