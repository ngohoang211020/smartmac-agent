import fs from 'fs/promises';
import path from 'path';
import { getSystemSnapshot } from './system.js';
import { listLocalDockerContainers, pollAllClusterNodes } from './cluster.js';
import { loadConfig, sendGmailMessage } from './social.js';
import { recordAuditEvent } from '../security.js';

const ALERTS_CONFIG_PATH = path.join(process.cwd(), '.local-alerts.json');

export interface AlertRuleConfig {
  enabled: boolean;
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

export async function sendTestAlertEmail(recipientOverride?: string): Promise<{ ok: boolean; message: string }> {
  const cfg = await loadAlertConfig();
  const to = (recipientOverride || '').trim() || (await resolveRecipient(cfg));
  if (!to) {
    return {
      ok: false,
      message: 'Please connect Gmail OAuth2 or enter a recipient email address first.',
    };
  }
  const snap = await getSystemSnapshot();
  const subject = `[SmartMac Alert Test] Monitoring active on ${snap.hostname}`;
  const body = [
    `SmartMac DevOps Alerting Test`,
    `--------------------------------`,
    `Host: ${snap.hostname}`,
    `CPU Load: ${snap.cpu.currentLoad}% (Alert > ${cfg.cpuThreshold}%)`,
    `RAM Usage: ${snap.memory.usagePercent}% (Alert > ${cfg.ramThreshold}%)`,
    `Docker Down Alert: ${cfg.alertOnDockerDown ? 'ON' : 'OFF'}`,
    `VM Offline Alert: ${cfg.alertOnVmOffline ? 'ON' : 'OFF'}`,
    `Time: ${new Date().toLocaleString()}`,
  ].join('\n');

  const res = await sendGmailMessage(to, subject, body);
  recordAlert({
    rule: 'test_alert',
    severity: 'info',
    message: `Test alert email to ${to}`,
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

  const findings: Array<{ key: string; rule: string; severity: 'critical' | 'warning'; message: string }> = [];

  // 1. Hardware thresholds (CPU, RAM, Disk)
  try {
    const snap = await getSystemSnapshot();
    if (snap.cpu.currentLoad >= cfg.cpuThreshold) {
      findings.push({
        key: 'cpu_high',
        rule: `CPU >= ${cfg.cpuThreshold}%`,
        severity: 'warning',
        message: `${snap.hostname}: CPU load is ${snap.cpu.currentLoad}% (threshold ${cfg.cpuThreshold}%)`,
      });
    }
    if (snap.memory.usagePercent >= cfg.ramThreshold) {
      findings.push({
        key: 'ram_high',
        rule: `RAM >= ${cfg.ramThreshold}%`,
        severity: 'warning',
        message: `${snap.hostname}: RAM usage is ${snap.memory.usagePercent}% (threshold ${cfg.ramThreshold}%)`,
      });
    }
    const mainDisk = snap.disks[0];
    if (mainDisk && mainDisk.usePercent >= cfg.diskThreshold) {
      findings.push({
        key: 'disk_high',
        rule: `Disk >= ${cfg.diskThreshold}%`,
        severity: 'critical',
        message: `${snap.hostname}: Disk (${mainDisk.mount}) is ${mainDisk.usePercent}% full (threshold ${cfg.diskThreshold}%)`,
      });
    }
  } catch {
    // ignore
  }

  // 2. Docker Containers Down
  if (cfg.alertOnDockerDown) {
    try {
      const docker = await listLocalDockerContainers();
      if (docker.available) {
        for (const c of docker.containers) {
          if (c.state !== 'running') {
            if (cfg.watchedContainers.length > 0 && !cfg.watchedContainers.includes(c.name)) {
              continue;
            }
            findings.push({
              key: `docker_down:${c.name}`,
              rule: 'Docker Container Down',
              severity: 'critical',
              message: `Docker container "${c.name}" (${c.image}) is ${c.state.toUpperCase()} (${c.status})`,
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
            message: `Remote VM "${node.name}" (${node.url}) is OFFLINE: ${node.error || 'Unreachable'}`,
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
      const subject = `[SmartMac ${item.severity.toUpperCase()}] ${item.rule}`;
      const body = `${item.message}\n\nChecked at: ${new Date().toLocaleString()}\nRule: ${item.rule}`;
      const res = await sendGmailMessage(recipient, subject, body);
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
