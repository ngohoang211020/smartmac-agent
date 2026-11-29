import React, { useState, useEffect, useRef } from 'react';
import {
  Terminal,
  Square,
  Trash2,
  RefreshCw,
  ShieldCheck,
  Copy,
  Check,
  CornerDownLeft,
  Laptop,
} from 'lucide-react';
import type { Lang } from '../i18n';

interface TermLine {
  id: number;
  kind: 'system' | 'cmd' | 'stdout' | 'stderr';
  text: string;
  prompt?: string;
}

const QUICK_COMMANDS = [
  { label: 'docker ps', cmd: 'docker ps --format "table {{.Names}}\\t{{.Image}}\\t{{.Status}}\\t{{.Ports}}"' },
  { label: 'docker stats', cmd: 'docker stats --no-stream' },
  { label: 'df -h', cmd: 'df -h' },
  { label: 'Listening Ports', cmd: 'lsof -iTCP -sTCP:LISTEN -P -n | head -n 25' },
  { label: 'git status', cmd: 'git status' },
  { label: 'uptime', cmd: 'uptime' },
  { label: 'ls -la', cmd: 'ls -la' },
];

export function WebTerminalPage({
  lang,
  activeNodeId,
}: {
  lang: Lang;
  activeNodeId: string;
}) {
  const isVi = lang === 'vi';
  const [connected, setConnected] = useState(false);
  const [running, setRunning] = useState(false);
  const [user, setUser] = useState('user');
  const [host, setHost] = useState('local');
  const [cwd, setCwd] = useState('~');
  const [homeDir, setHomeDir] = useState('');
  const [input, setInput] = useState('');
  const [lines, setLines] = useState<TermLine[]>([]);
  const [cmdHistory, setCmdHistory] = useState<string[]>([]);
  const [histIdx, setHistIdx] = useState<number>(-1);
  const [copied, setCopied] = useState(false);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [suggestionIdx, setSuggestionIdx] = useState<number>(-1);

  const wsRef = useRef<WebSocket | null>(null);
  const nextIdRef = useRef(1);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const appendLine = (kind: TermLine['kind'], text: string, prompt?: string) => {
    setLines((prev) => {
      const next = [...prev, { id: nextIdRef.current++, kind, text, prompt }];
      return next.length > 600 ? next.slice(-600) : next;
    });
  };

  const formatShortCwd = (fullPath: string) => {
    if (!fullPath) return '~';
    if (homeDir && fullPath === homeDir) return '~';
    if (homeDir && fullPath.startsWith(homeDir + '/')) {
      return '~' + fullPath.slice(homeDir.length);
    }
    return fullPath;
  };

  const connectWs = () => {
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const token = localStorage.getItem('smartmac_sec_token') || '';
    const qs = token ? `?token=${encodeURIComponent(token)}` : '';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/terminal${qs}`);
    wsRef.current = ws;

    ws.onopen = () => {
      setConnected(true);
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'ready') {
          setUser(msg.user || 'user');
          setHost(msg.host || 'local');
          setHomeDir(msg.homeDir || '');
          setCwd(msg.cwd || '~');
          appendLine(
            'system',
            isVi
              ? `Đã kết nối SmartMac Interactive Web Terminal (${msg.user}@${msg.host} • ${msg.platform}). Gõ lệnh bất kỳ bên dưới (hỗ trợ cd, Ctrl+C, lịch sử mũi tên ↑/↓).`
              : `Connected to SmartMac Interactive Web Terminal (${msg.user}@${msg.host} • ${msg.platform}). Type any command below (supports cd, Ctrl+C, ↑/↓ history).`
          );
        } else if (msg.type === 'cwd') {
          setCwd(msg.cwd || '~');
        } else if (msg.type === 'stdout') {
          appendLine('stdout', msg.data || '');
        } else if (msg.type === 'stderr') {
          appendLine('stderr', msg.data || '');
        } else if (msg.type === 'complete') {
          const list: string[] = Array.isArray(msg.suggestions) ? msg.suggestions : [];
          if (typeof msg.replacement === 'string') {
            setInput(msg.replacement);
          }
          if (list.length <= 1) {
            setSuggestions([]);
            setSuggestionIdx(-1);
          } else {
            setSuggestions(list);
            setSuggestionIdx(-1);
          }
        } else if (msg.type === 'exit') {
          setRunning(false);
          if (msg.cwd) setCwd(msg.cwd);
          if (typeof msg.code === 'number' && msg.code !== 0) {
            appendLine('system', `[process exited with code ${msg.code}]`);
          }
        }
      } catch {
        // ignore
      }
    };

    ws.onclose = () => {
      setConnected(false);
      setRunning(false);
    };
  };

  useEffect(() => {
    connectWs();
    return () => {
      wsRef.current?.close();
    };
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [lines, running]);

  const promptText =
    activeNodeId === 'local'
      ? `${user}@${host} ${formatShortCwd(cwd)} %`
      : `remote@${activeNodeId} $`;

  const runCommand = (rawCmd: string) => {
    const cmd = rawCmd.trim();
    if (!cmd) return;
    if (cmd === 'clear' || cmd === 'cls') {
      setLines([]);
      setInput('');
      return;
    }

    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      appendLine('stderr', 'Terminal WebSocket disconnected. Click Reconnect.');
      return;
    }

    if (running) {
      wsRef.current.send(JSON.stringify({ type: 'stdin', data: rawCmd + '\n' }));
      appendLine('stdout', rawCmd + '\n');
      setInput('');
      return;
    }

    appendLine('cmd', cmd, promptText);
    setCmdHistory((prev) => [cmd, ...prev.filter((c) => c !== cmd)].slice(0, 80));
    setHistIdx(-1);
    setInput('');
    setRunning(true);
    wsRef.current.send(
      JSON.stringify({
        type: 'exec',
        command: cmd,
        nodeId: activeNodeId || 'local',
      })
    );
  };

  const stopCommand = () => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'kill' }));
    }
  };

  const applySuggestion = (item: string) => {
    const endsWithSpace = /\s$/.test(input);
    const trimmed = input.trimEnd();
    let nextInput = '';
    if (!input.trim()) {
      nextInput = `${item}${item.endsWith('/') ? '' : ' '}`;
    } else if (endsWithSpace) {
      nextInput = `${input}${item}${item.endsWith('/') ? '' : ' '}`;
    } else {
      const lastSpace = trimmed.lastIndexOf(' ');
      const prefix = lastSpace >= 0 ? trimmed.slice(0, lastSpace + 1) : '';
      const lastToken = lastSpace >= 0 ? trimmed.slice(lastSpace + 1) : trimmed;
      const lastSlash = lastToken.lastIndexOf('/');
      const dirPart = lastSlash >= 0 ? lastToken.slice(0, lastSlash + 1) : '';
      const fullItem = item.includes(' ') && !item.startsWith('"') ? `"${dirPart}${item}"` : `${dirPart}${item}`;
      nextInput = `${prefix}${fullItem}${item.endsWith('/') ? '' : ' '}`;
    }
    setInput(nextInput);
    if (!item.endsWith('/')) {
      setSuggestions([]);
      setSuggestionIdx(-1);
    }
    inputRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      if (running || !connected) return;
      if (suggestions.length > 1) {
        const nextIdx = (suggestionIdx + 1) % suggestions.length;
        setSuggestionIdx(nextIdx);
        applySuggestion(suggestions[nextIdx]);
        return;
      }
      wsRef.current?.send(JSON.stringify({ type: 'complete', input }));
      return;
    }
    if (e.key === 'Escape') {
      if (suggestions.length > 0) {
        e.preventDefault();
        setSuggestions([]);
        setSuggestionIdx(-1);
      }
      return;
    }
    if (e.ctrlKey && e.key.toLowerCase() === 'c') {
      if (running) {
        e.preventDefault();
        stopCommand();
      }
      return;
    }
    if (e.ctrlKey && e.key.toLowerCase() === 'd') {
      if (running && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        e.preventDefault();
        wsRef.current.send(JSON.stringify({ type: 'eof' }));
      }
      return;
    }
    if (e.ctrlKey && e.key.toLowerCase() === 'l') {
      e.preventDefault();
      setLines([]);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      runCommand(input);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (cmdHistory.length === 0) return;
      const nextIdx = Math.min(histIdx + 1, cmdHistory.length - 1);
      setHistIdx(nextIdx);
      setInput(cmdHistory[nextIdx]);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (histIdx <= 0) {
        setHistIdx(-1);
        setInput('');
      } else {
        const nextIdx = histIdx - 1;
        setHistIdx(nextIdx);
        setInput(cmdHistory[nextIdx]);
      }
    }
  };

  const copyAllOutput = () => {
    const text = lines.map((l) => (l.kind === 'cmd' ? `${l.prompt || '$'} ${l.text}` : l.text)).join('\n');
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-4">
      {/* Top Info + Quick Command Chips */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-slate-900 text-[#F26522] flex items-center justify-center">
              <Terminal className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-slate-900">
                  {isVi ? 'Web Terminal Trực Tiếp (Interactive Shell)' : 'Interactive DevOps Web Terminal'}
                </h3>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1 ${
                    connected ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700'
                  }`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${connected ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'}`} />
                  {connected ? 'WS LIVE' : 'DISCONNECTED'}
                </span>
              </div>
              <div className="text-[11px] text-slate-500 flex items-center gap-2 mt-0.5">
                <span className="flex items-center gap-1 font-semibold text-slate-700">
                  <Laptop className="w-3 h-3 text-[#F26522]" />
                  {activeNodeId === 'local' ? 'Local Shell' : `Remote VM: ${activeNodeId}`}
                </span>
                <span>•</span>
                <span className="flex items-center gap-1 text-emerald-700 font-medium">
                  <ShieldCheck className="w-3 h-3" />
                  {isVi ? 'Có Audit Log & Chặn lệnh phá hủy' : 'Audited & Guardrails Active'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 text-xs">
            {running && (
              <button
                onClick={stopCommand}
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer"
              >
                <Square className="w-3 h-3" />
                <span>Stop (Ctrl+C)</span>
              </button>
            )}
            <button
              onClick={copyAllOutput}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
            <button
              onClick={() => setLines([])}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear</span>
            </button>
            <button
              onClick={connectWs}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
              title="Reconnect WebSocket"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Quick DevOps Command Chips */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
          <span className="text-[10px] font-bold uppercase text-slate-400 mr-1">
            {isVi ? 'Lệnh nhanh:' : 'Quick run:'}
          </span>
          {QUICK_COMMANDS.map((q) => (
            <button
              key={q.label}
              disabled={running || !connected}
              onClick={() => runCommand(q.cmd)}
              className="px-2.5 py-1 rounded-lg bg-slate-50 hover:bg-orange-50 hover:text-[#F26522] border border-slate-200 hover:border-orange-200 text-[11px] font-mono font-semibold text-slate-700 transition cursor-pointer disabled:opacity-40"
            >
              {q.label}
            </button>
          ))}
        </div>
      </div>

      {/* Terminal Screen */}
      <div
        onClick={() => inputRef.current?.focus()}
        className="rounded-2xl bg-[#0B1120] border border-slate-800 shadow-xl overflow-hidden flex flex-col"
        style={{ height: 'calc(100vh - 340px)', minHeight: '420px' }}
      >
        {/* macOS-style Terminal Title Bar */}
        <div className="px-4 py-2.5 bg-[#111827] border-b border-slate-800 flex items-center justify-between text-xs">
          <div className="flex items-center gap-2">
            <span className="w-3 h-3 rounded-full bg-rose-500/90" />
            <span className="w-3 h-3 rounded-full bg-amber-400/90" />
            <span className="w-3 h-3 rounded-full bg-emerald-500/90" />
            <span className="ml-2 font-mono text-[11px] text-slate-400 truncate max-w-md">
              {promptText}
            </span>
          </div>
          <span className="text-[10px] font-mono text-slate-500">
            {running ? (isVi ? 'Đang chạy...' : 'Running...') : 'Ready'}
          </span>
        </div>

        {/* Scrollable Output Area */}
        <div
          ref={scrollRef}
          className="flex-1 overflow-y-auto p-4 font-mono text-xs leading-relaxed space-y-1 text-slate-200"
        >
          {lines.map((line) => {
            if (line.kind === 'system') {
              return (
                <div key={line.id} className="text-sky-400/90 text-[11px] py-0.5">
                  # {line.text}
                </div>
              );
            }
            if (line.kind === 'cmd') {
              return (
                <div key={line.id} className="pt-2 flex items-start gap-2">
                  <span className="text-[#F26522] font-bold shrink-0">{line.prompt}</span>
                  <span className="text-white font-semibold break-all">{line.text}</span>
                </div>
              );
            }
            if (line.kind === 'stderr') {
              return (
                <pre key={line.id} className="whitespace-pre-wrap break-words text-rose-400 font-mono m-0">
                  {line.text}
                </pre>
              );
            }
            return (
              <pre key={line.id} className="whitespace-pre-wrap break-words text-emerald-300/95 font-mono m-0">
                {line.text}
              </pre>
            );
          })}
        </div>

        {/* Tab Autocomplete Suggestions Bar */}
        {suggestions.length > 0 && !running && (
          <div className="px-4 py-2 bg-[#111827] border-t border-slate-800 flex flex-wrap items-center gap-1.5 max-h-28 overflow-y-auto">
            <span className="text-[10px] font-sans font-bold uppercase text-slate-400 mr-1">
              Tab ({suggestions.length}):
            </span>
            {suggestions.map((s, idx) => {
              const isDir = s.endsWith('/');
              const isSelected = idx === suggestionIdx;
              return (
                <button
                  key={`${s}-${idx}`}
                  type="button"
                  onClick={(ev) => {
                    ev.stopPropagation();
                    applySuggestion(s);
                  }}
                  className={`px-2 py-0.5 rounded font-mono text-[11px] transition cursor-pointer ${
                    isSelected
                      ? 'bg-[#F26522] text-white font-bold'
                      : isDir
                      ? 'bg-sky-950/70 text-sky-300 hover:bg-sky-900 border border-sky-800/60'
                      : 'bg-slate-800 text-slate-200 hover:bg-slate-700 border border-slate-700'
                  }`}
                >
                  {s}
                </button>
              );
            })}
          </div>
        )}

        {/* Interactive Command Input Prompt */}
        <div className="px-4 py-3 bg-[#0F172A] border-t border-slate-800 flex items-center gap-2 font-mono text-xs">
          <span className="text-[#F26522] font-bold shrink-0 select-none">
            {running ? '>' : promptText}
          </span>
          <input
            ref={inputRef}
            type="text"
            autoFocus
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              if (suggestions.length > 0) {
                setSuggestions([]);
                setSuggestionIdx(-1);
              }
            }}
            onKeyDown={handleKeyDown}
            placeholder={
              running
                ? isVi
                  ? 'Gõ input gửi vào tiến trình đang chạy (hoặc Ctrl+C để dừng)...'
                  : 'Send stdin to running process (or press Ctrl+C to stop)...'
                : isVi
                ? 'Gõ lệnh (nhấn Tab để gợi ý lệnh & thư mục, Enter để chạy)...'
                : 'Type a command (press Tab to autocomplete commands & paths, Enter to run)...'
            }
            className="flex-1 bg-transparent text-white placeholder:text-slate-500 focus:outline-none"
          />
          <button
            onClick={() => runCommand(input)}
            disabled={!connected || !input.trim()}
            className="px-2.5 py-1 rounded-lg bg-[#F26522] hover:bg-orange-600 text-white text-[11px] font-sans font-bold flex items-center gap-1 cursor-pointer disabled:opacity-40"
          >
            <CornerDownLeft className="w-3 h-3" />
            <span>Run</span>
          </button>
        </div>
      </div>
    </div>
  );
}
