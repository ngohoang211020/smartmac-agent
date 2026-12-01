import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { exec, execFile } from 'child_process';
import { promisify } from 'util';
import type { Request, Response, NextFunction } from 'express';
import { getSystemSnapshot } from './system.js';
import { getTopProcesses } from './processes.js';

const execAsync = promisify(exec);
const execFileAsync = promisify(execFile);

const DATA_DIR = process.env.SMARTMAC_DATA_DIR || process.cwd();
const NODES_STORE_PATH = path.join(DATA_DIR, '.local-cluster-nodes.json');

export interface ClusterNodeProfile {
  id: string;
  name: string;
  url: string; // e.g. http://103.145.67.89:4000
  secret: string; // matches SMARTMAC_NODE_SECRET on the VM
  tags: string[];
  addedAt: number;
}

export interface NodeTelemetryReport {
  nodeId: string;
  name: string;
  url: string;
  online: boolean;
  latencyMs: number;
  hostname?: string;
  platform?: string;
  arch?: string;
  uptime?: number;
  cpuLoad?: number;
  cpuCores?: number;
  ramPercent?: number;
  ramUsed?: number;
  ramTotal?: number;
  diskPercent?: number;
  diskFree?: number;
  dockerCount?: number;
  error?: string;
}

/**
 * Auth middleware for Agent Node endpoints (`/api/node/*`) when a VM runs in Agent mode
 */
export function nodeSecretAuthGuard(req: Request, res: Response, next: NextFunction) {
  const configuredSecret = process.env.SMARTMAC_NODE_SECRET;
  // If running locally without SMARTMAC_NODE_SECRET set, allow localhost requests only
  if (!configuredSecret) {
    return next();
  }
  const incoming = String(req.headers['x-node-secret'] || '');
  const a = Buffer.from(incoming);
  const b = Buffer.from(configuredSecret);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({ ok: false, error: 'Unauthorized: Invalid x-node-secret token' });
  }
  next();
}

/**
 * Local Node Capabilities (executed on the VM itself when Master queries /api/node/*)
 */
export async function getLocalNodeTelemetry() {
  const [sys, procs, docker] = await Promise.all([
    getSystemSnapshot(),
    getTopProcesses(10),
    listLocalDockerContainers(),
  ]);
  const primaryDisk = sys.disks[0];
  return {
    hostname: sys.hostname,
    platform: sys.platform,
    arch: sys.arch,
    uptime: sys.uptime,
    cpuLoad: sys.cpu.currentLoad,
    cpuCores: sys.cpu.cores,
    ramPercent: sys.memory.usagePercent,
    ramUsed: sys.memory.used,
    ramTotal: sys.memory.total,
    diskPercent: primaryDisk?.usePercent ?? 0,
    diskFree: primaryDisk?.available ?? 0,
    dockerCount: docker.containers.length,
    dockerRunning: docker.containers.filter((c) => c.state === 'running').length,
    topProcesses: procs.list.slice(0, 6),
  };
}

export interface DockerContainerDetail {
  id: string;
  name: string;
  image: string;
  status: string;
  state: string;
  ports: string;
  size: string;
  createdAt: string;
  networks: string;
  composeProject: string;
  composeService: string;
  cpuPercent: string;
  memUsage: string;
  memPercent: string;
  netIO: string;
  blockIO: string;
  pids: string;
}

export interface DockerImageDetail {
  id: string;
  repository: string;
  tag: string;
  size: string;
  createdSince: string;
  inUse: boolean;
}

type DockerListResult = {
  available: boolean;
  containers: DockerContainerDetail[];
  images: DockerImageDetail[];
  error?: string;
};

let dockerListCache: { ts: number; data: DockerListResult } | null = null;
let dockerListInFlight: Promise<DockerListResult> | null = null;
let dockerLiteCache: { ts: number; data: DockerListResult } | null = null;
let dockerLiteInFlight: Promise<DockerListResult> | null = null;

export function invalidateDockerCache() {
  dockerListCache = null;
  dockerLiteCache = null;
}

