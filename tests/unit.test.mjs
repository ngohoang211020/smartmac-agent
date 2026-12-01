import test from 'node:test';
import assert from 'node:assert/strict';

// Test compiled server modules directly
import {
  isTrustedOriginOrHost,
  setAllowedRemoteHost,
  getAllowedRemoteHost,
  recordAuditEvent,
  getAuditLogs,
  clearAuditLogs,
  getSecurityStatus,
} from '../dist-server/security.js';
import {
  stripAnsi,
  cleanContainerLogsForEmail,
  formatDockerStatusVi,
  formatVietnamTime,
  diagnoseDockerRootCause,
  buildRichAlertHtml,
  normalizeAlertConfig,
} from '../dist-server/services/alerts.js';
import { shouldCompressContentType, TtlCache } from '../dist-server/perf.js';

test('Security: allows localhost and 127.0.0.1 origins/hosts', () => {
  assert.equal(isTrustedOriginOrHost('http://127.0.0.1:4545'), true);
  assert.equal(isTrustedOriginOrHost('http://localhost:4000'), true);
  assert.equal(isTrustedOriginOrHost('127.0.0.1:4545'), true);
  assert.equal(isTrustedOriginOrHost('localhost:5173'), true);
});

test('Security: blocks untrusted external origins/hosts', () => {
  setAllowedRemoteHost(null);
  assert.equal(isTrustedOriginOrHost('https://evil.com'), false);
  assert.equal(isTrustedOriginOrHost('evil.com'), false);
  assert.equal(isTrustedOriginOrHost('http://192.168.1.50:4545'), false);
});

test('Security: dynamically allows & revokes Cloudflare Tunnel host', () => {
  const tunnelHost = 'smartmac-demo-123.trycloudflare.com';
  setAllowedRemoteHost(tunnelHost);
  assert.equal(getAllowedRemoteHost(), tunnelHost);
  assert.equal(isTrustedOriginOrHost(`https://${tunnelHost}`), true);
  assert.equal(isTrustedOriginOrHost(tunnelHost), true);
  assert.equal(isTrustedOriginOrHost('https://other-host.trycloudflare.com'), false);

  setAllowedRemoteHost(null);
  assert.equal(getAllowedRemoteHost(), null);
  assert.equal(isTrustedOriginOrHost(`https://${tunnelHost}`), false);
});

test('Security: audit log records, retrieves, and clears events', () => {
  clearAuditLogs();
  recordAuditEvent('docker', 'restart', 'hrm_postgres_develop', 'ok', 'unit-test');
  recordAuditEvent('terminal', 'exec_blocked', 'local', 'blocked', 'rm -rf /');

  const logs = getAuditLogs(10);
  assert.ok(logs.length >= 2);
  assert.equal(logs[0].category, 'terminal');
  assert.equal(logs[0].status, 'blocked');
  assert.equal(logs[1].category, 'docker');
  assert.equal(logs[1].action, 'restart');
});

test('Security: status returns 6 posture checks and valid score', () => {
  const status = getSecurityStatus();
  assert.equal(typeof status.score, 'number');
  assert.ok(status.score >= 0 && status.score <= 100);
  assert.ok(Array.isArray(status.checks));
  assert.equal(status.checks.length, 6);
  assert.equal(status.bindHost, '127.0.0.1');
});

test('Alerts: stripAnsi removes real ESC codes and orphan Logback SGR codes while keeping log metadata', () => {
  const realEscLine =
    '\x1b[36m12:08:17.576\x1b[0;39m \x1b[1;30m[default-eventLoopGroup-2-1]\x1b[0;39m \x1b[31mWARN\x1b[0;39m \x1b[35mc.d.h.m.h.EndpointLoggingFilter\x1b[0;39m - [ENDPOINT] GET /wp-login.php -> 401 | duration=9ms';
  const orphanLine =
    '[36m12:08:17.576 [0;39m [1;30m[default-eventLoopGroup-2-1] [0;39m [31mWARN [0;39m [35mc.d.h.m.h.EndpointLoggingFilter [0;39m - [ENDPOINT] GET /wp-login.php -> 401 | duration=9ms';

  for (const line of [realEscLine, orphanLine]) {
    const cleaned = stripAnsi(line).replace(/[ \t]{2,}/g, ' ').trim();
    assert.equal(cleaned.includes('[36m'), false);
    assert.equal(cleaned.includes('[0;39m'), false);
    assert.equal(cleaned.includes('[1;30m'), false);
    assert.equal(cleaned.includes('[31m'), false);
    assert.equal(cleaned.includes('[35m'), false);
    assert.ok(cleaned.includes('[default-eventLoopGroup-2-1]'));
    assert.ok(cleaned.includes('[ENDPOINT] GET /wp-login.php -> 401'));
    assert.ok(cleaned.includes('duration=9ms'));
  }
});

