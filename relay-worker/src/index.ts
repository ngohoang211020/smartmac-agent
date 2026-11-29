export interface Env {
  RESEND_API_KEY: string;
  SENDER_EMAIL?: string; // Optional verified domain email (defaults to "SmartMac Alerts <onboarding@resend.dev>")
  RELAY_ACCESS_KEY?: string; // Optional shared key if you want private relay
  HUB_ROOM: DurableObjectNamespace;
}

interface HubNodeRecord {
  nodeId: string;
  name: string;
  hostname: string;
  platform: string;
  arch: string;
  cpuLoad: number;
  ramPercent: number;
  diskPercent: number;
  dockerCount: number;
  dockerRunning: number;
  containers: any[];
  images: any[];
  snapshot?: any;
  lastSeen: number;
}

interface HubPendingCmd {
  cmdId: string;
  nodeId: string;
  kind: 'exec' | 'docker_action' | 'http_proxy';
  command?: string;
  containerId?: string;
  action?: string;
  method?: string;
  path?: string;
  body?: string;
  createdAt: number;
}

export class SmartMacHubRoom {
  private nodes = new Map<string, HubNodeRecord>();
  private pendingCmds = new Map<string, HubPendingCmd[]>();
  private results = new Map<string, { ok: boolean; output: string; finishedAt: number }>();

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    // 1. VM Agent heartbeat (every 5s) -> updates telemetry & picks up queued commands
    if (request.method === 'POST' && url.pathname === '/hub/heartbeat') {
      const body = (await request.json()) as Partial<HubNodeRecord>;
      const nodeId = String(body.nodeId || body.hostname || 'vm').slice(0, 64);
      this.nodes.set(nodeId, {
        nodeId,
        name: String(body.name || body.hostname || nodeId).slice(0, 64),
        hostname: String(body.hostname || nodeId).slice(0, 64),
        platform: String(body.platform || 'linux').slice(0, 40),
        arch: String(body.arch || 'x64').slice(0, 20),
        cpuLoad: Number(body.cpuLoad) || 0,
        ramPercent: Number(body.ramPercent) || 0,
        diskPercent: Number(body.diskPercent) || 0,
        dockerCount: Number(body.dockerCount) || 0,
        dockerRunning: Number(body.dockerRunning) || 0,
        containers: Array.isArray(body.containers) ? body.containers.slice(0, 80) : [],
        images: Array.isArray(body.images) ? body.images.slice(0, 80) : [],
        snapshot: body.snapshot && typeof body.snapshot === 'object' ? body.snapshot : undefined,
        lastSeen: Date.now(),
      });

      const queue = this.pendingCmds.get(nodeId) || [];
      this.pendingCmds.delete(nodeId);
      return jsonResponse({ ok: true, commands: queue });
    }

    // 2. VM Agent posts back command result
    if (request.method === 'POST' && url.pathname === '/hub/result') {
      const body = (await request.json()) as { cmdId?: string; ok?: boolean; output?: string };
      if (body.cmdId) {
        this.results.set(body.cmdId, {
          ok: Boolean(body.ok),
          output: String(body.output || '').slice(0, 256000),
          finishedAt: Date.now(),
        });
        // Prune old results > 5m
        const cutoff = Date.now() - 5 * 60 * 1000;
        for (const [k, v] of this.results.entries()) {
          if (v.finishedAt < cutoff) this.results.delete(k);
        }
      }
      return jsonResponse({ ok: true });
    }

    // 3. Master UI fetches all auto-joined VMs in this room
    if (request.method === 'GET' && url.pathname === '/hub/nodes') {
      const now = Date.now();
      const list = Array.from(this.nodes.values()).map((n) => ({
        ...n,
        online: now - n.lastSeen < 22000,
        viaHub: true,
      }));
      return jsonResponse({ ok: true, nodes: list });
    }

    // 4. Master UI removes an offline VM from the room
    if (request.method === 'DELETE' && url.pathname.startsWith('/hub/nodes/')) {
      const nodeId = decodeURIComponent(url.pathname.slice('/hub/nodes/'.length));
      this.nodes.delete(nodeId);
      this.pendingCmds.delete(nodeId);
      return jsonResponse({ ok: true });
    }

    // 5. Master UI queues a command / Docker action for a reverse-connected VM
    if (request.method === 'POST' && url.pathname === '/hub/command') {
      const body = (await request.json()) as Partial<HubPendingCmd>;
      const nodeId = String(body.nodeId || '');
      if (!nodeId || !this.nodes.has(nodeId)) {
        return jsonResponse({ ok: false, message: 'VM node not found in hub room' }, 404);
      }
      const cmdId = `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const entry: HubPendingCmd = {
        cmdId,
        nodeId,
        kind:
          body.kind === 'docker_action'
            ? 'docker_action'
            : body.kind === 'http_proxy'
            ? 'http_proxy'
            : 'exec',
        command: body.command,
        containerId: body.containerId,
        action: body.action,
        method: body.method,
        path: body.path,
        body: typeof body.body === 'string' ? body.body.slice(0, 64000) : undefined,
        createdAt: Date.now(),
      };
      const existing = this.pendingCmds.get(nodeId) || [];
      existing.push(entry);
      this.pendingCmds.set(nodeId, existing);
      return jsonResponse({ ok: true, cmdId });
    }

    // 6. Master UI polls for command result
    if (request.method === 'GET' && url.pathname.startsWith('/hub/result/')) {
      const cmdId = decodeURIComponent(url.pathname.slice('/hub/result/'.length));
      const res = this.results.get(cmdId);
      if (!res) return jsonResponse({ ready: false });
      return jsonResponse({ ready: true, ok: res.ok, output: res.output });
    }

    return jsonResponse({ ok: false, message: 'Unknown hub endpoint' }, 404);
  }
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
        provider: 'resend',
        hubEnabled: Boolean(env.HUB_ROOM),
        configured: Boolean(env.RESEND_API_KEY),
      });
    }

    // Route all /hub/* traffic to the private Durable Object room keyed by x-hub-token
    if (url.pathname.startsWith('/hub/')) {
      const token = (request.headers.get('x-hub-token') || '').trim();
      if (!token || token.length < 12) {
        return jsonResponse({ ok: false, message: 'Missing or invalid x-hub-token (min 12 chars)' }, 401);
      }
      const id = env.HUB_ROOM.idFromName(token);
      const stub = env.HUB_ROOM.get(id);
      return stub.fetch(request);
    }

    if (request.method === 'POST' && url.pathname === '/api/send-alert') {
      if (!env.RESEND_API_KEY) {
        return jsonResponse({ ok: false, message: 'Relay server missing RESEND_API_KEY secret.' }, 500);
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
      const html = renderSmartMacAlertHtml(payload);
      const from = env.SENDER_EMAIL || 'SmartMac Alerts <onboarding@resend.dev>';

      const resendRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from,
          to: [to],
          subject,
          html,
        }),
      });

      if (!resendRes.ok) {
        const errText = await resendRes.text();
        return jsonResponse({ ok: false, message: `Resend API error (${resendRes.status}): ${errText.slice(0, 200)}` }, 502);
      }

      return jsonResponse({ ok: true, message: `Alert email sent via SmartMac Resend Relay to ${to}` });
    }

    return jsonResponse({ ok: false, message: 'Not found' }, 404);
  },
};
