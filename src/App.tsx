import React, { useState, useEffect, useRef, useCallback, useMemo, Suspense } from 'react';
import {
  Cpu,
  HardDrive,
  Wifi,
  FolderOpen,
  AppWindow,
  Mail,
  MessageSquare,
  Activity,
  RefreshCw,
  Play,
  Square,
  Trash2,
  FolderPlus,
  ExternalLink,
  Search,
  Send,
  Terminal,
  Moon,
  Sun,
  VolumeX,
  Volume2,
  ArrowUp,
  Save,
  Settings,
  Globe,
  Bot,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Home,
  ChevronDown,
  ChevronUp,
  Calendar,
  Bell,
  LayoutGrid,
  X,
  ArrowUpRight,
  ArrowDownRight,
  Clock,
  Laptop,
  Copy,
  Check,
  ShieldCheck,
  Lock,
  Camera,
  Video,
  Mic,
  Download,
  Box,
  PanelLeftClose,
  PanelLeftOpen,
  BookOpen,
  Server,
  Menu,
} from 'lucide-react';
import { Lang, translations } from './i18n';
import { GlobalConfirmDialog, smartConfirm } from './components/ConfirmModal';
import { TIMEZONE_OPTIONS, getStoredTimezone, setStoredTimezone } from './utils/timezone';

const DockerComposePage = React.lazy(() =>
  import('./components/DockerComposePage').then((m) => ({ default: m.DockerComposePage }))
);
const SecurityAuditPage = React.lazy(() =>
  import('./components/SecurityAuditPage').then((m) => ({ default: React.memo(m.SecurityAuditPage) }))
);
const WebTerminalPage = React.lazy(() =>
  import('./components/WebTerminalPage').then((m) => ({ default: React.memo(m.WebTerminalPage) }))
);
const ClusterFleetPage = React.lazy(() =>
  import('./components/ClusterFleetPage').then((m) => ({ default: React.memo(m.ClusterFleetPage) }))
);
const RemoteAccessPage = React.lazy(() =>
  import('./components/RemoteAccessPage').then((m) => ({ default: React.memo(m.RemoteAccessPage) }))
);
const VpsRemotePage = React.lazy(() =>
  import('./components/VpsRemotePage').then((m) => ({ default: React.memo(m.VpsRemotePage) }))
);
const AlertsPage = React.lazy(() =>
  import('./components/AlertsPage').then((m) => ({ default: m.AlertsPage }))
);
const UserGuidePage = React.lazy(() =>
  import('./components/UserGuidePage').then((m) => ({ default: React.memo(m.UserGuidePage) }))
);
const UptimeMonitorPage = React.lazy(() =>
  import('./components/UptimeMonitorPage').then((m) => ({ default: m.UptimeMonitorPage }))
);
const AIAgentDrawer = React.lazy(() =>
  import('./components/AIAgentDrawer').then((m) => ({ default: React.memo(m.AIAgentDrawer) }))
);
const FileExplorerPage = React.lazy(() =>
  import('./components/FileExplorerPage').then((m) => ({ default: React.memo(m.FileExplorerPage) }))
);

interface SystemSnapshot {
  timestamp: number;
  hostname: string;
  platform: string;
  osType?: string;
  arch: string;
  uptime: number;
  cpu: {
    manufacturer: string;
    brand: string;
    cores: number;
    physicalCores: number;
    speed: number;
    currentLoad: number;
    loadUser: number;
    loadSystem: number;
    coreLoads: number[];
    temperature: number | null;
  };
  memory: {
    total: number;
    used: number;
    free: number;
    active: number;
    available: number;
    swapTotal: number;
    swapUsed: number;
    usagePercent: number;
  };
  gpu: Array<{
    model: string;
    vendor: string;
    vram: number | null;
    utilizationGpu: number | null;
  }>;
  battery: {
    hasBattery: boolean;
    percent: number;
    isCharging: boolean;
    acConnected: boolean;
    timeRemaining: number | null;
    cycleCount: number | null;
    condition: string;
  };
  disks: Array<{
    fs: string;
    type: string;
    size: number;
    used: number;
    available: number;
    usePercent: number;
    mount: string;
  }>;
  networkTraffic: {
    iface: string;
    rxSec: number;
    txSec: number;
    rxBytes: number;
    txBytes: number;
  };
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`;
}

function formatUptime(seconds: number): string {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  if (d > 0) return `${d}d ${pad(h)}:${pad(m)}:${pad(s)}`;
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

type ActiveTab = 'overview' | 'docker' | 'uptime' | 'terminal' | 'cluster' | 'vps' | 'remote' | 'alerts' | 'guide' | 'security' | 'apps' | 'files' | 'network' | 'social' | 'media';

function openGmailMessageDirect(messageId: string) {
  if (!messageId || messageId.startsWith('demo-') || messageId.startsWith('cli-')) {
    window.open('https://mail.google.com/mail/u/0/#inbox', '_blank', 'noopener,noreferrer');
    return;
  }
  window.open(`https://mail.google.com/mail/u/0/#inbox/${encodeURIComponent(messageId)}`, '_blank', 'noopener,noreferrer');
}