test('Alerts: cleanContainerLogsForEmail dedupes, preserves earlier errors, and never slices mid-line', () => {
  assert.equal(cleanContainerLogsForEmail([]), '');
  assert.equal(cleanContainerLogsForEmail(['   ', '\x1b[0m']), '');

  const repeated = cleanContainerLogsForEmail([
    '[31mWARN[0;39m [ENDPOINT] GET /wp-login.php -> 401',
    '[31mWARN[0;39m [ENDPOINT] GET /wp-login.php -> 401',
    '[31mWARN[0;39m [ENDPOINT] GET /wp-login.php -> 401',
  ]);
  assert.equal(repeated, 'WARN [ENDPOINT] GET /wp-login.php -> 401 (×3)');

  const noisyLines = [
    '2026-12-01 ERROR Fatal OutOfMemoryError: Java heap space',
    ...Array.from({ length: 12 }, (_, i) => `12:08:${String(10 + i).padStart(2, '0')} WARN GET /probe-${i} -> 401`),
  ];
  const prioritized = cleanContainerLogsForEmail(noisyLines, 6, 160, 1400);
  assert.ok(prioritized.includes('OutOfMemoryError: Java heap space'));
  assert.ok(prioritized.includes('···'));
  assert.ok(prioritized.includes('/probe-11'));

  const longLines = [
    'FIRST_LINE_' + 'A'.repeat(110),
    'SECOND_LINE_' + 'B'.repeat(110),
    'THIRD_LINE_' + 'C'.repeat(110),
  ];
  const budgetBounded = cleanContainerLogsForEmail(longLines, 8, 160, 260);
  assert.equal(budgetBounded.includes('FIRST_LINE_'), false);
  assert.ok(budgetBounded.startsWith('SECOND_LINE_'));
  assert.ok(budgetBounded.length <= 260);
});

test('Alerts: formatDockerStatusVi formats Docker states and relative times cleanly in Vietnamese', () => {
  assert.equal(
    formatDockerStatusVi('exited', 'Exited (137) 21 seconds ago'),
    'Đã dừng · Mã 137 (21 giây trước)'
  );
  assert.equal(
    formatDockerStatusVi('exited', 'Exited (0) About a minute ago'),
    'Đã dừng bình thường · Mã 0 (khoảng 1 phút trước)'
  );
  assert.equal(
    formatDockerStatusVi('restarting', 'Restarting (1) 5 seconds ago'),
    'Đang khởi động lại · Mã 1 (5 giây trước)'
  );
  assert.equal(formatDockerStatusVi('dead', 'Dead'), 'Bị lỗi (Dead)');
});

test('Alerts: formatVietnamTime formats UTC timestamp in GMT+7 as HH:mm:ss · DD/MM/YYYY (GMT+7)', () => {
  const prevTz = process.env.SMARTMAC_TIMEZONE;
  delete process.env.SMARTMAC_TIMEZONE;
  try {
    const formatted = formatVietnamTime(new Date('2026-12-01T12:17:39Z'));
    assert.equal(formatted, '19:17:39 · 01/12/2026 (GMT+7)');
  } finally {
    if (prevTz !== undefined) process.env.SMARTMAC_TIMEZONE = prevTz;
  }
});

