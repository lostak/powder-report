'use strict';
// Online or not (ownnet.js): on a plane Tailscale's network is still up and the browser says "online". Then a change must be kept, not tried.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const N = require('../ownnet');

const v4 = (address, netmask = '255.255.255.0') => ({ address, netmask, family: 'IPv4', internal: false });
const TS = { Tailscale: [v4('100.76.1.2', '255.255.255.255')], 'vEthernet (WSL)': [v4('172.20.0.1')] };
const WIFI = { ...TS, 'Wi-Fi': [v4('192.168.1.20')] };
const soon = () => new Promise((r) => setImmediate(r));

test('only a network of its own counts, and one good answer is enough', async () => {
  assert.strictEqual(N.wired(TS), false); assert.strictEqual(N.wired(WIFI), true); assert.strictEqual(N.wired({ 'Wi-Fi': [v4('169.254.1.1')] }), false);
  const ask = (a, b) => N.look({ ifaces: WIFI, fetch: async (u) => (/gstatic/.test(u) ? a : b) });
  assert.strictEqual(await ask({ status: 204, text: '' }, null), 'up');
  assert.strictEqual(await ask({ status: 200, text: '<html>Sign in' }, { status: 302, text: '' }), 'door');
  assert.strictEqual(await ask(null, null), 'none');
});

test('a day of travel: off in the air, still off at a sign-in page, on the moment it works, and told once each time', async () => {
  let ifaces = WIFI; let net = 'up'; let asked = 0; const told = [];
  const w = N.watch({ change: (on) => told.push(on), look: async () => { asked++; return net; }, ifaces: () => ifaces, tick: 1e9, again: 0 });
  try {
    assert.strictEqual(w.on, true); w.see(); w.see(); await soon(); assert.strictEqual(asked, 0, 'nothing is asked while all is well');
    ifaces = TS; w.see(); w.see(); assert.deepStrictEqual(told, [false]);
    ifaces = WIFI; net = 'door'; w.see(); await soon(); w.see(); await soon(); assert.deepStrictEqual(told, [false], 'the plane\'s Wi-Fi wants a sign-in'); assert.ok(asked >= 2, 'and it keeps looking');
    net = 'up'; w.see(); await soon(); assert.deepStrictEqual(told, [false, true]);
    net = 'none'; w.doubt(); await soon(); assert.deepStrictEqual(told, [false, true, false], 'the calendar could not be reached');
    w.reached(); assert.deepStrictEqual(told, [false, true, false, true], 'the calendar answered');
    const was = asked; net = 'none'; w.doubt(); w.reached(); await soon(); assert.strictEqual(w.on, true, 'an older look does not overrule an answer'); assert.strictEqual(asked, was + 1);
  } finally { w.stop(); }
});

test('the page hears the real answer where it asks, and the change as the browser\'s own event', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'preload.js'), 'utf8');
  class Navigator { get onLine() { return true; } } const navigator = new Navigator(); const heard = []; const on = {};
  const window = { addEventListener: (k, f) => { (on[k] = on[k] || []).push(f); }, dispatchEvent: (e) => { heard.push(e.type); (on[e.type] || []).forEach((f) => f(e)); } };
  class Event { constructor(type, o) { this.type = type; Object.assign(this, o); } }
  const page = vm.createContext({ Navigator, navigator, window, Event, CustomEvent: Event }); const ipc = {};
  const electron = { contextBridge: { exposeInMainWorld() {}, executeInMainWorld: ({ func, args }) => vm.runInContext(`(${func})`, page)(...args) },
    ipcRenderer: { sendSync: (c) => (assert.strictEqual(c, 'net:now'), false), on: (c, f) => { ipc[c] = f; }, invoke: async () => ({}) } };
  vm.runInNewContext(src, { require: () => electron, console });
  assert.strictEqual(navigator.onLine, false, 'from the first line of the page on');
  ipc.net({}, true); assert.strictEqual(navigator.onLine, true); ipc.net({}, true); ipc.net({}, false); assert.strictEqual(navigator.onLine, false);
  assert.deepStrictEqual(heard.filter((t) => t !== 'lifedesktop:net'), ['online', 'offline']);
});
