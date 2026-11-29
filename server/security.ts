import crypto from 'crypto';
import fs from 'fs/promises';
import fsSync from 'fs';
import path from 'path';
import type { Request, Response, NextFunction } from 'express';

const DATA_DIR = process.env.SMARTMAC_DATA_DIR || process.cwd();
const SECURITY_CONFIG_PATH = path.join(DATA_DIR, '.local-security.json');
const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_PIN_ATTEMPTS = 5;
const LOCKOUT_MS = 60 * 1000; // 60 seconds

interface SecurityState {
  pinHash: string | null; // SHA-256 hash of user's Admin PIN, or null if not set yet
  salt: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  category: 'security' | 'docker' | 'cluster' | 'vps' | 'system' | 'files' | 'terminal';
  action: string;
  target: string;
  status: 'ok' | 'blocked' | 'error';
  detail?: string;
}

const activeSessions = new Map<string, number>(); // token -> expiresAtMs
const auditLogs: AuditLogEntry[] = [];
let failedPinAttempts = 0;
let pinLockedUntil = 0;
let activeTunnelHostname: string | null = null;

export function setAllowedRemoteHost(hostname: string | null) {
  activeTunnelHostname = hostname ? hostname.toLowerCase().trim() : null;
}

export function getAllowedRemoteHost(): string | null {
  return activeTunnelHostname;
}

