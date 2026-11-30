# SmartMac (`smartmac-agent`) — Open-Source DevOps & Multi-VM Command Center

<p align="center">
  <img src="public/logo.svg" alt="SmartMac Logo" width="88" height="88" />
</p>

**SmartMac** là trung tâm điều khiển **DevOps, Docker, Cụm Nhiều Máy Chủ VM & Máy Tính Cá Nhân** mã nguồn mở (**macOS, Linux, Windows, Docker, Mobile PWA**). Chỉ với **1 ứng dụng duy nhất**, bạn có thể thay thế đồng thời Dozzle + Uptime Kuma + SSH client + Resource Monitor mà cực nhẹ (**~1–2% CPU**).

---

## ✨ Tính năng nổi bật

| Nhóm tính năng | Chi tiết |
| :--- | :--- |
| **🌐 Multi-VM Cluster (Zero-Port Auto-Join)** | Thêm bất kỳ Linux VPS / VM nào bằng **1 dòng lệnh Docker — không cần IP public, không cần mở port**. Chuyển **toàn bộ ứng dụng** qua lại giữa Local ↔ từng VM chỉ bằng 1 click ngay trên thanh đầu trang. |
| **🔄 Tự động cập nhật cụm VM (Auto-Update)** | Các VM Agent tự kiểm tra & pull `211020/smartmac-agent:latest` mỗi 30 phút (hoặc bấm **1-click "Cập nhật Tất Cả VM"** ngay trên giao diện — không cần SSH từng máy). |
| **🐳 Docker & Compose (Kiểu Dozzle)** | Danh sách Containers theo Compose Stack, **Bảng Live Metrics** (CPU/RAM/Net I/O/Disk I/O), **Log Explorer** tìm kiếm + lọc `ERROR/WARN/INFO/4xx-5xx` + `Live 3s`, xóa hàng loạt & **Prune Images thừa** tự động nhận diện `inUse`. |
| **📡 Uptime & SSL Monitor (Kiểu Uptime Kuma)** | Giám sát HTTP/HTTPS mỗi 60 giây, thanh nhịp tim 40 ticks xanh/đỏ, biểu đồ độ trễ (ms) và tự động đếm ngày hết hạn chứng chỉ **TLS/SSL**. |
| **💻 Web Terminal Tương Tác** | Terminal real-time qua WebSocket với **Tab Autocomplete** thật (lệnh + đường dẫn + subcommand `docker`/`git`/`npm`/`kubectl`), giữ nguyên `cwd`, `Ctrl+C`/`Ctrl+D`, và chặn lệnh hủy diệt (`rm -rf /`, `mkfs`, fork bomb). |
| **🔔 Cảnh báo sự cố qua Email (Zero-Setup)** | Gửi email HTML chẩn đoán sự cố tức thì (kèm nguyên nhân gợi ý + 20 dòng log cuối) khi CPU/RAM/Disk quá ngưỡng hoặc Container bị tắt — chạy ngay qua SmartMac Relay hoặc Gmail App Password. |
| **📱 Bản Mobile (iPhone & Android PWA)** | Giao diện tối ưu cho điện thoại với thanh điều hướng dưới cùng (Bottom Nav), slide-over drawer, cài trực tiếp lên màn hình chính từ Safari/Chrome. |
| **🛡️ 6 Lớp Bảo Mật & Admin PIN** | Loopback-only mặc định, khóa **Admin PIN (SHA-256 + khóa 60s sau 5 lần sai)**, Session 24h + Revoke All, Anti-CSRF/DNS-Rebinding, `execFile` chống Command Injection, Audit Log thời gian thực. |
| **🖥️ Hệ thống cá nhân & Tiện ích** | Giám sát CPU/RAM/Disk/Mạng real-time, Ứng dụng & Tiến trình, Trình duyệt File & Code Editor nhanh, Agentless VPS SSH, 1-Click Remote Access (Cloudflare Tunnel / Tailscale), Light & Dark Mode, Tiếng Việt / English. |

---

## 🚀 1. Deploy làm Cloud Master Server (Khuyên dùng cho Multi-VM)

Chạy 1 container làm **Master Server** trên Cloud VPS của bạn (Docker Hub multi-arch `amd64` + `arm64`):

```bash
docker rm -f smartmac-master 2>/dev/null; docker pull 211020/smartmac-agent:latest && \
docker run -d --name smartmac-master --restart unless-stopped \
  -p 4000:4000 \
  -e HOST=0.0.0.0 \
  -e SMARTMAC_NODE_NAME="$(hostname)" \
  -v smartmac_master_data:/app/data \
  -v /var/run/docker.sock:/var/run/docker.sock \
  211020/smartmac-agent:latest
```

