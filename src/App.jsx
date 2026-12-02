import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Activity, ArrowDownToLine, ArrowLeft, ArrowRight, ArrowUp, AudioLines, Check, ChevronDown, ExternalLink,
  ChevronLeft, ChevronRight, CircleHelp, Clipboard, Cloud, Command, Copy, Cpu, Download,
  File, FileArchive, FilePlus2, Folder, FolderPlus, Gamepad2, HardDrive, Home, Keyboard,
  LayoutGrid, LoaderCircle, LockKeyhole, LogOut, Maximize2, Monitor, MoreHorizontal, MousePointer2,
  Package, Play, Power, RefreshCw, Search, Send, Settings, Shield, Smartphone, Square,
  Terminal, Trash2, Upload, Wifi, X, Zap,
} from 'lucide-react';
import BrandMark from './BrandMark.jsx';
import { HostApi, agentUrlFromLocation, normalizeAgentUrl, readSettings, saveSettings } from './lib/host-api.js';
import { RemoteInput, PAD_BUTTON, sendGamepadConnected, sendGamepadState } from './lib/remote-input.js';
import { SunshineClient } from './lib/sunshine-client.js';

const NAV = [
  ['connect', 'Connect', Cloud], ['desktop', 'Desktop', Monitor], ['gaming', 'Gaming', Gamepad2],
  ['consoles', 'Consoles', Gamepad2], ['files', 'Files', Folder], ['apps', 'Apps', LayoutGrid], ['terminal', 'Terminal', Terminal],
];
const fmtBytes = (bytes = 0) => bytes < 1024 ? `${bytes} B` : bytes < 1048576 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1048576).toFixed(1)} MB`;
const fileIcon = (entry) => entry.directory ? <Folder size={18} /> : /\.zip$/i.test(entry.name) ? <FileArchive size={18} /> : <File size={18} />;
const isLocalHostPage = ['localhost', '127.0.0.1', '::1'].includes(location.hostname);

export default function App() {
  const fromLink = agentUrlFromLocation();
  const isFirstRunSetup = fromLink.setup;
  const [settings, setSettings] = useState(() => ({ ...readSettings(), ...(fromLink.agentUrl ? { agentUrl: fromLink.agentUrl } : {}) }));
  const api = useMemo(() => new HostApi(settings), [settings]);
  const sunshine = useMemo(() => new SunshineClient(), []);
  const [page, setPage] = useState('connect');
  const [mobileMore, setMobileMore] = useState(false);
  const [status, setStatus] = useState('offline');
  const [host, setHost] = useState(null);
  const [hostStatus, setHostStatus] = useState(null);
  const [apps, setApps] = useState([]);
  const [streamApps, setStreamApps] = useState([]);
  const [processes, setProcesses] = useState([]);
  const [pairedDevices, setPairedDevices] = useState([]);
  const [sessionActive, setSessionActive] = useState(false);
  const [channelVersion, setChannelVersion] = useState(0);
  const [videoStream, setVideoStream] = useState(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showKeyboard, setShowKeyboard] = useState(false);
  const [keyboardText, setKeyboardText] = useState('');
  const [showPair, setShowPair] = useState(false);
  const [sunshinePairingPin, setSunshinePairingPin] = useState('');
  const [pairQr, setPairQr] = useState('');
  const [tailscaleQr, setTailscaleQr] = useState('');
  const [pairCode, setPairCode] = useState(fromLink.pairCode || '');
  const [files, setFiles] = useState([]);
  const [drives, setDrives] = useState([]);
  const [path, setPath] = useState('');
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [uploadProgress, setUploadProgress] = useState(null);
  const [fileSearch, setFileSearch] = useState('');
  const [appSearch, setAppSearch] = useState('');
  const [terminalCommand, setTerminalCommand] = useState('');
  const [terminalOutput, setTerminalOutput] = useState('');
  const [terminalJob, setTerminalJob] = useState('');
  const [fps, setFps] = useState(60);
  const [fillVideo, setFillVideo] = useState(false);
  const [keyboardPadFallback, setKeyboardPadFallback] = useState(false);
  const [videoInfo, setVideoInfo] = useState({ fps: 0, latency: 0, bitrate: 0 });
  const videoRef = useRef(null);
  const fileInputRef = useRef(null);
  const inputRef = useRef(null);
  const remoteInputRef = useRef(null);
  const padRef = useRef({ buttons: 0, leftStickX: 0, leftStickY: 0, rightStickX: 0, rightStickY: 0, leftTrigger: 0, rightTrigger: 0, seq: 0 });
  const touchPadRef = useRef({ buttons: 0, leftStickX: 0, leftStickY: 0, rightStickX: 0, rightStickY: 0, leftTrigger: 0, rightTrigger: 0 });
  const keyboardPadButtonsRef = useRef(new Map());
  const keyboardPadAxesRef = useRef({ x: 0, y: 0 });
  const keyboardPadHeldRef = useRef(new Set());
  const terminalTimer = useRef(null);
  const uploadAbortRef = useRef(null);
  const touchPointerRef = useRef(null);
  const pendingDesktopLaunchRef = useRef(null);
  const pendingStreamRef = useRef(null);
  const startStreamNowRef = useRef(null);
  const lastStreamRef = useRef(null);
  const reconnectAttemptsRef = useRef(0);
  const reconnectTimerRef = useRef(null);
  const disconnectedTimerRef = useRef(null);
  const scheduleReconnectRef = useRef(null);
  const autoConnectRef = useRef(new URLSearchParams(location.search).get('connect') === '1');

  const notify = useCallback((text) => {
    setMessage(text);
    window.clearTimeout(notify.timer);
    notify.timer = window.setTimeout(() => setMessage(''), 3200);
  }, []);

  const refreshHost = useCallback(async () => {
    try {
      const [info, currentDrives] = await Promise.all([api.status(), api.drives()]);
      setHostStatus(info); setDrives(currentDrives.drives || []);
      setStatus((old) => old === 'streaming' ? old : 'connected');
      return info;
    } catch (error) {
      setHostStatus(null);
      setStatus((old) => old === 'streaming' ? old : 'offline');
      if (settings.token) notify(error.message);
      return null;
    }
  }, [api, notify, settings.token]);

  useEffect(() => {
    saveSettings(settings);
    if (settings.token) refreshHost();
  }, [settings, refreshHost]);

  useEffect(() => { if (fromLink.pairCode) setShowPair(true); }, []);

  useEffect(() => {
    if (!isFirstRunSetup) return;
    QRCode.toDataURL('https://tailscale.com/download', { width: 184, margin: 1, color: { dark: '#07111d', light: '#ffffff' } })
      .then(setTailscaleQr)
      .catch(() => setTailscaleQr(''));
  }, [isFirstRunSetup]);

  useEffect(() => {
    if (showSettings && settings.token) api.devices().then((result) => setPairedDevices(result.devices || [])).catch(() => {});
  }, [showSettings, settings.token, api]);

  useEffect(() => {
    const on = (type, fn) => { sunshine.addEventListener(type, fn); return () => sunshine.removeEventListener(type, fn); };
    const remove = [
      on('status', (event) => {
        setStatus(event.detail.state);
        if (event.detail.state === 'connected') { reconnectAttemptsRef.current = 0; sunshine.send('get-apps'); }
        if (event.detail.state === 'offline') scheduleReconnectRef.current?.();
      }),
      on('host', (event) => setHost(event.detail)),
      on('apps', (event) => {
        const available = (event.detail.value || []).map((item) => ({ ...item, title: item.title || item.name || '', name: item.title || item.name || `App ${item.id}` }));
        setStreamApps(available);
        if (pendingStreamRef.current) {
          const pending = pendingStreamRef.current;
          pendingStreamRef.current = null;
          const selected = available.find((item) => String(item.id) === String(pending.appId));
          if (selected) window.setTimeout(() => startStreamNowRef.current?.(selected, pending.targetPage), 250);
          else notify('That app is no longer available on the PC. Refresh the app list and try again.');
        }
        if (pendingDesktopLaunchRef.current) {
          const pendingDesktop = pendingDesktopLaunchRef.current; pendingDesktopLaunchRef.current = null;
          const desktop = available.find((item) => item.name.trim().toLowerCase() === 'desktop');
          if (!desktop) { notify('The Sunshine WebRTC host has no Desktop entry in its app list.'); return; }
          window.setTimeout(() => startStreamNowRef.current?.(desktop, pendingDesktop.targetPage), 250);
          notify(pendingDesktop.title === 'Desktop' ? 'Starting desktop stream…' : `Streaming desktop with ${pendingDesktop.title} open…`);
        }
      }),
      on('pairing', (event) => setSunshinePairingPin(String(event.detail.pin || ''))),
      on('paired', (event) => {
        setSunshinePairingPin('');
        const updated = { ...settings, sunshineCredentials: event.detail.credentials };
        saveSettings(updated); setSettings(updated); notify('Secure streaming device paired.');
      }),
      on('stream', (event) => { setVideoStream(event.detail.stream); setSessionActive(true); setStatus('streaming'); }),
      on('session', (event) => { if (['stopped', 'idle', 'failed'].includes(String(event.detail.state).toLowerCase())) { setSessionActive(false); setVideoStream(null); } }),
      on('peer-state', (event) => {
        if (event.detail.state === 'connected') { window.clearTimeout(disconnectedTimerRef.current); return; }
        if (event.detail.state === 'failed') scheduleReconnectRef.current?.();
        if (event.detail.state === 'disconnected') {
          setStatus('reconnecting');
          window.clearTimeout(disconnectedTimerRef.current);
          disconnectedTimerRef.current = window.setTimeout(() => {
            if (sunshine.peer?.connectionState === 'disconnected') scheduleReconnectRef.current?.();
          }, 4000);
        }
      }),
      on('error', (event) => notify(event.detail.message)),
      on('channel', (event) => {
        setChannelVersion((version) => version + 1);
        if (event.detail.name === 'input') remoteInputRef.current = new RemoteInput(event.detail.channel, api);
        if (event.detail.name === 'control') sendGamepadConnected(event.detail.channel);
      }),
      on('channel-closed', () => { remoteInputRef.current?.releaseAll(); remoteInputRef.current = null; }),
      on('channel-message', (event) => {
        try {
          const data = event.detail.data;
          if (typeof data === 'string') {
            const payload = JSON.parse(data);
            if (payload.type === 'host-session-status') setHost((prev) => ({ ...prev, runningAppId: payload.runningAppId || null }));
          }
        } catch { /* non-JSON channel packets are ignored */ }
      }),
    ];
    return () => {
      remove.forEach((removeListener) => removeListener?.());
      window.clearTimeout(disconnectedTimerRef.current);
    };
  }, [api, fps, notify, settings]);

  useEffect(() => {
    if (!videoRef.current) return;
    videoRef.current.srcObject = videoStream;
    if (videoStream) videoRef.current.play().catch(() => {});
  }, [videoStream]);

  // Keep the auto gamepad live while a game stream is active. A connected browser controller
  // takes priority; touch controls update the same state and send the same host snapshots.
  useEffect(() => {
    if (!sessionActive || page !== 'gaming') return undefined;
    const channel = sunshine.channels.get('gamepad');
    if (!channel) return undefined;
    sendGamepadConnected(sunshine.channels.get('control'));
    const timer = window.setInterval(() => {
      const state = padRef.current;
      const touch = touchPadRef.current;
      const pads = navigator.getGamepads?.() || [];
      const physical = [...pads].find(Boolean);
      let physicalButtons = 0;
      if (physical) {
        const mapping = [0, 1, 2, 3, 4, 5, null, null, 6, 7, 8, 9, 10, 11, 12, 13, 14];
        physicalButtons = physical.buttons.reduce((flags, button, index) => mapping[index] !== null && mapping[index] !== undefined && (button.pressed || button.value > 0.55) ? flags | (1 << mapping[index]) : flags, 0);
      }
      state.buttons = physicalButtons | touch.buttons;
      const axis = (physicalAxis, touchAxis) => Math.abs(physicalAxis || 0) > 0.08 ? physicalAxis : touchAxis;
      state.leftStickX = axis(physical?.axes?.[0], touch.leftStickX); state.leftStickY = axis(physical?.axes?.[1], touch.leftStickY);
      state.rightStickX = axis(physical?.axes?.[2], touch.rightStickX); state.rightStickY = axis(physical?.axes?.[3], touch.rightStickY);
      state.leftTrigger = Math.max(physical?.buttons?.[6]?.value || 0, touch.leftTrigger);
      state.rightTrigger = Math.max(physical?.buttons?.[7]?.value || 0, touch.rightTrigger);
      sendGamepadState(channel, state);
    }, 33);
    return () => window.clearInterval(timer);
  }, [sessionActive, page, sunshine, channelVersion]);

  const syncKeyboardPadFallback = () => {
    const desired = new Set();
    if (keyboardPadFallback) {
      for (const code of keyboardPadButtonsRef.current.values()) desired.add(code);
      const { x, y } = keyboardPadAxesRef.current;
      if (x < -0.35) desired.add('KeyA');
      if (x > 0.35) desired.add('KeyD');
      if (y < -0.35) desired.add('KeyW');
      if (y > 0.35) desired.add('KeyS');
    }
    const input = remoteInputRef.current;
    const eventFor = (code) => ({ code, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false });
    for (const code of keyboardPadHeldRef.current) if (!desired.has(code)) input?.key(eventFor(code), false);
    for (const code of desired) if (!keyboardPadHeldRef.current.has(code)) input?.key(eventFor(code), true);
    keyboardPadHeldRef.current = desired;
  };

  const releaseKeyboardPadFallback = () => {
    for (const code of keyboardPadHeldRef.current) remoteInputRef.current?.key({ code, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false }, false);
    keyboardPadHeldRef.current.clear();
    keyboardPadButtonsRef.current.clear();
    keyboardPadAxesRef.current = { x: 0, y: 0 };
  };

  useEffect(() => {
    if (!sessionActive || page !== 'gaming' || !keyboardPadFallback) releaseKeyboardPadFallback();
  }, [sessionActive, page, keyboardPadFallback]);

  useEffect(() => {
    if (!sessionActive || !sunshine.peer) return undefined;
    let lastBytes = 0, lastTime = performance.now(), lastFrames = 0;
    const timer = window.setInterval(async () => {
      try {
        const stats = await sunshine.peer?.getStats();
        let bytes = 0, frames = 0, latency = 0;
        stats?.forEach((item) => {
          if (item.type === 'inbound-rtp' && item.kind === 'video') { bytes = item.bytesReceived || bytes; frames = item.framesDecoded || frames; }
          if (item.type === 'candidate-pair' && item.state === 'succeeded') latency = item.currentRoundTripTime || latency;
        });
        const now = performance.now(), elapsed = Math.max(1, (now - lastTime) / 1000);
        setVideoInfo({ fps: Math.round(Math.max(0, frames - lastFrames) / elapsed), latency: Math.round(latency * 1000), bitrate: Math.round(Math.max(0, bytes - lastBytes) * 8 / elapsed / 1000000) });
        lastBytes = bytes; lastFrames = frames; lastTime = now;
      } catch { /* stats are optional */ }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [sessionActive, sunshine]);

  const connectStream = (targetPage = 'desktop') => {
    if (!settings.agentUrl) { setShowSettings(true); notify('Add your private PC address first.'); return; }
    try {
      const credentials = settings.sunshineCredentials || null;
      sunshine.connect(settings.agentUrl, credentials);
      setPage(targetPage);
    } catch (error) { notify(error.message); }
  };

  const scheduleReconnect = () => {
    if (!settings.agentUrl || reconnectTimerRef.current) return;
    const resume = lastStreamRef.current;
    const hasPendingDesktop = Boolean(pendingDesktopLaunchRef.current);
    const hasPendingApp = Boolean(pendingStreamRef.current);
    if (!resume && !hasPendingDesktop && !hasPendingApp) return;
    if (resume && !pendingStreamRef.current) pendingStreamRef.current = { appId: resume.appId, targetPage: resume.targetPage };
    setSessionActive(false); setVideoStream(null); setStatus('reconnecting');
    const delay = Math.min(20000, 1000 * (2 ** reconnectAttemptsRef.current++));
    reconnectTimerRef.current = window.setTimeout(() => {
      reconnectTimerRef.current = null;
      if (settings.agentUrl && (lastStreamRef.current || pendingDesktopLaunchRef.current || pendingStreamRef.current)) {
        sunshine.connect(settings.agentUrl, settings.sunshineCredentials || null);
      }
    }, delay);
  };
  scheduleReconnectRef.current = scheduleReconnect;

  const startStreamNow = (app, targetPage = page) => {
    try {
      const displayWidth = Math.round((window.visualViewport?.width || innerWidth) * (devicePixelRatio || 1));
      const displayHeight = Math.round((window.visualViewport?.height || innerHeight) * (devicePixelRatio || 1));
      const streamOptions = { targetWidth: displayWidth, targetHeight: displayHeight, fps, bitrateKbps: 30000 };
      const ok = sessionActive ? sunshine.switchApp(app?.id, streamOptions) : sunshine.startApp(app?.id, streamOptions);
      if (ok) {
        lastStreamRef.current = { appId: app.id, targetPage };
        setPage(targetPage); notify(`Starting ${app?.name || 'desktop'}…`);
      }
      else notify('The PC connection is not ready yet. Try Connect again.');
    } catch (error) { notify(error.message); }
  };
  startStreamNowRef.current = startStreamNow;

  const startStream = (app, targetPage = page) => {
    if (!app?.id) { notify('Choose an app from the PC first.'); return; }
    if (status !== 'connected' && status !== 'streaming') {
      pendingStreamRef.current = { appId: app.id, targetPage };
      setPage(targetPage);
      connectStream(targetPage);
      notify('Connecting to your PC. The selected app will start as soon as it is ready.');
      return;
    }
    startStreamNow(app, targetPage);
  };

  const startDesktopStream = (launchedTitle = 'Desktop', targetPage = 'desktop') => {
    setPage(targetPage);
    const desktop = streamApps.find((item) => item.name.trim().toLowerCase() === 'desktop');
    if (status === 'connected' || status === 'streaming') {
      if (desktop) startStream(desktop, targetPage);
      else { pendingDesktopLaunchRef.current = { title: launchedTitle, targetPage }; sunshine.send('get-apps'); }
    } else {
      pendingDesktopLaunchRef.current = { title: launchedTitle, targetPage };
      connectStream(targetPage);
    }
  };

  const stopStream = () => {
    window.clearTimeout(reconnectTimerRef.current); reconnectTimerRef.current = null;
    window.clearTimeout(disconnectedTimerRef.current);
    lastStreamRef.current = null; pendingStreamRef.current = null; pendingDesktopLaunchRef.current = null;
    sunshine.stopStream(); setSessionActive(false); setVideoStream(null);
    if (sunshine.socket?.readyState === WebSocket.OPEN) setStatus('connected');
  };

  const forgetThisPhone = () => {
    window.clearTimeout(reconnectTimerRef.current); reconnectTimerRef.current = null;
    window.clearTimeout(disconnectedTimerRef.current);
    lastStreamRef.current = null; pendingStreamRef.current = null; pendingDesktopLaunchRef.current = null;
    sunshine.disconnect(); setSessionActive(false); setVideoStream(null); setStatus('offline');
    const next = { ...settings, token: '', deviceId: '', sunshineCredentials: null };
    saveSettings(next); setSettings(next); notify('This browser was disconnected and its saved access was removed.');
  };

  const connectFromSettings = () => {
    setShowSettings(false);
    if (!settings.agentUrl) { setShowSettings(true); notify('Add your private PC address first.'); return; }
    if (settings.token) {
      refreshHost().then((info) => {
        if (info) startDesktopStream('Desktop', 'desktop');
        else setShowSettings(true);
      });
    } else {
      connectStream('desktop');
      notify('Connect this phone with the PC pairing QR first.');
    }
  };

  useEffect(() => {
    if (!autoConnectRef.current) return;
    if (!settings.agentUrl || !settings.token) {
      if (!fromLink.pairCode && !fromLink.setup) setShowSettings(true);
      return;
    }
    autoConnectRef.current = false;
    const cleanUrl = new URL(location.href);
    cleanUrl.searchParams.delete('connect');
    history.replaceState({}, '', cleanUrl);
    refreshHost().then((info) => {
      if (info) startDesktopStream('Desktop', 'desktop');
      else setShowSettings(true);
    });
  }, [settings.agentUrl, settings.token, refreshHost]);

  const openFiles = async (folder = path) => {
    setBusy(true);
    try {
      if (!folder) { const result = await api.drives(); setDrives(result.drives || []); setPath(''); setFiles([]); setSelectedFiles([]); return; }
      const result = await api.browse(folder); setPath(result.path || folder); setFiles(result.entries || []); setSelectedFiles([]);
    }
    catch (error) { notify(error.message); }
    finally { setBusy(false); }
  };

  const loadApps = async () => {
    setBusy(true);
    try {
      const [result, running] = await Promise.all([api.apps(appSearch), api.processes()]);
      setApps(result.apps || []); setProcesses(running.processes || []);
    }
    catch (error) { notify(error.message); }
    finally { setBusy(false); }
  };

  const pairDevice = async (code) => {
    setBusy(true);
    try {
      const result = await api.pair(code, settings.deviceName || 'iPhone');
      const next = { ...settings, token: result.token, deviceId: result.deviceId, pairedAt: new Date().toISOString() };
      setSettings(next); setShowPair(false); notify('This phone is paired with your PC.');
      const url = new URL(location.href); url.searchParams.delete('pair'); history.replaceState({}, '', url);
    } catch (error) { notify(error.message); }
    finally { setBusy(false); }
  };

  const autoPairRef = useRef(Boolean(fromLink.pairCode));
  useEffect(() => {
    if (!autoPairRef.current || !fromLink.pairCode) return;
    autoPairRef.current = false;
    pairDevice(fromLink.pairCode);
  }, [fromLink.pairCode]);

  const makePairQr = async () => {
    setBusy(true);
    try {
      const started = await api.request('/api/pair/start', { method: 'POST', body: JSON.stringify({ deviceName: settings.deviceName || 'iPhone' }) });
      const agentUrl = normalizeAgentUrl(settings.agentUrl);
      const isLocalPage = ['localhost', '127.0.0.1', '::1'].includes(location.hostname);
      const qrOrigin = isLocalPage ? agentUrl : location.origin;
      const url = new URL('/app/', qrOrigin);
      url.searchParams.set('agent', agentUrl); url.searchParams.set('pair', started.code); url.searchParams.set('connect', '1');
      setPairCode(started.code); setPairQr(await QRCode.toDataURL(url.toString(), { width: 280, margin: 1, color: { dark: '#e8f3ff', light: '#111a27' } })); setShowPair(true);
    } catch (error) { notify(error.message); }
    finally { setBusy(false); }
  };

  const showSetupPairQr = () => {
    setShowPair(false);
    makePairQr();
  };

  const runTerminal = async (event) => {
    event?.preventDefault();
    if (!terminalCommand.trim()) return;
    if (!window.confirm('Run this command as your normal Windows user? Review it before continuing. Administrator elevation is not requested.')) return;
    setBusy(true);
    try {
      const result = await api.terminalRun('powershell', terminalCommand);
      setTerminalOutput(`${result.stdout || ''}${result.stderr ? `\n${result.stderr}` : ''}` || 'Command started.');
      setTerminalJob(result.id || ''); setTerminalCommand('');
      if (result.id) pollJob(result.id);
    } catch (error) { setTerminalOutput(error.message); }
    finally { setBusy(false); }
  };
  const pollJob = (id) => {
    window.clearTimeout(terminalTimer.current);
    terminalTimer.current = window.setTimeout(async () => {
      try {
        const job = await api.terminalJob(id); setTerminalOutput(job.output || '');
        if (job.running) pollJob(id); else setTerminalJob('');
      } catch (error) { setTerminalOutput(error.message); setTerminalJob(''); }
    }, 700);
  };

  const sendKey = (event, down) => {
    const target = event.target;
    if (target?.matches?.('input, textarea, [contenteditable="true"]')) return;
    remoteInputRef.current?.key(event, down);
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(event.key)) event.preventDefault();
  };
  useEffect(() => {
    const down = (event) => sendKey(event, true), up = (event) => sendKey(event, false);
    const release = () => remoteInputRef.current?.releaseAll();
    window.addEventListener('keydown', down); window.addEventListener('keyup', up); window.addEventListener('blur', release);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', release); };
  });

  const onVideoPointerMove = (event) => {
    if (event.pointerType === 'mouse') remoteInputRef.current?.move(event.movementX, event.movementY);
    if (event.pointerType === 'touch' && touchPointerRef.current) {
      const point = touchPointerRef.current;
      const dx = event.clientX - point.x, dy = event.clientY - point.y;
      if (Math.abs(dx) + Math.abs(dy) > 2) point.moved = true;
      remoteInputRef.current?.move(dx * 1.4, dy * 1.4);
      point.x = event.clientX; point.y = event.clientY;
    }
  };
  const onVideoPointerDown = (event) => {
    if (event.pointerType === 'mouse') { videoRef.current?.setPointerCapture?.(event.pointerId); remoteInputRef.current?.button(event.button, true); }
    if (event.pointerType === 'touch') touchPointerRef.current = { x: event.clientX, y: event.clientY, moved: false };
  };
  const onVideoPointerUp = (event) => { if (event.pointerType === 'mouse') remoteInputRef.current?.button(event.button, false); };
  const onVideoClick = (event) => {
    if (videoRef.current?.paused) videoRef.current.play().catch(() => notify('Tap again to allow iPhone media playback.'));
    if (event.pointerType === 'touch' && !touchPointerRef.current?.moved) { remoteInputRef.current?.button(0, true); setTimeout(() => remoteInputRef.current?.button(0, false), 50); }
    if (event.pointerType === 'touch') setTimeout(() => { touchPointerRef.current = null; }, 60);
  };
  const onWheel = (event) => { event.preventDefault(); remoteInputRef.current?.wheel(event.deltaY, event.deltaX); };

  const performFileAction = async (fn, success) => {
    setBusy(true); try { await fn(); notify(success); await openFiles(path); } catch (error) { notify(error.message); } finally { setBusy(false); }
  };

  const launchOnHost = async (item) => {
    try {
      await api.launchApp(item.id);
      startDesktopStream(item.name, 'gaming');
    }
    catch (error) { notify(error.message); }
  };

  const startUpload = async (fileList) => {
    const selected = [...fileList];
    const controller = new AbortController(); uploadAbortRef.current = controller;
    for (const file of selected) {
      try {
        await api.upload(file, path, (progress) => setUploadProgress({ name: file.name, progress }), controller.signal);
        notify(`Uploaded ${file.name}`);
      } catch (error) { notify(error.message); }
      if (controller.signal.aborted) break;
    }
    uploadAbortRef.current = null; setUploadProgress(null); openFiles(path);
  };

  const setVirtualButton = (button, down) => {
    const state = touchPadRef.current;
    state.buttons = down ? state.buttons | PAD_BUTTON[button] : state.buttons & ~PAD_BUTTON[button];
    if (keyboardPadFallback) {
      const keys = { a:'Space', b:'Escape', x:'KeyE', y:'KeyQ', lb:'ShiftLeft', rb:'ControlLeft', back:'Escape', start:'Enter', ls:'KeyC', rs:'KeyF', up:'ArrowUp', down:'ArrowDown', left:'ArrowLeft', right:'ArrowRight' };
      const code = keys[button];
      if (code) down ? keyboardPadButtonsRef.current.set(button, code) : keyboardPadButtonsRef.current.delete(button);
      syncKeyboardPadFallback();
    }
  };
  const setVirtualTrigger = (trigger, value) => {
    touchPadRef.current[trigger] = value;
    if (keyboardPadFallback) {
      const button = trigger === 'leftTrigger' ? 'leftTrigger' : 'rightTrigger';
      const code = trigger === 'leftTrigger' ? 'ControlRight' : 'ShiftRight';
      value ? keyboardPadButtonsRef.current.set(button, code) : keyboardPadButtonsRef.current.delete(button);
      syncKeyboardPadFallback();
    }
  };
  const setVirtualStick = (side, x, y) => {
    const [axisX, axisY] = side === 'left' ? ['leftStickX', 'leftStickY'] : ['rightStickX', 'rightStickY'];
    touchPadRef.current[axisX] = x; touchPadRef.current[axisY] = y;
    if (side === 'left') { keyboardPadAxesRef.current = { x, y }; if (keyboardPadFallback) syncKeyboardPadFallback(); }
  };
  const toggleKeyboardPadFallback = () => {
    if (keyboardPadFallback) releaseKeyboardPadFallback();
    setKeyboardPadFallback((enabled) => !enabled);
  };

  const openKeyboard = () => { setShowKeyboard(true); setTimeout(() => inputRef.current?.focus(), 80); };
  const submitKeyboard = async () => {
    try { await remoteInputRef.current?.text(keyboardText); setKeyboardText(''); setShowKeyboard(false); notify('Text sent to the PC.'); }
    catch (error) { notify(error.message); }
  };
  const pasteFromPc = async () => {
    try { const result = await api.getClipboard(); setKeyboardText(result.text || ''); setShowKeyboard(true); setTimeout(() => inputRef.current?.focus(), 60); }
    catch (error) { notify(error.message); }
  };

  const connectionLabel = status === 'streaming' ? 'Streaming' : status === 'connected' ? 'Connected' : status === 'connecting' || status === 'authenticating' ? 'Connecting' : status === 'reconnecting' ? 'Reconnecting' : 'Offline';

  return <div className="app-shell">
    <aside className="side-nav">
      <div className="brand"><BrandMark className="brand-mark" /><span>PC <b>ANYWHERE</b></span></div>
      <div className="nav-label">YOUR PC</div>
      {NAV.map(([id, title, Icon]) => <button key={id} className={`nav-item ${page === id ? 'active' : ''}`} onClick={() => setPage(id)}><Icon size={19} /><span>{title}</span>{id === 'connect' && <span className={`nav-status ${status === 'connected' || status === 'streaming' ? 'online' : ''}`} />}</button>)}
      <div className="side-spacer" />
      <button className="nav-item" onClick={() => setShowSettings(true)}><Settings size={19} /><span>Settings</span></button>
      <div className="side-footer"><div className={`status-led ${status === 'connected' || status === 'streaming' ? 'online' : ''}`} /><span>{connectionLabel}</span></div>
    </aside>

    {mobileMore && <div className="mobile-more-menu">{[['apps','Applications',LayoutGrid],['consoles','Consoles',Gamepad2],['terminal','Terminal',Terminal]].map(([id,title,Icon]) => <button key={id} onClick={() => { setPage(id); setMobileMore(false); }}><Icon size={17} />{title}</button>)}<button onClick={() => { setShowSettings(true); setMobileMore(false); }}><Settings size={17} />Settings</button></div>}
    <nav className="mobile-nav" aria-label="App navigation">
      {[['connect','Connect',Cloud],['desktop','Desktop',Monitor],['gaming','Gaming',Gamepad2],['files','Files',Folder]].map(([id,title,Icon]) => <button key={id} className={page === id ? 'active' : ''} onClick={() => { setPage(id); setMobileMore(false); }}><Icon size={18} /><span>{title}</span></button>)}
      <button className={['apps','consoles','terminal'].includes(page) || mobileMore ? 'active' : ''} aria-label="More sections" onClick={() => setMobileMore((value) => !value)}><MoreHorizontal size={18} /><span>More</span></button>
    </nav>

    <main className="main-area">
      <header className="topbar"><div className="mobile-brand"><BrandMark className="brand-mark" /><b>PC ANYWHERE</b></div><div className="crumb"><span>Workspace</span><ChevronRight size={14} /><b>{NAV.find(([id]) => id === page)?.[1] || 'Settings'}</b></div><button className="icon-button top-settings" aria-label="Settings" onClick={() => setShowSettings(true)}><Settings size={18} /></button><div className={`connection-pill ${status === 'connected' || status === 'streaming' ? 'online' : ''}`}><i />{connectionLabel}</div></header>
      <section className="content">
        {page === 'connect' && <>
          <div className="welcome-row"><div><div className="eyebrow">PRIVATE REMOTE ACCESS</div><h1>Good to see you.</h1><p className="subhead">Your PC, ready when you are.</p></div><button className="secondary-button" onClick={() => refreshHost()}><RefreshCw size={15} /> Refresh</button></div>
          <div className={`hero-card ${status === 'connected' || status === 'streaming' ? 'hero-online' : ''}`}>
            <div className="hero-art"><div className="orbit orbit-one" /><div className="orbit orbit-two" /><div className="pc-illustration"><div className="pc-screen"><div className="screen-glow" /><div className="screen-dot" /><div className="screen-line" /></div><div className="pc-stand" /></div><div className="art-spark spark-a" /><div className="art-spark spark-b" /><div className="art-spark spark-c" /></div>
            <div className="hero-copy"><div className="host-state"><span className={`pulse ${status === 'connected' || status === 'streaming' ? 'online' : ''}`} />{hostStatus?.pcName || host?.name || 'Your PC'} <span className="state-sep">·</span> {connectionLabel}</div><h2>{status === 'connected' || status === 'streaming' ? 'Your PC is online.' : 'Connect to your PC.'}</h2><p>{hostStatus ? `${hostStatus.gpu || 'Windows PC'} · ${hostStatus.os || 'Windows'}` : 'Pair your phone to securely reach your Windows PC.'}</p><div className="hero-actions">{status === 'connected' || status === 'streaming' ? <button className="primary-button" onClick={() => startDesktopStream('Desktop', 'desktop')}><Monitor size={16} /> Open desktop <ArrowRight size={16} /></button> : <button className="primary-button" onClick={() => setShowSettings(true)}><Wifi size={16} /> Set up connection <ArrowRight size={16} /></button>}<button className="quiet-button" onClick={makePairQr}><Smartphone size={16} /> Pair this phone</button></div></div>
          </div>
          {isFirstRunSetup && !settings.token && <section className="first-run-setup" aria-labelledby="first-run-title">
            <div className="first-run-copy"><div className="eyebrow">FIRST-TIME PHONE SETUP</div><h3 id="first-run-title">Connect your phone once.</h3><p>Scan this code on your phone to get Tailscale, then sign in with the same account used on this PC.</p><a className="first-run-store-link" href="https://tailscale.com/download" target="_blank" rel="noreferrer">Open the official Tailscale download page <ExternalLink size={14} /></a><div className="first-run-note"><LockKeyhole size={15} /><span>Keep the phone on the same Tailscale account. iPhone will ask you to approve its VPN profile. USB is optional; iOS and Android require the phone owner to install and approve their own app.</span></div><button className="primary-button" disabled={busy || !settings.agentUrl} onClick={showSetupPairQr}><Smartphone size={16} /> My phone is connected — show pairing QR</button></div>
            <div className="first-run-qr-wrap">{tailscaleQr ? <img className="first-run-qr" src={tailscaleQr} alt="QR code for the official Tailscale download page" /> : <div className="first-run-qr-placeholder">Preparing QR…</div>}<small>Scan to install Tailscale</small></div>
          </section>}
          <div className="stat-grid">
            <div className="stat-card"><div className="stat-top"><span>HOST GPU</span><Cpu size={16} /></div><strong>{hostStatus?.gpu || 'Not detected'}</strong><small>{hostStatus?.gpuMemory || 'NVIDIA encoding when available'}</small></div>
            <div className="stat-card"><div className="stat-top"><span>PROCESSOR</span><Cpu size={16} /></div><strong>{hostStatus?.cpu?.split(' ').slice(0, 5).join(' ') || 'Waiting for host'}</strong><small>{hostStatus ? `${Math.round((hostStatus.memoryBytes || 0) / 1024 / 1024 / 1024)} GB system memory` : 'Windows host details'}</small></div>
            <div className="stat-card"><div className="stat-top"><span>STREAM</span><Activity size={16} /></div><strong>{sessionActive ? `${videoInfo.fps} FPS` : 'Ready'}</strong><small>{sessionActive ? `${videoInfo.bitrate} Mbps · ${videoInfo.latency} ms round trip` : `Target ${fps} FPS · waiting for stream`}</small></div>
            <div className="stat-card"><div className="stat-top"><span>SECURITY</span><Shield size={16} /></div><strong>{settings.token ? 'Paired device' : 'Private by design'}</strong><small>Encrypted connection over Tailscale</small></div>
          </div>
          <div className="section-heading"><div><h3>Pick up where you want</h3><p>Choose a workspace on your PC.</p></div></div>
          <div className="quick-grid"><button className="quick-card" onClick={() => { setPage('desktop'); connectStream('desktop'); }}><div className="quick-icon blue"><Monitor size={19} /></div><span><b>Desktop</b><small>Full Windows control</small></span><ArrowRight size={16} /></button><button className="quick-card" onClick={() => { setPage('gaming'); connectStream('gaming'); }}><div className="quick-icon purple"><Gamepad2 size={19} /></div><span><b>Gaming</b><small>Touch controls included</small></span><ArrowRight size={16} /></button><button className="quick-card" onClick={() => { setPage('files'); openFiles(''); }}><div className="quick-icon green"><Folder size={19} /></div><span><b>Files</b><small>Browse PC storage</small></span><ArrowRight size={16} /></button></div>
          <div className="notice-card"><LockKeyhole size={17} /><span><b>Private access only</b><small>Connections run through your own Tailscale network. Your PC must be on and signed in.</small></span><button onClick={() => setShowSettings(true)}>Setup</button></div>
        </>}

        {page === 'consoles' && <div className="page-stack">
          <div className="welcome-row"><div><div className="eyebrow">CONSOLE CONNECTIONS</div><h1>Play your way.</h1><p className="subhead">Use each console’s supported remote-play service.</p></div></div>
          <div className="console-hub-grid">
            <article className="console-hub-card"><div className="quick-icon blue"><Gamepad2 size={19} /></div><div className="eyebrow">PLAYSTATION 5</div><h2>PS Remote Play</h2><p>Open Sony’s official app for console streaming. Keep the PS5 in Rest Mode and enable network wake. PlayStation Portal cloud streaming can play selected titles while the console is off.</p><a className="secondary-button" href="https://www.playstation.com/en-us/remote-play/" target="_blank" rel="noreferrer">Open setup <ExternalLink size={14} /></a></article>
            <article className="console-hub-card"><div className="quick-icon green"><Gamepad2 size={19} /></div><div className="eyebrow">XBOX</div><h2>Xbox Remote Play</h2><p>Use Xbox’s supported browser player for games installed on your console. Enable Remote features and sign in to your Xbox account first.</p><a className="primary-button" href="https://www.xbox.com/remoteplay" target="_blank" rel="noreferrer">Connect to Xbox <ExternalLink size={14} /></a></article>
            <article className="console-hub-card"><div className="quick-icon purple"><CircleHelp size={19} /></div><div className="eyebrow">NINTENDO SWITCH</div><h2>Stream via capture card</h2><p>Connect a docked Switch to a PC capture card, show it in OBS, then stream the PC desktop here. Use a controller paired directly with the Switch.</p></article>
          </div>
          <div className="notice-card"><LockKeyhole size={16} /><span><b>One tap after the first setup</b><small>Console makers still require their own sign-in, pairing, and remote-play settings.</small></span></div>
        </div>}

        {(page === 'desktop' || page === 'gaming') && <div className={`stream-page ${sessionActive ? 'streaming' : ''}`}>
          <div className="stream-toolbar"><div><div className="eyebrow">{page === 'gaming' ? 'GAMING MODE' : 'REMOTE DESKTOP'}</div><h1>{page === 'gaming' ? 'Play from anywhere.' : 'Your desktop.'}</h1><p className="subhead">{sessionActive ? `${host?.name || 'PC'} · ${videoInfo.fps} FPS · ${videoInfo.latency} ms` : 'Connect to a Sunshine WebRTC host to begin.'}</p></div><div className="stream-actions"><select value={fps} onChange={(e) => setFps(Number(e.target.value))} aria-label="Stream frame rate"><option value="60">60 FPS</option><option value="90">90 FPS</option><option value="120">120 FPS</option></select><button className="icon-button" onClick={openKeyboard} aria-label="Open keyboard"><Keyboard size={19} /></button><button className="icon-button" onClick={() => setFillVideo((value) => !value)} aria-label={fillVideo ? 'Fit full picture on screen' : 'Fill screen and crop edges'} title={fillVideo ? 'Fit picture' : 'Fill screen'}><Maximize2 size={17} /></button><button className="icon-button" onClick={() => sunshine.stopStream()} aria-label="Stop stream"><Square size={15} /></button></div></div>
          <div className="stream-stage">
            <video ref={videoRef} className={`remote-video ${fillVideo ? 'remote-video-fill' : ''}`} autoPlay playsInline muted={false} onPointerMove={onVideoPointerMove} onPointerDown={onVideoPointerDown} onPointerUp={onVideoPointerUp} onClick={onVideoClick} onContextMenu={(e) => e.preventDefault()} onWheel={onWheel} />
            {!sessionActive && <div className="stream-empty"><div className="empty-orb"><Monitor size={27} /></div><h3>Ready to connect</h3><p>Pair with your host, then launch a desktop or game stream.</p><button className="primary-button" onClick={() => connectStream(page)}><Wifi size={15} /> Connect to PC</button>{streamApps.length > 0 && <div className="stream-app-row">{streamApps.slice(0, 4).map((app) => <button key={app.id} className="launch-chip" onClick={() => startStream(app)}><Play size={12} />{app.name}</button>)}</div>}</div>}
            {sessionActive && <><div className="stream-hud"><span><span className="live-dot" /> LIVE</span><span>{videoInfo.fps || fps} FPS</span><span>{videoInfo.bitrate} Mbps</span><button onClick={() => videoRef.current?.requestFullscreen?.()} aria-label="Fullscreen"><MoreHorizontal size={18} /></button></div><div className="stream-touchbar"><button onClick={openKeyboard} aria-label="Keyboard"><Keyboard size={20} /></button><button onClick={() => { remoteInputRef.current?.button(2, true); setTimeout(() => remoteInputRef.current?.button(2, false), 80); }} aria-label="Right click"><MousePointer2 size={20} /></button><button onClick={pasteFromPc} aria-label="Read PC clipboard"><Clipboard size={19} /></button></div></>}
            {sessionActive && page === 'gaming' && <GamepadOverlay setButton={setVirtualButton} setTrigger={setVirtualTrigger} onStick={setVirtualStick} stateRef={touchPadRef} fallbackEnabled={keyboardPadFallback} />}
          </div>
          {page === 'gaming' && hostStatus?.virtualGamepad?.available === false && <div className="game-hint game-hint-warning"><Gamepad2 size={16} /><span><b>Windows gamepad input is not confirmed</b><small>{hostStatus.virtualGamepad.backend || 'The touch controls will show, but games may not receive controller input.'} See Sunshine’s <a href="https://docs.lizardbyte.dev/projects/sunshine/master/md_docs_2troubleshooting.html" target="_blank" rel="noreferrer">supported driver choices</a>.</small></span><button className="fallback-toggle" onClick={toggleKeyboardPadFallback}>{keyboardPadFallback ? 'Keyboard fallback on' : 'Use keyboard fallback'}</button></div>}
          {page === 'gaming' && hostStatus?.virtualGamepad?.available && <div className="game-hint"><Gamepad2 size={16} /><span><b>Touch gamepad appears automatically</b><small>{hostStatus.virtualGamepad.backend || 'Use a Bluetooth controller too, if one is connected to your phone.'}</small></span><span className="hint-ready"><i /> {sessionActive ? 'Controls active' : 'Waiting for game'}</span></div>}
          {page === 'gaming' && !hostStatus?.virtualGamepad && <div className="game-hint"><Gamepad2 size={16} /><span><b>Touch gamepad appears automatically</b><small>Use a Bluetooth controller too, if one is connected to your phone.</small></span><span className="hint-ready"><i /> {sessionActive ? 'Controls active' : 'Waiting for game'}</span></div>}
          {streamApps.length > 0 && !sessionActive && <div className="stream-launches"><div className="section-heading"><div><h3>{page === 'gaming' ? 'Your games and apps' : 'Start an app'}</h3><p>Launch directly into a secure low-latency stream.</p></div><button className="secondary-button" onClick={() => setPage('apps')}>All apps <ArrowRight size={14} /></button></div><div className="app-grid">{streamApps.slice(0, 8).map((app) => <button key={app.id} className="app-card" onClick={() => startStream(app)}><div className="app-avatar"><Play size={17} /></div><b>{app.name}</b><small>Stream this app</small></button>)}</div></div>}
        </div>}

        {page === 'files' && <div className="page-stack"><div className="welcome-row"><div><div className="eyebrow">PC STORAGE</div><h1>Your files.</h1><p className="subhead">Browse drives and transfer files securely.</p></div><button className="secondary-button" disabled={!path} onClick={() => { const name = window.prompt('New folder name'); if (name) performFileAction(() => api.createFolder(`${path.replace(/[\\/]$/, '')}\\${name}`), 'Folder created.'); }}><FolderPlus size={15} /> New folder</button><button className="primary-button" disabled={!path} onClick={() => fileInputRef.current?.click()}><Upload size={16} /> Upload</button><input ref={fileInputRef} type="file" multiple hidden onChange={(e) => e.target.files?.length && startUpload(e.target.files)} /></div>
          {uploadProgress && <div className="upload-progress"><span><Upload size={14} /> {uploadProgress.name}</span><div><i style={{ width: `${Math.round(uploadProgress.progress * 100)}%` }} /></div><small>{Math.round(uploadProgress.progress * 100)}%</small><button onClick={() => uploadAbortRef.current?.abort()} aria-label="Cancel upload"><X size={15} /></button></div>}
          <div className="file-toolbar"><div className="breadcrumbs"><button onClick={() => openFiles('')}><HardDrive size={16} /> This PC</button>{path && <><ChevronRight size={15} /><span>{path}</span></>}</div><label className="search-box"><Search size={16} /><input type="search" inputMode="search" enterKeyHint="search" autoCapitalize="none" placeholder="Search this folder" value={fileSearch} onChange={(e) => setFileSearch(e.target.value)} /></label><button className="icon-button" aria-label="Refresh files" onClick={() => openFiles(path)}><RefreshCw size={16} /></button></div>
          {selectedFiles.length > 0 && <div className="selection-bar"><span>{selectedFiles.length} selected</span><button onClick={async () => { const destination = window.prompt('Destination folder path'); if (destination) { try { await Promise.all(selectedFiles.map((source) => api.move(source, destination))); setSelectedFiles([]); openFiles(path); } catch (error) { notify(error.message); } } }}>Move</button><button onClick={async () => { const destination = window.prompt('Copy into folder path'); if (destination) { try { await Promise.all(selectedFiles.map((source) => api.copy(source, destination))); setSelectedFiles([]); notify('Files copied.'); } catch (error) { notify(error.message); } } }}>Copy</button><button onClick={() => { if (window.confirm(`Delete ${selectedFiles.length} selected items?`)) Promise.all(selectedFiles.map((item) => api.remove(item))).then(() => { setSelectedFiles([]); openFiles(path); }).catch((e) => notify(e.message)); }}>Delete</button><button onClick={() => setSelectedFiles([])}>Clear</button></div>}
          {!settings.token ? <EmptyPanel icon={LockKeyhole} title="Pair this phone to browse files" body="Remote files are only available to authorised devices." action="Pair device" onClick={makePairQr} /> : files.length === 0 && !drives.length ? <EmptyPanel icon={Folder} title="Choose a drive" body="Your authorised Windows drives will appear here." action="Load drives" onClick={() => api.drives().then((r) => setDrives(r.drives || [])).catch((e) => notify(e.message))} /> : <>
            {!path && <div className="drive-grid">{drives.map((drive) => <button className="drive-card" key={drive.path} onClick={() => openFiles(drive.path)}><div className="drive-icon"><HardDrive size={20} /></div><b>{drive.label || drive.path}</b><small>{drive.path}</small>{drive.total && <div className="drive-space"><div><i style={{ width: `${Math.min(100, (drive.used / drive.total) * 100)}%` }} /></div><small>{fmtBytes(drive.free)} free of {fmtBytes(drive.total)}</small></div>}<ChevronRight size={15} /></button>)}</div>}
            {path && <div className="file-list">{files.filter((entry) => entry.name.toLowerCase().includes(fileSearch.toLowerCase())).map((entry) => <div className="file-row" key={entry.path}><input className="file-check" aria-label={`Select ${entry.name}`} type="checkbox" checked={selectedFiles.includes(entry.path)} onChange={(e) => setSelectedFiles((old) => e.target.checked ? [...old, entry.path] : old.filter((item) => item !== entry.path))} /><button className="file-main" onClick={() => entry.directory ? openFiles(entry.path) : null}>{fileIcon(entry)}<span><b>{entry.name}</b><small>{entry.directory ? 'Folder' : `${fmtBytes(entry.size)} · ${entry.modified || ''}`}</small></span></button><div className="file-buttons">{!entry.directory && <button title="Download" onClick={() => api.download(entry.path).catch((e) => notify(e.message))}><Download size={16} /></button>}<button title="Rename" onClick={async () => { const name = window.prompt('New name', entry.name); if (name && name !== entry.name) performFileAction(() => api.rename(entry.path, name), 'Renamed.'); }}><MoreHorizontal size={17} /></button><button title="Delete" onClick={() => { if (window.confirm(`Delete ${entry.name}? This cannot be undone.`)) performFileAction(() => api.remove(entry.path), 'Deleted.'); }}><Trash2 size={16} /></button>{/\.zip$/i.test(entry.name) && <button title="Extract ZIP" onClick={() => { if (window.confirm(`Extract ${entry.name} into this folder?`)) performFileAction(() => api.extract(entry.path), 'Archive extracted.'); }}><FileArchive size={16} /></button>}</div></div>)}{files.length === 0 && <div className="empty-inline">This folder is empty.</div>}</div>}
          </>}
        </div>}

        {page === 'apps' && <div className="page-stack"><div className="welcome-row"><div><div className="eyebrow">APP LIBRARY</div><h1>Applications.</h1><p className="subhead">Start a Windows app or manage software.</p></div><button className="secondary-button" onClick={loadApps}><RefreshCw size={15} /> Refresh</button></div><div className="app-search-row"><label className="search-box"><Search size={17} /><input type="search" inputMode="search" enterKeyHint="search" autoCapitalize="none" placeholder="Search installed apps" value={appSearch} onChange={(e) => setAppSearch(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && loadApps()} /></label><button className="primary-button" onClick={loadApps}>Search PC</button></div><div className="management-note"><Shield size={17} /><span>Install and uninstall actions ask for confirmation first. Windows UAC may still appear.</span></div>{apps.length ? <div className="installed-list">{apps.filter((app) => `${app.name} ${app.publisher || ''}`.toLowerCase().includes(appSearch.toLowerCase())).map((app) => <div className="installed-row" key={app.id}><div className="app-avatar"><Package size={17} /></div><span><b>{app.name}</b><small>{app.publisher || app.path || 'Installed on this PC'}</small></span><button className="secondary-button compact" onClick={() => launchOnHost(app)}><Play size={14} /> Launch</button></div>)}</div> : <EmptyPanel icon={LayoutGrid} title="Load your installed apps" body="Search the Windows Start Menu and installed software list on your PC." action="Load apps" onClick={loadApps} />}{processes.length > 0 && <><div className="section-heading"><div><h3>Open windows</h3><p>Close apps that are currently running under your Windows account.</p></div></div><div className="installed-list">{processes.map((process) => <div className="installed-row" key={process.pid}><div className="app-avatar"><Monitor size={16} /></div><span><b>{process.title}</b><small>{process.name} · PID {process.pid}</small></span><button className="secondary-button compact" onClick={() => { if (window.confirm(`Close ${process.title}? Unsaved work may be lost.`)) api.closeApp(process.pid).then(() => { notify('Close request sent.'); loadApps(); }).catch((e) => notify(e.message)); }}>Close</button></div>)}</div></>}<div className="install-panel"><div className="quick-icon purple"><Package size={18} /></div><span><b>Install with winget</b><small>Use an exact Windows Package Manager ID. The command runs visibly without silent install flags.</small></span><button className="secondary-button" onClick={async () => { const id = window.prompt('Exact winget package ID (example: VideoLAN.VLC)'); if (!id) return; if (window.confirm(`Install ${id} on your PC? Windows may show additional prompts.`)) { try { const r = await api.installApp(id); notify(r.message || 'Install started.'); } catch (e) { notify(e.message); } } }}>Install</button><button className="quiet-button danger" onClick={async () => { const id = window.prompt('Exact winget package ID to uninstall'); if (!id) return; if (window.confirm(`Uninstall ${id}? Review the package ID carefully.`)) { try { const r = await api.uninstallApp(id); notify(r.message || 'Uninstall started.'); } catch (e) { notify(e.message); } } }}>Uninstall</button></div></div>}

        {page === 'terminal' && <div className="page-stack"><div className="welcome-row"><div><div className="eyebrow">COMMAND LINE</div><h1>Terminal.</h1><p className="subhead">PowerShell in your logged-in Windows session.</p></div><div className="terminal-badge"><Shield size={14} /> Normal user</div></div><div className="terminal-warning"><LockKeyhole size={17} /><span><b>Review before you run.</b><small>Commands run as your Windows user. This tool does not request administrator access.</small></span></div><div className="terminal-window"><div className="terminal-title"><div><i /><i /><i /></div><span>PowerShell · {hostStatus?.pcName || 'PC host'}</span><button aria-label="Clear terminal" onClick={() => setTerminalOutput('')}><X size={15} /></button></div><pre className="terminal-output">{terminalOutput || 'PC Anywhere remote terminal\nPowerShell runs with your normal account permissions.\n'}</pre><form className="terminal-form" onSubmit={runTerminal}><span>PS &gt;</span><input value={terminalCommand} onChange={(e) => setTerminalCommand(e.target.value)} placeholder="Enter a command…" autoComplete="off" spellCheck="false" /><button disabled={busy || !terminalCommand.trim()}><Send size={16} /></button></form>{terminalJob && <button className="cancel-job" onClick={() => api.terminalCancel(terminalJob).then(() => { setTerminalJob(''); notify('Command cancelled.'); })}><X size={14} /> Cancel command</button>}</div><div className="terminal-help"><CircleHelp size={16} />Long-running commands can be cancelled. Commands that request elevation will follow Windows UAC.</div></div>}
      </section>
    </main>

    <nav className="mobile-nav">{NAV.map(([id, title, Icon]) => <button key={id} className={page === id ? 'active' : ''} onClick={() => setPage(id)}><Icon size={19} /><span>{title}</span></button>)}<button onClick={() => setShowSettings(true)}><Settings size={19} /><span>Setup</span></button></nav>

    {message && <div className="toast" role="status"><Check size={16} />{message}</div>}
    {sunshinePairingPin && <div className="modal-backdrop"><div className="pair-modal sunshine-pair-modal" role="dialog" aria-modal="true" aria-labelledby="sunshine-pair-title"><button className="close-modal" aria-label="Dismiss pairing instructions" onClick={() => setSunshinePairingPin('')}><X size={18} /></button><div className="pair-icon"><Shield size={23} /></div><div className="eyebrow">ONE-TIME STREAM APPROVAL</div><h2 id="sunshine-pair-title">Approve this device on your PC.</h2><p>On the Windows PC, open Sunshine’s local web page, sign in, then choose PIN and enter this code. Keep the approval on your own PC.</p><div className="pair-code sunshine-pin">{sunshinePairingPin}</div>{isLocalHostPage && <a className="secondary-button sunshine-local-link" href="https://127.0.0.1:48191/pin" target="_blank" rel="noreferrer"><ExternalLink size={15} /> Open Sunshine PIN page</a>}<small>{isLocalHostPage ? 'The Sunshine page uses a local certificate; your browser may ask you to confirm it. If you are using your phone away from the PC, leave this screen open and approve the code when you next have access to the PC.' : 'This approval must be entered on the Windows PC itself. If you are away, leave this screen open and approve the code when you next have access to the PC.'} The code expires; reconnect to request a new one.</small><button className="quiet-button sunshine-dismiss" onClick={() => setSunshinePairingPin('')}>Close</button></div></div>}
    {showKeyboard && <div className="keyboard-sheet"><div className="sheet-head"><span><Keyboard size={17} /> Send text to PC</span><button onClick={() => setShowKeyboard(false)}><X size={18} /></button></div><form onSubmit={(e) => { e.preventDefault(); submitKeyboard(); }}><input ref={inputRef} value={keyboardText} onChange={(e) => setKeyboardText(e.target.value)} placeholder="Tap here to open the iPhone keyboard" autoComplete="off" /><button className="primary-button" type="submit"><Send size={15} /> Send</button></form><small>Safari opens its native keyboard when this field is focused. Text is pasted through your PC clipboard.</small></div>}
    {showSettings && <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setShowSettings(false)}><div className="settings-modal"><div className="modal-header"><div><div className="eyebrow">CONNECTION & SECURITY</div><h2>Settings</h2></div><button className="icon-button" onClick={() => setShowSettings(false)}><X size={18} /></button></div><label className="form-label">Private PC address <input value={settings.agentUrl} placeholder="your-pc.tailnet-name.ts.net" onChange={(e) => setSettings({ ...settings, agentUrl: e.target.value })} onBlur={(e) => { try { if (e.target.value) setSettings((s) => ({ ...s, agentUrl: normalizeAgentUrl(e.target.value) })); } catch { /* allow correction */ } }} /></label><p className="field-help">Use your PC’s Tailscale HTTPS address. The PWA can be hosted on Vercel or opened from your private PC setup page.</p><label className="form-label">This phone’s name <input value={settings.deviceName || ''} placeholder="iPhone" onChange={(e) => setSettings({ ...settings, deviceName: e.target.value })} /></label><div className="settings-actions"><button className="primary-button" onClick={connectFromSettings}>Connect</button><button className="secondary-button" onClick={makePairQr}><Smartphone size={15} /> Pair phone</button>{settings.token && <button className="quiet-button danger" onClick={forgetThisPhone}>Forget this phone</button>}</div><div className="setup-steps"><b>First-time setup</b><span><i>1</i> Run PC Anywhere setup on Windows; it installs Tailscale if needed.</span><span><i>2</i> Sign in to Tailscale on both devices and approve the phone VPN prompt.</span><span><i>3</i> Sign in to Tailscale on the PC; PC Anywhere opens the pairing page automatically.</span></div>{pairedDevices.length > 0 && <div className="paired-device-list"><b>Paired devices</b>{pairedDevices.map((device) => <div key={device.id}><span><strong>{device.name}</strong><small>{device.id === settings.deviceId ? 'This phone' : `Last used ${new Date(device.lastSeen).toLocaleString()}`}</small></span>{device.id !== settings.deviceId && <button onClick={() => { if (window.confirm(`Remove ${device.name} from this PC?`)) api.revokeDevice(device.id).then(() => { setPairedDevices((items) => items.filter((item) => item.id !== device.id)); notify('Device access revoked.'); }).catch((e) => notify(e.message)); }}>Revoke</button>}</div>)}</div>}</div></div>}
    {showPair && <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setShowPair(false)}><div className="pair-modal"><button className="close-modal" onClick={() => setShowPair(false)}><X size={18} /></button><div className="pair-icon"><Smartphone size={23} /></div><div className="eyebrow">AUTHORISE THIS PHONE</div><h2>Pair securely.</h2><p>{isFirstRunSetup && !fromLink.pairCode ? 'Scan this code with the phone camera after Tailscale is connected. Approve the Windows confirmation when it appears.' : 'A confirmation window appears on the PC. Accept it there to authorise this device.'}</p>{pairQr && <img className="pair-qr" src={pairQr} alt="Pairing QR code" />}<div className="pair-code">{pairCode}</div>{!(isFirstRunSetup && !fromLink.pairCode) && <button className="primary-button wide" disabled={busy} onClick={() => pairDevice(pairCode)}>{busy ? <LoaderCircle className="spin" size={16} /> : <Check size={16} />} {busy ? 'Waiting for PC approval…' : 'Authorise this phone'}</button>}<small>The code expires shortly. Only pair a device you trust.</small></div></div>}
  </div>;
}

function EmptyPanel({ icon: Icon, title, body, action, onClick }) { return <div className="empty-panel"><div><Icon size={23} /></div><h3>{title}</h3><p>{body}</p>{action && <button className="secondary-button" onClick={onClick}>{action}<ArrowRight size={14} /></button>}</div>; }

function GamepadOverlay({ setButton, setTrigger, onStick, stateRef, fallbackEnabled }) {
  const [stick, setStick] = useState({ left: [0, 0], right: [0, 0] });
  const stickMove = (side, event) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = Math.max(-1, Math.min(1, (event.clientX - rect.left - rect.width / 2) / (rect.width / 2)));
    const y = Math.max(-1, Math.min(1, (event.clientY - rect.top - rect.height / 2) / (rect.height / 2)));
    const [a, b] = side === 'left' ? ['leftStickX', 'leftStickY'] : ['rightStickX', 'rightStickY'];
    stateRef.current[a] = x; stateRef.current[b] = y; setStick((current) => ({ ...current, [side]: [x, y] }));
    onStick(side, x, y);
  };
  const stickEnd = (side) => { const [a, b] = side === 'left' ? ['leftStickX', 'leftStickY'] : ['rightStickX', 'rightStickY']; stateRef.current[a] = 0; stateRef.current[b] = 0; setStick((current) => ({ ...current, [side]: [0, 0] })); onStick(side, 0, 0); };
  const touchButton = (button) => ({ onPointerDown: (event) => { event.preventDefault(); event.currentTarget.setPointerCapture?.(event.pointerId); setButton(button, true); }, onPointerUp: (event) => { event.preventDefault(); setButton(button, false); }, onPointerCancel: () => setButton(button, false), onContextMenu: (event) => event.preventDefault() });
  const touchTrigger = (trigger) => ({ onPointerDown: (event) => { event.preventDefault(); event.currentTarget.setPointerCapture?.(event.pointerId); setTrigger(trigger, 1); }, onPointerUp: (event) => { event.preventDefault(); setTrigger(trigger, 0); }, onPointerCancel: () => setTrigger(trigger, 0), onContextMenu: (event) => event.preventDefault() });
  const stickPad = (side) => <div className={`analog-stick ${side}`} onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); stickMove(side, e); }} onPointerMove={(e) => e.buttons && stickMove(side, e)} onPointerUp={() => stickEnd(side)} onPointerCancel={() => stickEnd(side)}><i style={{ transform: `translate(${stick[side][0] * 20}px, ${stick[side][1] * 20}px)` }} /><span>{side === 'left' ? 'MOVE' : 'LOOK'}</span></div>;
  return <div className="gamepad-overlay">{fallbackEnabled && <span className="gamepad-fallback-badge">KEYBOARD FALLBACK</span>}<div className="gamepad-left">{stickPad('left')}<div className="dpad"><button {...touchButton('up')}><ArrowUp size={17} /></button><button {...touchButton('left')}><ChevronLeft size={17} /></button><button {...touchButton('right')}><ChevronRight size={17} /></button><button {...touchButton('down')}><ChevronDown size={17} /></button></div><button className="stick-click left" {...touchButton('ls')}>L3</button><div className="shoulders left"><button {...touchButton('lb')}>LB</button><button className="trigger-button" {...touchTrigger('leftTrigger')}>LT</button></div></div><div className="gamepad-center"><button {...touchButton('back')}>BACK</button><button {...touchButton('start')}>START</button></div><div className="gamepad-right"><div className="face-buttons"><button className="face y" {...touchButton('y')}>Y</button><button className="face x" {...touchButton('x')}>X</button><button className="face b" {...touchButton('b')}>B</button><button className="face a" {...touchButton('a')}>A</button></div>{stickPad('right')}<button className="stick-click right" {...touchButton('rs')}>R3</button><div className="shoulders right"><button className="trigger-button" {...touchTrigger('rightTrigger')}>RT</button><button {...touchButton('rb')}>RB</button></div></div></div>;
}