const DOCKER_PS_FORMAT =
  '{{.ID}}||{{.Names}}||{{.Image}}||{{.Status}}||{{.State}}||{{.Ports}}||{{.Size}}||{{.RunningFor}}||{{.Networks}}||{{.Label "com.docker.compose.project"}}||{{.Label "com.docker.compose.service"}}';

function parseDockerPsLines(
  stdout: string,
  statsMap?: Map<
    string,
    { cpuPercent: string; memUsage: string; memPercent: string; netIO: string; blockIO: string; pids: string }
  >
): DockerContainerDetail[] {
  return (stdout || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const [
        id,
        name,
        image,
        status,
        state,
        ports,
        size,
        createdAt,
        networks,
        composeProject,
        composeService,
      ] = line.split('||');
      const st = statsMap?.get((id || '').trim().slice(0, 12));
      return {
        id: id || '',
        name: name || '',
        image: image || '',
        status: status || '',
        state: (state || '').toLowerCase(),
        ports: ports || '',
        size: size || '--',
        createdAt: createdAt || '',
        networks: networks || '',
        composeProject: composeProject || '',
        composeService: composeService || '',
        cpuPercent: st?.cpuPercent || (state?.toLowerCase() === 'running' ? '0.0%' : '--'),
        memUsage: st?.memUsage || '--',
        memPercent: st?.memPercent || '--',
        netIO: st?.netIO || '--',
        blockIO: st?.blockIO || '--',
        pids: st?.pids || '0',
      };
    });
}

async function fetchFullLocalDocker(): Promise<DockerListResult> {
  if (dockerListInFlight) return dockerListInFlight;

  dockerListInFlight = (async () => {
    try {
      const [psRes, statsRes, imagesRes] = await Promise.all([
        execFileAsync('docker', ['ps', '-a', '--format', DOCKER_PS_FORMAT], { timeout: 8000 }),
        execFileAsync(
          'docker',
          [
            'stats',
            '--no-stream',
            '--format',
            '{{.ID}}||{{.CPUPerc}}||{{.MemUsage}}||{{.MemPerc}}||{{.NetIO}}||{{.BlockIO}}||{{.PIDs}}',
          ],
          { timeout: 8000 }
        ).catch(() => ({ stdout: '' })),
        execFileAsync(
          'docker',
          ['images', '--format', '{{.ID}}||{{.Repository}}||{{.Tag}}||{{.Size}}||{{.CreatedSince}}'],
          { timeout: 6000 }
        ).catch(() => ({ stdout: '' })),
      ]);

      const statsMap = new Map<
        string,
        { cpuPercent: string; memUsage: string; memPercent: string; netIO: string; blockIO: string; pids: string }
      >();
      for (const line of (statsRes.stdout || '').split('\n').filter(Boolean)) {
        const [id, cpuPercent, memUsage, memPercent, netIO, blockIO, pids] = line.split('||');
        if (id) {
          statsMap.set(id.trim().slice(0, 12), {
            cpuPercent: (cpuPercent || '0%').trim(),
            memUsage: (memUsage || '--').trim(),
            memPercent: (memPercent || '0%').trim(),
            netIO: (netIO || '--').trim(),
            blockIO: (blockIO || '--').trim(),
            pids: (pids || '0').trim(),
          });
        }
      }

      const containers = parseDockerPsLines(psRes.stdout || '', statsMap);

      const usedImageRefs = new Set<string>();
      for (const c of containers) {
        const ref = (c.image || '').trim();
        if (!ref) continue;
        usedImageRefs.add(ref);
        usedImageRefs.add(ref.slice(0, 12));
        if (!ref.includes(':')) usedImageRefs.add(`${ref}:latest`);
      }

      const images: DockerImageDetail[] = (imagesRes.stdout || '')
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .map((line) => {
          const [id, repository, tag, size, createdSince] = line.split('||');
          const repo = repository || '<none>';
          const tg = tag || '<none>';
          const fullRef = `${repo}:${tg}`;
          const inUse =
            usedImageRefs.has(fullRef) ||
            usedImageRefs.has(repo) ||
            usedImageRefs.has((id || '').trim().slice(0, 12));
          return {
            id: id || '',
            repository: repo,
            tag: tg,
            size: size || '--',
            createdSince: createdSince || '',
            inUse,
          };
        });

      const data: DockerListResult = { available: true, containers, images };
      dockerListCache = { ts: Date.now(), data };
      return data;
    } catch (err: any) {
      return { available: false, containers: [], images: [], error: err.message };
    }
  })();

  try {
    return await dockerListInFlight;
  } finally {
    dockerListInFlight = null;
  }
}

