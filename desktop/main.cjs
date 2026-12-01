'use strict';

const { app, BrowserWindow, shell } = require('electron');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');

const WEB_ROOT = path.join(app.getAppPath(), 'dist');
let server;

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon',
};

async function serve(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }).end(); return; }
  const incoming = new URL(req.url || '/', 'http://127.0.0.1');
  let route = decodeURIComponent(incoming.pathname).replace(/^\/app(?=\/|$)/, '') || '/';
  if (route === '/') route = '/index.html';
  const resolved = path.resolve(WEB_ROOT, `.${route}`);
  if (!resolved.startsWith(WEB_ROOT + path.sep)) { res.writeHead(403).end(); return; }
  let content;
  let file = resolved;
  try { content = await fs.readFile(file); }
  catch {
    if (incoming.pathname.startsWith('/app/')) {
      file = path.join(WEB_ROOT, 'index.html');
      try { content = await fs.readFile(file); } catch { res.writeHead(404).end('Build the client first.'); return; }
    } else { res.writeHead(404).end(); return; }
  }
  const html = file.endsWith('.html');
  res.writeHead(200, {
    'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
    'Cache-Control': html || file.endsWith('sw.js') ? 'no-store' : 'public, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data: https:; media-src 'self' blob: https:; connect-src 'self' http://127.0.0.1:* ws://127.0.0.1:* https: wss:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
  });
  if (req.method === 'HEAD') res.end();
  else res.end(content);
}

async function startLocalSite() {
  server = http.createServer((req, res) => { serve(req, res).catch(() => { if (!res.headersSent) res.writeHead(500); res.end('Local app error.'); }); });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return `http://127.0.0.1:${server.address().port}/app/`;
}

async function createWindow() {
  const localUrl = await startLocalSite();
  const window = new BrowserWindow({
    width: 1400, height: 900, minWidth: 800, minHeight: 600,
    backgroundColor: '#080b12', show: false,
    title: 'PC Anywhere',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true },
  });
  window.once('ready-to-show', () => window.show());
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith('http://127.0.0.1:')) return;
    event.preventDefault();
    if (/^https:\/\//i.test(url)) shell.openExternal(url);
  });
  await window.loadURL(localUrl);
}

app.whenReady().then(createWindow).catch((error) => {
  console.error('PC Anywhere could not open:', error);
  app.quit();
});

app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('before-quit', () => server?.close());
