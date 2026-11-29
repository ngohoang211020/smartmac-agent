import fs from 'fs/promises';
import path from 'path';
import tls from 'tls';
import { recordAuditEvent } from '../security.js';

const DATA_DIR = process.env.SMARTMAC_DATA_DIR || process.cwd();
const UPTIME_STORE_PATH = path.join(DATA_DIR, '.local-uptime-monitors.json');

export interface UptimeBeat {
  ts: number;
  ok: boolean;
  statusCode: number;
  latencyMs: number;
  message: string;
}

export interface UptimeMonitor {
  id: string;
  name: string;
  url: string;
  intervalSec: number;
  paused: boolean;
  certDaysRemaining: number | null;
  certValidTo: string | null;
  beats: UptimeBeat[];
}

let monitorsCache: UptimeMonitor[] | null = null;
let loopStarted = false;

async function persistMonitors(list: UptimeMonitor[]) {
  monitorsCache = list;
  await fs.writeFile(UPTIME_STORE_PATH, JSON.stringify(list, null, 2), { encoding: 'utf-8', mode: 0o600 });
}

export async function listUptimeMonitors(): Promise<UptimeMonitor[]> {
  if (monitorsCache) return monitorsCache;
  try {
    const raw = await fs.readFile(UPTIME_STORE_PATH, 'utf-8');
    const parsed = JSON.parse(raw);
    monitorsCache = Array.isArray(parsed) ? parsed : [];
    return monitorsCache;
  } catch {
    monitorsCache = [];
    return monitorsCache;
  }
}

export async function saveUptimeMonitor(input: {
  id?: string;
  name: string;
  url: string;
  intervalSec?: number;
}): Promise<UptimeMonitor[]> {
  const list = await listUptimeMonitors();
  const cleanUrl = String(input.url || '').trim();
  if (!/^https?:\/\/.+/i.test(cleanUrl)) {
    throw new Error('URL must start with http:// or https://');
  }
  const id = input.id || `mon-${Date.now()}`;
  const existing = list.find((m) => m.id === id);
  const entry: UptimeMonitor = {
    id,
    name: String(input.name || cleanUrl).trim(),
    url: cleanUrl,
    intervalSec: Math.max(15, Math.min(3600, Number(input.intervalSec) || 60)),
    paused: existing?.paused ?? false,
    certDaysRemaining: existing?.certDaysRemaining ?? null,
    certValidTo: existing?.certValidTo ?? null,
    beats: existing?.beats ?? [],
  };
  const updated = [entry, ...list.filter((m) => m.id !== id)];
  await persistMonitors(updated);
  await checkSingleMonitor(entry.id);
  return listUptimeMonitors();
}

export async function togglePauseUptimeMonitor(id: string): Promise<UptimeMonitor[]> {
  const list = await listUptimeMonitors();
  const updated = list.map((m) => (m.id === id ? { ...m, paused: !m.paused } : m));
  await persistMonitors(updated);
  return updated;
}

export async function deleteUptimeMonitor(id: string): Promise<UptimeMonitor[]> {
  const list = await listUptimeMonitors();
  const updated = list.filter((m) => m.id !== id);
  await persistMonitors(updated);
  return updated;
}

function probeTlsCert(targetUrl: string): Promise<{ daysRemaining: number | null; validTo: string | null }> {
  return new Promise((resolve) => {
    try {
      const u = new URL(targetUrl);
      if (u.protocol !== 'https:') return resolve({ daysRemaining: null, validTo: null });
      const socket = tls.connect(
        {
          host: u.hostname,
          port: Number(u.port) || 443,
          servername: u.hostname,
          rejectUnauthorized: false,
          timeout: 4000,
        },
        () => {
          try {
            const cert = socket.getPeerCertificate();
            if (cert && cert.valid_to) {
              const expDate = new Date(cert.valid_to);
              const days = Math.floor((expDate.getTime() - Date.now()) / (24 * 60 * 60 * 1000));
              socket.end();
              return resolve({ daysRemaining: days, validTo: expDate.toISOString().slice(0, 10) });
            }
          } catch {
            // ignore
          }
          socket.end();
          resolve({ daysRemaining: null, validTo: null });
        }
      );
      socket.on('error', () => resolve({ daysRemaining: null, validTo: null }));
      socket.on('timeout', () => {
        socket.destroy();
        resolve({ daysRemaining: null, validTo: null });
      });
    } catch {
      resolve({ daysRemaining: null, validTo: null });
    }
  });
}

export async function checkSingleMonitor(id: string): Promise<UptimeMonitor | null> {
  const list = await listUptimeMonitors();
  const mon = list.find((m) => m.id === id);
  if (!mon) return null;

  const started = Date.now();
  let beat: UptimeBeat;
  try {
    const res = await fetch(mon.url, {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(10000),
    });
    const latencyMs = Date.now() - started;
    const ok = res.status >= 200 && res.status < 400;
    beat = {
      ts: Date.now(),
      ok,
      statusCode: res.status,
      latencyMs,
      message: `${res.status} - ${res.statusText || (ok ? 'OK' : 'Error')}`,
    };
  } catch (err: any) {
    beat = {
      ts: Date.now(),
      ok: false,
      statusCode: 0,
      latencyMs: Date.now() - started,
      message: err?.name === 'TimeoutError' ? 'Request timed out (10s)' : err?.message || 'Connection failed',
    };
  }

  const prevLast = mon.beats[mon.beats.length - 1];
  if (prevLast?.ok && !beat.ok) {
    recordAuditEvent('system', 'uptime_monitor_down', mon.name, 'error', `${mon.url} (${beat.message})`);
  }

  const cert = mon.url.startsWith('https://') ? await probeTlsCert(mon.url) : { daysRemaining: null, validTo: null };
  mon.beats = [...mon.beats.slice(-44), beat];
  if (cert.daysRemaining !== null) {
    mon.certDaysRemaining = cert.daysRemaining;
    mon.certValidTo = cert.validTo;
  }
  await persistMonitors(list);
  return mon;
}

export async function checkAllUptimeMonitors() {
  const list = await listUptimeMonitors();
  for (const mon of list) {
    if (!mon.paused) {
      await checkSingleMonitor(mon.id);
    }
  }
}

export function startUptimeMonitorLoop() {
  if (loopStarted) return;
  loopStarted = true;
  setInterval(() => {
    checkAllUptimeMonitors().catch(() => {});
  }, 60 * 1000);
}
