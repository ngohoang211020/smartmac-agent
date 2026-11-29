# SmartMac Alert Relay (Cloudflare Worker + Brevo)

Service relay nhỏ gọn giúp **bạn làm nguồn gửi email cảnh báo duy nhất** cho tất cả người dùng SmartMac open-source (miễn phí 300 mail/ngày từ Brevo + 100.000 request/ngày từ Cloudflare Workers — **không cần mua domain**).

## Deploy trong 2 phút (3 bước)

### Bước 1: Lấy Brevo API Key miễn phí
1. Đăng ký miễn phí tại https://app.brevo.com (xác nhận email đăng ký là sender luôn).
2. Vào **Settings → SMTP & API → API Keys → Generate a new API key** → copy key `xkeysib-...`.

### Bước 2: Lưu Secret lên Cloudflare Worker
```bash
cd relay-worker
npm install
npx wrangler login
npx wrangler secret put BREVO_API_KEY   # dán key xkeysib-...
npx wrangler secret put SENDER_EMAIL    # dán email bạn đã đăng ký Brevo
```

### Bước 3: Deploy!
```bash
npx wrangler deploy
```
Cloudflare sẽ trả về link Worker dạng `https://smartmac-alert-relay.<subdomain>.workers.dev`.
Dán link đó vào mục **SmartMac Alert Relay** (hoặc set biến `SMARTMAC_DEFAULT_ALERT_RELAY_URL` trong `server/services/alerts.ts`) để mọi user tải SmartMac về chỉ cần nhập đúng 1 ô Email là nhận cảnh báo ngay!
