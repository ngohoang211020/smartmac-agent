import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { listLocalDockerContainers, runLocalDockerAction, execLocalNodeCommand, invalidateDockerCache, } from './cluster.js';
import { getSystemSnapshot, FRIENDLY_HOSTNAME } from './system.js';
const execFileAsync = promisify(execFile);
const DATA_DIR = process.env.SMARTMAC_DATA_DIR || process.cwd();
const HUB_TOKEN_PATH = path.join(DATA_DIR, '.local-hub-token.json');
export const DEFAULT_HUB_URL = process.env.SMARTMAC_HUB_URL || 'https://smartmac-alert-relay.hoanggg2110.workers.dev';
export async function getOrCreateHubToken() {
    try {
        const raw = await fs.readFile(HUB_TOKEN_PATH, 'utf-8');
        const parsed = JSON.parse(raw);
        if (parsed?.token && typeof parsed.token === 'string' && parsed.token.length >= 12) {
            return parsed.token;
        }
    }
    catch {
        // create new
    }
    const token = `sm_${crypto.randomBytes(12).toString('hex')}`;
    await fs.writeFile(HUB_TOKEN_PATH, JSON.stringify({ token, createdAt: Date.now() }, null, 2), {
        encoding: 'utf-8',
        mode: 0o600,
    });
    return token;
}
export async function regenerateHubToken() {
    const token = `sm_${crypto.randomBytes(12).toString('hex')}`;
    await fs.writeFile(HUB_TOKEN_PATH, JSON.stringify({ token, createdAt: Date.now() }, null, 2), {
        encoding: 'utf-8',
        mode: 0o600,
    });
    return token;
}
let hubNodesCache = { ts: 0, nodes: [] };
let hubNodesInFlight = null;
export async function fetchHubNodes(forceFresh = false) {
    if (!forceFresh && Date.now() - hubNodesCache.ts < 3000 && hubNodesCache.nodes.length > 0) {
        return hubNodesCache.nodes;
    }
    if (!forceFresh && hubNodesInFlight) {
        return hubNodesInFlight;
    }
    let loadPromise;
    loadPromise = (async () => {
        try {
            const token = await getOrCreateHubToken();
            const res = await fetch(`${DEFAULT_HUB_URL.replace(/\/$/, '')}/hub/nodes`, {
                headers: { 'x-hub-token': token },
                signal: AbortSignal.timeout(6000),
            });
            if (!res.ok)
                return hubNodesCache.nodes;
            const data = await res.json();
            const nodes = Array.isArray(data.nodes) ? data.nodes : [];
            hubNodesCache = { ts: Date.now(), nodes };
            return nodes;
        }
        catch {
            return hubNodesCache.nodes;
        }
        finally {
            if (hubNodesInFlight === loadPromise) {
                hubNodesInFlight = null;
            }
        }
    })();
    if (!forceFresh) {
        hubNodesInFlight = loadPromise;
    }
    return loadPromise;
}
export async function deleteHubNode(nodeId) {
    try {
        const token = await getOrCreateHubToken();
        const res = await fetch(`${DEFAULT_HUB_URL.replace(/\/$/, '')}/hub/nodes/${encodeURIComponent(nodeId)}`, {
            method: 'DELETE',
            headers: { 'x-hub-token': token },
            signal: AbortSignal.timeout(6000),
        });
        // Immediately invalidate cache so fleet & switcher reflect deletion right away
        hubNodesCache = { ts: 0, nodes: hubNodesCache.nodes.filter((n) => n.nodeId !== nodeId) };
        return res.ok;
    }
    catch {
        return false;
    }
}
export async function dispatchHubCommand(nodeId, payload) {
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
        const queueData = await queueRes.json();
        if (!queueRes.ok || !queueData.cmdId) {
            return { ok: false, output: queueData.message || 'Failed to queue command on Hub' };
        }
        const cmdId = queueData.cmdId;
        const deadline = Date.now() + 18000;
        const fallbackBackoffs = [120, 180, 250, 300];
        let attempt = 0;
        while (Date.now() < deadline) {
            const pollStarted = Date.now();
            const pollRes = await fetch(`${hubBase}/hub/result/${encodeURIComponent(cmdId)}?wait=1`, {
                headers: { 'x-hub-token': token },
                signal: AbortSignal.timeout(6500),
            });
            if (pollRes.ok) {
                const pollData = await pollRes.json();
                if (pollData.ready) {
                    return { ok: Boolean(pollData.ok), output: String(pollData.output || '') };
                }
            }
            // If an older Worker responded immediately without holding the ?wait=1 connection, use short backoff
            if (Date.now() - pollStarted < 1500) {
                const waitMs = fallbackBackoffs[Math.min(attempt, fallbackBackoffs.length - 1)];
                attempt += 1;
                await new Promise((r) => setTimeout(r, waitMs));
            }
        }
        return { ok: false, output: 'Timed out waiting for remote VM agent to respond (18s).' };
    }
    catch (err) {
        return { ok: false, output: err?.message || 'Hub command error' };
    }
}
export async function proxyHubHttpRequest(nodeId, method, originalUrl, reqBody) {
    const serializedBody = method !== 'GET' && method !== 'HEAD' && reqBody !== undefined ? JSON.stringify(reqBody) : undefined;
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
    }
    catch {
        return {
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ output: res.output }),
        };
    }
}
export async function triggerLocalAgentSelfUpdate(force = false) {
    const hubToken = (process.env.SMARTMAC_HUB_TOKEN || '').trim();
    const nodeName = (process.env.SMARTMAC_NODE_NAME || FRIENDLY_HOSTNAME || os.hostname()).trim();
    const image = (process.env.SMARTMAC_IMAGE || '211020/smartmac-agent:latest').trim();
    const containerName = (process.env.SMARTMAC_CONTAINER_NAME || 'smartmac-agent').trim();
    if (!hubToken) {
        return { ok: false, updated: false, output: 'Self-update is only supported in Reverse Agent Docker mode.' };
    }
    try {
        await execFileAsync('docker', ['pull', image], { timeout: 120000 });
        const [currentRes, latestRes] = await Promise.all([
            execFileAsync('docker', ['inspect', '--format', '{{.Image}}', containerName], { timeout: 8000 }).catch(() => ({ stdout: '' })),
            execFileAsync('docker', ['image', 'inspect', '--format', '{{.Id}}', image], { timeout: 8000 }).catch(() => ({ stdout: '' })),
        ]);
        const currentDigest = (currentRes.stdout || '').trim();
        const latestDigest = (latestRes.stdout || '').trim();
        if (!force && currentDigest && latestDigest && currentDigest === latestDigest) {
            return { ok: true, updated: false, output: `Already on latest image (${latestDigest.slice(0, 19)}).` };
        }
        // Spawn an ephemeral helper container to swap smartmac-agent cleanly without killing itself mid-way
        const swapScript = 'sleep 2 && docker rm -f "$TARGET_NAME" >/dev/null 2>&1 || true; ' +
            'docker run -d --name "$TARGET_NAME" --restart unless-stopped ' +
            '-v /var/run/docker.sock:/var/run/docker.sock ' +
            '-v /:/hostfs ' +
            '-e SMARTMAC_HUB_TOKEN="$TARGET_TOKEN" ' +
            '-e SMARTMAC_NODE_NAME="$TARGET_NODE_NAME" ' +
            '"$TARGET_IMAGE"';
        await execFileAsync('docker', [
            'run',
            '--rm',
            '-d',
            '-v',
            '/var/run/docker.sock:/var/run/docker.sock',
            '-e',
            `TARGET_NAME=${containerName}`,
            '-e',
            `TARGET_TOKEN=${hubToken}`,
            '-e',
            `TARGET_NODE_NAME=${nodeName}`,
            '-e',
            `TARGET_IMAGE=${image}`,
            image,
            'sh',
            '-c',
            swapScript,
        ], { timeout: 15000 });
        return {
            ok: true,
            updated: true,
            output: `New image detected! Swapping "${containerName}" to latest — agent will reconnect in ~5 seconds.`,
        };
    }
    catch (err) {
        return { ok: false, updated: false, output: err?.stderr || err?.message || 'Self-update failed' };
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
    if (!hubToken || agentLoopStarted)
        return;
    agentLoopStarted = true;
    const hubBase = DEFAULT_HUB_URL.replace(/\/$/, '');
    const nodeName = (process.env.SMARTMAC_NODE_NAME || FRIENDLY_HOSTNAME || os.hostname()).trim();
    const nodeId = `hub-${nodeName.replace(/[^a-zA-Z0-9._-]/g, '-').toLowerCase()}`;
    console.log(`🔗 SmartMac Reverse Agent active (adaptive burst-poll mode) -> reporting as "${nodeName}" to ${hubBase}`);
    // Tiered caching so we NEVER pile up subprocesses or burn CPU on small VMs:
    // - Heartbeat & command pickup: 450ms burst when active, 2000ms when idle (0 subprocesses!)
    // - System snapshot: refreshed every 6s (active) / 12s (idle)
    // - Docker containers + stats: refreshed every 10s (active) / 20s (idle), or immediately after docker_action
    let cachedSnapshot = null;
    let lastSnapshotAt = 0;
    let cachedDocker = { containers: [], images: [] };
    let lastDockerAt = 0;
    let lastCommandAt = 0;
    const postHubResult = (cmdId, result) => fetch(`${hubBase}/hub/result`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'x-hub-token': hubToken,
        },
        body: JSON.stringify({ cmdId, ok: result.ok, output: result.output }),
        signal: AbortSignal.timeout(6000),
    }).catch(() => { });
    const executeHttpProxyCmd = async (cmd) => {
        try {
            const localPort = Number(process.env.PORT) || 4000;
            const targetPath = String(cmd.path || '/api/system/snapshot');
            if (!targetPath.startsWith('/api/')) {
                return { ok: false, output: 'Only /api/* routes are allowed for http_proxy' };
            }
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
            return {
                ok: true,
                output: JSON.stringify({
                    status: localRes.status,
                    contentType,
                    body: bodyText.slice(0, 240000),
                }),
            };
        }
        catch (err) {
            return { ok: false, output: err?.message || 'Local http_proxy failed' };
        }
    };
    const tick = async () => {
        try {
            const now = Date.now();
            const isActive = now - lastCommandAt < 25_000;
            const snapInterval = isActive ? 6000 : 12000;
            const dockerInterval = isActive ? 10000 : 20000;
            if (!cachedSnapshot || now - lastSnapshotAt >= snapInterval) {
                const snap = await getSystemSnapshot().catch(() => null);
                if (snap) {
                    cachedSnapshot = snap;
                    lastSnapshotAt = Date.now();
                }
            }
            if (now - lastDockerAt >= dockerInterval) {
                const docker = await listLocalDockerContainers().catch(() => null);
                if (docker) {
                    cachedDocker = { containers: docker.containers, images: docker.images };
                    lastDockerAt = Date.now();
                }
            }
            const snap = cachedSnapshot;
            const primaryDisk = snap?.disks?.[0];
            const hbRes = await fetch(`${hubBase}/hub/heartbeat`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-hub-token': hubToken,
                },
                body: JSON.stringify({
                    nodeId,
                    name: nodeName,
                    hostname: snap?.hostname || nodeName,
                    platform: snap?.platform || os.platform(),
                    arch: snap?.arch || os.arch(),
                    cpuLoad: snap?.cpu?.currentLoad ?? 0,
                    ramPercent: snap?.memory?.usagePercent ?? 0,
                    diskPercent: primaryDisk?.usePercent ?? 0,
                    dockerCount: cachedDocker.containers.length,
                    dockerRunning: cachedDocker.containers.filter((c) => c.state === 'running').length,
                    containers: cachedDocker.containers,
                    images: cachedDocker.images,
                    snapshot: snap || undefined,
                }),
                signal: AbortSignal.timeout(8000),
            });
            if (!hbRes.ok)
                return;
            const data = await hbRes.json();
            const cmds = Array.isArray(data.commands) ? data.commands : [];
            if (cmds.length > 0) {
                lastCommandAt = Date.now();
            }
            const httpProxyCmds = cmds.filter((c) => c.kind === 'http_proxy');
            const sequentialCmds = cmds.filter((c) => c.kind !== 'http_proxy');
            // Run http_proxy read/API commands concurrently and report each immediately
            const proxyTasks = Promise.all(httpProxyCmds.map(async (cmd) => {
                const result = await executeHttpProxyCmd(cmd);
                await postHubResult(cmd.cmdId, result);
            }));
            // Run mutating / shell commands sequentially to preserve ordering
            for (const cmd of sequentialCmds) {
                let result;
                let shouldSyncDockerNow = false;
                if (cmd.kind === 'docker_action') {
                    result = await runLocalDockerAction(String(cmd.containerId || ''), cmd.action);
                    if (cmd.action !== 'logs') {
                        shouldSyncDockerNow = true;
                    }
                }
                else {
                    const cmdStr = String(cmd.command || '');
                    if (cmdStr === '__SMARTMAC_SELF_UPDATE__' || cmdStr === '__SMARTMAC_SELF_UPDATE_FORCE__') {
                        const upd = await triggerLocalAgentSelfUpdate(cmdStr === '__SMARTMAC_SELF_UPDATE_FORCE__');
                        result = { ok: upd.ok, output: upd.output };
                    }
                    else {
                        result = await execLocalNodeCommand(cmdStr);
                        if (/\bdocker\s+(rmi|image\s+prune|rm|stop|start|restart)\b/i.test(cmdStr)) {
                            shouldSyncDockerNow = true;
                        }
                    }
                }
                // Push updated Docker state to Hub BEFORE returning result so UI auto-syncs immediately!
                if (shouldSyncDockerNow) {
                    invalidateDockerCache();
                    const freshDocker = await listLocalDockerContainers({ forceRefresh: true }).catch(() => null);
                    if (freshDocker) {
                        cachedDocker = { containers: freshDocker.containers, images: freshDocker.images };
                        lastDockerAt = Date.now();
                        await fetch(`${hubBase}/hub/heartbeat`, {
                            method: 'POST',
                            headers: {
                                'Content-Type': 'application/json',
                                'x-hub-token': hubToken,
                            },
                            body: JSON.stringify({
                                nodeId,
                                name: nodeName,
                                hostname: snap?.hostname || nodeName,
                                platform: snap?.platform || os.platform(),
                                arch: snap?.arch || os.arch(),
                                cpuLoad: snap?.cpu?.currentLoad ?? 0,
                                ramPercent: snap?.memory?.usagePercent ?? 0,
                                diskPercent: primaryDisk?.usePercent ?? 0,
                                dockerCount: cachedDocker.containers.length,
                                dockerRunning: cachedDocker.containers.filter((c) => c.state === 'running').length,
                                containers: cachedDocker.containers,
                                images: cachedDocker.images,
                                snapshot: snap || undefined,
                            }),
                            signal: AbortSignal.timeout(6000),
                        }).catch(() => { });
                    }
                }
                await postHubResult(cmd.cmdId, result);
            }
            await proxyTasks;
        }
        catch {
            // retry next tick
        }
        finally {
            // Sequential scheduling: NEVER overlaps previous tick; burst-polls during active interactions
            const nextDelay = Date.now() - lastCommandAt < 25_000 ? 450 : 2000;
            setTimeout(tick, nextDelay);
        }
    };
    tick();
    // Automatic background self-update every 30 minutes (enabled by default; disable with SMARTMAC_AUTO_UPDATE=false)
    if (process.env.SMARTMAC_AUTO_UPDATE !== 'false') {
        const checkAutoUpdate = async () => {
            try {
                const res = await triggerLocalAgentSelfUpdate(false);
                if (res.updated) {
                    console.log(`⬆️  SmartMac Auto-Update: ${res.output}`);
                }
            }
            catch {
                // retry next cycle
            }
        };
        // First check after 10 minutes, then every 30 minutes
        setTimeout(() => {
            checkAutoUpdate();
            setInterval(checkAutoUpdate, 30 * 60 * 1000);
        }, 10 * 60 * 1000);
    }
}
