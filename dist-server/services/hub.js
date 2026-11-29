import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { getLocalNodeTelemetry, listLocalDockerContainers, runLocalDockerAction, execLocalNodeCommand, } from './cluster.js';
const HUB_TOKEN_PATH = path.join(process.cwd(), '.local-hub-token.json');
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
export async function fetchHubNodes() {
    try {
        const token = await getOrCreateHubToken();
        const res = await fetch(`${DEFAULT_HUB_URL.replace(/\/$/, '')}/hub/nodes`, {
            headers: { 'x-hub-token': token },
            signal: AbortSignal.timeout(6000),
        });
        if (!res.ok)
            return [];
        const data = await res.json();
        return Array.isArray(data.nodes) ? data.nodes : [];
    }
    catch {
        return [];
    }
}
export async function deleteHubNode(nodeId) {
    try {
        const token = await getOrCreateHubToken();
        const res = await fetch(`${DEFAULT_HUB_URL.replace(/\/$/, '')}/hub/nodes/${encodeURIComponent(nodeId)}`, {
            method: 'DELETE',
            headers: { 'x-hub-token': token },
            signal: AbortSignal.timeout(6000),
        });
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
        const deadline = Date.now() + 15000;
        while (Date.now() < deadline) {
            await new Promise((r) => setTimeout(r, 700));
            const pollRes = await fetch(`${hubBase}/hub/result/${encodeURIComponent(cmdId)}`, {
                headers: { 'x-hub-token': token },
                signal: AbortSignal.timeout(5000),
            });
            if (pollRes.ok) {
                const pollData = await pollRes.json();
                if (pollData.ready) {
                    return { ok: Boolean(pollData.ok), output: String(pollData.output || '') };
                }
            }
        }
        return { ok: false, output: 'Timed out waiting for remote VM agent to respond (15s).' };
    }
    catch (err) {
        return { ok: false, output: err?.message || 'Hub command error' };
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
    const nodeName = (process.env.SMARTMAC_NODE_NAME || os.hostname()).trim();
    const nodeId = `hub-${nodeName.replace(/[^a-zA-Z0-9._-]/g, '-').toLowerCase()}`;
    console.log(`🔗 SmartMac Reverse Agent active -> reporting as "${nodeName}" to ${hubBase}`);
    const tick = async () => {
        try {
            const [tele, docker] = await Promise.all([
                getLocalNodeTelemetry(),
                listLocalDockerContainers(),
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
                }),
                signal: AbortSignal.timeout(8000),
            });
            if (!hbRes.ok)
                return;
            const data = await hbRes.json();
            const cmds = Array.isArray(data.commands) ? data.commands : [];
            for (const cmd of cmds) {
                let result;
                if (cmd.kind === 'docker_action') {
                    result = await runLocalDockerAction(String(cmd.containerId || ''), cmd.action);
                }
                else {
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
                }).catch(() => { });
            }
        }
        catch {
            // retry next tick
        }
    };
    tick();
    setInterval(tick, 5000);
}
