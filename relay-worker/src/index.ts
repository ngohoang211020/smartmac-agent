export interface Env {
  BREVO_API_KEY: string;
  SENDER_EMAIL: string; // Verified sender email in your Brevo account (e.g. alerts@yourdomain.com or your Gmail verified in Brevo)
  SENDER_NAME?: string;
  RELAY_ACCESS_KEY?: string; // Optional shared key if you want private relay
}

interface AlertPayload {
  to: string;
  severity?: 'critical' | 'warning' | 'info';
  rule?: string;
  hostname?: string;
  headline?: string;
  details?: Array<{ label: string; value: string }>;
  cpuLoad?: number;
  ramPercent?: number;
  diskPercent?: number;
  rootCause?: string;
  recentLogs?: string;
  quickTip?: string;
}

// Lightweight per-isolate rate limiter (anti-spam protection)
const rateBucket = new Map<string, { count: number; resetAt: number }>();
const HOUR_MS = 60 * 60 * 1000;

function checkRateLimit(key: string, maxPerHour: number): boolean {
  const now = Date.now();
  const entry = rateBucket.get(key);
  if (!entry || now > entry.resetAt) {
    rateBucket.set(key, { count: 1, resetAt: now + HOUR_MS });
    return true;
  }
  if (entry.count >= maxPerHour) return false;
  entry.count += 1;
  return true;
}

