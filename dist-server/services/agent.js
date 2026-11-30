import fs from 'fs/promises';
import path from 'path';
import { getSystemSnapshot } from './system.js';
import { getTopProcesses } from './processes.js';
import { listLocalDockerContainers, getLocalDockerLogs, runLocalDockerAction } from './cluster.js';
import { analyzeContainerHttpLogs, getContainerMetricsHistory, getDockerMetricsSummary } from './dockerAnalytics.js';
import { loadConfig as loadLegacyConfig } from './social.js';
const DATA_DIR = process.env.SMARTMAC_DATA_DIR || process.cwd();
const AI_CONFIG_PATH = path.join(DATA_DIR, '.local-ai-config.json');
export async function loadAiConfig() {
    try {
        const raw = await fs.readFile(AI_CONFIG_PATH, 'utf-8');
        const parsed = JSON.parse(raw);
        return {
            provider: parsed.provider === 'openai' || parsed.provider === 'ollama' ? parsed.provider : 'gemini',
            apiKey: String(parsed.apiKey || ''),
            model: String(parsed.model || ''),
            baseUrl: String(parsed.baseUrl || ''),
        };
    }
    catch {
        const legacy = await loadLegacyConfig().catch(() => ({}));
        return {
            provider: 'gemini',
            apiKey: process.env.GEMINI_API_KEY || legacy?.geminiApiKey || '',
            model: 'gemini-2.5-flash',
            baseUrl: '',
        };
    }
}
export async function saveAiConfig(patch) {
    const cur = await loadAiConfig();
    const next = {
        provider: patch.provider === 'openai' || patch.provider === 'ollama' || patch.provider === 'gemini' ? patch.provider : cur.provider,
        apiKey: typeof patch.apiKey === 'string' ? patch.apiKey.trim() : cur.apiKey,
        model: typeof patch.model === 'string' ? patch.model.trim() : cur.model,
        baseUrl: typeof patch.baseUrl === 'string' ? patch.baseUrl.trim() : cur.baseUrl,
    };
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(AI_CONFIG_PATH, JSON.stringify(next, null, 2), { encoding: 'utf-8', mode: 0o600 });
    return next;
}
function formatBytes(bytes) {
    if (!bytes || bytes <= 0)
        return '0 B';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(1024));
    return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`;
}
// ============================================================================
// REAL DEVOPS SRE TOOL DEFINITIONS & EXECUTOR
// ============================================================================
const DEVOPS_TOOL_SCHEMAS = [
    {
        name: 'get_system_health',
        description: 'Get live CPU load, RAM usage, Disk usage, Network traffic, Hostname, OS, and Uptime of this server.',
        parameters: { type: 'object', properties: {} },
    },
    {
        name: 'list_docker_containers',
        description: 'List all Docker containers with their status, image, Compose project, network, CPU%, Memory usage, Network I/O, and Disk I/O.',
        parameters: { type: 'object', properties: {} },
    },
    {
        name: 'read_container_logs',
        description: 'Read recent logs from a specific Docker container (by container name or ID) to diagnose errors, crashes, or warnings.',
        parameters: {
            type: 'object',
            properties: {
                container: { type: 'string', description: 'Container name or ID (e.g. hrm_backend_develop)' },
                tail: { type: 'number', description: 'Number of log lines to fetch (default 60, max 200)' },
                since: { type: 'string', description: 'Optional time window: 15m, 1h, 6h, 24h' },
            },
            required: ['container'],
        },
    },
    {
        name: 'analyze_http_traffic',
        description: 'Analyze HTTP access logs of a Docker container to get total requests, 2xx/4xx/5xx error counts, avg/p95 latency, top endpoints, and suspicious scanner IPs.',
        parameters: {
            type: 'object',
            properties: {
                container: { type: 'string', description: 'Container name or ID' },
                since: { type: 'string', description: 'Time window: 15m, 1h, 6h, 24h (default 24h)' },
            },
            required: ['container'],
        },
    },
    {
        name: 'get_container_metrics_7d',
        description: 'Get 7-day SQLite historical CPU & RAM metrics (avg, peak, daily peaks) for a container or top containers summary.',
        parameters: {
            type: 'object',
            properties: {
                container: { type: 'string', description: 'Optional container name. If omitted, returns top containers summary.' },
                range: { type: 'string', description: 'Time range: 1h, 6h, 24h, 7d (default 24h)' },
            },
        },
    },
    {
        name: 'get_top_processes',
        description: 'Get top OS processes consuming the most CPU and RAM.',
        parameters: {
            type: 'object',
            properties: {
                limit: { type: 'number', description: 'Max processes to return (default 10)' },
            },
        },
    },
    {
        name: 'restart_docker_container',
        description: 'Restart a Docker container by name or ID. Only call this when the user explicitly asks to restart a container.',
        parameters: {
            type: 'object',
            properties: {
                container: { type: 'string', description: 'Container name or ID' },
            },
            required: ['container'],
        },
    },
];
async function executeDevOpsTool(name, args, actions) {
    try {
        if (name === 'get_system_health') {
            const sys = await getSystemSnapshot();
            const d = sys.disks[0];
            const result = {
                hostname: sys.hostname,
                platform: sys.platform,
                arch: sys.arch,
                uptimeHours: Math.round((sys.uptime / 3600) * 10) / 10,
                cpuBrand: sys.cpu.brand,
                cpuCores: sys.cpu.cores,
                cpuLoadPct: sys.cpu.currentLoad,
                ramUsed: formatBytes(sys.memory.used),
                ramTotal: formatBytes(sys.memory.total),
                ramPct: sys.memory.usagePercent,
                diskMount: d?.mount || '/',
                diskUsed: d ? formatBytes(d.used) : 'N/A',
                diskTotal: d ? formatBytes(d.size) : 'N/A',
                diskPct: d?.usePercent ?? 0,
                netRxSec: formatBytes(sys.networkTraffic.rxSec) + '/s',
                netTxSec: formatBytes(sys.networkTraffic.txSec) + '/s',
            };
            actions.push({
                tool: 'get_system_health',
                status: 'ok',
                summary: `${sys.hostname}: CPU ${sys.cpu.currentLoad}%, RAM ${sys.memory.usagePercent}%, Disk ${d?.usePercent ?? 0}%`,
            });
            return result;
        }
        if (name === 'list_docker_containers') {
            const docker = await listLocalDockerContainers();
            const containers = docker.containers.map((c) => ({
                id: c.id.slice(0, 12),
                name: c.name,
                state: c.state,
                status: c.status,
                image: c.image,
                composeProject: c.composeProject,
                networks: c.networks,
                cpu: c.cpuPercent,
                mem: c.memUsage,
                memPct: c.memPercent,
                netIO: c.netIO,
                ports: c.ports,
            }));
            const running = containers.filter((c) => c.state === 'running').length;
            actions.push({
                tool: 'list_docker_containers',
                status: docker.available ? 'ok' : 'error',
                summary: `${running}/${containers.length} containers running, ${docker.images.length} images`,
            });
            return { available: docker.available, total: containers.length, running, containers };
        }
        if (name === 'read_container_logs') {
            const target = String(args.container || '').trim();
            const tail = Math.min(Math.max(Number(args.tail) || 60, 10), 200);
            const since = args.since ? String(args.since) : undefined;
            const res = await getLocalDockerLogs(target, { tail, since, timestamps: true });
            actions.push({
                tool: 'read_container_logs',
                status: res.ok ? 'ok' : 'error',
                summary: `${target}: ${res.lines.length} log lines`,
                args: { container: target, tail, since },
            });
            return { ok: res.ok, container: target, lineCount: res.lines.length, logs: res.lines.slice(-100).join('\n').slice(-12000) };
        }
        if (name === 'analyze_http_traffic') {
            const target = String(args.container || '').trim();
            const since = String(args.since || '24h');
            const res = await analyzeContainerHttpLogs(target, { since, tail: 2000 });
            actions.push({
                tool: 'analyze_http_traffic',
                status: res.ok ? 'ok' : 'error',
                summary: `${target}: ${res.totalRequests} reqs, ${res.errorRatePct}% errors, avg ${res.avgDurationMs}ms`,
                args: { container: target, since },
            });
            return {
                ok: res.ok,
                totalRequests: res.totalRequests,
                statusBuckets: res.statusBuckets,
                errorRatePct: res.errorRatePct,
                avgDurationMs: res.avgDurationMs,
                p95DurationMs: res.p95DurationMs,
                topEndpoints: res.topEndpoints.slice(0, 12),
                suspiciousIps: res.topIps.filter((i) => i.suspicious).slice(0, 8),
                topIps: res.topIps.slice(0, 8),
            };
        }
        if (name === 'get_container_metrics_7d') {
            const range = String(args.range || '24h');
            if (args.container) {
                const res = await getContainerMetricsHistory(String(args.container), range);
                actions.push({
                    tool: 'get_container_metrics_7d',
                    status: 'ok',
                    summary: `${args.container} (${range}): avg CPU ${res.stats.avgCpu}%, peak ${res.stats.peakCpu}%`,
                });
                return { container: args.container, range, stats: res.stats, dailyBars: res.dailyBars };
            }
            const sum = await getDockerMetricsSummary(range);
            actions.push({
                tool: 'get_container_metrics_7d',
                status: 'ok',
                summary: `Top containers summary (${range}): ${sum.containers.length} containers`,
            });
            return sum;
        }
        if (name === 'get_top_processes') {
            const limit = Math.min(Math.max(Number(args.limit) || 10, 3), 25);
            const procs = await getTopProcesses(limit);
            actions.push({
                tool: 'get_top_processes',
                status: 'ok',
                summary: `Top ${procs.list.length} OS processes`,
            });
            return procs.list.map((p) => ({ pid: p.pid, name: p.name, cpuPct: p.cpu, memPct: p.mem }));
        }
        if (name === 'restart_docker_container') {
            const target = String(args.container || '').trim();
            const res = await runLocalDockerAction(target, 'restart');
            actions.push({
                tool: 'restart_docker_container',
                status: res.ok ? 'ok' : 'error',
                summary: `Restart ${target}: ${res.ok ? 'OK' : res.output}`,
            });
            return res;
        }
        return { error: `Unknown tool: ${name}` };
    }
    catch (err) {
        actions.push({ tool: name, status: 'error', summary: err?.message || 'Tool failed' });
        return { error: err?.message || 'Tool execution error' };
    }
}
// ============================================================================
// PROVIDER 1: GOOGLE GEMINI (NATIVE FUNCTION CALLING)
// ============================================================================
async function runGeminiToolLoop(config, systemPrompt, userMessage, history, actions) {
    const model = config.model || 'gemini-2.5-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(config.apiKey)}`;
    const contents = [
        ...history.slice(-8).map((h) => ({
            role: h.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: h.content }],
        })),
        { role: 'user', parts: [{ text: userMessage }] },
    ];
    const tools = [{ functionDeclarations: DEVOPS_TOOL_SCHEMAS }];
    for (let round = 0; round < 4; round++) {
        const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                systemInstruction: { parts: [{ text: systemPrompt }] },
                contents,
                tools,
                generationConfig: { temperature: 0.25 },
            }),
            signal: AbortSignal.timeout(30000),
        });
        const data = await res.json();
        if (!res.ok) {
            throw new Error(data?.error?.message || `Gemini HTTP ${res.status}`);
        }
        const parts = data?.candidates?.[0]?.content?.parts || [];
        const fnCalls = parts.filter((p) => p.functionCall);
        if (fnCalls.length === 0) {
            const text = parts.map((p) => p.text || '').join('').trim();
            return text || 'Không nhận được phản hồi từ Gemini.';
        }
        contents.push({ role: 'model', parts });
        const fnResponses = [];
        for (const fcPart of fnCalls) {
            const fc = fcPart.functionCall;
            const toolResult = await executeDevOpsTool(fc.name, fc.args || {}, actions);
            fnResponses.push({
                functionResponse: {
                    name: fc.name,
                    response: { result: toolResult },
                },
            });
        }
        contents.push({ role: 'user', parts: fnResponses });
    }
    return 'Đã hoàn tất phân tích công cụ (vượt giới hạn 4 vòng gọi tool).';
}
// ============================================================================
// PROVIDER 2 & 3: OPENAI-COMPATIBLE (OpenAI / DeepSeek / Groq / Ollama)
// ============================================================================
async function runOpenAiCompatibleToolLoop(config, systemPrompt, userMessage, history, actions) {
    const isOllama = config.provider === 'ollama';
    const baseUrl = (config.baseUrl || (isOllama ? 'http://127.0.0.1:11434/v1' : 'https://api.openai.com/v1')).replace(/\/$/, '');
    const model = config.model || (isOllama ? 'qwen2.5:7b' : 'gpt-4o-mini');
    const messages = [
        { role: 'system', content: systemPrompt },
        ...history.slice(-8).map((h) => ({ role: h.role, content: h.content })),
        { role: 'user', content: userMessage },
    ];
    const tools = DEVOPS_TOOL_SCHEMAS.map((t) => ({
        type: 'function',
        function: t,
    }));
    const headers = { 'Content-Type': 'application/json' };
    if (config.apiKey)
        headers['Authorization'] = `Bearer ${config.apiKey}`;
    for (let round = 0; round < 4; round++) {
        const res = await fetch(`${baseUrl}/chat/completions`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
                model,
                messages,
                tools,
                temperature: 0.25,
            }),
            signal: AbortSignal.timeout(45000),
        });
        const data = await res.json();
        if (!res.ok) {
            throw new Error(data?.error?.message || `LLM HTTP ${res.status}`);
        }
        const msg = data?.choices?.[0]?.message;
        const toolCalls = msg?.tool_calls || [];
        if (toolCalls.length === 0) {
            return String(msg?.content || '').trim() || 'Không nhận được phản hồi từ LLM.';
        }
        messages.push(msg);
        for (const tc of toolCalls) {
            let parsedArgs = {};
            try {
                parsedArgs = typeof tc.function?.arguments === 'string' ? JSON.parse(tc.function.arguments) : tc.function?.arguments || {};
            }
            catch {
                parsedArgs = {};
            }
            const toolResult = await executeDevOpsTool(tc.function?.name || '', parsedArgs, actions);
            messages.push({
                role: 'tool',
                tool_call_id: tc.id,
                content: JSON.stringify(toolResult),
            });
        }
    }
    return 'Đã hoàn tất phân tích công cụ (vượt giới hạn 4 vòng gọi tool).';
}
// ============================================================================
// MAIN ENTRYPOINT
// ============================================================================
export async function processAgentMessage(userMessage, history = [], lang = 'vi', overrideConfig, targetContainer) {
    const isVi = lang === 'vi';
    const actions = [];
    const localConfig = await loadAiConfig();
    const scopedContainer = (targetContainer || '').trim();
    const config = overrideConfig && (overrideConfig.apiKey || overrideConfig.provider === 'ollama')
        ? {
            provider: overrideConfig.provider || localConfig.provider,
            apiKey: overrideConfig.apiKey || localConfig.apiKey,
            model: overrideConfig.model || localConfig.model,
            baseUrl: overrideConfig.baseUrl || localConfig.baseUrl,
        }
        : localConfig;
    const hasLlmConfigured = (config.provider === 'ollama' && Boolean(config.baseUrl || config.model)) ||
        Boolean(config.apiKey && config.apiKey.length >= 8);
    const scopeNote = scopedContainer
        ? isVi
            ? `\n5. PHẠM VI ĐANG CHỌN: Người dùng đang focus riêng vào container \`${scopedContainer}\`. Hãy ưu tiên gọi \`read_container_logs\`, \`analyze_http_traffic\`, \`get_container_metrics_7d\` cho đúng container \`${scopedContainer}\`.`
            : `\n5. ACTIVE SCOPE: The user focused specifically on container \`${scopedContainer}\`. Prioritize inspecting \`${scopedContainer}\` with \`read_container_logs\`, \`analyze_http_traffic\`, and \`get_container_metrics_7d\`.`
        : '';
    const systemPrompt = (isVi
        ? `Bạn là **SmartMac DevOps SRE AI** — kỹ sư hệ thống chuyên sâu đang chạy trực tiếp trên máy chủ của người dùng.
Nguyên tắc bắt buộc:
1. LUÔN gọi các tool thật (\`get_system_health\`, \`list_docker_containers\`, \`read_container_logs\`, \`analyze_http_traffic\`, \`get_container_metrics_7d\`, \`get_top_processes\`) để lấy số liệu thực tế trước khi trả lời — KHÔNG bao giờ bịa số liệu.
2. Trả lời bằng **Tiếng Việt** rõ ràng, ngắn gọn, dùng Markdown đẹp (tiêu đề \`###\`, danh sách có in đậm, bảng Markdown khi so sánh nhiều container/endpoint, code block khi gợi ý lệnh).
3. Khi thấy lỗi 4xx/5xx, IP quét lỗ hổng, container dừng bất thường, hoặc CPU/RAM cao: hãy chỉ rõ **nguyên nhân gốc** và **hành động khuyến nghị**.
4. Chỉ gọi \`restart_docker_container\` khi người dùng yêu cầu rõ ràng.`
        : `You are **SmartMac DevOps SRE AI**, an expert site reliability engineer running directly on the user's server.
Rules:
1. ALWAYS call real tools (\`get_system_health\`, \`list_docker_containers\`, \`read_container_logs\`, \`analyze_http_traffic\`, \`get_container_metrics_7d\`, \`get_top_processes\`) to inspect live data before answering. Never fabricate metrics.
2. Format answers cleanly in Markdown (headings, bold metrics, compact tables for containers/endpoints, fenced code blocks for commands).
3. Highlight root causes and actionable fixes for high CPU/RAM, stopped containers, or 4xx/5xx spikes.
4. Only call \`restart_docker_container\` when explicitly requested.`) + scopeNote;
    // 1. REAL LLM WITH TOOL CALLING
    if (hasLlmConfigured) {
        try {
            const reply = config.provider === 'gemini'
                ? await runGeminiToolLoop(config, systemPrompt, userMessage, history, actions)
                : await runOpenAiCompatibleToolLoop(config, systemPrompt, userMessage, history, actions);
            const label = `${config.provider.toUpperCase()} • ${config.model || (config.provider === 'gemini' ? 'gemini-2.5-flash' : 'gpt-4o-mini')}`;
            return { reply, actions, poweredBy: label };
        }
        catch (err) {
            return {
                reply: isVi
                    ? `### Lỗi kết nối LLM (${config.provider.toUpperCase()})\n\n\`${err?.message || 'Unknown error'}\`\n\nVui lòng bấm biểu tượng **⚙️ Cài đặt AI** ở góc trên khung chat để kiểm tra lại API Key hoặc Model.`
                    : `### LLM Connection Error (${config.provider.toUpperCase()})\n\n\`${err?.message || 'Unknown error'}\`\n\nClick the **⚙️ AI Settings** icon above to verify your API Key or Model.`,
                actions,
                poweredBy: 'Error',
            };
        }
    }
    // 2. FALLBACK WHEN NO API KEY IS SET YET (Clean live DevOps snapshot + setup tip)
    const lower = userMessage.toLowerCase();
    const [sys, docker] = await Promise.all([
        executeDevOpsTool('get_system_health', {}, actions),
        executeDevOpsTool('list_docker_containers', {}, actions),
    ]);
    if (scopedContainer ||
        lower.includes('http') ||
        lower.includes('4xx') ||
        lower.includes('5xx') ||
        lower.includes('log') ||
        lower.includes('lỗi')) {
        const targetObj = scopedContainer
            ? (docker.containers || []).find((c) => c.name === scopedContainer || c.id === scopedContainer)
            : (docker.containers || []).find((c) => c.state === 'running' && /(backend|api|nginx|web|app)/i.test(c.name)) ||
                (docker.containers || []).find((c) => c.state === 'running');
        if (targetObj) {
            const http = await executeDevOpsTool('analyze_http_traffic', { container: targetObj.name, since: '24h' }, actions);
            const topEpRows = (http.topEndpoints || [])
                .slice(0, 5)
                .map((e) => `| \`${e.method} ${e.path}\` | ${e.count} | ${e.avgMs ?? '—'}ms | ${e.err4xx}/${e.err5xx} |`)
                .join('\n');
            return {
                reply: isVi
                    ? `### Phân tích Container — \`${targetObj.name}\`\n\n- **Trạng thái:** **${targetObj.status}** • CPU **${targetObj.cpu}** • RAM **${targetObj.mem}**\n- **HTTP Requests (24h):** **${http.totalRequests}** (Error rate: **${http.errorRatePct}%**)\n- **Latency:** Avg **${http.avgDurationMs}ms** • P95 **${http.p95DurationMs}ms**\n- **IP nghi vấn quét bot:** **${http.suspiciousIps?.length || 0}**\n\n${topEpRows
                        ? `| Endpoint | Calls | Avg | 4xx/5xx |\n| :--- | :---: | :---: | :---: |\n${topEpRows}\n\n`
                        : ''}> Bấm biểu tượng **⚙️** ở góc trên để thêm **Gemini API Key miễn phí** (hoặc OpenAI / Ollama) cho AI tự đọc log & phân tích chuyên sâu mọi câu hỏi tự nhiên!`
                    : `### Container Inspection — \`${targetObj.name}\`\n\n- **Status:** **${targetObj.status}** • CPU **${targetObj.cpu}** • RAM **${targetObj.mem}**\n- **HTTP Requests (24h):** **${http.totalRequests}** (Error Rate: **${http.errorRatePct}%**)\n- **Latency:** Avg **${http.avgDurationMs}ms** • P95 **${http.p95DurationMs}ms**\n\n> Click **⚙️** above to add a free **Gemini API Key** (or OpenAI / Ollama) to enable full AI SRE reasoning!`,
                actions,
                poweredBy: 'Built-in DevOps Inspector (No LLM Key)',
            };
        }
    }
    const topContainers = (docker.containers || [])
        .filter((c) => c.state === 'running')
        .slice(0, 6)
        .map((c) => `| \`${c.name}\` | ${c.cpu} | ${c.mem.split('/')[0]?.trim() || c.mem} | ${c.status} |`)
        .join('\n');
    return {
        reply: isVi
            ? `### Trạng thái Máy chủ \`${sys.hostname}\`\n\n- **CPU:** **${sys.cpuLoadPct}%** (${sys.cpuBrand} • ${sys.cpuCores} cores)\n- **RAM:** **${sys.ramUsed} / ${sys.ramTotal}** (**${sys.ramPct}%**)\n- **Ổ cứng (\`${sys.diskMount}\`):** **${sys.diskUsed} / ${sys.diskTotal}** (**${sys.diskPct}%**)\n- **Docker:** **${docker.running}/${docker.total}** container đang chạy\n\n${topContainers
                ? `| Container | CPU | RAM | Trạng thái |\n| :--- | :---: | :---: | :--- |\n${topContainers}\n\n`
                : ''}> **Chế độ AI thật chưa bật:** Bấm icon **⚙️** ở góc trên phải khung chat để dán **Gemini API Key miễn phí** (lấy tại aistudio.google.com) hoặc **OpenAI / Ollama** — AI sẽ tự gọi tool đọc log, phân tích lỗi 500/401, tìm nguyên nhân gốc & tư vấn DevOps thực thụ!`
            : `### Server Health \`${sys.hostname}\`\n\n- **CPU:** **${sys.cpuLoadPct}%** (${sys.cpuBrand} • ${sys.cpuCores} cores)\n- **RAM:** **${sys.ramUsed} / ${sys.ramTotal}** (**${sys.ramPct}%**)\n- **Disk (\`${sys.diskMount}\`):** **${sys.diskUsed} / ${sys.diskTotal}** (**${sys.diskPct}%**)\n- **Docker:** **${docker.running}/${docker.total}** running\n\n> **Full LLM Mode not configured yet:** Click **⚙️** above to add a free **Gemini API Key**, **OpenAI**, or **Ollama** so the AI can call live DevOps tools and reason over your logs!`,
        actions,
        poweredBy: 'Built-in DevOps Inspector (No LLM Key)',
    };
}
