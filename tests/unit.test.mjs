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
