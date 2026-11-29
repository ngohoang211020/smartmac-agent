import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import {
  getLocalNodeTelemetry,
  listLocalDockerContainers,
  runLocalDockerAction,
  execLocalNodeCommand,
} from './cluster.js';
import { getSystemSnapshot, FRIENDLY_HOSTNAME } from './system.js';

const HUB_TOKEN_PATH = path.join(process.cwd(), '.local-hub-token.json');
export const DEFAULT_HUB_URL =
  process.env.SMARTMAC_HUB_URL || 'https://smartmac-alert-relay.hoanggg2110.workers.dev';

export interface HubRemoteNode {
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
  online: boolean;
  viaHub: true;
}

export async function getOrCreateHubToken(): Promise<string> {
  try {
    const raw = await fs.readFile(HUB_TOKEN_PATH, 'utf-8');
    const parsed = JSON.parse(raw);
    if (parsed?.token && typeof parsed.token === 'string' && parsed.token.length >= 12) {
      return parsed.token;
    }
  } catch {
    // create new
  }
  const token = `sm_${crypto.randomBytes(12).toString('hex')}`;
  await fs.writeFile(HUB_TOKEN_PATH, JSON.stringify({ token, createdAt: Date.now() }, null, 2), {
    encoding: 'utf-8',
    mode: 0o600,
  });
  return token;
}

export async function regenerateHubToken(): Promise<string> {
  const token = `sm_${crypto.randomBytes(12).toString('hex')}`;
  await fs.writeFile(HUB_TOKEN_PATH, JSON.stringify({ token, createdAt: Date.now() }, null, 2), {
    encoding: 'utf-8',
    mode: 0o600,
  });
  return token;
}

let hubNodesCache: { ts: number; nodes: HubRemoteNode[] } = { ts: 0, nodes: [] };

export async function fetchHubNodes(forceFresh = false): Promise<HubRemoteNode[]> {
  if (!forceFresh && Date.now() - hubNodesCache.ts < 1500 && hubNodesCache.nodes.length > 0) {
    return hubNodesCache.nodes;
  }
  try {
    const token = await getOrCreateHubToken();
    const res = await fetch(`${DEFAULT_HUB_URL.replace(/\/$/, '')}/hub/nodes`, {
      headers: { 'x-hub-token': token },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return hubNodesCache.nodes;
    const data: any = await res.json();
    const nodes = Array.isArray(data.nodes) ? data.nodes : [];
    hubNodesCache = { ts: Date.now(), nodes };
    return nodes;
  } catch {
    return hubNodesCache.nodes;
  }
}

export async function deleteHubNode(nodeId: string): Promise<boolean> {
  try {
    const token = await getOrCreateHubToken();
    const res = await fetch(
      `${DEFAULT_HUB_URL.replace(/\/$/, '')}/hub/nodes/${encodeURIComponent(nodeId)}`,
      {
        method: 'DELETE',
        headers: { 'x-hub-token': token },
        signal: AbortSignal.timeout(6000),
      }
    );
    return res.ok;
  } catch {
    return false;
  }
}

export async function dispatchHubCommand(
  nodeId: string,
  payload: {
    kind: 'exec' | 'docker_action' | 'http_proxy';
    command?: string;
    containerId?: string;
    action?: string;
    method?: string;
    path?: string;
    body?: string;
  }
): Promise<{ ok: boolean; output: string }> {
  try {
    const token = await getOrCreateHubToken();
    const hubBase = DEFAULT_HUB_URL.replace(/\/$/, '');
    const queueRes = await fetch(`${hubBase}/hub/command`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-hub-token': token,
      },
      body: JSON.stringify({ nodeId, ...payload }),
      signal: AbortSignal.timeout(6000),
    });
    const queueData: any = await queueRes.json();
    if (!queueRes.ok || !queueData.cmdId) {
      return { ok: false, output: queueData.message || 'Failed to queue command on Hub' };
    }

    const cmdId = queueData.cmdId;
    const deadline = Date.now() + 18000;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 450));
      const pollRes = await fetch(`${hubBase}/hub/result/${encodeURIComponent(cmdId)}`, {
        headers: { 'x-hub-token': token },
        signal: AbortSignal.timeout(5000),
      });
      if (pollRes.ok) {
        const pollData: any = await pollRes.json();
        if (pollData.ready) {
          return { ok: Boolean(pollData.ok), output: String(pollData.output || '') };
        }
      }
    }
    return { ok: false, output: 'Timed out waiting for remote VM agent to respond (18s).' };
  } catch (err: any) {
    return { ok: false, output: err?.message || 'Hub command error' };
  }
}

