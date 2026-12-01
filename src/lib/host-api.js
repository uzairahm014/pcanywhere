const SETTINGS_KEY = 'pcaw.settings.v1';

export function readSettings() {
  try {
    return { agentUrl: '', token: '', deviceName: 'iPhone', ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') };
  } catch {
    return { agentUrl: '', token: '', deviceName: 'Phone' };
  }
}

export function saveSettings(settings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export function agentUrlFromLocation() {
  const url = new URL(location.href);
  const agent = url.searchParams.get('agent');
  const code = url.searchParams.get('pair');
  const tailnetHost = location.hostname.toLowerCase().endsWith('.ts.net');
  return {
    agentUrl: agent || (tailnetHost ? location.origin : ''),
    pairCode: code || '',
    setup: url.searchParams.get('setup') === '1',
  };
}

export class HostApi {
  constructor(settings = readSettings()) {
    this.settings = settings;
  }

  get base() {
    const value = this.settings.agentUrl?.trim();
    if (!value) throw new Error('Add the private PC address in Settings first.');
    const url = new URL(value.includes('://') ? value : `https://${value}`);
    if (url.protocol !== 'https:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') {
      throw new Error('The PC address must use HTTPS. Tailscale Serve provides HTTPS for private connections.');
    }
    const path = url.pathname.replace(/\/+$/, '');
    url.pathname = path.endsWith('/agent') ? path : `${path}/agent`;
    url.search = '';
    url.hash = '';
    return url.toString().replace(/\/$/, '');
  }

  async request(path, options = {}) {
    const headers = new Headers(options.headers || {});
    if (this.settings.token) headers.set('Authorization', `Bearer ${this.settings.token}`);
    if (options.body && !(options.body instanceof Blob) && !(options.body instanceof ArrayBuffer)) {
      headers.set('Content-Type', 'application/json');
    }
    const response = await fetch(`${this.base}${path}`, { ...options, headers, cache: 'no-store' });
    if (!response.ok) {
      let message = `PC host returned ${response.status}`;
      try { message = (await response.json()).error || message; } catch { /* Keep status message. */ }
      throw new Error(message);
    }
    const type = response.headers.get('content-type') || '';
    return type.includes('application/json') ? response.json() : response;
  }

  async pair(code, deviceName) {
    const started = Date.now();
    while (Date.now() - started < 115000) {
      const result = await this.request('/api/pair/exchange', { method: 'POST', body: JSON.stringify({ code, deviceName }) });
      if (!result.waitingForPcApproval) return result;
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    throw new Error('PC approval timed out. Start pairing again and accept it on the PC.');
  }

  status() { return this.request('/api/v1/status'); }
  drives() { return this.request('/api/v1/drives'); }
  browse(path) { return this.request(`/api/v1/files?path=${encodeURIComponent(path || '')}`); }
  apps(query = '') { return this.request(`/api/v1/apps?q=${encodeURIComponent(query)}`); }
  processes() { return this.request('/api/v1/processes'); }
  launchApp(id) { return this.request('/api/v1/apps/launch', { method: 'POST', body: JSON.stringify({ id }) }); }
  closeApp(pid) { return this.request('/api/v1/apps/close', { method: 'POST', body: JSON.stringify({ pid }) }); }
  installApp(id) { return this.request('/api/v1/apps/install', { method: 'POST', body: JSON.stringify({ id }) }); }
  uninstallApp(id) { return this.request('/api/v1/apps/uninstall', { method: 'POST', body: JSON.stringify({ id }) }); }
  createFolder(path) { return this.request('/api/v1/files/folder', { method: 'POST', body: JSON.stringify({ path }) }); }
  rename(source, name) { return this.request('/api/v1/files/rename', { method: 'POST', body: JSON.stringify({ source, name }) }); }
  move(source, destination) { return this.request('/api/v1/files/move', { method: 'POST', body: JSON.stringify({ source, destination }) }); }
  copy(source, destination) { return this.request('/api/v1/files/copy', { method: 'POST', body: JSON.stringify({ source, destination }) }); }
  remove(path) { return this.request('/api/v1/files/delete', { method: 'POST', body: JSON.stringify({ path, confirmed: true }) }); }
  extract(path) { return this.request('/api/v1/files/extract', { method: 'POST', body: JSON.stringify({ path, confirmed: true }) }); }
  terminalRun(shell, command) { return this.request('/api/v1/terminal/run', { method: 'POST', body: JSON.stringify({ shell, command }) }); }
  terminalJob(id) { return this.request(`/api/v1/terminal/jobs/${encodeURIComponent(id)}`); }
  terminalCancel(id) { return this.request(`/api/v1/terminal/jobs/${encodeURIComponent(id)}`, { method: 'DELETE' }); }
  getClipboard() { return this.request('/api/v1/clipboard'); }
  setClipboard(text) { return this.request('/api/v1/clipboard', { method: 'PUT', body: JSON.stringify({ text }) }); }
  devices() { return this.request('/api/v1/devices'); }
  revokeDevice(id) { return this.request(`/api/v1/devices/${encodeURIComponent(id)}`, { method: 'DELETE' }); }

  downloadUrl(path) { return `${this.base}/api/v1/files/download?path=${encodeURIComponent(path)}`; }

  async download(path, name = path.split(/[\\/]/).pop()) {
    const response = await this.request(`/api/v1/files/download?path=${encodeURIComponent(path)}`);
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = name;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  async upload(file, destination, onProgress = () => {}, signal) {
    const url = `${this.base}/api/v1/files/upload?path=${encodeURIComponent(destination)}`;
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', url);
      xhr.setRequestHeader('Authorization', `Bearer ${this.settings.token}`);
      xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name));
      xhr.upload.onprogress = (event) => event.lengthComputable && onProgress(event.loaded / event.total);
      xhr.onload = () => xhr.status >= 200 && xhr.status < 300 ? resolve(JSON.parse(xhr.responseText)) : reject(new Error(xhr.responseText || `Upload failed (${xhr.status})`));
      xhr.onerror = () => reject(new Error('Upload failed. Check the PC connection.'));
      xhr.onabort = () => reject(new DOMException('Upload cancelled', 'AbortError'));
      signal?.addEventListener('abort', () => xhr.abort(), { once: true });
      xhr.send(file);
    });
  }
}

export function normalizeAgentUrl(value) {
  const trimmed = value.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  return new URL(trimmed.includes('://') ? trimmed : `https://${trimmed}`).origin;
}
