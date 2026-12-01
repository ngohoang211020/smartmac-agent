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
  private resultWaiters = new Map<string, Array<(res: { ok: boolean; output: string }) => void>>();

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
        const payload = {
          ok: Boolean(body.ok),
          output: String(body.output || '').slice(0, 256000),
        };
        this.results.set(body.cmdId, {
          ...payload,
          finishedAt: Date.now(),
        });
        const waiters = this.resultWaiters.get(body.cmdId);
        if (waiters && waiters.length > 0) {
          this.resultWaiters.delete(body.cmdId);
          for (const resolve of waiters) {
            try {
              resolve(payload);
            } catch {
              // ignore
            }
          }
        }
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

    // 6. Master UI polls for command result (supports ?wait=1 long-poll up to 4s)
    if (request.method === 'GET' && url.pathname.startsWith('/hub/result/')) {
      const cmdId = decodeURIComponent(url.pathname.slice('/hub/result/'.length));
      const res = this.results.get(cmdId);
      if (res) {
        return jsonResponse({ ready: true, ok: res.ok, output: res.output });
      }
      if (url.searchParams.get('wait') === '1') {
        const waited = await new Promise<{ ok: boolean; output: string } | null>((resolve) => {
          let settled = false;
          const finish = (val: { ok: boolean; output: string } | null) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve(val);
          };
          const waiter = (val: { ok: boolean; output: string }) => finish(val);
          const list = this.resultWaiters.get(cmdId) || [];
          list.push(waiter);
          this.resultWaiters.set(cmdId, list);

          const timer = setTimeout(() => {
            const current = this.resultWaiters.get(cmdId);
            if (current) {
              const next = current.filter((w) => w !== waiter);
              if (next.length > 0) this.resultWaiters.set(cmdId, next);
              else this.resultWaiters.delete(cmdId);
            }
            finish(null);
          }, 4000);
        });
        if (waited) {
          return jsonResponse({ ready: true, ok: waited.ok, output: waited.output });
        }
      }
      return jsonResponse({ ready: false });
    }

    return jsonResponse({ ok: false, message: 'Unknown hub endpoint' }, 404);
  }
}

