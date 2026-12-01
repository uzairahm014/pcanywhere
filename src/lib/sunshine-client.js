const VERSION = 2;
const AUTH_LABEL = 'moonlight-webrtc-tv-auth-v1:';

const hexToBytes = (hex) => Uint8Array.from(hex.match(/.{1,2}/g) || [], (part) => Number.parseInt(part, 16));
const bytesToHex = (bytes) => [...new Uint8Array(bytes)].map((value) => value.toString(16).padStart(2, '0')).join('');

async function authenticationProof(secret, nonce) {
  const key = await crypto.subtle.importKey('raw', hexToBytes(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const message = new TextEncoder().encode(AUTH_LABEL + nonce.toLowerCase());
  return bytesToHex(await crypto.subtle.sign('HMAC', key, message));
}

const randomPin = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 10000).padStart(4, '0');

export class SunshineClient extends EventTarget {
  constructor() {
    super();
    this.socket = null;
    this.peer = null;
    this.channels = new Map();
    this.credentials = null;
    this.capabilities = null;
    this.apps = [];
    this.sessionId = 0;
    this.pendingCandidates = [];
    this.manualClose = false;
  }

  emit(name, detail = {}) {
    this.dispatchEvent(new CustomEvent(name, { detail }));
  }

  send(type, data = {}) {
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({ version: VERSION, type, ...data }));
      return true;
    }
    return false;
  }

  connect(address, credentials = null) {
    this.disconnect(false);
    this.manualClose = false;
    this.credentials = credentials;
    const input = address.trim().includes('://') ? address.trim() : `https://${address.trim()}`;
    const parsed = new URL(input);
    const secure = parsed.protocol === 'https:' || parsed.protocol === 'wss:';
    if (!secure && location.protocol === 'https:') throw new Error('Safari blocks insecure WebSocket connections from an HTTPS page. Use the PC’s Tailscale HTTPS name.');
    const scheme = secure ? 'wss:' : 'ws:';
    parsed.protocol = scheme;
    parsed.port = parsed.port || (secure ? '443' : '8000');
    // Tailscale Serve sends the root route to Sunshine's WebRTC signaling port.
    parsed.pathname = '/';
    parsed.search = '';
    this.address = address;
    this.emit('status', { state: 'connecting' });
    const socket = new WebSocket(parsed.toString());
    this.socket = socket;
    socket.onopen = () => this.emit('status', { state: 'authenticating' });
    socket.onmessage = (event) => {
      try { this.handleMessage(JSON.parse(event.data)); }
      catch (error) { this.emit('error', { message: `Invalid host message: ${error.message}` }); }
    };
    socket.onerror = () => this.emit('error', { message: 'Could not open the PC connection. Check Tailscale and the host address.' });
    socket.onclose = () => {
      this.closePeer();
      if (!this.manualClose) this.emit('status', { state: 'offline' });
    };
  }

  async handleMessage(message) {
    if (message.version !== VERSION) return;
    switch (message.type) {
      case 'auth-required':
        if (this.credentials?.clientId && this.credentials?.clientSecret) {
          this.send('authenticate', {
            clientId: this.credentials.clientId,
            proof: await authenticationProof(this.credentials.clientSecret, message.nonce),
          });
          this.emit('status', { state: 'authenticating' });
        } else {
          const pin = randomPin();
          this.pendingPin = pin;
          this.send('request-pairing', { pin, clientName: `PC Anywhere ${navigator.platform || 'Phone'}`.slice(0, 64) });
          this.emit('pairing', { pin });
        }
        break;
      case 'paired':
        this.credentials = { clientId: message.clientId, clientSecret: message.clientSecret };
        this.emit('paired', { credentials: this.credentials });
        break;
      case 'authenticated':
        this.emit('status', { state: 'connected' });
        break;
      case 'gateway-status':
        this.emit('host', { name: message.gatewayName || 'Your PC', runningAppId: message.runningAppId || null });
        this.send('get-apps');
        break;
      case 'capabilities':
        this.capabilities = message;
        this.emit('capabilities', { value: message });
        break;
      case 'apps':
        this.apps = message.apps || [];
        this.emit('apps', { value: this.apps });
        break;
      case 'app-artwork':
        this.emit('artwork', { value: message });
        break;
      case 'session-status':
        if (message.sessionId) this.sessionId = message.sessionId;
        this.emit('session', { state: message.state, message: message.message || '', settings: message });
        break;
      case 'host-session-status':
        this.emit('host-session', { state: message.state, runningAppId: message.runningAppId, message: message.message || '' });
        break;
      case 'offer':
        await this.handleOffer(message);
        break;
      case 'candidate':
        if (message.sessionId !== this.sessionId) break;
        if (!this.peer?.remoteDescription) this.pendingCandidates.push(message);
        else await this.peer.addIceCandidate({ candidate: message.candidate, sdpMid: message.mid });
        break;
      case 'error':
        this.emit('error', { message: message.message || message.code || 'Host request failed', requestType: message.requestType });
        break;
      case 'sunshine-availability':
        this.emit('status', { state: message.sunshineAvailable ? 'connected' : 'offline' });
        break;
      default:
        break;
    }
  }

  async handleOffer(message) {
    this.closePeer();
    this.sessionId = message.sessionId;
    const peer = new RTCPeerConnection({ iceServers: [] });
    this.peer = peer;
    this.channels.clear();
    peer.ontrack = (event) => this.emit('stream', { stream: event.streams[0] || new MediaStream([event.track]) });
    peer.ondatachannel = (event) => {
      const channel = event.channel;
      channel.binaryType = 'arraybuffer';
      this.channels.set(channel.label, channel);
      channel.addEventListener('open', () => this.emit('channel', { name: channel.label, channel }));
      channel.addEventListener('close', () => this.emit('channel-closed', { name: channel.label }));
      channel.addEventListener('message', (data) => this.emit('channel-message', { name: channel.label, data: data.data }));
      if (channel.readyState === 'open') this.emit('channel', { name: channel.label, channel });
    };
    peer.onicecandidate = (event) => {
      if (!event.candidate || !this.sessionId) return;
      this.send('candidate', { sessionId: this.sessionId, candidate: event.candidate.candidate, mid: event.candidate.sdpMid || '0' });
    };
    peer.onconnectionstatechange = () => this.emit('peer-state', { state: peer.connectionState });
    await peer.setRemoteDescription({ type: 'offer', sdp: message.sdp });
    for (const item of this.pendingCandidates.splice(0)) {
      try { await peer.addIceCandidate({ candidate: item.candidate, sdpMid: item.mid }); } catch { /* Candidate may precede its media section. */ }
    }
    const answer = await peer.createAnswer();
    await peer.setLocalDescription(answer);
    this.send('answer', { sessionId: this.sessionId, sdp: peer.localDescription.sdp });
  }

  startApp(appId, options = {}) {
    const mode = options.mode || chooseVideoMode(this.capabilities, options.targetWidth, options.targetHeight);
    if (!mode) throw new Error('The host did not report a compatible video mode.');
    this.sessionId = 0;
    this.pendingCandidates = [];
    return this.send('start-session', {
      appId: String(appId),
      video: {
        width: mode.width,
        height: mode.height,
        fps: options.fps || Math.min(60, ...(mode.frameRates || [60])),
        codec: options.codec || 'h264',
        bitrateKbps: options.bitrateKbps || mode.defaultBitrateKbps || 20000,
        hdr: false,
      },
      audio: { channels: 2 },
    });
  }

  switchApp(appId, options = {}) {
    const mode = options.mode || chooseVideoMode(this.capabilities, options.targetWidth, options.targetHeight);
    if (!mode) throw new Error('The host did not report a compatible video mode.');
    return this.send('switch-session', {
      appId: String(appId),
      video: { width: mode.width, height: mode.height, fps: options.fps || 60, codec: options.codec || 'h264', bitrateKbps: options.bitrateKbps || 20000, hdr: false },
      audio: { channels: 2 },
    });
  }

  requestArtwork(appId) { return this.send('get-app-artwork', { appId: String(appId) }); }
  stopStream() { this.send('stop-session'); this.closePeer(); }
  quitApp() { this.send('stop-host-session'); this.closePeer(); }

  closePeer() {
    if (this.peer) {
      this.peer.ontrack = null;
      this.peer.close();
      this.peer = null;
    }
    this.channels.clear();
  }

  disconnect(notify = true) {
    this.manualClose = true;
    this.closePeer();
    if (this.socket) {
      const socket = this.socket;
      this.socket = null;
      socket.close();
    }
    if (notify) this.emit('status', { state: 'offline' });
  }
}

export function chooseVideoMode(capabilities, targetWidth, targetHeight) {
  const modes = capabilities?.videoModes || [];
  const width = targetWidth || Math.round((screen.width || 390) * (devicePixelRatio || 1));
  const height = targetHeight || Math.round((screen.height || 844) * (devicePixelRatio || 1));
  const maxPixels = width * height;
  const supported = modes.filter((mode) => (mode.codecs || []).includes('h264') && mode.width * mode.height <= maxPixels * 1.1);
  return supported.sort((a, b) => b.width * b.height - a.width * a.height)[0] ||
    modes.filter((mode) => (mode.codecs || []).includes('h264')).sort((a, b) => a.width * a.height - b.width * b.height)[0] || null;
}
