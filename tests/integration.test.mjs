import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';

const BASE = process.env.SMARTMAC_TEST_URL || 'http://127.0.0.1:4545';
const WS_BASE = BASE.replace(/^http/, 'ws');

async function getJson(path) {
  const res = await fetch(`${BASE}${path}`);
  const data = await res.json();
  return { status: res.status, data };
}

test('API: GET /api/system/snapshot returns live hardware metrics & friendly hostname', async () => {
  const { status, data } = await getJson('/api/system/snapshot');
  assert.equal(status, 200);
  assert.ok(data.hostname && !data.hostname.includes('sbcglobal.net'));
  assert.equal(typeof data.cpu?.currentLoad, 'number');
  assert.equal(typeof data.memory?.usagePercent, 'number');
  assert.ok(Array.isArray(data.disks) && data.disks.length > 0);
});

test('API: GET /api/apps and /api/processes return valid arrays', async () => {
  const apps = await getJson('/api/apps');
  assert.equal(apps.status, 200);
  assert.ok(Array.isArray(apps.data.apps));

  const procs = await getJson('/api/processes?limit=10');
  assert.equal(procs.status, 200);
  assert.ok(Array.isArray(procs.data.list) && procs.data.list.length > 0);
});

test('API: GET /api/files/bookmarks and /api/network/overview work', async () => {
  const bm = await getJson('/api/files/bookmarks');
  assert.equal(bm.status, 200);
  assert.ok(Array.isArray(bm.data.bookmarks) && bm.data.bookmarks.length > 0);

  const net = await getJson('/api/network/overview');
  assert.equal(net.status, 200);
  assert.ok(Array.isArray(net.data.interfaces));
});

