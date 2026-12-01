import React, { useState, useEffect, useMemo, useRef, Suspense } from 'react';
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
  Activity,
  HelpCircle,
  Download,
  Sparkles,
  CheckSquare,
  Filter,
  BarChart3,
  Network,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import type { Lang } from '../i18n';
import { smartConfirm } from './ConfirmModal';

const DockerAnalyticsPanel = React.lazy(() =>
  import('./DockerAnalyticsPanel').then((m) => ({ default: m.DockerAnalyticsPanel }))
);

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
  netIO?: string;
  blockIO?: string;
  pids?: string;
}

interface DockerImage {
  id: string;
  repository: string;
  tag: string;
  size: string;
  createdSince: string;
  inUse?: boolean;
}

interface ClusterNodeSummary {
  id: string;
  name: string;
  url: string;
}

function parsePercent(val?: string): number {
  if (!val) return 0;
  const n = parseFloat(val.replace('%', '').trim());
  return Number.isFinite(n) ? Math.max(0, Math.min(n, 100)) : 0;
}

function highlightMatch(line: string, query: string): React.ReactNode {
  if (!query.trim()) return line;
  const q = query.trim();
  const idx = line.toLowerCase().indexOf(q.toLowerCase());
  if (idx === -1) return line;
  return (
    <>
      {line.slice(0, idx)}
      <mark className="bg-amber-400 text-slate-950 px-0.5 rounded-xs font-bold">
        {line.slice(idx, idx + q.length)}
      </mark>
      {line.slice(idx + q.length)}
    </>
  );
}

