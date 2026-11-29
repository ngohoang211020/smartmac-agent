import os from 'os';
import path from 'path';
import fs from 'fs';
import { spawn } from 'child_process';
import { recordAuditEvent } from '../security.js';
import { listClusterNodes } from './cluster.js';
const BLOCKED_PATTERNS = [
    { re: /\brm\s+-[^\n]*r[^\n]*f[^\n]*\s+\/(\s|$|\*)/i, reason: 'Blocked catastrophic rm -rf / command' },
    { re: /\brm\s+-[^\n]*f[^\n]*r[^\n]*\s+\/(\s|$|\*)/i, reason: 'Blocked catastrophic rm -fr / command' },
    { re: /:\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:/, reason: 'Blocked fork bomb pattern' },
    { re: /\bmkfs\.[a-z0-9]+\s+\/dev\//i, reason: 'Blocked raw disk format command' },
    { re: /\bdd\s+if=\/dev\/(zero|urandom)\s+of=\/dev\/(sd|nvme|disk)/i, reason: 'Blocked raw disk overwrite command' },
];
function stripAnsi(str) {
    // Keep text readable in web terminal without raw terminal control garbage
    return str.replace(/\x1B\[[0-?]*[ -/]*[@-~]/g, '').replace(/\x1B\][^\x07]*\x07/g, '');
}
function getShellSpec(command) {
    if (process.platform === 'win32') {
        return { file: 'powershell.exe', args: ['-NoProfile', '-Command', command] };
    }
    const shell = process.platform === 'darwin' ? '/bin/zsh' : fs.existsSync('/bin/bash') ? '/bin/bash' : '/bin/sh';
    return { file: shell, args: ['-lc', command] };
}
export function attachTerminalSession(ws) {
    const homeDir = os.homedir();
    let cwd = homeDir;
    let prevCwd = homeDir;
    let activeChild = null;
    const user = (() => {
        try {
            return os.userInfo().username;
        }
        catch {
            return 'user';
        }
    })();
    const host = os.hostname().replace(/\.local$/, '');
    const send = (payload) => {
        if (ws.readyState === ws.OPEN) {
            ws.send(JSON.stringify(payload));
        }
    };
    send({
        type: 'ready',
        user,
        host,
        cwd,
        homeDir,
        platform: process.platform,
    });
    const killActive = () => {
        if (activeChild && !activeChild.killed && activeChild.pid) {
            const pid = activeChild.pid;
            const signalTree = (sig) => {
                try {
                    if (process.platform !== 'win32') {
                        process.kill(-pid, sig);
                    }
                    else {
                        activeChild?.kill(sig);
                    }
                }
                catch {
                    try {
                        activeChild?.kill(sig);
                    }
                    catch {
                        // ignore
                    }
                }
            };
            signalTree('SIGINT');
            setTimeout(() => {
                if (activeChild && activeChild.pid === pid && !activeChild.killed) {
                    signalTree('SIGKILL');
                }
            }, 600);
        }
    };
    ws.on('message', async (raw) => {
        let msg;
        try {
            msg = JSON.parse(String(raw));
        }
        catch {
            return;
        }
        if (msg.type === 'kill') {
            killActive();
            send({ type: 'stderr', data: '^C\n' });
            return;
        }
        if (msg.type === 'eof') {
            if (activeChild && activeChild.stdin && !activeChild.stdin.destroyed) {
                activeChild.stdin.end();
            }
            return;
        }
        if (msg.type === 'stdin') {
            if (activeChild && activeChild.stdin && !activeChild.stdin.destroyed) {
                activeChild.stdin.write(String(msg.data ?? ''));
            }
            return;
        }
        if (msg.type !== 'exec')
            return;
        const command = String(msg.command || '').trim();
        const targetNodeId = String(msg.nodeId || 'local').trim();
        if (!command)
            return;
        // 1. Guardrail against catastrophic commands
        for (const rule of BLOCKED_PATTERNS) {
            if (rule.re.test(command)) {
                recordAuditEvent('terminal', 'exec_blocked', targetNodeId, 'blocked', command);
                send({ type: 'stderr', data: `🛡️ ${rule.reason}\n` });
                send({ type: 'exit', code: 126, cwd });
                return;
            }
        }
        // 2. If targeting a remote VM node, execute via remote node agent
        if (targetNodeId && targetNodeId !== 'local') {
            recordAuditEvent('terminal', 'remote_exec', targetNodeId, 'ok', command);
            try {
                const nodes = await listClusterNodes();
                const node = nodes.find((n) => n.id === targetNodeId);
                if (!node) {
                    send({ type: 'stderr', data: `Remote VM node not found: ${targetNodeId}\n` });
                    send({ type: 'exit', code: 1, cwd });
                    return;
                }
                const res = await fetch(`${node.url}/api/node/exec`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'x-node-secret': node.secret,
                    },
                    body: JSON.stringify({ command }),
                });
                const data = await res.json();
                if (data.output) {
                    send({ type: data.ok ? 'stdout' : 'stderr', data: `${stripAnsi(String(data.output))}\n` });
                }
                send({ type: 'exit', code: data.ok ? 0 : 1, cwd });
            }
            catch (err) {
                send({ type: 'stderr', data: `Remote exec error: ${err?.message || err}\n` });
                send({ type: 'exit', code: 1, cwd });
            }
            return;
        }
        // 3. Handle built-in `cd` locally so working directory persists across commands
        if (command === 'cd' || /^cd\s+/.test(command)) {
            const arg = command.replace(/^cd\s*/, '').trim().replace(/^["']|["']$/g, '');
            let nextDir = homeDir;
            if (!arg || arg === '~') {
                nextDir = homeDir;
            }
            else if (arg === '-') {
                nextDir = prevCwd;
            }
            else if (arg.startsWith('~/')) {
                nextDir = path.join(homeDir, arg.slice(2));
            }
            else {
                nextDir = path.resolve(cwd, arg);
            }
            try {
                const stat = fs.statSync(nextDir);
                if (!stat.isDirectory()) {
                    send({ type: 'stderr', data: `cd: not a directory: ${arg}\n` });
                    send({ type: 'exit', code: 1, cwd });
                    return;
                }
                prevCwd = cwd;
                cwd = nextDir;
                send({ type: 'cwd', cwd });
                send({ type: 'exit', code: 0, cwd });
            }
            catch {
                send({ type: 'stderr', data: `cd: no such file or directory: ${arg}\n` });
                send({ type: 'exit', code: 1, cwd });
            }
            return;
        }
        // 4. Reject concurrent command in same tab
        if (activeChild && !activeChild.killed) {
            send({ type: 'stderr', data: 'Another command is still running. Press Ctrl+C (Stop) first.\n' });
            return;
        }
        recordAuditEvent('terminal', 'local_exec', cwd, 'ok', command);
        const { file, args } = getShellSpec(command);
        const enhancedPath = `/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:${process.env.PATH || ''}`;
        const child = spawn(file, args, {
            cwd,
            detached: process.platform !== 'win32',
            env: {
                ...process.env,
                PATH: enhancedPath,
                TERM: 'xterm-256color',
                FORCE_COLOR: '0',
            },
        });
        activeChild = child;
        child.stdout?.on('data', (chunk) => {
            send({ type: 'stdout', data: stripAnsi(chunk.toString('utf-8')) });
        });
        child.stderr?.on('data', (chunk) => {
            send({ type: 'stderr', data: stripAnsi(chunk.toString('utf-8')) });
        });
        child.on('error', (err) => {
            activeChild = null;
            send({ type: 'stderr', data: `Failed to start shell: ${err.message}\n` });
            send({ type: 'exit', code: 1, cwd });
        });
        child.on('close', (code) => {
            activeChild = null;
            send({ type: 'exit', code: code ?? 0, cwd });
        });
    });
    ws.on('close', () => {
        killActive();
    });
}
