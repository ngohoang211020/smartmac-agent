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
  Plus,
  ArrowLeft,
  SlidersHorizontal,
  Power,
  Cpu,
  MemoryStick,
  HardDrive,
  Container,
  Server,
} from 'lucide-react';
import type { Lang } from '../i18n';

interface AlertConfig {
  enabled: boolean;
  deliveryMode: 'relay' | 'gmail';
  relayUrl: string;
  recipientEmail: string;
  cooldownMinutes: number;
  alertOnCpu: boolean;
  cpuThreshold: number;
  alertOnRam: boolean;
  ramThreshold: number;
  alertOnDisk: boolean;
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

interface SystemSnapshotSummary {
  hostname?: string;
  cpu?: { currentLoad: number };
  memory?: { usagePercent: number };
  disks?: Array<{ mount: string; usePercent: number }>;
}

const DEFAULT_UI_CONFIG: AlertConfig = {
  enabled: false,
  deliveryMode: 'relay',
  relayUrl: '',
  recipientEmail: '',
  cooldownMinutes: 15,
  alertOnCpu: true,
  cpuThreshold: 85,
  alertOnRam: true,
  ramThreshold: 90,
  alertOnDisk: true,
  diskThreshold: 90,
  alertOnDockerDown: true,
  watchedContainers: [],
  alertOnVmOffline: true,
};

function normalizeUiAlertConfig(raw?: Partial<AlertConfig> | null): AlertConfig {
  const c = raw || {};
  return {
    ...DEFAULT_UI_CONFIG,
    ...c,
    alertOnCpu: c.alertOnCpu ?? true,
    alertOnRam: c.alertOnRam ?? true,
    alertOnDisk: c.alertOnDisk ?? true,
    alertOnDockerDown: c.alertOnDockerDown ?? true,
    alertOnVmOffline: c.alertOnVmOffline ?? true,
    watchedContainers: Array.isArray(c.watchedContainers) ? c.watchedContainers : [],
  };
}

export const AlertsPage = React.memo(function AlertsPage({
  lang,
  snapshot,
  onOpenGmailConnect,
  onToast,
}: {
  lang: Lang;
  snapshot?: SystemSnapshotSummary | null;
  onOpenGmailConnect: () => void;
  onToast: (msg: string, type?: 'ok' | 'err') => void;
}) {
  const isVi = lang === 'vi';
  const [viewMode, setViewMode] = useState<'overview' | 'editor'>('overview');
  const [editorIntent, setEditorIntent] = useState<'create' | 'edit'>('create');

  const [savedConfig, setSavedConfig] = useState<AlertConfig>(DEFAULT_UI_CONFIG);
  const [config, setConfig] = useState<AlertConfig>(DEFAULT_UI_CONFIG);
  const [watchedText, setWatchedText] = useState('');
  const [localContainers, setLocalContainers] = useState<
    Array<{ id: string; name: string; state: string; image: string }>
  >([]);
  const [gmailConnected, setGmailConnected] = useState(false);
  const [gmailEmail, setGmailEmail] = useState('');
  const [history, setHistory] = useState<AlertHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [checking, setChecking] = useState(false);
  const [testing, setTesting] = useState(false);
  const [activeTemplateId, setActiveTemplateId] = useState<string | null>(null);

  const loadAlerts = async () => {
    try {
      const [res, dRes] = await Promise.all([
        fetch('/api/alerts/config'),
        fetch('/api/cluster/nodes/local/docker?lite=1').catch(() => null),
      ]);
      const data = await res.json();
      if (data.config) {
        const normalized = normalizeUiAlertConfig(data.config);
        setSavedConfig(normalized);
        setConfig(normalized);
        setWatchedText(normalized.watchedContainers.join(', '));
      }
      setGmailConnected(Boolean(data.gmailConnected));
      setGmailEmail(data.gmailEmail || '');
      setHistory(data.history || []);
      if (dRes && dRes.ok) {
        const dData = await dRes.json();
        setLocalContainers(dData.containers || []);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAlerts();
  }, []);

  const selectedWatchedList = watchedText
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const toggleWatchedContainer = (name: string) => {
    const set = new Set(selectedWatchedList);
    if (set.has(name)) set.delete(name);
    else set.add(name);
    setWatchedText(Array.from(set).join(', '));
  };

  const openEditor = (intent: 'create' | 'edit') => {
    setConfig(savedConfig);
    setWatchedText(savedConfig.watchedContainers.join(', '));
    setEditorIntent(intent);
    setViewMode('editor');
  };

  const cancelEditor = () => {
    setConfig(savedConfig);
    setWatchedText(savedConfig.watchedContainers.join(', '));
    setViewMode('overview');
  };

  const persistPartialConfig = async (
    patch: Partial<AlertConfig>,
    toastVi: string,
    toastEn: string
  ) => {
    setSaving(true);
    try {
      const payload: AlertConfig = {
        ...savedConfig,
        ...patch,
      };
      const res = await fetch('/api/alerts/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (data.ok && data.config) {
        const normalized = normalizeUiAlertConfig(data.config);
        setSavedConfig(normalized);
        setConfig(normalized);
        setWatchedText(normalized.watchedContainers.join(', '));
        onToast(isVi ? toastVi : toastEn);
      } else {
        onToast(data.message || (isVi ? 'Không thể lưu cấu hình' : 'Failed to save config'), 'err');
      }
    } catch {
      onToast(isVi ? 'Lỗi kết nối khi lưu cấu hình' : 'Network error while saving', 'err');
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload: AlertConfig = {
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
      if (data.ok && data.config) {
        const normalized = normalizeUiAlertConfig(data.config);
        setSavedConfig(normalized);
        setConfig(normalized);
        setWatchedText(normalized.watchedContainers.join(', '));
        setViewMode('overview');
        onToast(isVi ? 'Đã lưu quy tắc cảnh báo!' : 'Saved alert rules!');
      } else {
        onToast(data.message || (isVi ? 'Lưu quy tắc thất bại' : 'Failed to save rules'), 'err');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSendTest = async () => {
    const activeCfg = viewMode === 'editor' ? config : savedConfig;
    const recipient = activeCfg.recipientEmail || gmailEmail;
    setTesting(true);
    try {
      const res = await fetch('/api/alerts/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recipientEmail: recipient }),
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

  const ALERT_TEMPLATES: Array<{
    id: string;
    emoji: string;
    title: string;
    desc: string;
    badge: string;
    preset: Partial<AlertConfig>;
  }> = [
    {
      id: 'prod-strict',
      emoji: '🔥',
      title: isVi ? 'Production Nghiêm Ngặt' : 'Strict Production',
      desc: isVi
        ? 'Bật toàn bộ: CPU ≥ 80%, RAM/Đĩa ≥ 85%, Docker dừng & VM offline (nghỉ 5p).'
        : 'All ON: CPU ≥ 80%, RAM/Disk ≥ 85%, Docker Down & VM Offline (5m cooldown).',
      badge: isVi ? 'Server chính' : 'Production',
      preset: {
        enabled: true,
        alertOnCpu: true,
        cpuThreshold: 80,
        alertOnRam: true,
        ramThreshold: 85,
        alertOnDisk: true,
        diskThreshold: 85,
        cooldownMinutes: 5,
        alertOnDockerDown: true,
        alertOnVmOffline: true,
      },
    },
    {
      id: 'docker-guardian',
      emoji: '🐳',
      title: isVi ? 'Canh Gác Docker & DB' : 'Docker & DB Guardian',
      desc: isVi
        ? 'Ưu tiên báo ngay khi Container/Database bị dừng hoặc VM sập (CPU/RAM ≥ 90%).'
        : 'Focused on instant Docker container & VM downtime alerts (CPU/RAM ≥ 90%).',
      badge: 'Docker',
      preset: {
        enabled: true,
        alertOnCpu: true,
        cpuThreshold: 90,
        alertOnRam: true,
        ramThreshold: 90,
        alertOnDisk: true,
        diskThreshold: 90,
        cooldownMinutes: 10,
        alertOnDockerDown: true,
        alertOnVmOffline: true,
      },
    },
    {
      id: 'dev-balanced',
      emoji: '💻',
      title: isVi ? 'Laptop / Dev Hàng Ngày' : 'Balanced Dev Machine',
      desc: isVi
        ? 'Không làm phiền khi tự tắt Docker; chỉ báo khi máy quá tải nặng hoặc VM offline.'
        : 'Quiet during local dev; alerts on heavy overload (≥ 90%) or VM offline (30m cooldown).',
      badge: isVi ? 'Phổ biến' : 'Popular',
      preset: {
        enabled: true,
        alertOnCpu: true,
        cpuThreshold: 90,
        alertOnRam: true,
        ramThreshold: 92,
        alertOnDisk: true,
        diskThreshold: 90,
        cooldownMinutes: 30,
        alertOnDockerDown: false,
        alertOnVmOffline: true,
      },
    },
    {
      id: 'low-noise',
      emoji: '💾',
      title: isVi ? 'Ít Làm Phiền (Chỉ Lỗi Nặng)' : 'Low-Noise Critical Only',
      desc: isVi
        ? 'Chỉ báo khi ổ đĩa sắp đầy (≥ 85%), máy treo (≥ 95%) hoặc VM mất kết nối.'
        : 'Only alerts on low disk (≥ 85%), extreme load (≥ 95%), or VM offline (60m cooldown).',
      badge: 'Low Noise',
      preset: {
        enabled: true,
        alertOnCpu: true,
        cpuThreshold: 95,
        alertOnRam: true,
        ramThreshold: 95,
        alertOnDisk: true,
        diskThreshold: 85,
        cooldownMinutes: 60,
        alertOnDockerDown: false,
        alertOnVmOffline: true,
      },
    },
  ];

  const applyTemplate = async (tpl: (typeof ALERT_TEMPLATES)[number]) => {
    const nextConfig: AlertConfig = {
      ...config,
      ...tpl.preset,
      watchedContainers: watchedText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    };
    setConfig(nextConfig);
    setActiveTemplateId(tpl.id);
    setSaving(true);
    try {
      const res = await fetch('/api/alerts/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nextConfig),
      });
      const data = await res.json();
      if (data.ok && data.config) {
        const normalized = normalizeUiAlertConfig(data.config);
        setSavedConfig(normalized);
        setConfig(normalized);
        setWatchedText(normalized.watchedContainers.join(', '));
        onToast(
          isVi
            ? `Đã áp dụng & lưu mẫu "${tpl.title}"!`
            : `Applied & saved "${tpl.title}" template!`
        );
      }
    } finally {
      setSaving(false);
    }
  };

  const effectiveEmail = (savedConfig.recipientEmail || gmailEmail).trim();
  const canSendTestOverview =
    savedConfig.deliveryMode === 'gmail' ? gmailConnected : Boolean(effectiveEmail);

  const mainDisk = snapshot?.disks?.[0];
  const cpuCurrent = snapshot?.cpu?.currentLoad;
  const ramCurrent = snapshot?.memory?.usagePercent;
  const diskCurrent = mainDisk?.usePercent;

  const runningContainersCount = localContainers.filter((c) => c.state === 'running').length;
  const stoppedContainersCount = localContainers.length - runningContainersCount;

  interface RuleDescriptor {
    id: 'docker' | 'disk' | 'vm' | 'cpu' | 'ram';
    enabled: boolean;
    severity: 'critical' | 'warning';
    title: string;
    condition: string;
    liveLabel?: string;
    liveAlert?: boolean;
    icon: React.ReactNode;
    togglePatchOn: Partial<AlertConfig>;
    togglePatchOff: Partial<AlertConfig>;
    extra?: React.ReactNode;
  }

  const allRules: RuleDescriptor[] = [
    {
      id: 'docker',
      enabled: savedConfig.alertOnDockerDown,
      severity: 'critical',
      title: isVi ? 'Container Docker bị dừng' : 'Docker Container Down',
      condition: isVi
        ? 'Khi bất kỳ container nào dừng (Exited / Dead / Restarting)'
        : 'When any container stops (Exited / Dead / Restarting)',
      icon: <Container className="w-4 h-4 text-[#F26522]" />,
      togglePatchOn: { alertOnDockerDown: true },
      togglePatchOff: { alertOnDockerDown: false },
      extra: (
        <div className="flex flex-wrap items-center gap-1.5 mt-2">
          {savedConfig.watchedContainers.length === 0 ? (
            <>
              <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-700">
                {isVi ? 'Phạm vi: Tất cả container' : 'Scope: All containers'}
              </span>
              {localContainers.length > 0 && (
                <span className="text-[11px] text-slate-500">
                  ({runningContainersCount} {isVi ? 'đang chạy' : 'running'}
                  {stoppedContainersCount > 0 ? ` · ${stoppedContainersCount} ${isVi ? 'đã dừng' : 'stopped'}` : ''})
                </span>
              )}
            </>
          ) : (
            savedConfig.watchedContainers.map((name) => {
              const found = localContainers.find((c) => c.name === name);
              const dotColor = !found
                ? 'bg-slate-400'
                : found.state === 'running'
                ? 'bg-emerald-500'
                : 'bg-rose-500';
              return (
                <span
                  key={name}
                  className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[11px] font-mono font-semibold text-slate-700"
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${dotColor}`} />
                  <span>{name}</span>
                </span>
              );
            })
          )}
        </div>
      ),
    },
    {
      id: 'disk',
      enabled: savedConfig.alertOnDisk,
      severity: 'critical',
      title: isVi ? 'Ổ đĩa sắp đầy' : 'Disk Space Low',
      condition: isVi
        ? `Ổ đĩa (${mainDisk?.mount || '/'}) ≥ ${savedConfig.diskThreshold}%`
        : `Disk (${mainDisk?.mount || '/'}) ≥ ${savedConfig.diskThreshold}%`,
      liveLabel:
        typeof diskCurrent === 'number'
          ? `${isVi ? 'Hiện tại' : 'Current'}: ${diskCurrent}%`
          : undefined,
      liveAlert: typeof diskCurrent === 'number' && diskCurrent >= savedConfig.diskThreshold,
      icon: <HardDrive className="w-4 h-4 text-rose-500" />,
      togglePatchOn: { alertOnDisk: true },
      togglePatchOff: { alertOnDisk: false },
    },
    {
      id: 'vm',
      enabled: savedConfig.alertOnVmOffline,
      severity: 'critical',
      title: isVi ? 'Máy chủ VM mất kết nối' : 'Cluster VM Offline',
      condition: isVi
        ? 'Khi bất kỳ máy chủ VM nào trong cụm không phản hồi'
        : 'When any VM node in the cluster stops responding',
      icon: <Server className="w-4 h-4 text-rose-500" />,
      togglePatchOn: { alertOnVmOffline: true },
      togglePatchOff: { alertOnVmOffline: false },
    },
    {
      id: 'cpu',
      enabled: savedConfig.alertOnCpu,
      severity: 'warning',
      title: isVi ? 'CPU quá tải' : 'High CPU Usage',
      condition: isVi
        ? `Tải CPU ≥ ${savedConfig.cpuThreshold}%`
        : `CPU load ≥ ${savedConfig.cpuThreshold}%`,
      liveLabel:
        typeof cpuCurrent === 'number'
          ? `${isVi ? 'Hiện tại' : 'Current'}: ${cpuCurrent}%`
          : undefined,
      liveAlert: typeof cpuCurrent === 'number' && cpuCurrent >= savedConfig.cpuThreshold,
      icon: <Cpu className="w-4 h-4 text-amber-500" />,
      togglePatchOn: { alertOnCpu: true },
      togglePatchOff: { alertOnCpu: false },
    },
    {
      id: 'ram',
      enabled: savedConfig.alertOnRam,
      severity: 'warning',
      title: isVi ? 'RAM sắp đầy' : 'High RAM Usage',
      condition: isVi
        ? `Bộ nhớ RAM ≥ ${savedConfig.ramThreshold}%`
        : `Memory usage ≥ ${savedConfig.ramThreshold}%`,
      liveLabel:
        typeof ramCurrent === 'number'
          ? `${isVi ? 'Hiện tại' : 'Current'}: ${ramCurrent}%`
          : undefined,
      liveAlert: typeof ramCurrent === 'number' && ramCurrent >= savedConfig.ramThreshold,
      icon: <MemoryStick className="w-4 h-4 text-amber-500" />,
      togglePatchOn: { alertOnRam: true },
      togglePatchOff: { alertOnRam: false },
    },
  ];

  const activeRules = allRules.filter((r) => r.enabled);
  const inactiveRules = allRules.filter((r) => !r.enabled);

  // =========================================================================
  // VIEW 2: EDITOR / CREATE ALERT RULE PAGE (only shown when user clicks + Create / Edit)
  // =========================================================================
  if (viewMode === 'editor') {
    return (
      <div className="max-w-5xl space-y-5">
        {/* Top Back Navigation Bar */}
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={cancelEditor}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{isVi ? 'Quay lại danh sách cảnh báo' : 'Back to Alerts Overview'}</span>
            </button>
            <div>
              <h2 className="text-sm font-extrabold text-slate-900">
                {editorIntent === 'create'
                  ? isVi
                    ? 'Tạo / Thiết Lập Cảnh Báo Mới'
                    : 'Create New Alert Rule'
                  : isVi
                  ? 'Chỉnh Sửa Quy Tắc Cảnh Báo'
                  : 'Edit Alert Rules'}
              </h2>
              <p className="text-[11px] text-slate-500">
                {isVi
                  ? 'Chọn nhanh mẫu có sẵn hoặc tùy chỉnh từng ngưỡng CPU, RAM, Ổ đĩa, Docker & VM.'
                  : 'Pick a 1-click preset or customize individual CPU, RAM, Disk, Docker & VM rules.'}
              </p>
            </div>
          </div>
        </div>

        {/* 1-Click Alert Preset Templates */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
              {isVi ? 'Chọn Nhanh Mẫu Cảnh Báo Có Sẵn (1 Click)' : 'Quick-Start Alert Templates (1-Click)'}
            </h3>
            <span className="text-[11px] text-slate-400">
              {isVi ? 'Bấm chọn để áp dụng & bật ngay' : 'Click any template to apply & enable'}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {ALERT_TEMPLATES.map((tpl) => {
              const isSelected = activeTemplateId === tpl.id;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  disabled={saving}
                  onClick={() => applyTemplate(tpl)}
                  className={`text-left p-3.5 rounded-xl bg-white border transition cursor-pointer space-y-1.5 ${
                    isSelected
                      ? 'border-2 border-[#F26522] shadow-xs bg-orange-50/30'
                      : 'border-slate-200 hover:border-orange-300 hover:shadow-2xs'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-base">{tpl.emoji}</span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                      {tpl.badge}
                    </span>
                  </div>
                  <div className="text-xs font-extrabold text-slate-900">{tpl.title}</div>
                  <p className="text-[11px] text-slate-500 leading-relaxed">{tpl.desc}</p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Alert Rules Configuration Form */}
        <form onSubmit={handleSave} className="bg-white p-6 rounded-xl border border-slate-200 shadow-2xs space-y-5 text-xs">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {isVi ? 'Cấu Hình Quy Tắc Cảnh Báo (Alert Rules)' : 'Alert Rules Configuration'}
              </h3>
              <p className="text-slate-500 mt-0.5">
                {isVi
                  ? 'Bật công tắc để kích hoạt giám sát nền tự động mỗi phút.'
                  : 'Toggle ON to enable automatic background checks every minute.'}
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

          {/* Simple Delivery Channel Selector */}
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="font-bold text-slate-800 block">
                {isVi ? 'Cách gửi email cảnh báo' : 'How to send alert emails'}
              </span>
              <span className="text-[11px] text-slate-500">
                {config.deliveryMode === 'relay'
                  ? isVi
                    ? 'Hệ thống SmartMac tự gửi trực tiếp tới email của bạn — chỉ cần nhập Email bên dưới.'
                    : 'SmartMac sends alerts directly to your inbox — just enter your email below.'
                  : isVi
                  ? 'Gửi đi bằng chính tài khoản Gmail bạn đã kết nối.'
                  : 'Sends using your own connected Gmail account.'}
              </span>
            </div>
            <div className="flex rounded-lg bg-slate-100 border border-slate-200 p-0.5 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setConfig({ ...config, deliveryMode: 'relay' })}
                className={`px-3 py-1 rounded-md cursor-pointer transition ${
                  config.deliveryMode === 'relay'
                    ? 'bg-white text-[#F26522] shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                🚀 {isVi ? 'Gửi tự động qua SmartMac' : 'SmartMac Auto-Send'}
              </button>
              <button
                type="button"
                onClick={() => setConfig({ ...config, deliveryMode: 'gmail' })}
                className={`px-3 py-1 rounded-md cursor-pointer transition ${
                  config.deliveryMode === 'gmail'
                    ? 'bg-white text-[#F26522] shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                📧 {isVi ? 'Gmail cá nhân' : 'My Own Gmail'}
              </button>
            </div>
          </div>

          {/* Gmail connection prompt inside editor when Gmail mode chosen */}
          {config.deliveryMode === 'gmail' && !gmailConnected && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 text-amber-800">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  {isVi
                    ? 'Chưa kết nối tài khoản Gmail cá nhân. Hãy kết nối Gmail hoặc chuyển sang "Gửi tự động qua SmartMac".'
                    : 'Personal Gmail not connected yet. Connect Gmail or switch to SmartMac Auto-Send.'}
                </span>
              </div>
              <button
                type="button"
                onClick={onOpenGmailConnect}
                className="px-3 py-1.5 rounded-lg bg-[#F26522] hover:bg-orange-600 text-white font-bold flex items-center gap-1 cursor-pointer"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>{isVi ? 'Kết Nối Gmail' : 'Connect Gmail'}</span>
                <ExternalLink className="w-3 h-3" />
              </button>
            </div>
          )}

          {/* Recipient & Cooldown */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="font-bold text-slate-700 block mb-1">
                {isVi ? 'Email nhận cảnh báo' : 'Recipient Email'}
              </label>
              <input
                type="email"
                value={config.recipientEmail}
                onChange={(e) => setConfig({ ...config, recipientEmail: e.target.value })}
                placeholder={gmailEmail || 'devops-alerts@gmail.com'}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-800"
              />
              {config.deliveryMode === 'relay' && !config.recipientEmail.trim() && !gmailEmail && (
                <p className="text-[11px] text-amber-600 mt-1 font-medium">
                  {isVi
                    ? '⚠ Bắt buộc nhập email để SmartMac gửi cảnh báo cho bạn.'
                    : '⚠ Enter an email address so SmartMac can deliver alerts.'}
                </p>
              )}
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

          {/* Hardware Thresholds with Individual On/Off Toggles */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className={`p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 ${!config.alertOnCpu ? 'opacity-65' : ''}`}>
              <label className="flex items-center justify-between gap-2 font-bold text-slate-700 cursor-pointer">
                <span>{isVi ? 'Cảnh báo CPU (≥ %)' : 'Alert CPU (≥ %)'}</span>
                <input
                  type="checkbox"
                  checked={config.alertOnCpu}
                  onChange={(e) => setConfig({ ...config, alertOnCpu: e.target.checked })}
                  className="accent-[#F26522] w-4 h-4 cursor-pointer"
                />
              </label>
              <input
                type="number"
                min={10}
                max={100}
                disabled={!config.alertOnCpu}
                value={config.cpuThreshold}
                onChange={(e) => setConfig({ ...config, cpuThreshold: Number(e.target.value) || 85 })}
                className="w-full px-3 py-1.5 rounded-lg bg-white border border-slate-200 font-bold text-slate-900 disabled:opacity-50"
              />
            </div>

            <div className={`p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 ${!config.alertOnRam ? 'opacity-65' : ''}`}>
              <label className="flex items-center justify-between gap-2 font-bold text-slate-700 cursor-pointer">
                <span>{isVi ? 'Cảnh báo RAM (≥ %)' : 'Alert RAM (≥ %)'}</span>
                <input
                  type="checkbox"
                  checked={config.alertOnRam}
                  onChange={(e) => setConfig({ ...config, alertOnRam: e.target.checked })}
                  className="accent-[#F26522] w-4 h-4 cursor-pointer"
                />
              </label>
              <input
                type="number"
                min={10}
                max={100}
                disabled={!config.alertOnRam}
                value={config.ramThreshold}
                onChange={(e) => setConfig({ ...config, ramThreshold: Number(e.target.value) || 90 })}
                className="w-full px-3 py-1.5 rounded-lg bg-white border border-slate-200 font-bold text-slate-900 disabled:opacity-50"
              />
            </div>

            <div className={`p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 ${!config.alertOnDisk ? 'opacity-65' : ''}`}>
              <label className="flex items-center justify-between gap-2 font-bold text-slate-700 cursor-pointer">
                <span>{isVi ? 'Cảnh báo Ổ đĩa (≥ %)' : 'Alert Disk (≥ %)'}</span>
                <input
                  type="checkbox"
                  checked={config.alertOnDisk}
                  onChange={(e) => setConfig({ ...config, alertOnDisk: e.target.checked })}
                  className="accent-[#F26522] w-4 h-4 cursor-pointer"
                />
              </label>
              <input
                type="number"
                min={10}
                max={100}
                disabled={!config.alertOnDisk}
                value={config.diskThreshold}
                onChange={(e) => setConfig({ ...config, diskThreshold: Number(e.target.value) || 90 })}
                className="w-full px-3 py-1.5 rounded-lg bg-white border border-slate-200 font-bold text-slate-900 disabled:opacity-50"
              />
            </div>
          </div>

          {/* Service Health Checkboxes */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
              <label className="flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.alertOnDockerDown}
                  onChange={(e) => setConfig({ ...config, alertOnDockerDown: e.target.checked })}
                  className="accent-[#F26522] w-4 h-4"
                />
                <span>{isVi ? 'Báo ngay khi Docker Container bị dừng (Down)' : 'Alert when Docker Container is Down'}</span>
              </label>

              {config.alertOnDockerDown && (
                <div className="space-y-2">
                  <div className="text-[11px] text-slate-500">
                    {isVi
                      ? 'Chọn container cụ thể cần canh gác (bỏ trống = theo dõi tất cả):'
                      : 'Pick specific containers to watch (none selected = watch all):'}
                  </div>
                  {localContainers.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => setWatchedText('')}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                          selectedWatchedList.length === 0
                            ? 'bg-[#1B2537] text-white border-[#1B2537]'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {isVi ? 'Tất cả container' : 'All containers'}
                      </button>
                      {localContainers.map((c) => {
                        const picked = selectedWatchedList.includes(c.name);
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => toggleWatchedContainer(c.name)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-semibold border transition cursor-pointer flex items-center gap-1.5 ${
                              picked
                                ? 'bg-[#F26522] text-white border-[#F26522]'
                                : 'bg-white text-slate-700 border-slate-200 hover:border-orange-300'
                            }`}
                            title={c.image}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                picked ? 'bg-white' : c.state === 'running' ? 'bg-emerald-500' : 'bg-slate-400'
                              }`}
                            />
                            <span>{c.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <input
                    type="text"
                    value={watchedText}
                    onChange={(e) => setWatchedText(e.target.value)}
                    placeholder={
                      isVi
                        ? 'Hoặc gõ tên container (cách nhau dấu phẩy)...'
                        : 'Or type container names (comma-separated)...'
                    }
                    className="w-full px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 font-mono text-[11px]"
                  />
                </div>
              )}
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center">
              <label className="flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.alertOnVmOffline}
                  onChange={(e) => setConfig({ ...config, alertOnVmOffline: e.target.checked })}
                  className="accent-[#F26522] w-4 h-4"
                />
                <span>
                  {isVi
                    ? 'Báo ngay khi bất kỳ máy chủ VM nào trong Cụm bị Offline'
                    : 'Alert when any Cluster VM Node goes Offline'}
                </span>
              </label>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={cancelEditor}
              className="px-4 py-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold cursor-pointer"
            >
              {isVi ? 'Hủy' : 'Cancel'}
            </button>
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
      </div>
    );
  }

  // =========================================================================
  // VIEW 1 (DEFAULT): TRANSPARENT OVERVIEW OF CONFIGURED ALERTS
  // =========================================================================
  return (
    <div className="max-w-5xl space-y-5">
      {/* Top Status Banner */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-orange-50 text-[#F26522] flex items-center justify-center shrink-0">
            <Bell className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-extrabold text-slate-900">
                {isVi ? 'Cảnh Báo Sự Cố Tự Động Qua Gmail' : 'Automated Gmail System & Docker Alerts'}
              </h2>
              {savedConfig.enabled ? (
                effectiveEmail ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    <span>{isVi ? 'Đang giám sát (mỗi 60s)' : 'Monitoring Active (60s)'}</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-700 text-[11px] font-bold">
                    <AlertTriangle className="w-3 h-3" />
                    <span>{isVi ? 'Chưa có email nhận' : 'Missing Recipient Email'}</span>
                  </span>
                )
              ) : (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-500 text-[11px] font-bold">
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                  <span>{isVi ? 'Đang tạm dừng' : 'Monitoring Paused'}</span>
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {isVi
                ? `Theo dõi tình trạng hệ thống${snapshot?.hostname ? ` trên ${snapshot.hostname}` : ''} và gửi email khi có sự cố.`
                : `Tracks configured incident rules${snapshot?.hostname ? ` on ${snapshot.hostname}` : ''} and sends Gmail alerts.`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCheckNow}
            disabled={checking}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
            <span>{isVi ? 'Quét Ngay' : 'Check Now'}</span>
          </button>
          <button
            type="button"
            onClick={handleSendTest}
            disabled={testing || !canSendTestOverview}
            title={
              !canSendTestOverview
                ? isVi
                  ? 'Cần có email người nhận trước khi gửi thử'
                  : 'Configure recipient email first'
                : undefined
            }
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#1B2537] hover:bg-slate-800 text-white text-xs font-bold cursor-pointer disabled:opacity-40"
          >
            <Send className="w-3.5 h-3.5 text-[#F26522]" />
            <span>{testing ? '...' : isVi ? 'Gửi Mail Thử' : 'Send Test Email'}</span>
          </button>
          <button
            type="button"
            onClick={() => openEditor('create')}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#F26522] hover:bg-orange-600 text-white text-xs font-bold cursor-pointer shadow-2xs"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{isVi ? 'Tạo cảnh báo mới' : 'Create Alert'}</span>
          </button>
        </div>
      </div>

      {/* Delivery & Monitor Status Summary Strip */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex flex-wrap items-center justify-between gap-4 text-xs">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2.5">
          {/* Quick 1-click monitor toggle */}
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                persistPartialConfig(
                  { enabled: !savedConfig.enabled },
                  !savedConfig.enabled ? 'Đã bật giám sát cảnh báo tự động!' : 'Đã tạm dừng giám sát cảnh báo.',
                  !savedConfig.enabled ? 'Enabled automated alert monitoring!' : 'Paused automated alert monitoring.'
                )
              }
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold border transition cursor-pointer ${
                savedConfig.enabled
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
                  : 'bg-slate-100 border-slate-200 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <Power className="w-3.5 h-3.5" />
              <span>{savedConfig.enabled ? (isVi ? 'Giám sát: BẬT' : 'Monitor: ON') : (isVi ? 'Giám sát: TẮT' : 'Monitor: OFF')}</span>
            </button>
          </div>

          {/* Delivery Channel */}
          <div className="flex items-center gap-1.5">
            <span className="text-slate-400 font-medium">{isVi ? 'Kênh gửi:' : 'Channel:'}</span>
            <span className="font-bold text-slate-800">
              {savedConfig.deliveryMode === 'relay'
                ? isVi
                  ? '🚀 SmartMac Tự động'
                  : '🚀 SmartMac Relay'
                : isVi
                ? '📧 Gmail cá nhân'
                : '📧 Personal Gmail'}
            </span>
          </div>

          {/* Recipient Email */}
          <div className="flex items-center gap-1.5">
            <span className="text-slate-400 font-medium">{isVi ? 'Email nhận:' : 'Recipient:'}</span>
            {effectiveEmail ? (
              <span className="font-mono font-bold text-slate-800">{effectiveEmail}</span>
            ) : (
              <button
                type="button"
                onClick={() => openEditor('edit')}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-50 border border-rose-200 text-rose-600 font-bold hover:bg-rose-100 cursor-pointer"
              >
                <span>{isVi ? 'Chưa nhập email nhận — Thiết lập ngay →' : 'Not set — Configure →'}</span>
              </button>
            )}
          </div>

          {/* Cooldown */}
          <div className="flex items-center gap-1.5">
            <span className="text-slate-400 font-medium">{isVi ? 'Chống spam:' : 'Cooldown:'}</span>
            <span className="font-bold text-slate-800">
              {isVi ? `Nghỉ ${savedConfig.cooldownMinutes} phút / lỗi` : `${savedConfig.cooldownMinutes}m / alert`}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => openEditor('edit')}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold cursor-pointer shrink-0"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span>{isVi ? 'Cài đặt kênh' : 'Configure'}</span>
        </button>
      </div>

      {/* Gmail Connection Warning (only when Personal Gmail mode is active and not connected) */}
      {savedConfig.deliveryMode === 'gmail' && !gmailConnected && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5 text-amber-800">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              <strong>{isVi ? 'Chưa kết nối Gmail cá nhân:' : 'Personal Gmail not connected:'}</strong>{' '}
              {isVi
                ? 'Hãy kết nối tài khoản Gmail của bạn hoặc bấm "Cài đặt kênh" để chuyển sang SmartMac Tự động.'
                : 'Connect your Gmail account or click "Configure" to switch to SmartMac Auto-Send.'}
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenGmailConnect}
            className="px-3.5 py-1.5 rounded-lg bg-[#F26522] hover:bg-orange-600 text-white font-bold flex items-center gap-1 cursor-pointer"
          >
            <Mail className="w-3.5 h-3.5" />
            <span>{isVi ? 'Kết Nối Gmail Ngay' : 'Connect Gmail Now'}</span>
            <ExternalLink className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Active Rules List */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-2xs space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
            <h3 className="text-sm font-extrabold text-slate-900">
              {isVi
                ? `Cảnh Báo Đang Thiết Lập (${activeRules.length}/${allRules.length} đang bật)`
                : `Configured Alert Rules (${activeRules.length}/${allRules.length} active)`}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => openEditor('edit')}
            className="text-xs font-bold text-[#F26522] hover:underline cursor-pointer"
          >
            {isVi ? 'Tùy chỉnh ngưỡng & mẫu →' : 'Customize thresholds & presets →'}
          </button>
        </div>

        {!savedConfig.enabled && activeRules.length > 0 && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-800">
            <span>
              {isVi
                ? 'Giám sát nền đang tạm dừng — các quy tắc bên dưới sẽ chưa tự động gửi email cho tới khi bạn bật lại.'
                : 'Background monitoring is paused — active rules below will not send emails until you turn monitoring ON.'}
            </span>
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                persistPartialConfig(
                  { enabled: true },
                  'Đã bật giám sát cảnh báo tự động!',
                  'Enabled automated alert monitoring!'
                )
              }
              className="px-3 py-1 rounded-lg bg-[#F26522] hover:bg-orange-600 text-white font-bold cursor-pointer shrink-0"
            >
              {isVi ? 'Bật giám sát ngay' : 'Turn Monitor ON'}
            </button>
          </div>
        )}

        {loading ? (
          <div className="p-6 text-center text-xs text-slate-400">
            {isVi ? 'Đang tải cấu hình cảnh báo...' : 'Loading alert rules...'}
          </div>
        ) : activeRules.length === 0 ? (
          <div className="p-8 rounded-xl bg-slate-50 border border-dashed border-slate-200 text-center space-y-2.5">
            <p className="text-xs text-slate-500">
              {isVi
                ? 'Hiện chưa có quy tắc cảnh báo nào được bật.'
                : 'No alert rules are currently enabled.'}
            </p>
            <button
              type="button"
              onClick={() => openEditor('create')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#F26522] hover:bg-orange-600 text-white text-xs font-bold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{isVi ? 'Tạo cảnh báo mới' : 'Create Alert'}</span>
            </button>
          </div>
        ) : (
          <div className="space-y-2.5">
            {activeRules.map((rule) => (
              <div
                key={rule.id}
                className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-start justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <div className="w-9 h-9 rounded-lg bg-white border border-slate-200 flex items-center justify-center shrink-0 mt-0.5">
                    {rule.icon}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-extrabold text-slate-900">{rule.title}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          rule.severity === 'critical'
                            ? 'bg-rose-100 text-rose-700'
                            : 'bg-amber-100 text-amber-700'
                        }`}
                      >
                        {rule.severity === 'critical'
                          ? isVi
                            ? 'Khẩn cấp'
                            : 'Critical'
                          : isVi
                          ? 'Cảnh báo'
                          : 'Warning'}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          savedConfig.enabled
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-slate-100 text-slate-500 border border-slate-200'
                        }`}
                      >
                        {savedConfig.enabled
                          ? isVi
                            ? 'Đang theo dõi'
                            : 'Watching'
                          : isVi
                          ? 'Chờ bật giám sát'
                          : 'Waiting'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 mt-1 text-xs text-slate-700">
                      <span>{rule.condition}</span>
                      {rule.liveLabel && (
                        <span
                          className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-bold border ${
                            rule.liveAlert
                              ? 'bg-rose-50 border-rose-200 text-rose-700'
                              : 'bg-white border-slate-200 text-slate-600'
                          }`}
                        >
                          {rule.liveLabel}
                        </span>
                      )}
                    </div>

                    {rule.extra}

                    <div className="text-[11px] text-slate-500 mt-2">
                      {isVi ? 'Gửi tới:' : 'Notify:'}{' '}
                      <span className="font-mono font-semibold text-slate-700">
                        {effectiveEmail || (isVi ? 'Chưa nhập email' : 'No email')}
                      </span>{' '}
                      · {isVi ? `Nghỉ ${savedConfig.cooldownMinutes} phút` : `Cooldown ${savedConfig.cooldownMinutes}m`}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 text-xs shrink-0">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      persistPartialConfig(
                        rule.togglePatchOff,
                        `Đã tắt cảnh báo "${rule.title}".`,
                        `Disabled "${rule.title}" alert.`
                      )
                    }
                    className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-rose-50 text-slate-600 hover:text-rose-600 border border-slate-200 font-bold cursor-pointer"
                  >
                    {isVi ? 'Tắt' : 'Disable'}
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditor('edit')}
                    className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 font-bold cursor-pointer"
                  >
                    {isVi ? 'Chỉnh sửa' : 'Edit'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Inactive Rules List (transparently shows what is currently turned OFF) */}
      {inactiveRules.length > 0 && (
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-2xs space-y-3">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
            {isVi ? `Cảnh báo đang tắt (${inactiveRules.length})` : `Disabled Rules (${inactiveRules.length})`}
          </h3>
          <div className="divide-y divide-slate-100">
            {inactiveRules.map((rule) => (
              <div
                key={rule.id}
                className="py-2.5 flex flex-wrap items-center justify-between gap-3 opacity-80"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-center shrink-0">
                    {rule.icon}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-800">{rule.title}</div>
                    <div className="text-[11px] text-slate-500">{rule.condition}</div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 text-xs shrink-0">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      persistPartialConfig(
                        rule.togglePatchOn,
                        `Đã bật cảnh báo "${rule.title}"!`,
                        `Enabled "${rule.title}" alert!`
                      )
                    }
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 font-bold cursor-pointer"
                  >
                    {isVi ? 'Bật ngay' : 'Enable'}
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditor('edit')}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold cursor-pointer"
                  >
                    {isVi ? 'Thiết lập' : 'Setup'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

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
                      {new Date(h.timestamp).toLocaleString('en-GB', {
                        day: '2-digit',
                        month: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                        hour12: false,
                      })}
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
});
