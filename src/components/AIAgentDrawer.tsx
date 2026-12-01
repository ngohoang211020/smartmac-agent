import React, { useEffect, useRef, useState } from 'react';
import {
  Sparkles,
  X,
  Send,
  Settings,
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
  Trash2,
  Terminal,
  KeyRound,
  Maximize2,
  Minimize2,
  Box,
} from 'lucide-react';
import type { Lang } from '../i18n';

interface ActionLog {
  tool: string;
  status: 'ok' | 'error';
  summary: string;
}

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  actions?: ActionLog[];
  poweredBy?: string;
}

// ============================================================================
// CLEAN RICH MARKDOWN RENDERER (Headings, Tables, Code Blocks, Callouts, Inline)
// ============================================================================

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIdx) {
      nodes.push(<React.Fragment key={key++}>{text.slice(lastIdx, match.index)}</React.Fragment>);
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={key++} className="font-extrabold text-slate-900">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={key++}
          className="px-1.5 py-0.5 rounded bg-slate-100 text-[#F26522] border border-slate-200 font-mono text-[11px]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={key++} className="italic text-slate-600">
          {token.slice(1, -1)}
        </em>
      );
    }
    lastIdx = match.index + token.length;
  }
  if (lastIdx < text.length) {
    nodes.push(<React.Fragment key={key++}>{text.slice(lastIdx)}</React.Fragment>);
  }
  return nodes;
}

