import React, { useState, useEffect } from 'react';
import {
  Server,
  Terminal,
  Plus,
  Trash2,
  RefreshCw,
  Box,
  Activity,
  Play,
  Square,
  RotateCw,
  ExternalLink,
  X,
} from 'lucide-react';
import type { Lang } from '../i18n';
import { smartConfirm } from './ConfirmModal';

interface VpsProfile {
  id: string;
  name: string;
  host: string;
  port: number;
  username: string;
  authType: 'key' | 'password';
  keyPath?: string;
  tags?: string[];
}

interface VpsTelemetry {
  ok: boolean;
  hostname?: string;
  osName?: string;
  uptime?: string;
  cpuCores?: number;
  loadAvg?: string;
  ramUsedMb?: number;
  ramTotalMb?: number;
  ramPercent?: number;
  diskUsed?: string;
  diskTotal?: string;
  diskPercent?: number;
  error?: string;
}

interface VpsContainer {
  id: string;
  name: string;
  image: string;
  status: string;
  state: string;
  ports: string;
}

export function VpsRemotePage({
  lang,
  onToast,
}: {
  lang: Lang;
  onToast: (msg: string, type?: 'ok' | 'err') => void;
}) {
  const isVi = lang === 'vi';
  const [servers, setServers] = useState<VpsProfile[]>([]);
  const [sshKeys, setSshKeys] = useState<Array<{ name: string; path: string }>>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [adding, setAdding] = useState(false);

  // Add Form (minimal)
  const [name, setName] = useState('');
  const [host, setHost] = useState('');
  const [port, setPort] = useState('22');
  const [username, setUsername] = useState('root');
  const [keyPath, setKeyPath] = useState('~/.ssh/id_rsa');

  // Selected VPS Sub-Tabs (Agentless SSH-Only)
  const [subTab, setSubTab] = useState<'overview' | 'docker' | 'cmd'>('overview');
  const [telemetry, setTelemetry] = useState<VpsTelemetry | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [containers, setContainers] = useState<VpsContainer[]>([]);
  const [dockerLoading, setDockerLoading] = useState(false);
  const [dockerError, setDockerError] = useState('');
  const [dockerLog, setDockerLog] = useState('');

  // Quick SSH Command
  const [cmdInput, setCmdInput] = useState('uptime && free -h && df -h /');
  const [cmdOutput, setCmdOutput] = useState('');
  const [cmdRunning, setCmdRunning] = useState(false);

  const loadServers = async () => {
    try {
      const [sRes, kRes] = await Promise.all([fetch('/api/vps/servers'), fetch('/api/vps/ssh-keys')]);
      const sData = await sRes.json();
      const kData = await kRes.json();
      const list: VpsProfile[] = sData.servers || [];
      setServers(list);
      setSshKeys(kData.keys || []);
      if (kData.keys?.[0]?.path) setKeyPath(kData.keys[0].path);
      if (list.length > 0 && !selectedId) setSelectedId(list[0].id);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadServers();
  }, []);

  const selectedServer = servers.find((s) => s.id === selectedId) || servers[0] || null;

  const handleSaveServer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!host.trim()) return;
    const res = await fetch('/api/vps/servers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: name.trim() || host.trim(),
        host: host.trim(),
        port: Number(port) || 22,
        username: username.trim() || 'root',
        authType: 'key',
        keyPath: keyPath.trim() || '~/.ssh/id_rsa',
      }),
    });
    const data = await res.json();
    if (data.ok) {
      setServers(data.servers || []);
      if (data.servers?.[0]?.id) setSelectedId(data.servers[0].id);
      setAdding(false);
      setName('');
      setHost('');
      onToast(isVi ? 'Đã lưu máy chủ VPS!' : 'Saved VPS server!');
    }
  };

  const handleDeleteServer = async (srv: VpsProfile) => {
    const ok = await smartConfirm({
      title: isVi ? `Xóa VPS "${srv.name}"?` : `Delete VPS "${srv.name}"?`,
      message: isVi
        ? `Gỡ cấu hình SSH của "${srv.username}@${srv.host}" khỏi danh sách?`
        : `Remove SSH profile "${srv.username}@${srv.host}" from the list?`,
      confirmText: isVi ? 'Xóa VPS' : 'Delete VPS',
      cancelText: isVi ? 'Hủy' : 'Cancel',
      variant: 'danger',
    });
    if (!ok) return;
    const res = await fetch(`/api/vps/servers/${encodeURIComponent(srv.id)}`, { method: 'DELETE' });
    const data = await res.json();
    setServers(data.servers || []);
    if (selectedId === srv.id) setSelectedId(data.servers?.[0]?.id || '');
    onToast(isVi ? 'Đã xóa VPS' : 'Deleted VPS');
  };

  const handleInspectOverview = async (srv: VpsProfile) => {
    setInspecting(true);
    setTelemetry(null);
    try {
      const res = await fetch('/api/vps/inspect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ server: srv }),
      });
      const data = await res.json();
      setTelemetry(data);
    } finally {
      setInspecting(false);
    }
  };

  const handleLoadDocker = async (srv: VpsProfile) => {
    setDockerLoading(true);
    setDockerError('');
    setDockerLog('');
    try {
      const res = await fetch('/api/vps/docker', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ server: srv }),
      });
      const data = await res.json();
      if (data.ok) {
        setContainers(data.containers || []);
      } else {
        setContainers([]);
        setDockerError(data.error || 'Failed to list Docker containers via SSH');
      }
    } finally {
      setDockerLoading(false);
    }
  };

  const handleDockerAction = async (containerId: string, action: 'start' | 'stop' | 'restart' | 'logs') => {
    if (!selectedServer) return;
    const res = await fetch('/api/vps/docker/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ server: selectedServer, containerId, action }),
    });
    const data = await res.json();
    if (action === 'logs') {
      setDockerLog(data.output || '(Empty logs)');
    } else {
      onToast(data.output || `Docker ${action} done`, data.ok ? 'ok' : 'err');
      handleLoadDocker(selectedServer);
    }
  };

  const handleRunCommand = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!selectedServer || !cmdInput.trim()) return;
    setCmdRunning(true);
    try {
      const res = await fetch('/api/vps/exec', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ server: selectedServer, command: cmdInput }),
      });
      const data = await res.json();
      setCmdOutput(data.output || '(No output)');
    } finally {
      setCmdRunning(false);
    }
  };

  const handleOpenNativeTerminal = async (srv: VpsProfile) => {
    const res = await fetch('/api/vps/terminal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(srv),
    });
    const data = await res.json();
    onToast(data.message, data.ok ? 'ok' : 'err');
  };

  return (
    <div className="space-y-4">
      {/* Minimal Header */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-extrabold text-slate-900">
            {isVi ? 'Quản Lý VPS Từ Xa Qua SSH (Không Cần Cài Agent)' : 'Agentless SSH-Only VPS Manager'}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {isVi
              ? 'Chỉ cần SSH Key — xem ngay CPU/RAM/Disk, điều khiển Docker và chạy lệnh trên VPS mà không cần mở thêm port.'
              : 'SSH Key only — inspect CPU/RAM/Disk, manage Docker containers, and run commands without installing anything on the VPS.'}
          </p>
        </div>
        <button
          onClick={() => setAdding((v) => !v)}
          className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#F26522] hover:bg-orange-600 text-white text-xs font-bold cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{isVi ? 'Thêm VPS' : 'Add VPS'}</span>
        </button>
      </div>

      {/* Minimal Add VPS Form */}
      {adding && (
        <form onSubmit={handleSaveServer} className="bg-white p-4 rounded-xl border-2 border-orange-200 space-y-3 text-xs">
          <div className="font-bold text-slate-900">{isVi ? 'Thêm Máy Chủ VPS Mới' : 'Add New VPS Server'}</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={isVi ? 'Tên (vd: VPS Web)' : 'Name (e.g. Prod VPS)'}
              className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-800"
            />
            <input
              type="text"
              required
              value={host}
              onChange={(e) => setHost(e.target.value)}
              placeholder="IP / Host (103.x.x.x)"
              className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 font-mono text-slate-800"
            />
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="User (root / ubuntu)"
              className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-800"
            />
            <input
              type="text"
              value={keyPath}
              onChange={(e) => setKeyPath(e.target.value)}
              list="ssh-key-options"
              placeholder="~/.ssh/id_rsa"
              className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 font-mono text-slate-800"
            />
            <datalist id="ssh-key-options">
              {sshKeys.map((k) => (
                <option key={k.path} value={k.path} />
              ))}
            </datalist>
            <div className="flex gap-2">
              <button type="submit" className="flex-1 py-2 rounded-lg bg-[#F26522] text-white font-bold cursor-pointer">
                {isVi ? 'Lưu' : 'Save'}
              </button>
              <button
                type="button"
                onClick={() => setAdding(false)}
                className="px-3 py-2 rounded-lg bg-slate-100 text-slate-600 font-semibold cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Main 2-Column Clean Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: VPS List */}
        <div className="lg:col-span-4 space-y-2">
          {servers.map((srv) => {
            const active = selectedServer?.id === srv.id;
            return (
              <div
                key={srv.id}
                onClick={() => {
                  setSelectedId(srv.id);
                  setTelemetry(null);
                  setContainers([]);
                  setDockerError('');
                  setCmdOutput('');
                }}
                className={`p-3.5 rounded-xl bg-white border transition cursor-pointer flex items-center justify-between gap-2 ${
                  active ? 'border-2 border-[#F26522] shadow-xs' : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                      active ? 'bg-orange-50 text-[#F26522]' : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    <Server className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 truncate">{srv.name}</div>
                    <div className="text-[11px] font-mono text-slate-400 truncate">
                      {srv.username}@{srv.host}:{srv.port}
                    </div>
                  </div>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDeleteServer(srv);
                  }}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>

        {/* Right: Selected VPS Workspace */}
        <div className="lg:col-span-8">
          {!selectedServer ? (
            <div className="bg-white p-10 rounded-xl border border-dashed border-slate-300 text-center text-xs text-slate-500">
              {isVi ? 'Chọn hoặc thêm 1 máy chủ VPS để bắt đầu quản lý qua SSH.' : 'Select or add a VPS server to manage over SSH.'}
            </div>
          ) : (
            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-2xs space-y-4">
              {/* Selected VPS Top Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                <div>
                  <div className="text-sm font-extrabold text-slate-900">{selectedServer.name}</div>
                  <div className="text-[11px] font-mono text-slate-400">
                    ssh -p {selectedServer.port} {selectedServer.username}@{selectedServer.host}
                  </div>
                </div>
                <button
                  onClick={() => handleOpenNativeTerminal(selectedServer)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-[#F26522]" />
                  <span>{isVi ? 'Mở Terminal SSH' : 'Open Native SSH'}</span>
                </button>
              </div>

              {/* 3 Minimal Sub-Tabs */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex rounded-lg bg-slate-100 p-1 text-xs font-bold">
                  <button
                    onClick={() => setSubTab('overview')}
                    className={`px-3 py-1 rounded-md flex items-center gap-1.5 cursor-pointer ${
                      subTab === 'overview' ? 'bg-white text-[#F26522] shadow-2xs' : 'text-slate-600'
                    }`}
                  >
                    <Activity className="w-3.5 h-3.5" />
                    <span>{isVi ? 'Tình trạng máy' : 'Health'}</span>
                  </button>
                  <button
                    onClick={() => setSubTab('docker')}
                    className={`px-3 py-1 rounded-md flex items-center gap-1.5 cursor-pointer ${
                      subTab === 'docker' ? 'bg-white text-[#F26522] shadow-2xs' : 'text-slate-600'
                    }`}
                  >
                    <Box className="w-3.5 h-3.5" />
                    <span>Docker</span>
                  </button>
                  <button
                    onClick={() => setSubTab('cmd')}
                    className={`px-3 py-1 rounded-md flex items-center gap-1.5 cursor-pointer ${
                      subTab === 'cmd' ? 'bg-white text-[#F26522] shadow-2xs' : 'text-slate-600'
                    }`}
                  >
                    <Terminal className="w-3.5 h-3.5" />
                    <span>{isVi ? 'Lệnh nhanh' : 'Quick SSH'}</span>
                  </button>
                </div>

                {subTab === 'overview' && (
                  <button
                    onClick={() => handleInspectOverview(selectedServer)}
                    disabled={inspecting}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F26522] hover:bg-orange-600 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${inspecting ? 'animate-spin' : ''}`} />
                    <span>{inspecting ? (isVi ? 'Đang kết nối SSH...' : 'Connecting...') : (isVi ? 'Đọc Thông Số (SSH)' : 'Inspect via SSH')}</span>
                  </button>
                )}

                {subTab === 'docker' && (
                  <button
                    onClick={() => handleLoadDocker(selectedServer)}
                    disabled={dockerLoading}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F26522] hover:bg-orange-600 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${dockerLoading ? 'animate-spin' : ''}`} />
                    <span>{dockerLoading ? '...' : (isVi ? 'Tải Docker (SSH)' : 'Load Docker via SSH')}</span>
                  </button>
                )}
              </div>

              {/* SUB-TAB 1: AGENTLESS SSH HEALTH OVERVIEW */}
              {subTab === 'overview' && (
                <div>
                  {!telemetry ? (
                    <div className="p-8 rounded-xl bg-slate-50 border border-dashed border-slate-200 text-center text-xs text-slate-500">
                      {isVi
                        ? 'Bấm "Đọc Thông Số (SSH)" ở trên để xem CPU, RAM, Ổ đĩa và Uptime của VPS này mà không cần cài gì thêm.'
                        : 'Click "Inspect via SSH" above to pull CPU, RAM, Disk, and Uptime over SSH without installing any agent.'}
                    </div>
                  ) : !telemetry.ok ? (
                    <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-mono whitespace-pre-wrap">
                      {telemetry.error}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                          <div className="text-[10px] text-slate-400 uppercase font-bold">CPU Load</div>
                          <div className="text-lg font-extrabold text-slate-900 mt-0.5">{telemetry.loadAvg}</div>
                          <div className="text-[11px] text-slate-500">{telemetry.cpuCores} cores</div>
                        </div>
                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                          <div className="text-[10px] text-slate-400 uppercase font-bold">RAM</div>
                          <div className="text-lg font-extrabold text-indigo-700 mt-0.5">{telemetry.ramPercent}%</div>
                          <div className="text-[11px] text-slate-500">
                            {telemetry.ramUsedMb} / {telemetry.ramTotalMb} MB
                          </div>
                        </div>
                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                          <div className="text-[10px] text-slate-400 uppercase font-bold">Disk (/)</div>
                          <div className="text-lg font-extrabold text-[#F26522] mt-0.5">{telemetry.diskPercent}%</div>
                          <div className="text-[11px] text-slate-500">
                            {telemetry.diskUsed} / {telemetry.diskTotal}
                          </div>
                        </div>
                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                          <div className="text-[10px] text-slate-400 uppercase font-bold">System</div>
                          <div className="text-xs font-extrabold text-slate-900 mt-1 truncate">{telemetry.hostname}</div>
                          <div className="text-[11px] text-slate-500 truncate">{telemetry.osName}</div>
                        </div>
                      </div>
                      <div className="text-[11px] text-slate-500 px-1">Uptime: {telemetry.uptime}</div>
                    </div>
                  )}
                </div>
              )}

              {/* SUB-TAB 2: AGENTLESS SSH DOCKER CONTROL */}
              {subTab === 'docker' && (
                <div className="space-y-3">
                  {dockerError && (
                    <div className="p-3 rounded-lg bg-rose-50 text-rose-700 text-xs font-mono">{dockerError}</div>
                  )}
                  {containers.length === 0 && !dockerError ? (
                    <div className="p-8 rounded-xl bg-slate-50 border border-dashed border-slate-200 text-center text-xs text-slate-500">
                      {isVi
                        ? 'Bấm "Tải Docker (SSH)" để xem & điều khiển các container đang chạy trên VPS này.'
                        : 'Click "Load Docker via SSH" to inspect and control containers on this VPS.'}
                    </div>
                  ) : (
                    <div className="space-y-2 text-xs">
                      {containers.map((c) => (
                        <div
                          key={c.id}
                          className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className={`w-2 h-2 rounded-full ${c.state === 'running' ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                              <span className="font-bold text-slate-900">{c.name}</span>
                              <span className="text-[11px] font-mono text-slate-500">{c.image}</span>
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {c.status} {c.ports ? `• ${c.ports}` : ''}
                            </div>
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              onClick={() => handleDockerAction(c.id, c.state === 'running' ? 'restart' : 'start')}
                              className="px-2 py-1 rounded bg-emerald-50 text-emerald-700 font-bold cursor-pointer flex items-center gap-1"
                            >
                              {c.state === 'running' ? <RotateCw className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                              <span>{c.state === 'running' ? 'Restart' : 'Start'}</span>
                            </button>
                            {c.state === 'running' && (
                              <button
                                onClick={() => handleDockerAction(c.id, 'stop')}
                                className="px-2 py-1 rounded bg-amber-50 text-amber-700 font-bold cursor-pointer flex items-center gap-1"
                              >
                                <Square className="w-3 h-3" />
                                <span>Stop</span>
                              </button>
                            )}
                            <button
                              onClick={() => handleDockerAction(c.id, 'logs')}
                              className="px-2 py-1 rounded bg-slate-200 text-slate-700 font-bold cursor-pointer"
                            >
                              Logs
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {dockerLog && (
                    <pre className="p-3 rounded-xl bg-slate-950 text-emerald-300 font-mono text-[11px] max-h-52 overflow-auto">
                      {dockerLog}
                    </pre>
                  )}
                </div>
              )}

              {/* SUB-TAB 3: QUICK SSH COMMAND */}
              {subTab === 'cmd' && (
                <div className="space-y-3">
                  <form onSubmit={handleRunCommand} className="flex gap-2">
                    <input
                      type="text"
                      value={cmdInput}
                      onChange={(e) => setCmdInput(e.target.value)}
                      className="flex-1 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 font-mono text-xs text-slate-800"
                    />
                    <button
                      type="submit"
                      disabled={cmdRunning}
                      className="px-4 py-2 rounded-lg bg-[#F26522] hover:bg-orange-600 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      {cmdRunning ? '...' : 'Run'}
                    </button>
                  </form>
                  {cmdOutput && (
                    <pre className="p-3 rounded-xl bg-slate-950 text-emerald-300 font-mono text-[11px] max-h-64 overflow-auto">
                      {cmdOutput}
                    </pre>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