test('Alerts: diagnoseDockerRootCause returns Vietnamese explanations and strips ANSI from log snippets', () => {
  assert.ok(diagnoseDockerRootCause('Exited (137) 21 seconds ago', []).includes('Mã 137 / OOM'));
  assert.ok(diagnoseDockerRootCause('Exited (143) 3 seconds ago', []).includes('Mã 143'));
  assert.ok(diagnoseDockerRootCause('Exited (0) 2 minutes ago', []).includes('Mã 0'));
  assert.ok(
    diagnoseDockerRootCause('Exited (1) 5 seconds ago', ['Error: listen EADDRINUSE: address already in use :::8080']).includes(
      'Xung đột cổng'
    )
  );
  assert.ok(
    diagnoseDockerRootCause('Exited (1) 5 seconds ago', ['connect ECONNREFUSED 127.0.0.1:5432']).includes(
      'Không kết nối được tới dịch vụ phụ thuộc'
    )
  );
  const appErr = diagnoseDockerRootCause('Exited (1) 5 seconds ago', [
    '\x1b[31mERROR\x1b[0;39m [36mDatabaseMigrationException[0;39m: column missing',
  ]);
  assert.ok(appErr.includes('Phát hiện lỗi ứng dụng trong log:'));
  assert.equal(appErr.includes('[36m'), false);
  assert.equal(appErr.includes('[0;39m'), false);
  assert.equal(appErr.includes('\x1b'), false);
});

test('Alerts: buildRichAlertHtml renders minimal Vietnamese layout, strips ANSI, hides empty logs, and escapes XSS', () => {
  const htmlWithLogs = buildRichAlertHtml({
    severity: 'critical',
    rule: 'Container Docker đã dừng',
    hostname: 'HRM-GCP-VM-SERVER',
    headline: 'Container "hrm_backend_develop" đã dừng',
    rootCause: 'Bị tắt đột ngột do hết RAM (Mã 137 / OOM).',
    details: [
      { label: 'Máy chủ', value: 'HRM-GCP-VM-SERVER' },
      { label: 'Container', value: 'hrm_backend_develop' },
      { label: 'Trạng thái', value: 'Đã dừng · Mã 137 (21 giây trước)' },
    ],
    cpuLoad: 12.4,
    ramPercent: 32.2,
    diskPercent: 36.9,
    recentLogs: '[36m12:08:17[0;39m [31mWARN[0;39m <script>alert(1)</script>',
    logsTitle: 'Log cuối trước khi dừng',
    quickTip: 'docker start hrm_backend_develop && docker logs --tail 50 hrm_backend_develop',
  });

  assert.ok(htmlWithLogs.includes('KHẨN CẤP'));
  assert.ok(htmlWithLogs.includes('NGUYÊN NHÂN DỰ ĐOÁN'));
  assert.ok(htmlWithLogs.includes('Log cuối trước khi dừng'));
  assert.ok(htmlWithLogs.includes('GỢI Ý XỬ LÝ NHANH'));
  assert.equal(htmlWithLogs.includes('CRITICAL ALERT'), false);
  assert.equal(htmlWithLogs.includes('PROBABLE ROOT CAUSE'), false);
  assert.equal(htmlWithLogs.includes('RECENT LOGS'), false);
  assert.equal(htmlWithLogs.includes('RECOMMENDED QUICK ACTION'), false);

  // Root cause appears before details table and CPU/RAM/Disk bar
  assert.ok(htmlWithLogs.indexOf('NGUYÊN NHÂN DỰ ĐOÁN') < htmlWithLogs.indexOf('HRM-GCP-VM-SERVER'));
  assert.ok(htmlWithLogs.indexOf('NGUYÊN NHÂN DỰ ĐOÁN') < htmlWithLogs.indexOf('12.4%'));

  // ANSI stripped and XSS escaped
  assert.equal(htmlWithLogs.includes('[36m'), false);
  assert.equal(htmlWithLogs.includes('[0;39m'), false);
  assert.equal(htmlWithLogs.includes('<script>'), false);
  assert.ok(htmlWithLogs.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));

  // Empty logs should hide the log section completely
  const htmlWithoutLogs = buildRichAlertHtml({
    severity: 'info',
    rule: 'Kiểm tra kênh cảnh báo',
    hostname: 'HRM-GCP-VM-SERVER',
    headline: 'Kênh cảnh báo SmartMac đang hoạt động',
    details: [{ label: 'Máy chủ', value: 'HRM-GCP-VM-SERVER' }],
    recentLogs: '   \x1b[0m  ',
    logsTitle: 'Log cuối trước khi dừng',
  });
  assert.ok(htmlWithoutLogs.includes('KIỂM TRA'));
  assert.equal(htmlWithoutLogs.includes('Log cuối trước khi dừng'), false);
  assert.equal(htmlWithoutLogs.includes('<pre'), false);
});