> **Lưu ý khi chạy Cloud Master:**
> 1. Mở giao diện web → vào **Bảo mật & Nhật ký (Security & Audit)** → **bật ngay Admin PIN**.
> 2. Volume `smartmac_master_data:/app/data` lưu toàn bộ cấu hình (Admin PIN, Hub Token, Uptime Monitors, Alert Rules, VPS) bền vững qua mọi lần nâng cấp container.
> 3. Nếu đặt sau Nginx / Caddy / Cloudflare, hãy bật WebSocket upgrade cho `/ws` và `/ws/terminal`.

---

## 🔗 2. Thêm các VM khác vào Cụm (Zero-Port — 1 Dòng Lệnh)

Không cần mở port 4000, không cần cấu hình Firewall hay IP public:
1. Trên SmartMac Master, vào **Cụm Nhiều Máy Chủ (Multi-VM Cluster) → + Kết Nối VM Mới → Auto-Join 1-Dòng**.
2. Copy lệnh hiển thị sẵn (đã gắn sẵn `SMARTMAC_HUB_TOKEN` riêng của bạn) và dán vào bất kỳ Linux VM / VPS nào có Docker.
3. Sau ~5 giây, VM sẽ tự động xuất hiện với **đúng tên server thật** trên thanh **CHUYỂN MÁY CHỦ** ở đầu trang.
4. **Tự động cập nhật:** Khi bạn push code mới lên GitHub (CI/CD tự build `211020/smartmac-agent:latest`), các VM sẽ tự pull & cập nhật nền mỗi 30 phút — hoặc bấm nút **"Cập nhật Tất Cả VM"** ngay trên giao diện!

---

## 💻 3. Cài trên Máy Tính Cá Nhân (macOS / Linux / Windows)

### Cài nhanh 1 dòng lệnh (macOS & Linux)
```bash
curl -fsSL https://raw.githubusercontent.com/ngohoang211020/smartmac-agent/main/install.sh | bash
```
Lần sau chỉ cần gõ `smartmac` để khởi chạy tại `http://127.0.0.1:4000`.

### Cài ứng dụng Desktop macOS (`/Applications/SmartMac.app`)
```bash
cd ~/.smartmac-agent
npm run desktop:install
```
*(Gỡ cài đặt: `npm run desktop:uninstall`)*

### Trên Windows 10 / 11 (PowerShell)
```powershell
irm https://raw.githubusercontent.com/ngohoang211020/smartmac-agent/main/install.ps1 | iex
```

---

## 📱 4. Cài thành App trên Điện Thoại (iPhone & Android)

1. Mở link Cloud Master HTTPS của bạn (hoặc bật **Truy cập từ xa 1-Click** bằng Cloudflare Tunnel / Tailscale).
2. **iPhone (Safari):** Bấm nút Chia sẻ (↑) → **Thêm vào MH chính (Add to Home Screen)**.
3. **Android (Chrome):** Bấm menu `⋮` → **Cài đặt ứng dụng (Install app)**.

---

## 🛠️ 5. Phát triển & Kiểm thử (Dành cho Lập trình viên)

```bash
git clone https://github.com/ngohoang211020/smartmac-agent.git
cd smartmac-agent
npm install

npm run dev        # Dev mode (Frontend: :5173 | Backend: :4000)
npx tsc --noEmit   # Kiểm tra TypeScript toàn dự án
npm run build      # Build production (dist/ + dist-server/)
npm test           # Chạy Unit Tests (Node built-in test runner)
```

---

## 📦 Lưu trữ dữ liệu (Zero-Database)

SmartMac **không cần cài cơ sở dữ liệu ngoài** — toàn bộ cấu hình lưu gọn dưới dạng file JSON bảo mật `chmod 0600` trong `SMARTMAC_DATA_DIR` (mặc định `/app/data` trong Docker hoặc thư mục chạy app):
- `.local-security.json` (Admin PIN hash SHA-256)
- `.local-hub-token.json` (Mã phòng Auto-Join Multi-VM)
- `.local-uptime-monitors.json` (Danh sách Uptime & SSL monitors)
- `.local-alerts.json` (Cấu hình & luật cảnh báo email)
- `.local-cluster-nodes.json`, `.local-vps-servers.json`, `.local-agent-config.json`

---

## Giấy phép
Mã nguồn mở theo giấy phép **MIT License**.