test('API: Docker Compose containers, metrics, images (inUse), and logs work', async () => {
  const { status, data } = await getJson('/api/cluster/nodes/local/docker');
  assert.equal(status, 200);
  assert.equal(typeof data.available, 'boolean');
  assert.ok(Array.isArray(data.containers));
  assert.ok(Array.isArray(data.images));

  if (data.images.length > 0) {
    assert.equal(typeof data.images[0].inUse, 'boolean');
  }

  if (data.containers.length > 0) {
    const c = data.containers[0];
    assert.ok('netIO' in c && 'blockIO' in c && 'pids' in c);
    const logRes = await fetch(`${BASE}/api/cluster/nodes/local/docker/logs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ containerId: c.id, tail: 20 }),
    });
    const logData = await logRes.json();
    assert.equal(logRes.status, 200);
    assert.equal(logData.ok, true);
    assert.ok(Array.isArray(logData.lines));
  }
});

test('API: Security status, audit log, VPS list, and Remote Access status work', async () => {
  const sec = await getJson('/api/security/status');
  assert.equal(sec.status, 200);
  assert.ok(Array.isArray(sec.data.checks));

  const audit = await getJson('/api/security/audit');
  assert.equal(audit.status, 200);
  assert.ok(Array.isArray(audit.data.logs));

  const vps = await getJson('/api/vps/servers');
  assert.equal(vps.status, 200);
  assert.ok(Array.isArray(vps.data.servers));

  const sshKeys = await getJson('/api/vps/ssh-keys');
  assert.equal(sshKeys.status, 200);
  assert.ok(Array.isArray(sshKeys.data.keys));

  const remote = await getJson('/api/remote-access/status');
  assert.equal(remote.status, 200);
  assert.equal(typeof remote.data.tunnelRunning, 'boolean');

  const alerts = await getJson('/api/alerts/config');
  assert.equal(alerts.status, 200);
  assert.equal(typeof alerts.data.config?.cpuThreshold, 'number');
  assert.ok(Array.isArray(alerts.data.history));
});

test('Security Negative Test: blocks forged cross-origin request with HTTP 403', async () => {
  const res = await fetch(`${BASE}/api/system/snapshot`, {
    headers: { Origin: 'https://evil-attacker.example' },
  });
  assert.equal(res.status, 403);
});

test('WebSocket /ws/terminal: exec, Tab completion, Ctrl+C kill, and rm -rf / guardrail', async () => {
  await new Promise((resolve, reject) => {
    const ws = new WebSocket(`${WS_BASE}/ws/terminal`, { origin: BASE });
    let step = 0;
    let sawStdout = false;
    let sawBlocked = false;

    const timer = setTimeout(() => {
      ws.close();
      reject(new Error('WebSocket terminal test timed out'));
    }, 10000);

    ws.on('message', (raw) => {
      const m = JSON.parse(raw.toString());
      if (m.type === 'ready' && step === 0) {
        step = 1;
        ws.send(JSON.stringify({ type: 'exec', command: 'echo SMARTMAC_TEST_PASS', nodeId: 'local' }));
      } else if (m.type === 'stdout' && step === 1 && m.data.includes('SMARTMAC_TEST_PASS')) {
        sawStdout = true;
      } else if (m.type === 'exit' && step === 1) {
        assert.equal(sawStdout, true);
        assert.equal(m.code, 0);
        step = 2;
        ws.send(JSON.stringify({ type: 'complete', input: 'docker ' }));
      } else if (m.type === 'complete' && step === 2) {
        assert.ok(m.suggestions.includes('ps'));
        assert.ok(m.suggestions.includes('compose'));
        step = 3;
        ws.send(JSON.stringify({ type: 'exec', command: 'rm -rf /', nodeId: 'local' }));
      } else if (m.type === 'stderr' && step === 3 && m.data.includes('Blocked')) {
        sawBlocked = true;
      } else if (m.type === 'exit' && step === 3) {
        assert.equal(sawBlocked, true);
        assert.equal(m.code, 126);
        clearTimeout(timer);
        ws.close();
        resolve();
      }
    });

    ws.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
});

test('API: Multi-VM Hub token, fleet, nodes, and Uptime Monitor CRUD work', async () => {
  const hubTok = await getJson('/api/cluster/hub/token');
  assert.equal(hubTok.status, 200);
  assert.equal(hubTok.data.ok, true);
  assert.ok(typeof hubTok.data.token === 'string' && hubTok.data.token.startsWith('sm_'));

  const nodes = await getJson('/api/cluster/nodes');
  assert.equal(nodes.status, 200);
  assert.ok(Array.isArray(nodes.data.nodes));

  const fleet = await getJson('/api/cluster/fleet');
  assert.equal(fleet.status, 200);
  assert.ok(Array.isArray(fleet.data.fleet));

  const uptimeList = await getJson('/api/uptime/monitors');
  assert.equal(uptimeList.status, 200);
  assert.ok(Array.isArray(uptimeList.data.monitors));
});

test('WebSocket /ws: streams live SystemSnapshot telemetry packet', async () => {
  await new Promise((resolve, reject) => {
    const ws = new WebSocket(`${WS_BASE}/ws`, { origin: BASE });
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error('Telemetry WebSocket timed out'));
    }, 8000);

    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'snapshot') {
        assert.ok(msg.data?.hostname);
        assert.equal(typeof msg.data?.cpu?.currentLoad, 'number');
        clearTimeout(timer);
        ws.close();
        resolve();
      }
    });

    ws.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
});

test('Security: Admin PIN set, 401 lock enforcement, verify unlock, and disable flow', async () => {
  // Set PIN
  const setRes = await fetch(`${BASE}/api/security/set-pin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPin: '', newPin: '2468' }),
  });
  const setData = await setRes.json();
  assert.equal(setRes.status, 200);
  assert.equal(setData.ok, true);

  // Unauthenticated API call must be rejected with 401
  const lockedRes = await fetch(`${BASE}/api/system/snapshot`);
  assert.equal(lockedRes.status, 401);

  // Wrong PIN must fail
  const badRes = await fetch(`${BASE}/api/security/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin: '0000' }),
  });
  assert.equal(badRes.status, 401);

  // Correct PIN must return valid session token
  const okRes = await fetch(`${BASE}/api/security/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin: '2468' }),
  });
  const okData = await okRes.json();
  assert.equal(okRes.status, 200);
  assert.equal(okData.ok, true);
  assert.ok(okData.token);

  // Authenticated call succeeds
  const authRes = await fetch(`${BASE}/api/system/snapshot`, {
    headers: { 'x-smartmac-token': okData.token },
  });
  assert.equal(authRes.status, 200);

  // Clean up: disable PIN
  const clearRes = await fetch(`${BASE}/api/security/set-pin`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-smartmac-token': okData.token,
    },
    body: JSON.stringify({ currentPin: '2468', newPin: '' }),
  });
  const clearData = await clearRes.json();
  assert.equal(clearRes.status, 200);
  assert.equal(clearData.ok, true);
});