export async function listLocalDockerContainers(
  options?: { lite?: boolean; forceRefresh?: boolean }
): Promise<DockerListResult> {
  const now = Date.now();
  const forceRefresh = Boolean(options?.forceRefresh);

  if (options?.lite) {
    if (!forceRefresh && dockerListCache && now - dockerListCache.ts < 15000) {
      return dockerListCache.data;
    }
    if (!forceRefresh && dockerLiteCache && now - dockerLiteCache.ts < 3000) {
      return dockerLiteCache.data;
    }
    if (dockerLiteInFlight) return dockerLiteInFlight;

    dockerLiteInFlight = (async () => {
      try {
        const psRes = await execFileAsync('docker', ['ps', '-a', '--format', DOCKER_PS_FORMAT], { timeout: 6000 });
        const containers = parseDockerPsLines(psRes.stdout || '');
        const data: DockerListResult = { available: true, containers, images: [] };
        dockerLiteCache = { ts: Date.now(), data };
        return data;
      } catch (err: any) {
        return { available: false, containers: [], images: [], error: err.message };
      }
    })();

    try {
      return await dockerLiteInFlight;
    } finally {
      dockerLiteInFlight = null;
    }
  }

  if (!forceRefresh && dockerListCache) {
    const age = now - dockerListCache.ts;
    if (age < 10000) {
      return dockerListCache.data;
    }
    // Stale-While-Revalidate: return cached snapshot instantly and refresh stats in background
    if (age < 60000) {
      void fetchFullLocalDocker().catch(() => {});
      return dockerListCache.data;
    }
  }

  return fetchFullLocalDocker();
}

export async function removeLocalDockerImages(
  imageIds: string[],
  force = false
): Promise<{ ok: boolean; removed: string[]; failed: Array<{ id: string; error: string }>; output: string }> {
  const safeIds = Array.from(
    new Set(
      (imageIds || [])
        .map((s) => String(s || '').trim())
        .filter((s) => /^[a-zA-Z0-9._:@/-]+$/.test(s))
    )
  );
  if (safeIds.length === 0) {
    return { ok: false, removed: [], failed: [], output: 'No valid image IDs provided' };
  }

  const removed: string[] = [];
  const failed: Array<{ id: string; error: string }> = [];

  for (const imgId of safeIds) {
    try {
      const args = force ? ['rmi', '-f', imgId] : ['rmi', imgId];
      await execFileAsync('docker', args, { timeout: 20000 });
      removed.push(imgId);
    } catch (err: any) {
      failed.push({ id: imgId, error: (err.stderr || err.message || 'Failed to remove image').trim() });
    }
  }

  invalidateDockerCache();
  return {
    ok: removed.length > 0 && failed.length === 0,
    removed,
    failed,
    output:
      failed.length === 0
        ? `Removed ${removed.length} image(s) successfully.`
        : `Removed ${removed.length}, failed ${failed.length}: ${failed[0].error}`,
  };
}

export async function pruneUnusedLocalDockerImages(): Promise<{ ok: boolean; output: string }> {
  try {
    const { stdout, stderr } = await execFileAsync('docker', ['image', 'prune', '-a', '-f'], { timeout: 30000 });
    invalidateDockerCache();
    return {
      ok: true,
      output: (stdout || stderr || 'Pruned unused Docker images.').trim(),
    };
  } catch (err: any) {
    return { ok: false, output: (err.stderr || err.message || 'Prune failed').trim() };
  }
}

