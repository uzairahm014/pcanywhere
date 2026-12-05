import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function unusedPort() {
  const server = createServer();
  await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', resolve).once('error', reject));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

test('Windows host health, authorization, drive file operations and safe deletion', async (t) => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'pc-anywhere-host-test-'));
  const port = await unusedPort();
  const token = randomBytes(32).toString('hex');
  await mkdir(path.join(temporary, 'data'), { recursive: true });
  await writeFile(path.join(temporary, 'data', 'devices.json'), JSON.stringify([{
    id: randomUUID(), name: 'Test phone', createdAt: new Date().toISOString(), lastSeen: new Date().toISOString(),
    tokenHash: createHash('sha256').update(token).digest('hex'),
  }]));
  const child = spawn(process.execPath, [path.join(root, 'host', 'agent.cjs')], {
    cwd: root,
    env: { ...process.env, PCAW_PORT: String(port), PCAW_DATA_DIR: path.join(temporary, 'data'), PCAW_WEB_DIR: path.join(root, 'dist') },
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let processLog = '';
  child.stdout.on('data', (data) => { processLog += data.toString(); });
  child.stderr.on('data', (data) => { processLog += data.toString(); });
  t.after(async () => { child.kill(); await rm(temporary, { recursive: true, force: true }); });

  const origin = `http://127.0.0.1:${port}`;
  let ready = false;
  for (let attempt = 0; attempt < 80; attempt++) {
    try { const response = await fetch(`${origin}/health`); if (response.ok) { ready = true; break; } }
    catch { /* Wait briefly for the local listener to open. */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.equal(ready, true, `host agent did not start: ${processLog}`);

  const health = await fetch(`${origin}/health`).then((response) => response.json());
  assert.equal(health.ok, true);
  assert.equal(typeof health.version, 'string');
  const unauthorised = await fetch(`${origin}/api/v1/status`);
  assert.equal(unauthorised.status, 401);

  const auth = { Authorization: `Bearer ${token}` };
  const statusResponse = await fetch(`${origin}/api/v1/status`, { headers: auth });
  assert.equal(statusResponse.status, 200);
  const hostStatus = await statusResponse.json();
  assert.ok(hostStatus.pcName.length > 0);
  assert.equal(typeof hostStatus.virtualGamepad.available, 'boolean');
  assert.equal(typeof hostStatus.virtualGamepad.backend, 'string');
  if (!hostStatus.virtualGamepad.available) assert.ok(hostStatus.virtualGamepad.backend.length > 0, 'unavailable gamepad status should explain what is missing or unconfirmed');

  const sampleDir = path.join(temporary, 'files');
  await mkdir(sampleDir);
  const createResponse = await fetch(`${origin}/api/v1/files/folder`, {
    method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: path.join(sampleDir, 'new-folder') }),
  });
  assert.equal(createResponse.status, 201);
  const destination = path.join(sampleDir, 'new-folder');

  const upload = await fetch(`${origin}/api/v1/files/upload?path=${encodeURIComponent(destination)}`, {
    method: 'PUT', headers: { ...auth, 'X-File-Name': encodeURIComponent('hello world.txt') }, body: 'hello from the iPhone',
  });
  assert.equal(upload.status, 201);
  const uploaded = await upload.json();
  assert.equal(uploaded.name, 'hello world.txt');

  const browse = await fetch(`${origin}/api/v1/files?path=${encodeURIComponent(destination)}`, { headers: auth });
  assert.equal(browse.status, 200);
  const listing = await browse.json();
  assert.deepEqual(listing.entries.map((entry) => entry.name), ['hello world.txt']);

  const download = await fetch(`${origin}/api/v1/files/download?path=${encodeURIComponent(uploaded.path)}`, { headers: auth });
  assert.equal(await download.text(), 'hello from the iPhone');

  const rejectedDelete = await fetch(`${origin}/api/v1/files/delete`, {
    method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ path: uploaded.path }),
  });
  assert.equal(rejectedDelete.status, 400);

  const deleted = await fetch(`${origin}/api/v1/files/delete`, {
    method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ path: uploaded.path, confirmed: true }),
  });
  assert.equal(deleted.status, 200);
  await assert.rejects(readFile(uploaded.path));
});
