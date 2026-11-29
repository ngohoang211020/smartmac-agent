import fs from 'fs/promises';
import path from 'path';
import { getSystemSnapshot } from './system.js';
import { getTopProcesses } from './processes.js';
import { listLocalDockerContainers, getLocalDockerLogs, pollAllClusterNodes } from './cluster.js';
import { loadConfig, sendGmailMessage } from './social.js';
import { recordAuditEvent } from '../security.js';

const DATA_DIR = process.env.SMARTMAC_DATA_DIR || process.cwd();
const ALERTS_CONFIG_PATH = path.join(DATA_DIR, '.local-alerts.json');
export const DEFAULT_ALERT_RELAY_URL =
  process.env.SMARTMAC_ALERT_RELAY_URL || 'https://smartmac-alert-relay.hoanggg2110.workers.dev';

export interface AlertRuleConfig {
  enabled: boolean;
  deliveryMode: 'relay' | 'gmail';
  relayUrl: string;
  recipientEmail: string;
  cooldownMinutes: number;
  cpuThreshold: number; // e.g. 85 (%)
  ramThreshold: number; // e.g. 90 (%)
  diskThreshold: number; // e.g. 90 (%)
  alertOnDockerDown: boolean;
  watchedContainers: string[]; // empty = watch all containers that transition/are exited
  alertOnVmOffline: boolean;
}

export interface AlertHistoryEntry {
  id: string;
  timestamp: string;
  rule: string;
  severity: 'critical' | 'warning' | 'info';
  message: string;
  emailSent: boolean;
  emailError?: string;
}

const DEFAULT_CONFIG: AlertRuleConfig = {
  enabled: false,
  deliveryMode: DEFAULT_ALERT_RELAY_URL ? 'relay' : 'gmail',
  relayUrl: DEFAULT_ALERT_RELAY_URL,
  recipientEmail: '',
  cooldownMinutes: 15,
  cpuThreshold: 85,
  ramThreshold: 90,
  diskThreshold: 90,
  alertOnDockerDown: true,
  watchedContainers: [],
  alertOnVmOffline: true,
};

let alertHistory: AlertHistoryEntry[] = [];
const lastTriggeredByKey = new Map<string, number>();
let monitorTimer: NodeJS.Timeout | null = null;

