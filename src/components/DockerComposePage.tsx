import React, { useState, useEffect, useMemo } from 'react';
import {
  RefreshCw,
  Search,
  Trash2,
  Play,
  Square,
  RotateCw,
  Terminal,
  Box,
  Layers,
  HardDrive,
  Cpu,
  Copy,
  Check,
  X,
  AlertTriangle,
} from 'lucide-react';
import type { Lang } from '../i18n';

interface DockerContainer {
  id: string;
  name: string;
  image: string;
  status: string;
  state: string;
  ports: string;
  size: string;
  createdAt: string;
  networks: string;
  composeProject: string;
  composeService: string;
  cpuPercent: string;
  memUsage: string;
  memPercent: string;
}

interface DockerImage {
  id: string;
  repository: string;
  tag: string;
  size: string;
  createdSince: string;
}

interface ClusterNodeSummary {
  id: string;
  name: string;
  url: string;
}

export function DockerComposePage({
  lang,
  activeNodeId,
  clusterNodes,
  onToast,
}: {
  lang: Lang;
  activeNodeId: string;
  clusterNodes: ClusterNodeSummary[];
  onToast: (msg: string, type?: 'ok' | 'err') => void;
}) {
  const isVi = lang === 'vi';
  const [selectedNode, setSelectedNode] = useState<string>(activeNodeId || 'local');
  const [subTab, setSubTab] = useState<'containers' | 'images'>('containers');
  const [statusFilter, setStatusFilter] = useState<'all' | 'running' | 'stopped'>('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [available, setAvailable] = useState(true);
  const [containers, setContainers] = useState<DockerContainer[]>([]);
  const [images, setImages] = useState<DockerImage[]>([]);
  const [logModal, setLogModal] = useState<{ name: string; content: string } | null>(null);
  const [copiedLog, setCopiedLog] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadDocker = async (nodeId: string) => {
    setSelectedNode(nodeId);
    setLoading(true);
    try {
      const res = await fetch(`/api/cluster/nodes/${encodeURIComponent(nodeId)}/docker`);
      const data = await res.json();
      setAvailable(Boolean(data.available));
      setContainers(data.containers || []);
      setImages(data.images || []);
    } catch {
      setAvailable(false);
      setContainers([]);
      setImages([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDocker(activeNodeId || 'local');
  }, [activeNodeId]);

  const handleAction = async (
    container: DockerContainer,
    action: 'start' | 'stop' | 'restart' | 'logs' | 'rm'
  ) => {
    if (action === 'rm') {
      const confirmed = window.confirm(
        isVi
          ? `Xác nhận XÓA container "${container.name}"? Hành động này sẽ được ghi vào Nhật ký Bảo mật.`
          : `Confirm REMOVE container "${container.name}"? This action is recorded in the Security Audit Log.`
      );
      if (!confirmed) return;
    }

    setBusyId(container.id);
    try {
      const res = await fetch(`/api/cluster/nodes/${encodeURIComponent(selectedNode)}/docker/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ containerId: container.id, action }),
      });
      const data = await res.json();
      if (action === 'logs') {
        setLogModal({ name: container.name, content: data.output || '(No logs available)' });
      } else {
        onToast(data.output || `Docker ${action}: ${container.name}`, data.ok ? 'ok' : 'err');
        await loadDocker(selectedNode);
      }
    } catch (err: any) {
      onToast(err?.message || 'Docker action failed', 'err');
    } finally {
      setBusyId(null);
    }
  };

  const stats = useMemo(() => {
    const running = containers.filter((c) => c.state === 'running').length;
    const stopped = containers.length - running;
    const projects = new Set(containers.map((c) => c.composeProject).filter(Boolean)).size;
    return { total: containers.length, running, stopped, projects, images: images.length };
  }, [containers, images]);

  const filteredContainers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return containers.filter((c) => {
      if (statusFilter === 'running' && c.state !== 'running') return false;
      if (statusFilter === 'stopped' && c.state === 'running') return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.image.toLowerCase().includes(q) ||
        (c.composeProject || '').toLowerCase().includes(q) ||
        (c.ports || '').toLowerCase().includes(q)
      );
    });
  }, [containers, search, statusFilter]);

  const filteredImages = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return images;
    return images.filter(
      (img) =>
        img.repository.toLowerCase().includes(q) ||
        img.tag.toLowerCase().includes(q) ||
        img.id.toLowerCase().includes(q)
    );
  }, [images, search]);

  return (
    <div className="space-y-5">
      {/* Top DevOps KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold text-slate-400 uppercase">
              {isVi ? 'Tổng Containers' : 'Total Containers'}
            </div>
            <div className="text-2xl font-extrabold text-slate-900 mt-1">{stats.total}</div>
            <div className="text-[11px] text-emerald-600 font-semibold mt-0.5">
              {stats.running} {isVi ? 'đang chạy' : 'running'} • {stats.stopped} {isVi ? 'dừng' : 'stopped'}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-orange-50 text-[#F26522] flex items-center justify-center">
            <Box className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold text-slate-400 uppercase">
              {isVi ? 'Compose Stacks' : 'Compose Stacks'}
            </div>
            <div className="text-2xl font-extrabold text-indigo-700 mt-1">{stats.projects}</div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {isVi ? 'Dự án Docker Compose' : 'Active Compose projects'}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
            <Layers className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold text-slate-400 uppercase">
              {isVi ? 'Docker Images' : 'Docker Images'}
            </div>
            <div className="text-2xl font-extrabold text-slate-900 mt-1">{stats.images}</div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {isVi ? 'Ảnh đã tải trên máy' : 'Cached local images'}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
            <HardDrive className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold text-slate-400 uppercase">
              {isVi ? 'Node Đang Xem' : 'Target Node'}
            </div>
            <div className="text-lg font-extrabold text-slate-900 mt-1 truncate max-w-[140px]">
              {selectedNode === 'local' ? 'Local Host' : selectedNode}
            </div>
            <div className="text-[11px] text-emerald-600 font-semibold mt-0.5">
              {available ? 'Docker Engine Online' : 'Docker Offline'}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center">
            <Cpu className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Controls Bar: Node Switcher + Sub-tabs + Search + Refresh */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {/* Containers / Images Switch */}
            <div className="flex rounded-lg bg-slate-100 p-1 text-xs font-bold">
              <button
                onClick={() => setSubTab('containers')}
                className={`px-3 py-1 rounded-md cursor-pointer transition ${
                  subTab === 'containers' ? 'bg-white text-[#F26522] shadow-2xs' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Containers ({containers.length})
              </button>
              <button
                onClick={() => setSubTab('images')}
                className={`px-3 py-1 rounded-md cursor-pointer transition ${
                  subTab === 'images' ? 'bg-white text-[#F26522] shadow-2xs' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Images ({images.length})
              </button>
            </div>

            {subTab === 'containers' && (
              <div className="flex rounded-lg bg-slate-100 p-1 text-[11px] font-semibold">
                {(['all', 'running', 'stopped'] as const).map((st) => (
                  <button
                    key={st}
                    onClick={() => setStatusFilter(st)}
                    className={`px-2.5 py-1 rounded-md capitalize cursor-pointer ${
                      statusFilter === st ? 'bg-[#1B2537] text-white' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {st === 'all'
                      ? isVi ? 'Tất cả' : 'All'
                      : st === 'running'
                      ? isVi ? 'Đang chạy' : 'Running'
                      : isVi ? 'Đã dừng' : 'Stopped'}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Node Selector */}
            <div className="flex items-center gap-1">
              <button
                onClick={() => loadDocker('local')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                  selectedNode === 'local' ? 'bg-[#F26522] text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                Local
              </button>
              {clusterNodes.map((n) => (
                <button
                  key={n.id}
                  onClick={() => loadDocker(n.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                    selectedNode === n.id ? 'bg-[#F26522] text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {n.name}
                </button>
              ))}
            </div>

            <div className="relative w-56">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={isVi ? 'Tìm container, image, port...' : 'Filter container, image, port...'}
                className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-[#F26522]"
              />
            </div>

            <button
              onClick={() => loadDocker(selectedNode)}
              disabled={loading}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{isVi ? 'Làm mới' : 'Refresh'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Content */}
      {!available ? (
        <div className="bg-white p-10 rounded-xl border border-dashed border-slate-300 text-center space-y-2">
          <AlertTriangle className="w-8 h-8 text-amber-500 mx-auto" />
          <div className="text-sm font-bold text-slate-800">
            {isVi ? 'Docker Daemon chưa chạy trên node này' : 'Docker Daemon is not running on this node'}
          </div>
          <p className="text-xs text-slate-500">
            {isVi
              ? 'Hãy mở Docker Desktop trên Mac hoặc kiểm tra service docker trên Linux VM.'
              : 'Please start Docker Desktop locally or verify the docker service on your Linux VM.'}
          </p>
        </div>
      ) : subTab === 'images' ? (
        <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <th className="py-3 px-4 font-bold">Repository</th>
                <th className="py-3 px-4 font-bold">Tag</th>
                <th className="py-3 px-4 font-bold">Image ID</th>
                <th className="py-3 px-4 font-bold">Size</th>
                <th className="py-3 px-4 font-bold">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredImages.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400">
                    {isVi ? 'Không tìm thấy Docker Image nào.' : 'No Docker images found.'}
                  </td>
                </tr>
              ) : (
                filteredImages.map((img, i) => (
                  <tr key={`${img.id}-${i}`} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-bold text-slate-900">{img.repository}</td>
                    <td className="py-3 px-4">
                      <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-mono text-[11px] font-semibold">
                        {img.tag}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-400">{img.id.slice(0, 12)}</td>
                    <td className="py-3 px-4 font-bold text-[#F26522]">{img.size}</td>
                    <td className="py-3 px-4 text-slate-500">{img.createdSince}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : filteredContainers.length === 0 ? (
        <div className="bg-white p-10 rounded-xl border border-dashed border-slate-300 text-center text-xs text-slate-500">
          {isVi ? 'Không có container nào khớp bộ lọc.' : 'No containers match the current filter.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {filteredContainers.map((c) => (
            <div
              key={c.id}
              className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs hover:border-orange-300 transition space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span
                    className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                      c.state === 'running' ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
                    }`}
                  />
                  <span className="font-extrabold text-sm text-slate-900">{c.name}</span>
                  <span className="text-[11px] font-mono text-slate-400">{c.id.slice(0, 12)}</span>
                  {c.composeProject && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                      compose: {c.composeProject}
                      {c.composeService ? ` / ${c.composeService}` : ''}
                    </span>
                  )}
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      c.state === 'running'
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {c.status}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0 text-xs">
                  <button
                    disabled={busyId === c.id}
                    onClick={() => handleAction(c, c.state === 'running' ? 'restart' : 'start')}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 font-bold cursor-pointer disabled:opacity-50"
                  >
                    {c.state === 'running' ? <RotateCw className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    <span>{c.state === 'running' ? 'Restart' : 'Start'}</span>
                  </button>
                  {c.state === 'running' && (
                    <button
                      disabled={busyId === c.id}
                      onClick={() => handleAction(c, 'stop')}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 font-bold cursor-pointer disabled:opacity-50"
                    >
                      <Square className="w-3.5 h-3.5" />
                      <span>Stop</span>
                    </button>
                  )}
                  <button
                    disabled={busyId === c.id}
                    onClick={() => handleAction(c, 'logs')}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold cursor-pointer"
                  >
                    <Terminal className="w-3.5 h-3.5" />
                    <span>Logs</span>
                  </button>
                  <button
                    disabled={busyId === c.id}
                    onClick={() => handleAction(c, 'rm')}
                    className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 border border-transparent hover:border-rose-200 cursor-pointer"
                    title={isVi ? 'Xóa Container' : 'Remove Container'}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-5 gap-3 pt-2.5 border-t border-slate-100 text-xs">
                <div className="min-w-0">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Image</span>
                  <span className="font-mono font-semibold text-slate-800 truncate block" title={c.image}>
                    {c.image}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">CPU / Memory</span>
                  <span className="font-mono font-semibold text-indigo-700">
                    {c.cpuPercent} • {c.memUsage}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Disk Size</span>
                  <span className="font-mono font-semibold text-[#F26522]">{c.size}</span>
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Ports</span>
                  <span className="font-mono text-slate-700 truncate block" title={c.ports || 'none'}>
                    {c.ports || '—'}
                  </span>
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Network / Created</span>
                  <span className="font-mono text-slate-600 truncate block" title={`${c.networks} • ${c.createdAt}`}>
                    {c.networks || 'default'} • {c.createdAt}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Container Logs Drawer / Modal */}
      {logModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#0F172A] text-slate-100 rounded-2xl border border-slate-700 shadow-2xl max-w-4xl w-full overflow-hidden flex flex-col max-h-[80vh]">
            <div className="px-4 py-3 bg-slate-900 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold">
                <Terminal className="w-4 h-4 text-[#F26522]" />
                <span>Docker Logs: {logModal.name} (last 80 lines)</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(logModal.content);
                    setCopiedLog(true);
                    setTimeout(() => setCopiedLog(false), 1800);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                >
                  {copiedLog ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedLog ? 'Copied' : 'Copy'}</span>
                </button>
                <button
                  onClick={() => setLogModal(null)}
                  className="p-1 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <pre className="p-4 text-[11px] font-mono text-emerald-300 overflow-auto whitespace-pre-wrap flex-1">
              {logModal.content}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
