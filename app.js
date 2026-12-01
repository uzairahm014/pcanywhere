(() => {
  const screens = [...document.querySelectorAll('.screen')];
  const navItems = [...document.querySelectorAll('.nav-item')];
  const gamepad = document.querySelector('#gamepad');
  const gamepadName = document.querySelector('#gamepad-game-name');
  const gamepadLinkState = document.querySelector('#gamepad-link-state');
  const stick = document.querySelector('#left-stick');
  const stickKnob = stick.querySelector('.stick-knob');
  let controlChannel = null;
  let gamepadDismissed = false;
  let activeGame = null;
  let stickPointer = null;

  function showScreen(name) {
    screens.forEach((screen) => {
      const active = screen.dataset.screen === name;
      screen.hidden = !active;
      screen.classList.toggle('active', active);
    });
    navItems.forEach((item) => {
      const active = item.dataset.target === name;
      item.classList.toggle('selected', active);
      if (active) item.setAttribute('aria-current', 'page');
      else item.removeAttribute('aria-current');
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  navItems.forEach((item) => item.addEventListener('click', () => showScreen(item.dataset.target)));

  // Native editable inputs are intentional: iOS Safari opens its system keyboard
  // immediately on a direct tap, while custom div-based search controls cannot.
  document.querySelectorAll('input[type="search"]').forEach((input) => {
    input.addEventListener('focus', () => {
      input.closest('.search-wrap')?.classList.add('is-focused');
      window.dispatchEvent(new CustomEvent('pc-anywhere:keyboard-visible', { detail: { visible: true, input: input.id } }));
    });
    input.addEventListener('blur', () => {
      input.closest('.search-wrap')?.classList.remove('is-focused');
      window.dispatchEvent(new CustomEvent('pc-anywhere:keyboard-visible', { detail: { visible: false, input: input.id } }));
    });
  });

  function sendControl(message) {
    if (!controlChannel || controlChannel.readyState !== 'open') return false;
    if (controlChannel.bufferedAmount > 64 * 1024) return false;
    controlChannel.send(JSON.stringify({ ...message, source: 'touch-gamepad', timestamp: Date.now() }));
    return true;
  }

  function updateGameState(detail = {}) {
    const state = detail.state || detail.status || 'stopped';
    const running = state === 'running' || state === 'playing';
    activeGame = running ? (detail.gameName || detail.name || 'GAME RUNNING') : null;
    if (!running) gamepadDismissed = false;
    const shouldShow = running && !gamepadDismissed;
    gamepad.hidden = !shouldShow;
    if (running) {
      gamepadName.textContent = String(activeGame).slice(0, 48);
      gamepadLinkState.textContent = controlChannel?.readyState === 'open' ? 'Game controls connected' : 'Waiting for game connection';
    }
    window.dispatchEvent(new CustomEvent('pc-anywhere:gamepad-visibility', { detail: { visible: shouldShow, game: activeGame } }));
  }

  function handleHostMessage(message) {
    if (!message || typeof message !== 'object') return;
    if (message.type === 'game_state') updateGameState(message);
    if (message.type === 'host_status') {
      const connected = message.connected === true;
      document.querySelector('#connection-status').innerHTML = `<span class="status-dot${connected ? ' online' : ''}"></span><span>${connected ? 'PC connected' : 'Host offline'}</span>`;
      document.querySelector('#host-name').textContent = connected ? (message.pcName || 'Your PC') : 'Waiting for host';
      document.querySelector('#host-detail').textContent = connected ? (message.detail || 'Secure connection ready.') : 'Pair a PC Anywhere host to get started.';
      document.querySelector('#host-tag').textContent = connected ? 'ONLINE' : 'OFFLINE';
      document.querySelector('#host-tag').classList.toggle('online', connected);
      document.querySelector('#desktop-live').textContent = connected ? 'CONNECTED' : 'NOT CONNECTED';
      document.querySelector('#gaming-state').textContent = connected ? 'Ready to play' : 'Waiting for host';
      document.querySelector('#gaming-detail').textContent = connected ? 'Choose a game on your PC to start streaming.' : 'Your PC game library appears after the host connects.';
    }
  }

  // A host session attaches its negotiated RTCDataChannel here. The host sends
  // {type:"game_state", state:"running", gameName:"..."} when a game starts.
  // This keeps gamepad visibility tied to real host state, not a fake local timer.
  window.PCAnywhere = window.PCAnywhere || {};
  window.PCAnywhere.attachControlChannel = (channel) => {
    if (!channel || typeof channel.send !== 'function') throw new TypeError('Expected a WebRTC data channel.');
    controlChannel = channel;
    const onOpen = () => {
      gamepadLinkState.textContent = activeGame ? 'Game controls connected' : 'Connected';
    };
    const onClose = () => { gamepadLinkState.textContent = 'Waiting for game connection'; };
    channel.addEventListener?.('open', onOpen);
    channel.addEventListener?.('close', onClose);
    channel.addEventListener?.('message', (event) => {
      try { handleHostMessage(JSON.parse(event.data)); } catch { /* Ignore unrelated non-JSON channel messages. */ }
    });
    if (channel.readyState === 'open') onOpen();
    return { setGameState: updateGameState };
  };
  window.PCAnywhere.setGameState = updateGameState;

  document.querySelector('#hide-gamepad').addEventListener('click', () => {
    gamepadDismissed = true;
    updateGameState({ state: 'running', gameName: activeGame });
  });

  function bindPress(button, buttonName) {
    let pressed = false;
    const down = (event) => {
      event.preventDefault();
      if (pressed) return;
      pressed = true;
      button.setPointerCapture?.(event.pointerId);
      sendControl({ type: 'gamepad_button', button: buttonName, pressed: true });
      button.classList.add('pressed');
    };
    const up = (event) => {
      if (!pressed) return;
      pressed = false;
      if (event) event.preventDefault();
      sendControl({ type: 'gamepad_button', button: buttonName, pressed: false });
      button.classList.remove('pressed');
    };
    button.addEventListener('pointerdown', down);
    button.addEventListener('pointerup', up);
    button.addEventListener('pointercancel', up);
    button.addEventListener('lostpointercapture', up);
    button.addEventListener('contextmenu', (event) => event.preventDefault());
  }
  document.querySelectorAll('[data-pad-button]').forEach((button) => bindPress(button, button.dataset.padButton));

  function moveStick(event) {
    const rect = stick.getBoundingClientRect();
    const radius = rect.width * 0.34;
    const dx = event.clientX - (rect.left + rect.width / 2);
    const dy = event.clientY - (rect.top + rect.height / 2);
    const length = Math.hypot(dx, dy);
    const scale = length > radius ? radius / length : 1;
    const x = Math.max(-1, Math.min(1, (dx * scale) / radius));
    const y = Math.max(-1, Math.min(1, (dy * scale) / radius));
    stickKnob.style.left = `${50 + x * 34}%`;
    stickKnob.style.top = `${50 + y * 34}%`;
    stick.setAttribute('aria-valuetext', `x ${x.toFixed(2)}, y ${(-y).toFixed(2)}`);
    sendControl({ type: 'gamepad_axis', axis: 'left_stick', x, y: -y });
  }
  stick.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    stickPointer = event.pointerId;
    stick.setPointerCapture(event.pointerId);
    moveStick(event);
  });
  stick.addEventListener('pointermove', (event) => { if (event.pointerId === stickPointer) moveStick(event); });
  function resetStick(event) {
    if (stickPointer === null || (event && event.pointerId !== stickPointer)) return;
    stickPointer = null;
    stickKnob.style.left = '50%';
    stickKnob.style.top = '50%';
    stick.setAttribute('aria-valuetext', 'centered');
    sendControl({ type: 'gamepad_axis', axis: 'left_stick', x: 0, y: 0 });
  }
  stick.addEventListener('pointerup', resetStick);
  stick.addEventListener('pointercancel', resetStick);
  stick.addEventListener('lostpointercapture', resetStick);

  // Useful for checking availability from the static Vercel deployment.
  fetch('/api/health', { headers: { accept: 'application/json' } })
    .then((response) => response.ok ? response.json() : Promise.reject(new Error('Health endpoint unavailable')))
    .then((health) => document.documentElement.dataset.api = health.status === 'ok' ? 'ready' : 'unavailable')
    .catch(() => { document.documentElement.dataset.api = 'unavailable'; });
})();