export async function loadAlertConfig(): Promise<AlertRuleConfig> {
  try {
    const raw = await fs.readFile(ALERTS_CONFIG_PATH, 'utf-8');
    return { ...DEFAULT_CONFIG, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export async function saveAlertConfig(partial: Partial<AlertRuleConfig>): Promise<AlertRuleConfig> {
  const current = await loadAlertConfig();
  const next: AlertRuleConfig = {
    enabled: Boolean(partial.enabled ?? current.enabled),
    deliveryMode: partial.deliveryMode === 'relay' || partial.deliveryMode === 'gmail' ? partial.deliveryMode : current.deliveryMode,
    relayUrl: String(partial.relayUrl ?? current.relayUrl ?? DEFAULT_ALERT_RELAY_URL).trim(),
    recipientEmail: String(partial.recipientEmail ?? current.recipientEmail).trim(),
    cooldownMinutes: Math.max(1, Math.min(1440, Number(partial.cooldownMinutes ?? current.cooldownMinutes) || 15)),
    cpuThreshold: Math.max(10, Math.min(100, Number(partial.cpuThreshold ?? current.cpuThreshold) || 85)),
    ramThreshold: Math.max(10, Math.min(100, Number(partial.ramThreshold ?? current.ramThreshold) || 90)),
    diskThreshold: Math.max(10, Math.min(100, Number(partial.diskThreshold ?? current.diskThreshold) || 90)),
    alertOnDockerDown: Boolean(partial.alertOnDockerDown ?? current.alertOnDockerDown),
    watchedContainers: Array.isArray(partial.watchedContainers)
      ? partial.watchedContainers.map((s) => String(s).trim()).filter(Boolean)
      : current.watchedContainers,
    alertOnVmOffline: Boolean(partial.alertOnVmOffline ?? current.alertOnVmOffline),
  };
  await fs.writeFile(ALERTS_CONFIG_PATH, JSON.stringify(next, null, 2), { encoding: 'utf-8', mode: 0o600 });
  recordAuditEvent('system', 'update_alert_rules', next.enabled ? 'enabled' : 'disabled', 'ok', next.recipientEmail);
  return next;
}

export function getAlertHistory(limit = 50): AlertHistoryEntry[] {
  return alertHistory.slice(0, limit);
}

function recordAlert(entry: Omit<AlertHistoryEntry, 'id' | 'timestamp'>) {
  alertHistory.unshift({
    id: `alert-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    ...entry,
  });
  if (alertHistory.length > 100) alertHistory.length = 100;
}

async function resolveRecipient(cfg: AlertRuleConfig): Promise<string> {
  if (cfg.recipientEmail) return cfg.recipientEmail;
  const socialCfg = await loadConfig();
  return socialCfg.gmail?.email || '';
}

function escapeHtml(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function diagnoseDockerRootCause(status: string, logLines: string[]): string {
  const joined = logLines.join('\n');
  const firstErrLine = logLines
    .slice()
    .reverse()
    .find((l) => /(fatal|error|exception|panic|oom|killed|eaddrinuse|econnrefused|denied|cannot)/i.test(l));

  if (/Exited\s*\(137\)/i.test(status) || /out of memory|oomkilled/i.test(joined)) {
    return 'Exit 137 (SIGKILL / OOM): Container was forcefully killed (either exceeded its RAM limit or was killed by OS/Docker Desktop). Consider increasing memory limit or checking recent logs.';
  }
  if (/Exited\s*\(143\)/i.test(status)) {
    return 'Exit 143 (SIGTERM): Container received a graceful stop signal (manual stop, docker compose down, or host restart).';
  }
  if (/Exited\s*\(0\)/i.test(status)) {
    return 'Exit 0 (Clean Exit): The container main process exited normally without a crash code.';
  }
  if (/eaddrinuse|address already in use/i.test(joined)) {
    return `Port Conflict: Another service is already listening on the required port.${firstErrLine ? ` Log: "${firstErrLine.slice(0, 140)}"` : ''}`;
  }
  if (/econnrefused|connection refused/i.test(joined)) {
    return `Dependency Unreachable: Container failed to connect to a required database/service.${firstErrLine ? ` Log: "${firstErrLine.slice(0, 140)}"` : ''}`;
  }
  if (/permission denied|eacces/i.test(joined)) {
    return `Permission Error: Missing read/write permissions on mounted volume or config.${firstErrLine ? ` Log: "${firstErrLine.slice(0, 140)}"` : ''}`;
  }
  if (firstErrLine) {
    return `Application Error Detected: "${firstErrLine.slice(0, 180)}"`;
  }
  return `Container stopped with status "${status}". Review the recent logs below for startup or runtime errors.`;
}

function buildRichAlertHtml(params: {
  severity: 'critical' | 'warning' | 'info';
  rule: string;
  hostname: string;
  headline: string;
  details: Array<{ label: string; value: string }>;
  cpuLoad?: number;
  ramPercent?: number;
  diskPercent?: number;
  rootCause?: string;
  recentLogs?: string;
  quickTip?: string;
}): string {
  const palette =
    params.severity === 'critical'
      ? { badgeBg: '#FEE2E2', badgeText: '#B91C1C', accent: '#EF4444', label: 'CRITICAL ALERT' }
      : params.severity === 'warning'
      ? { badgeBg: '#FEF3C7', badgeText: '#B45309', accent: '#F59E0B', label: 'WARNING ALERT' }
      : { badgeBg: '#E0F2FE', badgeText: '#0369A1', accent: '#0EA5E9', label: 'MONITORING TEST' };

  const rowsHtml = params.details
    .map(
      (d) => `
      <tr>
        <td style="padding:10px 14px;border-bottom:1px solid #E2E8F0;color:#64748B;font-size:12px;font-weight:700;width:34%;text-transform:uppercase;">${escapeHtml(d.label)}</td>
        <td style="padding:10px 14px;border-bottom:1px solid #E2E8F0;color:#0F172A;font-size:13px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">${escapeHtml(d.value)}</td>
      </tr>`
    )
    .join('');

  const metricsHtml =
    typeof params.cpuLoad === 'number'
      ? `
      <table width="100%" cellpadding="0" cellspacing="0" style="margin-top:16px;border-collapse:separate;border-spacing:8px 0;">
        <tr>
          <td style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;padding:12px;text-align:center;">
            <div style="font-size:10px;font-weight:700;color:#64748B;text-transform:uppercase;">CPU Load</div>
            <div style="font-size:18px;font-weight:800;color:#0F172A;margin-top:4px;">${params.cpuLoad}%</div>
          </td>
          <td style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;padding:12px;text-align:center;">
            <div style="font-size:10px;font-weight:700;color:#64748B;text-transform:uppercase;">RAM Usage</div>
            <div style="font-size:18px;font-weight:800;color:#4338CA;margin-top:4px;">${params.ramPercent ?? 0}%</div>
          </td>
          <td style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;padding:12px;text-align:center;">
            <div style="font-size:10px;font-weight:700;color:#64748B;text-transform:uppercase;">Disk Used</div>
            <div style="font-size:18px;font-weight:800;color:#F26522;margin-top:4px;">${params.diskPercent ?? 0}%</div>
          </td>
        </tr>
      </table>`
      : '';

  const rootCauseHtml = params.rootCause
    ? `
      <div style="margin-top:16px;padding:12px 14px;background:#FFF7ED;border:1px solid #FED7AA;border-left:4px solid #F26522;border-radius:10px;font-size:12px;color:#7C2D12;">
        <div style="font-size:10px;font-weight:800;color:#C2410C;text-transform:uppercase;margin-bottom:4px;">Probable Root Cause</div>
        <div style="line-height:1.5;">${escapeHtml(params.rootCause)}</div>
      </div>`
    : '';

  const logsHtml = params.recentLogs
    ? `
      <div style="margin-top:14px;">
        <div style="font-size:10px;font-weight:800;color:#475569;text-transform:uppercase;margin-bottom:6px;">Recent Logs / Diagnostics (Tail)</div>
        <pre style="margin:0;padding:12px 14px;background:#0B1120;border:1px solid #1E293B;border-radius:10px;color:#A7F3D0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;line-height:1.45;white-space:pre-wrap;word-break:break-word;overflow-x:auto;">${escapeHtml(params.recentLogs.slice(-2400))}</pre>
      </div>`
    : '';

  const tipHtml = params.quickTip
    ? `
      <div style="margin-top:16px;padding:12px 14px;background:#0F172A;border-radius:10px;color:#E2E8F0;font-size:12px;">
        <div style="font-size:10px;font-weight:700;color:#FB923C;text-transform:uppercase;margin-bottom:4px;">Recommended Quick Action</div>
        <code style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;color:#6EE7B7;">${escapeHtml(params.quickTip)}</code>
      </div>`
    : '';

  return `<!doctype html>
<html>
<body style="margin:0;padding:24px;background:#F1F5F9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0F172A;">
  <table width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;background:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #E2E8F0;box-shadow:0 6px 24px rgba(15,23,42,0.06);">
    <tr>
      <td style="background:#1B2537;padding:20px 24px;border-bottom:4px solid ${palette.accent};">
        <table width="100%" cellpadding="0" cellspacing="0">
          <tr>
            <td>
              <span style="font-size:18px;font-weight:900;color:#FFFFFF;letter-spacing:-0.3px;">Smart<span style="color:#F26522;">Mac</span></span>
              <span style="font-size:10px;font-weight:700;color:#94A3B8;margin-left:8px;text-transform:uppercase;">DevOps Alerting</span>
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
        <div style="font-size:12px;font-weight:700;color:#F26522;text-transform:uppercase;letter-spacing:0.4px;">${escapeHtml(params.rule)}</div>
        <h2 style="margin:6px 0 14px 0;font-size:18px;line-height:1.4;color:#0F172A;">${escapeHtml(params.headline)}</h2>
        <table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #E2E8F0;border-radius:10px;overflow:hidden;border-collapse:collapse;">
          ${rowsHtml}
        </table>
        ${metricsHtml}
        ${rootCauseHtml}
        ${logsHtml}
        ${tipHtml}
      </td>
    </tr>
    <tr>
      <td style="background:#F8FAFC;padding:14px 24px;border-top:1px solid #E2E8F0;font-size:11px;color:#64748B;text-align:center;">
        Sent automatically by <strong>SmartMac DevOps Monitor</strong> • Host: ${escapeHtml(params.hostname)} • ${escapeHtml(new Date().toLocaleString())}
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function dispatchAlertEmail(
  cfg: AlertRuleConfig,
  to: string,
  subject: string,
  body: string,
  structured: {
    severity: 'critical' | 'warning' | 'info';
    rule: string;
    hostname: string;
    headline: string;
    details: Array<{ label: string; value: string }>;
    cpuLoad?: number;
    ramPercent?: number;
    diskPercent?: number;
    rootCause?: string;
    recentLogs?: string;
    quickTip?: string;
  }
): Promise<{ ok: boolean; message: string }> {
  const activeRelayUrl = (cfg.relayUrl || DEFAULT_ALERT_RELAY_URL || '').trim().replace(/\/$/, '');
  if (cfg.deliveryMode === 'relay') {
    if (!activeRelayUrl) {
      return {
        ok: false,
        message: 'SmartMac Alert Relay URL is not set yet. Deploy relay-worker/ and paste your Worker URL.',
      };
    }
    try {
      const res = await fetch(`${activeRelayUrl}/api/send-alert`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to, ...structured }),
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        return { ok: false, message: data.message || `Relay HTTP ${res.status}` };
      }
      return { ok: true, message: data.message || `Sent via SmartMac Relay to ${to}` };
    } catch (err: any) {
      return { ok: false, message: `Relay unreachable: ${err?.message || err}` };
    }
  }

  const html = buildRichAlertHtml(structured);
  return sendGmailMessage(to, subject, body, html);
}

export async function sendTestAlertEmail(recipientOverride?: string): Promise<{ ok: boolean; message: string }> {
  const cfg = await loadAlertConfig();
  const to = (recipientOverride || '').trim() || (await resolveRecipient(cfg));
  if (!to) {
    return {
      ok: false,
      message: 'Please enter a recipient email address first.',
    };
  }
  const snap = await getSystemSnapshot();
  const mainDisk = snap.disks[0];
  const subject = `[SmartMac Test] Monitoring Active on ${snap.hostname}`;
  const body = [
    `SmartMac DevOps Alerting Test`,
    `Host: ${snap.hostname}`,
    `CPU Load: ${snap.cpu.currentLoad}% (Threshold: ${cfg.cpuThreshold}%)`,
    `RAM Usage: ${snap.memory.usagePercent}% (Threshold: ${cfg.ramThreshold}%)`,
    `Docker Down Alert: ${cfg.alertOnDockerDown ? 'ON' : 'OFF'}`,
    `VM Offline Alert: ${cfg.alertOnVmOffline ? 'ON' : 'OFF'}`,
  ].join('\n');

  const res = await dispatchAlertEmail(cfg, to, subject, body, {
    severity: 'info',
    rule: 'Alert Channel Verification',
    hostname: snap.hostname,
    headline: `SmartMac monitoring is connected and active on ${snap.hostname}`,
    details: [
      { label: 'Host', value: snap.hostname },
      { label: 'Delivery', value: cfg.deliveryMode === 'relay' ? 'SmartMac Brevo Relay' : 'Direct Gmail' },
      { label: 'Thresholds', value: `CPU ≥ ${cfg.cpuThreshold}% • RAM ≥ ${cfg.ramThreshold}% • Disk ≥ ${cfg.diskThreshold}%` },
      { label: 'Docker Watch', value: cfg.alertOnDockerDown ? (cfg.watchedContainers.length ? cfg.watchedContainers.join(', ') : 'All containers') : 'Disabled' },
      { label: 'VM Offline Alert', value: cfg.alertOnVmOffline ? 'Enabled' : 'Disabled' },
      { label: 'Cooldown', value: `${cfg.cooldownMinutes} minute(s)` },
    ],
    cpuLoad: snap.cpu.currentLoad,
    ramPercent: snap.memory.usagePercent,
    diskPercent: mainDisk?.usePercent ?? 0,
    quickTip: 'Open http://127.0.0.1:4545 → Kết nối & Bảo mật → Cảnh báo Gmail to customize rules.',
  });

  recordAlert({
    rule: 'test_alert',
    severity: 'info',
    message: `Test alert email to ${to} (${cfg.deliveryMode})`,
    emailSent: res.ok,
    emailError: res.ok ? undefined : res.message,
  });
  return res;
}

export async function evaluateAlertRules(forceSend = false): Promise<{
  checkedAt: string;
  triggered: Array<{ key: string; rule: string; severity: 'critical' | 'warning'; message: string; emailSent: boolean }>;
}> {
  const cfg = await loadAlertConfig();
  const checkedAt = new Date().toISOString();
  if (!cfg.enabled && !forceSend) {
    return { checkedAt, triggered: [] };
  }

  const findings: Array<{
    key: string;
    rule: string;
    severity: 'critical' | 'warning';
    message: string;
    target: string;
    statusDetail: string;
    rootCause?: string;
    recentLogs?: string;
    quickTip?: string;
  }> = [];

  let hostName = 'Local Host';
  let latestCpu: number | undefined;
  let latestRam: number | undefined;
  let latestDisk: number | undefined;

  // 1. Hardware thresholds (CPU, RAM, Disk)
  try {
    const snap = await getSystemSnapshot();
    hostName = snap.hostname;
    latestCpu = snap.cpu.currentLoad;
    latestRam = snap.memory.usagePercent;
    latestDisk = snap.disks[0]?.usePercent ?? 0;

    if (snap.cpu.currentLoad >= cfg.cpuThreshold || snap.memory.usagePercent >= cfg.ramThreshold) {
      const topProcs = await getTopProcesses(5).catch(() => ({ list: [] as any[] }));
      const procSummary = (topProcs.list || [])
        .slice(0, 5)
        .map((p: any) => `PID ${p.pid} | ${p.name} | CPU ${p.cpu}% | MEM ${p.mem}%`)
        .join('\n');
      const topOne = topProcs.list?.[0];

      if (snap.cpu.currentLoad >= cfg.cpuThreshold) {
        findings.push({
          key: 'cpu_high',
          rule: `CPU >= ${cfg.cpuThreshold}%`,
          severity: 'warning',
          target: snap.hostname,
          statusDetail: `${snap.cpu.currentLoad}% (limit ${cfg.cpuThreshold}%)`,
          message: `${snap.hostname}: CPU load is ${snap.cpu.currentLoad}% (threshold ${cfg.cpuThreshold}%)`,
          rootCause: topOne
            ? `Top CPU consumer: "${topOne.name}" (PID ${topOne.pid}) using ${topOne.cpu}% CPU.`
            : 'High CPU utilization detected across active processes.',
          recentLogs: procSummary || undefined,
          quickTip: 'Open SmartMac → Ứng dụng & Tiến trình to inspect or terminate runaway processes.',
        });
      }
      if (snap.memory.usagePercent >= cfg.ramThreshold) {
        findings.push({
          key: 'ram_high',
          rule: `RAM >= ${cfg.ramThreshold}%`,
          severity: 'warning',
          target: snap.hostname,
          statusDetail: `${snap.memory.usagePercent}% (limit ${cfg.ramThreshold}%)`,
          message: `${snap.hostname}: RAM usage is ${snap.memory.usagePercent}% (threshold ${cfg.ramThreshold}%)`,
          rootCause: topOne
            ? `Heavy memory pressure. Top active process: "${topOne.name}" (${topOne.mem}% RAM).`
            : 'System memory usage exceeded threshold.',
          recentLogs: procSummary || undefined,
          quickTip: 'Check Docker Live Metrics or Applications to free memory.',
        });
      }
    }
    const mainDisk = snap.disks[0];
    if (mainDisk && mainDisk.usePercent >= cfg.diskThreshold) {
      findings.push({
        key: 'disk_high',
        rule: `Disk >= ${cfg.diskThreshold}%`,
        severity: 'critical',
        target: mainDisk.mount,
        statusDetail: `${mainDisk.usePercent}% full (limit ${cfg.diskThreshold}%)`,
        message: `${snap.hostname}: Disk (${mainDisk.mount}) is ${mainDisk.usePercent}% full (threshold ${cfg.diskThreshold}%)`,
        rootCause: `Primary volume "${mainDisk.mount}" has very little free space remaining (often caused by old Docker images, container logs, or build caches).`,
        quickTip: 'Open SmartMac → Docker & Compose → Images → Prune Unused Images to reclaim space.',
      });
    }
  } catch {
    // ignore
  }

  // 2. Docker Containers Down (with live tail logs + root cause analysis!)
  if (cfg.alertOnDockerDown) {
    try {
      const docker = await listLocalDockerContainers();
      if (docker.available) {
        for (const c of docker.containers) {
          if (c.state !== 'running') {
            if (cfg.watchedContainers.length > 0 && !cfg.watchedContainers.includes(c.name)) {
              continue;
            }
            const logRes = await getLocalDockerLogs(c.id, { tail: 20, timestamps: false }).catch(() => ({
              ok: false,
              lines: [] as string[],
              raw: '',
            }));
            const rootCause = diagnoseDockerRootCause(c.status, logRes.lines);
            findings.push({
              key: `docker_down:${c.name}`,
              rule: 'Docker Container Down',
              severity: 'critical',
              target: `${c.name} (${c.image})`,
              statusDetail: `${c.state.toUpperCase()} — ${c.status}`,
              message: `Docker container "${c.name}" (${c.image}) is ${c.state.toUpperCase()} (${c.status})`,
              rootCause,
              recentLogs: logRes.lines.length > 0 ? logRes.lines.join('\n') : '(No container logs captured)',
              quickTip: `docker start ${c.name} && docker logs --tail 50 ${c.name}`,
            });
          }
        }
      }
    } catch {
      // ignore
    }
  }

  // 3. Multi-VM Cluster Node Offline
  if (cfg.alertOnVmOffline) {
    try {
      const fleet = await pollAllClusterNodes();
      for (const node of fleet) {
        if (!node.online) {
          findings.push({
            key: `vm_offline:${node.nodeId}`,
            rule: 'VM Node Offline',
            severity: 'critical',
            target: `${node.name} (${node.url})`,
            statusDetail: node.error || 'Unreachable',
            message: `Remote VM "${node.name}" (${node.url}) is OFFLINE: ${node.error || 'Unreachable'}`,
            quickTip: `Check SSH connectivity or restart smartmac-agent container on ${node.name}.`,
          });
        }
      }
    } catch {
      // ignore
    }
  }

  const now = Date.now();
  const cooldownMs = cfg.cooldownMinutes * 60 * 1000;
  const recipient = await resolveRecipient(cfg);
  const triggered: Array<{ key: string; rule: string; severity: 'critical' | 'warning'; message: string; emailSent: boolean }> = [];

  for (const item of findings) {
    const lastSent = lastTriggeredByKey.get(item.key) || 0;
    if (!forceSend && now - lastSent < cooldownMs) continue;

    let emailSent = false;
    let emailError: string | undefined;
    if (recipient) {
      const subject = `[SmartMac ${item.severity.toUpperCase()}] ${item.rule} — ${item.target}`;
      const body = `${item.message}\n\nChecked at: ${new Date().toLocaleString()}\nRule: ${item.rule}`;
      const res = await dispatchAlertEmail(cfg, recipient, subject, body, {
        severity: item.severity,
        rule: item.rule,
        hostname: hostName,
        headline: item.message,
        details: [
          { label: 'Host', value: hostName },
          { label: 'Target', value: item.target },
          { label: 'Status', value: item.statusDetail },
          { label: 'Detected At', value: new Date().toLocaleString() },
        ],
        cpuLoad: latestCpu,
        ramPercent: latestRam,
        diskPercent: latestDisk,
        rootCause: item.rootCause,
        recentLogs: item.recentLogs,
        quickTip: item.quickTip,
      });
      emailSent = res.ok;
      if (!res.ok) emailError = res.message;
    } else {
      emailError = 'No recipient email configured';
    }

    lastTriggeredByKey.set(item.key, now);
    recordAlert({
      rule: item.rule,
      severity: item.severity,
      message: item.message,
      emailSent,
      emailError,
    });
    triggered.push({ ...item, emailSent });
  }

  return { checkedAt, triggered };
}

export function startAlertMonitorLoop() {
  if (monitorTimer) return;
  monitorTimer = setInterval(() => {
    evaluateAlertRules(false).catch(() => {});
  }, 60 * 1000);
}