function CodeBlock({ code, langLabel }: { code: string; langLabel?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="my-2 rounded-xl overflow-hidden border border-slate-700 bg-[#0B1120] text-slate-100">
      <div className="px-3 py-1 bg-slate-900 border-b border-slate-800 flex items-center justify-between text-[10px] text-slate-400 font-mono">
        <span>{langLabel || 'shell'}</span>
        <button
          type="button"
          onClick={() => {
            navigator.clipboard.writeText(code);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
          className="flex items-center gap-1 text-slate-300 hover:text-white cursor-pointer"
        >
          {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="p-2.5 text-[11px] font-mono overflow-x-auto leading-relaxed text-emerald-300">
        {code}
      </pre>
    </div>
  );
}

function MarkdownContent({ text }: { text: string }) {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    if (line.trim().startsWith('```')) {
      const langLabel = line.trim().slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      i++;
      blocks.push(<CodeBlock key={key++} code={codeLines.join('\n')} langLabel={langLabel} />);
      continue;
    }

    // Markdown Table
    if (line.trim().startsWith('|') && i + 1 < lines.length && /^\|[\s:|-]+\|?$/.test(lines[i + 1].trim())) {
      const headerCells = line
        .trim()
        .replace(/^\||\|$/g, '')
        .split('|')
        .map((c) => c.trim());
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        const rowCells = lines[i]
          .trim()
          .replace(/^\||\|$/g, '')
          .split('|')
          .map((c) => c.trim());
        bodyRows.push(rowCells);
        i++;
      }
      blocks.push(
        <div key={key++} className="my-2 overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full text-left border-collapse text-[11px]">
            <thead className="bg-slate-50 border-b border-slate-200">
              <tr>
                {headerCells.map((hc, ci) => (
                  <th key={ci} className="px-2.5 py-1.5 font-extrabold text-slate-700 whitespace-nowrap">
                    {renderInlineMarkdown(hc)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {bodyRows.map((row, ri) => (
                <tr key={ri} className="hover:bg-slate-50/60">
                  {row.map((cell, ci) => (
                    <td key={ci} className="px-2.5 py-1.5 text-slate-700">
                      {renderInlineMarkdown(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Heading
    const headingMatch = line.match(/^(#{1,4})\s+(.*)$/);
    if (headingMatch) {
      blocks.push(
        <h4
          key={key++}
          className="text-xs font-extrabold text-slate-900 mt-2.5 mb-1 pb-1 border-b border-slate-100 flex items-center gap-1.5"
        >
          <span className="w-1.5 h-3.5 rounded-full bg-[#F26522] shrink-0" />
          <span>{renderInlineMarkdown(headingMatch[2])}</span>
        </h4>
      );
      i++;
      continue;
    }

    // Blockquote / Callout
    if (line.trim().startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      blocks.push(
        <div
          key={key++}
          className="my-2 px-3 py-2 rounded-lg bg-orange-50/70 border border-orange-200 border-l-4 border-l-[#F26522] text-[11px] text-slate-700 leading-relaxed"
        >
          {renderInlineMarkdown(quoteLines.join(' '))}
        </div>
      );
      continue;
    }

    // Bullet or numbered list
    if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*([-*]|\d+\.)\s+/, ''));
        i++;
      }
      blocks.push(
        <ul key={key++} className="my-1.5 space-y-1 pl-1">
          {items.map((item, idx) => (
            <li key={idx} className="flex items-start gap-2 text-xs text-slate-700 leading-relaxed">
              <span className="w-1.5 h-1.5 rounded-full bg-[#F26522] mt-1.5 shrink-0" />
              <span className="flex-1 min-w-0">{renderInlineMarkdown(item)}</span>
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Blank line
    if (!line.trim()) {
      i++;
      continue;
    }

    // Regular paragraph
    blocks.push(
      <p key={key++} className="text-xs text-slate-700 leading-relaxed my-1">
        {renderInlineMarkdown(line)}
      </p>
    );
    i++;
  }

  return <div className="space-y-0.5">{blocks}</div>;
}

// ============================================================================
// DEVOPS AI SRE DRAWER COMPONENT
// ============================================================================

export function AIAgentDrawer({
  lang,
  activeNodeId,
  pendingRequest,
  onConsumePending,
  onClose,
  onToast,
}: {
  lang: Lang;
  activeNodeId: string;
  pendingRequest?: { id: number; prompt: string; container?: string } | null;
  onConsumePending?: () => void;
  onClose: () => void;
  onToast: (m: string, type?: 'ok' | 'err') => void;
}) {
  const isVi = lang === 'vi';
  const [drawerWidth, setDrawerWidth] = useState<number>(() => {
    const saved = Number(localStorage.getItem('smartmac_ai_width'));
    return Number.isFinite(saved) && saved >= 360 && saved <= 860 ? saved : 440;
  });
  const [isResizing, setIsResizing] = useState(false);
  const [containers, setContainers] = useState<Array<{ id: string; name: string; state: string }>>([]);
  const [targetContainer, setTargetContainer] = useState<string>('');

  useEffect(() => {
    localStorage.setItem('smartmac_ai_width', String(drawerWidth));
  }, [drawerWidth]);

  useEffect(() => {
    if (!isResizing) return;
    const onMove = (e: MouseEvent) => {
      const next = Math.max(360, Math.min(860, window.innerWidth - e.clientX));
      setDrawerWidth(next);
    };
    const onUp = () => setIsResizing(false);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [isResizing]);

  useEffect(() => {
    setTargetContainer('');
    fetch(`/api/cluster/nodes/${encodeURIComponent(activeNodeId || 'local')}/docker?lite=1`)
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d.containers)) {
          setContainers(d.containers.map((c: any) => ({ id: c.id, name: c.name, state: c.state })));
        }
      })
      .catch(() => {});
  }, [activeNodeId]);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: 'assistant',
      content: isVi
        ? `### Xin chào! Tôi là **SmartMac DevOps SRE AI**\n\nTôi có thể **tự gọi tool thật** trên máy chủ/VM bạn đang chọn để:\n- Kiểm tra sức khỏe **CPU / RAM / Disk** & **Docker Containers**\n- Đọc trực tiếp **Container Logs** để tìm lỗi crash, 500, 401\n- Phân tích **HTTP Endpoints, độ trễ & IP quét bot**\n- Xem xu hướng **biểu đồ 7 ngày** và đề xuất cách xử lý`
        : `### Hello! I'm **SmartMac DevOps SRE AI**\n\nI can call **live DevOps tools** on your active server/VM to:\n- Inspect live **CPU / RAM / Disk** & **Docker Containers**\n- Read **Container Logs** to diagnose crashes, 500s, and 401s\n- Analyze **HTTP Endpoints, latency & scanner IPs**\n- Check **7-day metrics** and suggest actionable fixes`,
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);

  // Inline AI Provider Config state
  const [showSettings, setShowSettings] = useState(false);
  const [provider, setProvider] = useState<'gemini' | 'openai' | 'ollama'>('gemini');
  const [apiKey, setApiKey] = useState('');
  const [hasApiKey, setHasApiKey] = useState(false);
  const [model, setModel] = useState('gemini-2.5-flash');
  const [baseUrl, setBaseUrl] = useState('');
  const [savingCfg, setSavingCfg] = useState(false);

  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch('/api/agent/config')
      .then((r) => r.json())
      .then((d) => {
        if (d.provider) setProvider(d.provider);
        if (d.model) setModel(d.model);
        if (d.baseUrl) setBaseUrl(d.baseUrl);
        setHasApiKey(Boolean(d.hasApiKey));
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const handleSaveAiConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCfg(true);
    try {
      const payload: any = { provider, model, baseUrl };
      if (apiKey.trim()) payload.apiKey = apiKey.trim();
      const res = await fetch('/api/agent/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (data.ok) {
        setHasApiKey(Boolean(data.hasApiKey));
        setApiKey('');
        setShowSettings(false);
        onToast(isVi ? `Đã lưu cấu hình AI (${provider.toUpperCase()})!` : `Saved AI config (${provider.toUpperCase()})!`);
      } else {
        onToast(data.error || 'Failed to save AI config', 'err');
      }
    } finally {
      setSavingCfg(false);
    }
  };

  const sendMessage = async (textOverride?: string, containerOverride?: string) => {
    const prompt = (textOverride ?? input).trim();
    if (!prompt || loading) return;
    setInput('');
    const effectiveContainer = containerOverride !== undefined ? containerOverride : targetContainer;
    const nextHistory = [...messages, { role: 'user' as const, content: prompt }];
    setMessages(nextHistory);
    setLoading(true);

    try {
      const res = await fetch('/api/agent/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: prompt,
          lang,
          targetContainer: effectiveContainer || undefined,
          history: nextHistory.slice(-8).map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      const data = await res.json();
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: data.reply || data.error || 'No response',
          actions: data.actions || [],
          poweredBy: data.poweredBy,
        },
      ]);
    } catch (err: any) {
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: `### Lỗi kết nối\n\n\`${err?.message || 'Request failed'}\`` },
      ]);
    } finally {
      setLoading(false);
    }
  };

  // Auto-run diagnostic prompts triggered from clicking a chart peak/point
  const lastPendingIdRef = useRef<number>(0);
  useEffect(() => {
    if (pendingRequest && pendingRequest.id !== lastPendingIdRef.current) {
      lastPendingIdRef.current = pendingRequest.id;
      if (pendingRequest.container) {
        setTargetContainer(pendingRequest.container);
      }
      sendMessage(pendingRequest.prompt, pendingRequest.container);
      onConsumePending?.();
    }
  }, [pendingRequest]);

  const quickPrompts = isVi
    ? [
        'Kiểm tra sức khỏe Docker & máy chủ',
        'Phân tích lỗi HTTP 4xx/5xx & IP quét bot',
        'Container nào đang tốn RAM/CPU nhất?',
      ]
    : [
        'Check Docker & server health',
        'Analyze HTTP 4xx/5xx errors & scanners',
        'Which container uses the most RAM/CPU?',
      ];

  return (
    <aside
      style={{ width: typeof window !== 'undefined' && window.innerWidth < 640 ? '100%' : drawerWidth }}
      className="fixed inset-0 sm:static sm:inset-auto sm:relative max-w-full bg-white border-l border-slate-200 flex flex-col h-screen sm:h-[calc(100vh-4rem)] shrink-0 shadow-2xl z-50 sm:z-30"
    >
      {/* Draggable Left-Edge Resize Handle */}
      <div
        onMouseDown={() => setIsResizing(true)}
        onDoubleClick={() => setDrawerWidth(440)}
        title={isVi ? 'Kéo để phóng to / thu nhỏ khung AI (nhấp đúp để đặt lại)' : 'Drag to resize AI panel (double-click to reset)'}
        className={`hidden sm:block absolute top-0 left-0 bottom-0 w-1.5 cursor-col-resize z-40 transition-colors ${
          isResizing ? 'bg-[#F26522]' : 'hover:bg-[#F26522]/60'
        }`}
      />

      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-[#1B2537] text-white shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-[#F26522] to-amber-400 flex items-center justify-center shadow-sm shrink-0">
            <Sparkles className="w-4 h-4 text-white" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-extrabold flex items-center gap-1.5">
              <span>DevOps SRE AI</span>
              <span
                className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${
                  hasApiKey || provider === 'ollama'
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                    : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                }`}
              >
                {hasApiKey || provider === 'ollama' ? provider.toUpperCase() : isVi ? 'CHƯA CÓ KEY' : 'NO KEY'}
              </span>
            </div>
            <div className="text-[10px] text-slate-300 truncate">
              {isVi ? 'Tự gọi tool Docker, Logs, HTTP & Metrics 7d' : 'Live tool-calling over Docker, Logs & Metrics'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={() => setDrawerWidth((w) => (w >= 680 ? 440 : 720))}
            className="hidden sm:flex p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition cursor-pointer"
            title={drawerWidth >= 680 ? (isVi ? 'Thu nhỏ khung chat' : 'Restore width') : isVi ? 'Mở rộng khung chat' : 'Expand width'}
          >
            {drawerWidth >= 680 ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
          <button
            onClick={() => setShowSettings((v) => !v)}
            className={`p-1.5 rounded-lg transition cursor-pointer ${
              showSettings ? 'bg-[#F26522] text-white' : 'text-slate-300 hover:text-white hover:bg-white/10'
            }`}
            title={isVi ? 'Cài đặt API Key LLM (Gemini / OpenAI / Ollama)' : 'Configure LLM Provider'}
          >
            <Settings className="w-4 h-4" />
          </button>
          <button
            onClick={() => setMessages((prev) => [prev[0]])}
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition cursor-pointer"
            title={isVi ? 'Xóa cuộc trò chuyện' : 'Clear chat'}
          >
            <Trash2 className="w-4 h-4" />
          </button>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Target Scope Picker: Specific Container OR Entire VM */}
      <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 text-xs shrink-0">
        <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 flex items-center gap-1 shrink-0">
          <Box className="w-3.5 h-3.5 text-[#F26522]" />
          <span>{isVi ? 'Phạm vi:' : 'Scope:'}</span>
        </span>
        <select
          value={targetContainer}
          onChange={(e) => setTargetContainer(e.target.value)}
          className="flex-1 min-w-0 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-xs font-bold text-slate-800 focus:outline-none focus:border-[#F26522]"
        >
          <option value="">
            {isVi ? `🖥️ Toàn bộ VM (${containers.length} containers)` : `🖥️ Entire VM (${containers.length} containers)`}
          </option>
          {containers.map((c) => (
            <option key={c.id} value={c.name}>
              {c.state === 'running' ? '● ' : '○ '}
              {c.name}
            </option>
          ))}
        </select>
      </div>

      {/* Inline AI Provider Config Panel */}
      {showSettings && (
        <form onSubmit={handleSaveAiConfig} className="p-3.5 bg-slate-50 border-b border-slate-200 space-y-2.5 text-xs shrink-0">
          <div className="flex items-center justify-between">
            <span className="font-extrabold text-slate-900 flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5 text-[#F26522]" />
              <span>{isVi ? 'Kết nối LLM thật (Tool-Calling)' : 'Connect Real LLM (Tool-Calling)'}</span>
            </span>
            <a
              href="https://aistudio.google.com/apikey"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[10px] font-bold text-[#F26522] hover:underline"
            >
              {isVi ? 'Lấy Gemini Key miễn phí →' : 'Get Free Gemini Key →'}
            </a>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                { id: 'gemini', label: 'Gemini (Free)', defaultModel: 'gemini-2.5-flash' },
                { id: 'openai', label: 'OpenAI / Groq', defaultModel: 'gpt-4o-mini' },
                { id: 'ollama', label: 'Ollama Local', defaultModel: 'qwen2.5:7b' },
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setProvider(p.id);
                  setModel(p.defaultModel);
                }}
                className={`py-1.5 px-2 rounded-lg text-[11px] font-bold border cursor-pointer transition ${
                  provider === p.id
                    ? 'bg-[#1B2537] text-white border-[#1B2537]'
                    : 'bg-white text-slate-700 border-slate-200 hover:border-[#F26522]'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {provider !== 'ollama' && (
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={
                hasApiKey
                  ? isVi ? '•••••••• (Đã lưu — nhập key mới nếu muốn đổi)' : '•••••••• (Saved — enter new key to replace)'
                  : provider === 'gemini'
                  ? 'AIzaSy...'
                  : 'sk-...'
              }
              className="w-full px-3 py-1.5 rounded-lg bg-white border border-slate-200 font-mono text-xs text-slate-900 focus:outline-none focus:border-[#F26522]"
            />
          )}

          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder="Model (e.g. gemini-2.5-flash)"
              className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 font-mono text-[11px] text-slate-900 focus:outline-none focus:border-[#F26522]"
            />
            {provider !== 'gemini' && (
              <input
                type="text"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder={provider === 'ollama' ? 'http://127.0.0.1:11434/v1' : 'https://api.openai.com/v1'}
                className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 font-mono text-[11px] text-slate-900 focus:outline-none focus:border-[#F26522]"
              />
            )}
          </div>

          <button
            type="submit"
            disabled={savingCfg}
            className="w-full py-1.5 rounded-lg bg-[#F26522] hover:bg-orange-600 text-white font-extrabold text-xs cursor-pointer disabled:opacity-50"
          >
            {savingCfg ? (isVi ? 'Đang lưu...' : 'Saving...') : isVi ? 'Lưu Cấu Hình AI' : 'Save AI Config'}
          </button>
        </form>
      )}

      {/* DevOps Quick Prompt Chips */}
      <div className="px-3 py-2 border-b border-slate-100 flex gap-1.5 overflow-x-auto bg-slate-50/70 shrink-0">
        {quickPrompts.map((p) => (
          <button
            key={p}
            onClick={() => sendMessage(p)}
            disabled={loading}
            className="px-2.5 py-1 rounded-full bg-white hover:bg-orange-50 text-slate-700 hover:text-[#F26522] border border-slate-200 hover:border-orange-200 text-[11px] font-semibold whitespace-nowrap transition cursor-pointer shrink-0"
          >
            {p}
          </button>
        ))}
      </div>

      {/* Chat Messages */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5">
        {messages.map((m, idx) => (
          <div key={idx} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
            {m.role === 'user' ? (
              <div className="max-w-[85%] px-3.5 py-2.5 rounded-2xl rounded-br-sm bg-[#F26522] text-white text-xs font-semibold shadow-xs leading-relaxed">
                {m.content}
              </div>
            ) : (
              <div className="w-full bg-white rounded-2xl rounded-bl-sm border border-slate-200 shadow-2xs p-3.5 space-y-2.5">
                {/* Real Tool Execution Pills */}
                {m.actions && m.actions.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pb-2 border-b border-slate-100">
                    {m.actions.map((a, ai) => (
                      <div
                        key={ai}
                        title={a.summary}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-mono font-bold border ${
                          a.status === 'ok'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-rose-50 text-rose-700 border-rose-200'
                        }`}
                      >
                        {a.status === 'ok' ? (
                          <CheckCircle2 className="w-3 h-3 shrink-0" />
                        ) : (
                          <AlertCircle className="w-3 h-3 shrink-0" />
                        )}
                        <span className="truncate max-w-[180px]">{a.tool}</span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Rich Formatted Markdown */}
                <MarkdownContent text={m.content} />

                {m.poweredBy && (
                  <div className="pt-1.5 border-t border-slate-100 flex items-center justify-between text-[10px] text-slate-400">
                    <span className="flex items-center gap-1 font-mono">
                      <Terminal className="w-3 h-3" />
                      {m.poweredBy}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        ))}

        {loading && (
          <div className="bg-white rounded-2xl border border-slate-200 p-3.5 flex items-center gap-2.5 text-xs text-slate-600">
            <span className="w-2 h-2 rounded-full bg-[#F26522] animate-ping" />
            <span className="font-semibold">
              {isVi ? 'AI đang gọi tool đọc dữ liệu thật trên máy chủ...' : 'AI is calling live DevOps tools on server...'}
            </span>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Input Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage();
        }}
        className="p-3 border-t border-slate-200 bg-white flex items-center gap-2 shrink-0"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={
            isVi
              ? 'Hỏi AI về Docker, logs, lỗi 500/401, CPU/RAM...'
              : 'Ask AI about Docker, logs, 500/401 errors, CPU/RAM...'
          }
          className="flex-1 px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#F26522] focus:bg-white transition"
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          className="p-2.5 rounded-xl bg-[#F26522] hover:bg-orange-600 text-white shadow-xs transition cursor-pointer disabled:opacity-40 shrink-0"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </aside>
  );
}
