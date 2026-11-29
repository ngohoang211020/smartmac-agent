import fs from 'fs';
import { spawn, execFile } from 'child_process';
import { promisify } from 'util';
import { getSecurityStatus, recordAuditEvent, setAllowedRemoteHost } from '../security.js';
const execFileAsync = promisify(execFile);
let tunnelProc = null;
let tunnelUrl = null;
let tunnelStartedAt = null;
let tunnelError = null;
function findBinary(name, extraPaths) {
    for (const p of extraPaths) {
        if (fs.existsSync(p))
            return p;
    }
    return null;
}
async function resolveBinary(name, extraPaths) {
    const direct = findBinary(name, extraPaths);
    if (direct)
        return direct;
    try {
        const cmd = process.platform === 'win32' ? 'where' : 'which';
        const { stdout } = await execFileAsync(cmd, [name], { timeout: 2500 });
        const first = (stdout || '').split('\n')[0]?.trim();
        return first || null;
    }
    catch {
        return null;
    }
}
export async function getRemoteAccessStatus(port) {
    const cloudflaredPath = await resolveBinary('cloudflared', [
        '/opt/homebrew/bin/cloudflared',
        '/usr/local/bin/cloudflared',
        '/usr/bin/cloudflared',
    ]);
    const brewPath = process.platform === 'darwin'
        ? await resolveBinary('brew', ['/opt/homebrew/bin/brew', '/usr/local/bin/brew'])
        : null;
    let tailscaleInstalled = false;
    let tailscaleIp = null;
    const tsPath = await resolveBinary('tailscale', [
        '/Applications/Tailscale.app/Contents/MacOS/Tailscale',
        '/opt/homebrew/bin/tailscale',
        '/usr/local/bin/tailscale',
        '/usr/bin/tailscale',
    ]);
    if (tsPath) {
        tailscaleInstalled = true;
        try {
            const { stdout } = await execFileAsync(tsPath, ['ip', '-4'], { timeout: 2500 });
            const ip = (stdout || '').split('\n')[0]?.trim();
            if (ip && /^\d+\.\d+\.\d+\.\d+$/.test(ip)) {
                tailscaleIp = ip;
            }
        }
        catch {
            // tailscale not connected
        }
    }
    const sec = getSecurityStatus();
    return {
        pinEnabled: sec.pinEnabled,
        port,
        cloudflaredInstalled: Boolean(cloudflaredPath),
        canAutoInstallCloudflared: Boolean(brewPath),
        tunnelRunning: Boolean(tunnelProc && !tunnelProc.killed && tunnelUrl),
        tunnelUrl,
        tunnelStartedAt,
        tunnelError,
        tailscaleInstalled,
        tailscaleIp,
        tailscaleUrl: tailscaleIp ? `http://${tailscaleIp}:${port}` : null,
    };
}
export async function startCloudflareTunnel(port) {
    const sec = getSecurityStatus();
    if (!sec.pinEnabled) {
        return {
            ok: false,
            message: 'Please enable Admin PIN first before starting Remote Access.',
        };
    }
    if (tunnelProc && !tunnelProc.killed && tunnelUrl) {
        return { ok: true, url: tunnelUrl, message: 'Remote Access tunnel is already running.' };
    }
    const bin = await resolveBinary('cloudflared', [
        '/opt/homebrew/bin/cloudflared',
        '/usr/local/bin/cloudflared',
        '/usr/bin/cloudflared',
    ]);
    if (!bin) {
        return {
            ok: false,
            message: 'cloudflared is not installed yet. Click "Install cloudflared" or run: brew install cloudflared',
        };
    }
    stopCloudflareTunnel();
    tunnelError = null;
    return new Promise((resolve) => {
        let settled = false;
        const proc = spawn(bin, ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${port}`], {
            env: process.env,
        });
        tunnelProc = proc;
        const finish = (res) => {
            if (settled)
                return;
            settled = true;
            resolve(res);
        };
        const handleOutput = (chunk) => {
            const text = chunk.toString('utf-8');
            const match = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
            if (match && !tunnelUrl) {
                tunnelUrl = match[0];
                tunnelStartedAt = Date.now();
                try {
                    const host = new URL(tunnelUrl).hostname;
                    setAllowedRemoteHost(host);
                }
                catch {
                    // ignore
                }
                recordAuditEvent('security', 'remote_tunnel_started', tunnelUrl, 'ok');
                finish({ ok: true, url: tunnelUrl, message: 'Remote Access HTTPS Tunnel is live!' });
            }
        };
        proc.stdout?.on('data', handleOutput);
        proc.stderr?.on('data', handleOutput);
        proc.on('error', (err) => {
            tunnelError = err.message;
            stopCloudflareTunnel();
            finish({ ok: false, message: `Failed to start cloudflared: ${err.message}` });
        });
        proc.on('exit', (code) => {
            if (!settled) {
                tunnelError = `cloudflared exited with code ${code}`;
                finish({ ok: false, message: tunnelError });
            }
            tunnelProc = null;
            tunnelUrl = null;
            tunnelStartedAt = null;
            setAllowedRemoteHost(null);
        });
        setTimeout(() => {
            if (!settled) {
                tunnelError = 'Timed out waiting for Cloudflare Tunnel URL (15s). Check internet connection.';
                stopCloudflareTunnel();
                finish({ ok: false, message: tunnelError });
            }
        }, 15000);
    });
}
export function stopCloudflareTunnel() {
    if (tunnelProc && !tunnelProc.killed) {
        try {
            tunnelProc.kill('SIGTERM');
        }
        catch {
            // ignore
        }
    }
    if (tunnelUrl) {
        recordAuditEvent('security', 'remote_tunnel_stopped', tunnelUrl, 'ok');
    }
    tunnelProc = null;
    tunnelUrl = null;
    tunnelStartedAt = null;
    setAllowedRemoteHost(null);
    return { ok: true, message: 'Remote Access tunnel stopped.' };
}
export async function installCloudflaredTool() {
    if (process.platform !== 'darwin') {
        return {
            ok: false,
            message: 'Auto-install via Homebrew is supported on macOS. On Linux/Windows, install cloudflared from developers.cloudflare.com.',
        };
    }
    const brew = await resolveBinary('brew', ['/opt/homebrew/bin/brew', '/usr/local/bin/brew']);
    if (!brew) {
        return { ok: false, message: 'Homebrew (brew) not found. Please install cloudflared manually.' };
    }
    try {
        await execFileAsync(brew, ['install', 'cloudflared'], { timeout: 120000 });
        recordAuditEvent('security', 'install_cloudflared', 'homebrew', 'ok');
        return { ok: true, message: 'Installed cloudflared successfully! You can now start Remote Access.' };
    }
    catch (err) {
        return { ok: false, message: (err.stderr || err.message || 'brew install cloudflared failed').trim() };
    }
}
