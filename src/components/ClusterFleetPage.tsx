import React, { useState, useEffect, useMemo } from 'react';
import {
  Globe,
  RefreshCw,
  FolderPlus,
  Trash2,
  Copy,
  Check,
  Terminal,
  Box,
  Activity,
  Zap,
  Server,
  ShieldCheck,
} from 'lucide-react';
import type { Lang } from '../i18n';
import { smartConfirm } from './ConfirmModal';

interface FleetNode {
  nodeId: string;
  name: string;
  url: string;
  online: boolean;
  latencyMs?: number;
  cpuLoad?: number;
  ramPercent?: number;
  dockerCount?: number;
  error?: string;
}

export function ClusterFleetPage({
  lang,
  activeNodeId,
  onOpenNodeOverview,
  onOpenNodeDocker,
  onOpenNodeTerminal,
  onNodesChanged,
  onToast,
}: {
  lang: Lang;
  activeNodeId: string;
  onOpenNodeOverview: (nodeId: string) => void;
  onOpenNodeDocker: (nodeId: string) => void;
  onOpenNodeTerminal: (nodeId: string) => void;
  onNodesChanged: () => void;
  onToast: (msg: string, type?: 'ok' | 'err') => void;
}) {
  const isVi = lang === 'vi';
  const [subTab, setSubTab] = useState<'fleet' | 'broadcast' | 'deploy'>('fleet');
  const [fleet, setFleet] = useState<FleetNode[]>([]);
  const [loadingFleet, setLoadingFleet] = useState(false);

  // Add VM Form & Auto-Join Hub State
  const [hubToken, setHubToken] = useState('');
  const [autoJoinName, setAutoJoinName] = useState('');
  const [connectMode, setConnectMode] = useState<'autojoin' | 'direct'>('autojoin');
  const [nodeName, setNodeName] = useState('');
  const [nodeUrl, setNodeUrl] = useState('');
  const [nodeSecret, setNodeSecret] = useState('');
  const [nodeTags, setNodeTags] = useState('Ubuntu, Docker');
  const [copiedDeploy, setCopiedDeploy] = useState(false);
  const [deployMethod, setDeployMethod] = useState<'dockerhub' | 'source'>('dockerhub');
  const [dockerHubImage, setDockerHubImage] = useState('211020/smartmac-agent:latest');

  // Broadcast Command State
  const [broadcastCmd, setBroadcastCmd] = useState('uptime && free -h && df -h /');
  const [broadcastResults, setBroadcastResults] = useState<any[]>([]);
  const [broadcasting, setBroadcasting] = useState(false);
  const [updatingAll, setUpdatingAll] = useState(false);
  const [updatingNodeId, setUpdatingNodeId] = useState<string | null>(null);

  const handleUpdateSingleNode = async (node: FleetNode) => {
    setUpdatingNodeId(node.nodeId);
    try {
      const res = await fetch(`/api/cluster/nodes/${encodeURIComponent(node.nodeId)}/update`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ force: false }),
      });
      const data = await res.json();
      onToast(`${node.name}: ${data.output || (data.ok ? 'Updated!' : 'Update failed')}`, data.ok ? 'ok' : 'err');
      setTimeout(() => refreshFleet(), 6000);
    } finally {
      setUpdatingNodeId(null);
    }
  };

  const handleUpdateAllNodes = async () => {
    setUpdatingAll(true);
    try {
      const res = await fetch('/api/cluster/update-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ force: false }),
      });
      const data = await res.json();
      const okCount = (data.results || []).filter((r: any) => r.ok).length;
      onToast(
        isVi
          ? `Đã gửi lệnh tự động cập nhật tới ${okCount}/${data.count || 0} VM (tự kết nối lại sau ~5s)`
          : `Triggered auto-update on ${okCount}/${data.count || 0} VM(s) (reconnecting in ~5s)`,
        okCount > 0 ? 'ok' : 'err'
      );
      setTimeout(() => refreshFleet(), 7000);
    } finally {
      setUpdatingAll(false);
    }
  };

  const refreshFleet = async () => {
    setLoadingFleet(true);
    try {
      const res = await fetch('/api/cluster/fleet');
      const data = await res.json();
      setFleet(data.fleet || []);
    } finally {
      setLoadingFleet(false);
    }
  };

  useEffect(() => {
    refreshFleet();
    fetch('/api/cluster/hub/token')
      .then((r) => r.json())
      .then((d) => {
        if (d?.token) setHubToken(d.token);
      })
      .catch(() => {});
  }, []);

  const stats = useMemo(() => {
    const online = fleet.filter((n) => n.online);
    const avgLatency =
      online.length > 0
        ? Math.round(online.reduce((acc, n) => acc + (n.latencyMs || 0), 0) / online.length)
        : 0;
    const totalContainers = online.reduce((acc, n) => acc + (n.dockerCount || 0), 0);
    return {
      total: fleet.length,
      online: online.length,
      offline: fleet.length - online.length,
      avgLatency,
      totalContainers,
    };
  }, [fleet]);

  const handleAddNode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nodeUrl.trim()) return;
    const res = await fetch('/api/cluster/nodes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: nodeName.trim() || nodeUrl.trim(),
        url: nodeUrl.trim(),
        secret: nodeSecret.trim(),
        tags: nodeTags.split(',').map((s) => s.trim()).filter(Boolean),
      }),
    });
    const data = await res.json();
    if (data.ok) {
      onToast(isVi ? 'Đã thêm VM Node vào cụm!' : 'Added VM Node to cluster!');
      setNodeName('');
      setNodeUrl('');
      setNodeSecret('');
      onNodesChanged();
      await refreshFleet();
      setSubTab('fleet');
    } else {
      onToast(data.message || 'Failed to add node', 'err');
    }
  };

  const handleDeleteNode = async (node: FleetNode) => {
    const ok = await smartConfirm({
      title: isVi ? `Gỡ máy chủ "${node.name}"?` : `Remove VM "${node.name}"?`,
      message: isVi
        ? `Xác nhận gỡ máy chủ "${node.name}" khỏi danh sách cụm VM của bạn?`
        : `Remove "${node.name}" from your VM cluster list?`,
      confirmText: isVi ? 'Gỡ máy chủ' : 'Remove VM',
      cancelText: isVi ? 'Hủy' : 'Cancel',
      variant: 'danger',
    });
    if (!ok) return;
    const res = await fetch(`/api/cluster/nodes/${encodeURIComponent(node.nodeId)}`, { method: 'DELETE' });
    if (res.ok) {
      setFleet((prev) => prev.filter((item) => item.nodeId !== node.nodeId));
      onToast(isVi ? `Đã gỡ máy chủ "${node.name}"` : `Removed VM "${node.name}"`);
      if (activeNodeId === node.nodeId) {
        onOpenNodeOverview('local');
      }
      onNodesChanged();
      await refreshFleet();
    } else {
      onToast(isVi ? 'Không thể gỡ máy chủ này' : 'Failed to remove VM', 'err');
    }
  };

  const handleBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!broadcastCmd.trim()) return;
    setBroadcasting(true);
    try {
      const res = await fetch('/api/cluster/broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nodeIds: [], command: broadcastCmd }),
      });
      const data = await res.json();
      setBroadcastResults(data.results || []);
    } finally {
      setBroadcasting(false);
    }
  };

  const activeSecretPreview = nodeSecret.trim() || 'change-me-secret';
  const nameFlag = autoJoinName.trim()
    ? ` \\\n  -e SMARTMAC_NODE_NAME="${autoJoinName.trim()}"`
    : ` \\\n  -e SMARTMAC_NODE_NAME="$(hostname)"`;
  const imgRef = dockerHubImage.trim() || '211020/smartmac-agent:latest';
  const autoJoinDockerCmd = `docker rm -f smartmac-agent 2>/dev/null; docker pull ${imgRef} && docker run -d --name smartmac-agent --restart unless-stopped \\\n  -v /var/run/docker.sock:/var/run/docker.sock \\\n  -v /:/hostfs \\\n  -e SMARTMAC_HUB_TOKEN="${hubToken || 'loading-token...'}"${nameFlag} \\\n  ${imgRef}`;
  const dockerHubRunCmd = `docker run -d --name smartmac-agent --restart unless-stopped \\\n  -p 4000:4000 \\\n  -e SMARTMAC_NODE_SECRET="${activeSecretPreview}" \\\n  -v /var/run/docker.sock:/var/run/docker.sock \\\n  -v smartmac_data:/app/data \\\n  ${dockerHubImage.trim() || '211020/smartmac-agent:latest'}`;
  const sourceCloneCmd = `git clone https://github.com/ngohoang211020/smartmac-agent.git && cd smartmac-agent && SMARTMAC_NODE_SECRET="${activeSecretPreview}" docker compose up -d`;
  const vmDockerDeployCmd = deployMethod === 'dockerhub' ? dockerHubRunCmd : sourceCloneCmd;

  return (
    <div className="space-y-5">
      {/* Compact KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold text-slate-400 uppercase">
              {isVi ? 'Tổng Máy Chủ VM' : 'Connected VMs'}
            </div>
            <div className="text-2xl font-extrabold text-slate-900 mt-1">{stats.total}</div>
            <div className="text-[11px] text-emerald-600 font-semibold mt-0.5">
              {stats.online} online • {stats.offline} offline
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
            <Server className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold text-slate-400 uppercase">
              {isVi ? 'Độ Trễ Trung Bình' : 'Avg Latency'}
            </div>
            <div className="text-2xl font-extrabold text-slate-900 mt-1">
              {stats.online > 0 ? `${stats.avgLatency}ms` : '—'}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {isVi ? 'Kết nối cụm Master → Agent' : 'Master → Agent heartbeat'}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
            <Activity className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold text-slate-400 uppercase">
              {isVi ? 'Containers Trên Cụm' : 'Fleet Containers'}
            </div>
            <div className="text-2xl font-extrabold text-[#F26522] mt-1">{stats.totalContainers}</div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {isVi ? 'Quản lý chi tiết ở trang Docker' : 'Managed on Docker page'}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-orange-50 text-[#F26522] flex items-center justify-center">
            <Box className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold text-slate-400 uppercase">
              {isVi ? 'Xác Thực Cụm' : 'Cluster Auth'}
            </div>
            <div className="text-sm font-extrabold text-slate-900 mt-1.5">x-node-secret</div>
            <div className="text-[11px] text-emerald-600 font-semibold mt-0.5">Timing-Safe SHA Token</div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center">
            <ShieldCheck className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Clean Sub-Tab Navigation Bar */}
      <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg text-xs font-bold">
          <button
            onClick={() => setSubTab('fleet')}
            className={`px-3.5 py-1.5 rounded-md flex items-center gap-1.5 cursor-pointer transition ${
              subTab === 'fleet' ? 'bg-white text-[#F26522] shadow-2xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>{isVi ? `Danh Sách VM (${fleet.length})` : `VM Fleet (${fleet.length})`}</span>
          </button>
          <button
            onClick={() => setSubTab('broadcast')}
            className={`px-3.5 py-1.5 rounded-md flex items-center gap-1.5 cursor-pointer transition ${
              subTab === 'broadcast' ? 'bg-white text-[#F26522] shadow-2xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Zap className="w-3.5 h-3.5" />
            <span>{isVi ? 'Chạy Lệnh Hàng Loạt' : 'Broadcast Command'}</span>
          </button>
          <button
            onClick={() => setSubTab('deploy')}
            className={`px-3.5 py-1.5 rounded-md flex items-center gap-1.5 cursor-pointer transition ${
              subTab === 'deploy' ? 'bg-white text-[#F26522] shadow-2xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FolderPlus className="w-3.5 h-3.5" />
            <span>{isVi ? '+ Kết Nối VM Mới' : '+ Connect New VM'}</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          {fleet.some((n) => n.nodeId.startsWith('hub-') && n.online) && (
            <button
              onClick={handleUpdateAllNodes}
              disabled={updatingAll}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold cursor-pointer disabled:opacity-50"
              title={
                isVi
                  ? 'Tự động pull image mới nhất & khởi động lại các VM có bản mới (không cần SSH)'
                  : 'Pull latest Docker image & swap all online VMs with newer builds (zero SSH)'
              }
            >
              <RefreshCw className={`w-3.5 h-3.5 ${updatingAll ? 'animate-spin' : ''}`} />
              <span>
                {updatingAll
                  ? isVi ? 'Đang nâng cấp Agent...' : 'Upgrading Agents...'
                  : isVi ? 'Nâng cấp SmartMac Agent (All)' : 'Upgrade All Agents'}
              </span>
            </button>
          )}
          <button
            onClick={refreshFleet}
            disabled={loadingFleet}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingFleet ? 'animate-spin' : ''}`} />
            <span>{isVi ? 'Quét Lại Cụm' : 'Refresh Fleet'}</span>
          </button>
        </div>
      </div>

      {/* SUB-TAB 1: VM FLEET GRID (Clean, Zero Docker Table Clutter) */}
      {subTab === 'fleet' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {fleet.length === 0 ? (
            <div className="col-span-full bg-white rounded-xl border border-dashed border-slate-300 p-10 text-center space-y-3">
              <Server className="w-8 h-8 text-slate-400 mx-auto" />
              <div className="text-sm font-bold text-slate-800">
                {isVi ? 'Chưa có máy chủ VM từ xa nào được kết nối' : 'No remote VM nodes connected yet'}
              </div>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                {isVi
                  ? 'Cài SmartMac Docker Agent lên Linux VM / VPS của bạn, sau đó kết nối để giám sát CPU/RAM, quản lý Docker và mở Web Terminal tập trung.'
                  : 'Deploy the SmartMac Docker Agent on your Linux VM / VPS, then connect it here to monitor telemetry, manage Docker, and run Web Terminal.'}
              </p>
              <button
                onClick={() => setSubTab('deploy')}
                className="px-4 py-2 rounded-lg bg-[#F26522] hover:bg-orange-600 text-white text-xs font-bold cursor-pointer"
              >
                {isVi ? '+ Cài Đặt & Kết Nối VM Đầu Tiên' : '+ Deploy & Connect First VM'}
              </button>
            </div>
          ) : (
            fleet.map((node) => (
              <div
                key={node.nodeId}
                className={`p-5 rounded-xl bg-white border shadow-2xs space-y-4 transition ${
                  activeNodeId === node.nodeId ? 'border-2 border-[#F26522]' : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                          node.online ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'
                        }`}
                      />
                      <span className="text-sm font-extrabold text-slate-900 truncate">{node.name}</span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 truncate mt-0.5">{node.url}</div>
                  </div>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                      node.online ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-600'
                    }`}
                  >
                    {node.online ? `${node.latencyMs}ms` : 'OFFLINE'}
                  </span>
                </div>

                {node.online ? (
                  <div className="grid grid-cols-3 gap-2 text-center text-xs">
                    <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                      <div className="text-[10px] text-slate-400 font-semibold">CPU</div>
                      <div className="font-extrabold text-slate-900 mt-0.5">{node.cpuLoad}%</div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                      <div className="text-[10px] text-slate-400 font-semibold">RAM</div>
                      <div className="font-extrabold text-slate-900 mt-0.5">{node.ramPercent}%</div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                      <div className="text-[10px] text-slate-400 font-semibold">Docker</div>
                      <div className="font-extrabold text-[#F26522] mt-0.5">{node.dockerCount ?? 0}</div>
                    </div>
                  </div>
                ) : (
                  <div className="p-2.5 rounded-lg bg-rose-50 text-rose-600 text-xs">{node.error || 'Unreachable'}</div>
                )}

                {/* Direct Jump Actions to Dedicated Pages for this VM */}
                <div className="pt-3 border-t border-slate-100 flex items-center gap-1.5 text-xs">
                  <button
                    onClick={() => onOpenNodeOverview(node.nodeId)}
                    className={`flex-1 py-2 px-3 rounded-lg font-extrabold cursor-pointer transition shadow-xs ${
                      activeNodeId === node.nodeId
                        ? 'bg-emerald-600 hover:bg-emerald-700 text-white ring-2 ring-emerald-300'
                        : 'bg-[#F26522] hover:bg-orange-600 text-white'
                    }`}
                    title={
                      isVi
                        ? 'Chuyển toàn bộ ứng dụng SmartMac sang điều khiển VM này'
                        : 'Switch entire SmartMac app to control this VM'
                    }
                  >
                    {activeNodeId === node.nodeId
                      ? isVi
                        ? '✓ Đang điều khiển VM này'
                        : '✓ Active VM'
                      : isVi
                      ? 'Chuyển App sang VM →'
                      : 'Switch App to VM →'}
                  </button>
                  <button
                    onClick={() => onOpenNodeDocker(node.nodeId)}
                    className="py-1.5 px-2.5 rounded-lg bg-orange-50 hover:bg-orange-100 text-[#F26522] border border-orange-200 font-bold flex items-center gap-1 cursor-pointer"
                    title="Open Docker & Compose page for this VM"
                  >
                    <Box className="w-3.5 h-3.5" />
                    <span>Docker</span>
                  </button>
                  <button
                    onClick={() => onOpenNodeTerminal(node.nodeId)}
                    className="py-1.5 px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold flex items-center gap-1 cursor-pointer"
                    title="Open Web Terminal for this VM"
                  >
                    <Terminal className="w-3.5 h-3.5" />
                  </button>
                  {node.nodeId.startsWith('hub-') && node.online && (
                    <button
                      onClick={() => handleUpdateSingleNode(node)}
                      disabled={updatingNodeId === node.nodeId}
                      className="p-1.5 rounded-lg text-indigo-600 hover:bg-indigo-50 cursor-pointer disabled:opacity-50"
                      title={
                        isVi
                          ? 'Pull bản SmartMac Agent mới nhất cho VM này (tự khởi động lại trong 5s)'
                          : 'Pull latest SmartMac Agent image on this VM (auto-restarts in 5s)'
                      }
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${updatingNodeId === node.nodeId ? 'animate-spin' : ''}`} />
                    </button>
                  )}
                  <button
                    onClick={() => handleDeleteNode(node)}
                    className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer"
                    title="Remove VM"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* SUB-TAB 2: MULTI-VM BROADCAST COMMAND */}
      {subTab === 'broadcast' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-2xs p-5 space-y-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              {isVi ? 'Chạy Lệnh Đồng Loạt Trên Toàn Bộ Cụm VM' : 'Broadcast Command Across All VMs'}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {isVi
                ? 'Thực thi cùng 1 lệnh trên tất cả các VM đang kết nối và nhận kết quả song song. Mọi lệnh đều được ghi vào Nhật ký Bảo mật.'
                : 'Execute a single command across all connected VM nodes in parallel. All executions are recorded in the Security Audit Log.'}
            </p>
          </div>

          <form onSubmit={handleBroadcast} className="flex flex-wrap gap-2">
            <input
              type="text"
              value={broadcastCmd}
              onChange={(e) => setBroadcastCmd(e.target.value)}
              placeholder="uptime && free -h && df -h /"
              className="flex-1 min-w-[240px] px-3.5 py-2 rounded-lg bg-slate-50 border border-slate-200 font-mono text-xs text-slate-800 focus:outline-none focus:border-[#F26522]"
            />
            <button
              type="submit"
              disabled={broadcasting || fleet.length === 0}
              className="px-4 py-2 rounded-lg bg-[#F26522] hover:bg-orange-600 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {broadcasting
                ? isVi ? 'Đang chạy...' : 'Running...'
                : isVi ? `Chạy Trên ${fleet.length} VM` : `Run on ${fleet.length} VMs`}
            </button>
          </form>

          <div className="flex flex-wrap gap-1.5 text-[11px]">
            {['uptime && free -h', 'df -h /', 'docker ps --format "{{.Names}}: {{.Status}}"', 'uname -a'].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setBroadcastCmd(preset)}
                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-orange-50 hover:text-[#F26522] font-mono text-slate-700 cursor-pointer"
              >
                {preset}
              </button>
            ))}
          </div>

          {broadcastResults.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
              {broadcastResults.map((r) => (
                <div key={r.nodeId} className="rounded-xl border border-slate-200 overflow-hidden text-xs">
                  <div className="px-3.5 py-2 bg-slate-50 flex items-center justify-between font-bold">
                    <span className={r.ok ? 'text-emerald-700' : 'text-rose-600'}>
                      {r.ok ? '✓' : '✗'} {r.name}
                    </span>
                    <span className="text-[10px] text-slate-400">{r.durationMs}ms</span>
                  </div>
                  <pre className="p-3 bg-slate-950 text-emerald-300 font-mono text-[11px] overflow-x-auto max-h-56">
                    {r.output}
                  </pre>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 3: DEPLOY AGENT & CONNECT NEW VM */}
      {subTab === 'deploy' && (
        <div className="space-y-4">
          {/* Mode Switcher: Auto-Join (Zero Port — Recommended) vs Direct IP/Port */}
          <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs">
              <span className="font-bold text-slate-900">
                {isVi ? 'Chọn cách thêm máy chủ VM:' : 'Choose how to connect a VM:'}
              </span>
            </div>
            <div className="flex rounded-lg bg-slate-100 p-1 text-xs font-bold">
              <button
                type="button"
                onClick={() => setConnectMode('autojoin')}
                className={`px-3 py-1 rounded-md cursor-pointer transition ${
                  connectMode === 'autojoin' ? 'bg-white text-[#F26522] shadow-2xs' : 'text-slate-600'
                }`}
              >
                🚀 {isVi ? 'Tự động ghép nối (1 lệnh — Không mở port)' : 'Auto-Join (1 Command — Zero Ports)'}
              </button>
              <button
                type="button"
                onClick={() => setConnectMode('direct')}
                className={`px-3 py-1 rounded-md cursor-pointer transition ${
                  connectMode === 'direct' ? 'bg-white text-[#F26522] shadow-2xs' : 'text-slate-600'
                }`}
              >
                🌐 {isVi ? 'Kết nối trực tiếp qua IP/Port' : 'Direct IP/Port'}
              </button>
            </div>
          </div>

          {connectMode === 'autojoin' ? (
            <div className="bg-[#1B2537] text-white p-6 rounded-2xl shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-extrabold text-amber-300">
                    🚀 {isVi ? 'Chỉ cần 1 dòng lệnh — Không cần IP, Không cần mở Port!' : '1-Command Auto-Join — Zero IP, Zero Open Ports!'}
                  </h3>
                  <p className="text-xs text-slate-300 mt-1">
                    {isVi
                      ? 'Dán lệnh dưới đây vào bất kỳ VPS / Linux VM / máy tính nào có Docker. Sau 5 giây, máy đó sẽ TỰ ĐỘNG hiện lên danh sách Cụm VM của bạn.'
                      : 'Paste this command on any VPS / Linux VM with Docker. Within 5 seconds, it automatically appears in your VM Fleet list.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(autoJoinDockerCmd);
                    setCopiedDeploy(true);
                    setTimeout(() => setCopiedDeploy(false), 2000);
                  }}
                  className="px-3.5 py-2 rounded-lg bg-[#F26522] hover:bg-orange-600 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  {copiedDeploy ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>{copiedDeploy ? 'Copied!' : isVi ? 'Copy Lệnh' : 'Copy Command'}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">
                    {isVi ? 'Tên gợi nhớ cho VM (tùy chọn)' : 'Friendly VM Name (optional)'}
                  </label>
                  <input
                    type="text"
                    value={autoJoinName}
                    onChange={(e) => setAutoJoinName(e.target.value)}
                    placeholder="VPS-Ubuntu-Prod"
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-white"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">Docker Hub Image</label>
                  <input
                    type="text"
                    value={dockerHubImage}
                    onChange={(e) => setDockerHubImage(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 font-mono text-emerald-300"
                  />
                </div>
              </div>

              <pre className="p-4 rounded-xl bg-slate-950 text-emerald-400 font-mono text-xs overflow-x-auto whitespace-pre-wrap leading-relaxed">
                {autoJoinDockerCmd}
              </pre>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                <span className="text-slate-400">
                  {isVi
                    ? 'Mã phòng riêng của bạn được mã hóa & lưu cục bộ trên máy này.'
                    : 'Your private room token is stored locally on this machine.'}
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    await refreshFleet();
                    onNodesChanged();
                    setSubTab('fleet');
                  }}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{isVi ? 'Đã chạy xong — Xem Danh Sách VM →' : 'Done — View VM Fleet →'}</span>
                </button>
              </div>
            </div>
          ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-6 bg-[#1B2537] text-white p-5 rounded-xl space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-bold text-amber-300">
                {isVi ? 'Bước 1: Chạy 1 dòng Docker trên Linux VM' : 'Step 1: Run 1 Docker Command on Linux VM'}
              </span>
              <div className="flex items-center gap-1.5">
                <div className="flex rounded-lg bg-slate-900/80 p-0.5 text-[10px] font-bold">
                  <button
                    type="button"
                    onClick={() => setDeployMethod('dockerhub')}
                    className={`px-2 py-1 rounded-md cursor-pointer ${
                      deployMethod === 'dockerhub' ? 'bg-[#F26522] text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Docker Hub
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeployMethod('source')}
                    className={`px-2 py-1 rounded-md cursor-pointer ${
                      deployMethod === 'source' ? 'bg-[#F26522] text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Git Clone
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(vmDockerDeployCmd);
                    setCopiedDeploy(true);
                    setTimeout(() => setCopiedDeploy(false), 2000);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                >
                  {copiedDeploy ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedDeploy ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>
            <p className="text-xs text-slate-300">
              {deployMethod === 'dockerhub'
                ? isVi
                  ? 'Chạy trực tiếp từ Docker Hub — không cần git clone hay build lại! (Nhập SMARTMAC_NODE_SECRET ở bước 2 để lệnh tự cập nhật).'
                  : 'Run straight from Docker Hub — no git clone or build required! (Typing SMARTMAC_NODE_SECRET on the right updates this command live).'
                : isVi
                ? 'Tùy chọn tự clone source code từ GitHub và build bằng docker compose.'
                : 'Optional: clone source from GitHub and build locally with docker compose.'}
            </p>
            {deployMethod === 'dockerhub' && (
              <div className="flex items-center gap-2 text-[11px]">
                <span className="text-slate-400 shrink-0">Image:</span>
                <input
                  type="text"
                  value={dockerHubImage}
                  onChange={(e) => setDockerHubImage(e.target.value)}
                  className="flex-1 px-2.5 py-1 rounded bg-slate-900 border border-slate-700 font-mono text-emerald-300 text-[11px]"
                />
              </div>
            )}
            <pre className="p-3 rounded-lg bg-slate-950 text-emerald-400 font-mono text-[11px] overflow-x-auto whitespace-pre-wrap">
              {vmDockerDeployCmd}
            </pre>
          </div>

          <form
            onSubmit={handleAddNode}
            className="lg:col-span-6 bg-white p-5 rounded-xl border border-slate-200 shadow-2xs space-y-3.5 text-xs"
          >
            <h3 className="text-sm font-bold text-slate-900">
              {isVi ? 'Bước 2: Nhập Thông Tin Kết Nối VM' : 'Step 2: Connect Remote VM Node'}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                  {isVi ? 'Tên gợi nhớ VM' : 'VM Display Name'}
                </label>
                <input
                  type="text"
                  value={nodeName}
                  onChange={(e) => setNodeName(e.target.value)}
                  placeholder="VM-Ubuntu-Prod-01"
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-800"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-600 block mb-1">Tags</label>
                <input
                  type="text"
                  value={nodeTags}
                  onChange={(e) => setNodeTags(e.target.value)}
                  placeholder="Ubuntu, Docker"
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-800"
                />
              </div>
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-600 block mb-1">Agent URL *</label>
              <input
                type="url"
                required
                value={nodeUrl}
                onChange={(e) => setNodeUrl(e.target.value)}
                placeholder="http://103.145.67.89:4000"
                className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 font-mono"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-600 block mb-1">SMARTMAC_NODE_SECRET *</label>
              <input
                type="password"
                required
                value={nodeSecret}
                onChange={(e) => setNodeSecret(e.target.value)}
                placeholder="change-me-secret"
                className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-800"
              />
            </div>
            <div className="pt-1 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSubTab('fleet')}
                className="px-3.5 py-2 rounded-lg bg-slate-100 text-slate-600 font-semibold cursor-pointer"
              >
                {isVi ? 'Hủy' : 'Cancel'}
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-lg bg-[#F26522] hover:bg-orange-600 text-white font-bold cursor-pointer"
              >
                {isVi ? 'Kết Nối VM Vào Cụm' : 'Connect VM Node'}
              </button>
            </div>
          </form>
        </div>
          )}
        </div>
      )}
    </div>
  );
}