function parseSenderInfo(rawFrom: string): { name: string; email: string; initial: string } {
  const cleaned = (rawFrom || 'Unknown').replace(/"/g, '').trim();
  const match = cleaned.match(/^(.*?)\s*<([^>]+)>$/);
  const name = match && match[1].trim() ? match[1].trim() : cleaned.split('@')[0];
  const email = match ? match[2].trim() : cleaned;
  const initial = (name[0] || 'M').toUpperCase();
  return { name, email, initial };
}

export default function App() {
  const [lang, setLang] = useState<Lang>(() => {
    const saved = localStorage.getItem('smartmac_lang');
    return saved === 'vi' || saved === 'en' ? saved : 'vi';
  });
  const t = translations[lang];

  const handleSetLang = (next: Lang) => {
    setLang(next);
    localStorage.setItem('smartmac_lang', next);
  };

  const [appTheme, setAppTheme] = useState<'light' | 'dark'>(() => {
    return localStorage.getItem('smartmac_theme') === 'dark' ? 'dark' : 'light';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (appTheme === 'dark') {
      root.classList.add('app-dark');
    } else {
      root.classList.remove('app-dark');
    }
    localStorage.setItem('smartmac_theme', appTheme);
  }, [appTheme]);

  const toggleAppTheme = () => {
    setAppTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  };

  // System Font Size Scaling (scales root rem smoothly without breaking layout)
  const FONT_STEPS = [94, 100, 109, 118];
  const [fontScale, setFontScale] = useState<number>(() => {
    const saved = Number(localStorage.getItem('smartmac_font_scale'));
    return FONT_STEPS.includes(saved) ? saved : 100;
  });

  useEffect(() => {
    document.documentElement.style.fontSize = `${(16 * fontScale) / 100}px`;
    localStorage.setItem('smartmac_font_scale', String(fontScale));
  }, [fontScale]);

  const stepFontScale = (dir: -1 | 1) => {
    const idx = FONT_STEPS.indexOf(fontScale);
    const nextIdx = Math.max(0, Math.min(FONT_STEPS.length - 1, (idx === -1 ? 1 : idx) + dir));
    setFontScale(FONT_STEPS[nextIdx]);
  };

  // Global Display Timezone (VN, US-ET, US-PT, UTC, JP, SG, UK)
  const [timezone, setTimezone] = useState<string>(() => getStoredTimezone());
  const handleSetTimezone = (nextTz: string) => {
    setTimezone(nextTz);
    setStoredTimezone(nextTz);
  };

  // Chart-to-AI Diagnosis Bridge
  const [pendingAiRequest, setPendingAiRequest] = useState<{
    id: number;
    prompt: string;
    container?: string;
  } | null>(null);

  useEffect(() => {
    const onDiagnose = (e: Event) => {
      const detail = (e as CustomEvent).detail || {};
      if (!detail.prompt) return;
      setAgentOpen(true);
      setPendingAiRequest({
        id: Date.now(),
        prompt: String(detail.prompt),
        container: detail.container ? String(detail.container) : undefined,
      });
    };
    window.addEventListener('smartmac-ai-diagnose', onDiagnose);
    return () => window.removeEventListener('smartmac-ai-diagnose', onDiagnose);
  }, []);

  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [activeNodeId, setActiveNodeId] = useState<string>(() => localStorage.getItem('smartmac_active_node') || 'local');
  const [clusterNodes, setClusterNodes] = useState<Array<{ id: string; name: string; url: string; tags?: string[] }>>([]);
  const [upgradingAgents, setUpgradingAgents] = useState(false);
  const [vmMenuOpen, setVmMenuOpen] = useState(false);
  const [vmSearchQuery, setVmSearchQuery] = useState('');
  const vmMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!vmMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (vmMenuRef.current && !vmMenuRef.current.contains(e.target as Node)) {
        setVmMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [vmMenuOpen]);

  const handleUpgradeAllAgents = async () => {
    const ok = await smartConfirm({
      title: lang === 'vi' ? 'Nâng cấp SmartMac Agent lên bản mới nhất?' : 'Upgrade SmartMac Agents to Latest Release?',
      message:
        lang === 'vi'
          ? 'Tự động pull image 211020/smartmac-agent:latest và khởi động lại container smartmac-agent trên các VM đang online (không ảnh hưởng hệ điều hành hay ứng dụng khác).'
          : 'Automatically pull 211020/smartmac-agent:latest and swap smartmac-agent containers on all online VMs (OS and other containers stay untouched).',
      confirmText: lang === 'vi' ? 'Nâng cấp Agent ngay' : 'Upgrade Agents',
      cancelText: lang === 'vi' ? 'Hủy' : 'Cancel',
      variant: 'warning',
    });
    if (!ok) return;
    setUpgradingAgents(true);
    try {
      const res = await fetch('/api/cluster/update-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ force: false }),
      });
      const data = await res.json();
      const okCount = (data.results || []).filter((r: any) => r.ok).length;
      showToast(
        lang === 'vi'
          ? `Đã gửi lệnh nâng cấp SmartMac Agent tới ${okCount}/${data.count || 0} VM (tự kết nối lại sau ~5s)`
          : `Sent SmartMac Agent upgrade to ${okCount}/${data.count || 0} VM(s) (reconnecting in ~5s)`,
        okCount > 0 ? 'ok' : 'err'
      );
      setTimeout(() => loadClusterNodesList(), 6500);
    } catch (err: any) {
      showToast(err?.message || 'Upgrade failed', 'err');
    } finally {
      setUpgradingAgents(false);
    }
  };

  const loadClusterNodesList = useCallback(async () => {
    try {
      const res = await fetch('/api/cluster/nodes');
      const data = await res.json();
      setClusterNodes(data.nodes || []);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadClusterNodesList();
    const timer = setInterval(() => {
      if (!document.hidden) loadClusterNodesList();
    }, 15000);
    const onVisible = () => {
      if (!document.hidden) loadClusterNodesList();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [loadClusterNodesList]);

  const activeNodeObj = clusterNodes.find((n) => n.id === activeNodeId) || null;

  const masterLabel = 'Cloud Master';

  const filteredClusterNodes = clusterNodes.filter((n) => {
    const q = vmSearchQuery.trim().toLowerCase();
    if (!q) return true;
    return n.name.toLowerCase().includes(q) || n.id.toLowerCase().includes(q);
  });

  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((text: string, type: 'ok' | 'err' = 'ok') => {
    setToast({ text, type });
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 4000);
  }, []);

  const switchTargetNode = useCallback(
    (nodeId: string) => {
      setActiveNodeId(nodeId);
      localStorage.setItem('smartmac_active_node', nodeId);
      setVmMenuOpen(false);
      setVmSearchQuery('');
      setSnapshot(null);
      setHistory([]);
      const targetName =
        nodeId === 'local'
          ? masterLabel
          : clusterNodes.find((n) => n.id === nodeId)?.name || nodeId;
      showToast(
        lang === 'vi'
          ? `Đã chuyển toàn bộ ứng dụng sang: ${targetName}`
          : `Switched entire app to: ${targetName}`
      );
      fetch('/api/system/snapshot')
        .then((r) => r.json())
        .then((d) => {
          if (d && d.cpu) setSnapshot(d);
        })
        .catch(() => {});
    },
    [clusterNodes, lang, showToast]
  );

  // Poll remote VM snapshot every 4s when viewing a remote VM node (paused when tab hidden, no overlap)
  useEffect(() => {
    if (activeNodeId === 'local') return;
    let alive = true;
    let inFlight = false;
    const pull = async () => {
      if (inFlight || document.hidden) return;
      inFlight = true;
      try {
        const res = await fetch('/api/system/snapshot');
        const snap = await res.json();
        if (alive && snap && snap.cpu) {
          setSnapshot(snap);
          setHistory((prev) => [
            ...prev.slice(-29),
            {
              time: new Date(snap.timestamp).toLocaleTimeString([], { hour12: false, minute: '2-digit', second: '2-digit' }),
              cpu: snap.cpu.currentLoad,
              ram: snap.memory.usagePercent,
              rx: snap.networkTraffic.rxSec,
              tx: snap.networkTraffic.txSec,
            },
          ]);
        }
      } catch {
        // ignore
      } finally {
        inFlight = false;
      }
    };
    pull();
    const timer = setInterval(pull, 4000);
    const onVisible = () => {
      if (!document.hidden) pull();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [activeNodeId]);
  const [openMenuGroups, setOpenMenuGroups] = useState<{
    infra: boolean;
    ops: boolean;
    local: boolean;
    tools: boolean;
    quickActions: boolean;
  }>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('smartmac_sidebar_groups') || 'null');
      if (saved && typeof saved === 'object') {
        return {
          infra: saved.infra ?? true,
          ops: saved.ops ?? true,
          local: saved.local ?? false,
          tools: saved.tools ?? false,
          quickActions: saved.quickActions ?? false,
        };
      }
    } catch {
      // ignore
    }
    return {
      infra: true,
      ops: false,
      local: false,
      tools: false,
      quickActions: false,
    };
  });

  const toggleMenuGroup = (key: keyof typeof openMenuGroups) => {
    setOpenMenuGroups((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      localStorage.setItem('smartmac_sidebar_groups', JSON.stringify(next));
      return next;
    });
  };
  const [snapshot, setSnapshot] = useState<SystemSnapshot | null>(null);
  const [history, setHistory] = useState<Array<{ time: string; cpu: number; ram: number; rx: number; tx: number }>>([]);
  const [toast, setToast] = useState<{ text: string; type: 'ok' | 'err' } | null>(null);
  const [agentOpen, setAgentOpen] = useState<boolean>(false);
  const [bannerVisible, setBannerVisible] = useState<boolean>(false);
  const [onboardingDismissed, setOnboardingDismissed] = useState<boolean>(
    () => localStorage.getItem('smartmac_onboarding_dismissed') === '1'
  );
  const [globalSearch, setGlobalSearch] = useState('');
  const [installModalOpen, setInstallModalOpen] = useState(false);

  // Resizable & Collapsible Sidebar State
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    const saved = Number(localStorage.getItem('smartmac_sidebar_width'));
    return Number.isFinite(saved) && saved >= 200 && saved <= 420 ? saved : 276;
  });
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    return localStorage.getItem('smartmac_sidebar_collapsed') === '1';
  });
  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  useEffect(() => {
    setMobileNavOpen(false);
  }, [activeTab]);

  useEffect(() => {
    localStorage.setItem('smartmac_sidebar_width', String(sidebarWidth));
  }, [sidebarWidth]);

  useEffect(() => {
    localStorage.setItem('smartmac_sidebar_collapsed', sidebarCollapsed ? '1' : '0');
  }, [sidebarCollapsed]);

  useEffect(() => {
    if (!isResizingSidebar) return;
    const onMove = (e: MouseEvent) => {
      if (e.clientX < 130) {
        setSidebarCollapsed(true);
      } else {
        setSidebarCollapsed(false);
        const clamped = Math.max(200, Math.min(420, e.clientX));
        setSidebarWidth(clamped);
      }
    };
    const onUp = () => {
      setIsResizingSidebar(false);
    };
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [isResizingSidebar]);

  // Security & Admin PIN Protection State
  const [secModalOpen, setSecModalOpen] = useState(false);
  const [secStatus, setSecStatus] = useState<{ pinEnabled: boolean; authenticated: boolean; bindHost: string }>({
    pinEnabled: false,
    authenticated: true,
    bindHost: '127.0.0.1',
  });
  const [unlockPinInput, setUnlockPinInput] = useState('');
  const [unlockErr, setUnlockErr] = useState('');

  const checkSecurityStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/security/status');
      const data = await res.json();
      setSecStatus({
        pinEnabled: Boolean(data.pinEnabled),
        authenticated: Boolean(data.authenticated),
        bindHost: data.bindHost || '127.0.0.1',
      });
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    checkSecurityStatus();
  }, [checkSecurityStatus]);

  const handleUnlockWithPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setUnlockErr('');
    const res = await fetch('/api/security/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: unlockPinInput }),
    });
    const data = await res.json();
    if (data.ok && data.token) {
      localStorage.setItem('smartmac_sec_token', data.token);
      setUnlockPinInput('');
      await checkSecurityStatus();
      window.location.reload();
    } else {
      setUnlockErr(lang === 'vi' ? 'Mã PIN không chính xác' : 'Incorrect Admin PIN');
    }
  };

  // Bell Icon: 3-Day Unread Gmail Notification State
  const [bellOpen, setBellOpen] = useState(false);
  const [bellSyncing, setBellSyncing] = useState(false);
  const [unread3d, setUnread3d] = useState<{
    connected: boolean;
    email: string;
    unreadCount: number;
    messages: Array<{ id: string; from: string; subject: string; snippet: string; date: string; unread: boolean }>;
    syncedAt?: number;
  }>({
    connected: false,
    email: '',
    unreadCount: 0,
    messages: [],
  });

  const syncUnreadGmail3Days = async (showFeedback = false) => {
    setBellSyncing(true);
    try {
      const res = await fetch('/api/social/gmail/unread-3d');
      const data = await res.json();
      setUnread3d({
        connected: Boolean(data.connected),
        email: data.email || '',
        unreadCount: Number(data.unreadCount) || 0,
        messages: data.messages || [],
        syncedAt: data.syncedAt || Date.now(),
      });
      if (showFeedback) {
        if (data.connected) {
          showToast(
            lang === 'vi'
              ? `Đã đồng bộ: ${data.unreadCount || 0} email chưa đọc trong 3 ngày qua`
              : `Synced: ${data.unreadCount || 0} unread emails in the last 3 days`
          );
        } else {
          showToast(
            lang === 'vi'
              ? 'Vui lòng đăng nhập Gmail OAuth2 để đồng bộ email chưa đọc'
              : 'Please sign in to Gmail OAuth2 to sync unread emails',
            'err'
          );
        }
      }
    } catch {
      // ignore
    } finally {
      setBellSyncing(false);
    }
  };

  useEffect(() => {
    const bootTimer = setTimeout(() => {
      if (!document.hidden) syncUnreadGmail3Days(false);
    }, 2000);
    const interval = setInterval(() => {
      if (!document.hidden) syncUnreadGmail3Days(false);
    }, 60000);
    return () => {
      clearTimeout(bootTimer);
      clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    let ws: WebSocket | null = null;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws`;

    const handleSnapshot = (snap: SystemSnapshot) => {
      if (document.hidden) return;
      if ((localStorage.getItem('smartmac_active_node') || 'local') !== 'local') return;
      setSnapshot(snap);
      setHistory((prev) => [
        ...prev.slice(-29),
        {
          time: new Date(snap.timestamp).toLocaleTimeString([], { hour12: false, minute: '2-digit', second: '2-digit' }),
          cpu: snap.cpu.currentLoad,
          ram: snap.memory.usagePercent,
          rx: snap.networkTraffic.rxSec,
          tx: snap.networkTraffic.txSec,
        },
      ]);
    };

    try {
      ws = new WebSocket(wsUrl);
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'snapshot') handleSnapshot(msg.data);
        } catch {
          // ignore
        }
      };
    } catch {
      // fallback
    }

    fetch('/api/system/snapshot')
      .then((r) => r.json())
      .then((d) => {
        if (d && d.cpu) handleSnapshot(d);
      })
      .catch(() => {});

    return () => {
      if (ws) ws.close();
    };
  }, []);

  const alertsSnapshotSummary = useMemo(() => {
    if (!snapshot) return null;
    const d0 = snapshot.disks?.[0];
    return {
      hostname: snapshot.hostname,
      cpu: { currentLoad: snapshot.cpu.currentLoad },
      memory: { usagePercent: snapshot.memory.usagePercent },
      disks: d0 ? [{ mount: d0.mount, usePercent: d0.usePercent }] : [],
    };
  }, [
    snapshot?.hostname,
    snapshot?.cpu?.currentLoad,
    snapshot?.memory?.usagePercent,
    snapshot?.disks?.[0]?.mount,
    snapshot?.disks?.[0]?.usePercent,
  ]);

  const handleOpenAgent = useCallback(() => setAgentOpen(true), []);
  const handleCloseAgent = useCallback(() => setAgentOpen(false), []);
  const handleConsumePendingAi = useCallback(() => setPendingAiRequest(null), []);
  const handleOpenGmailConnect = useCallback(() => setActiveTab('social'), []);
  const handleOpenNodeOverview = useCallback(
    (id: string) => {
      switchTargetNode(id);
      setActiveTab('overview');
    },
    [switchTargetNode]
  );
  const handleOpenNodeDocker = useCallback(
    (id: string) => {
      switchTargetNode(id);
      setActiveTab('docker');
    },
    [switchTargetNode]
  );
  const handleOpenNodeTerminal = useCallback(
    (id: string) => {
      switchTargetNode(id);
      setActiveTab('terminal');
    },
    [switchTargetNode]
  );

  const todayStr = new Date().toLocaleDateString('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });

  return (
    <div className="min-h-screen bg-[#F8F9FA] text-slate-800 flex overflow-x-hidden">
      {/* MOBILE DRAWER BACKDROP */}
      {mobileNavOpen && (
        <div
          onClick={() => setMobileNavOpen(false)}
          className="fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-xs md:hidden"
        />
      )}

      {/* LEFT SIDEBAR — Resizable & Collapsible on Desktop, Slide-Over Drawer on Mobile */}
      <aside
        style={{ width: mobileNavOpen ? 276 : sidebarCollapsed ? 72 : sidebarWidth }}
        className={`${
          mobileNavOpen ? 'fixed inset-y-0 left-0 z-50 flex shadow-2xl' : 'hidden'
        } md:flex md:sticky md:top-0 md:z-auto relative bg-white border-r border-slate-200 flex-col justify-between shrink-0 h-screen overflow-y-auto overflow-x-hidden transition-[width] duration-75`}
      >
        {/* Draggable Right-Edge Resize Handle (Desktop only) */}
        <div
          onMouseDown={() => setIsResizingSidebar(true)}
          onDoubleClick={() => {
            setSidebarCollapsed(false);
            setSidebarWidth(276);
          }}
          title={
            lang === 'vi'
              ? 'Kéo để chỉnh độ rộng Sidebar (nhấp đúp để đặt lại mặc định)'
              : 'Drag to resize sidebar (double-click to reset)'
          }
          className={`hidden md:block absolute top-0 right-0 bottom-0 w-1.5 cursor-col-resize z-30 transition-colors ${
            isResizingSidebar ? 'bg-[#F26522]' : 'hover:bg-[#F26522]/60'
          }`}
        />

        <div>
          {/* Brand Logo + Collapse Toggle */}
          <div className={`h-16 flex items-center border-b border-slate-100 ${sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-4'}`}>
            {!sidebarCollapsed && (
              <div className="flex items-center gap-2 min-w-0">
                <img
                  src="/logo.svg"
                  alt="SmartMac Logo"
                  className="w-8 h-8 rounded-lg shrink-0 shadow-xs"
                />
                <span className="text-xl font-extrabold tracking-tight text-slate-900 truncate">
                  Smart<span className="text-[#F26522]">Mac</span>
                </span>
                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-orange-50 text-[#F26522] border border-orange-200 shrink-0">
                  DEVOPS
                </span>
              </div>
            )}
            <button
              onClick={() => setMobileNavOpen(false)}
              className="md:hidden p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition cursor-pointer shrink-0"
              aria-label="Close navigation menu"
            >
              <X className="w-4 h-4" />
            </button>
            <button
              onClick={() => setSidebarCollapsed((c) => !c)}
              className="hidden md:inline-flex p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer shrink-0"
              title={
                sidebarCollapsed
                  ? lang === 'vi' ? 'Mở rộng Sidebar' : 'Expand Sidebar'
                  : lang === 'vi' ? 'Thu gọn Sidebar' : 'Collapse Sidebar'
              }
            >
              {sidebarCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
            </button>
          </div>

          <div className={`${sidebarCollapsed ? 'p-2 space-y-2' : 'p-3 space-y-2.5'}`}>
            {/* GROUP 1: CORE VM & DOCKER (Primary Focus) */}
            <SidebarDropdownGroup
              collapsed={sidebarCollapsed}
              open={openMenuGroups.infra}
              onToggle={() => toggleMenuGroup('infra')}
              title={lang === 'vi' ? 'Cụm VM & Hạ tầng' : 'VM Fleet & Infra'}
              hasActive={['cluster', 'overview', 'docker', 'uptime'].includes(activeTab)}
            >
              <CleanNavItem
                collapsed={sidebarCollapsed}
                active={activeTab === 'cluster'}
                onClick={() => setActiveTab('cluster')}
                icon={<Globe className="w-4 h-4" />}
                label={t.clusterOrchestrator}
                badge={clusterNodes.length > 0 ? String(clusterNodes.length) : 'START'}
              />
              <CleanNavItem
                collapsed={sidebarCollapsed}
                active={activeTab === 'overview'}
                onClick={() => setActiveTab('overview')}
                icon={<Activity className="w-4 h-4" />}
                label={t.systemDashboard}
                badge={snapshot ? `${snapshot.cpu.currentLoad}%` : undefined}
              />
              <CleanNavItem
                collapsed={sidebarCollapsed}
                active={activeTab === 'docker'}
                onClick={() => setActiveTab('docker')}
                icon={<Box className="w-4 h-4" />}
                label={t.dockerManager}
                badge="COMPOSE"
              />
              <CleanNavItem
                collapsed={sidebarCollapsed}
                active={activeTab === 'uptime'}
                onClick={() => setActiveTab('uptime')}
                icon={<CheckCircle2 className="w-4 h-4" />}
                label={t.uptimeMonitor}
                badge="SSL"
              />
            </SidebarDropdownGroup>

            {/* GROUP 2: SHELL, SSH & SECURITY */}
            <SidebarDropdownGroup
              collapsed={sidebarCollapsed}
              open={openMenuGroups.ops}
              onToggle={() => toggleMenuGroup('ops')}
              title={lang === 'vi' ? 'Kết nối & Bảo mật' : 'Shell & Security'}
              hasActive={['terminal', 'vps', 'remote', 'alerts', 'security'].includes(activeTab)}
            >
              {/* Hide desktop-only Terminal on tiny mobile screens */}
              <div className="hidden md:block">
                <CleanNavItem
                  collapsed={sidebarCollapsed}
                  active={activeTab === 'terminal'}
                  onClick={() => setActiveTab('terminal')}
                  icon={<Terminal className="w-4 h-4" />}
                  label={t.webTerminal}
                  badge="LIVE"
                />
              </div>
              <CleanNavItem
                collapsed={sidebarCollapsed}
                active={activeTab === 'vps'}
                onClick={() => setActiveTab('vps')}
                icon={<Terminal className="w-4 h-4" />}
                label={t.vpsManager}
              />
              <CleanNavItem
                collapsed={sidebarCollapsed}
                active={activeTab === 'remote'}
                onClick={() => setActiveTab('remote')}
                icon={<Globe className="w-4 h-4" />}
                label={t.remoteAccess}
                badge="HTTPS"
              />
              <CleanNavItem
                collapsed={sidebarCollapsed}
                active={activeTab === 'alerts'}
                onClick={() => setActiveTab('alerts')}
                icon={<Bell className="w-4 h-4" />}
                label={t.alertsCenter}
                badge="RULE"
              />
              <CleanNavItem
                collapsed={sidebarCollapsed}
                active={activeTab === 'security'}
                onClick={() => setActiveTab('security')}
                icon={<ShieldCheck className="w-4 h-4" />}
                label={t.securityCenter}
                badge={secStatus.pinEnabled ? 'PIN ON' : 'LOCAL'}
              />
            </SidebarDropdownGroup>

            {/* GROUP 3: LOCAL SYSTEM */}
            <SidebarDropdownGroup
              collapsed={sidebarCollapsed}
              open={openMenuGroups.local}
              onToggle={() => toggleMenuGroup('local')}
              title={lang === 'vi' ? 'Máy tính cá nhân' : 'Local System'}
              hasActive={['apps', 'files', 'network'].includes(activeTab)}
            >
              <CleanNavItem
                collapsed={sidebarCollapsed}
                active={activeTab === 'apps'}
                onClick={() => setActiveTab('apps')}
                icon={<AppWindow className="w-4 h-4" />}
                label={t.appsProcesses}
              />
              <CleanNavItem
                collapsed={sidebarCollapsed}
                active={activeTab === 'files'}
                onClick={() => setActiveTab('files')}
                icon={<FolderOpen className="w-4 h-4" />}
                label={t.filesFolders}
              />
              <CleanNavItem
                collapsed={sidebarCollapsed}
                active={activeTab === 'network'}
                onClick={() => setActiveTab('network')}
                icon={<Wifi className="w-4 h-4" />}
                label={t.wifiNetwork}
              />
            </SidebarDropdownGroup>

            {/* GROUP 4: WORKSPACE TOOLS */}
            <SidebarDropdownGroup
              collapsed={sidebarCollapsed}
              open={openMenuGroups.tools}
              onToggle={() => toggleMenuGroup('tools')}
              title={lang === 'vi' ? 'Tiện ích mở rộng' : 'Workspace Tools'}
              hasActive={['guide', 'media', 'social'].includes(activeTab)}
            >
              <CleanNavItem
                collapsed={sidebarCollapsed}
                active={activeTab === 'guide'}
                onClick={() => setActiveTab('guide')}
                icon={<BookOpen className="w-4 h-4" />}
                label={t.userGuide}
                badge="DOCS"
              />
              {/* Hide desktop-only Media Studio on mobile */}
              <div className="hidden md:block">
                <CleanNavItem
                  collapsed={sidebarCollapsed}
                  active={activeTab === 'media'}
                  onClick={() => setActiveTab('media')}
                  icon={<Camera className="w-4 h-4" />}
                  label={t.mediaStudio}
                />
              </div>
              <CleanNavItem
                collapsed={sidebarCollapsed}
                active={activeTab === 'social'}
                onClick={() => setActiveTab('social')}
                icon={<Mail className="w-4 h-4" />}
                label={t.gmailFacebook}
                badge={unread3d.unreadCount > 0 ? String(unread3d.unreadCount) : undefined}
              />
            </SidebarDropdownGroup>

            {/* SECTION 3: AI & QUICK CONTROLS */}
            <div className="pt-3 border-t border-slate-100 space-y-1.5">
              <button
                onClick={() => setAgentOpen(!agentOpen)}
                title={t.aiSuperAgent}
                className={`w-full flex items-center ${sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-3'} py-2.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                  agentOpen
                    ? 'bg-[#F26522] text-white shadow-xs'
                    : 'bg-orange-50/70 text-[#F26522] hover:bg-orange-100/80'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <Bot className="w-4 h-4 shrink-0" />
                  {!sidebarCollapsed && <span className="truncate">{t.aiSuperAgent}</span>}
                </div>
                {!sidebarCollapsed && <span className="text-[10px] opacity-80 shrink-0">{t.chat}</span>}
              </button>

              {!sidebarCollapsed && (
              <div>
                <button
                  onClick={() => toggleMenuGroup('quickActions')}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium text-slate-500 hover:bg-slate-100/80 transition cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    <Settings className="w-4 h-4 shrink-0" />
                    <span>{t.quickMacControls}</span>
                  </div>
                  {openMenuGroups.quickActions ? (
                    <ChevronUp className="w-3.5 h-3.5 opacity-70" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 opacity-70" />
                  )}
                </button>

                {openMenuGroups.quickActions && (
                  <div className="ml-4 pl-2.5 mt-1 border-l border-slate-200 space-y-0.5">
                    <SidebarSystemTrigger
                      icon={<RefreshCw className="w-3.5 h-3.5 text-slate-500" />}
                      label={t.flushDns}
                      action="flush_dns"
                      onResult={showToast}
                    />
                    <SidebarSystemTrigger
                      icon={<VolumeX className="w-3.5 h-3.5 text-slate-500" />}
                      label={t.muteAudio}
                      action="mute_audio"
                      onResult={showToast}
                    />
                    <SidebarSystemTrigger
                      icon={<Volume2 className="w-3.5 h-3.5 text-slate-500" />}
                      label={t.unmuteAudio}
                      action="unmute_audio"
                      onResult={showToast}
                    />
                    <SidebarActionItem
                      icon={
                        appTheme === 'dark' ? (
                          <Sun className="w-3.5 h-3.5 text-amber-400" />
                        ) : (
                          <Moon className="w-3.5 h-3.5 text-slate-500" />
                        )
                      }
                      label={
                        lang === 'vi'
                          ? appTheme === 'dark'
                            ? 'Nền App: Sáng'
                            : 'Nền App: Tối'
                          : appTheme === 'dark'
                          ? 'Theme: Light'
                          : 'Theme: Dark'
                      }
                      onClick={toggleAppTheme}
                    />
                  </div>
                )}
              </div>
              )}
            </div>
          </div>
        </div>

        {/* Bottom Status Footer */}
        <div className={`${sidebarCollapsed ? 'p-3 flex justify-center' : 'p-4'} border-t border-slate-100 bg-slate-50/60`}>
          {sidebarCollapsed ? (
            <span
              className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse"
              title={`${t.telemetryStatus}: ${t.online}`}
            />
          ) : (
            <>
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-700">
                  {activeNodeId === 'local'
                    ? t.telemetryStatus
                    : lang === 'vi'
                    ? 'Đang ở chế độ VM'
                    : 'Remote VM Mode'}
                </span>
                <span className="flex items-center gap-1.5 text-emerald-600 font-semibold text-[11px]">
                  <span
                    className={`w-2 h-2 rounded-full animate-pulse ${
                      activeNodeId === 'local' ? 'bg-emerald-500' : 'bg-[#F26522]'
                    }`}
                  />
                  {activeNodeId === 'local' ? t.online : 'REMOTE'}
                </span>
              </div>
              <div className="text-[11px] text-slate-400 mt-1 truncate">
                {activeNodeId !== 'local' && activeNodeObj
                  ? `${activeNodeObj.name} • ${snapshot ? snapshot.arch : 'VM'}`
                  : snapshot
                  ? `${snapshot.hostname} • ${snapshot.arch}`
                  : t.connecting}
              </div>
            </>
          )}
        </div>
      </aside>

      {/* MAIN COLUMN */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* TOP HEADER BAR — SmartHR Light Style + Mobile Responsive */}
        <header className="h-14 md:h-16 bg-white border-b border-slate-200 px-3 sm:px-4 md:px-6 flex items-center justify-between sticky top-0 z-20 gap-2">
          <div className="flex items-center gap-2 md:gap-3 min-w-0">
            {/* Mobile Hamburger + Mini Brand */}
            <button
              onClick={() => setMobileNavOpen(true)}
              className="md:hidden p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 transition cursor-pointer shrink-0"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex md:hidden items-center gap-1.5 min-w-0">
              <img src="/logo.svg" alt="SmartMac" className="w-6 h-6 rounded-md shrink-0" />
              <span className="text-[15px] sm:text-base font-extrabold tracking-tight text-slate-900 truncate">
                Smart<span className="text-[#F26522]">Mac</span>
              </span>
            </div>

            <div className="relative w-72 hidden md:block">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && globalSearch.trim()) {
                    setAgentOpen(true);
                  }
                }}
                placeholder={t.searchPlaceholder}
                className="w-full pl-9 pr-16 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 placeholder:text-slate-400 focus:outline-none focus:border-[#F26522] focus:bg-white transition"
              />
              <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-200/70 text-slate-500">
                CTRL + /
              </span>
            </div>
            <button
              onClick={() => setActiveTab('apps')}
              className="hidden md:flex p-2 rounded-lg text-slate-500 hover:bg-slate-100 transition"
              title={t.applications}
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
            <button
              onClick={() => setInstallModalOpen(true)}
              className="hidden lg:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition"
              title="1-Command Open Source CLI"
            >
              <Terminal className="w-3.5 h-3.5 text-[#F26522]" />
              <span>npx smartmac-agent</span>
            </button>
          </div>

          {/* Right Header Icons, ENG/VI Switcher & Avatar */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            {snapshot && (
              <div className="hidden xl:flex items-center gap-3 px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs mr-1">
                <span className="text-slate-500">
                  CPU: <strong className="text-slate-800">{snapshot.cpu.currentLoad}%</strong>
                </span>
                <span className="text-slate-300">|</span>
                <span className="text-slate-500">
                  RAM: <strong className="text-slate-800">{snapshot.memory.usagePercent}%</strong>
                </span>
                <span className="text-slate-300">|</span>
                <span className="text-slate-500">
                  Net: <strong className="text-emerald-600">↓ {formatBytes(snapshot.networkTraffic.rxSec)}/s</strong>
                </span>
              </div>
            )}

            {/* System Font Size Scale (A- / 100% / A+) */}
            <div
              className="hidden sm:flex items-center rounded-lg bg-slate-100 p-0.5 border border-slate-200 text-[11px] font-bold"
              title={lang === 'vi' ? 'Tăng / giảm cỡ chữ toàn hệ thống' : 'Adjust system font size'}
            >
              <button
                onClick={() => stepFontScale(-1)}
                disabled={fontScale <= FONT_STEPS[0]}
                className="px-2 py-1 rounded-md text-slate-600 hover:bg-white hover:text-[#F26522] disabled:opacity-35 transition cursor-pointer"
              >
                A-
              </button>
              <button
                onClick={() => setFontScale(100)}
                className="px-1.5 py-1 text-[10px] font-mono text-slate-500 hover:text-slate-900 cursor-pointer"
                title={lang === 'vi' ? 'Đặt lại 100%' : 'Reset to 100%'}
              >
                {fontScale}%
              </button>
              <button
                onClick={() => stepFontScale(1)}
                disabled={fontScale >= FONT_STEPS[FONT_STEPS.length - 1]}
                className="px-2 py-1 rounded-md text-slate-600 hover:bg-white hover:text-[#F26522] disabled:opacity-35 transition cursor-pointer"
              >
                A+
              </button>
            </div>

            {/* Global Timezone Picker (VN / US / UTC / JP / SG / UK) */}
            <select
              value={timezone}
              onChange={(e) => handleSetTimezone(e.target.value)}
              title={lang === 'vi' ? 'Chọn múi giờ hiển thị cho tất cả biểu đồ & log' : 'Select display timezone for all charts & logs'}
              className="hidden md:block px-2 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-200 text-[11px] font-bold text-slate-700 cursor-pointer focus:outline-none focus:border-[#F26522]"
            >
              {TIMEZONE_OPTIONS.map((tz) => (
                <option key={tz.id} value={tz.id}>
                  🌐 {tz.short}
                </option>
              ))}
            </select>

            {/* ENG / VIETNAMESE Language Switcher Pill */}
            <div className="flex items-center rounded-lg bg-slate-100 p-0.5 border border-slate-200 text-[11px] sm:text-xs font-bold">
              <button
                onClick={() => handleSetLang('en')}
                className={`px-1.5 sm:px-2.5 py-1 rounded-md transition flex items-center gap-1 cursor-pointer ${
                  lang === 'en'
                    ? 'bg-white text-[#F26522] shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <span className="hidden sm:inline">🇺🇸</span>
                <span className="sm:hidden">EN</span>
                <span className="hidden sm:inline">ENG</span>
              </button>
              <button
                onClick={() => handleSetLang('vi')}
                className={`px-1.5 sm:px-2.5 py-1 rounded-md transition flex items-center gap-1 cursor-pointer ${
                  lang === 'vi'
                    ? 'bg-white text-[#F26522] shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <span className="hidden sm:inline">🇻🇳</span>
                <span className="sm:hidden">VI</span>
                <span className="hidden sm:inline">VIE</span>
              </button>
            </div>

            {/* Security Shield / Admin PIN Lock Icon */}
            <button
              onClick={() => setActiveTab('security')}
              className={`hidden sm:flex p-2 rounded-lg border transition cursor-pointer items-center gap-1.5 text-xs font-bold ${
                secStatus.pinEnabled
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                  : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
              }`}
              title={
                lang === 'vi'
                  ? 'Trung tâm Bảo mật & Nhật ký Audit (127.0.0.1 Protected)'
                  : 'Security Center & Audit Log (127.0.0.1 Protected)'
              }
            >
              <ShieldCheck className="w-4 h-4" />
              <span className="hidden md:inline text-[11px]">
                {secStatus.pinEnabled ? 'PIN ON' : 'SEC'}
              </span>
            </button>

            {/* App-Only Light / Dark Background Toggle Icon */}
            <button
              onClick={toggleAppTheme}
              className="p-1.5 sm:p-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 transition cursor-pointer flex items-center gap-1.5"
              title={
                appTheme === 'dark'
                  ? 'Switch App Background to White (Light Mode)'
                  : 'Switch App Background to Dark (Dark Mode)'
              }
            >
              {appTheme === 'dark' ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 text-slate-700" />
              )}
            </button>

            <button
              onClick={() => setActiveTab('social')}
              className="hidden sm:flex relative p-2 rounded-lg text-slate-500 hover:bg-slate-100 transition cursor-pointer"
              title="Gmail OAuth2"
            >
              <Mail className="w-4 h-4" />
              {unread3d.connected && (
                <span className="w-2 h-2 rounded-full bg-emerald-500 absolute top-1.5 right-1.5" />
              )}
            </button>

            {/* Bell Icon with 3-Day Unread Gmail Popover */}
            <div className="relative">
              <button
                onClick={() => {
                  const next = !bellOpen;
                  setBellOpen(next);
                  if (next) syncUnreadGmail3Days(false);
                }}
                className="relative p-1.5 sm:p-2 rounded-lg text-slate-500 hover:bg-slate-100 transition cursor-pointer"
                title={
                  lang === 'vi'
                    ? 'Thông báo Gmail chưa đọc (3 ngày gần nhất)'
                    : 'Unread Gmail Notifications (Last 3 Days)'
                }
              >
                <Bell className="w-4 h-4" />
                {unread3d.unreadCount > 0 ? (
                  <span className="min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center absolute -top-0.5 -right-0.5 shadow-2xs">
                    {unread3d.unreadCount > 99 ? '99+' : unread3d.unreadCount}
                  </span>
                ) : (
                  <span className="w-2 h-2 rounded-full bg-rose-500 absolute top-1.5 right-1.5" />
                )}
              </button>

              {bellOpen && (
                <div className="absolute right-0 mt-2 w-[min(24rem,calc(100vw-1.5rem))] rounded-2xl bg-white border border-slate-200 shadow-2xl z-50 overflow-hidden">
                  {/* Dropdown Header */}
                  <div className="p-3.5 bg-[#1B2537] text-white flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Bell className="w-4 h-4 text-[#F26522]" />
                      <div>
                        <div className="text-xs font-bold">
                          {lang === 'vi' ? 'Gmail Chưa Đọc (3 Ngày Qua)' : 'Unread Gmail (Last 3 Days)'}
                        </div>
                        <div className="text-[10px] text-slate-300 truncate max-w-[200px]">
                          {unread3d.connected
                            ? `${unread3d.email} • ${unread3d.unreadCount} unread`
                            : lang === 'vi'
                            ? 'Chưa đăng nhập OAuth2'
                            : 'Not signed in via OAuth2'}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => syncUnreadGmail3Days(true)}
                        disabled={bellSyncing}
                        className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F26522] hover:bg-orange-600 text-white text-[11px] font-bold transition cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3 h-3 ${bellSyncing ? 'animate-spin' : ''}`} />
                        <span>{lang === 'vi' ? 'Đồng bộ' : 'Sync'}</span>
                      </button>
                      <button
                        onClick={() => setBellOpen(false)}
                        className="p-1 text-slate-300 hover:text-white"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Dropdown Body */}
                  {!unread3d.connected ? (
                    <div className="p-6 text-center space-y-3">
                      <Mail className="w-7 h-7 text-slate-400 mx-auto" />
                      <div className="text-xs font-bold text-slate-800">
                        {lang === 'vi'
                          ? 'Kết nối Gmail OAuth 2.0 để nhận thông báo'
                          : 'Connect Gmail OAuth 2.0 to sync unread emails'}
                      </div>
                      <p className="text-[11px] text-slate-500">
                        {lang === 'vi'
                          ? 'Tự động tải và thông báo các email chưa đọc trong 3 ngày gần nhất.'
                          : 'Automatically fetches and alerts you of new unread emails from the last 3 days.'}
                      </p>
                      <button
                        onClick={() => {
                          setBellOpen(false);
                          setActiveTab('social');
                        }}
                        className="px-4 py-2 rounded-lg bg-[#F26522] hover:bg-orange-600 text-white text-xs font-bold cursor-pointer"
                      >
                        {lang === 'vi' ? 'Đăng nhập Gmail OAuth2' : 'Sign in with Google OAuth2'}
                      </button>
                    </div>
                  ) : unread3d.messages.length === 0 ? (
                    <div className="p-6 text-center space-y-2">
                      <CheckCircle2 className="w-7 h-7 text-emerald-500 mx-auto" />
                      <div className="text-xs font-bold text-slate-800">
                        {lang === 'vi'
                          ? 'Không có email chưa đọc trong 3 ngày qua!'
                          : 'No unread emails in the last 3 days!'}
                      </div>
                      <p className="text-[11px] text-slate-400">
                        Query: <code>in:inbox is:unread newer_than:3d</code>
                      </p>
                    </div>
                  ) : (
                    <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                      {unread3d.messages.map((m) => {
                        const sender = parseSenderInfo(m.from);
                        return (
                          <div
                            key={m.id}
                            onClick={() => {
                              setBellOpen(false);
                              openGmailMessageDirect(m.id);
                            }}
                            className="px-3.5 py-2.5 hover:bg-orange-50/50 transition cursor-pointer group flex items-start gap-2.5"
                            title="Click to open this email directly in Gmail"
                          >
                            <div className="w-7 h-7 rounded-full bg-orange-100 text-[#F26522] font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                              {sender.initial}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-bold text-slate-800 truncate group-hover:text-[#F26522]">
                                  {sender.name}
                                </span>
                                <span className="text-[10px] text-slate-400 shrink-0 flex items-center gap-1">
                                  {new Date(m.date).toLocaleString([], {
                                    month: 'short',
                                    day: 'numeric',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                  <ExternalLink className="w-2.5 h-2.5 opacity-0 group-hover:opacity-100 text-[#F26522]" />
                                </span>
                              </div>
                              <div className="text-[11px] font-semibold text-slate-900 truncate">{m.subject}</div>
                              <div className="text-[11px] text-slate-500 truncate">{m.snippet}</div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Dropdown Footer */}
                  <div className="px-3.5 py-2.5 bg-slate-50 border-t border-slate-100 flex items-center justify-between text-[11px]">
                    <span className="text-slate-400 font-mono">is:unread newer_than:3d</span>
                    <button
                      onClick={() => {
                        setBellOpen(false);
                        setActiveTab('social');
                      }}
                      className="font-bold text-[#F26522] hover:underline cursor-pointer"
                    >
                      {lang === 'vi' ? 'Mở Hộp thư Gmail →' : 'Open Full Gmail Hub →'}
                    </button>
                  </div>
                </div>
              )}
            </div>

            <button
              onClick={() => setAgentOpen(!agentOpen)}
              className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold transition border cursor-pointer ${
                agentOpen
                  ? 'bg-[#F26522] text-white border-[#F26522] shadow-sm'
                  : 'bg-orange-50 text-[#F26522] border-orange-200 hover:bg-orange-100'
              }`}
            >
              <Bot className="w-4 h-4" />
              <span className="hidden sm:inline">{t.aiAgentBtn}</span>
              <span className="sm:hidden">AI</span>
            </button>

            <div className="hidden sm:flex w-8 h-8 rounded-full bg-gradient-to-tr from-slate-800 to-slate-600 text-white items-center justify-center font-bold text-xs shadow-sm ml-1">
              HN
            </div>
          </div>
        </header>

        {/* Toast Notification */}
        {toast && (
          <div
            className={`fixed bottom-20 md:bottom-5 right-3 sm:right-5 z-50 max-w-[calc(100vw-1.5rem)] flex items-center gap-2.5 px-4 py-3 rounded-xl text-xs font-semibold shadow-xl border ${
              toast.type === 'ok'
                ? 'bg-white text-emerald-700 border-emerald-200'
                : 'bg-white text-rose-700 border-rose-200'
            }`}
          >
            {toast.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-500" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-500" />
            )}
            <span>{toast.text}</span>
          </div>
        )}

        {/* 1-Command Open Source Install Modal */}
        {installModalOpen && (
          <OneCommandModal t={t} onClose={() => setInstallModalOpen(false)} />
        )}

        {/* Global Custom Confirmation Modal */}
        <GlobalConfirmDialog />

        {/* Security & Admin PIN Settings Modal */}
        {secModalOpen && (
          <SecurityPinModal
            lang={lang}
            secStatus={secStatus}
            onClose={() => setSecModalOpen(false)}
            onUpdated={() => {
              checkSecurityStatus();
              showToast(lang === 'vi' ? 'Đã cập nhật cài đặt bảo mật!' : 'Security settings updated!');
            }}
          />
        )}

        {/* Full-Screen Admin PIN Lock Screen when PIN is enabled and not authenticated */}
        {secStatus.pinEnabled && !secStatus.authenticated && (
          <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-4">
            <form
              onSubmit={handleUnlockWithPin}
              className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-sm w-full p-6 text-center space-y-4"
            >
              <div className="w-12 h-12 rounded-2xl bg-orange-50 text-[#F26522] flex items-center justify-center mx-auto">
                <Lock className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  {lang === 'vi' ? 'SmartMac Đang Khóa Bảo Mật' : 'SmartMac Security Lock'}
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  {lang === 'vi'
                    ? 'Nhập mã PIN quản trị của bạn để mở khóa bảng điều khiển.'
                    : 'Enter your local Admin PIN to unlock the system dashboard.'}
                </p>
              </div>
              {unlockErr && (
                <div className="p-2 rounded-lg bg-rose-50 text-rose-600 text-xs font-semibold">
                  {unlockErr}
                </div>
              )}
              <input
                type="password"
                autoFocus
                value={unlockPinInput}
                onChange={(e) => setUnlockPinInput(e.target.value)}
                placeholder={lang === 'vi' ? 'Nhập mã PIN...' : 'Enter Admin PIN...'}
                className="w-full px-4 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-center text-sm font-bold tracking-widest text-slate-900 focus:outline-none focus:border-[#F26522]"
              />
              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-[#F26522] hover:bg-orange-600 text-white text-xs font-bold cursor-pointer"
              >
                {lang === 'vi' ? 'Mở Khóa Hệ Thống' : 'Unlock Dashboard'}
              </button>

              <details className="text-left pt-2 border-t border-slate-100 text-[11px] text-slate-500">
                <summary className="cursor-pointer font-semibold text-slate-500 hover:text-[#F26522] text-center list-none">
                  {lang === 'vi' ? 'Quên mã PIN?' : 'Forgot Admin PIN?'}
                </summary>
                <div className="mt-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 leading-relaxed">
                  <p>
                    {lang === 'vi'
                      ? 'Vì lý do bảo mật, bạn chỉ có thể gỡ PIN trực tiếp từ máy chủ chạy SmartMac bằng cách xóa file sau rồi khởi động lại app:'
                      : 'For security, reset your PIN directly on the host machine by deleting this file and restarting SmartMac:'}
                  </p>
                  <code className="block p-2 rounded-lg bg-slate-900 text-emerald-300 font-mono text-[10px] break-all">
                    rm -f .local-security.json
                  </code>
                  <p className="text-[10px] text-slate-400">
                    {lang === 'vi'
                      ? '(Docker: xóa ./smartmac-data/.local-security.json rồi docker compose restart. Không mất các cấu hình khác.)'
                      : '(Docker: delete ./smartmac-data/.local-security.json and restart. All other settings stay intact.)'}
                  </p>
                </div>
              </details>
            </form>
          </div>
        )}

        {/* PAGE CONTENT + OPTIONAL AI DRAWER */}
        <div className="flex-1 flex overflow-hidden">
          <main className="flex-1 overflow-y-auto p-3.5 sm:p-5 md:p-6 pb-24 md:pb-6 space-y-4 md:space-y-5">
            {/* HIGHLIGHTED GLOBAL VM / CLOUD MASTER SWITCHER BAR — scales cleanly to 100+ VMs via Searchable Popover */}
            <div
              className={`rounded-2xl px-4 py-2.5 transition-all flex flex-wrap items-center justify-between gap-3 ${
                activeNodeId === 'local'
                  ? 'bg-gradient-to-r from-orange-50 via-amber-50/50 to-white border-2 border-[#F26522]/45 shadow-sm'
                  : 'bg-gradient-to-r from-[#1B2537] via-[#1E293B] to-[#0F172A] border-2 border-[#F26522] shadow-lg text-white'
              }`}
            >
              <div className="flex items-center gap-2.5 flex-wrap min-w-0">
                <div
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[10px] font-extrabold uppercase tracking-wider shrink-0 ${
                    activeNodeId === 'local'
                      ? 'bg-[#F26522]/15 text-[#F26522] border border-[#F26522]/30'
                      : 'bg-[#F26522] text-white shadow-xs'
                  }`}
                >
                  <Server className="w-3.5 h-3.5" />
                  <span>
                    {activeNodeId === 'local'
                      ? lang === 'vi'
                        ? 'MÁY CHỦ HIỆN TẠI'
                        : 'ACTIVE NODE'
                      : lang === 'vi'
                      ? 'ĐANG ĐIỀU KHIỂN VM'
                      : 'REMOTE VM MODE'}
                  </span>
                </div>

                {/* Searchable VM Switcher Dropdown (handles 1 to 100+ VMs cleanly without wrapping!) */}
                <div ref={vmMenuRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setVmMenuOpen((v) => !v)}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold flex items-center gap-2 transition cursor-pointer ${
                      activeNodeId === 'local'
                        ? 'bg-[#F26522] text-white shadow-md ring-2 ring-[#F26522]/30 hover:bg-orange-600'
                        : 'bg-[#F26522] text-white shadow-md ring-2 ring-orange-300/60 hover:bg-orange-600'
                    }`}
                  >
                    {activeNodeId === 'local' ? (
                      <Globe className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <span className="w-2 h-2 rounded-full bg-emerald-300 animate-pulse shrink-0" />
                    )}
                    <span className="max-w-[200px] truncate">
                      {activeNodeId === 'local' ? masterLabel : activeNodeObj?.name || activeNodeId}
                    </span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-white/20 text-white font-bold">
                      {clusterNodes.length + 1}
                    </span>
                    <ChevronDown className={`w-3.5 h-3.5 transition-transform ${vmMenuOpen ? 'rotate-180' : ''}`} />
                  </button>

                  {vmMenuOpen && (
                    <div className="fixed left-3 right-3 sm:absolute sm:left-0 sm:right-auto mt-2 sm:w-80 rounded-2xl bg-white border border-slate-200 shadow-2xl z-50 overflow-hidden text-slate-800">
                      <div className="p-2.5 border-b border-slate-100 bg-slate-50">
                        <div className="relative">
                          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            autoFocus
                            value={vmSearchQuery}
                            onChange={(e) => setVmSearchQuery(e.target.value)}
                            placeholder={
                              lang === 'vi'
                                ? `Tìm trong ${clusterNodes.length + 1} máy chủ...`
                                : `Search ${clusterNodes.length + 1} servers...`
                            }
                            className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-[#F26522]"
                          />
                        </div>
                      </div>

                      <div className="max-h-72 overflow-y-auto p-1.5 space-y-1">
                        {/* Pinned Cloud Master */}
                        <button
                          type="button"
                          onClick={() => switchTargetNode('local')}
                          className={`w-full px-3 py-2 rounded-xl text-left text-xs flex items-center justify-between transition cursor-pointer ${
                            activeNodeId === 'local'
                              ? 'bg-orange-50 text-[#F26522] font-extrabold border border-orange-200'
                              : 'hover:bg-slate-50 text-slate-800 font-bold'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <Globe className="w-4 h-4 text-[#F26522] shrink-0" />
                            <div className="min-w-0">
                              <div className="truncate">{masterLabel}</div>
                              <div className="text-[10px] font-normal text-slate-400">
                                {lang === 'vi' ? 'Máy chủ trung tâm chính' : 'Primary Control Server'}
                              </div>
                            </div>
                          </div>
                          {activeNodeId === 'local' && <Check className="w-4 h-4 text-[#F26522] shrink-0" />}
                        </button>

                        {clusterNodes.length > 0 && (
                          <div className="px-2.5 pt-2 pb-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                            {lang === 'vi'
                              ? `Cụm VM vệ tinh (${filteredClusterNodes.length})`
                              : `Connected VMs (${filteredClusterNodes.length})`}
                          </div>
                        )}

                        {filteredClusterNodes.length === 0 && clusterNodes.length > 0 ? (
                          <div className="p-4 text-center text-xs text-slate-400">
                            {lang === 'vi' ? 'Không tìm thấy VM khớp từ khóa' : 'No matching VMs'}
                          </div>
                        ) : (
                          filteredClusterNodes.map((node) => {
                            const isSelected = activeNodeId === node.id;
                            return (
                              <button
                                key={node.id}
                                type="button"
                                onClick={() => switchTargetNode(node.id)}
                                className={`w-full px-3 py-2 rounded-xl text-left text-xs flex items-center justify-between transition cursor-pointer ${
                                  isSelected
                                    ? 'bg-orange-50 text-[#F26522] font-extrabold border border-orange-200'
                                    : 'hover:bg-slate-50 text-slate-800 font-bold'
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                                  <div className="min-w-0">
                                    <div className="truncate">{node.name}</div>
                                    <div className="text-[10px] font-mono font-normal text-slate-400 truncate">
                                      {node.url}
                                    </div>
                                  </div>
                                </div>
                                {isSelected && <Check className="w-4 h-4 text-[#F26522] shrink-0" />}
                              </button>
                            );
                          })
                        )}
                      </div>

                      <div className="p-2 border-t border-slate-100 bg-slate-50 flex items-center justify-between text-[11px]">
                        <button
                          type="button"
                          onClick={() => {
                            setVmMenuOpen(false);
                            setActiveTab('cluster');
                          }}
                          className="font-bold text-[#F26522] hover:underline cursor-pointer"
                        >
                          {lang === 'vi' ? '+ Kết nối VM mới / Quản lý cụm →' : '+ Add VM / Manage Fleet →'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Quick Pinned Chips only when <= 3 VMs so common switches stay 1-click without overflowing */}
                {clusterNodes.length > 0 && clusterNodes.length <= 3 && (
                  <div className="hidden lg:flex items-center gap-1.5">
                    {activeNodeId !== 'local' && (
                      <button
                        onClick={() => switchTargetNode('local')}
                        className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 border border-white/15 text-[11px] font-bold cursor-pointer transition"
                      >
                        {masterLabel}
                      </button>
                    )}
                    {clusterNodes
                      .filter((n) => n.id !== activeNodeId)
                      .map((node) => (
                        <button
                          key={node.id}
                          onClick={() => switchTargetNode(node.id)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1.5 cursor-pointer transition ${
                            activeNodeId === 'local'
                              ? 'bg-white text-slate-700 border border-slate-200 hover:border-[#F26522] hover:text-[#F26522]'
                              : 'bg-white/10 text-slate-200 hover:bg-white/20 border border-white/15'
                          }`}
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                          <span className="max-w-[140px] truncate">{node.name}</span>
                        </button>
                      ))}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {activeNodeId !== 'local' && (
                  <button
                    onClick={() => switchTargetNode('local')}
                    className="px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-[11px] font-bold transition cursor-pointer"
                  >
                    ← {masterLabel}
                  </button>
                )}
                <button
                  onClick={() => setActiveTab('terminal')}
                  className={`hidden md:flex px-2.5 py-1.5 rounded-xl text-[11px] font-bold shrink-0 cursor-pointer items-center gap-1 transition ${
                    activeNodeId === 'local'
                      ? 'bg-slate-900 hover:bg-slate-800 text-white'
                      : 'bg-white/10 hover:bg-white/20 text-white border border-white/15'
                  }`}
                >
                  <Terminal className="w-3 h-3 text-[#F26522]" />
                  <span>Terminal</span>
                </button>
                <button
                  onClick={() => setActiveTab('docker')}
                  className={`hidden sm:flex px-2.5 py-1.5 rounded-xl text-[11px] font-bold shrink-0 cursor-pointer items-center gap-1 transition ${
                    activeNodeId === 'local'
                      ? 'bg-white hover:bg-slate-100 text-slate-700 border border-slate-200'
                      : 'bg-white/10 hover:bg-white/20 text-white border border-white/15'
                  }`}
                >
                  <Box className="w-3 h-3 text-[#F26522]" />
                  <span>Docker</span>
                </button>
                {clusterNodes.some((n) => n.id.startsWith('hub-')) && (
                  <button
                    onClick={handleUpgradeAllAgents}
                    disabled={upgradingAgents}
                    className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold shrink-0 cursor-pointer flex items-center gap-1 transition disabled:opacity-50 ${
                      activeNodeId === 'local'
                        ? 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200'
                        : 'bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-200 border border-indigo-400/40'
                    }`}
                    title={
                      lang === 'vi'
                        ? 'Pull bản release SmartMac Agent mới nhất cho tất cả các VM đang kết nối'
                        : 'Pull latest SmartMac Agent release across all connected VMs'
                    }
                  >
                    <ArrowUp className={`w-3 h-3 ${upgradingAgents ? 'animate-bounce' : ''}`} />
                    <span>
                      {upgradingAgents
                        ? lang === 'vi' ? 'Đang nâng cấp...' : 'Upgrading...'
                        : lang === 'vi' ? 'Nâng cấp Agent' : 'Upgrade Agents'}
                    </span>
                  </button>
                )}
                <button
                  onClick={() => setActiveTab('cluster')}
                  className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold shrink-0 cursor-pointer transition ${
                    activeNodeId === 'local'
                      ? 'bg-[#F26522]/10 hover:bg-[#F26522]/20 text-[#F26522] border border-[#F26522]/30'
                      : 'bg-[#F26522]/25 hover:bg-[#F26522]/35 text-orange-200 border border-[#F26522]/50'
                  }`}
                >
                  {lang === 'vi' ? '+ Thêm VM' : '+ Add VM'}
                </button>
              </div>
            </div>

            {/* FIRST-TIME USER ONBOARDING CARD (auto-hides once first VM is connected or dismissed) */}
            {clusterNodes.length === 0 && !onboardingDismissed && activeTab !== 'cluster' && (
              <div className="bg-white rounded-2xl border-2 border-orange-200 p-5 shadow-sm space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#F26522]">
                      {lang === 'vi' ? 'BẮT ĐẦU NHANH TRONG 30 GIÂY' : 'QUICK START — 30 SECONDS'}
                    </div>
                    <h2 className="text-base font-extrabold text-slate-900 mt-0.5">
                      {lang === 'vi'
                        ? 'Kết nối máy chủ VM đầu tiên vào Cloud Master của bạn'
                        : 'Connect your first VM to your Cloud Master'}
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {lang === 'vi'
                        ? 'Không cần mở port, không cần IP public — chỉ cần dán 1 dòng lệnh Docker trên bất kỳ Linux VPS/VM nào.'
                        : 'Zero open ports, zero firewall config — paste 1 Docker command on any Linux VPS/VM.'}
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      setOnboardingDismissed(true);
                      localStorage.setItem('smartmac_onboarding_dismissed', '1');
                    }}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                    title={lang === 'vi' ? 'Ẩn hướng dẫn' : 'Dismiss'}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col justify-between gap-2.5">
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="font-extrabold text-slate-900">
                          {lang === 'vi' ? '1. Bảo vệ Cloud Master' : '1. Lock Cloud Master'}
                        </span>
                        {secStatus.pinEnabled && (
                          <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700">
                            ✓ OK
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1">
                        {lang === 'vi'
                          ? 'Đặt mã Admin PIN để khóa toàn bộ trang quản trị.'
                          : 'Set an Admin PIN to secure your dashboard.'}
                      </p>
                    </div>
                    <button
                      onClick={() => setActiveTab('security')}
                      className="w-full py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-800 font-bold cursor-pointer"
                    >
                      {secStatus.pinEnabled
                        ? lang === 'vi' ? 'Xem Bảo mật' : 'View Security'
                        : lang === 'vi' ? 'Đặt Admin PIN →' : 'Set Admin PIN →'}
                    </button>
                  </div>

                  <div className="p-3.5 rounded-xl bg-orange-50/70 border border-orange-200 flex flex-col justify-between gap-2.5">
                    <div>
                      <div className="font-extrabold text-[#F26522]">
                        {lang === 'vi' ? '2. Thêm VM đầu tiên (1 dòng)' : '2. Add First VM (1-Line)'}
                      </div>
                      <p className="text-[11px] text-slate-600 mt-1">
                        {lang === 'vi'
                          ? 'Lấy lệnh Auto-Join dán vào VPS/VM — tự xuất hiện sau 5 giây.'
                          : 'Copy the Auto-Join command into any VPS/VM — joins in 5s.'}
                      </p>
                    </div>
                    <button
                      onClick={() => setActiveTab('cluster')}
                      className="w-full py-1.5 rounded-lg bg-[#F26522] hover:bg-orange-600 text-white font-extrabold shadow-xs cursor-pointer"
                    >
                      {lang === 'vi' ? '+ Kết nối VM ngay →' : '+ Connect First VM →'}
                    </button>
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col justify-between gap-2.5">
                    <div>
                      <div className="font-extrabold text-slate-900">
                        {lang === 'vi' ? '3. Điều khiển toàn bộ cụm' : '3. Manage Everything'}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1">
                        {lang === 'vi'
                          ? 'Chuyển đổi giữa các VM ngay trên thanh đầu trang để xem Docker, Logs, File & AI.'
                          : 'Switch between VMs from the top bar for Docker, Logs, Files & AI.'}
                      </p>
                    </div>
                    <button
                      onClick={() => setActiveTab('docker')}
                      className="w-full py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-800 font-bold cursor-pointer"
                    >
                      {lang === 'vi' ? 'Mở Docker & Logs →' : 'Open Docker & Logs →'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Page Title + Breadcrumb + Action Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="text-xl font-bold text-slate-900">{t.tabTitles[activeTab]}</h1>
                <div className="flex items-center gap-1.5 text-xs text-slate-400 mt-0.5">
                  <Home className="w-3.5 h-3.5" />
                  <span>/</span>
                  <span>{t.dashboard}</span>
                  <span>/</span>
                  <span className="text-slate-700 font-medium">{t.tabTitles[activeTab]}</span>
                </div>
              </div>

              <div className="hidden sm:flex items-center gap-2.5">
                <button
                  onClick={() => setInstallModalOpen(true)}
                  className="hidden md:flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 shadow-2xs transition cursor-pointer"
                >
                  <Terminal className="w-3.5 h-3.5 text-[#F26522]" />
                  <span>{t.oneCmdBtn}</span>
                </button>
                <button
                  onClick={() => setAgentOpen(!agentOpen)}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 shadow-2xs transition cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#F26522]" />
                  <span>{t.askAiAssistant}</span>
                </button>
                <div className="hidden lg:flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-slate-200 text-xs font-medium text-slate-600 shadow-2xs">
                  <Calendar className="w-3.5 h-3.5 text-slate-400" />
                  <span>{todayStr}</span>
                </div>
              </div>
            </div>

            {/* Dismissible Cyan Alert Banner */}
            {bannerVisible && (
              <div className="px-4 py-3 rounded-xl bg-[#E8F8F9] border border-[#BCECEF] text-[#0D7490] text-xs font-medium flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-[#0D7490]" />
                  <span>{t.bannerText}</span>
                </div>
                <button
                  onClick={() => setBannerVisible(false)}
                  className="text-slate-500 hover:text-slate-800 p-0.5"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Active Tab View (keyed by activeNodeId so switching VMs cleanly reloads each module!) */}
            <React.Fragment key={activeNodeId}>
              <Suspense
                fallback={
                  <div className="bg-white p-10 rounded-xl border border-slate-200 text-center text-xs text-slate-400">
                    {lang === 'vi' ? 'Đang tải giao diện...' : 'Loading view...'}
                  </div>
                }
              >
                {activeTab === 'overview' && (
                  <SmartHROverviewTab
                    t={t}
                    snapshot={snapshot}
                    history={history}
                    onNavigate={setActiveTab}
                    onOpenAgent={handleOpenAgent}
                    onToast={showToast}
                  />
                )}
                {activeTab === 'docker' && (
                  <DockerComposePage
                    lang={lang}
                    activeNodeId={activeNodeId}
                    clusterNodes={clusterNodes}
                    onToast={showToast}
                  />
                )}
                {activeTab === 'uptime' && (
                  <UptimeMonitorPage lang={lang} onToast={showToast} />
                )}
                {activeTab === 'terminal' && (
                  <WebTerminalPage lang={lang} activeNodeId={activeNodeId} />
                )}
                {activeTab === 'security' && (
                  <SecurityAuditPage
                    lang={lang}
                    onSecurityUpdated={checkSecurityStatus}
                    onToast={showToast}
                  />
                )}
                {activeTab === 'apps' && <AppsAndProcessesTab t={t} lang={lang} onToast={showToast} />}
                {activeTab === 'files' && <FileExplorerPage lang={lang} onToast={showToast} />}
                {activeTab === 'network' && <WifiAndNetworkTab t={t} lang={lang} snapshot={snapshot} onToast={showToast} />}
                {activeTab === 'social' && <SocialHubTab t={t} lang={lang} onToast={showToast} />}
                {activeTab === 'vps' && <VpsRemotePage lang={lang} onToast={showToast} />}
                {activeTab === 'remote' && (
                  <RemoteAccessPage
                    lang={lang}
                    onSecurityUpdated={checkSecurityStatus}
                    onToast={showToast}
                  />
                )}
                {activeTab === 'alerts' && (
                  <AlertsPage
                    lang={lang}
                    snapshot={alertsSnapshotSummary}
                    onOpenGmailConnect={handleOpenGmailConnect}
                    onToast={showToast}
                  />
                )}
                {activeTab === 'guide' && (
                  <UserGuidePage lang={lang} onNavigate={setActiveTab} />
                )}
                {activeTab === 'cluster' && (
                  <ClusterFleetPage
                    lang={lang}
                    activeNodeId={activeNodeId}
                    onOpenNodeOverview={handleOpenNodeOverview}
                    onOpenNodeDocker={handleOpenNodeDocker}
                    onOpenNodeTerminal={handleOpenNodeTerminal}
                    onNodesChanged={loadClusterNodesList}
                    onToast={showToast}
                  />
                )}
                {activeTab === 'media' && <MediaStudioTab t={t} lang={lang} onToast={showToast} />}
              </Suspense>
            </React.Fragment>
          </main>

          {agentOpen && (
            <Suspense fallback={null}>
              <AIAgentDrawer
                lang={lang}
                activeNodeId={activeNodeId}
                pendingRequest={pendingAiRequest}
                onConsumePending={handleConsumePendingAi}
                onClose={handleCloseAgent}
                onToast={showToast}
              />
            </Suspense>
          )}
        </div>

        {/* MOBILE BOTTOM NAVIGATION BAR — Focused on Mobile Monitoring (VMs, Overview, Docker, Uptime, More — hides desktop-only Terminal) */}
        <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200 px-1 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] flex items-center justify-around shadow-[0_-4px_20px_rgba(0,0,0,0.06)]">
          {(
            [
              { id: 'cluster', icon: Globe, label: lang === 'vi' ? 'Cụm VM' : 'VMs' },
              { id: 'overview', icon: Activity, label: lang === 'vi' ? 'Tổng quan' : 'Overview' },
              { id: 'docker', icon: Box, label: 'Docker' },
              { id: 'uptime', icon: CheckCircle2, label: 'Uptime' },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`flex flex-col items-center justify-center gap-0.5 px-2.5 py-1 rounded-xl text-[10px] font-bold transition cursor-pointer ${
                  isActive ? 'text-[#F26522] bg-orange-50' : 'text-slate-500'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{item.label}</span>
              </button>
            );
          })}
          <button
            onClick={() => setMobileNavOpen(true)}
            className={`flex flex-col items-center justify-center gap-0.5 px-2.5 py-1 rounded-xl text-[10px] font-bold transition cursor-pointer ${
              mobileNavOpen ? 'text-[#F26522] bg-orange-50' : 'text-slate-500'
            }`}
          >
            <Menu className="w-4 h-4" />
            <span>{lang === 'vi' ? 'Thêm' : 'More'}</span>
          </button>
        </nav>
      </div>
    </div>
  );
}

function SecurityPinModal({
  lang,
  secStatus,
  onClose,
  onUpdated,
}: {
  lang: Lang;
  secStatus: { pinEnabled: boolean; authenticated: boolean; bindHost: string };
  onClose: () => void;
  onUpdated: () => void;
}) {
  const isVi = lang === 'vi';
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [err, setErr] = useState('');

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    const res = await fetch('/api/security/set-pin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPin, newPin }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      setErr(data.message || 'Failed to update PIN');
      return;
    }
    if (data.token) {
      localStorage.setItem('smartmac_sec_token', data.token);
    } else {
      localStorage.removeItem('smartmac_sec_token');
    }
    onUpdated();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-lg w-full overflow-hidden">
        <div className="bg-[#1B2537] text-white p-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-emerald-400" />
            <div>
              <h3 className="text-sm font-bold">
                {isVi ? 'Trung Tâm Bảo Mật & Khóa Mã PIN' : 'Security Center & Admin PIN Lock'}
              </h3>
              <p className="text-[11px] text-slate-300">
                {isVi ? 'Bảo vệ máy tính khỏi truy cập trái phép qua mạng LAN & Web' : 'Protects your machine from unauthorized LAN & Web access'}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="text-slate-300 hover:text-white p-1">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          {/* Active Security Layers Checklist */}
          <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-1.5 text-emerald-900">
            <div className="font-bold flex items-center gap-1.5 text-emerald-700">
              <CheckCircle2 className="w-4 h-4" />
              <span>{isVi ? 'Các Lớp Bảo Mật Đang Bật Mặc Định:' : 'Active Built-in Security Protections:'}</span>
            </div>
            <ul className="list-disc list-inside space-y-1 text-[11px] text-slate-700">
              <li>
                <strong>Loopback-Only Binding (<code>{secStatus.bindHost}</code>):</strong>{' '}
                {isVi
                  ? 'Chỉ máy tính của bạn mới truy cập được cổng 4000 (chặn hoàn toàn người lạ cùng mạng Wi-Fi).'
                  : 'Only your local computer can access port 4000 (blocks anyone else on the same Wi-Fi/LAN).'}
              </li>
              <li>
                <strong>Anti-CSRF & DNS Rebinding Guard:</strong>{' '}
                {isVi
                  ? 'Chặn mọi trang web độc hại bên ngoài gọi lén vào localhost API.'
                  : 'Blocks external websites in other browser tabs from calling localhost APIs.'}
              </li>
              <li>
                <strong>Safe Process Execution (<code>execFile</code>) & <code>0600</code> Secrets:</strong>{' '}
                {isVi
                  ? 'Chống lỗ hổng Command Injection và khóa quyền đọc file token OAuth2.'
                  : 'Prevents shell injection and locks OAuth2 config files to owner-only permissions.'}
              </li>
            </ul>
          </div>

          {/* Set / Remove Admin PIN Form */}
          <form onSubmit={handleSavePin} className="space-y-3 pt-2 border-t border-slate-100">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-800">
                {isVi ? 'Cài Đặt Mã PIN Khóa Bảng Điều Khiển' : 'Dashboard Admin PIN Lock'}
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                  secStatus.pinEnabled
                    ? 'bg-emerald-100 text-emerald-700'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {secStatus.pinEnabled ? (isVi ? 'ĐANG BẬT' : 'PIN ENABLED') : isVi ? 'CHƯA ĐẶT PIN' : 'NO PIN SET'}
              </span>
            </div>

            {err && <div className="p-2 rounded bg-rose-50 text-rose-600 font-semibold">{err}</div>}

            {secStatus.pinEnabled && (
              <div>
                <label className="text-[11px] text-slate-500 block mb-1">
                  {isVi ? 'Mã PIN hiện tại *' : 'Current Admin PIN *'}
                </label>
                <input
                  type="password"
                  required
                  value={currentPin}
                  onChange={(e) => setCurrentPin(e.target.value)}
                  placeholder="••••"
                  className="w-full px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-800"
                />
              </div>
            )}

            <div>
              <label className="text-[11px] text-slate-500 block mb-1">
                {isVi
                  ? 'Mã PIN mới (Để trống nếu muốn tắt khóa PIN)'
                  : 'New Admin PIN (Leave empty to disable PIN lock)'}
              </label>
              <input
                type="password"
                value={newPin}
                onChange={(e) => setNewPin(e.target.value)}
                placeholder={isVi ? 'Nhập mã PIN bảo mật mới...' : 'Enter new Admin PIN...'}
                className="w-full px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-800"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              {secStatus.pinEnabled && (
                <button
                  type="button"
                  onClick={() => {
                    localStorage.removeItem('smartmac_sec_token');
                    window.location.reload();
                  }}
                  className="px-3 py-1.5 rounded-lg bg-amber-50 text-amber-700 border border-amber-200 font-semibold cursor-pointer"
                >
                  {isVi ? 'Khóa Ngay' : 'Lock Now'}
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-1.5 rounded-lg bg-slate-100 text-slate-600 font-semibold cursor-pointer"
              >
                {isVi ? 'Đóng' : 'Cancel'}
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-[#F26522] hover:bg-orange-600 text-white font-bold cursor-pointer"
              >
                {isVi ? 'Lưu Mã PIN' : 'Save PIN'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

function OneCommandModal({ t, onClose }: { t: typeof translations['en']; onClose: () => void }) {
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const commands = [
    {
      title: '1. Run Directly from GitHub via NPX (macOS / Linux / Windows)',
      cmd: 'npx github:ngohoang211020/smartmac-agent',
    },
    {
      title: '2. One-Line Curl Installer (macOS & Linux)',
      cmd: 'curl -fsSL https://raw.githubusercontent.com/ngohoang211020/smartmac-agent/main/install.sh | bash',
    },
    {
      title: '3. One-Line PowerShell Installer (Windows)',
      cmd: 'irm https://raw.githubusercontent.com/ngohoang211020/smartmac-agent/main/install.ps1 | iex',
    },
    {
      title: '4. Global NPM Package (Once published to npm)',
      cmd: 'npx smartmac-agent',
    },
  ];

  const copyCmd = (cmd: string, idx: number) => {
    navigator.clipboard.writeText(cmd);
    setCopiedIdx(idx);
    setTimeout(() => setCopiedIdx(null), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-xl w-full overflow-hidden">
        <div className="bg-[#1B2537] text-white p-4 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold">{t.modalTitle}</h3>
            <p className="text-xs text-slate-300 mt-0.5">{t.modalSub}</p>
          </div>
          <button onClick={onClose} className="text-slate-300 hover:text-white p-1">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 space-y-3">
          {commands.map((item, idx) => (
            <div key={idx} className="space-y-1">
              <div className="text-xs font-semibold text-slate-700">{item.title}</div>
              <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-slate-900 text-emerald-400 font-mono text-xs">
                <span className="truncate">{item.cmd}</span>
                <button
                  onClick={() => copyCmd(item.cmd, idx)}
                  className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center gap-1 shrink-0 text-[11px]"
                >
                  {copiedIdx === idx ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedIdx === idx ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function SidebarDropdownGroup({
  collapsed,
  open,
  onToggle,
  title,
  hasActive,
  children,
}: {
  collapsed: boolean;
  open: boolean;
  onToggle: () => void;
  title: string;
  hasActive: boolean;
  children: React.ReactNode;
}) {
  if (collapsed) {
    return <div className="space-y-1 pb-2 border-b border-slate-100 last:border-b-0">{children}</div>;
  }

  return (
    <div className="pb-2 border-b border-slate-100/80 last:border-b-0">
      <button
        type="button"
        onClick={onToggle}
        className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[11px] font-bold uppercase tracking-wider text-slate-500 hover:text-slate-900 hover:bg-slate-100/70 transition cursor-pointer"
      >
        <div className="flex items-center gap-2 min-w-0">
          {hasActive && <span className="w-1.5 h-1.5 rounded-full bg-[#F26522] shrink-0" />}
          <span className="truncate">{title}</span>
        </div>
        {open ? (
          <ChevronUp className="w-3.5 h-3.5 opacity-70 shrink-0" />
        ) : (
          <ChevronDown className="w-3.5 h-3.5 opacity-70 shrink-0" />
        )}
      </button>
      {open && <div className="mt-1 space-y-0.5 pl-1">{children}</div>}
    </div>
  );
}

function CleanNavItem({
  active,
  onClick,
  icon,
  label,
  badge,
  collapsed,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  badge?: string;
  collapsed?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      title={collapsed ? (badge ? `${label} (${badge})` : label) : undefined}
      className={`w-full flex items-center ${
        collapsed ? 'justify-center px-2' : 'justify-between px-3'
      } py-2.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
        active
          ? 'bg-orange-50 text-[#F26522] shadow-2xs ring-1 ring-orange-200/70'
          : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900'
      }`}
    >
      <div className={`flex items-center ${collapsed ? '' : 'gap-2.5 min-w-0'}`}>
        <span className="shrink-0">{icon}</span>
        {!collapsed && <span className="truncate">{label}</span>}
      </div>
      {!collapsed && badge && (
        <span
          className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md shrink-0 ${
            active ? 'bg-[#F26522] text-white' : 'bg-slate-100 text-slate-600'
          }`}
        >
          {badge}
        </span>
      )}
    </button>
  );
}

function SubMenuItem({
  active,
  onClick,
  label,
  badge,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  badge?: string;
}) {
  return (
    <button
      onClick={onClick}
      className={`w-full flex items-center justify-between px-3 py-2 text-xs transition relative cursor-pointer ${
        active
          ? 'text-[#F26522] font-semibold'
          : 'text-slate-600 hover:text-slate-900 font-medium'
      }`}
    >
      {active && <span className="w-1 h-4 rounded-r bg-[#F26522] absolute left-0" />}
      <span>{label}</span>
      {badge && (
        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-orange-50 text-[#F26522] border border-orange-200">
          {badge}
        </span>
      )}
    </button>
  );
}

function SidebarActionItem({
  icon,
  label,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition"
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

function SidebarSystemTrigger({
  icon,
  label,
  action,
  onResult,
}: {
  icon: React.ReactNode;
  label: string;
  action: string;
  onResult: (msg: string, type: 'ok' | 'err') => void;
}) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/system/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      onResult(data.message, data.ok ? 'ok' : 'err');
    } catch (err: any) {
      onResult(err.message, 'err');
    } finally {
      setBusy(false);
    }
  };
  return (
    <button
      onClick={run}
      disabled={busy}
      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition disabled:opacity-50"
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

/* ============================================================================
   1. SMARTHR-STYLE OVERVIEW DASHBOARD TAB
============================================================================ */
function SmartHROverviewTab({
  t,
  snapshot,
  onNavigate,
  onOpenAgent,
}: {
  t: typeof translations['en'];
  snapshot: SystemSnapshot | null;
  history: Array<{ time: string; cpu: number; ram: number; rx: number; tx: number }>;
  onNavigate: (tab: ActiveTab) => void;
  onOpenAgent: () => void;
  onToast: (m: string, t?: 'ok' | 'err') => void;
}) {
  if (!snapshot) {
    return (
      <div className="h-64 bg-white rounded-xl border border-slate-200 flex items-center justify-center text-slate-400 text-sm">
        {t.connecting}
      </div>
    );
  }

  const primaryDisk = snapshot.disks[0];
  const cpuLoad = snapshot.cpu.currentLoad;
  const ramPct = snapshot.memory.usagePercent;
  const diskPct = primaryDisk?.usePercent || 0;
  const batteryPct = snapshot.battery.percent || 100;

  const radius = 56;
  const circumference = 2 * Math.PI * radius;
  const seg1 = Math.max(8, Math.min(45, cpuLoad)) / 100;
  const seg2 = Math.max(10, Math.min(40, ramPct * 0.4)) / 100;
  const seg3 = Math.max(8, Math.min(25, diskPct * 0.3)) / 100;
  const seg4 = Math.max(5, 1 - (seg1 + seg2 + seg3));

  const nowFormatted = new Date(snapshot.timestamp).toLocaleString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  return (
    <div className="space-y-5">
      {/* ROW 1: 3-Column Layout matching SmartHR Employee Dashboard */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Card 1: Dark Header Profile Card */}
        <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden flex flex-col justify-between">
          <div>
            <div className="bg-[#1B2537] p-4 flex items-center justify-between text-white">
              <div className="flex items-center gap-3">
                <div className="relative">
                  <div className="w-12 h-12 rounded-full bg-gradient-to-tr from-[#F26522] to-amber-400 p-0.5">
                    <div className="w-full h-full rounded-full bg-[#1B2537] flex items-center justify-center text-white font-bold text-sm">
                      {snapshot.osType === 'darwin' ? 'Mac' : snapshot.osType === 'win32' ? 'Win' : 'VM'}
                    </div>
                  </div>
                  <span className="w-3 h-3 rounded-full bg-emerald-400 border-2 border-[#1B2537] absolute bottom-0 right-0" />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-white">{snapshot.hostname}</h3>
                  <p className="text-xs text-slate-300">
                    {snapshot.cpu.brand} • {snapshot.arch}
                  </p>
                </div>
              </div>
              <button
                onClick={() => onNavigate('social')}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
              >
                <Settings className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="p-5 space-y-3.5 text-xs">
              <div>
                <div className="text-slate-400">{t.processorGraphics}</div>
                <div className="font-semibold text-slate-800 mt-0.5">
                  {snapshot.cpu.brand} ({snapshot.cpu.cores} {t.cores}) •{' '}
                  {snapshot.gpu?.[0]?.model ||
                    (snapshot.osType === 'darwin' ? 'Apple GPU' : 'Virtual / Server GPU')}
                </div>
              </div>
              <div>
                <div className="text-slate-400">{t.connectedGmail}</div>
                <div className="font-semibold text-slate-800 mt-0.5 flex items-center gap-1.5">
                  <span>OAuth 2.0</span>
                  <button
                    onClick={() => onNavigate('social')}
                    className="text-[11px] text-[#F26522] underline cursor-pointer"
                  >
                    Sign In / Manage
                  </button>
                </div>
              </div>
              <div>
                <div className="text-slate-400">{t.operatingSystem}</div>
                <div className="font-semibold text-slate-800 mt-0.5">{snapshot.platform}</div>
              </div>
              <div>
                <div className="text-slate-400">{t.primaryVolume}</div>
                <div className="font-semibold text-slate-800 mt-0.5">
                  {primaryDisk
                    ? `${formatBytes(primaryDisk.used)} ${t.usedOf} ${formatBytes(primaryDisk.size)} (${formatBytes(primaryDisk.available)} ${t.free})`
                    : 'Macintosh HD'}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Card 2: Resource Allocation Donut Chart */}
        <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 shadow-2xs p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-sm text-slate-900">{t.resourceAllocation}</h3>
            <span className="px-2.5 py-1 rounded-md border border-slate-200 text-[11px] font-medium text-slate-600 flex items-center gap-1">
              <Calendar className="w-3 h-3 text-slate-400" />
              {t.live2s}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center my-4">
            <div className="space-y-2.5 text-xs">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[#1B4D3E]" />
                <span className="text-slate-500">
                  <strong className="text-slate-900">{snapshot.cpu.currentLoad}%</strong> {t.cpuTotalLoad}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[#10B981]" />
                <span className="text-slate-500">
                  <strong className="text-slate-900">{snapshot.cpu.loadUser}%</strong> {t.userProcesses}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[#F26522]" />
                <span className="text-slate-500">
                  <strong className="text-slate-900">{snapshot.memory.usagePercent}%</strong> {t.unifiedRam}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[#E11D48]" />
                <span className="text-slate-500">
                  <strong className="text-slate-900">{snapshot.cpu.loadSystem}%</strong> {t.kernelSystem}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[#FACC15]" />
                <span className="text-slate-500">
                  <strong className="text-slate-900">{diskPct}%</strong> {t.diskStorage}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-center">
              <div className="relative w-36 h-36 flex items-center justify-center">
                <svg className="w-36 h-36 -rotate-90" viewBox="0 0 140 140">
                  <circle cx="70" cy="70" r={radius} stroke="#F1F5F9" strokeWidth="18" fill="none" />
                  <circle
                    cx="70"
                    cy="70"
                    r={radius}
                    stroke="#155E63"
                    strokeWidth="18"
                    fill="none"
                    strokeDasharray={`${seg4 * circumference} ${circumference}`}
                    strokeDashoffset="0"
                  />
                  <circle
                    cx="70"
                    cy="70"
                    r={radius}
                    stroke="#10B981"
                    strokeWidth="18"
                    fill="none"
                    strokeDasharray={`${seg2 * circumference} ${circumference}`}
                    strokeDashoffset={`-${seg4 * circumference}`}
                  />
                  <circle
                    cx="70"
                    cy="70"
                    r={radius}
                    stroke="#FACC15"
                    strokeWidth="18"
                    fill="none"
                    strokeDasharray={`${seg3 * circumference} ${circumference}`}
                    strokeDashoffset={`-${(seg4 + seg2) * circumference}`}
                  />
                  <circle
                    cx="70"
                    cy="70"
                    r={radius}
                    stroke="#F26522"
                    strokeWidth="18"
                    fill="none"
                    strokeDasharray={`${seg1 * circumference} ${circumference}`}
                    strokeDashoffset={`-${(seg4 + seg2 + seg3) * circumference}`}
                  />
                </svg>
                <div className="absolute text-center">
                  <div className="text-lg font-extrabold text-slate-900">{snapshot.cpu.currentLoad}%</div>
                  <div className="text-[10px] text-slate-400 font-medium">{t.cpuLoad}</div>
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-600 pt-2 border-t border-slate-100">
            <span className="w-4 h-4 rounded bg-orange-500 text-white flex items-center justify-center text-[10px] font-bold">
              ✓
            </span>
            <span>
              {t.memoryHealthy} <strong>{formatBytes(snapshot.memory.available)}</strong> {t.availableForApps}
            </span>
          </div>
        </div>

        {/* Card 3: Quick Stats Grid */}
        <div className="lg:col-span-3 bg-white rounded-xl border border-slate-200 shadow-2xs p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-sm text-slate-900">{t.hardwareSummary}</h3>
            <span className="px-2 py-1 rounded-md border border-slate-200 text-[11px] font-medium text-slate-600">
              {snapshot.cpu.cores} {t.cores}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-y-4 gap-x-3 my-4">
            <div>
              <div className="text-[11px] text-slate-400">{t.totalRam}</div>
              <div className="text-base font-extrabold text-slate-900 mt-0.5">
                {formatBytes(snapshot.memory.total)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">{t.activeRam}</div>
              <div className="text-base font-extrabold text-slate-900 mt-0.5">
                {formatBytes(snapshot.memory.used)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">{t.batteryLevel}</div>
              <div className="text-base font-extrabold text-slate-900 mt-0.5">{batteryPct}%</div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">{t.powerSource}</div>
              <div className="text-base font-extrabold text-slate-900 mt-0.5">
                {snapshot.battery.acConnected ? 'AC' : 'Batt'}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">{t.freeDisk}</div>
              <div className="text-base font-extrabold text-slate-900 mt-0.5">
                {primaryDisk ? formatBytes(primaryDisk.available) : '--'}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">{t.swapUsed}</div>
              <div className="text-base font-extrabold text-slate-900 mt-0.5">
                {formatBytes(snapshot.memory.swapUsed)}
              </div>
            </div>
          </div>

          <button
            onClick={onOpenAgent}
            className="w-full py-2.5 rounded-lg bg-[#1B2537] hover:bg-slate-800 text-white text-xs font-semibold transition cursor-pointer"
          >
            {t.runAiDiagnostics}
          </button>
        </div>
      </div>

      {/* ROW 2: Orange-Border Uptime/Battery Gauge Card + 4 KPI Metric Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-4 bg-[#FFFBF9] rounded-xl border-2 border-orange-200 p-5 flex flex-col items-center justify-between text-center">
          <div>
            <div className="text-xs font-medium text-slate-500">{t.systemUptimePower}</div>
            <div className="text-base font-extrabold text-slate-900 mt-1">{nowFormatted}</div>
          </div>

          <div className="my-4 relative w-32 h-32 flex items-center justify-center">
            <svg className="w-32 h-32 -rotate-90" viewBox="0 0 120 120">
              <circle cx="60" cy="60" r="48" stroke="#E2E8F0" strokeWidth="8" fill="none" />
              <circle
                cx="60"
                cy="60"
                r="48"
                stroke="#10B981"
                strokeWidth="8"
                strokeLinecap="round"
                fill="none"
                strokeDasharray={`${(batteryPct / 100) * (2 * Math.PI * 48)} ${2 * Math.PI * 48}`}
              />
            </svg>
            <div className="absolute text-center">
              <div className="text-[10px] text-slate-400">{t.totalUptime}</div>
              <div className="text-sm font-extrabold text-slate-900 mt-0.5">
                {formatUptime(snapshot.uptime)}
              </div>
            </div>
          </div>

          <div className="w-full space-y-2">
            <div className="inline-block px-3 py-1 rounded-md bg-slate-900 text-white text-[11px] font-semibold">
              {t.battery} {batteryPct}% • {snapshot.battery.isCharging ? t.charging : snapshot.battery.acConnected ? t.acConnected : t.onBattery}
            </div>
            <div>
              <button
                onClick={() => onNavigate('apps')}
                className="w-full py-2 rounded-lg bg-[#F26522] hover:bg-orange-600 text-white text-xs font-semibold transition"
              >
                {t.manageActiveProcs}
              </button>
            </div>
          </div>
        </div>

        <div className="lg:col-span-8 flex flex-col justify-between space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <KpiCard
              icon={<Cpu className="w-4 h-4 text-white" />}
              iconBg="bg-[#F26522]"
              value={`${snapshot.cpu.currentLoad}`}
              total="100%"
              label={t.processorLoadNow}
              trend={`${snapshot.cpu.cores} ${t.activeLogicalCores}`}
              trendUp={snapshot.cpu.currentLoad < 75}
              onClick={() => onNavigate('apps')}
            />
            <KpiCard
              icon={<Clock className="w-4 h-4 text-white" />}
              iconBg="bg-[#1B2537]"
              value={(snapshot.memory.used / 1024 ** 3).toFixed(1)}
              total={`${(snapshot.memory.total / 1024 ** 3).toFixed(0)} GB`}
              label={t.unifiedMemoryUsed}
              trend={`${snapshot.memory.usagePercent}% ${t.activeUtilization}`}
              trendUp={snapshot.memory.usagePercent < 85}
              onClick={() => onNavigate('apps')}
            />
            <KpiCard
              icon={<HardDrive className="w-4 h-4 text-white" />}
              iconBg="bg-blue-600"
              value={primaryDisk ? (primaryDisk.used / 1024 ** 3).toFixed(0) : '0'}
              total={primaryDisk ? `${(primaryDisk.size / 1024 ** 3).toFixed(0)} GB` : '0 GB'}
              label={t.primaryStorage}
              trend={`${primaryDisk ? formatBytes(primaryDisk.available) : '0 B'} ${t.available}`}
              trendUp={true}
              onClick={() => onNavigate('files')}
            />
            <KpiCard
              icon={<Wifi className="w-4 h-4 text-white" />}
              iconBg="bg-pink-600"
              value={formatBytes(snapshot.networkTraffic.rxSec)}
              total="/sec"
              label={`${t.networkLabel} (${snapshot.networkTraffic.iface})`}
              trend={`↑ ${formatBytes(snapshot.networkTraffic.txSec)}/s ${t.upload}`}
              trendUp={true}
              onClick={() => onNavigate('network')}
            />
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-2xs p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">{t.coreActivityTitle}</h3>
                <p className="text-xs text-slate-400">
                  {t.userLabel}: {snapshot.cpu.loadUser}% • {t.kernelLabel}: {snapshot.cpu.loadSystem}% • {t.updatedEvery2s}
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => onNavigate('files')}
                  className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition"
                >
                  {t.browseFiles}
                </button>
                <button
                  onClick={() => onNavigate('social')}
                  className="px-3 py-1.5 rounded-lg bg-orange-50 hover:bg-orange-100 text-[#F26522] text-xs font-semibold transition"
                >
                  {t.openGmailFb}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-2.5">
              {snapshot.cpu.coreLoads.map((load, idx) => (
                <div key={idx} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80">
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-slate-500 font-medium">{t.core} #{idx + 1}</span>
                    <span className="font-bold text-slate-800">{load}%</span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-slate-200 overflow-hidden">
                    <div
                      className={`h-full transition-all duration-300 ${
                        load > 75 ? 'bg-rose-500' : load > 45 ? 'bg-[#F26522]' : 'bg-emerald-500'
                      }`}
                      style={{ width: `${Math.min(100, load)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function KpiCard({
  icon,
  iconBg,
  value,
  total,
  label,
  trend,
  trendUp,
  onClick,
}: {
  icon: React.ReactNode;
  iconBg: string;
  value: string;
  total: string;
  label: string;
  trend: string;
  trendUp: boolean;
  onClick?: () => void;
}) {
  return (
    <div
      onClick={onClick}
      className="bg-white rounded-xl border border-slate-200 shadow-2xs p-4 flex flex-col justify-between hover:border-orange-300 transition cursor-pointer"
    >
      <div>
        <div className={`w-8 h-8 rounded-lg ${iconBg} flex items-center justify-center shadow-2xs`}>
          {icon}
        </div>
        <div className="mt-3 flex items-baseline gap-1">
          <span className="text-xl font-extrabold text-slate-900">{value}</span>
          <span className="text-xs font-semibold text-slate-400">/ {total}</span>
        </div>
        <div className="text-xs text-slate-500 font-medium mt-0.5">{label}</div>
      </div>

      <div className="mt-4 pt-3 border-t border-slate-100 flex items-center gap-1.5 text-[11px]">
        <span
          className={`w-4 h-4 rounded-full flex items-center justify-center ${
            trendUp ? 'bg-emerald-100 text-emerald-600' : 'bg-rose-100 text-rose-600'
          }`}
        >
          {trendUp ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
        </span>
        <span className="text-slate-500 font-medium truncate">{trend}</span>
      </div>
    </div>
  );
}

/* ============================================================================
   2. APPS & PROCESSES TAB
============================================================================ */
function AppsAndProcessesTab({
  t,
  lang,
  onToast,
}: {
  t: typeof translations['en'];
  lang: Lang;
  onToast: (m: string, t?: 'ok' | 'err') => void;
}) {
  const isVi = lang === 'vi';
  const [processes, setProcesses] = useState<any[]>([]);
  const [procStats, setProcStats] = useState({ all: 0, running: 0, sleeping: 0 });
  const [apps, setApps] = useState<Array<{ name: string; path: string; isSystem: boolean }>>([]);
  const [search, setSearch] = useState('');
  const [subTab, setSubTab] = useState<'processes' | 'installed'>('processes');
  const [loading, setLoading] = useState(false);

  // Uninstall Modal State
  const [uninstallTarget, setUninstallTarget] = useState<{ name: string; path: string; isSystem: boolean } | null>(null);
  const [cleanLeftovers, setCleanLeftovers] = useState(true);
  const [uninstalling, setUninstalling] = useState(false);

  const loadProcesses = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/processes?limit=60');
      const data = await res.json();
      setProcesses(data.list || []);
      setProcStats({ all: data.all || 0, running: data.running || 0, sleeping: data.sleeping || 0 });
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  const loadApps = async () => {
    try {
      const res = await fetch('/api/apps');
      const data = await res.json();
      setApps(data.apps || []);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadProcesses();
    loadApps();
    const timer = setInterval(loadProcesses, 4000);
    return () => clearInterval(timer);
  }, []);

  const handleKill = async (pid: number, name: string) => {
    const res = await fetch('/api/processes/kill', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pid, force: false }),
    });
    const data = await res.json();
    onToast(data.message || `Terminated ${name}`, data.ok ? 'ok' : 'err');
    loadProcesses();
  };

  const handleLaunchApp = async (appNameOrPath: string) => {
    const res = await fetch('/api/apps/launch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appNameOrPath }),
    });
    const data = await res.json();
    onToast(data.message, data.ok ? 'ok' : 'err');
  };

  const handleQuitApp = async (appName: string) => {
    const res = await fetch('/api/apps/quit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appName }),
    });
    const data = await res.json();
    onToast(data.message, data.ok ? 'ok' : 'err');
  };

  const handleConfirmUninstall = async () => {
    if (!uninstallTarget) return;
    setUninstalling(true);
    try {
      const res = await fetch('/api/apps/uninstall', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          appPath: uninstallTarget.path,
          appName: uninstallTarget.name,
          cleanLeftovers,
        }),
      });
      const data = await res.json();
      onToast(data.message, data.ok ? 'ok' : 'err');
      if (data.ok) {
        setUninstallTarget(null);
        loadApps();
      }
    } catch (err: any) {
      onToast(err.message, 'err');
    } finally {
      setUninstalling(false);
    }
  };

  const filteredProcs = processes.filter(
    (p) => p.name.toLowerCase().includes(search.toLowerCase()) || String(p.pid).includes(search)
  );
  const filteredApps = apps.filter((a) => a.name.toLowerCase().includes(search.toLowerCase()));

  return (
    <div className="space-y-4">
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setSubTab('processes')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition ${
              subTab === 'processes'
                ? 'bg-[#F26522] text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            {t.activeProcessesTab} ({procStats.all})
          </button>
          <button
            onClick={() => setSubTab('installed')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition ${
              subTab === 'installed'
                ? 'bg-[#F26522] text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            {t.installedAppsTab} ({apps.length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.filterAppsPlaceholder}
              className="pl-8 pr-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-[#F26522]"
            />
          </div>
          <button
            onClick={loadProcesses}
            className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {subTab === 'processes' ? (
        <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 bg-slate-50">
                <th className="py-3 px-4 font-semibold">{t.pid}</th>
                <th className="py-3 px-4 font-semibold">{t.processName}</th>
                <th className="py-3 px-4 font-semibold">{t.user}</th>
                <th className="py-3 px-4 font-semibold">CPU %</th>
                <th className="py-3 px-4 font-semibold">RAM %</th>
                <th className="py-3 px-4 font-semibold text-right">{t.action}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredProcs.map((p) => (
                <tr key={p.pid} className="hover:bg-slate-50/80 transition">
                  <td className="py-2.5 px-4 font-mono text-slate-500">{p.pid}</td>
                  <td className="py-2.5 px-4">
                    <div className="flex items-center gap-3">
                      <AppProcessIcon name={p.name} appPath={p.appPath} size="sm" />
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 truncate max-w-xs">{p.name}</div>
                        <div className="text-[11px] text-slate-400 truncate max-w-xs font-mono">
                          {p.appPath ? p.appPath.replace('/Applications/', '') : p.command || p.state}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="py-2.5 px-4 text-slate-500">{p.user}</td>
                  <td className="py-2.5 px-4">
                    <div className="flex items-center gap-2">
                      <div className="w-14 h-1.5 rounded-full bg-slate-100 overflow-hidden hidden sm:block">
                        <div
                          className={`h-full ${
                            p.cpu > 50 ? 'bg-rose-500' : p.cpu > 15 ? 'bg-[#F26522]' : 'bg-emerald-500'
                          }`}
                          style={{ width: `${Math.min(100, p.cpu)}%` }}
                        />
                      </div>
                      <span
                        className={`font-bold ${
                          p.cpu > 50 ? 'text-rose-600' : p.cpu > 15 ? 'text-[#F26522]' : 'text-emerald-600'
                        }`}
                      >
                        {p.cpu}%
                      </span>
                    </div>
                  </td>
                  <td className="py-2.5 px-4 font-medium text-slate-700">{p.mem}%</td>
                  <td className="py-2.5 px-4 text-right">
                    <button
                      onClick={() => handleKill(p.pid, p.name)}
                      className="px-2.5 py-1 rounded-md bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 text-[11px] font-semibold transition cursor-pointer"
                    >
                      {t.endTask}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {filteredApps.map((app) => (
            <div
              key={app.path}
              className="p-4 rounded-xl bg-white border border-slate-200 shadow-2xs flex items-center justify-between hover:border-orange-300 transition"
            >
              <div className="flex items-center gap-3 min-w-0 pr-2">
                <AppProcessIcon name={app.name} appPath={app.path} size="md" />
                <div className="truncate">
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-sm text-slate-900 truncate">{app.name}</span>
                    {app.isSystem && (
                      <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 shrink-0">
                        OS
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-400 truncate">{app.path}</div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={() => handleLaunchApp(app.path)}
                  className="p-2 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-600 border border-emerald-200 transition cursor-pointer"
                  title={t.launchApp}
                >
                  <Play className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => handleQuitApp(app.name)}
                  className="p-2 rounded-lg bg-slate-100 hover:bg-amber-50 text-slate-600 hover:text-amber-600 border border-slate-200 transition cursor-pointer"
                  title={t.quitApp}
                >
                  <Square className="w-3.5 h-3.5" />
                </button>
                {!app.isSystem && !app.path.startsWith('/System/') && (
                  <button
                    onClick={() => setUninstallTarget(app)}
                    className="p-2 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 transition cursor-pointer"
                    title={isVi ? 'Gỡ cài đặt / Xóa ứng dụng' : 'Uninstall / Remove Application'}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Uninstall Confirmation & Leftover Cache Cleaner Modal */}
      {uninstallTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full overflow-hidden">
            <div className="bg-[#1B2537] text-white p-4 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-rose-500/20 text-rose-400">
                  <Trash2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold">
                    {isVi ? 'Gỡ Cài Đặt / Xóa Ứng Dụng' : 'Uninstall Application'}
                  </h3>
                  <p className="text-[11px] text-slate-300 truncate max-w-[260px]">
                    {uninstallTarget.path}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setUninstallTarget(null)}
                className="text-slate-300 hover:text-white p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="flex items-center gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
                <AppProcessIcon name={uninstallTarget.name} appPath={uninstallTarget.path} size="md" />
                <div className="min-w-0">
                  <div className="text-sm font-bold text-slate-900 truncate">{uninstallTarget.name}</div>
                  <div className="text-[11px] text-slate-500 truncate">{uninstallTarget.path}</div>
                </div>
              </div>

              <p className="text-slate-600 leading-relaxed">
                {isVi
                  ? `Ứng dụng "${uninstallTarget.name}" sẽ được đóng lại và chuyển vào Thùng rác (Trash) của hệ thống để bạn có thể khôi phục nếu cần.`
                  : `"${uninstallTarget.name}" will be closed and moved to your system Trash so you can restore it if needed.`}
              </p>

              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-orange-50/60 border border-orange-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cleanLeftovers}
                  onChange={(e) => setCleanLeftovers(e.target.checked)}
                  className="mt-0.5 rounded text-[#F26522]"
                />
                <div>
                  <div className="font-bold text-slate-800">
                    {isVi
                      ? 'Dọn sạch cả dữ liệu thừa & bộ nhớ đệm (~/Library)'
                      : 'Also clean leftover caches & support files (~/Library)'}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    ~/Library/Application Support/{uninstallTarget.name}, ~/Library/Caches/{uninstallTarget.name}
                  </div>
                </div>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setUninstallTarget(null)}
                  disabled={uninstalling}
                  className="px-4 py-2 rounded-lg bg-slate-100 text-slate-600 font-semibold cursor-pointer"
                >
                  {isVi ? 'Hủy' : 'Cancel'}
                </button>
                <button
                  type="button"
                  onClick={handleConfirmUninstall}
                  disabled={uninstalling}
                  className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>
                    {uninstalling
                      ? isVi
                        ? 'Đang gỡ...'
                        : 'Uninstalling...'
                      : isVi
                      ? 'Xác nhận Gỡ Ứng Dụng'
                      : 'Confirm Uninstall'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function AppProcessIcon({
  name,
  appPath,
  size = 'sm',
}: {
  name: string;
  appPath?: string;
  size?: 'sm' | 'md';
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const lower = (name || '').toLowerCase();

  // Build native icon URL if it's an app or matched to an appPath
  const iconUrl =
    !imgFailed && (appPath || !lower.endsWith('d'))
      ? `/api/apps/icon?${appPath ? `path=${encodeURIComponent(appPath)}` : `name=${encodeURIComponent(name)}`}`
      : null;

  const dims = size === 'md' ? 'w-10 h-10 rounded-xl' : 'w-8 h-8 rounded-lg';

  if (iconUrl) {
    return (
      <img
        src={iconUrl}
        alt={name}
        onError={() => setImgFailed(true)}
        className={`${dims} object-contain shrink-0 bg-slate-50 border border-slate-200/80 p-0.5 shadow-2xs`}
        loading="lazy"
      />
    );
  }

  // Smart category fallback badge for background daemons, CLI tools, and system processes
  let bg = 'bg-slate-100 text-slate-600 border-slate-200';
  let letIconComponent = Cpu;

  if (lower.includes('chrome') || lower.includes('safari') || lower.includes('firefox') || lower.includes('arc') || lower.includes('webkit')) {
    bg = 'bg-blue-50 text-blue-600 border-blue-200';
    letIconComponent = Globe;
  } else if (lower.includes('node') || lower.includes('tsx') || lower.includes('vite') || lower.includes('python') || lower.includes('git') || lower.includes('terminal') || lower.includes('zsh') || lower.includes('bash')) {
    bg = 'bg-emerald-50 text-emerald-600 border-emerald-200';
    letIconComponent = Terminal;
  } else if (lower.includes('windowserver') || lower.includes('kernel') || lower.includes('launchd') || lower.includes('sys') || lower.includes('core')) {
    bg = 'bg-orange-50 text-[#F26522] border-orange-200';
    letIconComponent = Activity;
  } else if (lower.includes('mail') || lower.includes('message') || lower.includes('slack') || lower.includes('discord')) {
    bg = 'bg-rose-50 text-rose-600 border-rose-200';
    letIconComponent = Mail;
  } else if (lower.includes('finder') || lower.includes('file') || lower.includes('mds') || lower.includes('spotlight')) {
    bg = 'bg-amber-50 text-amber-600 border-amber-200';
    letIconComponent = FolderOpen;
  } else {
    bg = 'bg-indigo-50 text-indigo-600 border-indigo-200';
    letIconComponent = AppWindow;
  }

  const IconComp = letIconComponent;
  return (
    <div className={`${dims} ${bg} border flex items-center justify-center shrink-0 shadow-2xs`}>
      <IconComp className={size === 'md' ? 'w-5 h-5' : 'w-4 h-4'} />
    </div>
  );
}

/* ============================================================================
   3. FILE & FOLDER EXPLORER TAB
============================================================================ */
function FileExplorerTab({
  t,
  onToast,
}: {
  t: typeof translations['en'];
  onToast: (m: string, t?: 'ok' | 'err') => void;
}) {
  const [currentPath, setCurrentPath] = useState<string>('');
  const [parentPath, setParentPath] = useState<string>('');
  const [entries, setEntries] = useState<any[]>([]);
  const [bookmarks, setBookmarks] = useState<Array<{ label: string; path: string }>>([]);
  const [showHidden, setShowHidden] = useState(false);
  const [preview, setPreview] = useState<{
    path: string;
    name: string;
    size: number;
    content: string;
    isBinary: boolean;
  } | null>(null);
  const [editContent, setEditContent] = useState('');
  const [newFolderName, setNewFolderName] = useState('');

  const loadDir = async (targetPath?: string, hidden = showHidden) => {
    try {
      const q = new URLSearchParams();
      if (targetPath) q.set('path', targetPath);
      if (hidden) q.set('hidden', 'true');
      const res = await fetch(`/api/files/list?${q.toString()}`);
      const data = await res.json();
      if (data.error) {
        onToast(data.error, 'err');
        return;
      }
      setCurrentPath(data.currentPath);
      setParentPath(data.parentPath);
      setEntries(data.entries || []);
    } catch (err: any) {
      onToast(err.message, 'err');
    }
  };

  useEffect(() => {
    fetch('/api/files/bookmarks')
      .then((r) => r.json())
      .then((d) => setBookmarks(d.bookmarks || []))
      .catch(() => {});
    loadDir();
  }, []);

  const openEntry = async (entry: any) => {
    if (entry.isDirectory) {
      setPreview(null);
      loadDir(entry.path);
    } else {
      const res = await fetch(`/api/files/preview?path=${encodeURIComponent(entry.path)}`);
      const data = await res.json();
      if (data.error) {
        onToast(data.error, 'err');
        return;
      }
      setPreview(data);
      setEditContent(data.content);
    }
  };

  const handleSaveFile = async () => {
    if (!preview) return;
    const res = await fetch('/api/files/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: preview.path, content: editContent }),
    });
    const data = await res.json();
    if (data.ok) {
      onToast(`Saved ${preview.name}`);
      loadDir(currentPath);
    } else {
      onToast(data.error || 'Failed to save', 'err');
    }
  };

  const handleCreateFolder = async () => {
    if (!newFolderName.trim()) return;
    const full = `${currentPath}/${newFolderName.trim()}`;
    const res = await fetch('/api/files/mkdir', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: full }),
    });
    const data = await res.json();
    if (data.ok) {
      onToast(`Created folder ${newFolderName}`);
      setNewFolderName('');
      loadDir(currentPath);
    } else {
      onToast(data.error || 'Failed to create folder', 'err');
    }
  };

  const handleTrash = async (targetPath: string) => {
    const res = await fetch('/api/files/trash', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: targetPath }),
    });
    const data = await res.json();
    if (data.ok) {
      onToast(data.message);
      if (preview?.path === targetPath) setPreview(null);
      loadDir(currentPath);
    } else {
      onToast(data.error || 'Failed to move to Trash', 'err');
    }
  };

  const handleReveal = async (targetPath: string) => {
    const res = await fetch('/api/files/reveal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: targetPath }),
    });
    const data = await res.json();
    onToast(data.message || 'Revealed in Finder');
  };

  return (
    <div className="space-y-4">
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 overflow-x-auto">
          <button
            onClick={() => loadDir(parentPath)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 shrink-0"
          >
            <ArrowUp className="w-3.5 h-3.5" />
            <span>{t.upBtn}</span>
          </button>
          {bookmarks.map((b) => (
            <button
              key={b.path}
              onClick={() => loadDir(b.path)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition shrink-0 ${
                currentPath === b.path
                  ? 'bg-[#F26522] text-white'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
              }`}
            >
              {b.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            placeholder={t.newFolderPlaceholder}
            className="px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-[#F26522]"
          />
          <button
            onClick={handleCreateFolder}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F26522] hover:bg-orange-600 text-white text-xs font-semibold transition"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            <span>{t.newFolderBtn}</span>
          </button>
          <button
            onClick={() => {
              const next = !showHidden;
              setShowHidden(next);
              loadDir(currentPath, next);
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
              showHidden
                ? 'bg-orange-50 text-[#F26522] border-orange-200'
                : 'bg-slate-50 text-slate-600 border-slate-200'
            }`}
          >
            {showHidden ? t.hiddenOn : t.hiddenOff}
          </button>
        </div>
      </div>

      <div className="text-xs font-mono text-slate-500 px-1">
        {t.currentPathLabel} {currentPath}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div
          className={`${
            preview ? 'lg:col-span-7' : 'lg:col-span-12'
          } bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden`}
        >
          <div className="max-h-[540px] overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 bg-slate-50 sticky top-0">
                  <th className="py-3 px-4 font-semibold">{t.nameCol}</th>
                  <th className="py-3 px-4 font-semibold">{t.sizeCol}</th>
                  <th className="py-3 px-4 font-semibold">{t.modifiedCol}</th>
                  <th className="py-3 px-4 font-semibold text-right">{t.actionsCol}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {entries.map((e) => (
                  <tr key={e.path} className="hover:bg-slate-50 transition">
                    <td className="py-2.5 px-4">
                      <button
                        onClick={() => openEntry(e)}
                        className="flex items-center gap-2 font-semibold text-slate-800 hover:text-[#F26522] text-left"
                      >
                        <span>{e.isDirectory ? '📁' : '📄'}</span>
                        <span className="truncate max-w-xs">{e.name}</span>
                      </button>
                    </td>
                    <td className="py-2.5 px-4 text-slate-500">
                      {e.isDirectory ? '--' : formatBytes(e.size)}
                    </td>
                    <td className="py-2.5 px-4 text-slate-400">
                      {e.modifiedAt ? new Date(e.modifiedAt).toLocaleDateString() : '--'}
                    </td>
                    <td className="py-2.5 px-4 text-right space-x-1">
                      <button
                        onClick={() => handleReveal(e.path)}
                        className="p-1.5 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-600"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => handleTrash(e.path)}
                        className="p-1.5 rounded-md bg-rose-50 hover:bg-rose-100 text-rose-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {preview && (
          <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 shadow-2xs p-4 flex flex-col h-[540px]">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="truncate">
                <h3 className="text-sm font-bold text-slate-900 truncate">{preview.name}</h3>
                <p className="text-[11px] text-slate-400">{formatBytes(preview.size)}</p>
              </div>
              <div className="flex items-center gap-2">
                {!preview.isBinary && (
                  <button
                    onClick={handleSaveFile}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{t.saveBtn}</span>
                  </button>
                )}
                <button
                  onClick={() => setPreview(null)}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200 text-xs font-semibold"
                >
                  {t.closeBtn}
                </button>
              </div>
            </div>

            <textarea
              value={editContent}
              onChange={(e) => setEditContent(e.target.value)}
              readOnly={preview.isBinary}
              className="flex-1 mt-3 w-full rounded-lg bg-slate-50 border border-slate-200 p-3 font-mono text-xs text-slate-800 focus:outline-none focus:border-[#F26522] resize-none"
            />
          </div>
        )}
      </div>
    </div>
  );
}

/* ============================================================================
   4. WI-FI & NETWORK TAB
============================================================================ */
function WifiAndNetworkTab({
  t,
  lang,
  snapshot,
  onToast,
}: {
  t: typeof translations['en'];
  lang: Lang;
  snapshot: SystemSnapshot | null;
  onToast: (m: string, t?: 'ok' | 'err') => void;
}) {
  const isVi = lang === 'vi';
  const [overview, setOverview] = useState<any>(null);
  const [scannedNetworks, setScannedNetworks] = useState<any[]>([]);
  const [savedNetworks, setSavedNetworks] = useState<string[]>([]);
  const [redactedByMacOS, setRedactedByMacOS] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [connectingSsid, setConnectingSsid] = useState<string | null>(null);
  const [pingHost, setPingHost] = useState('1.1.1.1');
  const [pingResult, setPingResult] = useState<string>('');
  const [pinging, setPinging] = useState(false);

  const loadNetwork = async () => {
    const res = await fetch('/api/network/overview');
    const data = await res.json();
    setOverview(data);
    if (data.savedWifiNetworks) setSavedNetworks(data.savedWifiNetworks);
    if (data.wifi?.redacted) setRedactedByMacOS(true);
  };

  useEffect(() => {
    loadNetwork();
  }, []);

  const handleScanWifi = async () => {
    setScanning(true);
    try {
      const res = await fetch('/api/network/wifi-scan');
      const data = await res.json();
      setScannedNetworks(data.networks || []);
      if (data.savedNetworks) setSavedNetworks(data.savedNetworks);
      setRedactedByMacOS(Boolean(data.redactedByMacOS));
      onToast(
        isVi
          ? `Tìm thấy ${(data.networks || []).length} tín hiệu Wi-Fi xung quanh`
          : `Found ${(data.networks || []).length} nearby Wi-Fi signals`
      );
    } finally {
      setScanning(false);
    }
  };

  const handleOpenLocationSettings = async () => {
    const res = await fetch('/api/network/wifi-location-settings', { method: 'POST' });
    const data = await res.json();
    onToast(
      isVi
        ? 'Đã mở Cài đặt Định vị (Location Services). Hãy bật SmartMac rồi bấm Quét lại!'
        : data.message,
      data.ok ? 'ok' : 'err'
    );
  };

  const handleConnectWifi = async (ssid: string) => {
    setConnectingSsid(ssid);
    try {
      const res = await fetch('/api/network/wifi-connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ssid }),
      });
      const data = await res.json();
      onToast(data.message, data.ok ? 'ok' : 'err');
      if (data.ok) setTimeout(loadNetwork, 2000);
    } finally {
      setConnectingSsid(null);
    }
  };

  const handleToggleWifi = async (enabled: boolean) => {
    const res = await fetch('/api/network/wifi-toggle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled }),
    });
    const data = await res.json();
    onToast(data.message, data.ok ? 'ok' : 'err');
    setTimeout(loadNetwork, 1500);
  };

  const handlePing = async () => {
    setPinging(true);
    try {
      const res = await fetch('/api/network/ping', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ host: pingHost, count: 3 }),
      });
      const data = await res.json();
      setPingResult(data.output || '');
    } finally {
      setPinging(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-bold text-slate-900">{t.wifiHeaderTitle}</h3>
          <p className="text-xs text-slate-400">{t.wifiHeaderSub}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleScanWifi}
            disabled={scanning}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#F26522] hover:bg-orange-600 text-white text-xs font-semibold transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
            <span>{t.scanNearbyWifi}</span>
          </button>
          {overview && (
            <button
              onClick={() => handleToggleWifi(!overview.wifi.enabled)}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold border transition ${
                overview.wifi.enabled
                  ? 'bg-rose-50 text-rose-600 border-rose-200 hover:bg-rose-100'
                  : 'bg-emerald-50 text-emerald-600 border-emerald-200 hover:bg-emerald-100'
              }`}
            >
              {overview.wifi.enabled ? t.turnWifiOff : t.turnWifiOn}
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="p-5 rounded-xl bg-white border border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-400 font-medium">{t.currentWifiNetwork}</span>
            <Wifi className="w-5 h-5 text-[#F26522]" />
          </div>
          <div className="text-xl font-extrabold text-slate-900 mt-2">
            {overview?.wifi?.ssid || t.connecting}
          </div>
          <div className="mt-3 space-y-1 text-xs text-slate-500">
            <div>{t.interfaceLabel}: <strong className="text-slate-800 font-mono">{overview?.wifi?.interfaceName || 'en0'}</strong></div>
            <div>{t.securityLabel}: <strong className="text-slate-800">{overview?.wifi?.security || 'WPA2/WPA3'}</strong></div>
          </div>
        </div>

        <div className="p-5 rounded-xl bg-white border border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-400 font-medium">{t.defaultGatewayDns}</span>
            <Globe className="w-5 h-5 text-emerald-600" />
          </div>
          <div className="text-xl font-extrabold text-slate-900 mt-2 font-mono">
            {overview?.defaultGateway || 'N/A'}
          </div>
          <div className="mt-3 space-y-1 text-xs text-slate-500">
            <div className="truncate">
              DNS: <strong className="text-slate-800 font-mono">{(overview?.dnsServers || []).join(', ') || 'Auto'}</strong>
            </div>
          </div>
        </div>

        <div className="p-5 rounded-xl bg-white border border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-400 font-medium">{t.liveThroughput}</span>
            <Activity className="w-5 h-5 text-blue-600" />
          </div>
          <div className="text-xl font-extrabold text-emerald-600 mt-2">
            ↓ {formatBytes(snapshot?.networkTraffic.rxSec || 0)}/s
          </div>
          <div className="mt-1 text-sm font-bold text-[#F26522]">
            ↑ {formatBytes(snapshot?.networkTraffic.txSec || 0)}/s
          </div>
        </div>
      </div>

      {/* macOS Location Services Notice if macOS is redacting Wi-Fi SSIDs */}
      {redactedByMacOS && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="space-y-0.5">
            <div className="font-bold text-amber-900">
              {isVi
                ? 'macOS đang ẩn tên Wi-Fi xung quanh (<redacted>) để bảo vệ vị trí'
                : 'macOS is hiding nearby Wi-Fi names (<redacted>) until Location Services is enabled'}
            </div>
            <div className="text-amber-700">
              {isVi
                ? 'Bật quyền Định vị (Location Services) cho ứng dụng SmartMac để hiển thị 100% tên Wi-Fi thật xung quanh.'
                : 'Enable Location Services for SmartMac in macOS Privacy & Security to reveal real Wi-Fi SSIDs.'}
            </div>
          </div>
          <button
            onClick={handleOpenLocationSettings}
            className="px-3.5 py-2 rounded-lg bg-[#F26522] hover:bg-orange-600 text-white font-bold text-xs shrink-0 cursor-pointer"
          >
            {isVi ? 'Mở Cài đặt Định vị (Location) ↗' : 'Open Location Settings ↗'}
          </button>
        </div>
      )}

      {/* Nearby Scanned Wi-Fi Networks */}
      {scannedNetworks.length > 0 && (
        <div className="p-5 rounded-xl bg-white border border-slate-200 shadow-2xs">
          <h3 className="text-sm font-bold text-slate-900 mb-3">
            {t.nearbyWifiNetworks} ({scannedNetworks.length})
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {scannedNetworks.map((n, idx) => (
              <div key={idx} className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex justify-between items-center text-xs gap-2">
                <div className="min-w-0">
                  <div className="font-bold text-slate-900 truncate">{n.ssid}</div>
                  <div className="text-slate-500">Ch {n.channel || '?'} • {n.security || 'WPA2'}</div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="px-2 py-1 rounded bg-orange-50 text-[#F26522] font-mono font-semibold">
                    {n.signalLevel} dBm
                  </span>
                  {!n.isRedacted && (
                    <button
                      onClick={() => handleConnectWifi(n.ssid)}
                      disabled={connectingSsid === n.ssid}
                      className="px-2 py-1 rounded bg-[#1B2537] hover:bg-slate-800 text-white font-semibold text-[11px] cursor-pointer"
                    >
                      {connectingSsid === n.ssid ? '...' : isVi ? 'Kết nối' : 'Connect'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Saved / Known Wi-Fi Networks (Real SSIDs from macOS Preferred List) */}
      {savedNetworks.length > 0 && (
        <div className="p-5 rounded-xl bg-white border border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {isVi ? `Mạng Wi-Fi Đã Lưu Trên Máy (${savedNetworks.length})` : `Saved / Known Wi-Fi Networks (${savedNetworks.length})`}
              </h3>
              <p className="text-[11px] text-slate-400">
                {isVi ? 'Nhấn "Kết nối" để chuyển nhanh sang mạng Wi-Fi đã lưu' : 'Click "Connect" to switch directly to a known Wi-Fi network'}
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {savedNetworks.slice(0, 16).map((ssid) => (
              <div
                key={ssid}
                className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Wifi className="w-3.5 h-3.5 text-[#F26522] shrink-0" />
                  <span className="font-semibold text-slate-800 truncate" title={ssid}>
                    {ssid}
                  </span>
                </div>
                <button
                  onClick={() => handleConnectWifi(ssid)}
                  disabled={connectingSsid === ssid}
                  className="px-2.5 py-1 rounded bg-white hover:bg-[#F26522] hover:text-white text-slate-700 border border-slate-200 font-semibold text-[11px] shrink-0 transition cursor-pointer"
                >
                  {connectingSsid === ssid ? '...' : isVi ? 'Kết nối' : 'Connect'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="p-5 rounded-xl bg-white border border-slate-200 shadow-2xs">
          <h3 className="text-sm font-bold text-slate-900 mb-3">{t.activeNetInterfaces}</h3>
          <div className="space-y-2.5 max-h-64 overflow-y-auto">
            {(overview?.interfaces || []).map((iface: any) => (
              <div key={iface.iface} className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs flex justify-between">
                <div>
                  <div className="font-bold text-slate-900">{iface.iface} ({iface.type || 'net'})</div>
                  <div className="text-slate-600 font-mono mt-0.5">IPv4: {iface.ip4 || 'None'}</div>
                </div>
                <div className="text-right font-mono text-slate-400 text-[11px]">{iface.mac}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="p-5 rounded-xl bg-white border border-slate-200 shadow-2xs flex flex-col">
          <h3 className="text-sm font-bold text-slate-900 mb-3">{t.pingDiagnosticTitle}</h3>
          <div className="flex gap-2 mb-3">
            <input
              type="text"
              value={pingHost}
              onChange={(e) => setPingHost(e.target.value)}
              placeholder={t.pingPlaceholder}
              className="flex-1 px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-[#F26522]"
            />
            <button
              onClick={handlePing}
              disabled={pinging}
              className="px-4 py-1.5 rounded-lg bg-[#1B2537] hover:bg-slate-800 text-white text-xs font-semibold"
            >
              {pinging ? t.pingingBtn : t.runPingBtn}
            </button>
          </div>
          <pre className="flex-1 p-3 rounded-lg bg-slate-900 text-emerald-400 font-mono text-[11px] overflow-x-auto min-h-[140px]">
            {pingResult || t.pingEmptyText}
          </pre>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
   5. GMAIL OAUTH 2.0 HUB TAB (Clean OAuth2 Sign-In, Reset Session, Inbox & Send)
============================================================================ */
function SocialHubTab({
  t,
  lang,
  onToast,
}: {
  t: typeof translations['en'];
  lang: Lang;
  onToast: (m: string, t?: 'ok' | 'err') => void;
}) {
  const [gmailData, setGmailData] = useState<any>(null);
  const [configOpen, setConfigOpen] = useState(false);

  const [mailTo, setMailTo] = useState('');
  const [mailSubject, setMailSubject] = useState('');
  const [mailBody, setMailBody] = useState('');

  // OAuth2 + Credentials Form
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [redirectUri, setRedirectUri] = useState('http://localhost:4000/api/social/gmail/oauth/callback');
  const [gmailAccessToken, setGmailAccessToken] = useState('');
  const [gmailEmail, setGmailEmail] = useState('');
  const [gmailAppPassword, setGmailAppPassword] = useState('');
  const [geminiApiKey, setGeminiApiKey] = useState('');

  const loadAll = async () => {
    const [gRes, cRes] = await Promise.all([
      fetch('/api/social/gmail').then((r) => r.json()),
      fetch('/api/social/config').then((r) => r.json()),
    ]);
    setGmailData(gRes);
    if (cRes) {
      setGmailEmail(cRes.gmailEmail || '');
      setClientId(cRes.gmailClientId || '');
      setRedirectUri(cRes.gmailRedirectUri || 'http://localhost:4000/api/social/gmail/oauth/callback');
      if (gRes?.connected) {
        setConfigOpen(false);
      }
    }
  };

  useEffect(() => {
    loadAll();
    const onMsg = (ev: MessageEvent) => {
      if (ev.data && ev.data.type === 'GMAIL_OAUTH_SUCCESS') {
        onToast(`Signed in via Google OAuth2 as ${ev.data.email}`);
        loadAll();
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  const handleOpenWeb = async (target: string) => {
    const res = await fetch('/api/social/open-web', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target }),
    });
    const data = await res.json();
    onToast(data.message);
  };

  const handleResetMemoryAndLogout = async () => {
    const res = await fetch('/api/social/gmail/reset', { method: 'POST' });
    const data = await res.json();
    setGmailEmail('');
    setGmailAccessToken('');
    setGmailAppPassword('');
    setConfigOpen(true);
    onToast(data.message || 'Memory & Gmail session reset!', 'ok');
    loadAll();
  };

  const handleStartGoogleOAuth2 = async () => {
    // Save clientId / clientSecret first if entered
    if (clientId || clientSecret) {
      await fetch('/api/social/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gmail: {
            clientId,
            ...(clientSecret ? { clientSecret } : {}),
            redirectUri,
          },
        }),
      });
    }

    const res = await fetch('/api/social/gmail/oauth/url');
    const data = await res.json();
    if (!data.ok || !data.url) {
      onToast(
        data.error || 'Please enter your Google OAuth2 Client ID & Client Secret (or paste an OAuth2 Access Token) below.',
        'err'
      );
      setConfigOpen(true);
      return;
    }
    window.open(data.url, 'gmail_oauth_popup', 'width=540,height=680');
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    const dynamicRedirect = `${window.location.origin}/api/social/gmail/oauth/callback`;
    const cleanAppPwd = gmailAppPassword.replace(/\s+/g, '');
    const payload: any = {
      gmail: {
        email: gmailEmail.trim(),
        clientId: clientId.trim(),
        redirectUri: dynamicRedirect,
      },
    };
    if (clientSecret) payload.gmail.clientSecret = clientSecret.trim();
    if (gmailAccessToken) payload.gmail.accessToken = gmailAccessToken.trim();
    if (cleanAppPwd) payload.gmail.appPassword = cleanAppPwd;
    if (geminiApiKey) payload.geminiApiKey = geminiApiKey.trim();

    const res = await fetch('/api/social/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (data.ok) {
      const checkRes = await fetch('/api/social/gmail');
      const checkData = await checkRes.json();
      setGmailData(checkData);
      if (checkData.connected) {
        onToast(
          lang === 'vi'
            ? `Đã kết nối Gmail thành công (${checkData.email})!`
            : `Connected Gmail successfully (${checkData.email})!`
        );
      } else if (checkData.error) {
        onToast(checkData.error, 'err');
      } else {
        onToast(lang === 'vi' ? 'Đã lưu cấu hình!' : 'Settings saved!');
      }
    }
  };

  const handleSendMail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mailTo || !mailSubject) return;
    const res = await fetch('/api/social/gmail/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to: mailTo, subject: mailSubject, body: mailBody }),
    });
    const data = await res.json();
    onToast(data.message, data.ok ? 'ok' : 'err');
    if (data.ok) {
      setMailTo('');
      setMailSubject('');
      setMailBody('');
    }
  };

  return (
    <div className="space-y-5">
      {/* Clear Purpose Explanation Card (Why connect Gmail in SmartMac?) */}
      <div className="bg-sky-50/70 border border-sky-200 rounded-xl p-4 space-y-2.5 text-xs">
        <div className="font-extrabold text-sky-950 flex items-center gap-2">
          <Mail className="w-4 h-4 text-[#F26522]" />
          <span>
            {lang === 'vi'
              ? 'Kết nối Gmail trong SmartMac dùng để làm gì?'
              : 'Why connect Gmail to SmartMac?'}
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-[11px] text-slate-600">
          <div className="bg-white p-3 rounded-lg border border-sky-100">
            <div className="font-bold text-slate-900">
              {lang === 'vi' ? '1. Gửi cảnh báo sự cố tự động' : '1. Automated System Alerts'}
            </div>
            <p className="mt-0.5">
              {lang === 'vi'
                ? 'Tự gửi email báo ngay cho bạn khi CPU/RAM/Ổ đĩa quá tải, Docker container bị dừng, hoặc máy chủ VM bị mất kết nối.'
                : 'Automatically emails you when CPU/RAM/Disk spikes, a Docker container stops, or a remote VM goes offline.'}
            </p>
          </div>
          <div className="bg-white p-3 rounded-lg border border-sky-100">
            <div className="font-bold text-slate-900">
              {lang === 'vi' ? '2. Xem nhanh mail chưa đọc (3 ngày)' : '2. Quick Unread Inbox (3 Days)'}
            </div>
            <p className="mt-0.5">
              {lang === 'vi'
                ? 'Hiển thị thông báo email chưa đọc ngay trên chuông 🔔 góc trên cùng, bấm vào mở thẳng Gmail.'
                : 'Shows recent unread emails right on the top 🔔 bell icon — click any email to jump straight to Gmail.'}
            </p>
          </div>
          <div className="bg-white p-3 rounded-lg border border-sky-100">
            <div className="font-bold text-slate-900">
              {lang === 'vi' ? '3. Đăng nhập Google an toàn' : '3. Safe Google Sign-In'}
            </div>
            <p className="mt-0.5">
              {lang === 'vi'
                ? 'Xác thực trực tiếp qua Google chính chủ. SmartMac không bao giờ lưu mật khẩu Gmail của bạn và bạn có thể đăng xuất bất cứ lúc nào.'
                : 'Authenticates directly with Google. SmartMac never stores your Gmail password and you can sign out anytime.'}
            </p>
          </div>
        </div>
      </div>

      {/* SIMPLIFIED 2-FIELD QUICK CONNECT CARD (Gmail + App Password — 30 Seconds, No Google Cloud Needed!) */}
      {!gmailData?.connected && (
        <form
          onSubmit={handleSaveConfig}
          className="bg-white p-5 rounded-xl border-2 border-orange-200 shadow-2xs space-y-4 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                {lang === 'vi'
                  ? 'Kết Nối Nhanh Bằng Gmail & Mật Khẩu Ứng Dụng (Khuyên dùng — 30 giây)'
                  : 'Quick Connect with Gmail & App Password (Recommended — 30 Seconds)'}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {lang === 'vi'
                  ? 'Không cần tạo Google Cloud Project, không bị hết hạn sau 7 ngày. Chỉ cần nhập Gmail và mật khẩu ứng dụng 16 ký tự.'
                  : 'No Google Cloud setup needed and never expires after 7 days. Just enter your Gmail and 16-char Google App Password.'}
              </p>
            </div>
            <a
              href="https://myaccount.google.com/apppasswords"
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-1.5 rounded-lg bg-orange-50 hover:bg-orange-100 text-[#F26522] border border-orange-200 font-bold flex items-center gap-1 shrink-0"
            >
              <span>{lang === 'vi' ? 'Lấy App Password ↗' : 'Get App Password ↗'}</span>
            </a>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-5">
              <label className="text-[11px] font-bold text-slate-600 block mb-1">
                {lang === 'vi' ? 'Địa chỉ Gmail' : 'Gmail Address'}
              </label>
              <input
                type="email"
                required
                value={gmailEmail}
                onChange={(e) => setGmailEmail(e.target.value)}
                placeholder="yourname@gmail.com"
                className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 focus:outline-none focus:border-[#F26522]"
              />
            </div>
            <div className="md:col-span-5">
              <label className="text-[11px] font-bold text-slate-600 block mb-1">
                {lang === 'vi' ? 'Mật khẩu ứng dụng Google (16 ký tự)' : 'Google App Password (16 chars)'}
              </label>
              <input
                type="password"
                required
                value={gmailAppPassword}
                onChange={(e) => setGmailAppPassword(e.target.value)}
                placeholder="xxxx xxxx xxxx xxxx"
                className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 font-mono text-slate-900 focus:outline-none focus:border-[#F26522]"
              />
            </div>
            <div className="md:col-span-2">
              <button
                type="submit"
                className="w-full py-2 px-4 rounded-lg bg-[#F26522] hover:bg-orange-600 text-white font-bold cursor-pointer"
              >
                {lang === 'vi' ? 'Kết Nối' : 'Connect'}
              </button>
            </div>
          </div>

          {/* Mini 4-Step Guide for 16-char Google App Password */}
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 text-[11px] text-slate-600">
            <div className="font-bold text-slate-800">
              {lang === 'vi'
                ? 'Cách lấy Mật khẩu ứng dụng 16 ký tự (chỉ mất 30 giây):'
                : 'How to get a 16-character Google App Password (takes 30 seconds):'}
            </div>
            <ol className="list-decimal pl-4 space-y-1">
              <li>
                {lang === 'vi' ? (
                  <>
                    Vào{' '}
                    <a
                      href="https://myaccount.google.com/security"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#F26522] font-semibold hover:underline"
                    >
                      Bảo mật Google ↗
                    </a>{' '}
                    và đảm bảo đã bật <strong>Xác minh 2 bước (2-Step Verification)</strong>.
                  </>
                ) : (
                  <>
                    Open{' '}
                    <a
                      href="https://myaccount.google.com/security"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#F26522] font-semibold hover:underline"
                    >
                      Google Security ↗
                    </a>{' '}
                    and make sure <strong>2-Step Verification</strong> is turned ON.
                  </>
                )}
              </li>
              <li>
                {lang === 'vi' ? (
                  <>
                    Bấm nút <strong>Lấy App Password ↗</strong> ở góc trên (hoặc vào{' '}
                    <code>myaccount.google.com/apppasswords</code>).
                  </>
                ) : (
                  <>
                    Click <strong>Get App Password ↗</strong> above (or open{' '}
                    <code>myaccount.google.com/apppasswords</code>).
                  </>
                )}
              </li>
              <li>
                {lang === 'vi'
                  ? 'Nhập tên ứng dụng là "SmartMac" → bấm Tạo (Create) → Google sẽ hiện mã 16 ký tự (vd: abcd efgh ijkl mnop).'
                  : 'Enter app name "SmartMac" → click Create → Google displays a 16-character code (e.g. abcd efgh ijkl mnop).'}
              </li>
              <li>
                {lang === 'vi'
                  ? 'Dán mã 16 ký tự đó cùng địa chỉ Gmail vào 2 ô phía trên rồi bấm Kết Nối là xong! (Có dấu cách cũng được, app tự xử lý).'
                  : 'Paste the 16-character code and your Gmail address above, then click Connect! (Spaces are handled automatically).'}
              </li>
            </ol>
          </div>
        </form>
      )}

      {/* Top Action Bar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => handleOpenWeb('gmail')}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>{t.openGmailWeb}</span>
          </button>

          <button
            onClick={() => setConfigOpen(!configOpen)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5" />
            <span>{lang === 'vi' ? 'Cấu hình nâng cao (Developer)' : 'Developer Setup (OAuth / Gemini)'}</span>
          </button>
        </div>

        <button
          onClick={handleResetMemoryAndLogout}
          className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 text-xs font-bold transition cursor-pointer"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>{lang === 'vi' ? 'Đăng xuất Gmail' : 'Sign Out Gmail'}</span>
        </button>
      </div>

      {/* Collapsible Developer-Only Panel (Google Cloud OAuth2 + Gemini AI Key) */}
      {configOpen && (
        <form onSubmit={handleSaveConfig} className="p-5 rounded-xl bg-white border border-slate-200 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {lang === 'vi' ? 'Cấu hình nâng cao (Dành cho Developer)' : 'Developer Advanced Configuration'}
              </h3>
              <p className="text-xs text-slate-500">
                {lang === 'vi'
                  ? 'Tùy chọn đăng nhập qua Google Cloud OAuth2 hoặc thêm Gemini API Key cho trợ lý AI.'
                  : 'Optional Google Cloud OAuth2 sign-in and Gemini API Key for the AI Assistant.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleOpenWeb('google_console')}
              className="px-2.5 py-1 rounded bg-slate-100 hover:bg-slate-200 text-[11px] font-semibold text-slate-700 cursor-pointer"
            >
              Google Cloud Console ↗
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            {/* Google Cloud OAuth2 (Auto-detected Redirect URI) */}
            <div className="space-y-2.5 p-4 rounded-xl bg-slate-50 border border-slate-200">
              <div className="font-bold text-[#F26522]">Google Cloud OAuth2 (Optional)</div>
              <div>
                <label className="text-[11px] text-slate-500 block mb-1">Google Client ID</label>
                <input
                  type="text"
                  value={clientId}
                  onChange={(e) => setClientId(e.target.value)}
                  placeholder="xxxx.apps.googleusercontent.com"
                  className="w-full px-3 py-1.5 rounded-md bg-white border border-slate-200 text-slate-800"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-500 block mb-1">Google Client Secret</label>
                <input
                  type="password"
                  value={clientSecret}
                  onChange={(e) => setClientSecret(e.target.value)}
                  placeholder="GOCSPX-..."
                  className="w-full px-3 py-1.5 rounded-md bg-white border border-slate-200 text-slate-800"
                />
              </div>
              <div className="text-[10px] text-slate-400 font-mono truncate">
                Redirect URI: {`${window.location.origin}/api/social/gmail/oauth/callback`}
              </div>
              <button
                type="button"
                onClick={handleStartGoogleOAuth2}
                className="w-full py-2 rounded-lg bg-[#F26522] hover:bg-orange-600 text-white text-xs font-bold cursor-pointer"
              >
                {lang === 'vi' ? 'Đăng nhập bằng Google OAuth2 ↗' : 'Sign in with Google OAuth2 ↗'}
              </button>
            </div>

            {/* Gemini AI Key */}
            <div className="space-y-2.5 p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col justify-between">
              <div className="space-y-2">
                <div className="font-bold text-slate-800">Gemini AI Key (Optional)</div>
                <label className="text-[11px] text-slate-500 block">GEMINI_API_KEY</label>
                <input
                  type="password"
                  value={geminiApiKey}
                  onChange={(e) => setGeminiApiKey(e.target.value)}
                  placeholder="AIzaSy..."
                  className="w-full px-3 py-1.5 rounded-md bg-white border border-slate-200 text-slate-800"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2 rounded-lg bg-[#1B2537] hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
              >
                {lang === 'vi' ? 'Lưu Cấu Hình' : 'Save Settings'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Gmail Inbox + Quick Send Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left 7 Cols: Live Gmail Inbox */}
        <div className="lg:col-span-7 p-5 rounded-xl bg-white border border-slate-200 shadow-2xs space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-lg bg-rose-50 text-rose-600">
                <Mail className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">{t.gmailInbox}</h3>
                <p className="text-[11px] text-slate-500">
                  {gmailData?.connected ? gmailData.email : 'Not signed in — Memory cleared'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span
                className={`text-[10px] px-2.5 py-1 rounded-full font-bold ${
                  gmailData?.connected
                    ? 'bg-emerald-50 text-emerald-600 border border-emerald-200'
                    : 'bg-slate-100 text-slate-600 border border-slate-200'
                }`}
              >
                {gmailData?.connected ? 'OAUTH2 CONNECTED' : 'SIGN IN REQUIRED'}
              </span>
              <button
                onClick={loadAll}
                className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600"
                title="Refresh Inbox"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {gmailData?.error && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">
              {gmailData.error}
            </div>
          )}

          {!gmailData?.connected ? (
            <div className="py-12 px-4 text-center space-y-3 border border-dashed border-slate-200 rounded-xl bg-slate-50/50">
              <Mail className="w-8 h-8 text-slate-400 mx-auto" />
              <div className="text-sm font-bold text-slate-800">
                Session Reset — Ready to Sign In with Google OAuth 2.0
              </div>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Your previous cached Gmail session has been cleared. Enter your OAuth 2.0 Client ID & Secret (or paste an OAuth2 Access Token) above and click <strong>Sign in with Google OAuth 2.0</strong>.
              </p>
              <button
                onClick={handleStartGoogleOAuth2}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#F26522] hover:bg-orange-600 text-white text-xs font-bold cursor-pointer"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>Sign in with Google OAuth 2.0</span>
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden max-h-[430px] overflow-y-auto">
              {(gmailData?.messages || []).map((m: any) => {
                const sender = parseSenderInfo(m.from);
                return (
                  <div
                    key={m.id}
                    onClick={() => openGmailMessageDirect(m.id)}
                    className={`px-3.5 py-2.5 flex items-center gap-3 hover:bg-orange-50/50 transition cursor-pointer group ${
                      m.unread ? 'bg-orange-50/20' : 'bg-white'
                    }`}
                    title={lang === 'vi' ? 'Nhấn để mở email này trong Gmail' : 'Click to open this email directly in Gmail'}
                  >
                    {/* Sender Initial Avatar */}
                    <div
                      className={`w-8 h-8 rounded-full font-bold text-xs flex items-center justify-center shrink-0 ${
                        m.unread
                          ? 'bg-[#F26522] text-white shadow-2xs'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {sender.initial}
                    </div>

                    {/* Compact Single/Two-Line Content */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          {m.unread && (
                            <span className="w-2 h-2 rounded-full bg-[#F26522] shrink-0" />
                          )}
                          <span className="text-xs font-bold text-slate-900 truncate max-w-[160px] group-hover:text-[#F26522]">
                            {sender.name}
                          </span>
                          <span className="text-[11px] text-slate-400 truncate hidden sm:inline">
                            &lt;{sender.email}&gt;
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-400 shrink-0">
                          <span>
                            {new Date(m.date).toLocaleString([], {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                          <ExternalLink className="w-3 h-3 text-slate-300 group-hover:text-[#F26522] transition" />
                        </div>
                      </div>

                      <div className="flex items-baseline gap-1.5 mt-0.5 truncate">
                        <span className={`text-xs truncate ${m.unread ? 'font-bold text-slate-900' : 'font-semibold text-slate-700'}`}>
                          {m.subject}
                        </span>
                        <span className="text-slate-300">—</span>
                        <span className="text-[11px] text-slate-500 truncate">
                          {m.snippet}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right 5 Cols: Quick Send Email via OAuth2 */}
        <div className="lg:col-span-5 p-5 rounded-xl bg-white border border-slate-200 shadow-2xs flex flex-col justify-between">
          <form onSubmit={handleSendMail} className="space-y-3 text-xs">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="text-sm font-bold text-slate-900">{t.quickSendEmail}</h3>
              <span className="text-[11px] text-slate-400">Gmail REST API v1</span>
            </div>

            <div>
              <label className="text-[11px] text-slate-500 block mb-1">To</label>
              <input
                type="email"
                value={mailTo}
                onChange={(e) => setMailTo(e.target.value)}
                placeholder={t.recipientPlaceholder}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-800"
              />
            </div>

            <div>
              <label className="text-[11px] text-slate-500 block mb-1">Subject</label>
              <input
                type="text"
                value={mailSubject}
                onChange={(e) => setMailSubject(e.target.value)}
                placeholder={t.subjectPlaceholder}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-800"
              />
            </div>

            <div>
              <label className="text-[11px] text-slate-500 block mb-1">Message</label>
              <textarea
                rows={6}
                value={mailBody}
                onChange={(e) => setMailBody(e.target.value)}
                placeholder={t.bodyPlaceholder}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 resize-none"
              />
            </div>

            <button
              type="submit"
              className="w-full py-2.5 rounded-lg bg-[#F26522] hover:bg-orange-600 text-white font-bold flex items-center justify-center gap-2 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{t.sendBtn}</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
   6. ADVANCED VPS & REMOTE SSH MANAGER TAB
============================================================================ */
function VpsManagerTab({
  lang,
  onToast,
}: {
  t: typeof translations['en'];
  lang: Lang;
  onToast: (m: string, t?: 'ok' | 'err') => void;
}) {
  const isVi = lang === 'vi';
  const [servers, setServers] = useState<any[]>([]);
  const [sshKeys, setSshKeys] = useState<Array<{ name: string; path: string }>>([]);
  const [selectedServer, setSelectedServer] = useState<any | null>(null);
  const [addingOpen, setAddingOpen] = useState(false);

  // Add VPS form
  const [name, setName] = useState('');
  const [host, setHost] = useState('');
  const [port, setPort] = useState('22');
  const [username, setUsername] = useState('root');
  const [keyPath, setKeyPath] = useState('~/.ssh/id_rsa');
  const [tags, setTags] = useState('Ubuntu, Docker');

  // Remote execution & Terminal console
  const [remoteCmd, setRemoteCmd] = useState('uname -a && uptime && df -h / && free -m');
  const [consoleLog, setConsoleLog] = useState<string>('');
  const [runningCmd, setRunningCmd] = useState(false);
  const [copiedSsh, setCopiedSsh] = useState(false);

  const loadServers = async () => {
    const res = await fetch('/api/vps/servers');
    const data = await res.json();
    const list = data.servers || [];
    setServers(list);
    setSshKeys(data.keys || []);
    if (!selectedServer && list.length > 0) {
      setSelectedServer(list[0]);
    }
  };

  useEffect(() => {
    loadServers();
  }, []);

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
        keyPath,
        tags: tags.split(',').map((s) => s.trim()).filter(Boolean),
      }),
    });
    const data = await res.json();
    if (data.ok) {
      setServers(data.servers);
      setSelectedServer(data.servers[0]);
      setAddingOpen(false);
      setName('');
      setHost('');
      onToast(isVi ? 'Đã lưu cấu hình máy chủ VPS!' : 'Saved VPS server profile!');
    }
  };

  const handleDeleteServer = async (id: string) => {
    const res = await fetch(`/api/vps/servers/${id}`, { method: 'DELETE' });
    const data = await res.json();
    setServers(data.servers || []);
    if (selectedServer?.id === id) {
      setSelectedServer(data.servers?.[0] || null);
    }
    onToast(isVi ? 'Đã xóa VPS' : 'Removed VPS profile');
  };

  const handleLaunchNativeTerminal = async (srv: any) => {
    const res = await fetch('/api/vps/terminal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(srv),
    });
    const data = await res.json();
    onToast(data.message, data.ok ? 'ok' : 'err');
  };

  const handleRunRemoteCommand = async (cmdOverride?: string) => {
    if (!selectedServer) return;
    const cmdToRun = cmdOverride || remoteCmd;
    if (!cmdToRun.trim()) return;
    if (cmdOverride) setRemoteCmd(cmdOverride);

    setRunningCmd(true);
    setConsoleLog((prev) => `${prev ? prev + '\n\n' : ''}$ ssh ${selectedServer.username}@${selectedServer.host} "${cmdToRun}"\n⏳ Connecting...`);

    try {
      const res = await fetch('/api/vps/exec', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ server: selectedServer, command: cmdToRun }),
      });
      const data = await res.json();
      setConsoleLog((prev) => prev.replace('⏳ Connecting...', data.output));
    } catch (err: any) {
      setConsoleLog((prev) => prev.replace('⏳ Connecting...', `Error: ${err.message}`));
    } finally {
      setRunningCmd(false);
    }
  };

  const handlePingVps = async (srv: any) => {
    setRunningCmd(true);
    setConsoleLog((prev) => `${prev ? prev + '\n\n' : ''}$ ping -c 3 ${srv.host}\n⏳ Pinging VPS...`);
    try {
      const res = await fetch('/api/network/ping', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ host: srv.host, count: 3 }),
      });
      const data = await res.json();
      setConsoleLog((prev) => prev.replace('⏳ Pinging VPS...', data.output || 'No response'));
    } finally {
      setRunningCmd(false);
    }
  };

  const getSshCliString = (srv: any) => {
    const k = srv.keyPath ? `-i ${srv.keyPath} ` : '';
    const p = srv.port && srv.port !== 22 ? `-p ${srv.port} ` : '';
    return `ssh ${p}${k}${srv.username}@${srv.host}`;
  };

  const quickPresets = [
    { label: isVi ? 'Kiểm tra CPU/RAM/Disk' : 'System Health (CPU/RAM/Disk)', cmd: 'uname -a && uptime && free -h && df -h /' },
    { label: 'Docker Containers (docker ps)', cmd: 'docker ps --format "table {{.Names}}\\t{{.Status}}\\t{{.Ports}}"' },
    { label: 'Top Processes', cmd: 'ps aux --sort=-%cpu | head -n 10' },
    { label: 'Nginx / Web Ports', cmd: 'ss -tulnp | grep -E "80|443|3000|4000|8080" || netstat -tuln' },
    { label: 'Recent Auth Logs', cmd: 'tail -n 15 /var/log/auth.log 2>/dev/null || journalctl -n 15 --no-pager' },
  ];

  return (
    <div className="space-y-5">
      {/* Top Header Bar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-bold text-slate-900">
              {isVi ? 'Trung Tâm Quản Lý Máy Chủ VPS & SSH (Nâng Cao)' : 'Advanced VPS & Remote Server SSH Manager'}
            </h3>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-orange-50 text-[#F26522] border border-orange-200">
              PRO FEATURE
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            {isVi
              ? 'Lưu danh sách VPS, mở Terminal SSH gốc chỉ với 1 click, kiểm tra Ping hoặc chạy lệnh quản trị từ xa (Docker, RAM, Disk, Nginx).'
              : 'Manage remote Linux/Cloud VPS profiles, launch native OS SSH terminal in 1 click, test latency, or run remote health checks.'}
          </p>
        </div>

        <button
          onClick={() => setAddingOpen(!addingOpen)}
          className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#F26522] hover:bg-orange-600 text-white text-xs font-bold shadow-2xs transition cursor-pointer"
        >
          <FolderPlus className="w-3.5 h-3.5" />
          <span>{isVi ? '+ Thêm Máy Chủ VPS' : '+ Add VPS Server'}</span>
        </button>
      </div>

      {/* Collapsible Add VPS Form */}
      {addingOpen && (
        <form onSubmit={handleSaveServer} className="p-5 rounded-xl bg-white border-2 border-orange-200 shadow-sm space-y-4 text-xs">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold text-slate-900">
              {isVi ? 'Thêm Cấu Hình Máy Chủ VPS Mới' : 'Add New Remote VPS Profile'}
            </h4>
            <span className="text-[11px] text-slate-400">Saved locally in .local-vps-servers.json</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3.5">
            <div>
              <label className="text-[11px] text-slate-500 block mb-1">{isVi ? 'Tên gợi nhớ' : 'Server Name'}</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Production Ubuntu VPS"
                className="w-full px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-800"
              />
            </div>
            <div>
              <label className="text-[11px] text-slate-500 block mb-1">Host / IP Address *</label>
              <input
                type="text"
                required
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="103.145.67.89 or vps.domain.com"
                className="w-full px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 font-mono"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[11px] text-slate-500 block mb-1">SSH User</label>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="root"
                  className="w-full px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 font-mono"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-500 block mb-1">Port</label>
                <input
                  type="number"
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                  placeholder="22"
                  className="w-full px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 font-mono"
                />
              </div>
            </div>
            <div>
              <label className="text-[11px] text-slate-500 block mb-1">SSH Private Key Path</label>
              <input
                type="text"
                value={keyPath}
                onChange={(e) => setKeyPath(e.target.value)}
                placeholder="~/.ssh/id_rsa"
                list="local-ssh-keys"
                className="w-full px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 font-mono"
              />
              <datalist id="local-ssh-keys">
                {sshKeys.map((k) => (
                  <option key={k.path} value={k.path} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="text-[11px] text-slate-500 block mb-1">Tags</label>
              <input
                type="text"
                value={tags}
                onChange={(e) => setTags(e.target.value)}
                placeholder="Production, Docker, Nginx"
                className="w-full px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-800"
              />
            </div>
            <div className="flex items-end gap-2">
              <button
                type="submit"
                className="flex-1 py-1.5 rounded-lg bg-[#F26522] hover:bg-orange-600 text-white font-bold cursor-pointer"
              >
                {isVi ? 'Lưu Máy Chủ' : 'Save VPS'}
              </button>
              <button
                type="button"
                onClick={() => setAddingOpen(false)}
                className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-600 font-semibold cursor-pointer"
              >
                {isVi ? 'Đóng' : 'Cancel'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Main Grid: Left Server Cards | Right Remote SSH Console & Quick Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left 5 Cols: Saved VPS Profiles */}
        <div className="lg:col-span-5 space-y-3">
          {servers.map((srv) => {
            const isSelected = selectedServer?.id === srv.id;
            return (
              <div
                key={srv.id}
                onClick={() => setSelectedServer(srv)}
                className={`p-4 rounded-xl bg-white border transition cursor-pointer shadow-2xs ${
                  isSelected ? 'border-2 border-[#F26522]' : 'border-slate-200 hover:border-orange-300'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold text-xs shrink-0 ${
                        isSelected
                          ? 'bg-[#F26522] text-white shadow-xs'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      VPS
                    </div>
                    <div>
                      <div className="text-sm font-bold text-slate-900">{srv.name}</div>
                      <div className="text-xs font-mono text-slate-500">
                        {srv.username}@{srv.host}:{srv.port}
                      </div>
                    </div>
                  </div>

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteServer(srv.id);
                    }}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                    title="Delete VPS Profile"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Tags */}
                {srv.tags && srv.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-3">
                    {srv.tags.map((tag: string, i: number) => (
                      <span
                        key={i}
                        className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-600"
                      >
                        {tag}
                      </span>
                    ))}
                    {srv.keyPath && (
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                        Key: {srv.keyPath}
                      </span>
                    )}
                  </div>
                )}

                {/* Action Buttons */}
                <div className="mt-3.5 pt-3 border-t border-slate-100 flex items-center gap-2">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleLaunchNativeTerminal(srv);
                    }}
                    className="flex-1 py-1.5 px-3 rounded-lg bg-[#1B2537] hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Terminal className="w-3.5 h-3.5 text-[#F26522]" />
                    <span>{isVi ? 'Mở Terminal SSH' : 'Open Native SSH Terminal'}</span>
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedServer(srv);
                      handlePingVps(srv);
                    }}
                    className="py-1.5 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
                  >
                    Ping
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Right 7 Cols: Remote Command Runner & SSH Output Console */}
        <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 shadow-2xs p-5 flex flex-col justify-between space-y-4">
          {selectedServer ? (
            <>
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">
                      {selectedServer.name} ({selectedServer.username}@{selectedServer.host})
                    </h4>
                    <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                      {getSshCliString(selectedServer)}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => {
                        navigator.clipboard.writeText(getSshCliString(selectedServer));
                        setCopiedSsh(true);
                        setTimeout(() => setCopiedSsh(false), 2000);
                      }}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
                    >
                      {copiedSsh ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedSsh ? 'Copied' : 'Copy SSH'}</span>
                    </button>
                    <button
                      onClick={() => handleLaunchNativeTerminal(selectedServer)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F26522] hover:bg-orange-600 text-white text-xs font-bold cursor-pointer"
                    >
                      <Terminal className="w-3.5 h-3.5" />
                      <span>{isVi ? 'Mở Cửa Sổ Terminal' : 'Launch Terminal App'}</span>
                    </button>
                  </div>
                </div>

                {/* One-Click Remote Preset Chips */}
                <div>
                  <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-2">
                    {isVi ? 'Lệnh Quản Trị VPS Nhanh (1-Click)' : 'Quick Remote SSH Presets (1-Click)'}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {quickPresets.map((p, i) => (
                      <button
                        key={i}
                        onClick={() => handleRunRemoteCommand(p.cmd)}
                        disabled={runningCmd}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-50 hover:bg-orange-50 hover:text-[#F26522] hover:border-orange-200 border border-slate-200 text-xs font-medium text-slate-700 transition cursor-pointer"
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Custom SSH Command Input */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleRunRemoteCommand();
                  }}
                  className="flex gap-2"
                >
                  <input
                    type="text"
                    value={remoteCmd}
                    onChange={(e) => setRemoteCmd(e.target.value)}
                    placeholder="Enter remote bash command (e.g. docker ps, df -h, systemctl status nginx)..."
                    className="flex-1 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 font-mono text-xs text-slate-800 focus:outline-none focus:border-[#F26522]"
                  />
                  <button
                    type="submit"
                    disabled={runningCmd}
                    className="px-4 py-2 rounded-lg bg-[#1B2537] hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Play className="w-3.5 h-3.5 text-[#F26522]" />
                    <span>{runningCmd ? (isVi ? 'Đang chạy...' : 'Running...') : isVi ? 'Thực thi SSH' : 'Run via SSH'}</span>
                  </button>
                </form>
              </div>

              {/* Dark SSH Terminal Output Console */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span className="font-mono">SSH Remote Output Console</span>
                  {consoleLog && (
                    <button
                      onClick={() => setConsoleLog('')}
                      className="hover:text-slate-600 underline cursor-pointer"
                    >
                      Clear Console
                    </button>
                  )}
                </div>
                <pre className="p-4 rounded-xl bg-slate-950 text-emerald-400 font-mono text-xs overflow-x-auto h-64 overflow-y-auto leading-relaxed border border-slate-800">
                  {consoleLog ||
                    (isVi
                      ? `# Chọn một máy chủ VPS và nhấn "Thực thi SSH" hoặc "Mở Terminal SSH" để điều khiển trực tiếp.\n# Hỗ trợ xác thực bằng SSH Key (~/.ssh/id_rsa, id_ed25519).`
                      : `# Select a VPS server and click "Run via SSH" or "Launch Terminal App" for interactive shell access.\n# Supports SSH key authentication (~/.ssh/id_rsa, id_ed25519).`)}
                </pre>
              </div>
            </>
          ) : (
            <div className="h-64 flex items-center justify-center text-slate-400 text-xs">
              {isVi ? 'Hãy thêm hoặc chọn 1 máy chủ VPS bên trái' : 'Add or select a VPS server on the left'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
   7. SCREEN CAPTURE, SCREEN RECORDER & AUDIO RECORDER STUDIO TAB
============================================================================ */
function MediaStudioTab({
  lang,
  onToast,
}: {
  t: typeof translations['en'];
  lang: Lang;
  onToast: (m: string, t?: 'ok' | 'err') => void;
}) {
  const isVi = lang === 'vi';
  const [mediaDir, setMediaDir] = useState<string>('~/Desktop/SmartMac-Captures');
  const [items, setItems] = useState<any[]>([]);
  const [capturingOs, setCapturingOs] = useState(false);

  // Screen Recording State
  const [screenRecActive, setScreenRecActive] = useState(false);
  const [screenWithMic, setScreenWithMic] = useState(true);
  const [screenSeconds, setScreenSeconds] = useState(0);
  const screenRecorderRef = useRef<MediaRecorder | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const screenVideoPreviewRef = useRef<HTMLVideoElement | null>(null);
  const screenTimerRef = useRef<any>(null);

  // Audio Recording State
  const [audioRecActive, setAudioRecActive] = useState(false);
  const [audioSeconds, setAudioSeconds] = useState(0);
  const audioRecorderRef = useRef<MediaRecorder | null>(null);
  const audioStreamRef = useRef<MediaStream | null>(null);
  const audioTimerRef = useRef<any>(null);

  const loadMediaList = async () => {
    try {
      const res = await fetch('/api/media/list');
      const data = await res.json();
      if (data.dir) setMediaDir(data.dir);
      setItems(data.items || []);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadMediaList();
    return () => {
      if (screenTimerRef.current) clearInterval(screenTimerRef.current);
      if (audioTimerRef.current) clearInterval(audioTimerRef.current);
      screenStreamRef.current?.getTracks().forEach((tr) => tr.stop());
      audioStreamRef.current?.getTracks().forEach((tr) => tr.stop());
    };
  }, []);

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const blobToBase64 = (blob: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result || ''));
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });

  // 1A. OS Native Fullscreen / Interactive Screenshot
  const handleNativeOsScreenshot = async (mode: 'fullscreen' | 'interactive') => {
    setCapturingOs(true);
    try {
      const res = await fetch('/api/media/screenshot-os', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode }),
      });
      const data = await res.json();
      onToast(data.message, data.ok ? 'ok' : 'err');
      if (data.ok) loadMediaList();
    } finally {
      setCapturingOs(false);
    }
  };

  // 1B. Browser Picker Screen/Window/Tab Snapshot (works across all OSes without OS permissions)
  const handleBrowserSnapshot = async () => {
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 30 },
        audio: false,
      });
      const track = stream.getVideoTracks()[0];
      const video = document.createElement('video');
      video.srcObject = stream;
      video.muted = true;
      await video.play();

      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth || 1920;
      canvas.height = video.videoHeight || 1080;
      const ctx = canvas.getContext('2d');
      ctx?.drawImage(video, 0, 0, canvas.width, canvas.height);

      track.stop();
      stream.getTracks().forEach((t) => t.stop());

      const base64Data = canvas.toDataURL('image/png');
      const filename = `ScreenCapture_${new Date().toISOString().replace(/[:.]/g, '-')}.png`;
      const res = await fetch('/api/media/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename, base64Data, type: 'screenshot' }),
      });
      const data = await res.json();
      onToast(data.message, data.ok ? 'ok' : 'err');
      loadMediaList();
    } catch (err: any) {
      onToast(err.message || 'Screen capture cancelled', 'err');
    }
  };

  // 2. Start / Stop Screen Video Recording
  const handleStartScreenRecording = async () => {
    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 30 },
        audio: true,
      });

      let combinedStream = displayStream;
      if (screenWithMic) {
        try {
          const micStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
          combinedStream = new MediaStream([
            ...displayStream.getVideoTracks(),
            ...displayStream.getAudioTracks(),
            ...micStream.getAudioTracks(),
          ]);
        } catch {
          // Proceed with display stream only if mic permission declined
        }
      }

      screenStreamRef.current = combinedStream;
      if (screenVideoPreviewRef.current) {
        screenVideoPreviewRef.current.srcObject = displayStream;
        screenVideoPreviewRef.current.play().catch(() => {});
      }

      const chunks: BlobPart[] = [];
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
        ? 'video/webm;codecs=vp9,opus'
        : 'video/webm';
      const recorder = new MediaRecorder(combinedStream, { mimeType });

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      recorder.onstop = async () => {
        if (screenTimerRef.current) clearInterval(screenTimerRef.current);
        setScreenRecActive(false);
        setScreenSeconds(0);
        combinedStream.getTracks().forEach((t) => t.stop());
        if (screenVideoPreviewRef.current) {
          screenVideoPreviewRef.current.srcObject = null;
        }

        if (chunks.length === 0) return;
        const blob = new Blob(chunks, { type: 'video/webm' });
        const base64Data = await blobToBase64(blob);
        const filename = `ScreenRecord_${new Date().toISOString().replace(/[:.]/g, '-')}.webm`;

        onToast(isVi ? 'Đang lưu video quay màn hình...' : 'Saving screen recording...');
        const res = await fetch('/api/media/save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ filename, base64Data, type: 'video' }),
        });
        const data = await res.json();
        onToast(data.message, data.ok ? 'ok' : 'err');
        loadMediaList();
      };

      // Also stop if user clicks native browser "Stop sharing" button
      displayStream.getVideoTracks()[0].onended = () => {
        if (recorder.state !== 'inactive') recorder.stop();
      };

      screenRecorderRef.current = recorder;
      recorder.start(1000);
      setScreenRecActive(true);
      setScreenSeconds(0);
      screenTimerRef.current = setInterval(() => {
        setScreenSeconds((s) => s + 1);
      }, 1000);
    } catch (err: any) {
      onToast(err.message || 'Screen recording cancelled', 'err');
    }
  };

  const handleStopScreenRecording = () => {
    if (screenRecorderRef.current && screenRecorderRef.current.state !== 'inactive') {
      screenRecorderRef.current.stop();
    }
  };

  // 3. Start / Stop Microphone Audio Recording
  const handleStartAudioRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      audioStreamRef.current = stream;

      const chunks: BlobPart[] = [];
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : 'audio/webm';
      const recorder = new MediaRecorder(stream, { mimeType });

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      recorder.onstop = async () => {
        if (audioTimerRef.current) clearInterval(audioTimerRef.current);
        setAudioRecActive(false);
        setAudioSeconds(0);
        stream.getTracks().forEach((t) => t.stop());

        if (chunks.length === 0) return;
        const blob = new Blob(chunks, { type: 'audio/webm' });
        const base64Data = await blobToBase64(blob);
        const filename = `AudioRecord_${new Date().toISOString().replace(/[:.]/g, '-')}.webm`;

        const res = await fetch('/api/media/save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ filename, base64Data, type: 'audio' }),
        });
        const data = await res.json();
        onToast(data.message, data.ok ? 'ok' : 'err');
        loadMediaList();
      };

      audioRecorderRef.current = recorder;
      recorder.start(500);
      setAudioRecActive(true);
      setAudioSeconds(0);
      audioTimerRef.current = setInterval(() => {
        setAudioSeconds((s) => s + 1);
      }, 1000);
    } catch (err: any) {
      onToast(err.message || 'Microphone access denied', 'err');
    }
  };

  const handleStopAudioRecording = () => {
    if (audioRecorderRef.current && audioRecorderRef.current.state !== 'inactive') {
      audioRecorderRef.current.stop();
    }
  };

  const handleDeleteMedia = async (name: string) => {
    const res = await fetch(`/api/media/file/${encodeURIComponent(name)}`, { method: 'DELETE' });
    const data = await res.json();
    onToast(data.message, data.ok ? 'ok' : 'err');
    loadMediaList();
  };

  const handleRevealFolder = async (filePath?: string) => {
    await fetch('/api/files/reveal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: filePath || mediaDir }),
    });
    onToast(isVi ? 'Đã mở thư mục trong Finder / Explorer' : 'Revealed in Finder / Explorer');
  };

  return (
    <div className="space-y-5">
      {/* Top Studio Header */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-bold text-slate-900">
              {isVi
                ? 'Studio Chụp Màn Hình, Quay Video Màn Hình & Ghi Âm'
                : 'Screen Capture, Screen Recorder & Audio Studio'}
            </h3>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-50 text-rose-600 border border-rose-200">
              MEDIA STUDIO
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5 font-mono">
            {isVi ? 'Thư mục lưu tự động:' : 'Auto-saved to:'} {mediaDir}
          </p>
        </div>

        <button
          onClick={() => handleRevealFolder()}
          className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
        >
          <FolderOpen className="w-3.5 h-3.5 text-[#F26522]" />
          <span>{isVi ? 'Mở Thư Mục Lưu File' : 'Open Captures Folder'}</span>
        </button>
      </div>

      {/* 3 Studio Control Cards: 1. Capture Screen | 2. Record Screen Video | 3. Record Audio */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* CARD 1: CAPTURE SCREEN (SCREENSHOT) */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-2xs p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2.5 rounded-xl bg-orange-50 text-[#F26522]">
                  <Camera className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900">
                    {isVi ? '1. Chụp Màn Hình (Capture Screen)' : '1. Capture Screen (Screenshot)'}
                  </h4>
                  <p className="text-[11px] text-slate-400">
                    {isVi ? 'Chụp toàn màn hình hoặc chọn cửa sổ' : 'Instant OS fullscreen or window picker'}
                  </p>
                </div>
              </div>
            </div>

            <p className="text-xs text-slate-500 pt-1">
              {isVi
                ? 'Hỗ trợ chụp trực tiếp qua lệnh gốc của Hệ điều hành (macOS screencapture / Windows) hoặc chọn cửa sổ cụ thể.'
                : 'Capture your entire desktop immediately via native OS utility or pick a specific window/tab.'}
            </p>
          </div>

          <div className="space-y-2">
            <button
              onClick={() => handleNativeOsScreenshot('fullscreen')}
              disabled={capturingOs}
              className="w-full py-2.5 px-4 rounded-xl bg-[#F26522] hover:bg-orange-600 text-white text-xs font-bold flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-50"
            >
              <Camera className="w-4 h-4" />
              <span>
                {capturingOs
                  ? isVi
                    ? 'Đang chụp...'
                    : 'Capturing...'
                  : isVi
                  ? 'Chụp Toàn Màn Hình Ngay (OS)'
                  : 'Instant Fullscreen Capture (OS)'}
              </span>
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => handleNativeOsScreenshot('interactive')}
                disabled={capturingOs}
                className="py-2 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition cursor-pointer"
              >
                {isVi ? 'Chọn Vùng (OS)' : 'Select Area (OS)'}
              </button>
              <button
                onClick={handleBrowserSnapshot}
                className="py-2 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition cursor-pointer"
              >
                {isVi ? 'Chọn Cửa Sổ / Tab' : 'Pick Window / Tab'}
              </button>
            </div>
          </div>
        </div>

        {/* CARD 2: RECORD SCREEN VIDEO */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-2xs p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className={`p-2.5 rounded-xl ${screenRecActive ? 'bg-rose-100 text-rose-600 animate-pulse' : 'bg-blue-50 text-blue-600'}`}>
                  <Video className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900">
                    {isVi ? '2. Quay Video Màn Hình (Record Screen)' : '2. Record Screen Video'}
                  </h4>
                  <p className="text-[11px] text-slate-400">
                    {screenRecActive
                      ? `🔴 REC ${formatTimer(screenSeconds)}`
                      : isVi
                      ? 'Quay màn hình 30fps kèm âm thanh'
                      : '30fps HD video + system/mic audio'}
                  </p>
                </div>
              </div>
              {screenRecActive && (
                <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold animate-pulse">
                  {formatTimer(screenSeconds)}
                </span>
              )}
            </div>

            {/* Live Mini Video Preview while recording */}
            <div className="relative h-24 rounded-lg bg-slate-950 overflow-hidden flex items-center justify-center border border-slate-200">
              <video
                ref={screenVideoPreviewRef}
                muted
                playsInline
                className={`w-full h-full object-contain ${screenRecActive ? 'block' : 'hidden'}`}
              />
              {!screenRecActive && (
                <span className="text-[11px] text-slate-400">
                  {isVi ? 'Khung xem trước trực tiếp khi quay' : 'Live screen preview appears here'}
                </span>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={screenWithMic}
                onChange={(e) => setScreenWithMic(e.target.checked)}
                disabled={screenRecActive}
                className="rounded text-[#F26522]"
              />
              <span>{isVi ? 'Thu kèm giọng nói Microphone' : 'Include Microphone voice audio'}</span>
            </label>

            {!screenRecActive ? (
              <button
                onClick={handleStartScreenRecording}
                className="w-full py-2.5 px-4 rounded-xl bg-[#1B2537] hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <Video className="w-4 h-4 text-[#F26522]" />
                <span>{isVi ? 'Bắt Đầu Quay Màn Hình' : 'Start Screen Recording'}</span>
              </button>
            ) : (
              <button
                onClick={handleStopScreenRecording}
                className="w-full py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <Square className="w-4 h-4" />
                <span>
                  {isVi ? `Dừng & Lưu Video (${formatTimer(screenSeconds)})` : `Stop & Save Video (${formatTimer(screenSeconds)})`}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* CARD 3: RECORD AUDIO (VOICE / MICROPHONE) */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-2xs p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className={`p-2.5 rounded-xl ${audioRecActive ? 'bg-rose-100 text-rose-600 animate-pulse' : 'bg-emerald-50 text-emerald-600'}`}>
                  <Mic className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900">
                    {isVi ? '3. Ghi Âm Giọng Nói (Record Audio)' : '3. Record Audio (Voice / Mic)'}
                  </h4>
                  <p className="text-[11px] text-slate-400">
                    {audioRecActive
                      ? `🔴 REC ${formatTimer(audioSeconds)}`
                      : isVi
                      ? 'Ghi âm chất lượng cao từ Microphone'
                      : 'High-clarity Opus audio recording'}
                  </p>
                </div>
              </div>
              {audioRecActive && (
                <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold animate-pulse">
                  {formatTimer(audioSeconds)}
                </span>
              )}
            </div>

            {/* Audio Waveform Visualizer */}
            <div className="h-24 rounded-lg bg-slate-50 border border-slate-200 flex flex-col items-center justify-center p-3">
              {audioRecActive ? (
                <div className="space-y-2 text-center">
                  <div className="flex items-center justify-center gap-1 h-8">
                    {[40, 85, 55, 95, 65, 90, 50, 80, 60, 95, 45, 75].map((h, i) => (
                      <span
                        key={i}
                        className="w-1.5 rounded-full bg-[#F26522] animate-pulse"
                        style={{ height: `${h}%`, animationDelay: `${i * 90}ms` }}
                      />
                    ))}
                  </div>
                  <div className="text-xs font-extrabold text-rose-600">
                    {isVi ? 'Đang thu âm Microphone...' : 'Recording Microphone...'} ({formatTimer(audioSeconds)})
                  </div>
                </div>
              ) : (
                <div className="text-center text-[11px] text-slate-400">
                  {isVi
                    ? 'Nhấn "Bắt Đầu Ghi Âm" để thu giọng nói hoặc cuộc họp và tự động lưu vào máy.'
                    : 'Click "Start Audio Recording" to record voice notes or meetings directly to disk.'}
                </div>
              )}
            </div>
          </div>

          <div>
            {!audioRecActive ? (
              <button
                onClick={handleStartAudioRecording}
                className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <Mic className="w-4 h-4" />
                <span>{isVi ? 'Bắt Đầu Ghi Âm' : 'Start Audio Recording'}</span>
              </button>
            ) : (
              <button
                onClick={handleStopAudioRecording}
                className="w-full py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <Square className="w-4 h-4" />
                <span>
                  {isVi ? `Dừng & Lưu File Ghi Âm (${formatTimer(audioSeconds)})` : `Stop & Save Audio (${formatTimer(audioSeconds)})`}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Captured Media Gallery (Screenshots, Screen Recordings, Audio Clips) */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-2xs p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h4 className="text-sm font-bold text-slate-900">
              {isVi ? `Thư Viện Đã Chụp & Ghi (${items.length})` : `Captured Media Library (${items.length})`}
            </h4>
            <p className="text-xs text-slate-400">
              {isVi
                ? 'Xem trực tiếp ảnh chụp màn hình, phát lại video quay màn hình hoặc nghe lại file ghi âm'
                : 'Preview screenshots, play back screen recordings, or listen to recorded audio clips'}
            </p>
          </div>
          <button
            onClick={loadMediaList}
            className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
            title="Refresh"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>

        {items.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
            {isVi
              ? 'Chưa có ảnh chụp, video hoặc bản ghi âm nào. Hãy dùng 3 công cụ phía trên để bắt đầu!'
              : 'No screenshots, screen recordings, or audio clips yet. Use the 3 studio cards above to capture!'}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {items.map((item) => (
              <div
                key={item.name}
                className="rounded-xl border border-slate-200 bg-slate-50/70 overflow-hidden flex flex-col justify-between"
              >
                <div>
                  {/* Media Player / Image Thumbnail */}
                  <div className="h-44 bg-slate-900 flex items-center justify-center overflow-hidden relative">
                    {item.type === 'screenshot' && (
                      <a href={item.url} target="_blank" rel="noreferrer" className="w-full h-full block">
                        <img src={item.url} alt={item.name} className="w-full h-full object-cover hover:scale-105 transition" />
                      </a>
                    )}
                    {item.type === 'video' && (
                      <video src={item.url} controls className="w-full h-full object-contain" />
                    )}
                    {item.type === 'audio' && (
                      <div className="w-full p-4 flex flex-col items-center justify-center gap-3">
                        <Mic className="w-8 h-8 text-emerald-400" />
                        <audio src={item.url} controls className="w-full" />
                      </div>
                    )}
                    <span className="absolute top-2 left-2 text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-black/70 text-white">
                      {item.type}
                    </span>
                  </div>

                  {/* Metadata */}
                  <div className="p-3">
                    <div className="text-xs font-bold text-slate-900 truncate" title={item.name}>
                      {item.name}
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-400 mt-1">
                      <span>{formatBytes(item.size)}</span>
                      <span>
                        {new Date(item.createdAt).toLocaleString([], {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Actions */}
                <div className="px-3 py-2 bg-white border-t border-slate-200/80 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <a
                      href={item.url}
                      download={item.name}
                      className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold flex items-center gap-1"
                    >
                      <Download className="w-3 h-3" />
                      <span>{isVi ? 'Tải về' : 'Download'}</span>
                    </a>
                    <button
                      onClick={() => handleRevealFolder(item.path)}
                      className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold cursor-pointer"
                    >
                      Finder
                    </button>
                  </div>
                  <button
                    onClick={() => handleDeleteMedia(item.name)}
                    className="p-1.5 rounded-md text-rose-500 hover:bg-rose-50 cursor-pointer"
                    title="Delete"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}


