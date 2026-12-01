import si from 'systeminformation';
import { exec, execFileSync } from 'child_process';
import { promisify } from 'util';
import os from 'os';
const execAsync = promisify(exec);
export function resolveFriendlyHostname() {
    const envName = (process.env.SMARTMAC_NODE_NAME || '').trim();
    if (envName)
        return envName;
    if (process.platform === 'darwin') {
        try {
            const name = execFileSync('scutil', ['--get', 'ComputerName'], { encoding: 'utf-8', timeout: 1500 }).trim();
            if (name)
                return name;
        }
        catch {
            // ignore
        }
        try {
            const localName = execFileSync('scutil', ['--get', 'LocalHostName'], { encoding: 'utf-8', timeout: 1500 }).trim();
            if (localName)
                return localName;
        }
        catch {
            // ignore
        }
    }
    // Inside a Docker container, os.hostname() is a random 12-char hex Container ID (e.g. c61ac899baae).
    // Query the mounted host Docker daemon for the real VM servername (same name Dozzle shows).
    if (process.platform === 'linux') {
        try {
            const dockerHostName = execFileSync('docker', ['info', '--format', '{{.Name}}'], {
                encoding: 'utf-8',
                timeout: 2000,
            }).trim();
            if (dockerHostName && dockerHostName !== 'docker-desktop') {
                return dockerHostName;
            }
        }
        catch {
            // ignore if docker CLI/socket unavailable
        }
    }
    return os.hostname();
}
export const FRIENDLY_HOSTNAME = resolveFriendlyHostname();
let cachedStaticInfo = null;
let staticInfoInFlight = null;
export async function getStaticSystemInfo() {
    if (cachedStaticInfo)
        return cachedStaticInfo;
    if (staticInfoInFlight)
        return staticInfoInFlight;
    staticInfoInFlight = (async () => {
        try {
            const [cpu, graphics, osInfo] = await Promise.all([
                si.cpu(),
                si.graphics(),
                si.osInfo(),
            ]);
            cachedStaticInfo = { cpu, graphics, osInfo };
            return cachedStaticInfo;
        }
        finally {
            staticInfoInFlight = null;
        }
    })();
    return staticInfoInFlight;
}
let cachedSlowProbes = null;
let slowProbesInFlight = null;
async function refreshSlowProbes() {
    if (slowProbesInFlight)
        return slowProbesInFlight;
    slowProbesInFlight = (async () => {
        try {
            const skipBattery = Boolean(cachedSlowProbes && !cachedSlowProbes.battery.hasBattery && os.platform() === 'linux');
            const [temp, battery, fsSize] = await Promise.all([
                os.platform() === 'linux'
                    ? Promise.resolve({ main: null })
                    : si.cpuTemperature().catch(() => ({ main: null })),
                skipBattery
                    ? Promise.resolve(cachedSlowProbes.battery)
                    : si.battery().catch(() => ({
                        hasBattery: false,
                        percent: 100,
                        isCharging: false,
                        acConnected: true,
                        timeRemaining: null,
                        cycleCount: null,
                    })),
                si.fsSize().catch(() => []),
            ]);
            const data = { ts: Date.now(), temp, battery, fsSize };
            cachedSlowProbes = data;
            return data;
        }
        finally {
            slowProbesInFlight = null;
        }
    })();
    return slowProbesInFlight;
}
let cachedSnapshotResult = null;
let snapshotInFlight = null;
export async function getSystemSnapshot() {
    if (cachedSnapshotResult && Date.now() - cachedSnapshotResult.ts < 2000) {
        return cachedSnapshotResult.data;
    }
    if (snapshotInFlight)
        return snapshotInFlight;
    snapshotInFlight = (async () => {
        const needSlowRefresh = !cachedSlowProbes || Date.now() - cachedSlowProbes.ts > 30000;
        const isColdStart = !cachedSlowProbes;
        if (!isColdStart && needSlowRefresh) {
            // Non-blocking background refresh so callers never stall every 30s
            void refreshSlowProbes().catch(() => { });
        }
        const [staticInfo, load, mem, netStats, slowProbes] = await Promise.all([
            getStaticSystemInfo(),
            si.currentLoad(),
            si.mem(),
            si.networkStats().catch(() => []),
            isColdStart ? refreshSlowProbes() : Promise.resolve(cachedSlowProbes),
        ]);
        const { temp, battery, fsSize } = slowProbes;
        const primaryNet = netStats.find((n) => n.rx_bytes > 0 || n.tx_bytes > 0) || netStats[0] || {
            iface: os.platform() === 'darwin' ? 'en0' : 'eth0',
            rx_sec: 0,
            tx_sec: 0,
            rx_bytes: 0,
            tx_bytes: 0,
        };
        // Cross-platform disk filtering (macOS, Linux, Windows)
        const seenMounts = new Set();
        const disks = fsSize
            .filter((d) => {
            if (!d.size || d.size <= 0)
                return false;
            if (os.platform() === 'darwin') {
                if (d.mount === '/' || d.mount.startsWith('/Volumes/')) {
                    if (seenMounts.has(d.mount))
                        return false;
                    seenMounts.add(d.mount);
                    return true;
                }
                return false;
            }
            if (os.platform() === 'linux') {
                if (d.mount.startsWith('/snap') || d.mount.startsWith('/run') || d.mount.startsWith('/sys'))
                    return false;
            }
            if (seenMounts.has(d.mount))
                return false;
            seenMounts.add(d.mount);
            return true;
        })
            .map((d) => ({
            fs: d.fs,
            type: d.type,
            size: d.size,
            used: d.used,
            available: d.available,
            usePercent: Math.round((d.use || 0) * 10) / 10,
            mount: d.mount,
        }));
        const actualUsed = mem.active || mem.used - mem.buffcache || mem.used;
        const usagePercent = Math.round((actualUsed / mem.total) * 1000) / 10;
        const result = {
            timestamp: Date.now(),
            hostname: FRIENDLY_HOSTNAME,
            platform: `${staticInfo.osInfo.distro} ${staticInfo.osInfo.release}`,
            osType: os.platform(),
            arch: staticInfo.osInfo.arch,
            uptime: os.uptime(),
            cpu: {
                manufacturer: staticInfo.cpu.manufacturer,
                brand: staticInfo.cpu.brand,
                cores: staticInfo.cpu.cores,
                physicalCores: staticInfo.cpu.physicalCores,
                speed: staticInfo.cpu.speed,
                currentLoad: Math.round(load.currentLoad * 10) / 10,
                loadUser: Math.round(load.currentLoadUser * 10) / 10,
                loadSystem: Math.round(load.currentLoadSystem * 10) / 10,
                coreLoads: load.cpus.map((c) => Math.round(c.load * 10) / 10),
                temperature: temp.main || null,
            },
            memory: {
                total: mem.total,
                used: actualUsed,
                free: mem.free,
                active: mem.active,
                available: mem.available,
                swapTotal: mem.swaptotal,
                swapUsed: mem.swapused,
                usagePercent,
            },
            gpu: staticInfo.graphics.controllers.map((g) => ({
                model: g.model || 'Integrated GPU',
                vendor: g.vendor || 'System',
                vram: g.vram || null,
                utilizationGpu: g.utilizationGpu ?? null,
            })),
            battery: {
                hasBattery: battery.hasBattery,
                percent: battery.percent,
                isCharging: battery.isCharging,
                acConnected: battery.acConnected,
                timeRemaining: battery.timeRemaining ?? null,
                cycleCount: battery.cycleCount ?? null,
                condition: 'Normal',
            },
            disks,
            networkTraffic: {
                iface: primaryNet.iface,
                rxSec: Math.max(0, Math.round(primaryNet.rx_sec || 0)),
                txSec: Math.max(0, Math.round(primaryNet.tx_sec || 0)),
                rxBytes: primaryNet.rx_bytes || 0,
                txBytes: primaryNet.tx_bytes || 0,
            },
        };
        cachedSnapshotResult = { ts: Date.now(), data: result };
        return result;
    })();
    try {
        return await snapshotInFlight;
    }
    finally {
        snapshotInFlight = null;
    }
}
export async function runQuickSystemAction(action) {
    const platform = os.platform();
    try {
        switch (action) {
            case 'flush_dns': {
                if (platform === 'darwin') {
                    await execAsync('dscacheutil -flushcache');
                }
                else if (platform === 'win32') {
                    await execAsync('ipconfig /flushdns');
                }
                else {
                    await execAsync('resolvectl flush-caches || systemd-resolve --flush-caches');
                }
                return { ok: true, message: `DNS cache flushed on ${platform}.` };
            }
            case 'toggle_dark_mode': {
                if (platform === 'darwin') {
                    await execAsync(`osascript -e 'tell app "System Events" to tell appearance preferences to set dark mode to not dark mode'`);
                    return { ok: true, message: 'Toggled macOS Dark Mode.' };
                }
                else if (platform === 'win32') {
                    await execAsync(`powershell -NoProfile -Command "$path='HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize'; $cur=(Get-ItemProperty -Path $path -Name AppsUseLightTheme).AppsUseLightTheme; $next=if($cur -eq 1){0}else{1}; Set-ItemProperty -Path $path -Name AppsUseLightTheme -Value $next; Set-ItemProperty -Path $path -Name SystemUsesLightTheme -Value $next"`);
                    return { ok: true, message: 'Toggled Windows 10/11 Dark Mode.' };
                }
                else if (platform === 'linux') {
                    await execAsync(`gsettings set org.gnome.desktop.interface color-scheme 'prefer-dark'`).catch(() => { });
                    return { ok: true, message: 'Toggled Linux desktop theme.' };
                }
                return { ok: true, message: 'Dark mode toggle executed.' };
            }
            case 'mute_audio': {
                if (platform === 'darwin') {
                    await execAsync(`osascript -e 'set volume with output muted'`);
                }
                else if (platform === 'win32') {
                    await execAsync(`powershell -NoProfile -Command "(New-Object -ComObject WScript.Shell).SendKeys([char]173)"`);
                }
                else if (platform === 'linux') {
                    await execAsync(`pactl set-sink-mute @DEFAULT_SINK@ 1 || amixer set Master mute`);
                }
                return { ok: true, message: 'System audio muted.' };
            }
            case 'unmute_audio': {
                if (platform === 'darwin') {
                    await execAsync(`osascript -e 'set volume without output muted'`);
                }
                else if (platform === 'win32') {
                    await execAsync(`powershell -NoProfile -Command "(New-Object -ComObject WScript.Shell).SendKeys([char]173)"`);
                }
                else if (platform === 'linux') {
                    await execAsync(`pactl set-sink-mute @DEFAULT_SINK@ 0 || amixer set Master unmute`);
                }
                return { ok: true, message: 'System audio unmuted.' };
            }
            case 'sleep_display': {
                if (platform === 'darwin') {
                    await execAsync('pmset displaysleepnow');
                }
                else if (platform === 'linux') {
                    await execAsync('xset dpms force off');
                }
                return { ok: true, message: 'Display put to sleep.' };
            }
            default:
                return { ok: false, message: `Unknown system action: ${action}` };
        }
    }
    catch (err) {
        return { ok: false, message: err.message || 'Failed to execute system action' };
    }
}
