import React, { useState, useEffect } from 'react';
import {
  Globe,
  ShieldCheck,
  Lock,
  Copy,
  Check,
  ExternalLink,
  Power,
  Download,
  RefreshCw,
  Smartphone,
  Wifi,
} from 'lucide-react';
import type { Lang } from '../i18n';

interface RemoteStatus {
  pinEnabled: boolean;
  port: number;
  cloudflaredInstalled: boolean;
  canAutoInstallCloudflared: boolean;
  tunnelRunning: boolean;
  tunnelUrl: string | null;
  tunnelStartedAt: number | null;
  tunnelError: string | null;
  tailscaleInstalled: boolean;
  tailscaleIp: string | null;
  tailscaleUrl: string | null;
}

export function RemoteAccessPage({
  lang,
  onSecurityUpdated,
  onToast,
}: {
  lang: Lang;
  onSecurityUpdated: () => void;
  onToast: (msg: string, type?: 'ok' | 'err') => void;
}) {
  const isVi = lang === 'vi';
  const [status, setStatus] = useState<RemoteStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [quickPin, setQuickPin] = useState('');
  const [savingPin, setSavingPin] = useState(false);

  const loadStatus = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/remote-access/status');
      const data = await res.json();
      setStatus(data);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStatus();
  }, []);

  const handleSetQuickPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (quickPin.trim().length < 4) {
      onToast(isVi ? 'Mã PIN cần ít nhất 4 ký tự.' : 'PIN must be at least 4 characters.', 'err');
      return;
    }
    setSavingPin(true);
    try {
      const res = await fetch('/api/security/set-pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newPin: quickPin.trim() }),
      });
      const data = await res.json();
      if (data.ok) {
        if (data.token) localStorage.setItem('smartmac_sec_token', data.token);
        setQuickPin('');
        onToast(isVi ? 'Đã bật khóa mã PIN! Giờ bạn có thể bật Truy cập từ xa.' : 'Admin PIN enabled! You can now start Remote Access.');
        onSecurityUpdated();
        await loadStatus();
      } else {
        onToast(data.message || 'Failed to set PIN', 'err');
      }
    } finally {
      setSavingPin(false);
    }
  };

  const handleInstallCloudflared = async () => {
    setInstalling(true);
    onToast(isVi ? 'Đang cài đặt cloudflared qua Homebrew (khoảng 20–40 giây)...' : 'Installing cloudflared via Homebrew...');
    try {
      const res = await fetch('/api/remote-access/install-cloudflared', { method: 'POST' });
      const data = await res.json();
      onToast(data.message, data.ok ? 'ok' : 'err');
      await loadStatus();
    } finally {
      setInstalling(false);
    }
  };

  const handleStartTunnel = async () => {
    setToggling(true);
    try {
      const res = await fetch('/api/remote-access/start', { method: 'POST' });
      const data = await res.json();
      onToast(data.message, data.ok ? 'ok' : 'err');
      await loadStatus();
    } finally {
      setToggling(false);
    }
  };

  const handleStopTunnel = async () => {
    setToggling(true);
    try {
      const res = await fetch('/api/remote-access/stop', { method: 'POST' });
      const data = await res.json();
      onToast(data.message, data.ok ? 'ok' : 'err');
      await loadStatus();
    } finally {
      setToggling(false);
    }
  };

  const copyLink = (url: string) => {
    navigator.clipboard.writeText(url);
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 1800);
  };

  return (
    <div className="max-w-4xl space-y-5">
      {/* Minimal Header Intro */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-orange-50 text-[#F26522] flex items-center justify-center shrink-0">
            <Smartphone className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-sm font-extrabold text-slate-900">
              {isVi ? 'Truy Cập SmartMac Từ Xa (Điện Thoại & Máy Khác)' : 'Remote Access (Phone & Other Devices)'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {isVi
                ? 'Mở bảng điều khiển máy Mac & VPS từ bất kỳ đâu qua kết nối mã hóa — không cần cấu hình Router hay mở port.'
                : 'Access your Mac & VPS dashboard from anywhere over encrypted HTTPS — zero router port-forwarding needed.'}
            </p>
          </div>
        </div>
        <button
          onClick={loadStatus}
          disabled={loading}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{isVi ? 'Kiểm tra' : 'Refresh'}</span>
        </button>
      </div>

      {/* CARD 1: 1-CLICK HTTPS LINK (CLOUDFLARE TUNNEL) */}
      <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-2xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Globe className="w-5 h-5 text-[#F26522]" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {isVi ? 'Cách 1: Tạo Link HTTPS Tạm Thời (1 Click)' : 'Option 1: 1-Click Temporary HTTPS Link'}
              </h3>
              <p className="text-xs text-slate-500">
                {isVi
                  ? 'Dùng Cloudflare Tunnel miễn phí, không cần tạo tài khoản. Dùng xong bấm Tắt là đóng hoàn toàn.'
                  : 'Powered by free Cloudflare Quick Tunnel. No account needed — turn off anytime to close access instantly.'}
              </p>
            </div>
          </div>
          <span
            className={`text-[11px] font-bold px-2.5 py-1 rounded-full ${
              status?.tunnelRunning
                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                : 'bg-slate-100 text-slate-500'
            }`}
          >
            {status?.tunnelRunning ? (isVi ? '● ĐANG MỞ' : '● LIVE') : (isVi ? 'Đang tắt' : 'Offline')}
          </span>
        </div>

        {/* Step 1 Guard: Require Admin PIN before allowing Remote Access */}
        {status && !status.pinEnabled ? (
          <form
            onSubmit={handleSetQuickPin}
            className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-3"
          >
            <div className="flex items-start gap-2.5">
              <Lock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="text-xs">
                <div className="font-bold text-amber-900">
                  {isVi
                    ? 'Bắt buộc: Tạo mã PIN bảo mật trước khi mở Truy cập từ xa'
                    : 'Required: Set an Admin PIN before enabling Remote Access'}
                </div>
                <p className="text-amber-800/80 mt-0.5">
                  {isVi
                    ? 'Để đảm bảo chỉ mình bạn điều khiển được máy khi mở link ra ngoài Internet.'
                    : 'Ensures only you can unlock and control your machine over the remote HTTPS link.'}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                type="password"
                value={quickPin}
                onChange={(e) => setQuickPin(e.target.value)}
                placeholder={isVi ? 'Nhập mã PIN (tối thiểu 4 số)...' : 'Enter new PIN (min 4 chars)...'}
                className="flex-1 min-w-[200px] px-3 py-2 rounded-lg bg-white border border-amber-300 text-xs text-slate-900"
              />
              <button
                type="submit"
                disabled={savingPin}
                className="px-4 py-2 rounded-lg bg-[#F26522] hover:bg-orange-600 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {savingPin ? '...' : isVi ? 'Bật Mã PIN' : 'Enable PIN'}
              </button>
            </div>
          </form>
        ) : status && !status.cloudflaredInstalled ? (
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-600">
              <div className="font-bold text-slate-900">
                {isVi ? 'Cần cài công cụ nhỏ "cloudflared" (1 lần duy nhất)' : 'One-time setup: Install "cloudflared"'}
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-slate-500">brew install cloudflared</div>
            </div>
            {status.canAutoInstallCloudflared && (
              <button
                onClick={handleInstallCloudflared}
                disabled={installing}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1B2537] hover:bg-slate-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{installing ? (isVi ? 'Đang cài...' : 'Installing...') : (isVi ? 'Cài Tự Động' : 'Auto Install')}</span>
              </button>
            )}
          </div>
        ) : status?.tunnelRunning && status.tunnelUrl ? (
          <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-emerald-800">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              <span>
                {isVi
                  ? 'Link HTTPS đang hoạt động (được bảo vệ bằng Admin PIN của bạn):'
                  : 'Encrypted HTTPS link is live (protected by your Admin PIN):'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <code className="flex-1 min-w-[220px] px-3 py-2 rounded-lg bg-white border border-emerald-200 font-mono text-xs text-slate-900 truncate">
                {status.tunnelUrl}
              </code>
              <button
                onClick={() => copyLink(status.tunnelUrl!)}
                className="px-3 py-2 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                {copiedUrl ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedUrl ? 'Copied' : 'Copy'}</span>
              </button>
              <a
                href={status.tunnelUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-2 rounded-lg bg-[#1B2537] hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>{isVi ? 'Mở Link' : 'Open'}</span>
              </a>
              <button
                onClick={handleStopTunnel}
                disabled={toggling}
                className="px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Power className="w-3.5 h-3.5" />
                <span>{isVi ? 'Tắt Ngay' : 'Stop Tunnel'}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between p-4 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-xs text-slate-600">
              {isVi
                ? 'Sẵn sàng! Nhấn nút bên phải để tạo link HTTPS truy cập từ điện thoại hoặc máy khác.'
                : 'Ready! Click the button to create an encrypted HTTPS link for your phone or remote laptop.'}
            </div>
            <button
              onClick={handleStartTunnel}
              disabled={toggling}
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#F26522] hover:bg-orange-600 text-white text-xs font-bold cursor-pointer disabled:opacity-50 shrink-0"
            >
              <Power className="w-3.5 h-3.5" />
              <span>{toggling ? (isVi ? 'Đang khởi tạo...' : 'Starting...') : (isVi ? 'Bật Truy Cập Từ Xa' : 'Start Remote Access')}</span>
            </button>
          </div>
        )}
      </div>

      {/* CARD 2: PRIVATE TAILSCALE MESH VPN (SIMPLE STATUS) */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
            <Wifi className="w-4 h-4" />
          </div>
          <div className="text-xs">
            <div className="font-bold text-slate-900">
              {isVi ? 'Cách 2: Mạng riêng Tailscale (Nếu dùng hàng ngày)' : 'Option 2: Tailscale Private Mesh VPN (Always-On)'}
            </div>
            {status?.tailscaleIp ? (
              <p className="text-emerald-700 font-semibold mt-0.5">
                {isVi ? 'Đã phát hiện Tailscale IP:' : 'Tailscale IP detected:'}{' '}
                <code className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 font-mono">
                  {status.tailscaleIp}
                </code>
              </p>
            ) : (
              <p className="text-slate-500 mt-0.5">
                {isVi
                  ? 'Cài Tailscale miễn phí trên Mac & Điện thoại để kết nối nội bộ siêu nhanh mà không cần link công khai.'
                  : 'Install free Tailscale on Mac & Phone for private WireGuard access without exposing any public URL.'}
              </p>
            )}
          </div>
        </div>
        <a
          href="https://tailscale.com/download"
          target="_blank"
          rel="noopener noreferrer"
          className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1"
        >
          <span>tailscale.com</span>
          <ExternalLink className="w-3 h-3" />
        </a>
      </div>

      {/* CARD 3: INSTALL SMARTMAC AS MOBILE APP (iOS & Android PWA) */}
      <div className="bg-gradient-to-r from-[#1B2537] to-slate-900 text-white p-5 rounded-xl border border-slate-700 shadow-sm space-y-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#F26522]/20 text-[#F26522] flex items-center justify-center shrink-0">
            <Smartphone className="w-5 h-5" />
          </div>
          <div>
            <div className="text-sm font-extrabold">
              {isVi ? 'Cài SmartMac Thành App Điện Thoại (iPhone & Android)' : 'Install SmartMac on iPhone & Android (Mobile App)'}
            </div>
            <p className="text-xs text-slate-300 mt-0.5">
              {isVi
                ? 'Hỗ trợ đầy đủ giao diện Mobile + Thanh điều hướng dưới cùng + Chuyển VM 1 chạm — không cần tải qua App Store.'
                : 'Full mobile-responsive UI with bottom navigation bar and 1-tap VM switching — installs directly to your Home Screen.'}
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="p-3.5 rounded-xl bg-white/5 border border-white/10 space-y-1">
            <div className="font-bold text-amber-300">iPhone / iPad (Safari)</div>
            <ol className="list-decimal list-inside text-slate-300 space-y-1 text-[11px]">
              <li>{isVi ? 'Mở link HTTPS ở trên (hoặc link Tailscale) bằng Safari.' : 'Open the HTTPS link above (or Tailscale URL) in Safari.'}</li>
              <li>{isVi ? 'Nhấn nút Chia sẻ (↑) → chọn "Thêm vào MH chính" (Add to Home Screen).' : 'Tap the Share icon → "Add to Home Screen".'}</li>
              <li>{isVi ? 'Mở icon SmartMac ngoài màn hình chính ở chế độ toàn màn hình!' : 'Launch SmartMac full-screen from your Home Screen!'}</li>
            </ol>
          </div>
          <div className="p-3.5 rounded-xl bg-white/5 border border-white/10 space-y-1">
            <div className="font-bold text-emerald-300">Android (Chrome)</div>
            <ol className="list-decimal list-inside text-slate-300 space-y-1 text-[11px]">
              <li>{isVi ? 'Mở link HTTPS ở trên (hoặc link Tailscale) bằng Chrome.' : 'Open the HTTPS link above (or Tailscale URL) in Chrome.'}</li>
              <li>{isVi ? 'Nhấn menu ⋮ góc trên phải → chọn "Cài đặt ứng dụng" (Install app).' : 'Tap the ⋮ menu → "Install app".'}</li>
              <li>{isVi ? 'SmartMac sẽ xuất hiện như app native với đầy đủ điều khiển Docker & VM.' : 'SmartMac installs as a native-feel app with full Docker & VM controls.'}</li>
            </ol>
          </div>
        </div>
      </div>
    </div>
  );
}
