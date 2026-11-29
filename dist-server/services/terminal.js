import os from 'os';
import path from 'path';
import fs from 'fs';
import { spawn, execFileSync } from 'child_process';
import { recordAuditEvent } from '../security.js';
import { listClusterNodes } from './cluster.js';
import { dispatchHubCommand } from './hub.js';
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
const SUBCOMMAND_SUGGESTIONS = {
    docker: [
        'ps', 'images', 'compose', 'logs', 'exec', 'start', 'stop', 'restart',
        'rm', 'rmi', 'build', 'pull', 'push', 'stats', 'inspect', 'network', 'volume', 'system',
    ],
    'docker compose': ['up -d', 'down', 'ps', 'logs -f', 'restart', 'build', 'pull', 'exec', 'config'],
    git: [
        'status', 'log', 'diff', 'add', 'commit', 'push', 'pull', 'checkout',
        'branch', 'switch', 'merge', 'rebase', 'stash', 'fetch', 'clone', 'reset',
    ],
    npm: ['run', 'install', 'test', 'start', 'build', 'ci', 'audit', 'outdated', 'list'],
    kubectl: ['get', 'describe', 'logs', 'exec', 'apply', 'delete', 'pods', 'services', 'nodes'],
};
let cachedPathCommands = null;
function getAvailableCommands() {
    if (cachedPathCommands)
        return cachedPathCommands;
    const cmdSet = new Set([
        'cd', 'clear', 'pwd', 'ls', 'll', 'cat', 'head', 'tail', 'grep', 'find', 'mkdir', 'rm', 'cp', 'mv',
        'touch', 'chmod', 'chown', 'ln', 'tar', 'zip', 'unzip', 'curl', 'wget', 'ping', 'dig', 'lsof',
        'ps', 'kill', 'top', 'df', 'du', 'uptime', 'whoami', 'env', 'echo', 'date', 'which', 'history',
        'docker', 'git', 'npm', 'npx', 'node', 'python3', 'ssh', 'scp', 'brew', 'code', 'open', 'vim', 'nano',
    ]);
    const binDirs = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin'];
    for (const dir of binDirs) {
        try {
            for (const name of fs.readdirSync(dir)) {
                if (name && !name.startsWith('.'))
                    cmdSet.add(name);
            }
        }
        catch {
            // ignore
        }
    }
    cachedPathCommands = Array.from(cmdSet).sort();
    return cachedPathCommands;
}
function longestCommonPrefix(items) {
    if (items.length === 0)
        return '';
    let prefix = items[0];
    for (let i = 1; i < items.length; i++) {
        while (!items[i].startsWith(prefix) && prefix.length > 0) {
            prefix = prefix.slice(0, -1);
        }
    }
    return prefix;
}
function computeTabCompletion(rawInput, cwd, homeDir) {
    const endsWithSpace = /\s$/.test(rawInput);
    const trimmedLeft = rawInput.trimStart();
    if (!trimmedLeft) {
        return {
            replacement: rawInput,
            suggestions: ['docker', 'git', 'ls', 'cd', 'pwd', 'npm', 'lsof', 'df', 'uptime', 'clear'],
        };
    }
    const tokens = trimmedLeft.split(/\s+/).filter(Boolean);
    // 1. Subcommand completion for `docker <tab>`, `docker compose <tab>`, `git <tab>`, `npm <tab>`
    const twoWordCmd = tokens.length >= 2 ? `${tokens[0]} ${tokens[1]}` : '';
    if (tokens.length === 2 && endsWithSpace && SUBCOMMAND_SUGGESTIONS[twoWordCmd]) {
        return { replacement: rawInput, suggestions: SUBCOMMAND_SUGGESTIONS[twoWordCmd] };
    }
    if (tokens.length === 3 && !endsWithSpace && SUBCOMMAND_SUGGESTIONS[twoWordCmd]) {
        const partial = tokens[2];
        const matches = SUBCOMMAND_SUGGESTIONS[twoWordCmd].filter((s) => s.startsWith(partial));
        if (matches.length === 1) {
            return { replacement: `${twoWordCmd} ${matches[0]} `, suggestions: matches };
        }
        if (matches.length > 1) {
            const lcp = longestCommonPrefix(matches);
            return { replacement: `${twoWordCmd} ${lcp}`, suggestions: matches };
        }
    }
    if (tokens.length === 1 && endsWithSpace && SUBCOMMAND_SUGGESTIONS[tokens[0]]) {
        return { replacement: rawInput, suggestions: SUBCOMMAND_SUGGESTIONS[tokens[0]] };
    }
    if (tokens.length === 2 && !endsWithSpace && SUBCOMMAND_SUGGESTIONS[tokens[0]]) {
        const partial = tokens[1];
        const matches = SUBCOMMAND_SUGGESTIONS[tokens[0]].filter((s) => s.startsWith(partial));
        if (matches.length === 1) {
            return { replacement: `${tokens[0]} ${matches[0]} `, suggestions: matches };
        }
        if (matches.length > 1) {
            const lcp = longestCommonPrefix(matches);
            return { replacement: `${tokens[0]} ${lcp}`, suggestions: matches };
        }
    }
    // 2. First token command completion (unless it's a path like ./script or /usr/...)
    if (tokens.length === 1 && !endsWithSpace && !tokens[0].includes('/') && !tokens[0].startsWith('.')) {
        const partial = tokens[0];
        const matches = getAvailableCommands().filter((c) => c.startsWith(partial)).slice(0, 36);
        if (matches.length === 1) {
            return { replacement: `${matches[0]} `, suggestions: matches };
        }
        if (matches.length > 1) {
            const lcp = longestCommonPrefix(matches);
            return { replacement: lcp || rawInput, suggestions: matches };
        }
        return { replacement: rawInput, suggestions: [] };
    }
    // 3. File / Directory path completion for the last token
    const lastToken = endsWithSpace ? '' : tokens[tokens.length - 1];
    const prefixBeforeLast = endsWithSpace
        ? rawInput
        : rawInput.slice(0, rawInput.length - lastToken.length);
    let dirPart = '';
    let basePart = lastToken;
    const lastSlash = lastToken.lastIndexOf('/');
    if (lastSlash >= 0) {
        dirPart = lastToken.slice(0, lastSlash + 1);
        basePart = lastToken.slice(lastSlash + 1);
    }
    let resolveDir = cwd;
    if (dirPart === '~/' || dirPart.startsWith('~/')) {
        resolveDir = path.join(homeDir, dirPart.slice(2));
    }
    else if (dirPart.startsWith('/')) {
        resolveDir = dirPart;
    }
    else if (dirPart) {
        resolveDir = path.resolve(cwd, dirPart);
    }
    try {
        const entries = fs.readdirSync(resolveDir, { withFileTypes: true });
        const showHidden = basePart.startsWith('.');
        const matches = entries
            .filter((e) => (showHidden || !e.name.startsWith('.')) && e.name.startsWith(basePart))
            .map((e) => {
            const suffix = e.isDirectory() ? '/' : '';
            const escaped = e.name.includes(' ') ? `"${dirPart}${e.name}${suffix}"` : `${dirPart}${e.name}${suffix}`;
            return { display: `${e.name}${suffix}`, full: escaped, isDir: e.isDirectory() };
        })
            .sort((a, b) => Number(b.isDir) - Number(a.isDir) || a.display.localeCompare(b.display))
            .slice(0, 36);
        if (matches.length === 1) {
            const m = matches[0];
            const trailing = m.isDir ? '' : ' ';
            return {
                replacement: `${prefixBeforeLast}${m.full}${trailing}`,
                suggestions: [m.display],
            };
        }
        if (matches.length > 1) {
            const lcp = longestCommonPrefix(matches.map((m) => m.full));
            return {
                replacement: lcp.length > lastToken.length ? `${prefixBeforeLast}${lcp}` : rawInput,
                suggestions: matches.map((m) => m.display),
            };
        }
    }
    catch {
        // ignore unreadable dir
    }
    return { replacement: rawInput, suggestions: [] };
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
    const host = (() => {
        if (process.platform === 'darwin') {
            try {
                const localName = execFileSync('scutil', ['--get', 'LocalHostName'], { encoding: 'utf-8', timeout: 1500 }).trim();
                if (localName)
                    return localName;
            }
            catch {
                // ignore
            }
        }
        return os.hostname().replace(/\.local$/, '');
    })();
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
        if (msg.type === 'complete') {
            const result = computeTabCompletion(String(msg.input || ''), cwd, homeDir);
            send({
                type: 'complete',
                replacement: result.replacement,
                suggestions: result.suggestions,
            });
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
        // 2. If targeting a remote VM node, execute via Hub (Zero-Port) or direct remote node agent
        if (targetNodeId && targetNodeId !== 'local') {
            recordAuditEvent('terminal', 'remote_exec', targetNodeId, 'ok', command);
            if (targetNodeId.startsWith('hub-')) {
                const res = await dispatchHubCommand(targetNodeId, { kind: 'exec', command });
                if (res.output) {
                    send({ type: res.ok ? 'stdout' : 'stderr', data: `${stripAnsi(String(res.output))}\n` });
                }
                send({ type: 'exit', code: res.ok ? 0 : 1, cwd });
                return;
            }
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