export async function proxyHubHttpRequest(
  nodeId: string,
  method: string,
  originalUrl: string,
  reqBody?: unknown
): Promise<{ status: number; contentType: string; body: string }> {
  const serializedBody =
    method !== 'GET' && method !== 'HEAD' && reqBody !== undefined ? JSON.stringify(reqBody) : undefined;
  const res = await dispatchHubCommand(nodeId, {
    kind: 'http_proxy',
    method,
    path: originalUrl,
    body: serializedBody,
  });
  if (!res.ok) {
    return {
      status: 502,
      contentType: 'application/json',
      body: JSON.stringify({ error: res.output || 'Remote VM proxy request failed' }),
    };
  }
  try {
    const parsed = JSON.parse(res.output);
    return {
      status: Number(parsed.status) || 200,
      contentType: String(parsed.contentType || 'application/json'),
      body: typeof parsed.body === 'string' ? parsed.body : JSON.stringify(parsed.body ?? {}),
    };
  } catch {
    return {
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ output: res.output }),
    };
  }
}

let agentLoopStarted = false;

/**
 * Reverse-Connection Agent Mode:
 * Runs automatically when SMARTMAC_HUB_TOKEN is passed (e.g. inside Docker on any Linux VPS/VM).
 * Connects outbound over HTTPS every 5s — zero open ports, zero public IP needed!
 */
export function startHubAgentLoopIfConfigured() {
  const hubToken = (process.env.SMARTMAC_HUB_TOKEN || '').trim();
  if (!hubToken || agentLoopStarted) return;
  agentLoopStarted = true;

  const hubBase = DEFAULT_HUB_URL.replace(/\/$/, '');
  const nodeName = (process.env.SMARTMAC_NODE_NAME || FRIENDLY_HOSTNAME || os.hostname()).trim();
  const nodeId = `hub-${nodeName.replace(/[^a-zA-Z0-9._-]/g, '-').toLowerCase()}`;

  console.log(`🔗 SmartMac Reverse Agent active -> reporting as "${nodeName}" to ${hubBase}`);

  const tick = async () => {
    try {
      const [tele, docker, snapshot] = await Promise.all([
        getLocalNodeTelemetry(),
        listLocalDockerContainers(),
        getSystemSnapshot().catch(() => undefined),
      ]);

      const hbRes = await fetch(`${hubBase}/hub/heartbeat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-hub-token': hubToken,
        },
        body: JSON.stringify({
          nodeId,
          name: nodeName,
          hostname: tele.hostname,
          platform: tele.platform,
          arch: tele.arch,
          cpuLoad: tele.cpuLoad,
          ramPercent: tele.ramPercent,
          diskPercent: tele.diskPercent,
          dockerCount: docker.containers.length,
          dockerRunning: docker.containers.filter((c) => c.state === 'running').length,
          containers: docker.containers,
          images: docker.images,
          snapshot,
        }),
        signal: AbortSignal.timeout(8000),
      });

      if (!hbRes.ok) return;
      const data: any = await hbRes.json();
      const cmds: any[] = Array.isArray(data.commands) ? data.commands : [];

      for (const cmd of cmds) {
        let result: { ok: boolean; output: string };
        if (cmd.kind === 'docker_action') {
          result = await runLocalDockerAction(String(cmd.containerId || ''), cmd.action);
        } else if (cmd.kind === 'http_proxy') {
          try {
            const localPort = Number(process.env.PORT) || 4000;
            const targetPath = String(cmd.path || '/api/system/snapshot');
            if (!targetPath.startsWith('/api/')) {
              result = { ok: false, output: 'Only /api/* routes are allowed for http_proxy' };
            } else {
              const method = String(cmd.method || 'GET').toUpperCase();
              const localRes = await fetch(`http://127.0.0.1:${localPort}${targetPath}`, {
                method,
                headers: {
                  'Content-Type': 'application/json',
                  'x-hub-internal-token': hubToken,
                },
                body: method !== 'GET' && method !== 'HEAD' && cmd.body ? String(cmd.body) : undefined,
                signal: AbortSignal.timeout(12000),
              });
              const contentType = localRes.headers.get('content-type') || 'application/json';
              const bodyText = await localRes.text();
              result = {
                ok: true,
                output: JSON.stringify({
                  status: localRes.status,
                  contentType,
                  body: bodyText.slice(0, 240000),
                }),
              };
            }
          } catch (err: any) {
            result = { ok: false, output: err?.message || 'Local http_proxy failed' };
          }
        } else {
          result = await execLocalNodeCommand(String(cmd.command || ''));
        }
        await fetch(`${hubBase}/hub/result`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-hub-token': hubToken,
          },
          body: JSON.stringify({ cmdId: cmd.cmdId, ok: result.ok, output: result.output }),
          signal: AbortSignal.timeout(6000),
        }).catch(() => {});
      }
    } catch {
      // retry next tick
    }
  };

  tick();
  setInterval(tick, 2500);
}
