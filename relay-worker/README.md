# SmartMac Alert Relay (Cloudflare Worker + Resend)

Service relay nhỏ gọn giúp **bạn làm nguồn gửi email cảnh báo duy nhất** cho người dùng SmartMac (miễn phí 3.000 mail/tháng từ Resend + 100.000 request/ngày từ Cloudflare Workers).

## Deploy trong 1 phút (3 bước)

### Bước 1: Lấy Resend API Key miễn phí
1. Đăng nhập tại https://resend.com → **API Keys → Create API Key**.
2. Chọn quyền **Sending access** → copy key `re_...`.

### Bước 2: Lưu Secret & Deploy lên Cloudflare Worker
```bash
cd relay-worker
npm install
npx wrangler login
npx wrangler secret put RESEND_API_KEY   # dán key re_...
# (Tùy chọn nếu bạn đã verify domain riêng trên Resend):
# npx wrangler secret put SENDER_EMAIL   # vd: SmartMac Alerts <alerts@yourdomain.com>
npx wrangler deploy
```

### Bước 3: Dùng trong SmartMac
Copy link Worker vừa deploy (`https://smartmac-alert-relay.<subdomain>.workers.dev`) dán vào mục **SmartMac Relay** trong trang **Cảnh báo Gmail** (hoặc set làm mặc định trong `server/services/alerts.ts`).