interface AlertPayload {
  to: string;
  subject?: string;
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
  logsTitle?: string;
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

function stripAnsi(text: string): string {
  return String(text || '')
    .replace(/\r\n?/g, '\n')
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
    .replace(/(?:\x1b\[|\x9b)[0-9;?]*[ -/]*[@-~]/g, '')
    .replace(/\x1b[@-Z\\-_]/g, '')
    .replace(/\[(?:0|3[0-79]|4[0-79]|9[0-7]|10[0-7]|\d{1,3}(?:;\d{1,3})+)m(?!\])/g, '')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '');
}

function cleanLogsForEmail(raw: string, maxLines = 8, maxLineLen = 160, maxTotalChars = 1400): string {
  const cleanedRaw = stripAnsi(raw).trim();
  if (!cleanedRaw || cleanedRaw === '(No container logs captured)') return '';

  const cleaned = cleanedRaw
    .split('\n')
    .map((line) => line.replace(/[ \t]{2,}/g, ' ').trim())
    .filter((line) => Boolean(line) && line !== '(No container logs captured)');

  if (cleaned.length === 0) return '';

  const deduped: string[] = [];
  let repeatCount = 1;
  for (let i = 0; i < cleaned.length; i++) {
    const cur = cleaned[i];
    const next = cleaned[i + 1];
    if (next === cur) {
      repeatCount += 1;
      continue;
    }
    deduped.push(repeatCount > 1 ? `${cur} (×${repeatCount})` : cur);
    repeatCount = 1;
  }

  const errorRegex =
    /(fatal|error|exception|caused by|panic|oom|out of memory|killed|eaddrinuse|econnrefused|permission denied|segfault|unhandled)/i;

  let selected: string[];
  if (deduped.length <= maxLines) {
    selected = deduped;
  } else {
    const tailStart = deduped.length - maxLines;
    const earlierErrorIndices: number[] = [];
    for (let i = 0; i < tailStart; i++) {
      if (errorRegex.test(deduped[i])) {
        earlierErrorIndices.push(i);
      }
    }

    if (earlierErrorIndices.length > 0 && maxLines >= 3) {
      const keepErrIndices = earlierErrorIndices.slice(-Math.min(4, maxLines - 2));
      const remainingTailSlots = Math.max(1, maxLines - keepErrIndices.length - 1);
      const tailSlice = deduped.slice(deduped.length - remainingTailSlots);
      selected = [...keepErrIndices.map((idx) => deduped[idx]), '···', ...tailSlice];
    } else {
      selected = deduped.slice(-maxLines);
    }
  }

  const truncatedLines = selected.map((line) =>
    line.length > maxLineLen ? `${line.slice(0, maxLineLen - 1)}…` : line
  );

  while (truncatedLines.length > 1 && truncatedLines.join('\n').length > maxTotalChars) {
    truncatedLines.shift();
    if (truncatedLines[0] === '···' && truncatedLines.length > 1) {
      truncatedLines.shift();
    }
  }

  let joined = truncatedLines.join('\n');
  if (joined.length > maxTotalChars) {
    joined = `${joined.slice(0, maxTotalChars - 1)}…`;
  }
  return joined;
}

function localizeRuleLabel(rule?: string): string {
  const raw = stripAnsi(String(rule || '')).trim();
  if (!raw) return 'Cảnh báo hệ thống';
  const exactMap: Record<string, string> = {
    'Docker Container Down': 'Container Docker đã dừng',
    'VM Node Offline': 'Máy chủ VM mất kết nối',
    'Alert Channel Verification': 'Kiểm tra kênh cảnh báo',
    'System Alert': 'Cảnh báo hệ thống',
  };
  if (exactMap[raw]) return exactMap[raw];
  if (/^Disk\s*>=\s*/i.test(raw)) {
    return raw.replace(/^Disk\s*>=\s*/i, 'Ổ đĩa sắp đầy (>= ') + ')';
  }
  if (/^CPU\s*>=\s*/i.test(raw)) {
    return raw.replace(/^CPU\s*>=\s*/i, 'CPU quá tải (>= ') + ')';
  }
  if (/^RAM\s*>=\s*/i.test(raw)) {
    return raw.replace(/^RAM\s*>=\s*/i, 'RAM sắp đầy (>= ') + ')';
  }
  return raw;
}

function localizeDetailLabel(label?: string): string {
  const raw = stripAnsi(String(label || '')).trim();
  const map: Record<string, string> = {
    Host: 'Máy chủ',
    Target: 'Đối tượng',
    Status: 'Trạng thái',
    'Detected At': 'Thời điểm',
    Delivery: 'Kênh gửi',
    Thresholds: 'Ngưỡng cảnh báo',
    'Docker Watch': 'Theo dõi Docker',
    'VM Offline Alert': 'Báo VM mất kết nối',
    Cooldown: 'Chống spam',
  };
  return map[raw] || raw;
}

function getMetricColor(val?: number): string {
  const n = Number(val ?? 0);
  if (n >= 90) return '#DC2626';
  if (n >= 75) return '#D97706';
  return '#0F172A';
}

function renderSmartMacAlertHtml(p: AlertPayload): string {
  const severity = p.severity === 'critical' || p.severity === 'warning' ? p.severity : 'info';
  const palette =
    severity === 'critical'
      ? {
          badgeBg: '#FEF2F2',
          badgeText: '#B91C1C',
          badgeBorder: '#FECACA',
          accent: '#DC2626',
          label: 'KHẨN CẤP',
          causeBg: '#FEF2F2',
          causeBorder: '#FCA5A5',
          causeTitle: '#991B1B',
          causeText: '#7F1D1D',
        }
      : severity === 'warning'
      ? {
          badgeBg: '#FFFBEB',
          badgeText: '#B45309',
          badgeBorder: '#FDE68A',
          accent: '#D97706',
          label: 'CẢNH BÁO',
          causeBg: '#FFFBEB',
          causeBorder: '#FCD34D',
          causeTitle: '#92400E',
          causeText: '#78350F',
        }
      : {
          badgeBg: '#F0F9FF',
          badgeText: '#0369A1',
          badgeBorder: '#BAE6FD',
          accent: '#0284C7',
          label: 'KIỂM TRA',
          causeBg: '#F0F9FF',
          causeBorder: '#7DD3FC',
          causeTitle: '#075985',
          causeText: '#0C4A6E',
        };

  const localizedRule = localizeRuleLabel(p.rule);
  const headline = stripAnsi(String(p.headline || 'Thông báo cảnh báo từ SmartMac')).trim().slice(0, 220);

  const rootCauseClean = p.rootCause ? stripAnsi(String(p.rootCause)).trim().slice(0, 400) : '';
  const rootCauseHtml = rootCauseClean
    ? `
      <div style="margin-bottom:16px;padding:12px 14px;background:${palette.causeBg};border:1px solid ${palette.causeBorder};border-left:4px solid ${palette.accent};border-radius:10px;font-size:13px;color:${palette.causeText};">
        <div style="font-size:10px;font-weight:800;letter-spacing:0.5px;color:${palette.causeTitle};text-transform:uppercase;margin-bottom:4px;">NGUYÊN NHÂN DỰ ĐOÁN</div>
        <div style="line-height:1.55;">${escapeHtml(rootCauseClean)}</div>
      </div>`
    : '';

  const details = Array.isArray(p.details) ? p.details.slice(0, 8) : [];
  const rowsHtml = details
    .map((d, idx, arr) => {
      const borderBottom = idx === arr.length - 1 ? 'none' : '1px solid #F1F5F9';
      const labelVi = localizeDetailLabel(d.label).slice(0, 40);
      const valClean = stripAnsi(String(d.value || '')).slice(0, 180);
      return `
      <tr>
        <td style="padding:9px 14px;border-bottom:${borderBottom};color:#64748B;font-size:12px;font-weight:600;width:32%;vertical-align:top;">${escapeHtml(labelVi)}</td>
        <td style="padding:9px 14px;border-bottom:${borderBottom};color:#0F172A;font-size:13px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;word-break:break-word;">${escapeHtml(valClean)}</td>
      </tr>`;
    })
    .join('');

  const detailsHtml = rowsHtml
    ? `
      <table width="100%" cellpadding="0" cellspacing="0" style="background:#FFFFFF;border:1px solid #E2E8F0;border-radius:10px;overflow:hidden;border-collapse:collapse;">
        ${rowsHtml}
      </table>`
    : '';

  const metricsHtml =
    typeof p.cpuLoad === 'number'
      ? `
      <table width="100%" cellpadding="0" cellspacing="0" style="margin-top:14px;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;border-collapse:collapse;">
        <tr>
          <td width="33.33%" style="padding:10px 12px;text-align:center;border-right:1px solid #E2E8F0;">
            <div style="font-size:10px;font-weight:700;color:#64748B;text-transform:uppercase;letter-spacing:0.4px;">CPU</div>
            <div style="font-size:16px;font-weight:800;color:${getMetricColor(p.cpuLoad)};margin-top:3px;">${Number(p.cpuLoad).toFixed(1)}%</div>
          </td>
          <td width="33.33%" style="padding:10px 12px;text-align:center;border-right:1px solid #E2E8F0;">
            <div style="font-size:10px;font-weight:700;color:#64748B;text-transform:uppercase;letter-spacing:0.4px;">RAM</div>
            <div style="font-size:16px;font-weight:800;color:${getMetricColor(p.ramPercent)};margin-top:3px;">${Number(p.ramPercent ?? 0).toFixed(1)}%</div>
          </td>
          <td width="33.33%" style="padding:10px 12px;text-align:center;">
            <div style="font-size:10px;font-weight:700;color:#64748B;text-transform:uppercase;letter-spacing:0.4px;">Ổ đĩa</div>
            <div style="font-size:16px;font-weight:800;color:${getMetricColor(p.diskPercent)};margin-top:3px;">${Number(p.diskPercent ?? 0).toFixed(1)}%</div>
          </td>
        </tr>
      </table>`
      : '';

  const cleanedLogs = p.recentLogs ? cleanLogsForEmail(String(p.recentLogs)) : '';
  const logsTitle = stripAnsi(String(p.logsTitle || 'Log gần nhất')).trim().slice(0, 60) || 'Log gần nhất';
  const logsHtml = cleanedLogs
    ? `
      <div style="margin-top:16px;">
        <div style="font-size:11px;font-weight:700;color:#475569;text-transform:uppercase;letter-spacing:0.4px;margin-bottom:6px;">${escapeHtml(logsTitle)}</div>
        <pre style="margin:0;padding:12px 14px;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;color:#334155;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11.5px;line-height:1.55;white-space:pre-wrap;word-break:break-word;overflow-x:auto;">${escapeHtml(cleanedLogs)}</pre>
      </div>`
    : '';

  const quickTipClean = p.quickTip ? stripAnsi(String(p.quickTip)).trim().slice(0, 220) : '';
  const tipHtml = quickTipClean
    ? `
      <div style="margin-top:14px;padding:11px 14px;background:#F1F5F9;border:1px solid #E2E8F0;border-radius:10px;">
        <div style="font-size:10px;font-weight:800;color:#475569;text-transform:uppercase;letter-spacing:0.4px;margin-bottom:4px;">GỢI Ý XỬ LÝ NHANH</div>
        <code style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:#0F172A;word-break:break-word;">${escapeHtml(quickTipClean)}</code>
      </div>`
    : '';

  const hostnameClean = stripAnsi(String(p.hostname || 'SmartMac')).trim().slice(0, 60) || 'SmartMac';

  return `<!doctype html>
<html>
<body style="margin:0;padding:20px 12px;background:#F8FAFC;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0F172A;">
  <table width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#FFFFFF;border-radius:14px;overflow:hidden;border:1px solid #E2E8F0;border-top:4px solid ${palette.accent};">
    <tr>
      <td style="background:#FFFFFF;padding:16px 22px;border-bottom:1px solid #F1F5F9;">
        <table width="100%" cellpadding="0" cellspacing="0">
          <tr>
            <td>
              <span style="font-size:17px;font-weight:900;color:#0F172A;letter-spacing:-0.3px;">Smart<span style="color:#F26522;">Mac</span></span>
              <span style="font-size:11px;font-weight:600;color:#64748B;margin-left:8px;">Giám sát hệ thống</span>
            </td>
            <td align="right">
              <span style="display:inline-block;padding:4px 10px;border-radius:999px;background:${palette.badgeBg};color:${palette.badgeText};border:1px solid ${palette.badgeBorder};font-size:11px;font-weight:800;letter-spacing:0.3px;">${palette.label}</span>
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:20px 22px;">
        <div style="font-size:11px;font-weight:800;color:${palette.accent};text-transform:uppercase;letter-spacing:0.5px;">${escapeHtml(localizedRule)}</div>
        <h2 style="margin:6px 0 16px 0;font-size:19px;font-weight:800;line-height:1.35;color:#0F172A;">${escapeHtml(headline)}</h2>
        ${rootCauseHtml}
        ${detailsHtml}
        ${metricsHtml}
        ${logsHtml}
        ${tipHtml}
      </td>
    </tr>
    <tr>
      <td style="background:#F8FAFC;padding:12px 22px;border-top:1px solid #F1F5F9;font-size:11px;color:#64748B;text-align:center;">
        SmartMac · Cảnh báo tự động · Máy chủ: ${escapeHtml(hostnameClean)}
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
        return jsonResponse({ ok: false, message: 'Địa chỉ email người nhận không hợp lệ' }, 400);
      }

      const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';
      if (!checkRateLimit(`ip:${clientIp}`, 30) || !checkRateLimit(`to:${to}`, 20)) {
        return jsonResponse({ ok: false, message: 'Vượt quá giới hạn gửi cảnh báo (tối đa 20 email/giờ).' }, 429);
      }

      const customSubject = stripAnsi(String(payload.subject || '')).trim().slice(0, 140);
      const sevVi =
        payload.severity === 'critical' ? 'Khẩn cấp' : payload.severity === 'warning' ? 'Cảnh báo' : 'Kiểm tra';
      const localizedRule = localizeRuleLabel(payload.rule).slice(0, 80);
      const hostSuffix = payload.hostname ? ` — ${stripAnsi(String(payload.hostname)).trim().slice(0, 40)}` : '';
      const subject = customSubject || `[SmartMac · ${sevVi}] ${localizedRule}${hostSuffix}`;

      const html = renderSmartMacAlertHtml(payload);
      const from = env.SENDER_EMAIL || 'SmartMac <onboarding@resend.dev>';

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
        return jsonResponse({ ok: false, message: `Lỗi Resend API (${resendRes.status}): ${errText.slice(0, 200)}` }, 502);
      }

      return jsonResponse({ ok: true, message: `Đã gửi email cảnh báo tới ${to}` });
    }

    return jsonResponse({ ok: false, message: 'Not found' }, 404);
  },
};
