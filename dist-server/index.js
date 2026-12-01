import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import zlib from 'zlib';
import { promisify } from 'util';
import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { createServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { shouldCompressContentType } from './perf.js';
const gzipAsync = promisify(zlib.gzip);
import { getSystemSnapshot, runQuickSystemAction } from './services/system.js';
import { getTopProcesses, listInstalledApps, launchApplication, quitApplication, killProcessByPid, getAppIconPngPath, uninstallApplication, } from './services/processes.js';
import { getBookmarks, listDirectory, readFilePreview, readFileForDownload, saveTextFile, saveUploadedBase64File, createFolder, renameEntry, moveToTrash, revealInFinder, searchFilesInDir, } from './services/files.js';
import { getNetworkOverview, scanWifiNetworks, toggleWifiPower, runPingDiagnostic, openMacLocationSettings, connectToWifiNetwork, } from './services/network.js';
import { loadConfig, saveConfig, resetGmailSession, getGmailOAuthUrl, handleGmailOAuthCallback, fetchGmailMessages, fetchUnreadGmail3Days, sendGmailMessage, openExternalWebApp, } from './services/social.js';
import { listVpsServers, saveVpsServer, deleteVpsServer, launchNativeSshTerminal, executeRemoteVpsCommand, listLocalSshKeys, inspectVpsOverviewViaSsh, listVpsDockerViaSsh, runVpsDockerActionViaSsh, } from './services/vps.js';
import { getRemoteAccessStatus, startCloudflareTunnel, stopCloudflareTunnel, installCloudflaredTool, } from './services/remoteAccess.js';
import { loadAlertConfig, saveAlertConfig, getAlertHistory, sendTestAlertEmail, evaluateAlertRules, startAlertMonitorLoop, } from './services/alerts.js';
import { getOrCreateHubToken, regenerateHubToken, fetchHubNodes, deleteHubNode, dispatchHubCommand, proxyHubHttpRequest, startHubAgentLoopIfConfigured, DEFAULT_HUB_URL, } from './services/hub.js';
import { listUptimeMonitors, saveUptimeMonitor, togglePauseUptimeMonitor, deleteUptimeMonitor, checkSingleMonitor, startUptimeMonitorLoop, } from './services/uptime.js';
import { startDockerMetricsRecorder, getContainerMetricsHistory, getDockerMetricsSummary, analyzeContainerHttpLogs, } from './services/dockerAnalytics.js';
import { MEDIA_CAPTURES_DIR, listCapturedMedia, takeNativeOsScreenshot, saveBase64MediaFile, deleteMediaFile, } from './services/media.js';
import { nodeSecretAuthGuard, getLocalNodeTelemetry, listLocalDockerContainers, runLocalDockerAction, removeLocalDockerImages, pruneUnusedLocalDockerImages, getLocalDockerLogs, execLocalNodeCommand, listClusterNodes, saveClusterNode, deleteClusterNode, pollAllClusterNodes, getRemoteNodeDocker, runRemoteNodeDockerAction, broadcastCommandToNodes, } from './services/cluster.js';
import { processAgentMessage, loadAiConfig, saveAiConfig } from './services/agent.js';
import { attachTerminalSession } from './services/terminal.js';
import { strictLocalOriginGuard, adminPinAuthGuard, getSecurityStatus, saveSecurityPin, verifySecurityPin, revokeAllSessions, recordAuditEvent, getAuditLogs, clearAuditLogs, isWsAuthorized, isTrustedOriginOrHost, } from './security.js';
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();
app.use(strictLocalOriginGuard);
app.use(cors({
    origin: (origin, callback) => {
        if (!origin || process.env.HOST === '0.0.0.0' || isTrustedOriginOrHost(origin)) {
            callback(null, true);
        }
        else {
            callback(new Error('Blocked by strict localhost CORS policy'));
        }
    },
}));
// ---express.json({ limit: '50mb' }) for video/audio recording uploads ---
app.use(express.json({ limit: '50mb' }));
// Lightweight Gzip compression for /api JSON & text payloads >= 1024 bytes
app.use('/api', (req, res, next) => {
    const acceptEnc = String(req.headers['accept-encoding'] || '');
    if (!acceptEnc.includes('gzip'))
        return next();
    const origSend = res.send.bind(res);
    res.send = function (body) {
        if (res.headersSent || res.getHeader('content-encoding')) {
            return origSend(body);
        }
        if (body !== null && body !== undefined && typeof body !== 'string' && !Buffer.isBuffer(body)) {
            return origSend(body);
        }
        const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body ?? ''), 'utf-8');
        const ct = String(res.getHeader('content-type') || (typeof body === 'string' ? 'text/html' : 'application/octet-stream'));
        if (buf.length < 1024 || !shouldCompressContentType(ct)) {
            return origSend(body);
        }
        gzipAsync(buf, { level: 4 })
            .then((gz) => {
            if (res.headersSent)
                return;
            res.setHeader('Content-Encoding', 'gzip');
            res.setHeader('Vary', 'Accept-Encoding');
            res.removeHeader('Content-Length');
            origSend(gz);
        })
            .catch(() => {
            if (!res.headersSent)
                origSend(body);
        });
        return res;
    };
    next();
});
app.use('/api', adminPinAuthGuard);
// --- TRANSPARENT MULTI-VM TARGET NODE PROXY MIDDLEWARE ---
// When the UI selects a remote VM in the top VM Switcher Bar, it sends `x-target-node: <nodeId>`.
// All standard system/files/processes/network/agent API calls are transparently proxied to that VM!
app.use('/api', async (req, res, next) => {
    const targetNodeId = String(req.headers['x-target-node'] || '').trim();
    if (!targetNodeId ||
        targetNodeId === 'local' ||
        req.path.startsWith('/cluster') ||
        req.path.startsWith('/security') ||
        req.path.startsWith('/node') ||
        req.path.startsWith('/social') ||
        req.path.startsWith('/agent/config')) {
        return next();
    }
    try {
        // Auto-Join Zero-Port VM (hub-*) full-app transparent proxy
        if (targetNodeId.startsWith('hub-')) {
            if (req.method === 'GET' && req.path === '/system/snapshot') {
                const hubNodes = await fetchHubNodes();
                const hubNode = hubNodes.find((h) => h.nodeId === targetNodeId);
                if (!hubNode) {
                    return res.status(404).json({ error: `Auto-Join VM not found: ${targetNodeId}` });
                }
                if (hubNode.snapshot && hubNode.snapshot.cpu) {
                    return res.json(hubNode.snapshot);
                }
                // Fallback snapshot for older agent containers before image upgrade
                return res.json({
                    timestamp: hubNode.lastSeen || Date.now(),
                    hostname: hubNode.hostname || hubNode.name,
                    platform: hubNode.platform || 'linux',
                    distro: `${hubNode.platform || 'Linux'} (Auto-Join VM)`,
                    release: '',
                    arch: hubNode.arch || 'x64',
                    uptimeSeconds: 0,
                    cpu: {
                        brand: `${hubNode.arch || 'x64'} VM`,
                        cores: 2,
                        speed: 0,
                        currentLoad: Number(hubNode.cpuLoad) || 0,
                        coreLoads: [Number(hubNode.cpuLoad) || 0],
                    },
                    memory: {
                        total: 4 * 1024 ** 3,
                        used: Math.round(((Number(hubNode.ramPercent) || 0) / 100) * 4 * 1024 ** 3),
                        free: Math.round(((100 - (Number(hubNode.ramPercent) || 0)) / 100) * 4 * 1024 ** 3),
                        usagePercent: Number(hubNode.ramPercent) || 0,
                    },
                    battery: { hasBattery: false, percent: 100, isCharging: true, timeRemaining: 0 },
                    disks: [
                        {
                            fs: '/dev/root',
                            mount: '/',
                            type: 'ext4',
                            size: 100 * 1024 ** 3,
                            used: Math.round(((Number(hubNode.diskPercent) || 0) / 100) * 100 * 1024 ** 3),
                            available: Math.round(((100 - (Number(hubNode.diskPercent) || 0)) / 100) * 100 * 1024 ** 3),
                            usePercent: Number(hubNode.diskPercent) || 0,
                        },
                    ],
                    networkTraffic: { rxSec: 0, txSec: 0 },
                });
            }
            let forwardBody = req.body;
            if (req.method === 'POST' && req.path === '/agent/chat' && forwardBody && typeof forwardBody === 'object') {
                const masterAi = await loadAiConfig().catch(() => null);
                if (masterAi && (masterAi.apiKey || masterAi.provider === 'ollama')) {
                    forwardBody = { ...forwardBody, _masterAiConfig: masterAi };
                }
            }
            const proxied = await proxyHubHttpRequest(targetNodeId, req.method, req.originalUrl, forwardBody);
            res.status(proxied.status);
            res.setHeader('Content-Type', proxied.contentType);
            return res.send(proxied.body);
        }
        const nodes = await listClusterNodes();
        const node = nodes.find((n) => n.id === targetNodeId);
        if (!node) {
            return res.status(404).json({ error: `Target VM node not found: ${targetNodeId}` });
        }
        const forwardUrl = `${node.url}${req.originalUrl}`;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 15000);
        try {
            const fetchInit = {
                method: req.method,
                signal: controller.signal,
                headers: {
                    'Content-Type': 'application/json',
                    'x-node-secret': node.secret,
                },
            };
            if (req.method !== 'GET' && req.method !== 'HEAD' && req.body) {
                fetchInit.body = JSON.stringify(req.body);
            }
            const upstream = await fetch(forwardUrl, fetchInit);
            const contentType = upstream.headers.get('content-type') || 'application/json';
            res.status(upstream.status);
            res.setHeader('Content-Type', contentType);
            const buf = Buffer.from(await upstream.arrayBuffer());
            return res.send(buf);
        }
        finally {
            clearTimeout(timer);
        }
    }
    catch (err) {
        return res.status(502).json({
            error: `Failed to reach remote VM (${targetNodeId}): ${err.message}`,
        });
    }
});
// --- SECURITY & ADMIN PIN ROUTES ---
app.get('/api/security/status', (req, res) => {
    const token = String(req.headers['x-smartmac-token'] || '');
    res.json(getSecurityStatus(token));
});
app.post('/api/security/verify', (req, res) => {
    const { pin } = req.body;
    const result = verifySecurityPin(String(pin || ''));
    if (!result.ok) {
        return res.status(401).json({
            ok: false,
            retryAfterSec: result.retryAfterSec,
            message: result.retryAfterSec
                ? `Too many failed attempts. Try again in ${result.retryAfterSec}s.`
                : 'Invalid Admin PIN',
        });
    }
    res.json(result);
});
app.post('/api/security/set-pin', async (req, res) => {
    const { currentPin, newPin } = req.body;
    const status = getSecurityStatus();
    if (status.pinEnabled) {
        const check = verifySecurityPin(String(currentPin || ''));
        if (!check.ok) {
            return res.status(401).json({ ok: false, message: 'Current PIN is incorrect' });
        }
    }
    const result = await saveSecurityPin(newPin ? String(newPin) : null);
    res.json(result);
});
app.post('/api/security/logout-all', (_req, res) => {
    res.json(revokeAllSessions());
});
app.get('/api/security/audit', (req, res) => {
    const limit = Number(req.query.limit) || 80;
    res.json({ logs: getAuditLogs(limit) });
});
app.delete('/api/security/audit', (_req, res) => {
    clearAuditLogs();
    res.json({ ok: true });
});
// --- 1-CLICK REMOTE ACCESS (CLOUDFLARE TUNNEL + TAILSCALE) ---
app.get('/api/remote-access/status', async (_req, res) => {
    res.json(await getRemoteAccessStatus(currentPort));
});
app.post('/api/remote-access/start', async (_req, res) => {
    res.json(await startCloudflareTunnel(currentPort));
});
app.post('/api/remote-access/stop', (_req, res) => {
    res.json(stopCloudflareTunnel());
});
app.post('/api/remote-access/install-cloudflared', async (_req, res) => {
    res.json(await installCloudflaredTool());
});
// --- DEVOPS GMAIL ALERTING RULES & MONITOR ROUTES ---
app.get('/api/alerts/config', async (_req, res) => {
    const [config, socialCfg] = await Promise.all([loadAlertConfig(), loadConfig()]);
    res.json({
        config,
        gmailConnected: Boolean(socialCfg.gmail?.accessToken || (socialCfg.gmail?.email && socialCfg.gmail?.appPassword)),
        gmailEmail: socialCfg.gmail?.email || '',
        history: getAlertHistory(50),
    });
});
app.post('/api/alerts/config', async (req, res) => {
    const config = await saveAlertConfig(req.body || {});
    res.json({ ok: true, config });
});
app.post('/api/alerts/test', async (req, res) => {
    const result = await sendTestAlertEmail(req.body?.recipientEmail);
    res.json({ ...result, history: getAlertHistory(50) });
});
app.post('/api/alerts/check-now', async (req, res) => {
    const result = await evaluateAlertRules(Boolean(req.body?.forceSend));
    res.json({ ok: true, ...result, history: getAlertHistory(50) });
});
startAlertMonitorLoop();
startHubAgentLoopIfConfigured();
startUptimeMonitorLoop();
// --- UPTIME KUMA-STYLE HTTP & SSL ENDPOINT MONITOR ROUTES ---
app.get('/api/uptime/monitors', async (_req, res) => {
    res.json({ monitors: await listUptimeMonitors() });
});
app.post('/api/uptime/monitors', async (req, res) => {
    try {
        const monitors = await saveUptimeMonitor(req.body || {});
        res.json({ ok: true, monitors });
    }
    catch (err) {
        res.status(400).json({ ok: false, message: err.message });
    }
});
app.post('/api/uptime/monitors/:id/check', async (req, res) => {
    const monitor = await checkSingleMonitor(req.params.id);
    if (!monitor)
        return res.status(404).json({ ok: false, message: 'Monitor not found' });
    res.json({ ok: true, monitor, monitors: await listUptimeMonitors() });
});
app.post('/api/uptime/monitors/:id/pause', async (req, res) => {
    const monitors = await togglePauseUptimeMonitor(req.params.id);
    res.json({ ok: true, monitors });
});
app.delete('/api/uptime/monitors/:id', async (req, res) => {
    const monitors = await deleteUptimeMonitor(req.params.id);
    res.json({ ok: true, monitors });
});
// Automatic DevOps Audit Trail for sensitive POST/DELETE mutations
app.use('/api', (req, _res, next) => {
    if (req.method === 'POST' || req.method === 'DELETE') {
        const p = req.path;
        if (p.includes('/docker/action')) {
            recordAuditEvent('docker', String(req.body?.action || 'action'), String(req.body?.containerId || p), 'ok');
        }
        else if (p.startsWith('/cluster/broadcast')) {
            recordAuditEvent('cluster', 'broadcast_cmd', 'fleet', 'ok', String(req.body?.command || ''));
        }
        else if (p.startsWith('/cluster/nodes')) {
            recordAuditEvent('cluster', req.method === 'DELETE' ? 'remove_node' : 'add_node', String(req.body?.name || p), 'ok');
        }
        else if (p.startsWith('/vps/') && (p.endsWith('/exec') || p.endsWith('/open-terminal'))) {
            recordAuditEvent('vps', p.endsWith('/exec') ? 'ssh_exec' : 'open_terminal', p, 'ok', String(req.body?.command || ''));
        }
        else if (p.startsWith('/apps/uninstall') || p.startsWith('/processes/kill')) {
            recordAuditEvent('system', p.includes('uninstall') ? 'uninstall_app' : 'kill_process', String(req.body?.appName || req.body?.pid || ''), 'ok');
        }
        else if (p.startsWith('/files/trash')) {
            recordAuditEvent('files', 'move_to_trash', String(req.body?.path || ''), 'ok');
        }
    }
    next();
});
// --- SYSTEM & HARDWARE ROUTES ---
app.get('/api/system/snapshot', async (_req, res) => {
    try {
        const snap = await getSystemSnapshot();
        res.json(snap);
    }
    catch (err) {
        res.status(500).json({ error: err.message });
    }
});
app.post('/api/system/action', async (req, res) => {
    try {
        const { action } = req.body;
        const result = await runQuickSystemAction(action);
        res.json(result);
    }
    catch (err) {
        res.status(500).json({ ok: false, message: err.message });
    }
});
// --- PROCESSES & APPLICATIONS ROUTES ---
app.get('/api/processes', async (req, res) => {
    try {
        const limit = Number(req.query.limit) || 50;
        const data = await getTopProcesses(limit);
        res.json(data);
    }
    catch (err) {
        res.status(500).json({ error: err.message });
    }
});
app.get('/api/apps', async (_req, res) => {
    try {
        const apps = await listInstalledApps();
        res.json({ apps });
    }
    catch (err) {
        res.status(500).json({ error: err.message });
    }
});
app.get('/api/apps/icon', async (req, res) => {
    try {
        const appPath = req.query.path ? String(req.query.path) : undefined;
        const appName = req.query.name ? String(req.query.name) : undefined;
        const pngPath = await getAppIconPngPath(appPath, appName);
        if (pngPath && fs.existsSync(pngPath)) {
            res.setHeader('Cache-Control', 'public, max-age=86400');
            return res.sendFile(pngPath);
        }
        res.status(404).end();
    }
    catch {
        res.status(404).end();
    }
});
app.post('/api/apps/launch', async (req, res) => {
    const { appNameOrPath } = req.body;
    const result = await launchApplication(appNameOrPath);
    res.json(result);
});
app.post('/api/apps/quit', async (req, res) => {
    const { appName } = req.body;
    const result = await quitApplication(appName);
    res.json(result);
});
app.post('/api/apps/uninstall', async (req, res) => {
    try {
        const { appPath, appName, cleanLeftovers } = req.body;
        const result = await uninstallApplication(String(appPath || ''), String(appName || ''), cleanLeftovers !== false);
        res.json(result);
    }
    catch (err) {
        res.status(500).json({ ok: false, message: err.message });
    }
});
app.post('/api/processes/kill', async (req, res) => {
    const { pid, force } = req.body;
    const result = await killProcessByPid(Number(pid), Boolean(force));
    res.json(result);
});
// --- FILES & FOLDERS ROUTES ---
app.get('/api/files/bookmarks', (_req, res) => {
    res.json(getBookmarks());
});
app.get('/api/files/list', async (req, res) => {
    try {
        const dirPath = req.query.path ? String(req.query.path) : undefined;
        const showHidden = req.query.hidden === 'true';
        const data = await listDirectory(dirPath, showHidden);
        res.json(data);
    }
    catch (err) {
        res.status(400).json({ error: err.message });
    }
});
app.get('/api/files/preview', async (req, res) => {
    try {
        const filePath = String(req.query.path || '');
        const data = await readFilePreview(filePath);
        res.json(data);
    }
    catch (err) {
        res.status(400).json({ error: err.message });
    }
});
app.get('/api/files/download-data', async (req, res) => {
    try {
        const filePath = String(req.query.path || '');
        const data = await readFileForDownload(filePath);
        recordAuditEvent('files', 'download', data.resolved, 'ok', `${data.size} bytes`);
        res.json({ ok: true, name: data.name, size: data.size, mimeType: data.mimeType, base64: data.base64 });
    }
    catch (err) {
        res.status(400).json({ ok: false, error: err.message });
    }
});
app.get('/api/files/download', async (req, res) => {
    try {
        const filePath = String(req.query.path || '');
        const data = await readFileForDownload(filePath);
        recordAuditEvent('files', 'download', data.resolved, 'ok', `${data.size} bytes`);
        res.setHeader('Content-Type', data.mimeType);
        res.setHeader('Content-Disposition', `attachment; filename="${data.name.replace(/"/g, '')}"`);
        return res.send(Buffer.from(data.base64, 'base64'));
    }
    catch (err) {
        res.status(400).json({ ok: false, error: err.message });
    }
});
app.post('/api/files/upload', async (req, res) => {
    try {
        const { dirPath, filename, base64 } = req.body || {};
        const data = await saveUploadedBase64File(String(dirPath || ''), String(filename || ''), String(base64 || ''));
        recordAuditEvent('files', 'upload', data.path, 'ok', `${data.size} bytes`);
        res.json(data);
    }
    catch (err) {
        res.status(400).json({ ok: false, error: err.message });
    }
});
app.post('/api/files/save', async (req, res) => {
    try {
        const { path: filePath, content } = req.body;
        const data = await saveTextFile(filePath, content);
        res.json(data);
    }
    catch (err) {
        res.status(400).json({ error: err.message });
    }
});
app.post('/api/files/mkdir', async (req, res) => {
    try {
        const { path: folderPath } = req.body;
        const data = await createFolder(folderPath);
        res.json(data);
    }
    catch (err) {
        res.status(400).json({ error: err.message });
    }
});
app.post('/api/files/rename', async (req, res) => {
    try {
        const { oldPath, newName } = req.body;
        const data = await renameEntry(oldPath, newName);
        res.json(data);
    }
    catch (err) {
        res.status(400).json({ error: err.message });
    }
});
app.post('/api/files/trash', async (req, res) => {
    try {
        const { path: targetPath } = req.body;
        const data = await moveToTrash(targetPath);
        res.json(data);
    }
    catch (err) {
        res.status(400).json({ error: err.message });
    }
});
app.post('/api/files/reveal', async (req, res) => {
    try {
        const { path: targetPath } = req.body;
        const data = await revealInFinder(targetPath);
        res.json(data);
    }
    catch (err) {
        res.status(400).json({ error: err.message });
    }
});
app.get('/api/files/search', async (req, res) => {
    try {
        const dirPath = String(req.query.path || '');
        const query = String(req.query.q || '');
        const results = await searchFilesInDir(dirPath, query);
        res.json({ results });
    }
    catch (err) {
        res.status(400).json({ error: err.message });
    }
});
// --- WI-FI & NETWORK ROUTES ---
app.get('/api/network/overview', async (_req, res) => {
    try {
        const data = await getNetworkOverview();
        res.json(data);
    }
    catch (err) {
        res.status(500).json({ error: err.message });
    }
});
app.get('/api/network/wifi-scan', async (_req, res) => {
    try {
        const result = await scanWifiNetworks();
        res.json(result);
    }
    catch (err) {
        res.status(500).json({ error: err.message });
    }
});
app.post('/api/network/wifi-location-settings', async (_req, res) => {
    const result = await openMacLocationSettings();
    res.json(result);
});
app.post('/api/network/wifi-connect', async (req, res) => {
    const { ssid, password, iface } = req.body;
    const result = await connectToWifiNetwork(String(ssid || ''), password ? String(password) : undefined, iface || 'en0');
    res.json(result);
});
app.post('/api/network/wifi-toggle', async (req, res) => {
    const { enabled, iface } = req.body;
    const result = await toggleWifiPower(Boolean(enabled), iface || 'en0');
    res.json(result);
});
app.post('/api/network/ping', async (req, res) => {
    const { host, count } = req.body;
    const result = await runPingDiagnostic(host || '1.1.1.1', count || 3);
    res.json(result);
});
// --- GMAIL OAUTH2 & CONFIG ROUTES ---
app.get('/api/social/config', async (_req, res) => {
    const cfg = await loadConfig();
    res.json({
        hasGeminiKey: Boolean(cfg.geminiApiKey),
        gmailEmail: cfg.gmail?.email || '',
        gmailClientId: cfg.gmail?.clientId || '',
        hasGmailClientSecret: Boolean(cfg.gmail?.clientSecret),
        gmailRedirectUri: cfg.gmail?.redirectUri || 'http://localhost:4000/api/social/gmail/oauth/callback',
        hasGmailAppPassword: Boolean(cfg.gmail?.appPassword),
        hasGmailAccessToken: Boolean(cfg.gmail?.accessToken),
        hasGmailRefreshToken: Boolean(cfg.gmail?.refreshToken),
    });
});
app.post('/api/social/config', async (req, res) => {
    try {
        const updated = await saveConfig(req.body);
        res.json({
            ok: true,
            hasGeminiKey: Boolean(updated.geminiApiKey),
            gmailEmail: updated.gmail?.email || '',
            gmailClientId: updated.gmail?.clientId || '',
            hasGmailClientSecret: Boolean(updated.gmail?.clientSecret),
            gmailRedirectUri: updated.gmail?.redirectUri || 'http://localhost:4000/api/social/gmail/oauth/callback',
            hasGmailAppPassword: Boolean(updated.gmail?.appPassword),
            hasGmailAccessToken: Boolean(updated.gmail?.accessToken),
            hasGmailRefreshToken: Boolean(updated.gmail?.refreshToken),
        });
    }
    catch (err) {
        res.status(500).json({ ok: false, message: err.message });
    }
});
app.post('/api/social/gmail/reset', async (_req, res) => {
    try {
        const result = await resetGmailSession();
        res.json(result);
    }
    catch (err) {
        res.status(500).json({ ok: false, message: err.message });
    }
});
app.get('/api/social/gmail/oauth/url', async (req, res) => {
    const origin = `${req.protocol}://${req.get('host')}`;
    const result = await getGmailOAuthUrl(origin);
    res.json(result);
});
app.get('/api/social/gmail/oauth/callback', async (req, res) => {
    const code = String(req.query.code || '');
    const origin = `${req.protocol}://${req.get('host')}`;
    if (!code) {
        return res.status(400).send('Missing OAuth2 code parameter.');
    }
    const result = await handleGmailOAuthCallback(code, origin);
    if (result.ok) {
        res.send(`
      <!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>Gmail OAuth2 Connected</title>
          <style>
            body { font-family: -apple-system, sans-serif; background: #f8f9fa; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; }
            .card { background: white; padding: 32px; border-radius: 16px; border: 1px solid #e2e8f0; text-align: center; max-width: 420px; box-shadow: 0 10px 25px rgba(0,0,0,0.05); }
            .badge { display: inline-block; background: #ecfdf5; color: #059669; font-weight: 700; padding: 6px 12px; border-radius: 999px; font-size: 12px; margin-bottom: 12px; }
            h2 { margin: 0 0 8px; color: #0f172a; }
            p { color: #64748b; font-size: 14px; margin-bottom: 20px; }
            a { display: inline-block; background: #f26522; color: white; text-decoration: none; padding: 10px 20px; border-radius: 8px; font-weight: 600; font-size: 13px; }
          </style>
        </head>
        <body>
          <div class="card">
            <div class="badge">✓ OAUTH2 CONNECTED</div>
            <h2>Signed in as ${result.email}</h2>
            <p>Your Gmail account is now linked to SmartMac via Google OAuth 2.0. You can close this window or return to the dashboard.</p>
            <script>
              if (window.opener) {
                window.opener.postMessage({ type: 'GMAIL_OAUTH_SUCCESS', email: '${result.email}' }, '*');
                setTimeout(() => window.close(), 1500);
              }
            </script>
            <a href="http://localhost:5173">Return to Dashboard</a>
          </div>
        </body>
      </html>
    `);
    }
    else {
        res.status(400).send(`OAuth2 Error: ${result.error}`);
    }
});
app.get('/api/social/gmail', async (_req, res) => {
    const data = await fetchGmailMessages(12);
    res.json(data);
});
app.get('/api/social/gmail/unread-3d', async (_req, res) => {
    const data = await fetchUnreadGmail3Days(15);
    res.json(data);
});
app.post('/api/social/gmail/send', async (req, res) => {
    const { to, subject, body } = req.body;
    const result = await sendGmailMessage(to, subject, body);
    res.json(result);
});
app.post('/api/social/open-web', async (req, res) => {
    const { target } = req.body;
    const result = await openExternalWebApp(target);
    res.json(result);
});
// --- ADVANCED VPS & SSH MANAGER ROUTES ---
app.get('/api/vps/servers', async (_req, res) => {
    const servers = await listVpsServers();
    const keys = await listLocalSshKeys();
    res.json({ servers, keys });
});
app.post('/api/vps/servers', async (req, res) => {
    try {
        const servers = await saveVpsServer(req.body);
        res.json({ ok: true, servers });
    }
    catch (err) {
        res.status(400).json({ ok: false, message: err.message });
    }
});
app.delete('/api/vps/servers/:id', async (req, res) => {
    const servers = await deleteVpsServer(req.params.id);
    res.json({ ok: true, servers });
});
app.post('/api/vps/terminal', async (req, res) => {
    const result = await launchNativeSshTerminal(req.body);
    res.json(result);
});
app.post('/api/vps/exec', async (req, res) => {
    const { server, command } = req.body;
    const result = await executeRemoteVpsCommand(server, command);
    res.json(result);
});
app.get('/api/vps/ssh-keys', async (_req, res) => {
    const keys = await listLocalSshKeys();
    res.json({ keys });
});
app.post('/api/vps/inspect', async (req, res) => {
    const { server } = req.body;
    if (!server?.host)
        return res.status(400).json({ ok: false, error: 'Missing VPS server info' });
    const result = await inspectVpsOverviewViaSsh(server);
    res.json(result);
});
app.post('/api/vps/docker', async (req, res) => {
    const { server } = req.body;
    if (!server?.host)
        return res.status(400).json({ ok: false, containers: [], error: 'Missing VPS server info' });
    const result = await listVpsDockerViaSsh(server);
    res.json(result);
});
app.post('/api/vps/docker/action', async (req, res) => {
    const { server, containerId, action } = req.body;
    if (!server?.host)
        return res.status(400).json({ ok: false, output: 'Missing VPS server info' });
    recordAuditEvent('vps', `ssh_docker_${action}`, `${server.host}:${containerId}`, 'ok');
    const result = await runVpsDockerActionViaSsh(server, String(containerId || ''), action);
    res.json(result);
});
// --- SCREEN CAPTURE, SCREEN RECORDER & AUDIO RECORDER ROUTES ---
app.get('/api/media/list', async (_req, res) => {
    try {
        const items = await listCapturedMedia();
        res.json({ dir: MEDIA_CAPTURES_DIR, items });
    }
    catch (err) {
        res.status(500).json({ error: err.message });
    }
});
app.post('/api/media/screenshot-os', async (req, res) => {
    const { mode } = req.body;
    const result = await takeNativeOsScreenshot(mode === 'interactive' ? 'interactive' : 'fullscreen');
    res.json(result);
});
app.post('/api/media/save', async (req, res) => {
    try {
        const { filename, base64Data, type } = req.body;
        const result = await saveBase64MediaFile(filename, base64Data, type || 'screenshot');
        res.json(result);
    }
    catch (err) {
        res.status(400).json({ ok: false, message: err.message });
    }
});
app.delete('/api/media/file/:name', async (req, res) => {
    try {
        const result = await deleteMediaFile(req.params.name);
        res.json(result);
    }
    catch (err) {
        res.status(400).json({ ok: false, message: err.message });
    }
});
app.get('/api/media/file/:name', (req, res) => {
    const safeBase = path.basename(req.params.name);
    const fullPath = path.join(MEDIA_CAPTURES_DIR, safeBase);
    if (!fs.existsSync(fullPath)) {
        return res.status(404).end();
    }
    res.sendFile(fullPath);
});
// --- 7-DAY DOCKER METRICS & HTTP ENDPOINT ANALYTICS (Transparently proxied via x-target-node!) ---
startDockerMetricsRecorder();
app.get('/api/docker/metrics/history', async (req, res) => {
    try {
        const container = String(req.query.container || '').trim();
        const range = String(req.query.range || '24h').trim();
        if (!container)
            return res.status(400).json({ ok: false, error: 'Missing container query param' });
        const data = await getContainerMetricsHistory(container, range);
        res.json(data);
    }
    catch (err) {
        res.status(500).json({ ok: false, error: err.message });
    }
});
app.get('/api/docker/metrics/summary', async (req, res) => {
    try {
        const range = String(req.query.range || '24h').trim();
        const data = await getDockerMetricsSummary(range);
        res.json(data);
    }
    catch (err) {
        res.status(500).json({ ok: false, error: err.message });
    }
});
app.get('/api/docker/analytics/http', async (req, res) => {
    try {
        const containerId = String(req.query.container || '').trim();
        const since = String(req.query.since || '24h').trim();
        const tail = Number(req.query.tail) || 2000;
        const fresh = req.query.fresh === '1';
        if (!containerId)
            return res.status(400).json({ ok: false, error: 'Missing container query param' });
        const data = await analyzeContainerHttpLogs(containerId, { since, tail, fresh });
        res.json(data);
    }
    catch (err) {
        res.status(500).json({ ok: false, error: err.message });
    }
});
// --- AGENT NODE API ROUTES (called by Master Orchestrator on each VM) ---
app.get('/api/node/telemetry', nodeSecretAuthGuard, async (_req, res) => {
    try {
        const data = await getLocalNodeTelemetry();
        res.json(data);
    }
    catch (err) {
        res.status(500).json({ error: err.message });
    }
});
app.get('/api/node/docker', nodeSecretAuthGuard, async (_req, res) => {
    const data = await listLocalDockerContainers();
    res.json(data);
});
app.post('/api/node/docker/action', nodeSecretAuthGuard, async (req, res) => {
    const { containerId, action } = req.body;
    const result = await runLocalDockerAction(String(containerId || ''), action);
    res.json(result);
});
app.post('/api/node/exec', nodeSecretAuthGuard, async (req, res) => {
    const { command } = req.body;
    const result = await execLocalNodeCommand(String(command || ''));
    res.json(result);
});
// --- MASTER CLUSTER ORCHESTRATOR ROUTES (manage N remote VMs from 1 web UI) ---
app.get('/api/cluster/hub/token', async (_req, res) => {
    const token = await getOrCreateHubToken();
    res.json({ ok: true, token, hubUrl: DEFAULT_HUB_URL });
});
app.post('/api/cluster/hub/regenerate', async (_req, res) => {
    const token = await regenerateHubToken();
    res.json({ ok: true, token, hubUrl: DEFAULT_HUB_URL });
});
app.get('/api/cluster/nodes', async (req, res) => {
    const [directNodes, hubNodes] = await Promise.all([
        listClusterNodes(),
        fetchHubNodes(req.query.fresh === '1'),
    ]);
    res.json({
        nodes: [
            ...hubNodes.map((h) => ({
                id: h.nodeId,
                name: h.name,
                url: 'Auto-Join Hub (Zero Port)',
                tags: ['Auto-Join', h.platform],
                viaHub: true,
                secret: '',
                hasSecret: true,
            })),
            ...directNodes.map((n) => ({
                ...n,
                secret: n.secret ? '••••••••' : '',
                hasSecret: Boolean(n.secret),
            })),
        ],
    });
});
app.post('/api/cluster/nodes', async (req, res) => {
    try {
        const nodes = await saveClusterNode(req.body);
        res.json({ ok: true, nodes });
    }
    catch (err) {
        res.status(400).json({ ok: false, message: err.message });
    }
});
app.delete('/api/cluster/nodes/:id', async (req, res) => {
    if (req.params.id.startsWith('hub-')) {
        await deleteHubNode(req.params.id);
        return res.json({ ok: true });
    }
    const nodes = await deleteClusterNode(req.params.id);
    res.json({ ok: true, nodes });
});
app.get('/api/cluster/fleet', async (req, res) => {
    try {
        const [directFleet, hubNodes] = await Promise.all([
            pollAllClusterNodes(),
            fetchHubNodes(req.query.fresh === '1'),
        ]);
        const hubFleet = hubNodes.map((h) => ({
            nodeId: h.nodeId,
            name: h.name,
            url: `Auto-Join (${h.hostname})`,
            online: h.online,
            latencyMs: h.online ? Math.max(1, Math.round((Date.now() - h.lastSeen) / 1000)) : undefined,
            cpuLoad: h.cpuLoad,
            ramPercent: h.ramPercent,
            diskPercent: h.diskPercent,
            dockerCount: h.dockerCount,
            viaHub: true,
            error: h.online ? undefined : 'No heartbeat in last 22s',
        }));
        res.json({ fleet: [...hubFleet, ...directFleet], checkedAt: Date.now() });
    }
    catch (err) {
        res.status(500).json({ error: err.message });
    }
});
app.get('/api/cluster/nodes/:id/docker', async (req, res) => {
    const lite = req.query.lite === '1';
    const forceRefresh = req.query.fresh === '1';
    if (req.params.id === 'local') {
        return res.json(await listLocalDockerContainers({ lite, forceRefresh }));
    }
    if (req.params.id.startsWith('hub-')) {
        const hubNodes = await fetchHubNodes(forceRefresh);
        const found = hubNodes.find((h) => h.nodeId === req.params.id);
        if (!found)
            return res.json({ available: false, containers: [], images: [] });
        return res.json({
            available: true,
            containers: found.containers || [],
            images: found.images || [],
        });
    }
    const data = await getRemoteNodeDocker(req.params.id);
    res.json(data);
});
app.post('/api/cluster/nodes/:id/docker/action', async (req, res) => {
    const { containerId, action } = req.body;
    if (req.params.id === 'local') {
        return res.json(await runLocalDockerAction(String(containerId || ''), action));
    }
    if (req.params.id.startsWith('hub-')) {
        const result = await dispatchHubCommand(req.params.id, {
            kind: 'docker_action',
            containerId: String(containerId || ''),
            action,
        });
        return res.json(result);
    }
    const result = await runRemoteNodeDockerAction(req.params.id, String(containerId || ''), action);
    res.json(result);
});
app.post('/api/cluster/nodes/:id/docker/logs', async (req, res) => {
    const { containerId, tail, since, timestamps } = req.body || {};
    if (req.params.id === 'local') {
        const result = await getLocalDockerLogs(String(containerId || ''), { tail, since, timestamps });
        return res.json(result);
    }
    if (req.params.id.startsWith('hub-')) {
        const result = await dispatchHubCommand(req.params.id, {
            kind: 'docker_action',
            containerId: String(containerId || ''),
            action: 'logs',
        });
        return res.json({ ok: result.ok, lines: result.output ? result.output.split('\n') : [], raw: result.output });
    }
    const fallback = await runRemoteNodeDockerAction(req.params.id, String(containerId || ''), 'logs');
    const lines = fallback.output ? fallback.output.split('\n') : [];
    res.json({ ok: fallback.ok, lines, raw: fallback.output });
});
app.post('/api/cluster/nodes/:id/docker/images/remove', async (req, res) => {
    const { imageIds, force } = req.body || {};
    recordAuditEvent('docker', 'remove_images', req.params.id, 'ok', `${(imageIds || []).length} image(s)`);
    if (req.params.id === 'local') {
        const result = await removeLocalDockerImages(Array.isArray(imageIds) ? imageIds : [], Boolean(force));
        return res.json(result);
    }
    if (req.params.id.startsWith('hub-')) {
        const cleanIds = (Array.isArray(imageIds) ? imageIds : [])
            .map((id) => String(id || '').replace(/[^a-zA-Z0-9._:/@-]/g, ''))
            .filter(Boolean);
        if (cleanIds.length === 0)
            return res.json({ ok: false, output: 'No valid image IDs provided.' });
        const flag = force ? '-f ' : '';
        const result = await dispatchHubCommand(req.params.id, {
            kind: 'exec',
            command: `docker rmi ${flag}${cleanIds.join(' ')}`,
        });
        return res.json(result);
    }
    res.status(400).json({ ok: false, output: 'Batch image removal is supported on local & Auto-Join VM nodes.' });
});
app.post('/api/cluster/nodes/:id/docker/images/prune', async (req, res) => {
    recordAuditEvent('docker', 'prune_unused_images', req.params.id, 'ok');
    if (req.params.id === 'local') {
        const result = await pruneUnusedLocalDockerImages();
        return res.json(result);
    }
    if (req.params.id.startsWith('hub-')) {
        const result = await dispatchHubCommand(req.params.id, {
            kind: 'exec',
            command: 'docker image prune -a -f',
        });
        return res.json(result);
    }
    res.status(400).json({ ok: false, output: 'Image prune is supported on local & Auto-Join VM nodes.' });
});
app.post('/api/cluster/broadcast', async (req, res) => {
    const { nodeIds, command } = req.body;
    const results = await broadcastCommandToNodes(Array.isArray(nodeIds) ? nodeIds : [], String(command || ''));
    res.json({ ok: true, results });
});
function buildSelfUpdateShellCommand(force = false) {
    // Runs in background via ephemeral helper container so it works on BOTH old & new smartmac-agent containers
    // and never hits the 18s Hub command timeout while pulling layers.
    const checkDiff = force
        ? 'true'
        : '[ "$(docker inspect --format "{{.Image}}" "$2" 2>/dev/null)" != "$(docker image inspect --format "{{.Id}}" "$1" 2>/dev/null)" ]';
    return [
        'IMG="${SMARTMAC_IMAGE:-211020/smartmac-agent:latest}"',
        'NAME="${SMARTMAC_CONTAINER_NAME:-smartmac-agent}"',
        'NODE="${SMARTMAC_NODE_NAME:-$(docker info --format "{{.Name}}" 2>/dev/null)}"',
        `nohup sh -c 'docker pull "$1" >/tmp/sm-update.log 2>&1 && if ${checkDiff}; then docker run --rm -d -v /var/run/docker.sock:/var/run/docker.sock -e T_NAME="$2" -e T_IMG="$1" -e T_TOK="$3" -e T_NODE="$4" "$1" sh -c "sleep 2 && docker rm -f \\"\\$T_NAME\\" >/dev/null 2>&1 || true; docker run -d --name \\"\\$T_NAME\\" --restart unless-stopped -v /var/run/docker.sock:/var/run/docker.sock -v /:/hostfs -e SMARTMAC_HUB_TOKEN=\\"\\$T_TOK\\" -e SMARTMAC_NODE_NAME=\\"\\$T_NODE\\" \\"\\$T_IMG\\"" >>/tmp/sm-update.log 2>&1; fi' _ "$IMG" "$NAME" "$SMARTMAC_HUB_TOKEN" "$NODE" >/dev/null 2>&1 &`,
        'echo "Upgrade started in background (pulling $IMG & swapping $NAME if newer — ~15s)"',
    ].join('; ');
}
app.post('/api/cluster/nodes/:id/update', async (req, res) => {
    const id = req.params.id;
    const force = Boolean(req.body?.force);
    recordAuditEvent('cluster', 'self_update_agent', id, 'ok');
    if (!id.startsWith('hub-')) {
        return res.status(400).json({ ok: false, output: '1-Click Auto-Update is supported for Auto-Join Hub VMs.' });
    }
    const result = await dispatchHubCommand(id, {
        kind: 'exec',
        command: buildSelfUpdateShellCommand(force),
    });
    res.json(result);
});
app.post('/api/cluster/update-all', async (req, res) => {
    const force = Boolean(req.body?.force);
    recordAuditEvent('cluster', 'self_update_all_agents', 'fleet', 'ok');
    const hubNodes = await fetchHubNodes(true);
    const onlineHubs = hubNodes.filter((h) => h.online);
    const cmd = buildSelfUpdateShellCommand(force);
    const results = await Promise.all(onlineHubs.map(async (h) => {
        const r = await dispatchHubCommand(h.nodeId, {
            kind: 'exec',
            command: cmd,
        });
        return { nodeId: h.nodeId, name: h.name, ok: r.ok, output: r.output };
    }));
    res.json({ ok: true, count: results.length, results });
});
// --- AI AGENT CHAT & PROVIDER CONFIG ROUTES ---
app.get('/api/agent/config', async (_req, res) => {
    const cfg = await loadAiConfig();
    res.json({
        provider: cfg.provider,
        model: cfg.model,
        baseUrl: cfg.baseUrl,
        hasApiKey: Boolean(cfg.apiKey && cfg.apiKey.length >= 8),
    });
});
app.post('/api/agent/config', async (req, res) => {
    try {
        const saved = await saveAiConfig(req.body || {});
        res.json({
            ok: true,
            provider: saved.provider,
            model: saved.model,
            baseUrl: saved.baseUrl,
            hasApiKey: Boolean(saved.apiKey && saved.apiKey.length >= 8),
        });
    }
    catch (err) {
        res.status(400).json({ ok: false, error: err.message });
    }
});
app.post('/api/agent/chat', async (req, res) => {
    try {
        const { message, history, lang, targetContainer, _masterAiConfig } = req.body;
        const result = await processAgentMessage(message || '', history || [], lang || 'vi', _masterAiConfig, targetContainer);
        res.json(result);
    }
    catch (err) {
        res.status(500).json({ error: err.message });
    }
});
// --- SERVE BUNDLED PRODUCTION FRONTEND FOR SINGLE-COMMAND CLI ---
const distDir = path.resolve(__dirname, '../dist');
if (fs.existsSync(distDir)) {
    const assetsDir = path.join(distDir, 'assets');
    const assetCache = new Map();
    const guessAssetContentType = (filePath) => {
        if (filePath.endsWith('.js') || filePath.endsWith('.mjs'))
            return 'application/javascript; charset=utf-8';
        if (filePath.endsWith('.css'))
            return 'text/css; charset=utf-8';
        if (filePath.endsWith('.svg'))
            return 'image/svg+xml';
        if (filePath.endsWith('.json'))
            return 'application/json; charset=utf-8';
        if (filePath.endsWith('.woff2'))
            return 'font/woff2';
        return 'application/octet-stream';
    };
    app.get('/assets/*', async (req, res, next) => {
        try {
            const rel = req.path.replace(/^\/assets\//, '');
            if (!rel || rel.includes('..') || rel.includes('\0'))
                return next();
            const fullPath = path.resolve(assetsDir, rel);
            if (!fullPath.startsWith(assetsDir + path.sep))
                return next();
            let cached = assetCache.get(rel);
            if (!cached) {
                const stat = await fs.promises.stat(fullPath).catch(() => null);
                if (!stat || !stat.isFile())
                    return next();
                const raw = await fs.promises.readFile(fullPath);
                const contentType = guessAssetContentType(fullPath);
                const gz = shouldCompressContentType(contentType) ? await gzipAsync(raw, { level: 6 }) : raw;
                cached = { raw, gz, contentType };
                if (assetCache.size < 64) {
                    assetCache.set(rel, cached);
                }
            }
            res.setHeader('Content-Type', cached.contentType);
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            res.setHeader('Vary', 'Accept-Encoding');
            const acceptEnc = String(req.headers['accept-encoding'] || '');
            if (acceptEnc.includes('gzip') && cached.gz !== cached.raw && cached.gz.length < cached.raw.length) {
                res.setHeader('Content-Encoding', 'gzip');
                return res.send(cached.gz);
            }
            return res.send(cached.raw);
        }
        catch {
            return next();
        }
    });
    app.use(express.static(distDir, {
        setHeaders: (res, filePath) => {
            if (filePath.endsWith('index.html')) {
                res.setHeader('Cache-Control', 'no-cache');
            }
        },
    }));
    app.get('*', (req, res, next) => {
        if (req.path.startsWith('/api') || req.path.startsWith('/ws'))
            return next();
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(path.join(distDir, 'index.html'));
    });
}
// --- HTTP & WEBSOCKET SERVER FOR REAL-TIME TELEMETRY & WEB TERMINAL ---
let currentPort = Number(process.env.PORT) || 4000;
const HOST = process.env.HOST || '127.0.0.1';
const server = createServer(app);
const wss = new WebSocketServer({ noServer: true });
const terminalWss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
    const origin = req.headers.origin;
    if (origin && process.env.HOST !== '0.0.0.0' && !isTrustedOriginOrHost(origin)) {
        recordAuditEvent('security', 'ws_origin_blocked', origin, 'blocked', url.pathname);
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
    }
    if (url.pathname === '/ws') {
        wss.handleUpgrade(req, socket, head, (ws) => {
            wss.emit('connection', ws, req);
        });
        return;
    }
    if (url.pathname === '/ws/terminal') {
        const token = url.searchParams.get('token') || '';
        if (!isWsAuthorized(token)) {
            recordAuditEvent('terminal', 'ws_unauthorized', '/ws/terminal', 'blocked', 'Admin PIN required');
            socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
            socket.destroy();
            return;
        }
        terminalWss.handleUpgrade(req, socket, head, (ws) => {
            terminalWss.emit('connection', ws, req);
        });
        return;
    }
    socket.destroy();
});
terminalWss.on('connection', (ws) => {
    attachTerminalSession(ws);
});
const clients = new Set();
wss.on('connection', async (ws, req) => {
    // Block external origin WebSocket hijacking (allow Cloud Master domain when HOST=0.0.0.0)
    const origin = req.headers.origin;
    if (origin && process.env.HOST !== '0.0.0.0' && !isTrustedOriginOrHost(origin)) {
        ws.close(1008, 'Untrusted origin');
        return;
    }
    clients.add(ws);
    try {
        const initial = await getSystemSnapshot();
        if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'snapshot', data: initial }));
        }
    }
    catch {
        // ignore
    }
    ws.on('close', () => {
        clients.delete(ws);
    });
});
setInterval(async () => {
    if (clients.size === 0)
        return;
    try {
        const snapshot = await getSystemSnapshot();
        const payload = JSON.stringify({ type: 'snapshot', data: snapshot });
        for (const client of clients) {
            if (client.readyState === WebSocket.OPEN) {
                client.send(payload);
            }
        }
    }
    catch {
        // ignore
    }
}, 2000);
server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
        console.log(`⚠️  Port ${currentPort} is already in use — switching to port ${currentPort + 1}...`);
        currentPort += 1;
        setTimeout(() => {
            server.listen(currentPort, HOST);
        }, 250);
    }
    else {
        console.error('Server error:', err);
    }
});
server.listen(currentPort, HOST, () => {
    console.log(`SmartMac Agent Server listening securely on http://${HOST}:${currentPort} (Loopback Protected)`);
    // Non-blocking warm-up so first UI open immediately hits warm snapshot & Docker caches
    setTimeout(() => {
        getSystemSnapshot().catch(() => { });
        listLocalDockerContainers().catch(() => { });
    }, 250);
});