test('Alerts: normalizeAlertConfig defaults legacy configs to true, preserves false, and clamps thresholds', () => {
  // Legacy config missing alertOnCpu, alertOnRam, alertOnDisk
  const legacy = normalizeAlertConfig({
    enabled: true,
    cooldownMinutes: 10,
    cpuThreshold: 90,
    ramThreshold: 90,
    diskThreshold: 90,
    alertOnDockerDown: true,
    watchedContainers: [],
    alertOnVmOffline: true,
  });
  assert.equal(legacy.enabled, true);
  assert.equal(legacy.alertOnCpu, true);
  assert.equal(legacy.alertOnRam, true);
  assert.equal(legacy.alertOnDisk, true);
  assert.equal(legacy.alertOnDockerDown, true);
  assert.equal(legacy.alertOnVmOffline, true);

  // Explicit false must be preserved even when base defaults are true
  const disabled = normalizeAlertConfig(
    {
      alertOnCpu: false,
      alertOnRam: false,
      alertOnDisk: false,
      alertOnDockerDown: false,
      alertOnVmOffline: false,
    },
    legacy
  );
  assert.equal(disabled.alertOnCpu, false);
  assert.equal(disabled.alertOnRam, false);
  assert.equal(disabled.alertOnDisk, false);
  assert.equal(disabled.alertOnDockerDown, false);
  assert.equal(disabled.alertOnVmOffline, false);

  // Out-of-range thresholds and cooldown must be clamped
  const clamped = normalizeAlertConfig({
    cpuThreshold: 3,
    ramThreshold: 150,
    diskThreshold: 5,
    cooldownMinutes: 9999,
    watchedContainers: ['  hrm_backend ', '', ' postgres '],
  });
  assert.equal(clamped.cpuThreshold, 10);
  assert.equal(clamped.ramThreshold, 100);
  assert.equal(clamped.diskThreshold, 10);
  assert.equal(clamped.cooldownMinutes, 1440);
  assert.deepEqual(clamped.watchedContainers, ['hrm_backend', 'postgres']);
});

test('Perf: shouldCompressContentType filters text/json vs binary media accurately', () => {
  assert.equal(shouldCompressContentType('application/json; charset=utf-8'), true);
  assert.equal(shouldCompressContentType('text/html; charset=utf-8'), true);
  assert.equal(shouldCompressContentType('text/css'), true);
  assert.equal(shouldCompressContentType('application/javascript'), true);
  assert.equal(shouldCompressContentType('image/svg+xml'), true);

  assert.equal(shouldCompressContentType('image/png'), false);
  assert.equal(shouldCompressContentType('video/webm'), false);
  assert.equal(shouldCompressContentType('application/octet-stream'), false);
  assert.equal(shouldCompressContentType(''), false);
});

test('Perf: TtlCache deduplicates concurrent calls, respects TTL/forceRefresh, and evicts oldest', async () => {
  const cache = new TtlCache(50, 2);
  let calls = 0;
  const loader = async (v) => {
    calls += 1;
    await new Promise((r) => setTimeout(r, 15));
    return `${v}-${calls}`;
  };

  // Concurrent calls share the same in-flight promise
  const [a, b] = await Promise.all([
    cache.getOrLoad('k1', () => loader('first')),
    cache.getOrLoad('k1', () => loader('first')),
  ]);
  assert.equal(calls, 1);
  assert.equal(a, 'first-1');
  assert.equal(b, 'first-1');

  // Subsequent hit inside TTL returns cached value
  const c = await cache.getOrLoad('k1', () => loader('second'));
  assert.equal(calls, 1);
  assert.equal(c, 'first-1');

  // forceRefresh bypasses cache
  const forced = await cache.getOrLoad('k1', () => loader('forced'), { forceRefresh: true });
  assert.equal(calls, 2);
  assert.equal(forced, 'forced-2');

  // Eviction when exceeding maxEntries=2
  await cache.getOrLoad('k2', async () => 'v2');
  await cache.getOrLoad('k3', async () => 'v3');
  assert.equal(cache.getIfFresh('k1'), undefined);
  assert.equal(cache.getIfFresh('k2'), 'v2');
  assert.equal(cache.getIfFresh('k3'), 'v3');

  // TTL expiry
  await new Promise((r) => setTimeout(r, 65));
  assert.equal(cache.getIfFresh('k2'), undefined);

  cache.invalidate();
  assert.equal(cache.getIfFresh('k3'), undefined);
});