function escapeHtml(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderSmartMacAlertHtml(p: AlertPayload): string {
  const severity = p.severity === 'critical' || p.severity === 'warning' ? p.severity : 'info';
  const palette =
    severity === 'critical'
      ? { badgeBg: '#FEE2E2', badgeText: '#B91C1C', accent: '#EF4444', label: 'CRITICAL ALERT' }
      : severity === 'warning'
      ? { badgeBg: '#FEF3C7', badgeText: '#B45309', accent: '#F59E0B', label: 'WARNING ALERT' }
      : { badgeBg: '#E0F2FE', badgeText: '#0369A1', accent: '#0EA5E9', label: 'MONITORING TEST' };

  const details = Array.isArray(p.details) ? p.details.slice(0, 8) : [];
  const rowsHtml = details
    .map(
      (d) => `
      <tr>
        <td style="padding:10px 14px;border-bottom:1px solid #E2E8F0;color:#64748B;font-size:12px;font-weight:700;width:34%;text-transform:uppercase;">${escapeHtml(String(d.label || '').slice(0, 40))}</td>
        <td style="padding:10px 14px;border-bottom:1px solid #E2E8F0;color:#0F172A;font-size:13px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">${escapeHtml(String(d.value || '').slice(0, 180))}</td>
      </tr>`
    )
    .join('');

  const metricsHtml =
    typeof p.cpuLoad === 'number'
      ? `
      <table width="100%" cellpadding="0" cellspacing="0" style="margin-top:16px;border-collapse:separate;border-spacing:8px 0;">
        <tr>
          <td style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;padding:12px;text-align:center;">
            <div style="font-size:10px;font-weight:700;color:#64748B;text-transform:uppercase;">CPU Load</div>
            <div style="font-size:18px;font-weight:800;color:#0F172A;margin-top:4px;">${Number(p.cpuLoad).toFixed(1)}%</div>
          </td>
          <td style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;padding:12px;text-align:center;">
            <div style="font-size:10px;font-weight:700;color:#64748B;text-transform:uppercase;">RAM Usage</div>
            <div style="font-size:18px;font-weight:800;color:#4338CA;margin-top:4px;">${Number(p.ramPercent ?? 0).toFixed(1)}%</div>
          </td>
          <td style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;padding:12px;text-align:center;">
            <div style="font-size:10px;font-weight:700;color:#64748B;text-transform:uppercase;">Disk Used</div>
            <div style="font-size:18px;font-weight:800;color:#F26522;margin-top:4px;">${Number(p.diskPercent ?? 0).toFixed(1)}%</div>
          </td>
        </tr>
      </table>`
      : '';

  const rootCauseHtml = p.rootCause
    ? `
      <div style="margin-top:16px;padding:12px 14px;background:#FFF7ED;border:1px solid #FED7AA;border-left:4px solid #F26522;border-radius:10px;font-size:12px;color:#7C2D12;">
        <div style="font-size:10px;font-weight:800;color:#C2410C;text-transform:uppercase;margin-bottom:4px;">Probable Root Cause</div>
        <div style="line-height:1.5;">${escapeHtml(String(p.rootCause).slice(0, 400))}</div>
      </div>`
    : '';

  const logsHtml = p.recentLogs
    ? `
      <div style="margin-top:14px;">
        <div style="font-size:10px;font-weight:800;color:#475569;text-transform:uppercase;margin-bottom:6px;">Recent Logs / Diagnostics</div>
        <pre style="margin:0;padding:12px 14px;background:#0B1120;border:1px solid #1E293B;border-radius:10px;color:#A7F3D0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;line-height:1.45;white-space:pre-wrap;word-break:break-word;">${escapeHtml(String(p.recentLogs).slice(-2000))}</pre>
      </div>`
    : '';

  const tipHtml = p.quickTip
    ? `
      <div style="margin-top:16px;padding:12px 14px;background:#0F172A;border-radius:10px;color:#E2E8F0;font-size:12px;">
        <div style="font-size:10px;font-weight:700;color:#FB923C;text-transform:uppercase;margin-bottom:4px;">Recommended Quick Action</div>
        <code style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;color:#6EE7B7;">${escapeHtml(String(p.quickTip).slice(0, 220))}</code>
      </div>`
    : '';

  return `<!doctype html>
<html>
<body style="margin:0;padding:24px;background:#F1F5F9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0F172A;">
  <table width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;background:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #E2E8F0;">
    <tr>
      <td style="background:#1B2537;padding:20px 24px;border-bottom:4px solid ${palette.accent};">
        <table width="100%" cellpadding="0" cellspacing="0">
          <tr>
            <td>
              <span style="font-size:18px;font-weight:900;color:#FFFFFF;">Smart<span style="color:#F26522;">Mac</span></span>
              <span style="font-size:10px;font-weight:700;color:#94A3B8;margin-left:8px;text-transform:uppercase;">Alert Relay</span>
            </td>
            <td align="right">
              <span style="display:inline-block;padding:5px 10px;border-radius:999px;background:${palette.badgeBg};color:${palette.badgeText};font-size:11px;font-weight:800;">${palette.label}</span>
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:24px;">
        <div style="font-size:12px;font-weight:700;color:#F26522;text-transform:uppercase;">${escapeHtml(String(p.rule || 'System Alert').slice(0, 80))}</div>
        <h2 style="margin:6px 0 14px 0;font-size:18px;line-height:1.4;color:#0F172A;">${escapeHtml(String(p.headline || 'SmartMac Alert Notification').slice(0, 220))}</h2>
        ${rowsHtml ? `<table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #E2E8F0;border-radius:10px;overflow:hidden;border-collapse:collapse;">${rowsHtml}</table>` : ''}
        ${metricsHtml}
        ${rootCauseHtml}
        ${logsHtml}
        ${tipHtml}
      </td>
    </tr>
    <tr>
      <td style="background:#F8FAFC;padding:14px 24px;border-top:1px solid #E2E8F0;font-size:11px;color:#64748B;text-align:center;">
        Sent via <strong>SmartMac Alert Relay</strong> • Host: ${escapeHtml(String(p.hostname || 'SmartMac').slice(0, 60))}
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/health')) {
      return jsonResponse({
        ok: true,
        service: 'smartmac-alert-relay',
        provider: 'brevo',
        configured: Boolean(env.BREVO_API_KEY && env.SENDER_EMAIL),
      });
    }

    if (request.method === 'POST' && url.pathname === '/api/send-alert') {
      if (!env.BREVO_API_KEY || !env.SENDER_EMAIL) {
        return jsonResponse({ ok: false, message: 'Relay server missing BREVO_API_KEY or SENDER_EMAIL secret.' }, 500);
      }

      if (env.RELAY_ACCESS_KEY) {
        const provided = request.headers.get('x-relay-key') || '';
        if (provided !== env.RELAY_ACCESS_KEY) {
          return jsonResponse({ ok: false, message: 'Unauthorized relay access key' }, 401);
        }
      }

      let payload: AlertPayload;
      try {
        payload = (await request.json()) as AlertPayload;
      } catch {
        return jsonResponse({ ok: false, message: 'Invalid JSON payload' }, 400);
      }

      const to = String(payload.to || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
        return jsonResponse({ ok: false, message: 'Invalid recipient email address' }, 400);
      }

      const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';
      if (!checkRateLimit(`ip:${clientIp}`, 30) || !checkRateLimit(`to:${to}`, 20)) {
        return jsonResponse({ ok: false, message: 'Rate limit exceeded (max 20 alerts/hour per email).' }, 429);
      }

      const severityLabel = (payload.severity || 'info').toUpperCase();
      const subject = `[SmartMac ${severityLabel}] ${String(payload.rule || 'System Alert').slice(0, 80)}`;
      const htmlContent = renderSmartMacAlertHtml(payload);

      const brevoRes = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': env.BREVO_API_KEY,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          sender: {
            name: env.SENDER_NAME || 'SmartMac DevOps Alerts',
            email: env.SENDER_EMAIL,
          },
          to: [{ email: to }],
          subject,
          htmlContent,
        }),
      });

      if (!brevoRes.ok) {
        const errText = await brevoRes.text();
        return jsonResponse({ ok: false, message: `Brevo API error (${brevoRes.status}): ${errText.slice(0, 200)}` }, 502);
      }

      return jsonResponse({ ok: true, message: `Alert email sent via SmartMac Brevo Relay to ${to}` });
    }

    return jsonResponse({ ok: false, message: 'Not found' }, 404);
  },
};
