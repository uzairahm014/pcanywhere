const KEY_VK = {
  Escape: 0x1b, Backquote: 0xc0, Minus: 0xbd, Equal: 0xbb, Backspace: 0x08, Tab: 0x09,
  BracketLeft: 0xdb, BracketRight: 0xdd, Backslash: 0xdc, CapsLock: 0x14, Semicolon: 0xba,
  Quote: 0xde, Enter: 0x0d, Comma: 0xbc, Period: 0xbe, Slash: 0xbf, Space: 0x20,
  ShiftLeft: 0xa0, ShiftRight: 0xa1, ControlLeft: 0xa2, ControlRight: 0xa3,
  AltLeft: 0xa4, AltRight: 0xa5, MetaLeft: 0x5b, MetaRight: 0x5c, ContextMenu: 0x5d,
  Insert: 0x2d, Delete: 0x2e, Home: 0x24, End: 0x23, PageUp: 0x21, PageDown: 0x22,
  ArrowLeft: 0x25, ArrowUp: 0x26, ArrowRight: 0x27, ArrowDown: 0x28,
};
for (let i = 0; i < 26; i++) KEY_VK[`Key${String.fromCharCode(65 + i)}`] = 0x41 + i;
for (let i = 0; i < 10; i++) KEY_VK[`Digit${i}`] = 0x30 + i;
for (let i = 1; i <= 12; i++) KEY_VK[`F${i}`] = 0x6f + i;

const EXTENDED = new Set(['ArrowLeft','ArrowUp','ArrowRight','ArrowDown','Insert','Delete','Home','End','PageUp','PageDown','ControlRight','AltRight','MetaLeft','MetaRight']);

function keyPacket(down, keyCode, modifiers) {
  const bytes = new ArrayBuffer(14);
  const view = new DataView(bytes);
  view.setUint32(0, 10, false);
  view.setUint32(4, down ? 0x03 : 0x04, true);
  view.setUint8(8, 0);
  view.setInt16(9, keyCode, true);
  view.setUint8(11, modifiers);
  return bytes;
}

function modifierBits(event, code) {
  return (event.shiftKey ? 1 : 0) | (event.ctrlKey ? 2 : 0) | (event.altKey ? 4 : 0) |
    (event.metaKey ? 8 : 0) | (EXTENDED.has(code) ? 16 : 0);
}

export class RemoteInput {
  constructor(channel, hostApi) {
    this.channel = channel;
    this.hostApi = hostApi;
    this.held = new Map();
    this.seq = 0;
    this.mouseButtons = new Set();
    this.moveRemainder = { x: 0, y: 0 };
  }

  key(event, down) {
    const keyCode = KEY_VK[event.code];
    if (keyCode === undefined || !this.channel || this.channel.readyState !== 'open') return false;
    if (down && this.held.has(event.code)) return true;
    if (!down && !this.held.has(event.code)) return true;
    if (down) this.held.set(event.code, keyCode);
    else this.held.delete(event.code);
    this.channel.send(keyPacket(down, keyCode, modifierBits(event, event.code)));
    return true;
  }

  releaseAll() {
    for (const [code, keyCode] of this.held) {
      this.channel?.readyState === 'open' && this.channel.send(keyPacket(false, keyCode, EXTENDED.has(code) ? 16 : 0));
    }
    this.held.clear();
  }

  async text(value) {
    if (!value) return;
    await this.hostApi.setClipboard(value);
    // iOS does not expose arbitrary Unicode key events. Paste through the host clipboard.
    const ctrl = { code: 'ControlLeft', ctrlKey: true };
    const v = { code: 'KeyV', ctrlKey: true };
    this.key(ctrl, true);
    this.channel?.send(keyPacket(true, 0x56, 2));
    this.channel?.send(keyPacket(false, 0x56, 2));
    this.key(ctrl, false);
  }

  move(dx, dy) {
    if (!this.channel || this.channel.readyState !== 'open') return;
    this.moveRemainder.x += dx;
    this.moveRemainder.y += dy;
    const x = Math.trunc(this.moveRemainder.x);
    const y = Math.trunc(this.moveRemainder.y);
    if (!x && !y) return;
    this.moveRemainder.x -= x;
    this.moveRemainder.y -= y;
    const buffer = new ArrayBuffer(12), view = new DataView(buffer);
    view.setUint32(0, 8, false); view.setUint32(4, 0x07, true);
    view.setInt16(8, Math.max(-32768, Math.min(32767, x)), false);
    view.setInt16(10, Math.max(-32768, Math.min(32767, y)), false);
    this.channel.send(buffer);
  }

  button(button, down) {
    const codes = [1, 3, 2, 4, 5];
    const value = codes[button];
    if (!value || !this.channel || this.channel.readyState !== 'open' || this.mouseButtons.has(button) === down) return;
    down ? this.mouseButtons.add(button) : this.mouseButtons.delete(button);
    const buffer = new ArrayBuffer(9), view = new DataView(buffer);
    view.setUint32(0, 5, false); view.setUint32(4, down ? 0x08 : 0x09, true); view.setUint8(8, value);
    this.channel.send(buffer);
  }

  wheel(deltaY, deltaX = 0) {
    if (!this.channel || this.channel.readyState !== 'open') return;
    const sendScroll = (amount, horizontal = false) => {
      if (!amount) return;
      const buffer = new ArrayBuffer(horizontal ? 10 : 14), view = new DataView(buffer);
      view.setUint32(0, horizontal ? 6 : 10, false);
      view.setUint32(4, horizontal ? 0x55000001 : 0x0a, true);
      if (horizontal) view.setInt16(8, amount, false);
      else { view.setInt16(8, amount, false); view.setInt16(10, amount, false); }
      this.channel.send(buffer);
    };
    sendScroll(Math.max(-32768, Math.min(32767, Math.round(-deltaY * 1.2))));
    sendScroll(Math.max(-32768, Math.min(32767, Math.round(deltaX * 1.2))), true);
  }
}

export const PAD_BUTTON = Object.freeze({
  a: 1 << 0, b: 1 << 1, x: 1 << 2, y: 1 << 3, lb: 1 << 4, rb: 1 << 5,
  back: 1 << 6, start: 1 << 7, ls: 1 << 8, rs: 1 << 9,
  up: 1 << 10, down: 1 << 11, left: 1 << 12, right: 1 << 13, guide: 1 << 14,
});

export function sendGamepadConnected(channel, controllerId = 1) {
  if (channel?.readyState !== 'open') return;
  channel.send(JSON.stringify({ v: 2, type: 'gamepad-connected', controllerId, id: 'Xbox 360 Controller', mapping: 'standard', buttons: 17, axes: 4, dualRumble: false, triggerRumble: false }));
}

export function sendGamepadState(channel, state) {
  if (channel?.readyState !== 'open' || channel.bufferedAmount > 64000) return;
  channel.send(JSON.stringify({
    v: 2,
    type: 'gamepad-state',
    controllerId: 1,
    seq: ++state.seq,
    timestampMs: performance.now(),
    buttons: state.buttons >>> 0,
    leftTrigger: state.leftTrigger || 0,
    rightTrigger: state.rightTrigger || 0,
    leftStickX: state.leftStickX || 0,
    leftStickY: state.leftStickY || 0,
    rightStickX: state.rightStickX || 0,
    rightStickY: state.rightStickY || 0,
  }));
}
