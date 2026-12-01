import test from 'node:test';
import assert from 'node:assert/strict';
import { HostApi, agentUrlFromLocation, normalizeAgentUrl } from '../src/lib/host-api.js';
import { RemoteInput, sendGamepadConnected, sendGamepadState } from '../src/lib/remote-input.js';
import { chooseVideoMode } from '../src/lib/sunshine-client.js';

test('normalizes a Tailscale address and avoids duplicating the agent path', () => {
  assert.equal(normalizeAgentUrl('my-pc.example.ts.net/app/'), 'https://my-pc.example.ts.net');
  assert.equal(new HostApi({ agentUrl: 'https://my-pc.example.ts.net/agent', token: 'x' }).base, 'https://my-pc.example.ts.net/agent');
  assert.equal(new HostApi({ agentUrl: 'https://my-pc.example.ts.net', token: 'x' }).base, 'https://my-pc.example.ts.net/agent');
  assert.throws(() => new HostApi({ agentUrl: 'http://192.168.1.4', token: 'x' }).base, /HTTPS/);
});

test('discovers the private PC address from its Tailscale-hosted app and keeps QR pairing values', () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'location');
  try {
    Object.defineProperty(globalThis, 'location', {
      configurable: true,
      value: { href: 'https://gaming-pc.tailnet-name.ts.net/app/?pair=123456&connect=1', hostname: 'gaming-pc.tailnet-name.ts.net', origin: 'https://gaming-pc.tailnet-name.ts.net' },
    });
    assert.deepEqual(agentUrlFromLocation(), { agentUrl: 'https://gaming-pc.tailnet-name.ts.net', pairCode: '123456', setup: false });
    Object.defineProperty(globalThis, 'location', {
      configurable: true,
      value: { href: 'https://app.example.test/app/?agent=https%3A%2F%2Fpc.tailnet-name.ts.net&pair=654321', hostname: 'app.example.test', origin: 'https://app.example.test' },
    });
    assert.deepEqual(agentUrlFromLocation(), { agentUrl: 'https://pc.tailnet-name.ts.net', pairCode: '654321', setup: false });
    Object.defineProperty(globalThis, 'location', {
      configurable: true,
      value: { href: 'http://127.0.0.1:47831/app/?agent=https%3A%2F%2Fpc.tailnet-name.ts.net&setup=1', hostname: '127.0.0.1', origin: 'http://127.0.0.1:47831' },
    });
    assert.deepEqual(agentUrlFromLocation(), { agentUrl: 'https://pc.tailnet-name.ts.net', pairCode: '', setup: true });
  } finally {
    if (previous) Object.defineProperty(globalThis, 'location', previous);
    else delete globalThis.location;
  }
});

test('selects the largest compatible host mode for a phone viewport', () => {
  const caps = { videoModes: [
    { width: 1280, height: 720, codecs: ['h264'] },
    { width: 1920, height: 1080, codecs: ['h264'] },
    { width: 2560, height: 1440, codecs: ['h264'] },
    { width: 3840, height: 2160, codecs: ['h264'] },
  ] };
  assert.deepEqual(chooseVideoMode(caps, 2778, 1284), caps.videoModes[2]);
});

test('serializes keyboard and touch gamepad messages on WebRTC channels', () => {
  const sent = [];
  const channel = { readyState: 'open', bufferedAmount: 0, send: (value) => sent.push(value) };
  const input = new RemoteInput(channel, { setClipboard: async () => {} });
  assert.equal(input.key({ code: 'KeyA', shiftKey: false, ctrlKey: false, altKey: false, metaKey: false }, true), true);
  const keyPacket = new DataView(sent[0]);
  assert.equal(sent[0].byteLength, 14);
  assert.equal(keyPacket.getUint32(0, false), 10);
  assert.equal(keyPacket.getUint32(4, true), 0x03);
  assert.equal(keyPacket.getUint16(9, true), 0x41);
  input.releaseAll();
  assert.equal(new DataView(sent[1]).getUint32(4, true), 0x04);

  sendGamepadConnected(channel);
  const control = JSON.parse(sent[2]);
  assert.equal(control.type, 'gamepad-connected');
  const state = { seq: 0, buttons: 1, leftStickX: -0.5, leftStickY: 0.25 };
  sendGamepadState(channel, state);
  const gamepad = JSON.parse(sent[3]);
  assert.equal(gamepad.type, 'gamepad-state');
  assert.equal(gamepad.buttons, 1);
  assert.equal(gamepad.seq, 1);
});