export async function getLocalDockerLogs(
  containerId: string,
  options: { tail?: number; since?: string; timestamps?: boolean } = {}
): Promise<{ ok: boolean; lines: string[]; raw: string }> {
  const safeId = (containerId || '').replace(/[^a-zA-Z0-9._-]/g, '');
  if (!safeId) return { ok: false, lines: [], raw: 'Invalid container ID' };
  const tail = Math.min(Math.max(Number(options.tail) || 200, 20), 2000);
  const args = ['logs', '--tail', String(tail)];
  if (options.timestamps !== false) args.push('--timestamps');
  const allowedSince = new Set(['5m', '15m', '1h', '6h', '24h']);
  if (options.since && allowedSince.has(options.since)) {
    args.push('--since', options.since);
  }
  args.push(safeId);

  try {
    const { stdout, stderr } = await execFileAsync('docker', args, { timeout: 15000, maxBuffer: 4 * 1024 * 1024 });
    // Docker writes container stderr logs to stderr and stdout logs to stdout; combine them
    const raw = [stdout, stderr].filter(Boolean).join('\n').trim();
    const lines = raw ? raw.split('\n') : [];
    return { ok: true, lines, raw };
  } catch (err: any) {
    const msg = (err.stderr || err.message || 'Failed to read logs').trim();
    return { ok: false, lines: [msg], raw: msg };
  }
}

export async function runLocalDockerAction(
  containerId: string,
  action: 'start' | 'stop' | 'restart' | 'logs' | 'rm'
): Promise<{ ok: boolean; output: string }> {
  const safeId = (containerId || '').replace(/[^a-zA-Z0-9._-]/g, '');
  if (!safeId) return { ok: false, output: 'Invalid container ID' };
  try {
    const args =
      action === 'logs'
        ? ['logs', '--tail', '80', safeId]
        : action === 'rm'
        ? ['rm', '-f', safeId]
        : [action, safeId];
    const { stdout, stderr } = await execFileAsync('docker', args, { timeout: 15000 });
    if (action !== 'logs') {
      invalidateDockerCache();
    }
    return {
      ok: true,
      output: (stdout || stderr || `docker ${action} ${safeId} succeeded`).trim(),
    };
  } catch (err: any) {
    return { ok: false, output: (err.stderr || err.message || 'Docker action failed').trim() };
  }
}

export async function execLocalNodeCommand(command: string): Promise<{ ok: boolean; output: string }> {
  if (!command || !command.trim()) {
    return { ok: false, output: 'Empty command' };
  }
  try {
    const { stdout, stderr } = await execAsync(command, { timeout: 20000, maxBuffer: 2 * 1024 * 1024 });
    return {
      ok: true,
      output: (stdout || stderr || 'Command completed (no output)').trim(),
    };
  } catch (err: any) {
    return {
      ok: false,
      output: (err.stdout || err.stderr || err.message || 'Command failed').trim(),
    };
  }
}

/**
 * Master Orchestrator: Manage Fleet of Remote VM Agent Nodes
 */
