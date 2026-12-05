/* PC Anywhere Windows user-session host. Local HTTP only; expose through Tailscale Serve. */
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawn, execFileSync } = require('node:child_process');

const APP_VERSION = process.env.PCAW_VERSION || '__PCAW_VERSION__';
const PORT = Number(process.env.PCAW_PORT || 47831);
const HOST = '127.0.0.1';
const DATA_DIR = process.env.PCAW_DATA_DIR || path.join(process.env.LOCALAPPDATA || os.homedir(), 'PCAnywhere', 'data');
const WEB_DIR = process.env.PCAW_WEB_DIR || path.resolve(path.dirname(process.execPath), 'web');
const DB_FILE = path.join(DATA_DIR, 'devices.json');
const AUDIT_FILE = path.join(DATA_DIR, 'audit.jsonl');
const devices = new Map();
const pendingPairings = new Map();
const jobs = new Map();
const pairRateLimit = new Map();
const MAX_BODY = 1024 * 1024;
const MAX_OUTPUT = 1024 * 1024;

function log(action, detail = {}) {
  const record = { at: new Date().toISOString(), action, ...detail };
  try { fs.appendFileSync(AUDIT_FILE, `${JSON.stringify(record)}\n`, { encoding: 'utf8' }); } catch {}
}
function hashToken(value) { return crypto.createHash('sha256').update(value).digest('hex'); }
function safeName(value) { return String(value || 'device').replace(/[\x00-\x1f<>:"/\\|?*]/g, '').trim().slice(0, 60) || 'device'; }
function powershell(command, options = {}) {
  return spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'RemoteSigned', '-Command', command], { windowsHide: true, ...options });
}
function psLiteral(value) { return `'${String(value).replace(/'/g, "''")}'`; }
function psEncoded(command) { return Buffer.from(command, 'utf16le').toString('base64'); }
function jsonReply(res, status, value, extra = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra });
  res.end(JSON.stringify(value));
}
function getClientIp(req) { return req.socket.remoteAddress || 'unknown'; }
function cors(req, res) {
  const origin = req.headers.origin;
  res.setHeader('Access-Control-Allow-Origin', origin && /^https:\/\//i.test(origin) ? origin : '*');
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization,Content-Type,X-File-Name');
  res.setHeader('Access-Control-Max-Age', '600');
}
function readBody(req, max = MAX_BODY) {
  return new Promise((resolve, reject) => {
    let size = 0, data = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => { size += Buffer.byteLength(chunk); if (size > max) { reject(Object.assign(new Error('Request is too large.'), { status: 413 })); req.destroy(); } else data += chunk; });
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch { reject(Object.assign(new Error('Request body must be valid JSON.'), { status: 400 })); } });
    req.on('error', reject);
  });
}
async function readJsonFile(file, fallback) {
  try { return JSON.parse(await fsp.readFile(file, 'utf8')); } catch { return fallback; }
}
async function persistDevices() {
  await fsp.mkdir(DATA_DIR, { recursive: true });
  const data = [...devices.entries()].map(([id, item]) => ({ id, ...item }));
  const temp = `${DB_FILE}.${process.pid}.tmp`;
  await fsp.writeFile(temp, JSON.stringify(data, null, 2), { mode: 0o600 });
  await fsp.rename(temp, DB_FILE);
}
async function init() {
  await fsp.mkdir(DATA_DIR, { recursive: true });
  const stored = await readJsonFile(DB_FILE, []);
  for (const { id, ...item } of stored) if (id && /^[a-f0-9]{64}$/i.test(item.tokenHash || '')) devices.set(id, item);
}
function isLoopback(address = '') { return address === '::1' || address === '127.0.0.1' || address.startsWith('::ffff:127.'); }
function authorize(req, res) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token || token.length < 40) { jsonReply(res, 401, { error: 'Pair this device first.' }); return null; }
  const digest = hashToken(token);
  const found = [...devices.entries()].find(([, item]) => crypto.timingSafeEqual(Buffer.from(item.tokenHash, 'hex'), Buffer.from(digest, 'hex')));
  if (!found) { jsonReply(res, 401, { error: 'This device is not authorised. Pair it again from the PC.' }); return null; }
  const [id, record] = found;
  if (Date.now() - Date.parse(record.lastSeen || record.createdAt) > 30 * 24 * 60 * 60 * 1000) {
    devices.delete(id); persistDevices().catch(() => {}); jsonReply(res, 401, { error: 'Device access expired. Pair it again from the PC.' }); return null;
  }
  record.lastSeen = new Date().toISOString();
  return { id, ...record };
}
function requireAuth(req, res) { return authorize(req, res); }
function getDriveRoot(input) {
  if (typeof input !== 'string' || !input.trim()) throw Object.assign(new Error('Choose a drive or folder.'), { status: 400 });
  const value = input.trim();
  if (/^\\\\/.test(value) || !/^[a-zA-Z]:[\\/]/.test(value)) throw Object.assign(new Error('Only local Windows drive paths are available.'), { status: 400 });
  const root = `${value[0].toUpperCase()}:\\`;
  const full = path.win32.resolve(value);
  if (full.toLowerCase() !== root.toLowerCase() && !full.toLowerCase().startsWith(root.toLowerCase())) throw Object.assign(new Error('Path is outside the selected drive.'), { status: 403 });
  return { full, root };
}
async function assertSafePath(input, { mustExist = false, allowMissingLeaf = false } = {}) {
  const { full, root } = getDriveRoot(input);
  let target = full;
  try { target = await fsp.realpath(full); }
  catch (error) {
    if (mustExist || !allowMissingLeaf) throw error;
    const parent = await fsp.realpath(path.dirname(full));
    target = path.join(parent, path.basename(full));
  }
  const normalized = path.win32.resolve(target);
  if (!normalized.toLowerCase().startsWith(root.toLowerCase())) throw Object.assign(new Error('Path resolves outside the selected drive.'), { status: 403 });
  return full;
}
async function drives() {
  const script = "$ErrorActionPreference='SilentlyContinue'; Get-CimInstance Win32_LogicalDisk -Filter \"DriveType=3\" | Select-Object DeviceID,VolumeName,Size,FreeSpace | ConvertTo-Json -Compress";
  try {
    const out = execFileSync('powershell.exe', ['-NoLogo','-NoProfile','-NonInteractive','-Command',script], { encoding:'utf8', windowsHide:true, timeout:8000 });
    const parsed = JSON.parse(out || '[]');
    return (Array.isArray(parsed) ? parsed : [parsed]).filter(Boolean).map((d) => ({ path: `${d.DeviceID}\\`, label: d.VolumeName || d.DeviceID, total: Number(d.Size || 0), free: Number(d.FreeSpace || 0), used: Math.max(0, Number(d.Size || 0) - Number(d.FreeSpace || 0)) }));
  } catch {
    const list = [];
    for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') { const root = `${letter}:\\`; try { await fsp.access(root); list.push({ path: root, label: root }); } catch {} }
    return list;
  }
}
async function gpuInfo() {
  try {
    const text = execFileSync('nvidia-smi.exe', ['--query-gpu=name,memory.total','--format=csv,noheader'], { encoding:'utf8', windowsHide:true, timeout:5000 }).trim().split(/\r?\n/)[0];
    const [gpu, memory] = text.split(',').map((part) => part.trim());
    return { gpu, gpuMemory: memory || '' };
  } catch { return { gpu: 'Hardware encoder not detected', gpuMemory: 'Sunshine uses the available host encoder' }; }
}
function virtualGamepadInfo() {
  const script = "$ErrorActionPreference='SilentlyContinue'; $vigem=Get-CimInstance Win32_SystemDriver -Filter \"Name='ViGEmBus'\" | Where-Object State -eq 'Running'; $broker=Get-Service | Where-Object { $_.Status -eq 'Running' -and ($_.Name -match 'VirtualHID|libvirtualhid' -or $_.DisplayName -match 'Virtual HID') } | Select-Object -First 1; $logPaths=@((Join-Path $env:LOCALAPPDATA 'PCAnywhere\\logs\\stream-host.log'),(Join-Path $env:LOCALAPPDATA 'PCAnywhere\\logs\\stream-host-error.log')); $sunshine=Get-CimInstance Win32_Process -Filter \"Name='sunshine.exe'\"; foreach($p in $sunshine){ if($p.ExecutablePath){ $logPaths += Join-Path (Split-Path $p.ExecutablePath -Parent) 'config\\sunshine.log' } }; $logText=($logPaths | Select-Object -Unique | Where-Object { Test-Path -LiteralPath $_ } | ForEach-Object { Get-Content -LiteralPath $_ -Tail 500 }) -join \"`n\"; [pscustomobject]@{ viGEmBus=[bool]$vigem; virtualHidBroker=[bool]$broker; noGamepad=($logText -match 'No gamepad input is available'); unlicensedVirtualHid=($logText -match 'Virtual HID Driver license is not valid'); licensedVirtualHid=($logText -match 'Virtual HID Driver license (is valid|validated)') } | ConvertTo-Json -Compress";
  try {
    const raw = execFileSync('powershell.exe', ['-NoLogo','-NoProfile','-NonInteractive','-Command',script], { encoding:'utf8', windowsHide:true, timeout:5000 });
    const found = JSON.parse(raw || '{}');
    if (found.licensedVirtualHid) return { available: true, backend: 'Sunshine reports a licensed Virtual HID driver; its all-drivers setting prefers it and keeps ViGEmBus as a limited fallback.' };
    if (found.viGEmBus) return { available: true, backend: 'ViGEmBus is active as the limited Xbox 360/DualShock 4 fallback.' };
    if (found.noGamepad) return { available: false, backend: 'Sunshine reports that no usable gamepad input driver is available.' };
    if (found.unlicensedVirtualHid) {
      return { available: false, backend: 'Virtual HID Broker is running, but Sunshine reports its license is not valid and no ViGEmBus fallback is available.' };
    }
    if (found.virtualHidBroker) return { available: false, backend: 'Virtual HID Broker is present, but Sunshine has not confirmed its license in the current log.' };
    return { available: false, backend: 'No supported virtual gamepad driver was confirmed on the PC.' };
  } catch { return { available: false, backend: 'Windows did not return gamepad driver status in time; support remains unconfirmed.' }; }
}
async function addJob(kind, child, owner) {
  const id = crypto.randomUUID();
  const job = { id, kind, owner, startedAt: new Date().toISOString(), running: true, output: '', child };
  jobs.set(id, job);
  const append = (chunk) => { job.output = (job.output + chunk.toString()).slice(-MAX_OUTPUT); };
  child.stdout?.on('data', append); child.stderr?.on('data', append);
  child.on('error', (error) => { job.running = false; append(`\n${error.message}`); });
  child.on('close', (code) => { job.running = false; job.exitCode = code; job.finishedAt = new Date().toISOString(); });
  return { id, message: `${kind} started.` };
}
function publicJob(job) { return { id: job.id, kind: job.kind, output: job.output, running: job.running, exitCode: job.exitCode, startedAt: job.startedAt }; }
function decodeName(req) {
  try { return path.basename(decodeURIComponent(req.headers['x-file-name'] || 'upload.bin')).replace(/[\x00-\x1f<>:"/\\|?*]/g, '_').slice(0, 240) || 'upload.bin'; }
  catch { return 'upload.bin'; }
}
function contentType(name) {
  const ext = path.extname(name).toLowerCase();
  return ({ '.txt':'text/plain; charset=utf-8','.html':'text/html; charset=utf-8','.json':'application/json','.pdf':'application/pdf','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.zip':'application/zip','.mp4':'video/mp4' })[ext] || 'application/octet-stream';
}
async function handleApi(req, res, url) {
  const route = url.pathname.replace(/^\/agent(?=\/|$)/, '') || '/';
  if (route === '/api/pair/start' && req.method === 'POST') {
    const requester = getClientIp(req), lastRequest = pairRateLimit.get(requester) || 0;
    if (Date.now() - lastRequest < 30000) { jsonReply(res, 429, { error: 'Wait 30 seconds before starting another phone pairing request.' }); return; }
    if (pendingPairings.size > 0) { jsonReply(res, 409, { error: 'A phone pairing request is already waiting for approval on the PC.' }); return; }
    pairRateLimit.set(requester, Date.now());
    const body = await readBody(req);
    const code = crypto.randomInt(100000, 1000000).toString();
    const id = crypto.randomUUID();
    const item = { id, code, deviceName: safeName(body.deviceName), expiresAt: Date.now() + 120000, approved: false, token: crypto.randomBytes(32).toString('hex') };
    pendingPairings.set(code, item);
    log('pair_requested', { device: item.deviceName, ip: getClientIp(req) });
    const msg = `PC Anywhere wants to authorise “${item.deviceName}” for private access.\n\nPairing code: ${code}\n\nAllow this phone to view files and control this PC? The code expires in 2 minutes.`;
    const command = `Add-Type -AssemblyName System.Windows.Forms; $result=[System.Windows.Forms.MessageBox]::Show(${psLiteral(msg)}, 'PC Anywhere · Device authorisation', [System.Windows.Forms.MessageBoxButtons]::YesNo, [System.Windows.Forms.MessageBoxIcon]::Question); if ($result -eq [System.Windows.Forms.DialogResult]::Yes) { exit 0 } else { exit 1 }`;
    const approval = powershell(command, { windowsHide: false });
    item.approvalProcess = approval;
    approval.on('close', (codeResult) => {
      item.approved = codeResult === 0;
      item.denied = codeResult !== 0;
      if (item.denied) pendingPairings.delete(code);
      log(item.approved ? 'pair_approved_on_pc' : 'pair_denied_on_pc', { device: item.deviceName });
    });
    jsonReply(res, 202, { code, deviceName: item.deviceName, expiresInSeconds: 120, confirmationRequiredOnPc: true });
    return;
  }
  if (route === '/api/pair/exchange' && req.method === 'POST') {
    const body = await readBody(req);
    const code = String(body.code || '');
    const pending = pendingPairings.get(code);
    if (!pending || Date.now() > pending.expiresAt || pending.denied) { pendingPairings.delete(code); jsonReply(res, 403, { error: 'Pairing code is invalid or expired.' }); return; }
    if (!pending.approved) { jsonReply(res, 202, { waitingForPcApproval: true, error: 'Approve the pairing request in the confirmation window on the PC.' }); return; }
    const deviceId = pending.id;
    devices.set(deviceId, { tokenHash: hashToken(pending.token), name: safeName(body.deviceName || pending.deviceName), createdAt: new Date().toISOString(), lastSeen: new Date().toISOString() });
    pendingPairings.delete(code); await persistDevices(); log('device_paired', { device: devices.get(deviceId).name, deviceId });
    jsonReply(res, 201, { deviceId, token: pending.token, deviceName: devices.get(deviceId).name });
    return;
  }

  const device = requireAuth(req, res);
  if (!device) return;
  const pathname = route;
  if (pathname === '/api/v1/status' && req.method === 'GET') {
    const [gpu, virtualGamepad] = await Promise.all([gpuInfo(), virtualGamepadInfo()]);
    jsonReply(res, 200, { pcName: os.hostname(), os: `${os.type()} ${os.release()}`, cpu: os.cpus()[0]?.model || '', memoryBytes: os.totalmem(), ...gpu, virtualGamepad, sunshine: 'Use the separate Sunshine WebRTC host', signedInUser: os.userInfo().username, deviceName: device.name, appVersion: APP_VERSION, hostTime: new Date().toISOString() }); return;
  }
  if (pathname === '/api/v1/drives' && req.method === 'GET') { jsonReply(res, 200, { drives: await drives() }); return; }
  if (pathname === '/api/v1/files' && req.method === 'GET') {
    const target = await assertSafePath(url.searchParams.get('path'), { mustExist: true });
    const stat = await fsp.stat(target);
    if (!stat.isDirectory()) { jsonReply(res, 400, { error: 'Choose a folder to browse.' }); return; }
    const names = await fsp.readdir(target, { withFileTypes: true });
    const entries = [];
    for (const entry of names.slice(0, 2500)) {
      if (entry.name.startsWith('$RECYCLE.BIN') || entry.name === 'System Volume Information') continue;
      const full = path.join(target, entry.name);
      try {
        const info = await fsp.lstat(full);
        if (info.isSymbolicLink()) continue;
        entries.push({ name: entry.name, path: full, directory: info.isDirectory(), size: info.isFile() ? info.size : 0, modified: info.mtime.toISOString(), extension: path.extname(entry.name).toLowerCase() });
      } catch {}
    }
    entries.sort((a, b) => Number(b.directory) - Number(a.directory) || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
    jsonReply(res, 200, { path: target, entries }); return;
  }
  if (pathname === '/api/v1/files/download' && req.method === 'GET') {
    const target = await assertSafePath(url.searchParams.get('path'), { mustExist: true });
    const stat = await fsp.stat(target); if (!stat.isFile()) { jsonReply(res, 400, { error: 'Only files can be downloaded.' }); return; }
    const name = path.basename(target);
    res.writeHead(200, { 'Content-Type': contentType(name), 'Content-Length': stat.size, 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    fs.createReadStream(target).pipe(res); log('file_download', { deviceId: device.id, name, size: stat.size }); return;
  }
  if (pathname === '/api/v1/files/upload' && req.method === 'PUT') {
    const directory = await assertSafePath(url.searchParams.get('path'), { mustExist: true });
    if (!(await fsp.stat(directory)).isDirectory()) { jsonReply(res, 400, { error: 'Upload destination must be a folder.' }); return; }
    const name = decodeName(req); if (!name || name === '.' || name === '..') { jsonReply(res, 400, { error: 'Invalid file name.' }); return; }
    const target = await assertSafePath(path.join(directory, name), { allowMissingLeaf: true });
    await new Promise((resolve, reject) => { const stream = fs.createWriteStream(target, { flags: 'wx' }); req.pipe(stream); stream.on('finish', resolve); stream.on('error', reject); req.on('error', reject); });
    const stat = await fsp.stat(target); log('file_upload', { deviceId: device.id, name, size: stat.size }); jsonReply(res, 201, { path: target, name, size: stat.size }); return;
  }
  if (pathname === '/api/v1/files/folder' && req.method === 'POST') {
    const body = await readBody(req); const target = await assertSafePath(body.path, { allowMissingLeaf: true }); await fsp.mkdir(target); log('folder_create', { deviceId: device.id, path: target }); jsonReply(res, 201, { path: target }); return;
  }
  if (pathname === '/api/v1/files/rename' && req.method === 'POST') {
    const body = await readBody(req); const source = await assertSafePath(body.source, { mustExist: true });
    const name = String(body.name || ''); if (!name || name.includes('/') || name.includes('\\') || name === '.' || name === '..') { jsonReply(res, 400, { error: 'Enter a valid name without a folder path.' }); return; }
    const target = await assertSafePath(path.join(path.dirname(source), name), { allowMissingLeaf: true }); await fsp.rename(source, target); log('file_rename', { deviceId: device.id, source, target }); jsonReply(res, 200, { path: target }); return;
  }
  if (pathname === '/api/v1/files/delete' && req.method === 'POST') {
    const body = await readBody(req); if (body.confirmed !== true) { jsonReply(res, 400, { error: 'Confirm the delete action first.' }); return; }
    const target = await assertSafePath(body.path, { mustExist: true }); const { root } = getDriveRoot(target);
    if (target.toLowerCase() === root.toLowerCase()) { jsonReply(res, 403, { error: 'A drive root cannot be deleted.' }); return; }
    const stat = await fsp.lstat(target); if (stat.isSymbolicLink()) { jsonReply(res, 403, { error: 'Symbolic links cannot be deleted remotely.' }); return; }
    await fsp.rm(target, { recursive: stat.isDirectory(), force: false }); log('file_delete', { deviceId: device.id, path: target }); jsonReply(res, 200, { deleted: true }); return;
  }
  if (pathname === '/api/v1/files/move' && req.method === 'POST') {
    const body = await readBody(req); const source = await assertSafePath(body.source, { mustExist: true }); const folder = await assertSafePath(body.destination, { mustExist: true });
    if (!(await fsp.stat(folder)).isDirectory()) { jsonReply(res, 400, { error: 'Destination must be a folder.' }); return; }
    const target = await assertSafePath(path.join(folder, path.basename(source)), { allowMissingLeaf: true }); await fsp.rename(source, target); log('file_move', { deviceId: device.id, source, target }); jsonReply(res, 200, { path: target }); return;
  }
  if (pathname === '/api/v1/files/copy' && req.method === 'POST') {
    const body = await readBody(req); const source = await assertSafePath(body.source, { mustExist: true }); const folder = await assertSafePath(body.destination, { mustExist: true });
    const target = await assertSafePath(path.join(folder, path.basename(source)), { allowMissingLeaf: true }); const stat = await fsp.stat(source);
    if (stat.isDirectory()) await fsp.cp(source, target, { recursive: true, errorOnExist: true }); else await fsp.copyFile(source, target, fs.constants.COPYFILE_EXCL);
    log('file_copy', { deviceId: device.id, source, target }); jsonReply(res, 201, { path: target }); return;
  }
  if (pathname === '/api/v1/files/extract' && req.method === 'POST') {
    const body = await readBody(req); if (body.confirmed !== true) { jsonReply(res, 400, { error: 'Confirm extraction first.' }); return; }
    const archive = await assertSafePath(body.path, { mustExist: true }); if (path.extname(archive).toLowerCase() !== '.zip') { jsonReply(res, 400, { error: 'Only ZIP archives can be extracted.' }); return; }
    const destination = path.join(path.dirname(archive), path.basename(archive, path.extname(archive)));
    const safeDestination = await assertSafePath(destination, { allowMissingLeaf: true });
    const script = `$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.IO.Compression.FileSystem; $archive=${psLiteral(archive)}; $dest=${psLiteral(safeDestination)}; [System.IO.Directory]::CreateDirectory($dest) | Out-Null; $root=[System.IO.Path]::GetFullPath($dest).TrimEnd([char]92)+[char]92; $zip=[System.IO.Compression.ZipFile]::OpenRead($archive); try { foreach ($entry in $zip.Entries) { $target=[System.IO.Path]::GetFullPath([System.IO.Path]::Combine($dest,$entry.FullName)); if (!$target.StartsWith($root,[System.StringComparison]::OrdinalIgnoreCase)) { throw 'Archive contains an unsafe path.' }; if ($entry.FullName.EndsWith('/')) { [System.IO.Directory]::CreateDirectory($target) | Out-Null } else { [System.IO.Directory]::CreateDirectory([System.IO.Path]::GetDirectoryName($target)) | Out-Null; $source=$entry.Open(); try { $out=[System.IO.File]::Create($target); try { $source.CopyTo($out) } finally { $out.Dispose() } } finally { $source.Dispose() } } } } finally { $zip.Dispose() }`;
    await new Promise((resolve, reject) => { const child = powershell(script); let err = ''; child.stderr.on('data', (x) => err += x.toString()); child.on('close', (code) => code === 0 ? resolve() : reject(new Error(err || 'ZIP extraction failed.'))); });
    log('zip_extract', { deviceId: device.id, archive, destination: safeDestination }); jsonReply(res, 200, { path: safeDestination }); return;
  }
  if (pathname === '/api/v1/apps' && req.method === 'GET') {
    const query = (url.searchParams.get('q') || '').toLowerCase().slice(0, 120);
    const roots = [path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs'), path.join(process.env.ProgramData || 'C:\\ProgramData', 'Microsoft', 'Windows', 'Start Menu', 'Programs')];
    const found = [];
    async function scan(dir, depth = 0) {
      if (depth > 5 || found.length > 500) return;
      let children; try { children = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
      for (const child of children) {
        const target = path.join(dir, child.name);
        if (child.isDirectory()) await scan(target, depth + 1);
        else if (/\.(lnk|exe)$/i.test(child.name) && !child.name.toLowerCase().includes('uninstall')) {
          const name = child.name.replace(/\.(lnk|exe)$/i, ''); if (name.toLowerCase().includes(query)) found.push({ id: target, name, path: target });
        }
      }
    }
    await Promise.all(roots.map((root) => scan(root)));
    try {
      const cmd = "$ErrorActionPreference='SilentlyContinue'; Get-ItemProperty 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' | Where-Object { $_.DisplayName -and $_.DisplayName -notmatch 'Update|Hotfix|Security Update' } | Select-Object DisplayName,DisplayIcon,Publisher,UninstallString | ConvertTo-Json -Compress";
      const raw = execFileSync('powershell.exe', ['-NoLogo','-NoProfile','-NonInteractive','-Command',cmd], { encoding:'utf8', windowsHide:true, timeout:12000 });
      const parsed = JSON.parse(raw || '[]');
      for (const item of Array.isArray(parsed) ? parsed : [parsed]) {
        const name = String(item.DisplayName || '').trim(); if (!name || name.toLowerCase().includes(query) === false) continue;
        let icon = String(item.DisplayIcon || '').replace(/^"|"$/g, '').replace(/,\d+$/, '');
        if (icon && fs.existsSync(icon) && /\.exe$/i.test(icon) && !found.some((app) => app.name.toLowerCase() === name.toLowerCase())) found.push({ id: icon, name, path: icon, publisher: String(item.Publisher || '') });
      }
    } catch {}
    found.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
    jsonReply(res, 200, { apps: found.slice(0, 250) }); return;
  }
  if (pathname === '/api/v1/processes' && req.method === 'GET') {
    const script = "$ErrorActionPreference='SilentlyContinue'; Get-Process | Where-Object { $_.MainWindowTitle } | Select-Object Id,ProcessName,MainWindowTitle | ConvertTo-Json -Compress";
    try {
      const text = execFileSync('powershell.exe', ['-NoLogo','-NoProfile','-NonInteractive','-Command',script], { encoding:'utf8', windowsHide:true, timeout:8000 });
      const parsed = JSON.parse(text || '[]');
      const values = (Array.isArray(parsed) ? parsed : [parsed]).filter(Boolean).map((p) => ({ pid:Number(p.Id), name:String(p.ProcessName || ''), title:String(p.MainWindowTitle || '') }));
      jsonReply(res, 200, { processes:values });
    } catch { jsonReply(res, 200, { processes:[] }); }
    return;
  }
  if (pathname === '/api/v1/apps/launch' && req.method === 'POST') {
    const body = await readBody(req); const target = await assertSafePath(body.id, { mustExist: true });
    if (!/\.(exe|lnk)$/i.test(target)) { jsonReply(res, 400, { error: 'Only Windows apps and Start Menu shortcuts can be launched.' }); return; }
    const child = spawn('powershell.exe', ['-NoLogo','-NoProfile','-NonInteractive','-Command',`Start-Process -FilePath ${psLiteral(target)}`], { windowsHide: true, stdio: 'ignore' });
    child.unref(); log('app_launch', { deviceId: device.id, path: target }); jsonReply(res, 202, { launched: true, name: path.basename(target) }); return;
  }
  if (pathname === '/api/v1/apps/close' && req.method === 'POST') {
    const body = await readBody(req); const pid = Number(body.pid); if (!Number.isSafeInteger(pid) || pid < 1) { jsonReply(res, 400, { error: 'Select a valid process.' }); return; }
    const own = os.userInfo().uid;
    try { process.kill(pid, 'SIGTERM'); log('process_close', { deviceId: device.id, pid, own }); jsonReply(res, 200, { closed: true }); }
    catch { jsonReply(res, 403, { error: 'Windows did not allow this process to close.' }); } return;
  }
  if (pathname === '/api/v1/apps/install' && req.method === 'POST') {
    const body = await readBody(req); const id = String(body.id || ''); if (!/^[A-Za-z0-9._-]{2,120}$/.test(id)) { jsonReply(res, 400, { error: 'Enter an exact winget package ID.' }); return; }
    const child = spawn('winget.exe', ['install','--id',id,'--exact','--accept-source-agreements'], { windowsHide: true });
    const job = await addJob('winget install', child, device.id); log('winget_install', { deviceId: device.id, packageId: id }); jsonReply(res, 202, job); return;
  }
  if (pathname === '/api/v1/apps/uninstall' && req.method === 'POST') {
    const body = await readBody(req); const id = String(body.id || ''); if (!/^[A-Za-z0-9._-]{2,120}$/.test(id)) { jsonReply(res, 400, { error: 'Enter an exact winget package ID.' }); return; }
    const child = spawn('winget.exe', ['uninstall','--id',id,'--exact'], { windowsHide: true });
    const job = await addJob('winget uninstall', child, device.id); log('winget_uninstall', { deviceId: device.id, packageId: id }); jsonReply(res, 202, job); return;
  }
  if (pathname === '/api/v1/terminal/run' && req.method === 'POST') {
    const body = await readBody(req); const shell = body.shell === 'cmd' ? 'cmd' : 'powershell'; const command = String(body.command || '').trim();
    if (!command || command.length > 12000) { jsonReply(res, 400, { error: 'Enter a command under 12,000 characters.' }); return; }
    const child = shell === 'cmd' ? spawn('cmd.exe', ['/d','/s','/c',command], { windowsHide:true }) : powershell(command);
    const job = await addJob(shell, child, device.id); log('terminal_start', { deviceId: device.id, shell, commandLength: command.length }); jsonReply(res, 202, job); return;
  }
  const jobMatch = pathname.match(/^\/api\/v1\/terminal\/jobs\/([\w-]+)$/);
  if (jobMatch && req.method === 'GET') {
    const job = jobs.get(jobMatch[1]); if (!job || job.owner !== device.id) { jsonReply(res, 404, { error: 'Command session was not found.' }); return; }
    jsonReply(res, 200, publicJob(job)); return;
  }
  if (jobMatch && req.method === 'DELETE') {
    const job = jobs.get(jobMatch[1]); if (!job || job.owner !== device.id) { jsonReply(res, 404, { error: 'Command session was not found.' }); return; }
    if (job.running) { try { job.child.kill(); } catch {} } jsonReply(res, 200, { cancelled: true }); return;
  }
  if (pathname === '/api/v1/clipboard' && req.method === 'GET') {
    const command = "Add-Type -AssemblyName System.Windows.Forms; [Console]::OutputEncoding=[System.Text.UTF8Encoding]::new(); [System.Windows.Forms.Clipboard]::GetText()";
    const child = powershell(command); let text=''; child.stdout.setEncoding('utf8'); child.stdout.on('data',(chunk) => text += chunk); child.on('close',(code) => code === 0 ? jsonReply(res,200,{text}) : jsonReply(res,500,{error:'Could not read the Windows clipboard.'})); return;
  }
  if (pathname === '/api/v1/clipboard' && req.method === 'PUT') {
    const body = await readBody(req); const encoded = Buffer.from(String(body.text || ''), 'utf8').toString('base64');
    const command = `$text=[System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${encoded}')); Set-Clipboard -Value $text`;
    await new Promise((resolve, reject) => { const child = powershell(command); let err=''; child.stderr.on('data',(x)=>err+=x.toString()); child.on('close',(code)=>code===0?resolve():reject(new Error(err||'Could not update Windows clipboard.'))); });
    log('clipboard_write', { deviceId: device.id, characters: String(body.text || '').length }); jsonReply(res, 200, { written: true }); return;
  }
  if (pathname === '/api/v1/devices' && req.method === 'GET') {
    jsonReply(res, 200, { devices: [...devices.entries()].map(([id, d]) => ({ id, name: d.name, createdAt: d.createdAt, lastSeen: d.lastSeen })) }); return;
  }
  const revokeMatch = pathname.match(/^\/api\/v1\/devices\/([\w-]+)$/);
  if (revokeMatch && req.method === 'DELETE') {
    if (revokeMatch[1] === device.id) { jsonReply(res, 400, { error: 'Use Forget this phone on the device itself, or revoke another device.' }); return; }
    devices.delete(revokeMatch[1]); await persistDevices(); log('device_revoked', { deviceId: revokeMatch[1], by: device.id }); jsonReply(res, 200, { revoked: true }); return;
  }
  if (pathname === '/api/v1/logs' && req.method === 'GET') {
    const lines = (await fsp.readFile(AUDIT_FILE, 'utf8').catch(() => '')).trim().split(/\r?\n/).filter(Boolean).slice(-100).map((line) => { try { return JSON.parse(line); } catch { return null; } }).filter(Boolean);
    jsonReply(res, 200, { events: lines }); return;
  }
  jsonReply(res, 404, { error: 'Unknown PC Anywhere endpoint.' });
}

function staticFile(req, res, url) {
  const pathname = url.pathname.replace(/^\/app(?=\/|$)/, '') || '/';
  const wanted = pathname === '/' ? '/index.html' : pathname;
  const target = path.resolve(WEB_DIR, `.${decodeURIComponent(wanted)}`);
  if (!target.startsWith(path.resolve(WEB_DIR) + path.sep) && target !== path.join(path.resolve(WEB_DIR), 'index.html')) { res.writeHead(403); res.end(); return; }
  fs.stat(target, (error, stat) => {
    const actual = error || !stat.isFile() ? path.join(WEB_DIR, 'index.html') : target;
    fs.readFile(actual, (readError, data) => {
      if (readError) { res.writeHead(404, { 'Content-Type':'text/plain' }); res.end('Build the PC Anywhere web client first.'); return; }
      const type = actual.endsWith('.html') ? 'text/html; charset=utf-8' : actual.endsWith('.js') ? 'text/javascript; charset=utf-8' : actual.endsWith('.css') ? 'text/css; charset=utf-8' : actual.endsWith('.svg') ? 'image/svg+xml' : actual.endsWith('.png') ? 'image/png' : actual.endsWith('.webmanifest') ? 'application/manifest+json' : 'application/octet-stream';
      res.writeHead(200, { 'Content-Type':type, 'Cache-Control':actual.endsWith('.html') || actual.endsWith('sw.js') ? 'no-store' : 'public, max-age=31536000, immutable', 'X-Content-Type-Options':'nosniff' }); res.end(data);
    });
  });
}

const server = http.createServer(async (req, res) => {
  cors(req, res);
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (url.pathname === '/health' || url.pathname === '/agent/health') { jsonReply(res, 200, { ok: true, name: 'PC Anywhere host', version: APP_VERSION }); return; }
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/agent/api/')) { await handleApi(req, res, url); return; }
    if (url.pathname === '/app' || url.pathname.startsWith('/app/') || url.pathname.startsWith('/assets/') || ['/','/index.html','/manifest.webmanifest','/icon.svg','/icon-192.png','/icon-512.png','/apple-touch-icon.png','/sw.js','/favicon.ico'].includes(url.pathname)) { staticFile(req, res, url); return; }
    jsonReply(res, 404, { error: 'Unknown PC Anywhere route.' });
  } catch (error) {
    if (!res.headersSent) jsonReply(res, error.status || 500, { error: error.message || 'Host operation failed.' }); else res.destroy();
    log('request_error', { path: url.pathname, error: String(error.message || error).slice(0, 300) });
  }
});

server.on('clientError', (_error, socket) => socket.end('HTTP/1.1 400 Bad Request\r\n\r\n'));
init().then(() => {
  server.listen(PORT, HOST, () => {
    console.log(`PC Anywhere host ready at http://${HOST}:${PORT}`);
    console.log(`Local web app: http://${HOST}:${PORT}/app/`);
    console.log('This service listens on loopback only; use Tailscale Serve for private remote access.');
  });
}).catch((error) => { console.error('PC Anywhere host could not start:', error); process.exitCode = 1; });

for (const [code, item] of pendingPairings) if (Date.now() > item.expiresAt) pendingPairings.delete(code);
setInterval(() => { for (const [code, item] of pendingPairings) if (Date.now() > item.expiresAt || item.denied) pendingPairings.delete(code); }, 15000).unref();
process.on('SIGINT', () => server.close(() => process.exit(0)));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