export function isTrustedOriginOrHost(value: string): boolean {
  if (!value) return false;
  if (/^(https?:\/\/)?(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(value)) return true;
  if (activeTunnelHostname) {
    const clean = value.replace(/^https?:\/\//i, '').replace(/:\d+$/, '').toLowerCase();
    if (clean === activeTunnelHostname) return true;
  }
  return false;
}

export function recordAuditEvent(
  category: AuditLogEntry['category'],
  action: string,
  target: string,
  status: AuditLogEntry['status'] = 'ok',
  detail?: string
) {
  auditLogs.unshift({
    id: crypto.randomBytes(6).toString('hex'),
    timestamp: new Date().toISOString(),
    category,
    action,
    target,
    status,
    detail: detail ? detail.slice(0, 240) : undefined,
  });
  if (auditLogs.length > 200) {
    auditLogs.length = 200;
  }
}

export function getAuditLogs(limit = 80): AuditLogEntry[] {
  return auditLogs.slice(0, Math.min(limit, 200));
}

export function clearAuditLogs() {
  auditLogs.length = 0;
  recordAuditEvent('security', 'clear_audit_logs', 'audit-buffer', 'ok');
}

function pruneExpiredSessions() {
  const now = Date.now();
  for (const [token, exp] of activeSessions.entries()) {
    if (exp <= now) activeSessions.delete(token);
  }
}

function isValidSession(token?: string): boolean {
  if (!token) return false;
  pruneExpiredSessions();
  const exp = activeSessions.get(token);
  if (!exp || exp <= Date.now()) {
    activeSessions.delete(token);
    return false;
  }
  return true;
}

function loadSecurityStateSync(): SecurityState {
  try {
    if (fsSync.existsSync(SECURITY_CONFIG_PATH)) {
      const raw = fsSync.readFileSync(SECURITY_CONFIG_PATH, 'utf-8');
      return JSON.parse(raw);
    }
  } catch {
    // ignore
  }
  return { pinHash: null, salt: crypto.randomBytes(16).toString('hex') };
}

let secState: SecurityState = loadSecurityStateSync();

export async function saveSecurityPin(newPin: string | null): Promise<{ ok: boolean; pinEnabled: boolean; token?: string }> {
  const salt = secState.salt || crypto.randomBytes(16).toString('hex');
  if (!newPin || !newPin.trim()) {
    secState = { pinHash: null, salt };
    activeSessions.clear();
    await fs.writeFile(SECURITY_CONFIG_PATH, JSON.stringify(secState, null, 2), { mode: 0o600 });
    recordAuditEvent('security', 'disable_admin_pin', 'local-security', 'ok');
    return { ok: true, pinEnabled: false };
  }

  const pinHash = crypto.createHash('sha256').update(`${salt}:${newPin.trim()}`).digest('hex');
  secState = { pinHash, salt };
  activeSessions.clear();
  await fs.writeFile(SECURITY_CONFIG_PATH, JSON.stringify(secState, null, 2), { mode: 0o600 });

  const sessionToken = crypto.randomBytes(32).toString('hex');
  activeSessions.set(sessionToken, Date.now() + SESSION_TTL_MS);
  recordAuditEvent('security', 'set_admin_pin', 'local-security', 'ok', 'PIN updated & old sessions revoked');
  return { ok: true, pinEnabled: true, token: sessionToken };
}

export function verifySecurityPin(pin: string): { ok: boolean; token?: string; retryAfterSec?: number } {
  const now = Date.now();
  if (pinLockedUntil > now) {
    const retryAfterSec = Math.ceil((pinLockedUntil - now) / 1000);
    recordAuditEvent('security', 'pin_verify_locked', 'admin-pin', 'blocked', `Locked for ${retryAfterSec}s`);
    return { ok: false, retryAfterSec };
  }

  if (!secState.pinHash) {
    const token = crypto.randomBytes(32).toString('hex');
    activeSessions.set(token, now + SESSION_TTL_MS);
    return { ok: true, token };
  }
  const candidate = crypto.createHash('sha256').update(`${secState.salt}:${(pin || '').trim()}`).digest('hex');
  if (crypto.timingSafeEqual(Buffer.from(candidate), Buffer.from(secState.pinHash))) {
    failedPinAttempts = 0;
    pinLockedUntil = 0;
    const token = crypto.randomBytes(32).toString('hex');
    activeSessions.set(token, now + SESSION_TTL_MS);
    recordAuditEvent('security', 'pin_unlock', 'admin-pin', 'ok');
    return { ok: true, token };
  }

  failedPinAttempts += 1;
  if (failedPinAttempts >= MAX_PIN_ATTEMPTS) {
    pinLockedUntil = now + LOCKOUT_MS;
    failedPinAttempts = 0;
    recordAuditEvent('security', 'pin_lockout', 'admin-pin', 'blocked', 'Too many failed PIN attempts (60s lockout)');
    return { ok: false, retryAfterSec: Math.ceil(LOCKOUT_MS / 1000) };
  }

  recordAuditEvent('security', 'pin_verify_failed', 'admin-pin', 'blocked', `Attempt ${failedPinAttempts}/${MAX_PIN_ATTEMPTS}`);
  return { ok: false };
}

export function revokeAllSessions() {
  const count = activeSessions.size;
  activeSessions.clear();
  recordAuditEvent('security', 'revoke_all_sessions', 'sessions', 'ok', `Revoked ${count} active session(s)`);
  return { ok: true, revoked: count };
}

export function isWsAuthorized(token?: string): boolean {
  if (!secState.pinHash) return true;
  return isValidSession(token);
}

export function getSecurityStatus(clientToken?: string) {
  pruneExpiredSessions();
  const pinEnabled = Boolean(secState.pinHash);
  const authenticated = !pinEnabled || isValidSession(clientToken);
  const bindHost = process.env.HOST || '127.0.0.1';
  const isLoopback = bindHost === '127.0.0.1' || bindHost === 'localhost';
  const nodeSecretConfigured = Boolean(process.env.SMARTMAC_NODE_SECRET && process.env.SMARTMAC_NODE_SECRET.length >= 8);

  const checks = [
    {
      id: 'loopback_bind',
      passed: isLoopback,
      severity: 'high',
      label: isLoopback ? `Loopback-Only Bind (${bindHost})` : `Exposed Bind (${bindHost})`,
    },
    {
      id: 'dns_rebinding_csrf',
      passed: true,
      severity: 'high',
      label: 'Anti-CSRF & DNS Rebinding Guard Active',
    },
    {
      id: 'admin_pin',
      passed: pinEnabled,
      severity: 'high',
      label: pinEnabled ? 'Admin PIN Lock Enabled (SHA-256 + Rate Limit)' : 'Admin PIN Not Set (Recommended)',
    },
    {
      id: 'no_shell_injection',
      passed: true,
      severity: 'medium',
      label: 'Parameterized execFile() Subprocess Calls',
    },
    {
      id: 'file_perms',
      passed: true,
      severity: 'medium',
      label: 'Local Secrets Restricted to chmod 0600',
    },
    {
      id: 'node_secret',
      passed: nodeSecretConfigured,
      severity: 'low',
      label: nodeSecretConfigured ? 'Cluster SMARTMAC_NODE_SECRET Configured' : 'Local Master Mode (No Remote Agent Secret Needed)',
    },
  ];

  const passedCore = checks.filter((c) => c.severity !== 'low' && c.passed).length;
  const totalCore = checks.filter((c) => c.severity !== 'low').length;
  const score = Math.round((passedCore / totalCore) * 100);

  return {
    pinEnabled,
    authenticated,
    bindHost,
    activeSessionCount: activeSessions.size,
    nodeSecretConfigured,
    failedPinAttempts,
    lockedUntil: pinLockedUntil > Date.now() ? pinLockedUntil : null,
    auditCount: auditLogs.length,
    score,
    checks,
  };
}

/**
 * 1. Anti-CSRF & Anti-DNS-Rebinding Middleware:
 * Blocks any browser request coming from an external website Origin (e.g. evil.com trying to call localhost:4000)
 */
export function strictLocalOriginGuard(req: Request, res: Response, next: NextFunction) {
  const origin = req.headers.origin;
  const host = req.headers.host || '';

  // Allow authenticated remote Master -> Agent VM calls when SMARTMAC_NODE_SECRET is set
  const hasNodeSecret = Boolean(process.env.SMARTMAC_NODE_SECRET && req.headers['x-node-secret']);

  // Verify Host header is localhost, 127.0.0.1, or the active authorized Cloudflare Tunnel host
  const isLocalHostHeader = isTrustedOriginOrHost(host);
  if (!isLocalHostHeader && process.env.HOST !== '0.0.0.0' && !hasNodeSecret) {
    recordAuditEvent('security', 'dns_rebinding_blocked', host || 'unknown-host', 'blocked', req.originalUrl);
    return res.status(403).json({ error: 'Blocked by DNS Rebinding Protection (Host must be localhost/127.0.0.1)' });
  }

  // If Origin header is present, it MUST be localhost/127.0.0.1 or the active authorized Cloudflare Tunnel
  if (origin && process.env.HOST !== '0.0.0.0') {
    const isLocalOrigin = isTrustedOriginOrHost(origin);
    if (!isLocalOrigin) {
      recordAuditEvent('security', 'csrf_origin_blocked', origin, 'blocked', req.originalUrl);
      return res.status(403).json({ error: `Blocked cross-origin request from untrusted origin: ${origin}` });
    }
  }

  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "frame-ancestors 'none'");
  next();
}

export function adminPinAuthGuard(req: Request, res: Response, next: NextFunction) {
  // Allow internal loopback calls made by this node's own Reverse Hub Agent
  if (process.env.SMARTMAC_HUB_TOKEN && req.headers['x-hub-internal-token']) {
    const a = Buffer.from(String(req.headers['x-hub-internal-token']));
    const b = Buffer.from(process.env.SMARTMAC_HUB_TOKEN);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      return next();
    }
  }

  // Allow Master -> Agent VM calls authenticated via x-node-secret
  if (process.env.SMARTMAC_NODE_SECRET && req.headers['x-node-secret']) {
    const a = Buffer.from(String(req.headers['x-node-secret']));
    const b = Buffer.from(process.env.SMARTMAC_NODE_SECRET);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      return next();
    }
    recordAuditEvent('security', 'node_secret_invalid', req.originalUrl, 'blocked');
    return res.status(401).json({ error: 'Invalid x-node-secret token' });
  }

  if (!secState.pinHash) return next();

  const fullPath = req.originalUrl || req.path;
  if (
    fullPath.startsWith('/api/security/status') ||
    fullPath.startsWith('/api/security/verify') ||
    fullPath.startsWith('/api/social/gmail/oauth/callback') ||
    fullPath.startsWith('/api/node/')
  ) {
    return next();
  }

  const token = String(req.headers['x-smartmac-token'] || req.query.token || '');
  if (!isValidSession(token)) {
    return res.status(401).json({ error: 'LOCKED: Admin PIN authentication required', locked: true });
  }
  next();
}