export const DockerComposePage = React.memo(function DockerComposePage({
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
  const [subTab, setSubTab] = useState<'containers' | 'metrics' | 'analytics' | 'images'>('containers');
  const [groupBy, setGroupBy] = useState<'network' | 'compose' | 'flat'>('network');
  const [statusFilter, setStatusFilter] = useState<'all' | 'running' | 'stopped'>('all');
  const [imageFilter, setImageFilter] = useState<'all' | 'unused' | 'inuse'>('all');
  const [search, setSearch] = useState('');
  const [pageSize, setPageSize] = useState<number>(10);
  const [containerPage, setContainerPage] = useState<number>(1);
  const [imagePage, setImagePage] = useState<number>(1);
  const [loading, setLoading] = useState(false);
  const [available, setAvailable] = useState(true);
  const [containers, setContainers] = useState<DockerContainer[]>([]);
  const [images, setImages] = useState<DockerImage[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showGuide, setShowGuide] = useState(false);

  // Live Metrics Auto-Refresh
  const [metricsLive, setMetricsLive] = useState(true);

  // Batch Image Selection
  const [selectedImageIds, setSelectedImageIds] = useState<Set<string>>(new Set());
  const [deletingImages, setDeletingImages] = useState(false);

  // Advanced Log Explorer Modal State
  const [logTarget, setLogTarget] = useState<DockerContainer | null>(null);
  const [logLines, setLogLines] = useState<string[]>([]);
  const [logLoading, setLogLoading] = useState(false);
  const [logQuery, setLogQuery] = useState('');
  const [logLevel, setLogLevel] = useState<'all' | 'error' | 'warn' | 'info' | 'http_err'>('all');
  const [logTail, setLogTail] = useState<number>(300);
  const [logSince, setLogSince] = useState<string>('all');
  const [logLive, setLogLive] = useState(false);
  const [copiedLog, setCopiedLog] = useState(false);
  const dockerPollInFlightRef = useRef(false);
  const logsPollInFlightRef = useRef(false);

  const loadDocker = async (nodeId: string, silent = false) => {
    if (silent && dockerPollInFlightRef.current) return;
    setSelectedNode(nodeId);
    if (!silent) setLoading(true);
    dockerPollInFlightRef.current = true;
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
      dockerPollInFlightRef.current = false;
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    loadDocker(activeNodeId || 'local');
    setSelectedImageIds(new Set());
  }, [activeNodeId]);

  // Auto-refresh when viewing Live Metrics tab (pauses when tab is hidden & prevents overlapping polls)
  useEffect(() => {
    if (subTab !== 'metrics' || !metricsLive) return;
    const timer = setInterval(() => {
      if (document.hidden) return;
      loadDocker(selectedNode, true);
    }, 4000);
    return () => clearInterval(timer);
  }, [subTab, metricsLive, selectedNode]);

  const fetchContainerLogs = async (
    container: DockerContainer,
    opts?: { tail?: number; since?: string; silent?: boolean }
  ) => {
    if (opts?.silent && logsPollInFlightRef.current) return;
    const tail = opts?.tail ?? logTail;
    const since = opts?.since ?? logSince;
    if (!opts?.silent) setLogLoading(true);
    logsPollInFlightRef.current = true;
    try {
      const res = await fetch(`/api/cluster/nodes/${encodeURIComponent(selectedNode)}/docker/logs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          containerId: container.id,
          tail,
          since: since === 'all' ? undefined : since,
          timestamps: true,
        }),
      });
      const data = await res.json();
      setLogLines(Array.isArray(data.lines) ? data.lines : []);
    } catch {
      setLogLines(['Failed to fetch container logs.']);
    } finally {
      logsPollInFlightRef.current = false;
      if (!opts?.silent) setLogLoading(false);
    }
  };

  useEffect(() => {
    if (!logTarget || !logLive) return;
    const timer = setInterval(() => {
      if (document.hidden) return;
      fetchContainerLogs(logTarget, { silent: true });
    }, 3000);
    return () => clearInterval(timer);
  }, [logTarget, logLive, logTail, logSince, selectedNode]);

  const openLogExplorer = (container: DockerContainer) => {
    setLogTarget(container);
    setLogQuery('');
    setLogLevel('all');
    setLogLive(false);
    fetchContainerLogs(container, { tail: logTail, since: logSince });
  };

  const handleAction = async (
    container: DockerContainer,
    action: 'start' | 'stop' | 'restart' | 'rm'
  ) => {
    if (action === 'rm') {
      const confirmed = await smartConfirm({
        title: isVi ? `Xóa Container "${container.name}"?` : `Remove Container "${container.name}"?`,
        message: isVi
          ? 'Container này sẽ bị xóa vĩnh viễn và hành động sẽ được ghi vào Nhật ký Bảo mật.'
          : 'This container will be permanently removed and recorded in the Security Audit Log.',
        confirmText: isVi ? 'Xóa Container' : 'Remove Container',
        cancelText: isVi ? 'Hủy' : 'Cancel',
        variant: 'danger',
      });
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
      onToast(data.output || `Docker ${action}: ${container.name}`, data.ok ? 'ok' : 'err');
      await loadDocker(selectedNode);
    } catch (err: any) {
      onToast(err?.message || 'Docker action failed', 'err');
    } finally {
      setBusyId(null);
    }
  };

  const toggleImageSelect = (imgId: string) => {
    setSelectedImageIds((prev) => {
      const next = new Set(prev);
      if (next.has(imgId)) next.delete(imgId);
      else next.add(imgId);
      return next;
    });
  };

  const selectAllUnusedImages = () => {
    const unusedIds = images.filter((img) => !img.inUse).map((img) => img.id);
    if (unusedIds.length === 0) {
      onToast(isVi ? 'Tất cả Image hiện đều đang được sử dụng!' : 'All images are currently in use!');
      return;
    }
    setSelectedImageIds(new Set(unusedIds));
    setImageFilter('unused');
  };

  const handleDeleteSelectedImages = async () => {
    const ids = Array.from(selectedImageIds);
    if (ids.length === 0) return;
    const confirmed = await smartConfirm({
      title: isVi ? `Xóa ${ids.length} Docker Image?` : `Delete ${ids.length} Docker Image(s)?`,
      message: isVi
        ? `Xác nhận xóa ${ids.length} Docker Image đã chọn để giải phóng dung lượng ổ cứng?`
        : `Delete ${ids.length} selected Docker image(s) to free disk space?`,
      confirmText: isVi ? `Xóa ${ids.length} Image` : `Delete ${ids.length} Image(s)`,
      cancelText: isVi ? 'Hủy' : 'Cancel',
      variant: 'danger',
    });
    if (!confirmed) return;

    setDeletingImages(true);
    try {
      const res = await fetch(`/api/cluster/nodes/${encodeURIComponent(selectedNode)}/docker/images/remove`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageIds: ids, force: false }),
      });
      const data = await res.json();
      onToast(data.output || 'Image removal completed', data.ok ? 'ok' : 'err');
      setSelectedImageIds(new Set());
      await loadDocker(selectedNode);
    } finally {
      setDeletingImages(false);
    }
  };

  const handlePruneUnusedImages = async () => {
    const confirmed = await smartConfirm({
      title: isVi ? 'Dọn dẹp toàn bộ Image thừa?' : 'Prune All Unused Images?',
      message: isVi
        ? 'Xóa toàn bộ Docker Images không được sử dụng bởi container nào. An toàn — không ảnh hưởng các ứng dụng đang chạy.'
        : 'Remove all unused Docker images not referenced by any container. Safe — running apps are untouched.',
      confirmText: isVi ? 'Dọn dẹp ngay' : 'Prune Unused',
      cancelText: isVi ? 'Hủy' : 'Cancel',
      variant: 'warning',
    });
    if (!confirmed) return;

    setDeletingImages(true);
    try {
      const res = await fetch(`/api/cluster/nodes/${encodeURIComponent(selectedNode)}/docker/images/prune`, {
        method: 'POST',
      });
      const data = await res.json();
      onToast(data.output || 'Pruned unused images', data.ok ? 'ok' : 'err');
      setSelectedImageIds(new Set());
      await loadDocker(selectedNode);
    } finally {
      setDeletingImages(false);
    }
  };

  const stats = useMemo(() => {
    const runningList = containers.filter((c) => c.state === 'running');
    const stopped = containers.length - runningList.length;
    const projects = new Set(containers.map((c) => c.composeProject).filter(Boolean)).size;
    const unusedImages = images.filter((i) => !i.inUse).length;
    const totalCpu = runningList.reduce((acc, c) => acc + parsePercent(c.cpuPercent), 0);
    const totalPids = runningList.reduce((acc, c) => acc + (parseInt(c.pids || '0', 10) || 0), 0);
    return {
      total: containers.length,
      running: runningList.length,
      runningList,
      stopped,
      projects,
      images: images.length,
      unusedImages,
      totalCpu: totalCpu.toFixed(1),
      totalPids,
    };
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
    return images.filter((img) => {
      if (imageFilter === 'unused' && img.inUse) return false;
      if (imageFilter === 'inuse' && !img.inUse) return false;
      if (!q) return true;
      return (
        img.repository.toLowerCase().includes(q) ||
        img.tag.toLowerCase().includes(q) ||
        img.id.toLowerCase().includes(q)
      );
    });
  }, [images, search, imageFilter]);

  useEffect(() => {
    setContainerPage(1);
    setImagePage(1);
  }, [search, statusFilter, imageFilter, groupBy, pageSize, selectedNode]);

  const totalContainerPages = Math.max(1, Math.ceil(filteredContainers.length / pageSize));
  const pagedContainers = useMemo(() => {
    const start = (containerPage - 1) * pageSize;
    return filteredContainers.slice(start, start + pageSize);
  }, [filteredContainers, containerPage, pageSize]);

  const groupedContainers = useMemo(() => {
    if (groupBy === 'flat') {
      return [{ key: 'all', label: isVi ? 'Tất cả Containers' : 'All Containers', items: pagedContainers }];
    }
    const map = new Map<string, DockerContainer[]>();
    for (const c of pagedContainers) {
      const groupKey =
        groupBy === 'network'
          ? (c.networks || 'bridge').split(',')[0].trim() || 'bridge'
          : c.composeProject || (isVi ? 'Standalone (Không thuộc Compose)' : 'Standalone');
      const arr = map.get(groupKey) || [];
      arr.push(c);
      map.set(groupKey, arr);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, items]) => ({ key, label: key, items }));
  }, [pagedContainers, groupBy, isVi]);

  const totalImagePages = Math.max(1, Math.ceil(filteredImages.length / pageSize));
  const pagedImages = useMemo(() => {
    const start = (imagePage - 1) * pageSize;
    return filteredImages.slice(start, start + pageSize);
  }, [filteredImages, imagePage, pageSize]);

  const filteredLogLines = useMemo(() => {
    const q = logQuery.trim().toLowerCase();
    return logLines.filter((line) => {
      const lower = line.toLowerCase();
      if (logLevel === 'error' && !/(error|err\b|fatal|exception|panic|traceback|failed)/i.test(line)) {
        return false;
      }
      if (logLevel === 'warn' && !/(warn|warning)/i.test(line)) {
        return false;
      }
      if (logLevel === 'info' && !/(info|ready|started|listening)/i.test(line)) {
        return false;
      }
      if (logLevel === 'http_err' && !/\b(400|401|403|404|429|500|502|503|504)\b/.test(line)) {
        return false;
      }
      if (q && !lower.includes(q)) return false;
      return true;
    });
  }, [logLines, logQuery, logLevel]);

  const downloadFilteredLogs = () => {
    if (!logTarget) return;
    const blob = new Blob([filteredLogLines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${logTarget.name}-logs.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {/* Top DevOps KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold text-slate-400 uppercase">
              {isVi ? 'Ứng Dụng (Containers)' : 'Containers'}
            </div>
            <div className="text-2xl font-extrabold text-slate-900 mt-1">{stats.total}</div>
            <div className="text-[11px] text-emerald-600 font-semibold mt-0.5">
              {stats.running} {isVi ? 'đang chạy' : 'running'} • {stats.stopped} {isVi ? 'đã dừng' : 'stopped'}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-orange-50 text-[#F26522] flex items-center justify-center">
            <Box className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold text-slate-400 uppercase">
              {isVi ? 'Tải CPU Đang Chạy' : 'Running CPU Load'}
            </div>
            <div className="text-2xl font-extrabold text-indigo-700 mt-1">{stats.totalCpu}%</div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {stats.totalPids} PIDs • {stats.projects} {isVi ? 'nhóm Compose' : 'Compose stacks'}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
            <Activity className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold text-slate-400 uppercase">
              {isVi ? 'Bộ Cài (Images)' : 'Docker Images'}
            </div>
            <div className="text-2xl font-extrabold text-slate-900 mt-1">{stats.images}</div>
            <div className="text-[11px] text-amber-600 font-semibold mt-0.5">
              {stats.unusedImages} {isVi ? 'không dùng (có thể xóa)' : 'unused (safe to clean)'}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
            <HardDrive className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold text-slate-400 uppercase">
              {isVi ? 'Máy Đang Xem' : 'Target Node'}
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

      {/* Collapsible Non-Tech Beginner Friendly Guide */}
      {showGuide && (
        <div className="bg-sky-50/80 border border-sky-200 rounded-xl p-4 text-xs text-slate-700 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="font-extrabold text-sky-900 flex items-center gap-1.5">
              <HelpCircle className="w-4 h-4 text-sky-600" />
              <span>
                {isVi
                  ? 'Giải thích nhanh các khái niệm Docker (dễ hiểu cho người không chuyên)'
                  : 'Plain-Language Docker Guide (Beginner Friendly)'}
              </span>
            </div>
            <button onClick={() => setShowGuide(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white p-3 rounded-lg border border-sky-100">
              <div className="font-bold text-slate-900">📦 Container (Ứng dụng chạy)</div>
              <p className="text-[11px] text-slate-500 mt-1">
                {isVi
                  ? 'Giống 1 "hộp ứng dụng" đang chạy trên máy (vd: cơ sở dữ liệu MySQL, Postgres, Web app). Bạn có thể Bật, Tắt, Khởi động lại.'
                  : 'A running isolated app box (e.g., Postgres, MySQL, web server). You can Start, Stop, Restart, or inspect its Logs.'}
              </p>
            </div>
            <div className="bg-white p-3 rounded-lg border border-sky-100">
              <div className="font-bold text-slate-900">💿 Image (Bộ cài đặt / Bản mẫu)</div>
              <p className="text-[11px] text-slate-500 mt-1">
                {isVi
                  ? 'Giống file bộ cài (.dmg / .exe) tải sẵn trên ổ cứng. Những Image có nhãn "Không sử dụng" hoàn toàn có thể xóa để nhẹ máy.'
                  : 'Like an installer blueprint stored on disk. Images marked "Unused" are not needed by any app and can be safely deleted to free space.'}
              </p>
            </div>
            <div className="bg-white p-3 rounded-lg border border-sky-100">
              <div className="font-bold text-slate-900">📊 Live Metrics (Hiệu năng)</div>
              <p className="text-[11px] text-slate-500 mt-1">
                {isVi
                  ? 'Xem trực tiếp ứng dụng nào đang ngốn nhiều CPU, RAM, mạng hay ổ đĩa nhất để kịp thời xử lý.'
                  : 'Real-time view of how much CPU, RAM, Network, and Disk each running app is consuming.'}
              </p>
            </div>
            <div className="bg-white p-3 rounded-lg border border-sky-100">
              <div className="font-bold text-slate-900">📝 Logs & Ports (Nhật ký & Cổng)</div>
              <p className="text-[11px] text-slate-500 mt-1">
                {isVi
                  ? 'Logs là sổ nhật ký báo lỗi của ứng dụng (có thể tìm từ khóa & lọc lỗi ERROR). Port là số cổng để kết nối (vd: 5432, 3306).'
                  : 'Logs show app activity and errors (searchable & filterable). Ports are the network doors apps listen on (e.g., 5432, 3306).'}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Controls Bar: Sub-Tabs + Node Switcher + Search + Beginner Guide Toggle */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {/* 4 Clear Sub-Tabs (wraps cleanly on mobile phones) */}
            <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1 text-xs font-bold max-w-full">
              <button
                onClick={() => setSubTab('containers')}
                className={`px-2.5 sm:px-3 py-1.5 rounded-md cursor-pointer transition flex items-center gap-1.5 ${
                  subTab === 'containers' ? 'bg-white text-[#F26522] shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Box className="w-3.5 h-3.5 shrink-0" />
                <span>{isVi ? `Containers (${containers.length})` : `Containers (${containers.length})`}</span>
              </button>
              <button
                onClick={() => setSubTab('metrics')}
                className={`px-2.5 sm:px-3 py-1.5 rounded-md cursor-pointer transition flex items-center gap-1.5 ${
                  subTab === 'metrics' ? 'bg-white text-[#F26522] shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Activity className="w-3.5 h-3.5 shrink-0" />
                <span>{isVi ? `Live Metrics (${stats.running})` : `Live Metrics (${stats.running})`}</span>
              </button>
              <button
                onClick={() => setSubTab('analytics')}
                className={`px-2.5 sm:px-3 py-1.5 rounded-md cursor-pointer transition flex items-center gap-1.5 ${
                  subTab === 'analytics' ? 'bg-white text-[#F26522] shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <BarChart3 className="w-3.5 h-3.5 shrink-0" />
                <span>{isVi ? 'Phân tích & Lịch sử' : 'Analytics & History'}</span>
              </button>
              <button
                onClick={() => setSubTab('images')}
                className={`px-2.5 sm:px-3 py-1.5 rounded-md cursor-pointer transition flex items-center gap-1.5 ${
                  subTab === 'images' ? 'bg-white text-[#F26522] shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Layers className="w-3.5 h-3.5 shrink-0" />
                <span>{isVi ? `Images (${images.length})` : `Images (${images.length})`}</span>
              </button>
            </div>

            {subTab === 'containers' && (
              <>
                <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1 text-[11px] font-semibold max-w-full">
                  {(
                    [
                      { id: 'network', label: isVi ? 'Nhóm theo Network' : 'By Network' },
                      { id: 'compose', label: isVi ? 'Nhóm Compose' : 'By Compose' },
                      { id: 'flat', label: isVi ? 'Phẳng' : 'Flat' },
                    ] as const
                  ).map((g) => (
                    <button
                      key={g.id}
                      onClick={() => setGroupBy(g.id)}
                      className={`px-2.5 py-1 rounded cursor-pointer transition ${
                        groupBy === g.id ? 'bg-[#1B2537] text-white' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {g.label}
                    </button>
                  ))}
                </div>
                <div className="flex rounded-lg bg-slate-100 p-1 text-[11px] font-semibold">
                {(['all', 'running', 'stopped'] as const).map((st) => (
                  <button
                    key={st}
                    onClick={() => setStatusFilter(st)}
                    className={`px-2.5 py-1 rounded-md cursor-pointer ${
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
              </>
            )}

            {subTab === 'images' && (
              <div className="flex rounded-lg bg-slate-100 p-1 text-[11px] font-semibold">
                {(['all', 'unused', 'inuse'] as const).map((f) => (
                  <button
                    key={f}
                    onClick={() => setImageFilter(f)}
                    className={`px-2.5 py-1 rounded-md cursor-pointer ${
                      imageFilter === f ? 'bg-[#1B2537] text-white' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {f === 'all'
                      ? isVi ? 'Tất cả' : 'All'
                      : f === 'unused'
                      ? isVi ? `Không dùng (${stats.unusedImages})` : `Unused (${stats.unusedImages})`
                      : isVi ? `Đang dùng (${images.length - stats.unusedImages})` : `In Use (${images.length - stats.unusedImages})`}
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

            {subTab !== 'metrics' && (
              <div className="relative w-52">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={isVi ? 'Tìm tên, image, port...' : 'Search name, image, port...'}
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-[#F26522]"
                />
              </div>
            )}

            <button
              onClick={() => setShowGuide((v) => !v)}
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                showGuide
                  ? 'bg-sky-600 text-white border-sky-600'
                  : 'bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-100'
              }`}
              title={isVi ? 'Giải thích dễ hiểu cho người mới' : 'Beginner friendly explanation'}
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span>{isVi ? 'Giải thích' : 'Guide'}</span>
            </button>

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
            {isVi ? 'Docker Daemon chưa chạy trên máy này' : 'Docker Daemon is not running on this node'}
          </div>
          <p className="text-xs text-slate-500">
            {isVi
              ? 'Hãy mở Docker Desktop trên Mac hoặc kiểm tra service docker trên Linux VM.'
              : 'Please start Docker Desktop locally or verify the docker service on your Linux VM.'}
          </p>
        </div>
      ) : subTab === 'analytics' ? (
        /* ================= 7-DAY METRICS CHARTS & HTTP ENDPOINT ANALYTICS ================= */
        <Suspense
          fallback={
            <div className="bg-white p-10 rounded-xl border border-slate-200 text-center text-xs text-slate-400">
              {isVi ? 'Đang tải biểu đồ phân tích...' : 'Loading analytics panel...'}
            </div>
          }
        >
          <DockerAnalyticsPanel lang={lang} containers={containers} />
        </Suspense>
      ) : subTab === 'metrics' ? (
        /* ================= DOZZLE-STYLE LIVE METRICS TABLE ================= */
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {isVi ? 'Bảng Hiệu Năng Trực Tiếp (Kiểu Dozzle)' : 'Live Container Metrics Table (Dozzle Style)'}
              </h3>
              <p className="text-xs text-slate-500">
                {isVi
                  ? 'Bấm trực tiếp vào bất kỳ dòng container nào để mở Live Logs ngay lập tức.'
                  : 'Click any container row to jump straight into its syntax-highlighted Live Logs.'}
              </p>
            </div>
            <button
              onClick={() => setMetricsLive((v) => !v)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer border ${
                metricsLive
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-slate-100 text-slate-600 border-slate-200'
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${metricsLive ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`} />
              <span>{metricsLive ? (isVi ? 'Live 3s: BẬT' : 'Live 3s: ON') : 'Live: OFF'}</span>
            </button>
          </div>

          {stats.runningList.length === 0 ? (
            <div className="bg-white p-10 rounded-xl border border-dashed border-slate-300 text-center text-xs text-slate-500">
              {isVi ? 'Hiện không có container nào đang chạy.' : 'No containers are currently running.'}
            </div>
          ) : (
            <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="py-3 px-4">Container Name</th>
                    <th className="py-3 px-3">Created</th>
                    <th className="py-3 px-4 min-w-[160px]">CPU</th>
                    <th className="py-3 px-4 min-w-[190px]">Memory</th>
                    <th className="py-3 px-3">Network I/O</th>
                    <th className="py-3 px-3">Disk I/O</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {stats.runningList.map((c) => {
                    const cpuNum = parsePercent(c.cpuPercent);
                    const memNum = parsePercent(c.memPercent);
                    return (
                      <tr
                        key={c.id}
                        onClick={() => openLogExplorer(c)}
                        className="hover:bg-orange-50/40 transition cursor-pointer"
                      >
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2.5">
                            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0" />
                            <div className="min-w-0">
                              <div className="font-bold text-slate-900 flex items-center gap-1.5">
                                <span className="truncate max-w-[200px]">{c.name}</span>
                                {c.composeProject && (
                                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700">
                                    {c.composeProject}
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] font-mono text-slate-400 truncate max-w-[240px]">{c.image}</div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-3 text-slate-500 whitespace-nowrap">{c.createdAt}</td>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2.5">
                            <div className="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  cpuNum > 75 ? 'bg-rose-500' : cpuNum > 35 ? 'bg-amber-500' : 'bg-emerald-500'
                                }`}
                                style={{ width: `${Math.max(cpuNum, 3)}%` }}
                              />
                            </div>
                            <span className="font-mono font-bold text-slate-700 w-12 text-right">{c.cpuPercent}</span>
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2.5">
                            <div className="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  memNum > 80 ? 'bg-rose-500' : memNum > 55 ? 'bg-amber-500' : 'bg-emerald-500'
                                }`}
                                style={{ width: `${Math.max(memNum, 3)}%` }}
                              />
                            </div>
                            <span className="font-mono font-bold text-slate-700 whitespace-nowrap text-[11px]">
                              {c.memUsage.split('/')[0]?.trim() || c.memUsage}
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-3 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                          {c.netIO || '--'}
                        </td>
                        <td className="py-3 px-3 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                          {c.blockIO || '--'}
                        </td>
                        <td className="py-3 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="inline-flex items-center gap-1">
                            <button
                              onClick={() => openLogExplorer(c)}
                              className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold cursor-pointer"
                            >
                              Logs
                            </button>
                            <button
                              onClick={() => handleAction(c, 'restart')}
                              className="px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[11px] font-bold cursor-pointer"
                            >
                              Restart
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : subTab === 'images' ? (
        /* ================= IMAGES BATCH CLEANUP TAB ================= */
        <div className="space-y-3">
          {/* Batch Action Toolbar */}
          <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={selectAllUnusedImages}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 font-bold cursor-pointer"
              >
                <CheckSquare className="w-3.5 h-3.5" />
                <span>
                  {isVi
                    ? `Chọn tất cả Image không dùng (${stats.unusedImages})`
                    : `Select All Unused (${stats.unusedImages})`}
                </span>
              </button>

              {selectedImageIds.size > 0 && (
                <>
                  <button
                    disabled={deletingImages}
                    onClick={handleDeleteSelectedImages}
                    className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>
                      {deletingImages
                        ? isVi ? 'Đang xóa...' : 'Deleting...'
                        : isVi ? `Xóa ${selectedImageIds.size} Image đã chọn` : `Delete ${selectedImageIds.size} Selected`}
                    </span>
                  </button>
                  <button
                    onClick={() => setSelectedImageIds(new Set())}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-600 font-semibold cursor-pointer"
                  >
                    {isVi ? 'Bỏ chọn' : 'Clear'}
                  </button>
                </>
              )}
            </div>

            <button
              disabled={deletingImages || stats.unusedImages === 0}
              onClick={handlePruneUnusedImages}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#1B2537] hover:bg-slate-800 text-white font-bold cursor-pointer disabled:opacity-40"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#F26522]" />
              <span>{isVi ? 'Dọn Dẹp Tất Cả Ảnh Thừa (Prune)' : 'Prune All Unused Images'}</span>
            </button>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <th className="py-3 px-4 w-10">
                    <input
                      type="checkbox"
                      checked={
                        filteredImages.length > 0 &&
                        filteredImages.every((img) => selectedImageIds.has(img.id))
                      }
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedImageIds(new Set(filteredImages.map((img) => img.id)));
                        } else {
                          setSelectedImageIds(new Set());
                        }
                      }}
                      className="cursor-pointer accent-[#F26522]"
                    />
                  </th>
                  <th className="py-3 px-4 font-bold">Repository</th>
                  <th className="py-3 px-4 font-bold">Tag</th>
                  <th className="py-3 px-4 font-bold">{isVi ? 'Trạng thái' : 'Status'}</th>
                  <th className="py-3 px-4 font-bold">Image ID</th>
                  <th className="py-3 px-4 font-bold">Size</th>
                  <th className="py-3 px-4 font-bold">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredImages.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-400">
                      {isVi ? 'Không tìm thấy Docker Image nào.' : 'No Docker images found.'}
                    </td>
                  </tr>
                ) : (
                  pagedImages.map((img, i) => {
                    const checked = selectedImageIds.has(img.id);
                    return (
                      <tr
                        key={`${img.id}-${i}`}
                        onClick={() => toggleImageSelect(img.id)}
                        className={`cursor-pointer transition ${
                          checked ? 'bg-orange-50/60' : 'hover:bg-slate-50/70'
                        }`}
                      >
                        <td className="py-3 px-4" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleImageSelect(img.id)}
                            className="cursor-pointer accent-[#F26522]"
                          />
                        </td>
                        <td className="py-3 px-4 font-bold text-slate-900">{img.repository}</td>
                        <td className="py-3 px-4">
                          <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-mono text-[11px] font-semibold">
                            {img.tag}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          {img.inUse ? (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                              {isVi ? 'Đang dùng' : 'In Use'}
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-bold">
                              {isVi ? 'Không sử dụng' : 'Unused'}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-400">{img.id.slice(0, 12)}</td>
                        <td className="py-3 px-4 font-bold text-[#F26522]">{img.size}</td>
                        <td className="py-3 px-4 text-slate-500">{img.createdSince}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Images Pagination Bar */}
          {filteredImages.length > 0 && (
            <div className="bg-white px-4 py-2.5 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-slate-500">
                <span>
                  {isVi
                    ? `Hiển thị ${(imagePage - 1) * pageSize + 1}–${Math.min(imagePage * pageSize, filteredImages.length)} / ${filteredImages.length} images`
                    : `Showing ${(imagePage - 1) * pageSize + 1}–${Math.min(imagePage * pageSize, filteredImages.length)} of ${filteredImages.length} images`}
                </span>
                <select
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  className="px-2 py-1 rounded-md bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700"
                >
                  <option value={10}>10 / trang</option>
                  <option value={20}>20 / trang</option>
                  <option value={50}>50 / trang</option>
                </select>
              </div>
              <div className="flex items-center gap-1.5 font-bold">
                <button
                  onClick={() => setImagePage((p) => Math.max(1, p - 1))}
                  disabled={imagePage <= 1}
                  className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 disabled:opacity-40 flex items-center gap-1 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>{isVi ? 'Trước' : 'Prev'}</span>
                </button>
                <span className="px-2 text-slate-700">
                  {imagePage} / {totalImagePages}
                </span>
                <button
                  onClick={() => setImagePage((p) => Math.min(totalImagePages, p + 1))}
                  disabled={imagePage >= totalImagePages}
                  className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 disabled:opacity-40 flex items-center gap-1 cursor-pointer"
                >
                  <span>{isVi ? 'Sau' : 'Next'}</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      ) : filteredContainers.length === 0 ? (
        <div className="bg-white p-10 rounded-xl border border-dashed border-slate-300 text-center text-xs text-slate-500">
          {isVi ? 'Không có container nào khớp bộ lọc.' : 'No containers match the current filter.'}
        </div>
      ) : (
        /* ================= CONTAINERS LIST TAB (GROUPED BY NETWORK / COMPOSE + PAGINATION) ================= */
        <div className="space-y-4">
          {groupedContainers.map((group) => (
            <div key={group.key} className="space-y-2.5">
              {groupBy !== 'flat' && (
                <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-xs">
                  <div className="flex items-center gap-2 font-extrabold text-slate-800">
                    {groupBy === 'network' ? (
                      <Network className="w-3.5 h-3.5 text-[#F26522]" />
                    ) : (
                      <Layers className="w-3.5 h-3.5 text-indigo-600" />
                    )}
                    <span>
                      {groupBy === 'network' ? `Network: ${group.label}` : `Compose Stack: ${group.label}`}
                    </span>
                  </div>
                  <span className="text-[11px] font-bold text-slate-500">
                    {group.items.filter((x) => x.state === 'running').length}/{group.items.length} running
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3">
                {group.items.map((c) => (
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
                    onClick={() => openLogExplorer(c)}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold cursor-pointer"
                  >
                    <Terminal className="w-3.5 h-3.5 text-[#F26522]" />
                    <span>{isVi ? 'Search Logs' : 'Search Logs'}</span>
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
            </div>
          ))}

          {/* Containers Pagination Bar */}
          <div className="bg-white px-4 py-2.5 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-slate-500">
              <span>
                {isVi
                  ? `Hiển thị ${(containerPage - 1) * pageSize + 1}–${Math.min(containerPage * pageSize, filteredContainers.length)} / ${filteredContainers.length} containers`
                  : `Showing ${(containerPage - 1) * pageSize + 1}–${Math.min(containerPage * pageSize, filteredContainers.length)} of ${filteredContainers.length} containers`}
              </span>
              <select
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                className="px-2 py-1 rounded-md bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700"
              >
                <option value={10}>10 / trang</option>
                <option value={20}>20 / trang</option>
                <option value={50}>50 / trang</option>
              </select>
            </div>
            <div className="flex items-center gap-1.5 font-bold">
              <button
                onClick={() => setContainerPage((p) => Math.max(1, p - 1))}
                disabled={containerPage <= 1}
                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 disabled:opacity-40 flex items-center gap-1 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>{isVi ? 'Trước' : 'Prev'}</span>
              </button>
              <span className="px-2 text-slate-700">
                {containerPage} / {totalContainerPages}
              </span>
              <button
                onClick={() => setContainerPage((p) => Math.min(totalContainerPages, p + 1))}
                disabled={containerPage >= totalContainerPages}
                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 disabled:opacity-40 flex items-center gap-1 cursor-pointer"
              >
                <span>{isVi ? 'Sau' : 'Next'}</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= DOZZLE-STYLE LOG EXPLORER MODAL (CONTAINER SWITCHER + SYNTAX COLORS) ================= */}
      {logTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-1.5 sm:p-3">
          <div className="bg-[#0B1120] text-slate-100 rounded-xl sm:rounded-2xl border border-slate-700 shadow-2xl max-w-6xl w-full overflow-hidden flex flex-col h-[94vh] sm:h-[88vh]">
            {/* Modal Header with Live Container CPU/MEM Pills */}
            <div className="px-4 py-3 bg-[#111827] border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                <Terminal className="w-4 h-4 text-[#F26522]" />
                <span>{logTarget.name}</span>
                <span className="text-[11px] font-mono text-slate-400 hidden sm:inline">{logTarget.image}</span>
                <span className="px-2 py-0.5 rounded bg-slate-800 text-emerald-400 font-mono text-[10px]">
                  CPU {logTarget.cpuPercent}
                </span>
                <span className="px-2 py-0.5 rounded bg-slate-800 text-amber-300 font-mono text-[10px]">
                  MEM {logTarget.memUsage.split('/')[0]?.trim() || logTarget.memUsage}
                </span>
                <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-mono text-[10px]">
                  {filteredLogLines.length}/{logLines.length}
                </span>
              </div>

              <div className="flex items-center gap-1.5 text-xs">
                <button
                  onClick={() => setLogLive((v) => !v)}
                  className={`px-2.5 py-1 rounded-lg font-bold flex items-center gap-1.5 cursor-pointer ${
                    logLive ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${logLive ? 'bg-white animate-pulse' : 'bg-slate-400'}`} />
                  <span>{logLive ? 'Live 3s' : 'Live'}</span>
                </button>
                <button
                  onClick={() => fetchContainerLogs(logTarget)}
                  disabled={logLoading}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${logLoading ? 'animate-spin' : ''}`} />
                </button>
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(filteredLogLines.join('\n'));
                    setCopiedLog(true);
                    setTimeout(() => setCopiedLog(false), 1800);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold flex items-center gap-1 cursor-pointer"
                >
                  {copiedLog ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedLog ? 'Copied' : 'Copy'}</span>
                </button>
                <button
                  onClick={downloadFilteredLogs}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold flex items-center gap-1 cursor-pointer"
                  title="Download filtered logs"
                >
                  <Download className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => {
                    setLogLive(false);
                    setLogTarget(null);
                  }}
                  className="p-1 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Body Split: Left Container Switcher Sidebar (Dozzle) + Right Filter & Logs */}
            <div className="flex-1 flex min-h-0 overflow-hidden">
              {/* Left Container List Switcher */}
              <div className="hidden md:flex w-56 bg-[#0F172A] border-r border-slate-800 flex-col overflow-y-auto p-2 space-y-1 shrink-0">
                <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Containers ({containers.length})
                </div>
                {containers.map((c) => {
                  const isActive = c.id === logTarget.id;
                  return (
                    <button
                      key={c.id}
                      onClick={() => {
                        setLogTarget(c);
                        fetchContainerLogs(c);
                      }}
                      className={`w-full text-left px-2.5 py-2 rounded-lg text-xs flex items-center gap-2 transition cursor-pointer ${
                        isActive
                          ? 'bg-emerald-950/80 text-emerald-300 border border-emerald-700/60 font-bold'
                          : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-200'
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          c.state === 'running' ? 'bg-emerald-400' : 'bg-slate-600'
                        }`}
                      />
                      <span className="truncate">{c.name}</span>
                    </button>
                  );
                })}
              </div>

              {/* Right: Filter Bar + Syntax-Highlighted Log Stream */}
              <div className="flex-1 flex flex-col min-w-0">
                <div className="px-4 py-2.5 bg-[#0F172A] border-b border-slate-800 flex flex-wrap items-center gap-2 text-xs">
                  <div className="relative flex-1 min-w-[180px]">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={logQuery}
                      onChange={(e) => setLogQuery(e.target.value)}
                      placeholder={isVi ? 'Tìm từ khóa (error, 401, timeout, user)...' : 'Search logs (error, 401, timeout)...'}
                      className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-white placeholder:text-slate-500 focus:outline-none focus:border-[#F26522]"
                    />
                  </div>

                  <div className="flex items-center gap-1 bg-slate-900 p-1 rounded-lg border border-slate-800">
                    <Filter className="w-3 h-3 text-slate-400 ml-1" />
                    {(
                      [
                        { id: 'all', label: 'All' },
                        { id: 'error', label: 'ERROR' },
                        { id: 'warn', label: 'WARN' },
                        { id: 'info', label: 'INFO' },
                        { id: 'http_err', label: '4xx/5xx' },
                      ] as const
                    ).map((lv) => (
                      <button
                        key={lv.id}
                        onClick={() => setLogLevel(lv.id)}
                        className={`px-2 py-0.5 rounded font-bold text-[11px] cursor-pointer ${
                          logLevel === lv.id
                            ? lv.id === 'error' || lv.id === 'http_err'
                              ? 'bg-rose-600 text-white'
                              : lv.id === 'warn'
                              ? 'bg-amber-500 text-slate-950'
                              : 'bg-[#F26522] text-white'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {lv.label}
                      </button>
                    ))}
                  </div>

                  <select
                    value={logSince}
                    onChange={(e) => {
                      setLogSince(e.target.value);
                      fetchContainerLogs(logTarget, { since: e.target.value });
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-200 font-semibold"
                  >
                    <option value="all">{isVi ? 'Mọi thời gian' : 'All time'}</option>
                    <option value="15m">{isVi ? '15 phút qua' : 'Last 15m'}</option>
                    <option value="1h">{isVi ? '1 giờ qua' : 'Last 1h'}</option>
                    <option value="24h">{isVi ? '24 giờ qua' : 'Last 24h'}</option>
                  </select>

                  <select
                    value={logTail}
                    onChange={(e) => {
                      const next = Number(e.target.value);
                      setLogTail(next);
                      fetchContainerLogs(logTarget, { tail: next });
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-200 font-semibold"
                  >
                    <option value={100}>100 lines</option>
                    <option value={300}>300 lines</option>
                    <option value={1000}>1000 lines</option>
                  </select>
                </div>

                {/* Syntax-Highlighted Log Lines */}
                <div className="p-3 font-mono text-[11px] leading-relaxed overflow-auto flex-1 space-y-0.5">
                  {filteredLogLines.length === 0 ? (
                    <div className="text-center text-slate-500 py-10">
                      {isVi ? 'Không có dòng log nào khớp điều kiện lọc.' : 'No log lines match your filter.'}
                    </div>
                  ) : (
                    filteredLogLines.map((line, i) => {
                      const tsMatch = line.match(/^(\d{4}-\d{2}-\d{2}T[\d:.]+Z?)\s+(.*)$/);
                      const tsRaw = tsMatch ? tsMatch[1] : '';
                      const body = tsMatch ? tsMatch[2] : line;
                      const isErr = /(error|fatal|exception|panic|500|502|503)/i.test(body);
                      const isWarn = !isErr && /(warn|warning|404|401|403)/i.test(body);
                      const formattedTs = tsRaw
                        ? new Date(tsRaw).toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' })
                        : '';
                      return (
                        <div
                          key={i}
                          className={`flex items-start gap-2 px-2 py-0.5 rounded hover:bg-slate-800/70 ${
                            isErr ? 'bg-rose-950/30' : ''
                          }`}
                        >
                          {formattedTs && (
                            <span className="text-slate-500 shrink-0 select-none">{formattedTs}</span>
                          )}
                          <span
                            className={`px-1.5 rounded text-[9px] font-bold shrink-0 mt-0.5 ${
                              isErr
                                ? 'bg-rose-900/80 text-rose-200'
                                : isWarn
                                ? 'bg-amber-900/70 text-amber-200'
                                : 'bg-sky-950 text-sky-300'
                            }`}
                          >
                            {isErr ? 'ERR' : isWarn ? 'WRN' : 'INF'}
                          </span>
                          <span
                            className={`whitespace-pre-wrap break-all ${
                              isErr ? 'text-rose-300' : isWarn ? 'text-amber-200' : 'text-slate-200'
                            }`}
                          >
                            {highlightMatch(body, logQuery)}
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});
