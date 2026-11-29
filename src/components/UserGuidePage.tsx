import React from 'react';
import {
  BookOpen,
  Box,
  Terminal,
  Server,
  Globe,
  ShieldCheck,
  Bell,
  Keyboard,
  ArrowRight,
  Sparkles,
} from 'lucide-react';
import type { Lang } from '../i18n';

export function UserGuidePage({
  lang,
  onNavigate,
}: {
  lang: Lang;
  onNavigate: (tab: any) => void;
}) {
  const isVi = lang === 'vi';

  const sections = [
    {
      tab: 'docker',
      icon: <Box className="w-5 h-5 text-[#F26522]" />,
      title: isVi ? '1. Docker & Compose (Quản lý Ứng dụng & Bộ cài)' : '1. Docker & Compose Manager',
      summary: isVi
        ? 'Xem toàn bộ ứng dụng Docker đang chạy, theo dõi hiệu năng trực tiếp, tìm kiếm log lỗi và dọn dẹp bộ cài thừa để giải phóng ổ cứng.'
        : 'Inspect running containers, monitor live CPU/RAM/Network metrics, search & filter logs, and batch-delete unused images.',
      tips: isVi
        ? [
            'Tab Containers: Bật/Tắt/Khởi động lại ứng dụng, bấm "Search Logs" để tìm từ khóa hoặc lọc riêng lỗi ERROR / 4xx / 5xx.',
            'Tab Live Metrics: Tự động cập nhật CPU %, RAM %, Network I/O, Disk I/O mỗi 3 giây.',
            'Tab Images: Ảnh có nhãn "Không sử dụng" có thể chọn nhiều cái cùng lúc hoặc bấm "Prune" để dọn sạch nhẹ máy.',
          ]
        : [
            'Containers tab: Start/Stop/Restart apps, click "Search Logs" to filter by keyword, ERROR/WARN, or time range.',
            'Live Metrics tab: Auto-refreshes CPU %, RAM %, Net I/O, Block I/O, and PIDs every 3 seconds.',
            'Images tab: Safely multi-select "Unused" images or click "Prune All Unused Images" to reclaim disk space.',
          ],
    },
    {
      tab: 'terminal',
      icon: <Terminal className="w-5 h-5 text-emerald-600" />,
      title: isVi ? '2. Web Terminal Trực Tiếp (Interactive Shell)' : '2. Interactive Web Terminal',
      summary: isVi
        ? 'Gõ lệnh trực tiếp ngay trên trình duyệt mà không cần mở ứng dụng Terminal rời — hỗ trợ cả máy local lẫn các VM từ xa.'
        : 'Run real shell commands directly in your browser on your local machine or any connected remote VM.',
      tips: isVi
        ? [
            'Nhấn phím Tab để tự hoàn thành lệnh (doc → docker), subcommand (docker + Tab) và đường dẫn thư mục (cd Des + Tab).',
            'Mũi tên ↑ / ↓ xem lại lịch sử lệnh; Ctrl + C (hoặc nút Stop) dừng lệnh đang chạy; Ctrl + L xóa màn hình.',
            'Tự động chặn các lệnh phá hủy nguy hiểm (như rm -rf /) và ghi lịch sử vào Nhật ký Bảo mật.',
          ]
        : [
            'Press Tab to autocomplete commands, docker/git/npm subcommands, and real folder paths.',
            'Use ↑ / ↓ for history, Ctrl + C to stop running commands, and Ctrl + L to clear.',
            'Built-in guardrails block catastrophic commands (like rm -rf /) and audit every execution.',
          ],
    },
    {
      tab: 'vps',
      icon: <Server className="w-5 h-5 text-indigo-600" />,
      title: isVi ? '3. VPS & Remote SSH + Cụm Máy Chủ VM' : '3. Agentless VPS SSH & Multi-VM Cluster',
      summary: isVi
        ? 'Hai cách quản lý server từ xa: chỉ dùng SSH (không cần cài gì lên VPS) hoặc cài Agent bằng Docker cho cụm nhiều VM.'
        : 'Two ways to manage remote servers: zero-install SSH-Only mode or Docker Agent fleet orchestration.',
      tips: isVi
        ? [
            'VPS & Remote SSH: Chỉ cần nhập IP + User + SSH Key là đọc được CPU/RAM/Disk, xem & điều khiển Docker trên VPS.',
            'Cụm Máy Chủ VM: Khi cần theo dõi nhiều server cùng lúc, chạy 1 dòng Docker trên mỗi VM để chuyển node ngay trên thanh đầu trang.',
          ]
        : [
            'VPS & Remote SSH: Enter IP + User + SSH Key to inspect health, control Docker, and run quick SSH commands without opening extra ports.',
            'Multi-VM Cluster: Deploy 1 Docker command per VM to switch nodes seamlessly from the top bar and broadcast commands.',
          ],
    },
    {
      tab: 'remote',
      icon: <Globe className="w-5 h-5 text-sky-600" />,
      title: isVi ? '4. Truy Cập Từ Xa (Điện thoại & Máy khác)' : '4. 1-Click Remote Access',
      summary: isVi
        ? 'Mở bảng điều khiển SmartMac từ điện thoại hoặc máy tính khác qua đường hầm mã hóa HTTPS — không cần cấu hình Router.'
        : 'Open your SmartMac dashboard from your phone or another laptop over encrypted HTTPS with zero port forwarding.',
      tips: isVi
        ? [
            'Bắt buộc bật mã PIN bảo mật trước khi mở Truy cập từ xa.',
            'Dùng xong chỉ cần bấm "Tắt Ngay" để đóng hoàn toàn đường hầm.',
            'Nếu dùng hàng ngày, nên cài thêm Tailscale để kết nối mạng riêng nội bộ.',
          ]
        : [
            'Admin PIN is mandatory before starting a remote tunnel.',
            'Click "Stop Tunnel" anytime to immediately close external access.',
            'For always-on private access, pair with Tailscale Mesh VPN.',
          ],
    },
    {
      tab: 'alerts',
      icon: <Bell className="w-5 h-5 text-amber-600" />,
      title: isVi ? '5. Cảnh Báo Sự Cố Tự Động Qua Gmail' : '5. Automated Gmail Alerts',
      summary: isVi
        ? 'Nhận email báo động tự động khi CPU/RAM/Ổ cứng vượt ngưỡng, Docker container bị dừng, hoặc máy chủ VM bị mất kết nối.'
        : 'Receive automatic Gmail alerts when CPU/RAM/Disk exceeds thresholds, a Docker container stops, or a VM goes offline.',
      tips: isVi
        ? [
            'Kết nối Gmail cực nhanh trong 30 giây bằng Mật khẩu ứng dụng 16 ký tự (bật Xác minh 2 bước → myaccount.google.com/apppasswords → tạo mã cho "SmartMac").',
            'Đặt ngưỡng CPU/RAM/Ổ đĩa, bật báo khi Docker dừng hoặc VM offline, và bấm "Gửi Mail Thử" để kiểm tra ngay.',
          ]
        : [
            'Connect Gmail in 30 seconds using a 16-char Google App Password (enable 2-Step Verification → myaccount.google.com/apppasswords → create for "SmartMac").',
            'Set CPU/RAM/Disk thresholds, Docker Down & VM Offline alerts, and click "Send Test Email" to verify.',
          ],
    },
    {
      tab: 'security',
      icon: <ShieldCheck className="w-5 h-5 text-emerald-600" />,
      title: isVi ? '6. Bảo Mật 6 Lớp & Nhật Ký Audit' : '6. 6-Layer Security & Audit Trail',
      summary: isVi
        ? 'Mặc định chỉ chạy trên 127.0.0.1 (chặn web ngoài tấn công), hỗ trợ khóa Admin PIN chống dò mật khẩu và lưu nhật ký mọi thao tác nhạy cảm.'
        : 'Loopback-only binding, Anti-CSRF/DNS-Rebinding protection, SHA-256 Admin PIN with brute-force lockout, and real-time audit trail.',
      tips: isVi
        ? [
            'Bật mã PIN quản trị trong trang Bảo mật để đạt Điểm Bảo Mật 100%.',
            'Mọi lệnh xóa container, xóa image, chạy SSH, chạy Terminal đều được ghi lại trong bảng Audit Log.',
          ]
        : [
            'Enable Admin PIN to reach a 100% Security Score.',
            'Every Docker removal, SSH command, and Terminal execution is logged in the Audit Trail.',
          ],
    },
  ];

  return (
    <div className="max-w-5xl space-y-5">
      {/* Hero Banner */}
      <div className="bg-[#1B2537] text-white p-6 rounded-2xl shadow-sm space-y-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#F26522] flex items-center justify-center">
            <BookOpen className="w-5 h-5 text-white" />
          </div>
          <div>
            <h2 className="text-base font-extrabold">
              {isVi ? 'Hướng Dẫn Sử Dụng SmartMac (Quickstart & README)' : 'SmartMac User Guide & Quickstart Docs'}
            </h2>
            <p className="text-xs text-slate-300">
              {isVi
                ? 'Tất cả những gì bạn cần biết để làm chủ máy Mac, Docker, Terminal và hệ thống VPS từ xa.'
                : 'Everything you need to manage your Mac, Docker Compose stacks, Web Terminal, and remote VPS servers.'}
            </p>
          </div>
        </div>

        {/* 3-Step Quickstart */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 text-xs">
          <div className="p-3 rounded-xl bg-white/10 border border-white/10">
            <div className="font-bold text-amber-300">
              {isVi ? 'Bước 1: Bật Bảo Mật PIN' : 'Step 1: Enable Admin PIN'}
            </div>
            <p className="text-slate-300 mt-1">
              {isVi
                ? 'Vào "Bảo mật & Nhật ký" đặt mã PIN 4–6 số để khóa bảng điều khiển.'
                : 'Open "Security & Audit" to set a 4–6 digit Admin PIN.'}
            </p>
          </div>
          <div className="p-3 rounded-xl bg-white/10 border border-white/10">
            <div className="font-bold text-emerald-300">
              {isVi ? 'Bước 2: Quản Lý Docker & Terminal' : 'Step 2: Manage Docker & Terminal'}
            </div>
            <p className="text-slate-300 mt-1">
              {isVi
                ? 'Theo dõi Container, Search Logs, dọn Image thừa và gõ lệnh bằng phím Tab.'
                : 'Monitor containers, search logs, clean unused images, and run commands with Tab autocomplete.'}
            </p>
          </div>
          <div className="p-3 rounded-xl bg-white/10 border border-white/10">
            <div className="font-bold text-sky-300">
              {isVi ? 'Bước 3: Kết Nối VPS & Cảnh Báo' : 'Step 3: Connect VPS & Alerts'}
            </div>
            <p className="text-slate-300 mt-1">
              {isVi
                ? 'Thêm VPS qua SSH, bật Truy cập từ xa HTTPS hoặc bật Cảnh báo Gmail tự động.'
                : 'Add VPS servers over SSH, enable 1-click HTTPS Remote Access, or set up Gmail Alerts.'}
            </p>
          </div>
        </div>
      </div>

      {/* Feature Guide Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {sections.map((sec) => (
          <div key={sec.tab} className="bg-white p-5 rounded-xl border border-slate-200 shadow-2xs flex flex-col justify-between space-y-3">
            <div className="space-y-2.5">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-center shrink-0">
                  {sec.icon}
                </div>
                <h3 className="text-sm font-extrabold text-slate-900">{sec.title}</h3>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">{sec.summary}</p>
              <ul className="space-y-1.5 text-xs text-slate-600 list-disc pl-4">
                {sec.tips.map((tip, i) => (
                  <li key={i}>{tip}</li>
                ))}
              </ul>
            </div>

            <div className="pt-2 border-t border-slate-100 flex justify-end">
              <button
                onClick={() => onNavigate(sec.tab)}
                className="text-xs font-bold text-[#F26522] hover:underline flex items-center gap-1 cursor-pointer"
              >
                <span>{isVi ? 'Mở trang này ngay' : 'Open this page'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Keyboard Shortcuts & Tips */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-2xs space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <Keyboard className="w-4 h-4 text-[#F26522]" />
          <span>{isVi ? 'Mẹo & Phím Tắt Nhanh' : 'Useful Tips & Shortcuts'}</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <div className="font-mono font-bold text-slate-900">Tab (Web Terminal)</div>
            <div className="text-slate-500 mt-0.5">{isVi ? 'Tự hoàn thành lệnh & thư mục' : 'Autocomplete commands & paths'}</div>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <div className="font-mono font-bold text-slate-900">Ctrl + C / Ctrl + D</div>
            <div className="text-slate-500 mt-0.5">{isVi ? 'Dừng lệnh đang chạy / Gửi EOF' : 'Stop running process / Send EOF'}</div>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <div className="font-mono font-bold text-slate-900">{isVi ? 'Kéo mép Sidebar' : 'Drag Sidebar Edge'}</div>
            <div className="text-slate-500 mt-0.5">{isVi ? 'Chỉnh độ rộng hoặc nhấp đúp để reset' : 'Resize width or double-click to reset'}</div>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-start gap-2">
            <Sparkles className="w-4 h-4 text-[#F26522] shrink-0 mt-0.5" />
            <div>
              <div className="font-bold text-slate-900">{isVi ? 'Chuyển máy ở thanh trên' : 'Top Node Switcher'}</div>
              <div className="text-slate-500 mt-0.5">{isVi ? '1 click đổi qua lại Local & VM' : '1-click switch Local & remote VMs'}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