export async function listClusterNodes(): Promise<ClusterNodeProfile[]> {
  try {
    const raw = await fs.readFile(NODES_STORE_PATH, 'utf-8');
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

export async function saveClusterNode(
  input: Omit<ClusterNodeProfile, 'id' | 'addedAt'> & { id?: string }
): Promise<ClusterNodeProfile[]> {
  const existing = await listClusterNodes();
  const id = input.id || `node-${Date.now()}`;
  const cleanUrl = (input.url || '').trim().replace(/\/+$/, '');
  const entry: ClusterNodeProfile = {
    id,
    name: (input.name || '').trim() || cleanUrl,
    url: cleanUrl,
    secret: (input.secret || '').trim(),
    tags: Array.isArray(input.tags) ? input.tags : ['VM'],
    addedAt: Date.now(),
  };
  await fs.mkdir(DATA_DIR, { recursive: true });
  const updated = [entry, ...existing.filter((n) => n.id !== id)];
  await fs.writeFile(NODES_STORE_PATH, JSON.stringify(updated, null, 2), {
    encoding: 'utf-8',
    mode: 0o600,
  });
  return updated;
}

export async function deleteClusterNode(id: string): Promise<ClusterNodeProfile[]> {
  const existing = await listClusterNodes();
  const updated = existing.filter((n) => n.id !== id);
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(NODES_STORE_PATH, JSON.stringify(updated, null, 2), {
    encoding: 'utf-8',
    mode: 0o600,
  });
  return updated;
}

async function fetchRemoteNode(node: ClusterNodeProfile, endpoint: string, init?: RequestInit) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`${node.url}${endpoint}`, {
      ...init,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'x-node-secret': node.secret,
        ...(init?.headers || {}),
      },
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}

export async function pollAllClusterNodes(): Promise<NodeTelemetryReport[]> {
  const nodes = await listClusterNodes();
  const results = await Promise.all(
    nodes.map(async (node): Promise<NodeTelemetryReport> => {
      const start = Date.now();
      try {
        const res = await fetchRemoteNode(node, '/api/node/telemetry');
        const latencyMs = Date.now() - start;
        if (!res.ok) {
          return {
            nodeId: node.id,
            name: node.name,
            url: node.url,
            online: false,
            latencyMs,
            error: res.data?.error || `HTTP ${res.status}`,
          };
        }
        return {
          nodeId: node.id,
          name: node.name,
          url: node.url,
          online: true,
          latencyMs,
          ...res.data,
        };
      } catch (err: any) {
        return {
          nodeId: node.id,
          name: node.name,
          url: node.url,
          online: false,
          latencyMs: Date.now() - start,
          error: err.name === 'AbortError' ? 'Connection timeout (8s)' : err.message,
        };
      }
    })
  );
  return results;
}

export async function getRemoteNodeDocker(nodeId: string) {
  const nodes = await listClusterNodes();
  const node = nodes.find((n) => n.id === nodeId);
  if (!node) return { available: false, containers: [], error: 'Node not found' };
  try {
    const res = await fetchRemoteNode(node, '/api/node/docker');
    if (!res.ok) return { available: false, containers: [], error: res.data?.error || `HTTP ${res.status}` };
    return res.data;
  } catch (err: any) {
    return { available: false, containers: [], error: err.message };
  }
}

export async function runRemoteNodeDockerAction(
  nodeId: string,
  containerId: string,
  action: 'start' | 'stop' | 'restart' | 'logs' | 'rm'
) {
  const nodes = await listClusterNodes();
  const node = nodes.find((n) => n.id === nodeId);
  if (!node) return { ok: false, output: 'Node not found' };
  try {
    const res = await fetchRemoteNode(node, '/api/node/docker/action', {
      method: 'POST',
      body: JSON.stringify({ containerId, action }),
    });
    return res.data;
  } catch (err: any) {
    return { ok: false, output: err.message };
  }
}

export async function broadcastCommandToNodes(nodeIds: string[], command: string) {
  const nodes = await listClusterNodes();
  const targets = nodeIds.length > 0 ? nodes.filter((n) => nodeIds.includes(n.id)) : nodes;

  return Promise.all(
    targets.map(async (node) => {
      const start = Date.now();
      try {
        const res = await fetchRemoteNode(node, '/api/node/exec', {
          method: 'POST',
          body: JSON.stringify({ command }),
        });
        return {
          nodeId: node.id,
          name: node.name,
          ok: Boolean(res.ok && res.data?.ok),
          durationMs: Date.now() - start,
          output: res.data?.output || res.data?.error || `HTTP ${res.status}`,
        };
      } catch (err: any) {
        return {
          nodeId: node.id,
          name: node.name,
          ok: false,
          durationMs: Date.now() - start,
          output: err.message || 'Unreachable',
        };
      }
    })
  );
}
