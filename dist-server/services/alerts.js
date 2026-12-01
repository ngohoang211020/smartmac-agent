import fs from 'fs/promises';
import path from 'path';
import { getSystemSnapshot } from './system.js';
import { getTopProcesses } from './processes.js';
import { listLocalDockerContainers, getLocalDockerLogs, pollAllClusterNodes } from './cluster.js';
import { loadConfig, sendGmailMessage } from './social.js';
import { recordAuditEvent } from '../security.js';
const DATA_DIR = process.env.SMARTMAC_DATA_DIR || process.cwd();
const ALERTS_CONFIG_PATH = path.join(DATA_DIR, '.local-alerts.json');
export const DEFAULT_ALERT_RELAY_URL = process.env.SMARTMAC_ALERT_RELAY_URL || 'https://smartmac-alert-relay.hoanggg2110.workers.dev';
const DEFAULT_CONFIG = {
    enabled: false,
    deliveryMode: DEFAULT_ALERT_RELAY_URL ? 'relay' : 'gmail',
    relayUrl: DEFAULT_ALERT_RELAY_URL,
    recipientEmail: '',
    cooldownMinutes: 15,
    alertOnCpu: true,
    cpuThreshold: 85,
    alertOnRam: true,
    ramThreshold: 90,
    alertOnDisk: true,
    diskThreshold: 90,
    alertOnDockerDown: true,
    watchedContainers: [],
    alertOnVmOffline: true,
};
let alertHistory = [];
const lastTriggeredByKey = new Map();
let monitorTimer = null;
function clampInt(val, fallback, min, max) {
    const num = Number(val);
    if (!Number.isFinite(num))
        return fallback;
    return Math.max(min, Math.min(max, Math.round(num)));
}
export function normalizeAlertConfig(partial = {}, base = DEFAULT_CONFIG) {
    return {
        enabled: Boolean(partial.enabled ?? base.enabled),
        deliveryMode: partial.deliveryMode === 'relay' || partial.deliveryMode === 'gmail'
            ? partial.deliveryMode
            : base.deliveryMode,
        relayUrl: String(partial.relayUrl ?? base.relayUrl ?? DEFAULT_ALERT_RELAY_URL).trim(),
        recipientEmail: String(partial.recipientEmail ?? base.recipientEmail ?? '').trim(),
        cooldownMinutes: clampInt(partial.cooldownMinutes ?? base.cooldownMinutes, base.cooldownMinutes, 1, 1440),
        alertOnCpu: Boolean(partial.alertOnCpu ?? base.alertOnCpu),
        cpuThreshold: clampInt(partial.cpuThreshold ?? base.cpuThreshold, base.cpuThreshold, 10, 100),
        alertOnRam: Boolean(partial.alertOnRam ?? base.alertOnRam),
        ramThreshold: clampInt(partial.ramThreshold ?? base.ramThreshold, base.ramThreshold, 10, 100),
        alertOnDisk: Boolean(partial.alertOnDisk ?? base.alertOnDisk),
        diskThreshold: clampInt(partial.diskThreshold ?? base.diskThreshold, base.diskThreshold, 10, 100),
        alertOnDockerDown: Boolean(partial.alertOnDockerDown ?? base.alertOnDockerDown),
        watchedContainers: Array.isArray(partial.watchedContainers)
            ? partial.watchedContainers.map((s) => String(s).trim()).filter(Boolean)
            : [...base.watchedContainers],
        alertOnVmOffline: Boolean(partial.alertOnVmOffline ?? base.alertOnVmOffline),
    };
}
export async function loadAlertConfig() {
    try {
        const raw = await fs.readFile(ALERTS_CONFIG_PATH, 'utf-8');
        return normalizeAlertConfig(JSON.parse(raw), DEFAULT_CONFIG);
    }
    catch {
        return { ...DEFAULT_CONFIG };
    }
}
export async function saveAlertConfig(partial) {
    const current = await loadAlertConfig();
    const next = normalizeAlertConfig(partial, current);
    await fs.writeFile(ALERTS_CONFIG_PATH, JSON.stringify(next, null, 2), { encoding: 'utf-8', mode: 0o600 });
    recordAuditEvent('system', 'update_alert_rules', next.enabled ? 'enabled' : 'disabled', 'ok', next.recipientEmail);
    return next;
}
export function getAlertHistory(limit = 50) {
    return alertHistory.slice(0, limit);
}
function recordAlert(entry) {
    alertHistory.unshift({
        id: `alert-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
        ...entry,
    });
    if (alertHistory.length > 100)
        alertHistory.length = 100;
}
async function resolveRecipient(cfg) {
    if (cfg.recipientEmail)
        return cfg.recipientEmail;
    const socialCfg = await loadConfig();
    return socialCfg.gmail?.email || '';
}
function escapeHtml(s) {
    return String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}
export function stripAnsi(text) {
    return String(text || '')
        .replace(/\r\n?/g, '\n')
        .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
        .replace(/(?:\x1b\[|\x9b)[0-9;?]*[ -/]*[@-~]/g, '')
        .replace(/\x1b[@-Z\\-_]/g, '')
        .replace(/\[(?:0|3[0-79]|4[0-79]|9[0-7]|10[0-7]|\d{1,3}(?:;\d{1,3})+)m(?!\])/g, '')
        .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '');
}
export function formatVietnamTime(date = new Date()) {
    const timeZone = (process.env.SMARTMAC_TIMEZONE || 'Asia/Ho_Chi_Minh').trim() || 'Asia/Ho_Chi_Minh';
    const isVn = timeZone === 'Asia/Ho_Chi_Minh';
    try {
        const parts = new Intl.DateTimeFormat('en-GB', {
            timeZone,
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: false,
            ...(isVn ? {} : { timeZoneName: 'short' }),
        }).formatToParts(date);
        const get = (type) => parts.find((p) => p.type === type)?.value || '';
        const hour = get('hour') === '24' ? '00' : get('hour');
        const timePart = `${hour}:${get('minute')}:${get('second')}`;
        const datePart = `${get('day')}/${get('month')}/${get('year')}`;
        const tzLabel = isVn ? 'GMT+7' : get('timeZoneName') || timeZone;
        return `${timePart} · ${datePart} (${tzLabel})`;
    }
    catch {
        return date.toISOString();
    }
}
function translateDockerRelativeTimeVi(rawTime) {
    let s = String(rawTime || '').trim();
    if (!s)
        return '';
    s = s
        .replace(/Less than a second ago/gi, 'vừa xong')
        .replace(/About a minute ago/gi, 'khoảng 1 phút trước')
        .replace(/About an hour ago/gi, 'khoảng 1 giờ trước')
        .replace(/About a day ago/gi, 'khoảng 1 ngày trước')
        .replace(/About a week ago/gi, 'khoảng 1 tuần trước')
        .replace(/About a month ago/gi, 'khoảng 1 tháng trước')
        .replace(/About a year ago/gi, 'khoảng 1 năm trước')
        .replace(/(\d+)\s+seconds?\s+ago/gi, '$1 giây trước')
        .replace(/(\d+)\s+minutes?\s+ago/gi, '$1 phút trước')
        .replace(/(\d+)\s+hours?\s+ago/gi, '$1 giờ trước')
        .replace(/(\d+)\s+days?\s+ago/gi, '$1 ngày trước')
        .replace(/(\d+)\s+weeks?\s+ago/gi, '$1 tuần trước')
        .replace(/(\d+)\s+months?\s+ago/gi, '$1 tháng trước')
        .replace(/(\d+)\s+years?\s+ago/gi, '$1 năm trước');
    return s;
}
export function formatDockerStatusVi(state, status) {
    const cleanStatus = stripAnsi(status).trim();
    const normState = String(state || '').trim().toLowerCase();
    if (cleanStatus) {
        const exitedMatch = cleanStatus.match(/^Exited\s*\((\d+)\)\s*(.*)$/i);
        if (exitedMatch) {
            const code = exitedMatch[1];
            const timeVi = translateDockerRelativeTimeVi(exitedMatch[2]);
            const base = code === '0' ? 'Đã dừng bình thường · Mã 0' : `Đã dừng · Mã ${code}`;
            return timeVi ? `${base} (${timeVi})` : base;
        }
        const restartingMatch = cleanStatus.match(/^Restarting\s*\((\d+)\)\s*(.*)$/i);
        if (restartingMatch) {
            const code = restartingMatch[1];
            const timeVi = translateDockerRelativeTimeVi(restartingMatch[2]);
            const base = `Đang khởi động lại · Mã ${code}`;
            return timeVi ? `${base} (${timeVi})` : base;
        }
        if (/^Dead\b/i.test(cleanStatus))
            return 'Bị lỗi (Dead)';
        if (/^Created\b/i.test(cleanStatus))
            return 'Mới tạo (chưa chạy)';
        if (/^Paused\b/i.test(cleanStatus))
            return 'Đang tạm dừng';
        if (/^Removing\b/i.test(cleanStatus))
            return 'Đang xóa';
        return translateDockerRelativeTimeVi(cleanStatus);
    }
    const stateMap = {
        exited: 'Đã dừng',
        restarting: 'Đang khởi động lại',
        dead: 'Bị lỗi (Dead)',
        created: 'Mới tạo (chưa chạy)',
        paused: 'Đang tạm dừng',
        removing: 'Đang xóa',
        running: 'Đang chạy',
    };
    return stateMap[normState] || 'Không xác định';
}
export function cleanContainerLogsForEmail(lines, maxLines = 8, maxLineLen = 160, maxTotalChars = 1400) {
    const cleaned = (Array.isArray(lines) ? lines : [])
        .map((line) => stripAnsi(line).replace(/[ \t]{2,}/g, ' ').trim())
        .filter(Boolean);
    if (cleaned.length === 0)
        return '';
    // Collapse consecutive identical lines to reduce log noise
    const deduped = [];
    let repeatCount = 1;
    for (let i = 0; i < cleaned.length; i++) {
        const cur = cleaned[i];
        const next = cleaned[i + 1];
        if (next === cur) {
            repeatCount += 1;
            continue;
        }
        deduped.push(repeatCount > 1 ? `${cur} (×${repeatCount})` : cur);
        repeatCount = 1;
    }
    const errorRegex = /(fatal|error|exception|caused by|panic|oom|out of memory|killed|eaddrinuse|econnrefused|permission denied|segfault|unhandled)/i;
    let selected;
    if (deduped.length <= maxLines) {
        selected = deduped;
    }
    else {
        const tailCount = maxLines;
        const tailStart = deduped.length - tailCount;
        const earlierErrorIndices = [];
        for (let i = 0; i < tailStart; i++) {
            if (errorRegex.test(deduped[i])) {
                earlierErrorIndices.push(i);
            }
        }
        if (earlierErrorIndices.length > 0 && maxLines >= 3) {
            const keepErrIndices = earlierErrorIndices.slice(-Math.min(4, maxLines - 2));
            const remainingTailSlots = Math.max(1, maxLines - keepErrIndices.length - 1);
            const tailSlice = deduped.slice(deduped.length - remainingTailSlots);
            selected = [...keepErrIndices.map((idx) => deduped[idx]), '···', ...tailSlice];
        }
        else {
            selected = deduped.slice(-maxLines);
        }
    }
    const truncatedLines = selected.map((line) => line.length > maxLineLen ? `${line.slice(0, maxLineLen - 1)}…` : line);
    // Drop oldest whole lines if exceeding character budget (never cut mid-line)
    while (truncatedLines.length > 1 && truncatedLines.join('\n').length > maxTotalChars) {
        truncatedLines.shift();
        if (truncatedLines[0] === '···' && truncatedLines.length > 1) {
            truncatedLines.shift();
        }
    }
    let joined = truncatedLines.join('\n');
    if (joined.length > maxTotalChars) {
        joined = `${joined.slice(0, maxTotalChars - 1)}…`;
    }
    return joined;
}
export function diagnoseDockerRootCause(status, logLines) {
    const cleanLines = (Array.isArray(logLines) ? logLines : [])
        .map((l) => stripAnsi(l).replace(/[ \t]{2,}/g, ' ').trim())
        .filter(Boolean);
    const joined = cleanLines.join('\n');
    const firstErrLine = cleanLines
        .slice()
        .reverse()
        .find((l) => /(fatal|error|exception|caused by|panic|oom|killed|eaddrinuse|econnrefused|denied|cannot)/i.test(l));
    if (/Exited\s*\(137\)/i.test(status) || /out of memory|oomkilled/i.test(joined)) {
        return 'Bị tắt đột ngột do hết RAM hoặc bị hệ thống buộc dừng (Mã 137 / OOM). Nên kiểm tra giới hạn RAM của container hoặc xem log bên dưới.';
    }
    if (/Exited\s*\(143\)/i.test(status)) {
        return 'Container nhận lệnh dừng chủ động (Mã 143 — docker stop, deploy bản mới hoặc khởi động lại máy chủ).';
    }
    if (/Exited\s*\(0\)/i.test(status)) {
        return 'Tiến trình chính trong container tự kết thúc bình thường (Mã 0, không phải lỗi crash).';
    }
    if (/Exited\s*\(139\)/i.test(status)) {
        return 'Lỗi truy cập bộ nhớ tiến trình (Mã 139 / SIGSEGV). Kiểm tra log crash của ứng dụng bên dưới.';
    }
    if (/Exited\s*\((126|127)\)/i.test(status)) {
        return 'Không tìm thấy hoặc thiếu quyền chạy lệnh khởi động trong container (Mã 126/127).';
    }
    if (/eaddrinuse|address already in use/i.test(joined)) {
        return `Xung đột cổng (Port đã có dịch vụ khác sử dụng).${firstErrLine ? ` Log: "${firstErrLine.slice(0, 120)}"` : ''}`;
    }
    if (/econnrefused|connection refused/i.test(joined)) {
        return `Không kết nối được tới dịch vụ phụ thuộc (Database/Redis/API).${firstErrLine ? ` Log: "${firstErrLine.slice(0, 120)}"` : ''}`;
    }
    if (/permission denied|eacces/i.test(joined)) {
        return `Thiếu quyền đọc/ghi thư mục hoặc file cấu hình được mount.${firstErrLine ? ` Log: "${firstErrLine.slice(0, 120)}"` : ''}`;
    }
    if (firstErrLine) {
        return `Phát hiện lỗi ứng dụng trong log: "${firstErrLine.slice(0, 160)}"`;
    }
    return `Container đã dừng (${formatDockerStatusVi('', status)}). Xem nhanh vài dòng log cuối bên dưới để kiểm tra.`;
}
function getMetricColor(val) {
    const n = Number(val ?? 0);
    if (n >= 90)
        return '#DC2626';
    if (n >= 75)
        return '#D97706';
    return '#0F172A';
}
export function buildRichAlertHtml(params) {
    const palette = params.severity === 'critical'
        ? {
            badgeBg: '#FEF2F2',
            badgeText: '#B91C1C',
            badgeBorder: '#FECACA',
            accent: '#DC2626',
            label: 'KHẨN CẤP',
            causeBg: '#FEF2F2',
            causeBorder: '#FCA5A5',
            causeTitle: '#991B1B',
            causeText: '#7F1D1D',
        }
        : params.severity === 'warning'
            ? {
                badgeBg: '#FFFBEB',
                badgeText: '#B45309',
                badgeBorder: '#FDE68A',
                accent: '#D97706',
                label: 'CẢNH BÁO',
                causeBg: '#FFFBEB',
                causeBorder: '#FCD34D',
                causeTitle: '#92400E',
                causeText: '#78350F',
            }
            : {
                badgeBg: '#F0F9FF',
                badgeText: '#0369A1',
                badgeBorder: '#BAE6FD',
                accent: '#0284C7',
                label: 'KIỂM TRA',
                causeBg: '#F0F9FF',
                causeBorder: '#7DD3FC',
                causeTitle: '#075985',
                causeText: '#0C4A6E',
            };
    const rootCauseClean = params.rootCause ? stripAnsi(params.rootCause).trim() : '';
    const rootCauseHtml = rootCauseClean
        ? `
      <div style="margin-bottom:16px;padding:12px 14px;background:${palette.causeBg};border:1px solid ${palette.causeBorder};border-left:4px solid ${palette.accent};border-radius:10px;font-size:13px;color:${palette.causeText};">
        <div style="font-size:10px;font-weight:800;letter-spacing:0.5px;color:${palette.causeTitle};text-transform:uppercase;margin-bottom:4px;">NGUYÊN NHÂN DỰ ĐOÁN</div>
        <div style="line-height:1.55;">${escapeHtml(rootCauseClean)}</div>
      </div>`
        : '';
    const rowsHtml = (params.details || [])
        .map((d, idx, arr) => {
        const borderBottom = idx === arr.length - 1 ? 'none' : '1px solid #F1F5F9';
        return `
      <tr>
        <td style="padding:9px 14px;border-bottom:${borderBottom};color:#64748B;font-size:12px;font-weight:600;width:32%;vertical-align:top;">${escapeHtml(d.label)}</td>
        <td style="padding:9px 14px;border-bottom:${borderBottom};color:#0F172A;font-size:13px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;word-break:break-word;">${escapeHtml(stripAnsi(d.value))}</td>
      </tr>`;
    })
        .join('');
    const detailsHtml = rowsHtml
        ? `
      <table width="100%" cellpadding="0" cellspacing="0" style="background:#FFFFFF;border:1px solid #E2E8F0;border-radius:10px;overflow:hidden;border-collapse:collapse;">
        ${rowsHtml}
      </table>`
        : '';
    const metricsHtml = typeof params.cpuLoad === 'number'
        ? `
      <table width="100%" cellpadding="0" cellspacing="0" style="margin-top:14px;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;border-collapse:collapse;">
        <tr>
          <td width="33.33%" style="padding:10px 12px;text-align:center;border-right:1px solid #E2E8F0;">
            <div style="font-size:10px;font-weight:700;color:#64748B;text-transform:uppercase;letter-spacing:0.4px;">CPU</div>
            <div style="font-size:16px;font-weight:800;color:${getMetricColor(params.cpuLoad)};margin-top:3px;">${Number(params.cpuLoad).toFixed(1)}%</div>
          </td>
          <td width="33.33%" style="padding:10px 12px;text-align:center;border-right:1px solid #E2E8F0;">
            <div style="font-size:10px;font-weight:700;color:#64748B;text-transform:uppercase;letter-spacing:0.4px;">RAM</div>
            <div style="font-size:16px;font-weight:800;color:${getMetricColor(params.ramPercent)};margin-top:3px;">${Number(params.ramPercent ?? 0).toFixed(1)}%</div>
          </td>
          <td width="33.33%" style="padding:10px 12px;text-align:center;">
            <div style="font-size:10px;font-weight:700;color:#64748B;text-transform:uppercase;letter-spacing:0.4px;">Ổ đĩa</div>
            <div style="font-size:16px;font-weight:800;color:${getMetricColor(params.diskPercent)};margin-top:3px;">${Number(params.diskPercent ?? 0).toFixed(1)}%</div>
          </td>
        </tr>
      </table>`
        : '';
    const cleanedLogs = params.recentLogs
        ? cleanContainerLogsForEmail(params.recentLogs.split('\n'))
        : '';
    const logsHtml = cleanedLogs
        ? `
      <div style="margin-top:16px;">
        <div style="font-size:11px;font-weight:700;color:#475569;text-transform:uppercase;letter-spacing:0.4px;margin-bottom:6px;">${escapeHtml(params.logsTitle || 'Log gần nhất')}</div>
        <pre style="margin:0;padding:12px 14px;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;color:#334155;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11.5px;line-height:1.55;white-space:pre-wrap;word-break:break-word;overflow-x:auto;">${escapeHtml(cleanedLogs)}</pre>
      </div>`
        : '';
    const quickTipClean = params.quickTip ? stripAnsi(params.quickTip).trim() : '';
    const tipHtml = quickTipClean
        ? `
      <div style="margin-top:14px;padding:11px 14px;background:#F1F5F9;border:1px solid #E2E8F0;border-radius:10px;">
        <div style="font-size:10px;font-weight:800;color:#475569;text-transform:uppercase;letter-spacing:0.4px;margin-bottom:4px;">GỢI Ý XỬ LÝ NHANH</div>
        <code style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:#0F172A;word-break:break-word;">${escapeHtml(quickTipClean)}</code>
      </div>`
        : '';
    return `<!doctype html>
<html>
<body style="margin:0;padding:20px 12px;background:#F8FAFC;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0F172A;">
  <table width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#FFFFFF;border-radius:14px;overflow:hidden;border:1px solid #E2E8F0;border-top:4px solid ${palette.accent};">
    <tr>
      <td style="background:#FFFFFF;padding:16px 22px;border-bottom:1px solid #F1F5F9;">
        <table width="100%" cellpadding="0" cellspacing="0">
          <tr>
            <td>
              <span style="font-size:17px;font-weight:900;color:#0F172A;letter-spacing:-0.3px;">Smart<span style="color:#F26522;">Mac</span></span>
              <span style="font-size:11px;font-weight:600;color:#64748B;margin-left:8px;">Giám sát hệ thống</span>
            </td>
            <td align="right">
              <span style="display:inline-block;padding:4px 10px;border-radius:999px;background:${palette.badgeBg};color:${palette.badgeText};border:1px solid ${palette.badgeBorder};font-size:11px;font-weight:800;letter-spacing:0.3px;">${palette.label}</span>
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:20px 22px;">
        <div style="font-size:11px;font-weight:800;color:${palette.accent};text-transform:uppercase;letter-spacing:0.5px;">${escapeHtml(params.rule)}</div>
        <h2 style="margin:6px 0 16px 0;font-size:19px;font-weight:800;line-height:1.35;color:#0F172A;">${escapeHtml(params.headline)}</h2>
        ${rootCauseHtml}
        ${detailsHtml}
        ${metricsHtml}
        ${logsHtml}
        ${tipHtml}
      </td>
    </tr>
    <tr>
      <td style="background:#F8FAFC;padding:12px 22px;border-top:1px solid #F1F5F9;font-size:11px;color:#64748B;text-align:center;">
        SmartMac · Cảnh báo tự động · Máy chủ: ${escapeHtml(params.hostname)}
      </td>
    </tr>
  </table>
</body>
</html>`;
}
async function dispatchAlertEmail(cfg, to, subject, body, structured) {
    const activeRelayUrl = (cfg.relayUrl || DEFAULT_ALERT_RELAY_URL || '').trim().replace(/\/$/, '');
    if (cfg.deliveryMode === 'relay') {
        if (!activeRelayUrl) {
            return {
                ok: false,
                message: 'Chưa cấu hình URL SmartMac Alert Relay. Hãy deploy relay-worker/ hoặc chọn gửi qua Gmail cá nhân.',
            };
        }
        try {
            const res = await fetch(`${activeRelayUrl}/api/send-alert`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ to, subject, ...structured }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.ok) {
                return { ok: false, message: data.message || `Lỗi Relay HTTP ${res.status}` };
            }
            return { ok: true, message: data.message || `Đã gửi email cảnh báo tới ${to}` };
        }
        catch (err) {
            return { ok: false, message: `Không kết nối được tới Relay: ${err?.message || err}` };
        }
    }
    const html = buildRichAlertHtml(structured);
    return sendGmailMessage(to, subject, body, html);
}
export async function sendTestAlertEmail(recipientOverride) {
    const cfg = await loadAlertConfig();
    const to = (recipientOverride || '').trim() || (await resolveRecipient(cfg));
    if (!to) {
        return {
            ok: false,
            message: 'Vui lòng nhập email người nhận trước khi gửi thử.',
        };
    }
    const snap = await getSystemSnapshot();
    const mainDisk = snap.disks[0];
    const checkedAtVi = formatVietnamTime();
    const thresholdParts = [
        cfg.alertOnCpu ? `CPU ≥ ${cfg.cpuThreshold}%` : '',
        cfg.alertOnRam ? `RAM ≥ ${cfg.ramThreshold}%` : '',
        cfg.alertOnDisk ? `Ổ đĩa ≥ ${cfg.diskThreshold}%` : '',
    ].filter(Boolean);
    const thresholdSummary = thresholdParts.length > 0 ? thresholdParts.join(' · ') : 'Đang tắt';
    const subject = `[SmartMac] Kiểm tra kênh cảnh báo — ${snap.hostname}`;
    const body = [
        `Kiểm tra kênh cảnh báo SmartMac`,
        `Máy chủ: ${snap.hostname}`,
        `CPU hiện tại: ${snap.cpu.currentLoad}% (${cfg.alertOnCpu ? `Ngưỡng: ${cfg.cpuThreshold}%` : 'Đang tắt cảnh báo'})`,
        `RAM hiện tại: ${snap.memory.usagePercent}% (${cfg.alertOnRam ? `Ngưỡng: ${cfg.ramThreshold}%` : 'Đang tắt cảnh báo'})`,
        `Ổ đĩa hiện tại: ${mainDisk?.usePercent ?? 0}% (${cfg.alertOnDisk ? `Ngưỡng: ${cfg.diskThreshold}%` : 'Đang tắt cảnh báo'})`,
        `Theo dõi Docker: ${cfg.alertOnDockerDown ? 'Bật' : 'Tắt'}`,
        `Báo VM mất kết nối: ${cfg.alertOnVmOffline ? 'Bật' : 'Tắt'}`,
        `Thời điểm: ${checkedAtVi}`,
    ].join('\n');
    const res = await dispatchAlertEmail(cfg, to, subject, body, {
        severity: 'info',
        rule: 'Kiểm tra kênh cảnh báo',
        hostname: snap.hostname,
        headline: 'Kênh cảnh báo SmartMac đang hoạt động',
        details: [
            { label: 'Máy chủ', value: snap.hostname },
            { label: 'Kênh gửi', value: cfg.deliveryMode === 'relay' ? 'SmartMac Relay' : 'Gmail cá nhân' },
            { label: 'Ngưỡng cảnh báo', value: thresholdSummary },
            {
                label: 'Theo dõi Docker',
                value: cfg.alertOnDockerDown
                    ? cfg.watchedContainers.length
                        ? cfg.watchedContainers.join(', ')
                        : 'Tất cả container'
                    : 'Đang tắt',
            },
            { label: 'Báo VM mất kết nối', value: cfg.alertOnVmOffline ? 'Đang bật' : 'Đang tắt' },
            { label: 'Chống spam', value: `${cfg.cooldownMinutes} phút` },
            { label: 'Thời điểm', value: checkedAtVi },
        ],
        cpuLoad: snap.cpu.currentLoad,
        ramPercent: snap.memory.usagePercent,
        diskPercent: mainDisk?.usePercent ?? 0,
        quickTip: 'Mở SmartMac → Cảnh báo Gmail để tùy chỉnh ngưỡng và danh sách container theo dõi.',
    });
    recordAlert({
        rule: 'Kiểm tra kênh cảnh báo',
        severity: 'info',
        message: `Gửi email kiểm tra tới ${to} (${cfg.deliveryMode === 'relay' ? 'Relay' : 'Gmail'})`,
        emailSent: res.ok,
        emailError: res.ok ? undefined : res.message,
    });
    return res;
}
export async function evaluateAlertRules(forceSend = false) {
    const cfg = await loadAlertConfig();
    const checkedAt = new Date().toISOString();
    if (!cfg.enabled && !forceSend) {
        return { checkedAt, triggered: [] };
    }
    const detectedAt = formatVietnamTime();
    const findings = [];
    let hostName = 'Máy chủ cục bộ';
    let latestCpu;
    let latestRam;
    let latestDisk;
    // 1. Hardware thresholds (CPU, RAM, Disk)
    try {
        const snap = await getSystemSnapshot();
        hostName = snap.hostname;
        latestCpu = snap.cpu.currentLoad;
        latestRam = snap.memory.usagePercent;
        latestDisk = snap.disks[0]?.usePercent ?? 0;
        const cpuTriggered = cfg.alertOnCpu && snap.cpu.currentLoad >= cfg.cpuThreshold;
        const ramTriggered = cfg.alertOnRam && snap.memory.usagePercent >= cfg.ramThreshold;
        if (cpuTriggered || ramTriggered) {
            const topProcs = await getTopProcesses(5).catch(() => ({ list: [] }));
            const procSummary = (topProcs.list || [])
                .slice(0, 5)
                .map((p) => `PID ${p.pid} | ${p.name} | CPU ${p.cpu}% | RAM ${p.mem}%`)
                .join('\n');
            const topOne = topProcs.list?.[0];
            if (cpuTriggered) {
                findings.push({
                    key: 'cpu_high',
                    rule: `CPU quá tải (>= ${cfg.cpuThreshold}%)`,
                    severity: 'warning',
                    subject: `[SmartMac] CPU tăng cao (${snap.cpu.currentLoad}%) — ${snap.hostname}`,
                    headline: `CPU trên máy chủ "${snap.hostname}" đang ở mức ${snap.cpu.currentLoad}%`,
                    message: `${snap.hostname}: CPU đạt ${snap.cpu.currentLoad}% (ngưỡng ${cfg.cpuThreshold}%)`,
                    details: [
                        { label: 'Máy chủ', value: snap.hostname },
                        { label: 'Mức CPU', value: `${snap.cpu.currentLoad}% (ngưỡng ${cfg.cpuThreshold}%)` },
                        { label: 'Thời điểm', value: detectedAt },
                    ],
                    rootCause: topOne
                        ? `Tiến trình ngốn CPU nhiều nhất: "${topOne.name}" (PID ${topOne.pid}) đang dùng ${topOne.cpu}% CPU.`
                        : 'Hệ thống đang có nhiều tiến trình sử dụng CPU cao cùng lúc.',
                    recentLogs: procSummary || undefined,
                    logsTitle: 'Top tiến trình đang chạy',
                    quickTip: 'Mở SmartMac → Ứng dụng & Tiến trình để kiểm tra hoặc dừng tiến trình treo.',
                });
            }
            if (ramTriggered) {
                findings.push({
                    key: 'ram_high',
                    rule: `RAM sắp đầy (>= ${cfg.ramThreshold}%)`,
                    severity: 'warning',
                    subject: `[SmartMac] RAM tăng cao (${snap.memory.usagePercent}%) — ${snap.hostname}`,
                    headline: `RAM trên máy chủ "${snap.hostname}" đang dùng ${snap.memory.usagePercent}%`,
                    message: `${snap.hostname}: RAM đạt ${snap.memory.usagePercent}% (ngưỡng ${cfg.ramThreshold}%)`,
                    details: [
                        { label: 'Máy chủ', value: snap.hostname },
                        { label: 'Mức RAM', value: `${snap.memory.usagePercent}% (ngưỡng ${cfg.ramThreshold}%)` },
                        { label: 'Thời điểm', value: detectedAt },
                    ],
                    rootCause: topOne
                        ? `Bộ nhớ sắp hết. Tiến trình chiếm nhiều nhất: "${topOne.name}" (${topOne.mem}% RAM).`
                        : 'Dung lượng RAM đã vượt ngưỡng cảnh báo.',
                    recentLogs: procSummary || undefined,
                    logsTitle: 'Top tiến trình đang chạy',
                    quickTip: 'Kiểm tra tab Docker hoặc Tiến trình trong SmartMac để giải phóng RAM.',
                });
            }
        }
        const mainDisk = snap.disks[0];
        if (cfg.alertOnDisk && mainDisk && mainDisk.usePercent >= cfg.diskThreshold) {
            findings.push({
                key: 'disk_high',
                rule: `Ổ đĩa sắp đầy (>= ${cfg.diskThreshold}%)`,
                severity: 'critical',
                subject: `[SmartMac] Ổ đĩa sắp đầy (${mainDisk.usePercent}%) — ${snap.hostname}`,
                headline: `Ổ đĩa "${mainDisk.mount}" trên "${snap.hostname}" đã dùng ${mainDisk.usePercent}%`,
                message: `${snap.hostname}: Ổ đĩa (${mainDisk.mount}) đã đầy ${mainDisk.usePercent}% (ngưỡng ${cfg.diskThreshold}%)`,
                details: [
                    { label: 'Máy chủ', value: snap.hostname },
                    { label: 'Phân vùng', value: mainDisk.mount },
                    { label: 'Dung lượng đã dùng', value: `${mainDisk.usePercent}% (ngưỡng ${cfg.diskThreshold}%)` },
                    { label: 'Thời điểm', value: detectedAt },
                ],
                rootCause: `Ổ đĩa "${mainDisk.mount}" còn rất ít dung lượng trống (thường do image Docker cũ, log container hoặc cache build tích tụ).`,
                quickTip: 'docker image prune -f',
            });
        }
    }
    catch {
        // ignore
    }
    // 2. Docker Containers Down (with cleaned tail logs + Vietnamese root cause analysis)
    if (cfg.alertOnDockerDown) {
        try {
            const docker = await listLocalDockerContainers();
            if (docker.available) {
                for (const c of docker.containers) {
                    if (c.state !== 'running') {
                        if (cfg.watchedContainers.length > 0 && !cfg.watchedContainers.includes(c.name)) {
                            continue;
                        }
                        const logRes = await getLocalDockerLogs(c.id, { tail: 40, timestamps: false }).catch(() => ({
                            ok: false,
                            lines: [],
                            raw: '',
                        }));
                        const rootCause = diagnoseDockerRootCause(c.status, logRes.lines);
                        const cleanedLogs = cleanContainerLogsForEmail(logRes.lines);
                        const statusVi = formatDockerStatusVi(c.state, c.status);
                        const isRestarting = c.state === 'restarting';
                        const details = [
                            { label: 'Máy chủ', value: hostName },
                            { label: 'Container', value: c.name },
                            { label: 'Trạng thái', value: statusVi },
                        ];
                        if (c.image) {
                            details.push({ label: 'Image', value: c.image });
                        }
                        details.push({ label: 'Thời điểm', value: detectedAt });
                        findings.push({
                            key: `docker_down:${c.name}`,
                            rule: isRestarting ? 'Container Docker khởi động lại' : 'Container Docker đã dừng',
                            severity: 'critical',
                            subject: `[SmartMac] Container "${c.name}" ${isRestarting ? 'đang khởi động lại' : 'đã dừng'} — ${hostName}`,
                            headline: `Container "${c.name}" ${isRestarting ? 'đang khởi động lại liên tục' : 'đã dừng'}`,
                            message: `Container "${c.name}" ${isRestarting ? 'đang khởi động lại' : 'đã dừng'} (${statusVi})`,
                            details,
                            rootCause,
                            recentLogs: cleanedLogs || undefined,
                            logsTitle: 'Log cuối trước khi dừng',
                            quickTip: `docker start ${c.name} && docker logs --tail 50 ${c.name}`,
                        });
                    }
                }
            }
        }
        catch {
            // ignore
        }
    }
    // 3. Multi-VM Cluster Node Offline
    if (cfg.alertOnVmOffline) {
        try {
            const fleet = await pollAllClusterNodes();
            for (const node of fleet) {
                if (!node.online) {
                    const errDetail = node.error || 'Không phản hồi';
                    findings.push({
                        key: `vm_offline:${node.nodeId}`,
                        rule: 'Máy chủ VM mất kết nối',
                        severity: 'critical',
                        subject: `[SmartMac] VM "${node.name}" mất kết nối — ${hostName}`,
                        headline: `Máy chủ VM "${node.name}" đang ngoại tuyến`,
                        message: `Máy chủ VM "${node.name}" mất kết nối (${errDetail})`,
                        details: [
                            { label: 'Máy chủ VM', value: node.name },
                            { label: 'Địa chỉ', value: node.url },
                            { label: 'Tình trạng', value: errDetail },
                            { label: 'Thời điểm', value: detectedAt },
                        ],
                        rootCause: `Không nhận được phản hồi từ agent trên máy chủ "${node.name}". Có thể máy chủ đang tắt, mất mạng hoặc container smartmac-agent đã dừng.`,
                        quickTip: `Kiểm tra SSH tới "${node.name}" và chạy: docker ps -a | grep smartmac-agent`,
                    });
                }
            }
        }
        catch {
            // ignore
        }
    }
    const now = Date.now();
    const cooldownMs = cfg.cooldownMinutes * 60 * 1000;
    const recipient = await resolveRecipient(cfg);
    const triggered = [];
    for (const item of findings) {
        const lastSent = lastTriggeredByKey.get(item.key) || 0;
        if (!forceSend && now - lastSent < cooldownMs)
            continue;
        let emailSent = false;
        let emailError;
        if (recipient) {
            const bodyParts = [
                item.headline,
                item.rootCause ? `Nguyên nhân dự đoán: ${item.rootCause}` : '',
                ...item.details.map((d) => `${d.label}: ${d.value}`),
                item.quickTip ? `Gợi ý xử lý: ${item.quickTip}` : '',
            ].filter(Boolean);
            const body = bodyParts.join('\n');
            const res = await dispatchAlertEmail(cfg, recipient, item.subject, body, {
                severity: item.severity,
                rule: item.rule,
                hostname: hostName,
                headline: item.headline,
                details: item.details,
                cpuLoad: latestCpu,
                ramPercent: latestRam,
                diskPercent: latestDisk,
                rootCause: item.rootCause,
                recentLogs: item.recentLogs,
                logsTitle: item.logsTitle,
                quickTip: item.quickTip,
            });
            emailSent = res.ok;
            if (!res.ok)
                emailError = res.message;
        }
        else {
            emailError = 'Chưa cấu hình email người nhận';
        }
        lastTriggeredByKey.set(item.key, now);
        recordAlert({
            rule: item.rule,
            severity: item.severity,
            message: item.message,
            emailSent,
            emailError,
        });
        triggered.push({
            key: item.key,
            rule: item.rule,
            severity: item.severity,
            message: item.message,
            emailSent,
        });
    }
    return { checkedAt, triggered };
}
export function startAlertMonitorLoop() {
    if (monitorTimer)
        return;
    monitorTimer = setInterval(() => {
        evaluateAlertRules(false).catch(() => { });
    }, 60 * 1000);
}
